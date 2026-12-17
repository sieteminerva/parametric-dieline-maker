import { extname, basename, dirname } from "path";
import { UserConfig, BuildEnvironmentOptions, LibraryOptions } from "vite";
import { FileSystem } from "../../core/FileSystem.js";
import { HtmlTransformer } from "./HtmlTransformer.js";
import { HtmlRegistry } from "./HtmlRegistry.js";
import { HtmlDependency } from "./HtmlDependency.js";
import { HtmlManifest } from "./HtmlManifest.js";
import { HtmlStylesheet } from "./HtmlStylesheet.js";
import { iBuildFileConfig, iGeneratedFileData, iCompilerMode, iPluginContext } from "../../interface.js";
import type { OutputBundle } from "rolldown";


/**
 * Orchestrates configuration, transform, and output writing for the HTML build pipeline.
 *
 * @summary
 * This service prepares Vite build settings, rewrites entry modules when needed, compiles the
 * bundle through the HTML transformer, and writes the final artifacts plus manifest files.
 */
export class HtmlService {
  /** @type {iPluginContext} */
  readonly context: iPluginContext;
  /** @type {iCompilerMode} */
  readonly mode: iCompilerMode;
  /** @type {boolean} */
  readonly useCssBundle: boolean;

  /**
   * @param {iPluginContext} context - Plugin context with Vite, HTML, and path settings.
   * @param {boolean} [useCssBundle=false] - Enables the stylesheet collection pipeline.
   * @returns {HtmlService} Configured service instance.
   * @summary
   * Stores the current build context and caches the active compiler mode for later routing.
   */
  constructor(context: iPluginContext, useCssBundle: boolean = false) {
    this.context = context;
    this.useCssBundle = useCssBundle;
    this.mode = context.vite?.compiler || "multi";
  }

  /**
   * Rewrites the Vite build config for Apps Script output.
   *
   * @param userConfig - Original Vite user config.
   * @returns Updated build config.
   * @summary
   * Applies shared build defaults and then overlays mode-specific `single`, `page`, or `multi`
   * settings so Vite emits the expected bundle shape.
   */
  config(userConfig: UserConfig): UserConfig {
    // Step 1: Read the active Vite and path context once.
    const viteCtx = this.context.vite;
    const paths = this.context.paths;

    // Step 2: Define build defaults shared across all modes.
    const defaultBuildOptions: BuildEnvironmentOptions = {
      outDir: paths?.tempDir,
      emptyOutDir: true,
      minify: viteCtx?.minify,
      cssCodeSplit: true,
      copyPublicDir: false,
      rolldownOptions: {
        treeshake: true,
        output: {
          assetFileNames(chunkInfo) {
            console.log({ chunkInfo: chunkInfo.names });
            if (viteCtx?.compiler === "multi") {
              return "[name].css";
            }
            if (viteCtx?.compiler === "single" || viteCtx?.compiler === "page") {
              return "style[extname]";
            }

            return "[name].css";
          },
          cleanDir: true,
          dir: paths?.tempDir,
          preserveModules: true,
          esModule: true,
          exports: "named",
          comments: { jsdoc: true },
          topLevelVar: true,
          format: "es",
          minifyInternalExports: false
        },
      },
      lib: {} as LibraryOptions
    };

    // Step 3: Merge the defaults into the incoming config before mode-specific overrides.
    userConfig.build = {
      ...userConfig.build,
      ...defaultBuildOptions,
      outDir: FileSystem.resolve(process.cwd(), paths?.tempDir as string)
    };

    // Step 4: Apply compiler-specific build overrides.
    switch (viteCtx?.compiler) {
      case "single": {
        const singleOutputName = viteCtx?.singleOutputName as string;
        const singleEntries = (this.context.files || [])
          .map((file: any) => typeof file === "string" ? file : file.src)
          .filter((src: string) => (src.includes("page-") && /\.(?:js|jsx|ts|tsx)$/i.test(src)) || /types\.(?:js|jsx|ts|tsx)$/i.test(src));
        const hasTypeScriptEntry = singleEntries.some((src: string) => /\.(?:ts|tsx)$/i.test(src));
        const hasTsxEntry = singleEntries.some((src: string) => /\.tsx$/i.test(src));
        const bridgeName = hasTypeScriptEntry
          ? singleOutputName.replace(/\.(?:js|jsx)$/i, hasTsxEntry ? ".tsx" : ".ts")
          : singleOutputName;
        const singleFileName = FileSystem.join(paths?.sourceRoot as string, bridgeName);
        userConfig.build = {
          ...userConfig.build,
          cssMinify: true,
          cssCodeSplit: true,
          assetsInlineLimit: 0,
          lib: {
            name: viteCtx?.namespace,
            entry: this.entries("js", singleFileName) as string,
            formats: ["iife"],
            fileName(format, entryName) {
              return entryName + ".js";
            },

          } as LibraryOptions,
          rolldownOptions: {
            ...userConfig.build.rolldownOptions,
            output: {
              assetFileNames: "[name][extname]",
              codeSplitting: true,
              preserveModules: false,
              comments: false,
            }
          }
        };
        break;
      }
      case "page":
      case "multi":
        userConfig.build = {
          ...userConfig.build,
          lib: {
            entry: this.entries("js") as any,
            formats: ["es"],
          },
          rolldownOptions: {
            ...userConfig.build.rolldownOptions,
            output: {
              ...userConfig.build.rolldownOptions?.output,
              chunkFileNames: "[name].js",
              codeSplitting: true,
              preserveModules: false,
              comments: false
            }
          }
        };
        break;
    }

    return userConfig;
  }

  /**
   * Resolves entry points for JS or CSS sources and rewrites single-mode entry files.
   *
   * @param {"js" | "css"} [type="js"] - Source type to collect.
   * @param {string} [targetFile] - Required destination file when running in single mode.
   * @returns {string | string[] | Record<string, string>} Vite entry payload or rewritten entry file path.
   * @summary
   * Filters configured files by extension, resolves them to absolute paths, and in single mode
   * concatenates the selected JS sources into the generated bridge entry.
   */
  entries(type: "js" | "css" = "js", targetFile?: string): string | string[] | Record<string, string> {
    // Step 1: Normalize configured file definitions into source paths.
    const files: iBuildFileConfig[] = this.context.files || [];
    const getSrc = (file: any): string => typeof file === "string" ? file : file.src;

    // Step 2: Build an entry collection shaped for the current compiler mode.
    const entries = this.mode !== "multi"
      ? files
        .map(getSrc)
        .filter((src: string) => {
          if (type === "css") {
            return src.endsWith(".css");
          }
          return (src.includes("page-") && /\.(?:js|jsx|ts|tsx)$/i.test(src)) || /types\.(?:js|jsx|ts|tsx)$/i.test(src);
        })
        .map((src: string) => FileSystem.resolve(process.cwd(), src))
      : files.reduce<Record<string, string>>((acc: any, file: any) => {
        const fileSrc = getSrc(file);
        const ext = extname(fileSrc);

        if (type === "css" && ext !== ".css") return acc;
        if (type === "js" && ext === ".css") return acc;

        const baseName = basename(fileSrc, ext);
        acc[baseName] = FileSystem.resolve(process.cwd(), fileSrc);
        return acc;
      }, {});

    if (this.mode === "single") {
      if (!targetFile) throw new Error("Target required for 'single' mode");

      let code = "";
      const srcDir = dirname(targetFile as string);

      // Step 3: Prepend CSS imports and append every selected source file into the bridge.
      for (const entry of entries as string[]) {
        code = `import "./style.css"\n` + code;
        code += FileSystem.read(entry);
      }

      FileSystem.ensureDirectory(srcDir);
      console.log("Writing entry for singlefile on", basename(targetFile));
      FileSystem.write(targetFile as string, code);

      return targetFile;
    }

    return entries;
  }

  /**
   * Injects CSS imports into JavaScript or TypeScript entry code when bundling styles separately.
   *
   * @param {string} code - Source code to rewrite.
   * @param {string} id - Current Vite module identifier.
   * @returns {string | null} Rewritten code or `null` when no injection applies.
   * @summary
   * Selects the configured CSS sources, then injects imports only into the correct host entry
   * for the active compiler mode.
   */
  injectCssImport(code: string, id: string): string | null {
    // Step 1: Reject non-script files immediately.
    const ext = extname(id);
    if (ext !== ".js" && ext !== ".ts") return null;

    // Step 2: Resolve every configured CSS path once.
    const files = this.context.files || [];
    const getSrc = (file: any) => typeof file === "string" ? file : file.src;
    const cssPaths = files
      .map(getSrc)
      .filter((src) => src.endsWith(".css"))
      .map((src) => FileSystem.resolve(process.cwd(), src));

    if (cssPaths.length === 0) return null;

    const baseName = basename(id, ext);
    const singleOutputNameRaw = this.context.vite?.singleOutputName || "script.js";
    const singleOutputName = basename(singleOutputNameRaw, extname(singleOutputNameRaw));

    const formatImport = (p: string) => `import "${p.replace(/\\/g, "/")}";`;

    if (this.mode === "single" && baseName === singleOutputName) {
      const injections = cssPaths.map(formatImport).join("\n");
      console.log(`[Injecting Single Bundle] -> All stylesheets into ${baseName}${ext}`);
      return `${injections}\n${code}`;
    }

    if (this.mode === "page" && baseName.includes("page-")) {
      const pageEntries = files
        .map(getSrc)
        .filter((src) => src.includes("page-") && src.endsWith(".js"))
        .map((src) => basename(src, extname(src)));

      const firstPageEntryName = pageEntries[0];

      if (baseName === firstPageEntryName) {
        const injections = cssPaths.map(formatImport).join("\n");
        console.log(`[Injecting Page Bundle] -> Consolidated sheets hosted via primary entry: ${baseName}${ext}`);
        return `${injections}\n${code}`;
      }
    }

    if (this.mode === "multi") {
      const correlatedCss = cssPaths.find(p => basename(p, ".css") === baseName);
      if (correlatedCss) {
        console.log(`[Injecting Multi Correlated] -> ${baseName}.css paired into ${baseName}${ext}`);
        return `${formatImport(correlatedCss)}\n${code}`;
      }

      const jsBasenames = files
        .map(getSrc)
        .filter((src) => src.endsWith(".js") || src.endsWith(".ts"))
        .map((src) => basename(src, extname(src)));

      const globalStyleFilePaths = cssPaths.filter(p => !jsBasenames.includes(basename(p, ".css")));

      if (globalStyleFilePaths.length > 0) {
        if (baseName.includes("page-")) {
          const injections = globalStyleFilePaths.map(formatImport).join("\n");
          console.log(`[Injecting Multi Global] -> Hosting unmapped global sheets [${globalStyleFilePaths.map(p => basename(p)).join(", ")}] inside page entry: ${baseName}${ext}`);
          return `${injections}\n${code}`;
        }
      }
    }

    return null;
  }

  /**
   * Executes the HTML compilation pipeline for the provided Vite bundle.
   *
   * @param bundle - In-memory Vite bundle.
   * @returns {void} - Writes generated files to disk.
   * @summary
   * Builds the registry, dependencies, manifest, and generated HTML/CSS outputs, then writes
   * them to the configured output directories.
   */
  compile(bundle: OutputBundle): void {
    if (!this.mode) return;

    // Step 1: Create the downstream services needed for the build.
    const registryService = new HtmlRegistry(this.context);
    const dependenciesService = new HtmlDependency(this.context);
    const manifestService = new HtmlManifest(this.context);
    const transformer = new HtmlTransformer(this.context);

    // Step 2: Initialize safe empty collections to prevent null-pointer crashes.
    let cssCollections = { library: [], client: [] };
    const cssBundleOutputs: iGeneratedFileData[] = [];

    // Step 3: Transform the bundle into HTML wrapper outputs.
    const generatedHtmlFiles = (transformer as any)[this.mode](bundle, this.useCssBundle);

    // Step 4: Optionally harvest standalone CSS wrappers from disk.
    if (!this.useCssBundle) {
      const stylesheet = new HtmlStylesheet(this.context);
      cssCollections = stylesheet.load(this.mode) as any;
      cssBundleOutputs.push(...cssCollections.client, ...cssCollections.library);
    }

    // Step 5: Build registry, dependencies, and manifest payloads from the transformed bundle.
    const registry = registryService.load(bundle, cssCollections);
    registry.dependencies = dependenciesService.load(bundle, cssCollections);

    const manifestFile = manifestService.load(registry);
    const includeFile = manifestService.include(registry);

    // Step 6: Flush all generated artifacts to disk.
    this._writer([
      ...generatedHtmlFiles,
      ...cssBundleOutputs,
      manifestFile,
      includeFile
    ]);

    if (this.mode === "single") {
      // Step 7: Remove the temporary bridge entry file after output is written.
      this._removeSingleEntry();
    }
  }

  /**
   * Removes the generated bridge entry used by single-mode builds.
   *
   * @returns {void} Deletes the temp file when it exists.
   * @summary
   * Cleans up the temporary single-entry file so the final workspace only contains the
   * generated build artifacts.
   */
  _removeSingleEntry(): void {
    const outName = this.context.vite?.singleOutputName || "script.js";
    const hasTypeScriptEntry = (this.context.files || []).some((file: any) => {
      const src = typeof file === "string" ? file : file.src;
      return ((src.includes("page-") && /\.(?:ts|tsx)$/i.test(src)) || /types\.(?:ts|tsx)$/i.test(src));
    });
    const hasTsxEntry = (this.context.files || []).some((file: any) => {
      const src = typeof file === "string" ? file : file.src;
      return ((src.includes("page-") && /\.tsx$/i.test(src)) || /types\.tsx$/i.test(src));
    });
    const bridgeName = hasTypeScriptEntry
      ? outName.replace(/\.(?:js|jsx)$/i, hasTsxEntry ? ".tsx" : ".ts")
      : outName;
    const target = FileSystem.resolve(process.cwd(), this.context.paths?.sourceRoot || "", bridgeName);
    if (FileSystem.exists(target)) {
      FileSystem.remove(target);
    }
  }

  /**
   * Rewrites runtime adapter globals for single-mode bundles.
   *
   * @param compilerMode - Active compiler mode.
   * @param code - Source code to inspect.
   * @param id - Vite module identifier.
   * @returns {string | null} Rewritten code or `null` if no change is needed.
   * @summary
   * Limits the `globalThis` rewrite to the generated runtime adapter used by the single-file
   * compiler flow.
   */
  static transform(compilerMode: iCompilerMode, code: string, id: string): string | null {
    const sourceId = id.split("?")[0];
    if (compilerMode === "single" && basename(sourceId, extname(sourceId)) === "runtime-adapter") {
      return code.replace(/\bglobalThis\b/g, "globalThis.Client");
    }
    return code;
  }

  /**
   * Normalizes source and output root paths on the plugin context.
   *
   * @param {iPluginContext} context - Plugin context to normalize.
   * @returns {iPluginContext} The same context object with normalized paths.
   * @summary
   * Ensures the path schema is stable before the rest of the service runs.
   */
  private _normalizer(context: iPluginContext): iPluginContext {
    if (context.paths) {
      context.paths.sourceRoot = context.paths.sourceRoot ? FileSystem.normalize(context.paths.sourceRoot) : "src";
      context.paths.outputRoot = context.paths.outputRoot ? FileSystem.normalize(context.paths.outputRoot) : "dist";
    }
    return context;
  }

  /**
   * Writes generated payloads to disk after clearing the managed output folders.
   *
   * @param payloads - Files to persist.
   * @returns {void} Writes files and logs each emitted artifact.
   * @summary
   * Clears previous output, ensures parent directories exist, and writes each payload to disk.
   */
  private _writer(payloads: iGeneratedFileData[]): void {
    // Step 1: Clear stale output trees before writing fresh artifacts.
    FileSystem.clean(this.context.paths?.outputRoot as string, this.context.html?.dist as string);
    FileSystem.clean(this.context.paths?.outputRoot as string, this.context.libraries?.dist as string);

    // Step 2: Write each payload into its destination directory.
    for (const file of payloads) {
      if (!file.filepath) continue;
      FileSystem.ensureDirectory(dirname(file.filepath));
      FileSystem.write(file.filepath, file.content);
      console.log(`[AppsScript Build] Injected Asset: ->`, basename(file.filepath));
    }
  }

  /**
   * Dumps the in-memory bundle into the temp directory for debugging.
   *
   * @param bundle - Vite bundle to mirror to disk.
   * @returns {void} Writes debug files when a temp directory is configured.
   * @summary
   * Mirrors chunks and assets into the temp directory so the raw bundle can be inspected
   * independently of the final writer stage.
   */
  writeDebug(bundle: OutputBundle) {
    const tempDir = this.context.paths?.tempDir;
    if (tempDir) {
      // Step 1: Resolve the debug root and ensure it exists.
      const absoluteTempPath = FileSystem.resolve(process.cwd(), tempDir);
      FileSystem.ensureDirectory(absoluteTempPath);

      console.log(`\n[AppsScript Debug] Exposing in-memory bundle assets to: ${tempDir}/`);

      // Step 2: Write each chunk or asset into the mirrored temp tree.
      for (const fileName in bundle) {
        const item = bundle[fileName];
        const targetDiskPath = FileSystem.join(absoluteTempPath, fileName);

        FileSystem.ensureDirectory(dirname(targetDiskPath));

        if (item.type === "chunk") {
          FileSystem.write(targetDiskPath, item.code);
          console.log(`   -> Dumped JS Chunk: ${fileName}`);
        } else if (item.type === "asset" && typeof item.source === "string") {
          FileSystem.write(targetDiskPath, item.source);
          console.log(`   -> Dumped Asset: ${fileName}`);
        }
      }

      console.log(`[AppsScript Debug] Raw asset freeze complete.\n`);
    }
  }
}
