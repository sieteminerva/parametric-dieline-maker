import type { Plugin } from "vite";
import { PluginConfig } from "./config/PluginConfig.js";
import type { iBuildConfig, iCompilerMode, iPluginContext } from "./interface.js";
import { AppsScriptDocsEntryGenerator } from "./services/jsdoc/index.js";
import { FileSystem } from "./core/FileSystem.js";
import { AppsScriptBuildPlugin } from "./services/html/index.js";
import { extname } from "node:path";
import { TsService } from "./services/ts/TsService.js";
import { TestGateService } from "./services/tests/TestGateService.js";
import { LibraryService } from "./services/library/LibraryService.js";

interface iGasMode {
  mode: "gas";
  typescript: boolean;
  compiler: iCompilerMode;
}

/**
 * No client entries to bundle: TS already emitted the server tree. Gives Vite an empty
 * virtual entry and disables writing so `build:gas:ts:*` succeeds without an HTML phase.
 */
function serverOnlyPlugin(): Plugin {
  const id = "virtual:aio-server-only";
  return {
    name: "apps-script-server-only",
    resolveId(source) {
      if (source === id) return "\0" + id;
    },
    load(source) {
      if (source === "\0" + id) return "export {};";
    },
    config(userConfig) {
      userConfig.build = {
        ...userConfig.build,
        write: false,
        emptyOutDir: false,
        copyPublicDir: false,
        rolldownOptions: { ...(userConfig.build?.rolldownOptions || {}), input: id },
      };
      return userConfig;
    },
  };
}

const getMode = (whole = ""): iGasMode | undefined => {
  const [mode, firstOption, secondOption] = whole.split(":");
  if (mode !== "gas") return undefined;

  const typescript = firstOption === "ts";
  const compiler = (typescript ? secondOption : firstOption) || "multi";
  if (!["single", "page", "multi", "docs"].includes(compiler)) {
    throw new Error(`Unsupported Apps Script compiler mode: ${whole}`);
  }

  return { mode: "gas", typescript, compiler: compiler as iCompilerMode };
};

export function appsScriptPluginContainer(overrides: any): Plugin[] {
  const pluginConfig = FileSystem.readJson(FileSystem.resolve(process.cwd(), "build.config.json")) as iBuildConfig;

  const app = getMode(overrides.mode);
  const config = PluginConfig.get(pluginConfig, overrides);

  // Keep existing build.config.json entries working when a source is migrated from JS to TS.
  // Vite compiles the resolved TS entry; this only resolves the configured source path.
  config.files = (config.files || []).map((file: any) => {
    const source = typeof file === "string" ? file : file?.src;
    if (!source || FileSystem.exists(FileSystem.resolve(process.cwd(), source))) return file;

    const extension = extname(source);
    if (extension && ![".js", ".jsx", ".ts", ".tsx"].includes(extension.toLowerCase())) return file;
    const stem = extension ? source.slice(0, -extension.length) : source;
    const candidates = extension
      ? [".ts", ".tsx", ".js", ".jsx"].filter((candidate) => candidate !== extension).map((candidate) => `${stem}${candidate}`)
      : [".ts", ".tsx", ".js", ".jsx"].map((candidate) => `${source}${candidate}`);
    const resolved = candidates.find((candidate) => FileSystem.exists(FileSystem.resolve(process.cwd(), candidate)));

    if (!resolved) return file;
    return typeof file === "string" ? resolved : { ...file, src: resolved };
  });

  const context: iPluginContext = {
    root: process.cwd(),
    ...config,
    vite: { ...config.vite, mode: app?.mode, compiler: app?.compiler },
    paths: pluginConfig.paths || {},
    cdn: pluginConfig.cdn || {},
    tests: pluginConfig.tests || {},
    groups: {
      library: config.libraries || {},
      client: config.html || {}
    },
    cache: new Map()
  };

  const plugin: Plugin[] = [];

  // `clasp push` ships whatever the ignore rules allow, so the gate runs on every build.
  const testGate = new TestGateService(context);
  plugin.push({
    name: "apps-script-test-gate",
    enforce: "pre",
    apply: "build",
    buildStart() {
      testGate.apply();
    },
  });

  if (app?.typescript) {
    const tsService = new TsService(context);
    // Emit JS into the existing source trees before the HTML plugin resolves build.config entries.
    const compiledClientFiles = tsService.compile();
    const configuredSources = new Set((context.files || []).map((file: any) =>
      FileSystem.normalize(typeof file === "string" ? file : file.src)
    ));

    for (const src of compiledClientFiles) {
      const normalizedSource = FileSystem.normalize(FileSystem.relative(context.root, src));
      if (!configuredSources.has(normalizedSource)) {
        context.files?.push({ src: normalizedSource });
      }
    }
  }

  // Vendors are written once the HTML phase has finished (it clears the library
  // folder), so `libraries` has one owner whether or not there are client entries.
  const library = new LibraryService(context);

  const hasClientEntries = (context.files?.length ?? 0) > 0;
  if (app?.compiler === "docs") plugin.push(AppsScriptDocsEntryGenerator(context));
  else if (hasClientEntries) plugin.push(AppsScriptBuildPlugin(context));
  else {
    // No HTML phase: drop artifacts a previous client build may have left behind.
    const outputRoot = FileSystem.resolve(context.root, context.paths?.outputRoot || "src-server");
    for (const dir of [context.libraries?.dist || "library", context.html?.dist || "client"]) {
      FileSystem.removeRecursive(FileSystem.join(outputRoot, dir));
    }
    FileSystem.remove(FileSystem.join(outputRoot, context.paths?.includeFile || "include.js"));
    FileSystem.remove(FileSystem.join(outputRoot, context.paths?.manifestFile || ".build-manifest.json"));
    plugin.push(serverOnlyPlugin());
  }

  // Pushed last so its hook runs after the HTML writer filled the output root.
  plugin.push({
    name: "apps-script-library",
    async generateBundle() {
      await library.compile();
    },
  });

  return plugin;
}


