import { iDocsMeta, iDocsModuleIndex, iPluginContext } from "../../interface.js";
import { JsdocRegistry } from "./JsdocRegistry.js";
import { JsdocTransformer } from "./JsdocTransformer.js";
import { JsdocEntry } from "./JsdocEntry.js";
import { FileSystem } from "../../core/FileSystem.js";
import { basename, dirname } from "path";
import { OutputBundle } from "rolldown";

/**
 * Coordinates docs metadata extraction, export injection, and index generation.
 *
 * @summary
 * This service wraps the docs registry, applies JSDoc metadata rewrites during transforms,
 * and writes the generated module index files at the end of the build.
 */
export class JsdocService {
  /** @type {Map<string, iDocsMeta>} */
  readonly metadata: Map<string, iDocsMeta>;
  /** @type {string[]} */
  readonly entries: string[];
  /** @type {iPluginContext} */
  readonly context: iPluginContext;
  /** @type {iDocsModuleIndex} */
  readonly index: iDocsModuleIndex

  /**
   * @param context - Plugin context containing docs build settings.
   * @returns Configured docs service.
   * @summary
   * Instantiates the docs registry and caches its metadata, entry list, and module index.
   */
  constructor(context: iPluginContext) {
    this.context = context;
    const registry = new JsdocRegistry(context);

    this.metadata = registry.metadata;
    this.entries = registry.entries;
    this.index = registry.moduleIndex
  }


  /**
   * Resolves docs metadata for a Vite module identifier.
   *
   * @param id - Vite module identifier.
   * @returns Matching docs metadata when present.
   * @summary
   * The helper strips query parameters from Vite IDs and looks up the cleaned path inside the
   * cached docs metadata map.
   */
  getMetaForId(id: string): iDocsMeta | undefined {
    const cleanId = id.split("?")[0]; // Strip off query suffixes injected by Vite
    return this.metadata.get(cleanId);
  }

  /**
   * Injects export statements and normalizes global declarations for docs processing.
   *
   * @param code - Source code to rewrite.
   * @param id - Vite module identifier.
   * @returns Rewritten source code.
   * @summary
   * The method performs a global JSDoc normalization pass, discovers export symbols, and
   * converts server-side globals into exports when the module belongs to the docs workspace.
   */
  injectExport(code: string, id: string): string {
    const meta = this.getMetaForId(id);

    // Step 1: Normalize inline intersection tags across all comments first.
    code = JsdocTransformer.transformIntersectionTags(code);

    if (!meta) {
      return code;
    }

    // Step 2: Cache the export symbols discovered in the current module.
    const entry = JsdocEntry.detectExportSymbols(code);
    meta.exports = entry.map((f) => f.name);

    /*  console.log( "[injectExport]", basename(id), entry );  */

    if (this._isServerSource(id)) {
      code = JsdocEntry.convertGlobalsToExports(code, entry);
    }
    return code;
  }
  /**
   * Injects JSDoc module metadata into the current source file.
   *
   * @param code - Source code to rewrite.
   * @param id - Vite module identifier.
   * @returns Source code with module metadata injected.
   * @summary
   * The method walks the detected export list and applies `@memberof` plus `@see` metadata to
   * each symbol using the configured module or namespace name.
   */
  reformat(code: string, id: string): string {
    const meta = this.getMetaForId(id);
    if (!meta) {
      return code;
    }
    const targetGroup = meta.namespace || meta.module;
    if (targetGroup) {
      // Step 3: Apply metadata to every exported symbol discovered in the current file.
      for (const symbolName of meta?.exports as string[]) {
        code = JsdocTransformer.injectMetadata(code, symbolName, targetGroup);
      }
    }

    return code;
  }

  /**
   * Reorganizes docs build output into group folders and generates index files.
   *
   * @param bundle - Vite bundle used for the index creation flow.
   * @returns Moves files on disk and writes generated index files.
   * @summary
   * The method walks every docs group, moves emitted files into their group directories, and
   * writes generated re-export index files unless the group is a namespace group.
   */
  createEntryIndex(bundle: OutputBundle): void {

    if (!this.context?.docs?.enabled || this.context.vite?.compiler !== "docs") {
      return;
    }

    const tempDir = this.context.docs?.tempDir || ".docs-temp";

    // Step 1: Walk every docs group and move emitted files into the final group directory.

    for (const [groupName, files] of Object.entries(this.index)) {

      const groupDir = FileSystem.join(tempDir, groupName);

      FileSystem.ensureDirectory(groupDir);

      const indexEntries = [];

      for (const sourcePath of files) {

        const meta = this.metadata.get(sourcePath);

        if (!meta) continue;

        const fileName = basename(sourcePath);

        const emittedFile = FileSystem.join(tempDir, fileName);

        const targetFile = FileSystem.join(groupDir, fileName);

        if (FileSystem.exists(emittedFile)) {
          FileSystem.move(emittedFile, targetFile);
        }

        if (meta.exports?.length) {
          indexEntries.push(
            { importPath: `./${fileName}`, exports: meta.exports }
          );
        }
      }

      const firstMeta = this.metadata.get(files[0]);

      const isNamespace = firstMeta?.namespace === groupName;

      if (isNamespace) {
        continue;
      }

      const artifacts =
        JsdocEntry.createIndexFiles(
          groupName,
          `Auto-generated module index for ${groupName}`,
          indexEntries,
          groupDir
        );

      for (const artifact of artifacts) {

        FileSystem.ensureDirectory(dirname(artifact.path));

        FileSystem.write(artifact.path, artifact.code);
      }
    }
  }


  /**
   * Updates cached export metadata from a Vite bundle.
   *
   * @param bundle - Vite bundle used to refresh export lists.
   * @returns {void} Mutates the cached metadata in place.
   * @summary
   * The helper syncs bundle export names back into the docs metadata cache when a later pass
   * needs more accurate export information.
   */
  _updateExports(bundle: OutputBundle) {
    for (const fileName in bundle) {
      if (!Object.hasOwn(bundle, fileName) && bundle[fileName].type === "chunk") continue;
      const bundleId = (bundle[fileName] as any).facadeModuleId;
      if (this.metadata.has(bundleId)) {
        const meta = this.metadata.get(bundleId);
        if (meta) {
          meta.exports = (bundle[fileName] as any).exports;
        };
      }
    }
  }


  /**
   * Determines whether a Vite module originates from the server output tree.
   *
   * @param {string} id - Vite module identifier.
   * @returns {boolean} True when the module path points inside the configured output root.
   * @summary
   * The helper is used to decide whether global declarations should be converted into exports
   * during docs preprocessing.
   */
  private _isServerSource(id: string): boolean {
    return id.includes(this.context.paths?.outputRoot as string);
  }
}
