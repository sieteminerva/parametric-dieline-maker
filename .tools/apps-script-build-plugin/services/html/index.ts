import { Plugin, UserConfig } from "vite";
import { iPluginContext } from "../../interface.js";
import { HtmlService } from "./HtmlService.js";
import { OutputBundle } from "rolldown";

/**
 * Creates the Apps Script HTML build plugin for Vite.
 *
 * @param {iPluginContext} context - Plugin context containing mode, paths, and feature flags.
 * @returns {Plugin} Vite plugin instance.
 * @summary
 * The plugin wires HTML compilation into Vite build hooks, delegates config and transforms to
 * `HtmlService`, and cleans the generated bundle after the build completes.
 */
export function AppsScriptBuildPlugin(context: iPluginContext): Plugin {

  if (context.vite?.compiler !== "docs") {
    console.log("Running Apps Script Build Plugin")
    console.log("[MODE]:", context.vite?.mode);
    console.log("[COMPILER MODE]", context.vite?.compiler)
  }

  const compiler = new HtmlService(context);

  return {

    name: "apps-script-build-plugin",
    apply: "build",

    /**
     * Receives the resolved Rolldown options object during plugin initialization.
     *
     * @param cfg - Rolldown options object.
     * @returns This hook is used only for inspection.
     * @summary
     * The hook is currently a no-op and exists as a convenient inspection point for future
     * build configuration debugging.
     */
    options(cfg) {
      // console.log("Rolldown Options:", JSON.stringify(cfg, null, 2))
    },

    /**
     * Delegates Vite config rewriting to the HTML service.
     *
     * @param userConfig - Incoming Vite user config.
     * @returns Updated Vite config.
     * @summary
     * The hook lets `HtmlService` inject build defaults and mode-specific options before Vite
     * starts the build.
     */
    config(userConfig: UserConfig) {
      // Step 1: Delegate build config rewriting to the HTML service.
      return compiler.config(userConfig)
    },

    /**
     * Rewrites eligible JS modules during Vite's transform stage.
     *
     * @param code - Current module source text.
     * @param id - Current Vite module identifier.
     * @returns Transformed module result or null.
     * @summary
     * The hook skips vendor modules, applies single-mode runtime rewrites, and injects CSS
     * imports when the CSS bundle path is enabled.
     */
    transform(code: string, id: string) {
      // Step 2: Skip vendor code and non-JS modules early.
      const sourceId = id.split("?")[0];
      if (id.includes("node_modules") || !/\.(?:js|jsx|ts|tsx)$/i.test(sourceId)) return null;
      let transformed = HtmlService.transform(context.vite?.compiler as any, code, id) || code;
      transformed = compiler.useCssBundle ? compiler.injectCssImport(transformed, id) as string : transformed
      return {
        code: transformed,
        map: null,
      };
    },


    // INTERCEPT STREAM IN MEMORY
    /**
     * Handles bundle emission so the HTML service can consume the in-memory output.
     *
     * @param outputOptions - Vite output options.
     * @param bundle - In-memory bundle object.
     * @returns Resolves after the HTML compiler has consumed the bundle.
     * @summary
     * The hook mirrors the generated assets for debugging, compiles final HTML/CSS outputs,
     * and removes raw JS/CSS artifacts from the bundle before disk emission.
     */
    async generateBundle(outputOptions, bundle: OutputBundle) {
      // Step 3: Inspect the bundle, then run the full HTML compilation pipeline.
      compiler.writeDebug(bundle);

      compiler.compile(bundle);

      // Clean the stream so Vite never writes raw.js or.css files to disk
      for (const fileName in bundle) {
        if (fileName.endsWith(".js") || fileName.endsWith(".css")) {
          delete bundle[fileName];
        }
      }
    },

    /**
     * Leaves the write stage empty because generateBundle already handled emission.
     *
     * @param outputOptions - Vite output options.
     * @param bundle - In-memory bundle object.
     * @returns Resolves immediately.
     * @summary
     * This hook is intentionally a no-op to avoid double-writing generated artifacts.
     */
    async writeBundle(outputOptions, bundle: OutputBundle) {
      // Step 4: Intentionally left empty; generateBundle handles file emission.
    },

    /**
     * Performs no extra cleanup after the build finishes.
     *
     * @returns No action.
     * @summary
     * The hook is retained for completeness but currently does not need to close any resources.
     */
    closeBundle() {
      // Step 5: reserverd for clasp push and replace env.
    }

  }

}
