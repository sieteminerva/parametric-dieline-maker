import { exec } from "child_process";
import { iPluginContext } from "../../interface.js";
import { FileSystem } from "../../core/FileSystem.js";
import { Plugin, UserConfig } from "vite";
import { JsdocService } from "./JsdocService.js";

/**
 * Creates the docs-generation Vite plugin for Apps Script source files.
 *
 * @param {iPluginContext} context - Plugin context containing docs and build settings.
 * @returns {Plugin} Vite plugin instance.
 * @summary
 * The plugin rewrites source files for docs generation, runs the JSDoc CLI after bundle
 * emission, and cleans temporary folders once processing is complete.
 */
export function AppsScriptDocsEntryGenerator(context: iPluginContext): Plugin {

  console.log("Running Apps Docs Entry Generator")
  console.log("[MODE]:", context.vite?.mode);
  console.log("[COMPILER MODE]", context.vite?.compiler)

  const JsDoc = new JsdocService(context);

  return {
    name: "apps-script-docs-entry-generator",
    apply: "build",

    /**
     * Rewrites the Vite build config for docs generation.
     *
     * @param {UserConfig} userConfig - Incoming Vite user config.
     * @returns {UserConfig} Updated Vite config.
     * @summary
     * The hook configures a docs-oriented build output directory, disables minification, and
     * enables the module layout expected by the docs pipeline.
     */
    config(userConfig: UserConfig) {
      return userConfig = {

        build: {
          minify: false,
          target: "esnext",
          emptyOutDir: true,
          outDir: context.docs?.tempDir,
          lib: {
            entry: JsDoc.entries,
            formats: ["es"],
          },
          rolldownOptions: {
            treeshake: false,
            output: {
              minifyInternalExports: false,
              format: "es",
              esModule: true,
              exports: "named",
              // topLevelVar: true,
              codeSplitting: true,
              chunkFileNames: "[name].js",
              // inlineDynamicImports: true,
              preserveModules: false,
              // keepNames: true,
              comments: { jsdoc: true }
            }
          }
        }
      }
    },

    /**
     * Receives the resolved Vite config after configuration is finalized.
     *
     * @param {any} config - Resolved Vite config object.
     * @returns {void} This hook is used only for inspection.
     * @summary
     * The hook is currently a no-op and exists as a future debugging point for docs builds.
     */
    configResolved(config) {
      // console.log("[AppsScriptDocsEntryGenerator] config log: ", config)
    },



    /**
     * Runs the JSDoc CLI and performs docs cleanup once the bundle is written.
     *
     * @returns {void} Initiates asynchronous cleanup work after the build finishes.
     * @summary
     * The hook only runs when docs generation is enabled, then clears stale docs and temp
     * directories after the CLI completes.
     */
    closeBundle() {
      if (!context?.docs?.jsDocEnabled) {
        return;
      }
      // Step 1: Clean the docs output directory before generating fresh output.
      if (context?.docs?.outDir && FileSystem.exists(context.docs.outDir)) {
        console.log(`🗑️ Cleaning \`docs\` dir.`, context?.docs?.outDir);
        FileSystem.clean(context?.docs?.outDir as string);
      }

      console.log("[RUNNING JSDOC CLI]");
      // Step 2: Run JSDoc and capture stdout/stderr for diagnostics.
      exec("jsdoc -c jsdoc.json --verbose", (error, stdout, stderr) => {
        // 1. Print warnings/errors if they exist, but DO NOT stop execution (remove the "return")
        if (stderr) {
          // console.warn(`JSDoc Warnings/Errors:\n${stderr}`);
        }

        // 2. Print the successful output regardless
        if (stdout) {
          console.log(`JSDoc Output:\n${stdout}`);
        }

        // 3. Only handle catastrophic system crashes here (like JSDoc not being installed)
        if (error && !stdout && !stderr) {
          console.error(`System Error: ${error.message}`);
          return;
        }

        console.log("🏁 Process finished processing text.\n\n");

        if (context?.docs?.tempDir && FileSystem.exists(context.docs.tempDir)) {
          console.log(`🗑️ Cleaning \`temp\` dir.`, context?.docs?.tempDir);
          FileSystem.clean(context?.docs?.tempDir as string)
        }

        if (context?.docs?.debugDir && FileSystem.exists(context.docs.debugDir)) {
          console.log(`🗑️ Cleaning \`debug\` dir.`, context.docs.debugDir);
          FileSystem.clean(context.docs.debugDir)
        }
      })
    },

    /**
     * Rewrites docs source files during Vite's transform stage.
     *
     * @param {string} code - Current module source text.
     * @param {string} id - Current Vite module identifier.
     * @returns {{ code: string; map: null } | null} Transformed module result or null.
     * @summary
     * The hook skips vendor and non-source modules, injects export bindings, and then applies
     * module metadata reformatting for the docs pipeline.
     */
    transform(code, id) {
      // Step 1: Ignore vendor files and non-source inputs early.
      if (id.includes("node_modules") || (!id.endsWith(".js") && !id.endsWith(".ts"))) {
        return null;
      }

      // Step 2: Inject export bindings for docs processing.
      let transformed = JsDoc.injectExport(code, id);

      // Step 3: Reformat metadata blocks for module output.
      transformed = JsDoc.reformat(transformed, id);

      return {
        code: transformed,
        map: null
      };
    },


    /**
     * Leaves bundle generation untouched for the docs pipeline.
     *
     * @param {any} outputOptions - Vite output options.
     * @param {any} bundle - In-memory bundle object.
     * @param {boolean} isWrite - Indicates whether Vite is writing to disk.
     * @returns {void} No action.
     * @summary
     * The hook exists for completeness but does not need to modify the docs bundle.
     */
    generateBundle(outputOptions: any, bundle: any, isWrite: boolean) {

    },

    /**
     * Writes generated docs index files once bundle emission completes.
     *
     * @param {any} outputOptions - Vite output options.
     * @param {any} bundle - In-memory bundle object.
     * @returns {Promise<void>} Resolves after index file generation completes.
     * @summary
     * The hook hands the emitted bundle to the docs service so it can create module index files.
     */
    async writeBundle(outputOptions, bundle: any) {
      // Step 4: Write the generated index files after the transformed bundle is emitted.
      JsDoc.createEntryIndex(bundle);
    }

  }
}
