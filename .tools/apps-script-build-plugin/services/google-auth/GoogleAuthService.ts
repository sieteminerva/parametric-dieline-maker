import { createServer, IncomingMessage, ServerResponse } from "http";
import crypto from "crypto";
import open, { apps } from "open";
import { existsSync, readFileSync, writeFileSync } from "fs";
import { resolve } from "path";
import { URLSearchParams } from "url";
import type { Plugin, ProxyOptions, ResolvedConfig, UserConfig, ViteDevServer } from "vite";

export interface GoogleAuthCredentials {
  client_id?: string;
  client_secret?: string;
  project_id?: string;
  auth_uri?: string;
  token_uri?: string;
  auth_provider_x509_cert_url?: string;
  device_uri?: string;
  redirect_uris?: string[];
  javascript_origins?: string[];
}

export interface GoogleJsonCredentialsObject {
  web?: GoogleAuthCredentials;
  installed?: GoogleAuthCredentials;
}

export interface GoogleAuthHandlerOptions {
  type?: "desktop" | "web" | "device";
  saveTokenLocally?: boolean;
  cookie?: boolean;
  dest?: string;
  redirectUri?: string;
  scope?: string[];
  onAuthChange?: ((token: GoogleToken) => void) | null;
}

export interface GoogleAuthPluginOptions extends GoogleAuthHandlerOptions {
  enabled?: boolean;
  port?: number;
  proxyPrefix?: string;
  proxyTarget?: string;
  env?: Record<string, string | undefined>;
}

export interface GoogleToken {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  token_type?: string;
  scope?: string;
  last_refreshed?: number;
  [key: string]: unknown;
}

type GoogleProxyOptions = ProxyOptions & { _requiresGoogleAuth?: boolean };
type GoogleResolvedConfig = ResolvedConfig & {
  server?: {
    proxy?: Record<string, GoogleProxyOptions>;
  };
  __googleAuthProxyKeys?: string[];
};

const DEFAULT_SCOPE = [
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/script.projects",
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/userinfo.email",
];

function normalizeBoolean(value: string | undefined, fallback = false): boolean {
  if (value === undefined) return fallback;
  return ["1", "true", "yes", "on"].includes(value.toLowerCase());
}

function parseJsonCredentials(value?: string): GoogleJsonCredentialsObject | GoogleAuthCredentials | null {
  if (!value) return null;

  try {
    return JSON.parse(value) as GoogleJsonCredentialsObject | GoogleAuthCredentials;
  } catch {
    return null;
  }
}

function resolveCredentials(
  credentialsObj?: string | GoogleJsonCredentialsObject | GoogleAuthCredentials | null,
  env?: Record<string, string | undefined>
): GoogleAuthCredentials {
  const envCredentials =
    parseJsonCredentials(env?.GOOGLE_AUTH_CREDENTIALS_JSON) ||
    parseJsonCredentials(env?.GOOGLE_CLIENT_CREDENTIALS_JSON) ||
    (env?.GOOGLE_APPLICATION_CREDENTIALS && existsSync(env.GOOGLE_APPLICATION_CREDENTIALS)
      ? parseJsonCredentials(readFileSync(env.GOOGLE_APPLICATION_CREDENTIALS, "utf8"))
      : null);

  const normalized =
    typeof credentialsObj === "string"
      ? parseJsonCredentials(credentialsObj)
      : credentialsObj || envCredentials || {};

  const candidate = (normalized as GoogleJsonCredentialsObject)?.web || (normalized as GoogleJsonCredentialsObject)?.installed || normalized as GoogleAuthCredentials;

  return {
    client_id: candidate?.client_id,
    client_secret: candidate?.client_secret,
    project_id: candidate?.project_id,
    auth_uri: candidate?.auth_uri || "https://accounts.google.com/o/oauth2/v2/auth",
    token_uri: candidate?.token_uri || "https://oauth2.googleapis.com/token",
    auth_provider_x509_cert_url: candidate?.auth_provider_x509_cert_url,
    device_uri: candidate?.device_uri || "https://oauth2.googleapis.com/device/code",
    redirect_uris: candidate?.redirect_uris || ["http://localhost:5173/oauth2callback"],
    javascript_origins: candidate?.javascript_origins || [],
  } as GoogleAuthCredentials;
}

function getPortFromUrl(pathString: string): string | null {
  try {
    const parsedUrl = new URL(pathString.includes("://") ? pathString : `http://${pathString}`);
    return parsedUrl.port || null;
  } catch {
    return null;
  }
}

function setTypeByCredentials(credentials: GoogleAuthCredentials | null | undefined): GoogleAuthPluginOptions["type"] {
  if (!credentials) return "desktop";
  if (credentials.redirect_uris?.length) return "desktop";
  return "device";
}

function getProxyTarget(target?: string): string | undefined {
  if (!target) return undefined;
  return target;
}

/**
 * Creates a Vite plugin that injects Google OAuth token management into proxy requests.
 *
 * @param {string | GoogleJsonCredentialsObject | GoogleAuthCredentials | null | undefined} credentialsObj - Credentials object or JSON payload.
 * @param {GoogleAuthPluginOptions} [options={}] - Plugin behavior and token storage options.
 * @returns {Plugin} Vite plugin instance.
 * @summary
 * The plugin configures Google-facing proxies, captures authorization tokens during dev-server
 * requests, and refreshes or persists tokens using the companion handler.
 */
export function GoogleAuthPlugin(
  credentialsObj?: string | GoogleJsonCredentialsObject | GoogleAuthCredentials | null,
  options: GoogleAuthPluginOptions = {}
): Plugin {
  const credentials = resolveCredentials(credentialsObj, options.env);
  const resolved: Required<Pick<GoogleAuthPluginOptions, "cookie" | "saveTokenLocally">> & GoogleAuthPluginOptions = {
    cookie: options.cookie ?? true,
    saveTokenLocally: options.saveTokenLocally ?? true,
    type: options.type ?? setTypeByCredentials(credentials),
    dest: options.dest ?? resolve(".google_token.json"),
    redirectUri: options.redirectUri ?? credentials.redirect_uris?.[0] ?? "http://localhost:5173/oauth2callback",
    scope: options.scope ?? DEFAULT_SCOPE,
    enabled: options.enabled ?? true,
    port: options.port,
    proxyPrefix: options.proxyPrefix ?? "/api",
    proxyTarget: getProxyTarget(options.proxyTarget ?? options.env?.GOOGLE_AUTH_PROXY_TARGET),
    env: options.env,
    onAuthChange: options.onAuthChange ?? null,
  };

  const googleAuth = new GoogleAuthHandler(credentials, resolved);
  const proxyPrefix = resolved.proxyPrefix as string;
  const proxyTarget = resolved.proxyTarget;
  const autoProxyEnabled = Boolean(proxyTarget);

  let googleProxyKeys: string[] = [];

  return {
    name: "google-auth-plugin",

    config(userConfig: UserConfig) {
      const server = userConfig.server ?? {};
      const proxy = { ...(server.proxy ?? {}) } as Record<string, GoogleProxyOptions>;

      if (autoProxyEnabled && proxyTarget) {
        proxy[proxyPrefix] = {
          target: proxyTarget,
          changeOrigin: true,
          secure: false,
          rewrite: (path) => path.replace(new RegExp(`^${proxyPrefix}`), ""),
          _requiresGoogleAuth: true,
        };
      }

      userConfig.server = {
        ...server,
        port: resolved.port ?? server.port ?? 5173,
        proxy,
      };

      return userConfig;
    },

    configResolved(config: ResolvedConfig) {
      const typedConfig = config as GoogleResolvedConfig;
      const proxy = typedConfig.server?.proxy || {};

      googleProxyKeys = Object.keys(proxy).filter((key) => {
        const target = String(proxy[key]?.target ?? "");
        const requiresGoogleAuth =
          proxy[key]?._requiresGoogleAuth ||
          target.includes("googleapis.com") ||
          target.includes("google.com");

        if (requiresGoogleAuth) {
          proxy[key]._requiresGoogleAuth = true;
        }

        return requiresGoogleAuth;
      });

      typedConfig.__googleAuthProxyKeys = googleProxyKeys;
    },

    async configureServer(server: ViteDevServer) {
      const proxy = (server.config.server?.proxy ?? {}) as Record<string, GoogleProxyOptions>;
      const configuredKeys = googleProxyKeys.length > 0 ? googleProxyKeys : Object.keys(proxy).filter((key) => proxy[key]?._requiresGoogleAuth);

      if (configuredKeys.length === 0 && !autoProxyEnabled) {
        console.log("⚠️ No Google-authenticated proxies detected.");
        return;
      }

      server.middlewares.use(async (req: IncomingMessage & { headers: Record<string, any> }, res: ServerResponse, next) => {
        const path = req.url || "";
        const shouldHandle = configuredKeys.some((prefix) => path.startsWith(prefix)) || (autoProxyEnabled && path.startsWith(proxyPrefix));

        if (!shouldHandle) {
          return next();
        }

        try {
          const token = await googleAuth.getAccessToken(req, res);
          if (!token) {
            res.statusCode = 401;
            res.end("Not authenticated with Google. Please re-login.");
            return;
          }

          req.headers.authorization = `Bearer ${token}`;
          next();
        } catch (error) {
          res.statusCode = 401;
          res.end(`Google authentication failed: ${(error as Error).message}`);
        }
      });

      console.log(`🔒 Google Auth active for routes: ${configuredKeys.join(", ")}`);
    },
  };
}

/**
 * Creates a Google auth plugin from Vite environment variables.
 *
 * @param {Record<string, string | undefined>} env - Environment object returned by `loadEnv`.
 * @returns {Plugin | null} Google auth plugin when enabled, otherwise `null`.
 * @summary
 * This helper keeps the root Vite config free from dotenv and reads only the environment values
 * already loaded by Vite.
 */
export function createGoogleAuthPluginFromEnv(env: Record<string, string | undefined>): Plugin | null {
  if (!normalizeBoolean(env.GOOGLE_AUTH_ENABLED, false)) {
    return null;
  }

  const credentials =
    env.GOOGLE_AUTH_CREDENTIALS_JSON ||
    env.GOOGLE_CLIENT_CREDENTIALS_JSON ||
    (env.GOOGLE_APPLICATION_CREDENTIALS && existsSync(env.GOOGLE_APPLICATION_CREDENTIALS)
      ? readFileSync(env.GOOGLE_APPLICATION_CREDENTIALS, "utf8")
      : undefined);

  return GoogleAuthPlugin(credentials, {
    enabled: true,
    proxyPrefix: env.GOOGLE_AUTH_PROXY_PREFIX || "/api",
    proxyTarget: env.GOOGLE_AUTH_PROXY_TARGET,
    dest: env.GOOGLE_AUTH_TOKEN_PATH || ".google_token.json",
    redirectUri: env.GOOGLE_AUTH_REDIRECT_URI,
    type: (env.GOOGLE_AUTH_TYPE as GoogleAuthPluginOptions["type"]) || undefined,
    cookie: normalizeBoolean(env.GOOGLE_AUTH_COOKIE, true),
    saveTokenLocally: normalizeBoolean(env.GOOGLE_AUTH_SAVE_LOCAL, true),
    scope: env.GOOGLE_AUTH_SCOPE ? env.GOOGLE_AUTH_SCOPE.split(",").map((s) => s.trim()).filter(Boolean) : undefined,
    port: env.GOOGLE_AUTH_PORT ? Number(env.GOOGLE_AUTH_PORT) : undefined,
    env,
  });
}

/**
 * GoogleAuthHandler manages OAuth2 authentication for local dev servers.
 *
 * @summary
 * The handler loads and refreshes OAuth tokens, persists them to disk or cookies, and exposes
 * methods for device-code and redirect-based login flows.
 */
export class GoogleAuthHandler {
  readonly credentials: GoogleAuthCredentials;
  readonly options: Required<Omit<GoogleAuthPluginOptions, "env" | "proxyPrefix" | "proxyTarget" | "enabled">> & Pick<GoogleAuthPluginOptions, "env" | "proxyPrefix" | "proxyTarget" | "enabled">;
  readonly redirectUri: string;
  private token: GoogleToken | null;

  constructor(credentials: GoogleAuthCredentials = {}, options: GoogleAuthPluginOptions = {}) {
    this.credentials = {
      client_id: credentials.client_id || "your-client-id-here",
      client_secret: credentials.client_secret || "your-client-secret-here",
      token_uri: credentials.token_uri || "https://oauth2.googleapis.com/token",
      auth_uri: credentials.auth_uri || "https://accounts.google.com/o/oauth2/v2/auth",
      device_uri: credentials.device_uri || "https://oauth2.googleapis.com/device/code",
      redirect_uris: credentials.redirect_uris || ["http://localhost:5173/oauth2callback"],
      javascript_origins: credentials.javascript_origins || [],
      project_id: credentials.project_id,
      auth_provider_x509_cert_url: credentials.auth_provider_x509_cert_url,
    };

    this.options = {
      type: options.type ?? "desktop",
      saveTokenLocally: options.saveTokenLocally ?? true,
      cookie: options.cookie ?? true,
      dest: options.dest ?? ".google_token.json",
      redirectUri: options.redirectUri ?? "http://localhost:5173/oauth2callback",
      scope: options.scope ?? DEFAULT_SCOPE,
      onAuthChange: options.onAuthChange ?? null,
      enabled: options.enabled ?? true,
      port: options.port as number,
      proxyPrefix: options.proxyPrefix,
      proxyTarget: options.proxyTarget,
      env: options.env,
    };

    this.redirectUri = this.options.redirectUri || this.credentials.redirect_uris?.[0] || "http://localhost:5173/oauth2callback";
    this.token = null;
  }

  private async _createTokenRequest(params: Record<string, string>): Promise<GoogleToken> {
    const res = await fetch(this.credentials.token_uri as string, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params),
    });

    const result = (await res.json().catch(() => ({}))) as GoogleToken & { error?: string; error_description?: string };
    if (!res.ok || result.error) {
      const msg = result.error_description || result.error || res.statusText;
      throw new Error(`Token request failed: ${msg}`);
    }

    return result;
  }

  private async _getAvailablePort(start = 0): Promise<number> {
    const net = await import("net");
    return await new Promise((resolvePort, reject) => {
      const server = net.createServer();
      server.unref();
      server.on("error", (err) => {
        try {
          server.close();
        } catch {
          // ignore
        }
        reject(err);
      });
      server.listen(start, () => {
        const address = server.address();
        if (!address || typeof address === "string") {
          reject(new Error("No port assigned by OS."));
          return;
        }
        const port = address.port;
        server.close(() => resolvePort(port));
      });
    });
  }

  private _isTokenExpired(token: GoogleToken | null): boolean {
    if (!token) return true;
    if (typeof token.expires_in !== "number" || typeof token.last_refreshed !== "number") return true;

    const expTime = token.last_refreshed + token.expires_in * 1000;
    return Date.now() > expTime - 60_000;
  }

  private _writeToken(token: GoogleToken, res: ServerResponse | null = null): void {
    token.last_refreshed = Date.now();

    if (this.options.cookie && res) {
      const cookieValue = encodeURIComponent(JSON.stringify(token));
      const maxAge = (typeof token.expires_in === "number" ? token.expires_in : 3600) * 24;
      res.setHeader("Set-Cookie", `google_token=${cookieValue}; HttpOnly; Path=/; Max-Age=${maxAge}; SameSite=Lax`);
    }

    if (this.options.saveTokenLocally && this.options.dest) {
      writeFileSync(this.options.dest, JSON.stringify(token, null, 2));
    }

    this.options.onAuthChange?.(token);
  }

  private async _loadAccessToken(req: IncomingMessage | null = null): Promise<GoogleToken | null> {
    let token: GoogleToken | null = null;

    if (this.options.cookie && req?.headers.cookie) {
      const cookies = Object.fromEntries(req.headers.cookie.split(";").map((c) => c.trim().split("=")));
      if (cookies.google_token) {
        token = JSON.parse(decodeURIComponent(cookies.google_token)) as GoogleToken;
      }
    }

    if (!token && this.options.saveTokenLocally && this.options.dest && existsSync(this.options.dest)) {
      token = JSON.parse(readFileSync(this.options.dest, "utf8")) as GoogleToken;
    }

    if (token) {
      this.token = token;
    }

    return token;
  }

  private async _refreshAccessToken(refreshToken: string, res: ServerResponse | null): Promise<GoogleToken | null> {
    const refreshed = await this._createTokenRequest({
      client_id: this.credentials.client_id as string,
      client_secret: this.credentials.client_secret as string,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    });

    if (!refreshed.access_token) return null;

    this._writeToken(refreshed, res);
    this.token = refreshed;
    return refreshed;
  }

  async getDeviceAuthenticated(): Promise<GoogleToken> {
    const response = await fetch(this.credentials.device_uri as string, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: this.credentials.client_id as string,
        scope: this.options.scope.join(" "),
      }),
    });

    const result = (await response.json().catch(() => ({}))) as {
      device_code?: string;
      user_code?: string;
      verification_url?: string;
      verification_uri?: string;
      interval?: number;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };

    if (!response.ok || result.error) {
      const msg = result.error_description || result.error || "Failed to request device code.";
      throw new Error(`Device auth request failed: ${msg}`);
    }

    const verificationUrl = result.verification_url || result.verification_uri;
    if (!verificationUrl || !result.device_code) {
      throw new Error("Device auth response missing verification URL or device code.");
    }

    console.log(`\n📱 To sign in, visit: ${verificationUrl}`);
    console.log(`🔑 Enter this code: ${result.user_code}\n`);

    try {
      await open(verificationUrl, { app: { name: apps.chrome } });
    } catch {
      console.log("(Couldn't open browser automatically. Please open the URL manually.)");
    }

    const expiresAt = Date.now() + (result.expires_in || 900) * 1000;
    let interval = (result.interval || 5) * 1000;

    while (Date.now() < expiresAt) {
      await new Promise((r) => setTimeout(r, interval));

      const tokenObj = await this._createTokenRequest({
        client_id: this.credentials.client_id as string,
        client_secret: this.credentials.client_secret as string,
        device_code: result.device_code,
        grant_type: "urn:ietf:params:oauth:grant-type:device_code",
      });

      if (!tokenObj.access_token) {
        if ((tokenObj as any).error === "authorization_pending") {
          process.stdout.write(".");
          continue;
        }
        if ((tokenObj as any).error === "slow_down") {
          interval += 2000;
          process.stdout.write("⏳");
          continue;
        }
        if ((tokenObj as any).error === "expired_token") {
          throw new Error("Device code expired. Please restart authentication.");
        }
        throw new Error(`Device auth error: ${(tokenObj as any).error_description || (tokenObj as any).error || "unknown error"}`);
      }

      this._writeToken(tokenObj);
      this.token = tokenObj;
      return tokenObj;
    }

    throw new Error("Device code expired - please restart authentication.");
  }

  async getAuthenticated(): Promise<GoogleToken> {
    const base64UrlEncode = (buffer: Buffer) => buffer.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

    const verifier = base64UrlEncode(crypto.randomBytes(32));
    const challenge = base64UrlEncode(crypto.createHash("sha256").update(verifier).digest());

    const isDesktop = this.options.type === "desktop";
    const baseRedirectUri = this.credentials.redirect_uris?.[0] || this.redirectUri;
    const port = isDesktop ? await this._getAvailablePort(this.options.port ?? 0) : getPortFromUrl(baseRedirectUri);
    const redirectUrl = new URL(baseRedirectUri);
    if (isDesktop && port) {
      redirectUrl.port = String(port);
    }
    const redirectUri = isDesktop ? redirectUrl.toString() : baseRedirectUri;

    const authUrl =
      `${this.credentials.auth_uri}?` +
      new URLSearchParams({
        client_id: this.credentials.client_id as string,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: this.options.scope.join(" "),
        code_challenge: challenge,
        code_challenge_method: "S256",
        access_type: "offline",
        prompt: "consent",
        include_granted_scopes: "true",
      });

    try {
      await open(authUrl, { app: { name: apps.chrome } });
    } catch {
      console.log("Open this URL in your browser:");
      console.log(authUrl);
    }

    return await new Promise<GoogleToken>((resolveToken, rejectToken) => {
      const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
        try {
          const url = new URL(req.url || "/", redirectUri);
          const code = url.searchParams.get("code");
          if (!code) {
            res.writeHead(404);
            res.end("Not found");
            rejectToken(new Error("No authorization code received"));
            return;
          }

          const tokenObj = await this._createTokenRequest({
            client_id: this.credentials.client_id as string,
            client_secret: this.credentials.client_secret as string,
            code,
            code_verifier: verifier,
            redirect_uri: redirectUri,
            grant_type: "authorization_code",
          });

          this.token = tokenObj;
          this._writeToken(tokenObj, res);

          res.writeHead(200, { "Content-Type": "text/html" });
          res.end(
            `<html><body style="font-family:sans-serif;text-align:center;padding-top:40px;color:#6d6d6d;"><h2>Authentication successful!</h2><p>You can now close this tab.</p></body></html>`
          );

          resolveToken(tokenObj);
        } catch (error) {
          res.writeHead(500);
          res.end(
            `<html><body style="font-family:sans-serif;text-align:center;padding-top:40px;color:#e3e3e3;"><h2 style="color:red;">Failed to authenticate!</h2><p>Authentication Error:</p><pre>${(error as Error).message}</pre></body></html>`
          );
          rejectToken(error);
        } finally {
          setTimeout(() => server.close(), 500);
        }
      });

      server.on("error", rejectToken);
      server.listen(port || 5173);
    });
  }

  async getAccessToken(req: IncomingMessage | null = null, res: ServerResponse | null = null): Promise<string> {
    if (this.token && !this._isTokenExpired(this.token)) {
      return this.token.access_token as string;
    }

    const current = await this._loadAccessToken(req);
    if (current?.access_token && !this._isTokenExpired(current)) {
      return current.access_token;
    }

    if (current?.refresh_token && this._isTokenExpired(current)) {
      const refreshed = await this._refreshAccessToken(current.refresh_token, res);
      if (refreshed?.access_token) {
        return refreshed.access_token;
      }
    }

    const tokenObj = this.options.type === "device" ? await this.getDeviceAuthenticated() : await this.getAuthenticated();
    if (!tokenObj?.access_token) {
      throw new Error("Google authentication failed - no token obtained.");
    }

    return tokenObj.access_token;
  }
}
