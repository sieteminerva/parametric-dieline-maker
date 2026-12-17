import { extname, basename } from "path";
import { iBuildRegistry, iGeneratedFileData, iPluginContext } from "../../interface.js";
import { FileSystem } from "../../core/FileSystem.js";
import { TransformUtils } from "../../core/TransformUtils.js";
import { OutputBundle } from "rolldown";

/**
 * Builds the registry index used by the Apps Script HTML pipeline.
 *
 * @summary
 * This service classifies bundle outputs into client and library groups, merges optional CSS
 * wrapper collections, and produces a unified lookup structure for manifests and dependency sorting.
 */
export class HtmlRegistry {
  /**
   * Plugin context used for path classification and output routing.
   *
   * @type {iPluginContext}
   */
  readonly context: any;

  /**
   * Creates a registry builder bound to the active plugin context.
   *
   * @param {iPluginContext} context - Plugin context containing file, path, and library settings.
   * @returns {HtmlRegistry} Configured registry builder.
   * @throws {TypeError} Throws if the provided context cannot be read during initialization.
   * @example
   * const registry = new HtmlRegistry(context);
   * const index = registry.load(bundle, cssCollections);
   * @summary
   * The constructor stores the context so the registry can classify build outputs consistently.
   */
  constructor(context: iPluginContext) {
    this.context = context;
  }

  /**
   * Converts a Vite bundle into a registry index for client and library outputs.
   *
   * @param {Record<string, any>} bundle - Vite bundle keyed by emitted file name.
   * @param {Record<string, iGeneratedFileData[]> | null} [cssCollections] - Optional grouped stylesheet outputs.
   * @returns {iBuildRegistry} Registry containing grouped indices, unified entries, and dependencies.
   * @throws {never} This method does not throw directly.
   * @example
   * const registry = registryBuilder.load(bundle, cssCollections);
   * @summary
   * The method classifies each emitted file by its original source location, stores a unified
   * lookup table, and merges CSS wrapper outputs when they are available.
   */
  load(bundle: OutputBundle, cssCollections?: Record<string, iGeneratedFileData[]> | null): iBuildRegistry {
    try {
      const registry: iBuildRegistry = {
        dependencies: {},
        index: { client: {}, library: {}, unified: {} },
        server: []
      };

      const clientDir = `${this.context.html?.dist ?? "client"}/`;
      const libraryDir = `${this.context.libraries?.dist ?? "library"}/`;
      const librarySourceMatch = this.context.libraries?.sourceMatch?.[0] ?? "";

      // Normalize source matches once on execution
      const normalizedLibMatch = librarySourceMatch ? FileSystem.normalize(librarySourceMatch) : "";

      // Step 1: Inspect every bundle item and resolve its target group.
      for (const fileName in bundle) {
        const item = bundle[fileName];
        const ext = extname(fileName);
        const fileBase = basename(fileName);

        const sourceIds: string[] = [];
        if (item.type === "chunk") {
          if (item.facadeModuleId) sourceIds.push(FileSystem.normalize(item.facadeModuleId));
          for (const moduleId of (item as any).moduleIds || []) sourceIds.push(FileSystem.normalize(moduleId));
          // A chunk that only re-exports another chunk carries no runtime code of its own.
          if (ext === ".js" && !TransformUtils.removeImportExport(item.code).trim()) continue;
        }

        // 1. Direct O(1) matching against the configuration file matrix
        const customFileConfig = this.context.files?.find((f: any) =>
          typeof f !== "string" && sourceIds.some((id) => id.endsWith(FileSystem.normalize(f.src)))
        );

        let targetRelativeDir: string;

        if (customFileConfig?.dist) {
          targetRelativeDir = FileSystem.normalize(customFileConfig.dist.replace(this.context.paths?.outputRoot + "/", ""));
        } else if (normalizedLibMatch && sourceIds.some((id) => id.includes(normalizedLibMatch))) {
          targetRelativeDir = libraryDir;
        } else {
          targetRelativeDir = clientDir;
        }

        // 2. Map group locations accurately
        const group = targetRelativeDir.startsWith("library") ? "library" : "client";

        // Mirror the exact keys expected by your server's include.js template
        const registryKey = ext === ".js" ? `${fileBase}.html` : fileBase;
        const finalTargetFile = FileSystem.normalize(targetRelativeDir, `${fileBase}.html`);

        registry.index[group][registryKey] = finalTargetFile;
        registry.index.unified[registryKey] = finalTargetFile;

      }

      // Step 2: Merge optional stylesheet wrapper outputs into the registry indices.
      if (cssCollections) this._update(registry, cssCollections);

      return registry;
    } catch (error) {
      console.error("[HtmlRegistry] Error in load:", error);
      throw error;
    }
  }

  /**
   * Injects stylesheet wrapper outputs into the registry buckets.
   *
   * @param {iBuildRegistry} registry - Registry object to mutate in place.
   * @param {Record<string, iGeneratedFileData[]>} cssCollections - Grouped stylesheet wrapper outputs.
   * @returns {void} This method mutates the provided registry in place.
   * @throws {never} This helper does not throw directly.
   * @example
   * registryBuilder["_update"](registry, cssCollections);
   * @summary
   * The helper merges file paths from the stylesheet collector into the correct client and
   * library buckets, while keeping the unified index in sync.
   */
  private _update(registry: iBuildRegistry, cssCollections: Record<string, iGeneratedFileData[]>) {
    // Shared internal helper to process an entire group list uniformly
    const mergeGroup = (gname: "library" | "client", files: iGeneratedFileData[], targetIndex: Record<string, string>) => {
      if (!files || files.length === 0) return;

      files.forEach((file) => {
        const fileName = basename(file.filepath); // e.g., "styles.css.html" or "Editor.css.html"
        const normalizedPath = FileSystem.join(gname, fileName); // e.g., "{client|library}/styles.css.html" or "Editor.css.html"
        targetIndex[fileName] = normalizedPath;
        registry.index.unified[fileName] = normalizedPath;
      });
    };

    // Run the repetitive logic via the clean helper
    mergeGroup("client", cssCollections.client, registry.index.client);
    mergeGroup("library", cssCollections.library, registry.index.library);
  }

  /**
   * Creates a lookup set of built file paths from the bundle.
   *
   * @param {Record<string, any>} bundle - Vite bundle keyed by emitted file name.
   * @returns {Set<string>} Normalized absolute file paths for chunk sources.
   * @throws {never} This helper does not throw directly.
   * @example
   * const builtFiles = registryBuilder["_createBuiltFileLookup"](bundle);
   * @summary
   * The helper collects facade module IDs from chunk items so later include generation can
   * distinguish emitted source files from treeshaken files.
   */
  private _createBuiltFileLookup(bundle: OutputBundle) {

    const lookup = new Set<string>();

    for (const chunk of Object.values(bundle) as any[]) {

      if (chunk.type !== "chunk" || !chunk.facadeModuleId) {
        continue;
      }

      lookup.add(FileSystem.normalize(chunk.facadeModuleId));
    }

    return lookup;
  }



  /**
   * Reads the on-disk server tree and returns a basename-to-path lookup map.
   *
   * @returns {Record<string, string>} Lookup table keyed by file basename.
   * @throws {never} This helper does not throw directly.
   * @example
   * const serverLookup = registryBuilder["_mapServerBase"]();
   * @summary
   * The helper scans the configured output tree, ignores documentation-style files, and
   * returns normalized paths keyed by basename for server-side include processing.
   */
  private _mapServerBase() {

    const ignoredExtensions = new Set(['.html', '.json', '.md']);

    const serverDir = this.context?.paths?.outputRoot as string;
    const files = FileSystem.listRecursive(
      serverDir,
      (file) => {
        const ext = extname(file).toLowerCase();
        return !ignoredExtensions.has(ext);
      });

    return files.reduce((acc: any, f) => (acc[basename(f)] = FileSystem.normalize(f), acc), {});
  }



  /**
   * Builds include entries for configured source files.
   *
   * @param {iBuildRegistry} registry - Registry object to mutate in place.
   * @param {Set<string>} builtFiles - Set of normalized paths that were actually emitted.
   * @returns {void} This method mutates the provided registry in place.
   * @throws {never} This helper does not throw directly.
   * @example
   * registryBuilder["_buildIncludes"](registry, builtFiles);
   * @summary
   * The helper assigns source files to client or library buckets, skips treeshaken JS files,
   * and routes explicit `dist` overrides before falling back to default folder mapping.
   */
  private _buildIncludes(
    registry: iBuildRegistry,
    builtFiles: Set<string>
  ) {

    const files = this.context.files ?? [];

    const clientDir = `${this.context.html?.dist ?? "client"}/`;

    const libraryDir = `${this.context.libraries?.dist ?? "library"}/`;

    const librarySourceMatch = this.context.libraries?.sourceMatch?.[0] ?? "";

    // console.log({ librarySourceMatch, libraryDir, clientDir })
    for (const file of files) {

      const source = typeof file === "string"
        ? { src: file }
        : file;


      if (!source?.src) {
        continue;
      }

      const src = FileSystem.normalize(source.src);
      const fileName = basename(src);
      const isCss = src.endsWith(".css");

      /*
       * Skip JS removed by treeshaking.
       */
      if (!isCss) {
        const absolute = FileSystem.normalize(this.context.root, src);
        if (!builtFiles.has(absolute)) {
          continue;
        }
      }

      let targetPath: string;

      /*
       * Explicit dist override.
       */
      if (source.dist) {
        // console.log(source.dist, context.html?.outDir)
        // TODO make strategies so config.path.*Root align with file src 
        // always check basename(config.files[i][src]) is on the {server|client|library} root
        targetPath = FileSystem.normalize(source.dist.replace(this.context.html?.outDir + "/", ""), fileName);
      }

      /*
       * Library asset.
       */

      else if (src.includes(`${librarySourceMatch}`) || src.startsWith(librarySourceMatch)) {
        targetPath = FileSystem.normalize(libraryDir, fileName);
      }

      /*
       * Client asset.
       */
      else {
        targetPath = FileSystem.normalize(clientDir, fileName);
      }

      this._allocate(registry, fileName, targetPath);
    }

    /*
     * Forced assets.
     */
    // for (const asset of context.html?.assets ?? []) {

    //   const fileName = basename(asset);

    //   const targetPath = asset.includes(librarySourceMatch)
    //     ? `${libraryDir}${fileName}`
    //     : `${clientDir}${fileName}`;

    //   this._allocate(registry, fileName, targetPath);
    // }
  }

  /**
   * Allocates a single file entry into the registry index structures.
   *
   * @param registry - Registry object to mutate in place.
   * @param fileName - File name key used in the registry maps.
   * @param targetPath - Normalized destination path for the file.
   * @returns - This method mutates the provided registry in place.
   * @throws {never} This helper does not throw directly.
   * @example
   * registryBuilder["_allocate"](registry, "main.js", "client/main.js");
   * @summary
   * The helper determines whether a target belongs to the client or library group and writes
   * the same mapping into both the grouped and unified indexes.
   */
  private _allocate(registry: iBuildRegistry, fileName: string, targetPath: string): void {

    const isLibrary = targetPath.startsWith("library/");

    const group = isLibrary ? "library" : "client";

    registry.index[group][fileName] = targetPath;

    // registry.includes[group].push(targetPath);

    registry.index.unified[fileName] = targetPath;

    // registry.includes.unified.push(targetPath);
  }


  /**
   * Sorts a file group according to dependency order.
   *
   * @param groupFiles - Relative file paths to sort.
   * @param fileDependencies - Optional dependency lookup keyed by basename.
   * @returns - Sorted relative paths in dependency-safe order.
   * @throws {never} This helper does not throw directly.
   * @example
   * const sorted = HtmlRegistry.sortGroupByDeps(groupFiles, dependencies);
   * @summary
   * The helper performs a depth-first dependency walk so CSS and JS wrappers can be emitted
   * in an order that respects their dependency relationships.
   */
  static sortGroupByDeps(groupFiles: string[], fileDependencies?: any): string[] {
    const byBaseName = new Map();
    for (const relativePath of groupFiles) {
      byBaseName.set(basename(relativePath), relativePath);
    }

    const result: any[] = [];
    const visiting = new Set();
    const visited = new Set();

    const visit = (relativePath: string) => {
      const baseName = basename(relativePath);
      if (visited.has(baseName)) return;
      if (visiting.has(baseName)) return;

      visiting.add(baseName);
      const dependencies = (fileDependencies[baseName] && fileDependencies[baseName].dependency) || [];
      for (const dependency of [...dependencies].sort((a, b) => a.localeCompare(b))) {
        const dependencyPath = byBaseName.get(dependency);
        if (dependencyPath) {
          visit(dependencyPath);
        }
      }
      visiting.delete(baseName);
      visited.add(baseName);
      result.push(relativePath);
    };

    for (const relativePath of [...groupFiles].sort((a, b) => a.localeCompare(b))) {
      visit(relativePath);
    }

    return result;
  }
}
