import { iBuildRegistry, iGeneratedFileData, iPluginContext } from "../../interface.js";
import { FileSystem } from "../../core/FileSystem.js";

/**
 * Produces manifest and include files for the HTML build pipeline.
 *
 * @summary
 * This service serializes the build registry into a manifest JSON file and a template-backed
 * include file so the Apps Script runtime can consume generated asset maps consistently.
 */
export class HtmlManifest {
  /**
   * Plugin context used for output, manifest, and include path resolution.
   *
   * @type {iPluginContext}
   */
  readonly context: iPluginContext;

  /**
   * Creates a manifest generator bound to the current build context.
   *
   * @param {iPluginContext} context - Plugin context containing output and template paths.
   * @returns {HtmlManifest} Configured manifest generator.
   * @throws {TypeError} Throws if the provided context cannot resolve output paths.
   * @example
   * const manifest = new HtmlManifest(context);
   * const file = manifest.load(registry);
   * @summary
   * The constructor stores the context and prepares the service for manifest and include file
   * generation.
   */
  constructor(context: iPluginContext) {
    this.context = context;
  }

  /**
   * Serializes the build registry into a JSON manifest file.
   *
   * @param {iBuildRegistry} registry - Complete build registry containing indices and dependencies.
   * @returns {iGeneratedFileData} Generated manifest file payload.
   * @throws {never} This method does not throw directly.
   * @example
   * const manifestFile = manifest.load(registry);
   * @summary
   * The method converts the registry into a stable JSON payload, groups entries by section, and
   * writes the manifest to the configured output root.
   */
  load(registry: iBuildRegistry): iGeneratedFileData {
    try {
      // Step 1: Resolve the absolute manifest file path under the output root.
      const filepath = FileSystem.path(this.context.paths?.outputRoot as string)
        .join(this.context.paths?.manifestFile as string)
        .resolve();

      // Step 2: Gather grouped registry sections while skipping the unified aggregate.
      const groups: Record<string, any> = {};
      for (const section in registry.index) {
        if (section === "unified") continue;
        groups[section] = registry.index[section as "library" | "client"];
      }

      // Step 3: Build the JSON payload that will be written to disk.
      const content = {
        generatedAt: new Date().toISOString(),
        rootDir: FileSystem.relative(process.cwd(), this.context.paths?.outputRoot as string || "src-server"),
        groups,
        files: registry.index.unified,
      };

      return { filepath, content: JSON.stringify(content, null, 2) };
    } catch (error) {
      console.error("[HtmlManifest] Error in load:", error);
      throw error;
    }
  }

  /**
   * Renders the include template that embeds registry data into Apps Script.
   *
   * @param {iBuildRegistry} registry - Complete build registry containing indices and dependencies.
   * @returns {iGeneratedFileData} Generated include file payload.
   * @throws {never} This method does not throw directly.
   * @example
   * const includeFile = manifest.include(registry);
   * @summary
   * The method loads the template asset, injects JSON snapshots for the registry and dependency
   * graph, and returns the rendered include file for build output.
   */
  include(registry: iBuildRegistry): iGeneratedFileData {
    try {
      // Step 1: Resolve the include file path under the configured output root.
      const paths = this.context.paths;
      const filepath = FileSystem.path(paths?.outputRoot as string)
        .join(paths?.includeFile as string)
        .resolve();

      // Step 2: Load the template and replace the registry placeholders.
      const template = FileSystem.read(FileSystem.fromMeta(import.meta.url, "template") as string);

      const content = template
        .replace("{{fileIndexJson}}", () => JSON.stringify(registry.index, null, 2))
        .replace("{{fileDependencyJson}}", () => JSON.stringify(registry.dependencies, null, 2))
        .replace("{{cdnJson}}", () => JSON.stringify(this.cdnAssets(), null, 2));

      return { filepath, content };
    } catch (error) {
      console.error("[HtmlManifest] Error in include:", error);
      throw error;
    }
  }

  /**
   * Renders the `cdn` block of `build.config.json` into literal tags.
   *
   * @returns {{styles: string[], scripts: string[]}} Tags to prepend on every page.
   * @example
   * const { styles, scripts } = manifest.cdnAssets();
   * @summary
   * One pass over the config keeps version bumps to a single edit: `base` is
   * resolved once with the `{version}` token, then every file becomes a tag.
   */
  cdnAssets(): { styles: string[]; scripts: string[] } {
    const styles: string[] = [];
    const scripts: string[] = [];

    for (const key in this.context.cdn || {}) {
      const entry = this.context.cdn?.[key];
      if (!entry?.base) continue;

      const base = entry.base.replace("{version}", entry.version || "");

      for (const file of entry.styles || []) {
        styles.push(`<link rel="stylesheet" href="${base}${file}" />`);
      }

      for (const file of entry.scripts || []) {
        scripts.push(`<script src="${base}${file}"></script>`);
      }
    }

    return { styles, scripts };
  }
}
