import { basename } from "path";
import { iGeneratedFileData, iCompilerMode, iPluginContext } from "../../interface.js";
import { OutputBundle } from "rolldown";

/**
 * Derives dependency relationships between generated HTML and CSS artifacts.
 *
 * @summary
 * This service scans the Vite bundle, removes duplicate dependency edges, and optionally
 * injects CSS output relationships so the registry can sort files in a stable order.
 */
export class HtmlDependency {
  /**
   * Full plugin execution context used for compiler mode decisions.
   *
   * @type {iPluginContext}
   */
  readonly context: iPluginContext;
  /**
   * Compiler mode used to determine CSS mapping behavior.
   *
   * @type {iCompilerMode}
   */
  readonly mode: iCompilerMode;

  /**
   * Creates a dependency resolver for the active build context.
   *
   * @param context - Plugin context containing compiler and path settings.
   * @returns Configured dependency resolver.
   * @throws {TypeError} Throws if compiler settings cannot be read from the provided context.
   * @example
   * const dependency = new HtmlDependency(context);
   * const graph = dependency.load(bundle, cssCollections);
   * @summary
   * The constructor stores the plugin context and caches the current compiler mode for later
   * dependency mapping.
   */
  constructor(context: iPluginContext) {
    this.context = context;
    this.mode = context.vite?.compiler || "multi" as iCompilerMode;
  }

  /**
   * Builds a dependency graph for JS chunks and optional stylesheet collections.
   *
   * @param {Record<string, any>} bundle - Vite bundle keyed by emitted file name.
   * @param {Record<"client" | "library", iGeneratedFileData[]> | null} [cssCollections] - Optional CSS output groups.
   * @returns {Record<string, any>} Dependency graph keyed by chunk file base name.
   * @throws {never} This method does not throw directly.
   * @example
   * const graph = dependency.load(bundle, cssCollections);
   * @summary
   * The method deduplicates chunk import paths, derives CSS links by bundle stem, and merges
   * any precomputed CSS collections into the final dependency graph.
   */
  load(bundle: OutputBundle, cssCollections?: Record<"client" | "library", iGeneratedFileData[]> | null): Record<string, any> {
    try {
      const graph: Record<string, { dependency: string[] }> = {};

      // Step 1: Inspect each chunk and capture its unique JS dependencies.
      for (const fileName in bundle) {
        const chunk = bundle[fileName];
        if (chunk.type !== "chunk") continue;

        const fileBase = basename(fileName);

        // 1. Initialize a Set to instantly prune all duplicate dependencies
        const uniqueDeps = new Set<string>();

        // 2. Loop through imports and capture clean file names
        for (const importPath of chunk.imports) {
          const depName = basename(importPath);

          // Prevent a file from tracking itself as a dependency edge
          if (depName !== fileBase) {
            uniqueDeps.add(depName);
          }
        }

        // 3. Append companion CSS files if they share the same base stem
        const stem = fileBase.replace(/\.[^/.]+$/, "");
        const hasMatchingCss = Object.keys(bundle).some(
          (name) => name.endsWith(".css") && basename(name, ".css") === stem
        );

        if (hasMatchingCss) {
          uniqueDeps.add(`${stem}.css`);
        }

        // 4. Map the de-duplicated array into the final schema
        graph[fileBase] = {
          dependency: Array.from(uniqueDeps)
        };
      }

      // Step 2: Merge stylesheet relationships when CSS collection data is available.
      if (cssCollections) this._update(graph, this._mapCss(bundle, cssCollections));

      return graph;
    } catch (error) {
      console.error("[HtmlDependency] Error in load:", error);
      throw error;
    }
  }

  /**
   * Maps CSS wrapper outputs back to their owning JS chunks.
   *
   * @param bundle - Vite bundle keyed by emitted file name.
   * @param cssCollections - Grouped CSS wrappers.
   * @returns - CSS file names keyed by JS chunk base name.
   * @throws {never} This helper does not throw directly.
   * @example
   * const mapping = dependency["_mapCss"](bundle, cssCollections);
   * @summary
   * The helper turns stylesheet outputs into a lookup table so page and library chunks can be
   * assigned the correct CSS artifacts during dependency sorting.
   */
  private _mapCss(bundle: OutputBundle, cssCollections: Record<"client" | "library", iGeneratedFileData[]>): Record<string, string[]> {
    const cssMappings: Record<string, string[]> = {};

    // Helper to extract base filenames (e.g., "styles.css") out of the generated collection item
    const clientCssFileNames = cssCollections.client.map(c => basename(c.filepath, ".html"));
    const libraryCssFileNames = cssCollections.library.map(c => basename(c.filepath, ".html"));

    for (const fileName in bundle) {
      if (bundle[fileName].type !== "chunk") continue;

      const fileBase = basename(fileName);
      cssMappings[fileBase] = [];

      if (fileBase.includes("page-") || this.mode === "single") {
        // If it's a client page template, link all mapped client styles
        cssMappings[fileBase].push(...clientCssFileNames);
      } else {
        // If it's a non-page component, cross-check and link against available library components
        const jsStem = fileBase.replace(/\.[^/.]+$/, "");
        const matchingLibCss = libraryCssFileNames.find(libName => basename(libName, ".css") === jsStem);
        if (matchingLibCss) {
          cssMappings[fileBase].push(matchingLibCss);
        }
      }
    }
    return cssMappings;
  }

  /**
   * Adds CSS dependencies to the existing graph entries.
   *
   * @param {Record<string, { dependency: string[] }>} graph - Existing dependency graph to mutate.
   * @param {Record<string, string[]>} cssMappings - CSS file names grouped by chunk base name.
   * @returns {void} This method mutates the provided graph in place.
   * @throws {never} This helper does not throw directly.
   * @example
   * dependency["_update"](graph, cssMappings);
   * @summary
   * The helper walks every graph entry, appends missing CSS file names, and preserves the
   * existing dependency order while avoiding duplicates.
   */
  private _update(graph: Record<string, { dependency: string[] }>, cssMappings: Record<string, string[]>): void {
    for (const fileKey in graph) {
      // Look up if this specific JS chunk needs any CSS injected
      const manualCssDeps = cssMappings[fileKey];

      if (manualCssDeps && manualCssDeps.length > 0) {
        const deps = graph[fileKey].dependency;
        manualCssDeps.forEach(cssFile => {
          if (!deps.includes(cssFile)) {
            deps.push(cssFile);
          }
        });
      }
    }
  }
}
