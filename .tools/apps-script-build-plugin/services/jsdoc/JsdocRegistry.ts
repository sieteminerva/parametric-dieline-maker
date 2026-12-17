import { statSync } from "fs";

import { FileSystem } from "../../core/FileSystem.js";
import { iDocsMeta, iDocsModuleIndex, iPluginContext } from "../../interface.js";

/**
 * Collects docs entry files and groups them into a module index.
 *
 * @summary
 * This registry reads configured docs entries, extracts namespace and module metadata, and
 * stores the results in lookup structures used by the docs build service.
 */
export class JsdocRegistry {
  /** @type {string[]} */
  readonly entries: string[];
  /** @type {Map<string, iDocsMeta>} */
  readonly metadata: Map<string, iDocsMeta>;
  /** @type {iDocsModuleIndex} */
  readonly moduleIndex: iDocsModuleIndex;

  /**
   * @param {iPluginContext} context - Plugin context containing docs entry configuration.
   * @returns {JsdocRegistry} Configured docs registry.
   * @summary
   * Loads docs source files once and caches the resulting metadata and module index maps.
   */
  constructor(context: iPluginContext) {
    const registry = this._load(context);
    this.entries = registry.entries;
    this.metadata = registry.metadata;
    this.moduleIndex = registry.moduleIndex;
  }

  /**
   * Loads docs entries from the configured sources.
   *
   * @param {iPluginContext} context - Plugin context containing docs source settings.
   * @returns {{ entries: string[]; metadata: Map<string, iDocsMeta>; moduleIndex: iDocsModuleIndex }} Loaded registry data.
   * @summary
   * Resolves each docs source, reads the source code, detects namespaces, and groups the files
   * into module buckets for later docs generation.
   */
  private _load(context: iPluginContext): {
    entries: string[];
    metadata: Map<string, iDocsMeta>;
    moduleIndex: iDocsModuleIndex;
  } {
    try {
      const configEntries = context.docs?.entries || [];
      const entries: string[] = [];
      const metadata = new Map<string, iDocsMeta>();
      const moduleIndex: iDocsModuleIndex = {};

      // Step 1: Expand each configured docs entry into concrete source files.
      for (const config of configEntries) {
        const src = FileSystem.resolve(config.src);
        const defaultModule = config.moduleName || "";

        const files: string[] = statSync(src).isFile()
          ? [src]
          : FileSystem.listRecursiveX(src, undefined, {
            includes: config.includes || [],
            excludes: config.excludes || [],
          });

        for (const file of files) {
          const cleanFile = FileSystem.resolve(file);
          const code = FileSystem.read(cleanFile);
          const namespaceMatch = code.match(/\/\*\*(?:[\s\S]*?)@namespace\s+([A-Za-z0-9_$.]+)/m);

          const meta: iDocsMeta = {
            path: cleanFile,
            module: defaultModule || undefined,
          };

          if (namespaceMatch) {
            meta.namespace = namespaceMatch[1];
            delete meta.module;
          }

          metadata.set(cleanFile, meta);
          entries.push(cleanFile);

          const group = meta.namespace || meta.module || "global";
          if (!moduleIndex[group]) {
            moduleIndex[group] = [];
          }
          moduleIndex[group].push(cleanFile);
        }
      }

      return { entries, metadata, moduleIndex };
    } catch (error) {
      console.error("[JsdocRegistry] Error in _load:", error);
      throw error;
    }
  }
}
