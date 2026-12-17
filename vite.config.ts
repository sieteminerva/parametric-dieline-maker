import { defineConfig, loadEnv } from "vite";
import type { Plugin, UserConfig } from "vite";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { appsScriptPluginContainer } from "./.tools/apps-script-build-plugin/index.ts";
import { clientModulesPlugin } from "./.tools/vite-client-modules.ts";

/**
 * Aliases every `cdn[].modules` specifier to its `cdn[].bridge` module.
 *
 * The deployed page loads the library from the CDN as a global script, so the
 * bundler must not inline it: the bridge re-exports the global instead. Exact
 * match only — subpaths such as `@aio-ui/input/Input.css` still resolve to
 * `node_modules` for local builds.
 *
 * @returns {Array<{ find: RegExp; replacement: string }>} Vite alias entries.
 */
function cdnModules(): Array<{ find: RegExp; replacement: string; }> {
  const config = JSON.parse(readFileSync(resolve(process.cwd(), "build.config.json"), "utf8"));
  const aliases: Array<{ find: RegExp; replacement: string; }> = [];

  for (const key in config.cdn || {}) {
    const entry = config.cdn[key];
    if (!entry?.bridge || !entry.modules?.length) continue;

    const escaped = entry.modules.map((name: string) =>
      name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
    );
    aliases.push({
      find: new RegExp(`^(${escaped.join("|")})$`),
      replacement: resolve(process.cwd(), entry.bridge),
    });
  }

  return aliases;
}

export default defineConfig(async ({ mode }): Promise<UserConfig> => {
  const env = loadEnv(mode, process.cwd(), "");
  if (mode.startsWith("gas")) return createAppsScriptConfig(mode);

  // Development and --mode public both use the normal browser/demo build.
  return await createPublicConfig(env);
});

function createAppsScriptConfig(mode: string): UserConfig {
  return {
    plugins: appsScriptPluginContainer({ mode }),
    resolve: { alias: cdnModules() },
    build: {
      copyPublicDir: false,
    },
  };
}

async function createPublicConfig(env: Record<string, string>): Promise<UserConfig> {
  // Dev/demo has no GAS runtime: this bridge reads each module's `aio.config.json` → `client.json`
  // and exposes them as `virtual:client-modules`, mirroring the server injection.
  const plugins: Plugin[] = [clientModulesPlugin(process.cwd())];

  if (env.GOOGLE_AUTH_ENABLED === "true") {
    const { createGoogleAuthPluginFromEnv } = await import(
      "./.tools/apps-script-build-plugin/services/google-auth/GoogleAuthService.ts"
    );
    const googleAuthPlugin = createGoogleAuthPluginFromEnv(env);
    if (googleAuthPlugin) plugins.push(googleAuthPlugin);
  }

  return {
    plugins,
    // Relative base so the same build works from any path — local preview, a sub-path
    // host, or GitHub Pages' `/parametric-dieline-maker/` project URL.
    base: "./",
    resolve: {},
    build: {
      // Browser/demo output is isolated so it does not overwrite library artifacts.
      outDir: "dist/public",
      emptyOutDir: true,
    },
  };
}
