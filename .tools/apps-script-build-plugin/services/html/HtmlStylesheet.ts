import { basename } from "path";
import { FileSystem } from "../../core/FileSystem.js";
import { TransformUtils } from "../../core/TransformUtils.js";
import { iPluginContext, iHtmlConfig, iCompilerMode, iGeneratedFileData } from "../../interface.js";

/**
 * Collects and emits stylesheet wrappers for Apps Script HTML output.
 *
 * @summary
 * This service reads CSS sources from the configured workspace, merges them when
 * needed, and emits one or more `.html` wrapper files containing `<style>` tags.
 * It supports single, page, and multi compiler modes with different output layouts.
 */
export class HtmlStylesheet {
  /**
   * Full plugin execution context used for filesystem and routing decisions.
   *
   * @type {iPluginContext}
   */
  readonly context: iPluginContext;
  /**
   * Active HTML configuration resolved from the plugin context.
   *
   * @type {iHtmlConfig}
   */
  readonly config: iHtmlConfig;
  /**
   * Absolute output directory for generated stylesheet wrappers.
   *
   * @type {string}
   */
  private readonly outDir: string;
  /**
   * Base stylesheet filename used for merged CSS output.
   *
   * @type {string}
   */
  globalStyleFile: string = "style.css"

  /**
   * Creates a stylesheet collector bound to the provided plugin context.
   *
   * @param context - Plugin context containing source, output, and library settings.
   * @returns Configured stylesheet collector.
   * @throws {TypeError} Throws if output paths cannot be resolved from the provided context.
   * @example
   * const stylesheet = new HtmlStylesheet(context);
   * const outputs = stylesheet.load("page");
   * @summary
   * The constructor resolves the output directory once and keeps the context for later
   * compiler-mode specific stylesheet harvesting.
   */
  constructor(context: iPluginContext) {
    this.context = context;
    this.config = context.html || {};
    this.outDir = FileSystem.resolve(process.cwd(), context.paths?.outputRoot || "dist");
    // this.globalStyleFile
  }

  /**
  * Routes stylesheet collection work to the correct compiler-mode implementation.
  *
  * @param {iCompilerMode} mode - Compiler mode to execute.
  * @returns {Record<"client" | "library", iGeneratedFileData[]>} Grouped stylesheet outputs.
  * @throws {never} This method does not throw directly.
  * @example
  * const grouped = stylesheet.load("multi");
  * @summary
  * The method normalizes mode-specific results into `client` and `library` buckets so the
  * caller can merge them into the broader build registry without additional routing logic.
  */
  load(mode: iCompilerMode): Record<"client" | "library", iGeneratedFileData[]> {
    const result: Record<"client" | "library", iGeneratedFileData[]> = {
      library: [],
      client: []
    };

    if (mode === "single" || mode === "page") {
      // Step 1: Consolidate everything into the client bucket for shared-output modes.
      // Single and Page tracks explicitly consolidate styles entirely to the user-facing client tier
      result.client = mode === "single" ? this.single() : this.page();
      return result;
    }

    if (mode === "multi") {
      // Step 2: Split the per-file results back into library and client buckets.
      const allMultiOutputs = this.multi();
      const libraryDir = this.context.libraries?.dist || "library";

      allMultiOutputs.forEach(file => {
        // Evaluate destination directory matching signature paths to filter targets natively
        if (file.filepath.includes(libraryDir)) {
          result.library.push(file);
        } else {
          result.client.push(file);
        }
      });
    }

    return result;
  }

  // =========================================================================
  // COMPILER MODE ROUTERS
  // =========================================================================

  /**
   * Collects CSS for the single-file compiler mode.
   *
   * @param {void} - This mode does not require additional arguments.
   * @returns {iGeneratedFileData[]} One merged stylesheet wrapper or an empty array.
   * @throws {never} This method does not throw directly.
   * @example
   * const outputs = stylesheet.single();
   * @summary
   * The method scans configured CSS files, merges them into one stylesheet string, and wraps
   * the result in a single HTML file under the client output directory.
   */
  single(): iGeneratedFileData[] {
    // Step 1: Merge every discovered stylesheet into one string payload.
    const combinedCSS = this._collectCssFiles("single") as string;
    if (!combinedCSS) return [];

    const clientDir = this.config.dist || "client";
    // Step 2: Emit the merged stylesheet wrapper at the shared client location.
    return [{
      filepath: FileSystem.join(this.outDir, clientDir, `${this.globalStyleFile}.html`),
      content: TransformUtils.wrapInTag(combinedCSS, "style")
    }];
  }

  /**
   * Collects CSS for the page compiler mode.
   *
   * @param {void} - This mode does not require additional arguments.
   * @returns {iGeneratedFileData[]} One merged stylesheet wrapper or an empty array.
   * @throws {never} This method does not throw directly.
   * @example
   * const outputs = stylesheet.page();
   * @summary
   * The method works like single mode but is intended for page-oriented builds where a
   * single global stylesheet is shared across all rendered page wrappers.
   */
  page(): iGeneratedFileData[] {
    // Step 1: Merge the configured CSS sources into one stylesheet payload.
    const combinedCSS = this._collectCssFiles("page") as string;
    if (!combinedCSS) return [];

    const clientDir = this.config.dist || "client";
    // Step 2: Emit the shared stylesheet wrapper into the page output root.
    return [{
      filepath: FileSystem.join(this.outDir, clientDir, `${this.globalStyleFile}.html`),
      content: TransformUtils.wrapInTag(combinedCSS, "style")
    }];
  }

  /**
   * Collects CSS for the multi-file compiler mode.
   *
   * @param {void} - This mode does not require additional arguments.
   * @returns {iGeneratedFileData[]} One wrapper per CSS source file.
   * @throws {never} This method does not throw directly.
   * @example
   * const outputs = stylesheet.multi();
   * @summary
   * The method preserves file-level CSS separation, then routes each wrapper to the client
   * or library output bucket based on the configured source matching rules.
   */
  multi(): iGeneratedFileData[] {
    const outputs: iGeneratedFileData[] = [];
    const clientDir = this.config.dist || "client";
    const libraryDir = this.context.libraries?.dist || "library";
    const librarySourceMatch = this.context.libraries?.sourceMatch?.[0] ?? "";
    const normalizedLibMatch = librarySourceMatch ? FileSystem.normalize(librarySourceMatch) : "";

    // Step 1: Collect every CSS file path that matches the configured workspace filter.
    const cssFiles = this._collectCssFiles("multi") as string[];

    // Step 2: Route each stylesheet wrapper to its appropriate destination folder.
    for (const cssFile of cssFiles) {
      const fileName = basename(cssFile);
      const normalizedPath = FileSystem.normalize(cssFile);

      const customFileConfig = this.context.files?.find((f: any) =>
        typeof f !== "string" && normalizedPath.endsWith(FileSystem.normalize(f.src))
      );

      let targetPath = clientDir;
      if (customFileConfig?.dist) {
        targetPath = customFileConfig.dist.replace(this.context.paths?.outputRoot + "/", "");
      } else if (normalizedLibMatch && normalizedPath.includes(normalizedLibMatch)) {
        targetPath = libraryDir;
      }

      outputs.push({
        filepath: FileSystem.join(this.outDir, targetPath, `${fileName}.html`),
        content: TransformUtils.wrapInTag(FileSystem.read(cssFile), "style")
      });
    }

    return outputs;
  }

  /**
   * Scans the workspace for CSS files and returns either merged CSS or raw file paths.
   *
   * @param {iCompilerMode} mode - Compiler mode used to decide merge versus raw return.
   * @param {(f: string) => boolean} [condition] - Optional file filter predicate for the scanner.
   * @returns {string | string[]} Merged CSS text for single/page modes or file paths for multi mode.
   * @throws {never} This method does not throw directly.
   * @example
   * const merged = stylesheet["_collectCssFiles"]("single");
   * @summary
   * The helper walks the configured source tree once, filters CSS files, and either merges
   * their contents into a single stylesheet string or returns the discovered file list.
   */
  private _collectCssFiles(mode: iCompilerMode, condition: (f: string) => boolean = (f: string) => f.endsWith(".css")): string | string[] {
    const content = FileSystem.listRecursive(this.config.src as string, condition);

    return mode !== "multi"
      ? TransformUtils.mergeCssRootToTop(content.reverse().map((file) => FileSystem.read(file)).join("\n"))
      : content;
  }

}
