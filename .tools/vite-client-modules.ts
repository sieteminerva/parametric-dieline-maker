import type { Plugin } from "vite";
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";

/**
 * Dev-only bridge for extension-module client UI.
 *
 * The GAS runtime injects module client declarations through `GUIService` (see
 * `ModuleLoader.clientModules()`). `npm run dev` has no GAS server, so this plugin reads the
 * same map — `build.config.json.modules` → each module's `aio.config.json` → its `client.json`
 * — and exposes it as a virtual module:
 *
 *     import clientModules from "virtual:client-modules";
 *
 * Modules may live outside this project; `server.fs.allow` is extended to every mapped module
 * directory so Vite can read their files. Invalid or missing entries are skipped with a warning
 * instead of breaking the dev server.
 */

const VIRTUAL_ID = "virtual:client-modules";
const RESOLVED_ID = "\0" + VIRTUAL_ID;

/** @param {string} file */
function readJson(file: string): any {
  return JSON.parse(readFileSync(file, "utf8"));
}

/**
 * @param {string} root
 * @param {(message: string) => void} warn
 */
function loadModules(root: string, warn: (message: string) => void) {
  /** @type {Record<string, unknown>} */
  const clients: Record<string, unknown> = {};
  /** @type {string[]} */
  const dirs: string[] = [];

  let build: any;
  try {
    build = readJson(resolve(root, "build.config.json"));
  } catch (e: any) {
    warn(`[client-modules] cannot read build.config.json: ${e?.message || e}`);
    return { clients, dirs };
  }

  const map: Record<string, string> = build.modules || {};
  for (const [key, mapPath] of Object.entries(map)) {
    const manifestPath = resolve(root, mapPath);
    if (!existsSync(manifestPath)) {
      warn(`[client-modules] ${mapPath} not found; skipping "${key}"`);
      continue;
    }

    let manifest: any;
    try {
      manifest = readJson(manifestPath);
    } catch (e: any) {
      warn(`[client-modules] ${mapPath} is not valid JSON; skipping "${key}"`);
      continue;
    }

    const id = manifest.id || key;
    const clientFile = manifest.client?.config;
    if (!clientFile) {
      warn(`[client-modules] "${key}" has no client.config; skipping`);
      continue;
    }

    const clientPath = resolve(dirname(manifestPath), clientFile);
    if (!existsSync(clientPath)) {
      warn(`[client-modules] "${key}" client.config ${clientFile} not found; skipping`);
      continue;
    }

    try {
      clients[id] = readJson(clientPath);
      dirs.push(dirname(manifestPath));
    } catch (e: any) {
      warn(`[client-modules] "${key}" client.config is not valid JSON; skipping`);
    }
  }

  return { clients, dirs };
}

/**
 * @param {string} [root]
 * @returns {Plugin}
 */
export function clientModulesPlugin(root: string = process.cwd()): Plugin {
  let cache: { clients: Record<string, unknown>; dirs: string[] } = { clients: {}, dirs: [] };

  return {
    name: "aio-client-modules",
    enforce: "pre",
    config() {
      cache = loadModules(root, (message) => console.warn(message));
      return { server: { fs: { allow: [root, ...cache.dirs] } } };
    },
    resolveId(id) {
      return id === VIRTUAL_ID ? RESOLVED_ID : null;
    },
    load(id) {
      if (id !== RESOLVED_ID) return null;
      return `export default ${JSON.stringify(cache.clients, null, 2)};\n`;
    },
  };
}
