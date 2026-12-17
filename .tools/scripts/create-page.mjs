#!/usr/bin/env node
/**
 * @file create-page.mjs
 * @description Scaffold one page end-to-end, wired as a modal opened from the spreadsheet menu.
 *
 * One command creates the client side (`Controller` + entry + config slot + type) and the
 * server side (VIEWS entry, menu item, menu trigger, consumer wrapper, `initPage` branch,
 * build entries). The page starts EMPTY on purpose: header + one body container, with the
 * builders left to the page itself.
 *
 * Usage:
 *   node .tools/scripts/create-page.mjs gallery
 *   node .tools/scripts/create-page.mjs site-settings --title "Site Settings" --menu "🧩 Site Settings"
 *
 * Every edit is marker-based and idempotent: a piece that already exists is skipped, so the
 * script can be re-run after a partial failure without duplicating anything.
 */

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

// =========================================================================
//  Args
// =========================================================================

const [, , rawName, ...flags] = process.argv;

if (!rawName) {
  console.error("Usage: node .tools/scripts/create-page.mjs <page-name> [--title \"Nice Title\"] [--menu \"🧩 Menu Label\"]");
  process.exit(1);
}

/** `--key value` pairs; a bare `--key` is `true`. */
const options = {};
for (let i = 0; i < flags.length; i += 1) {
  const flag = flags[i];
  if (!flag.startsWith("--")) continue;
  const key = flag.slice(2);
  const next = flags[i + 1];
  if (next && !next.startsWith("--")) {
    options[key] = next;
    i += 1;
  } else {
    options[key] = true;
  }
}

const words = rawName
  .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
  .split(/[\s\-_]+/)
  .filter(Boolean)
  .map((word) => word.toLowerCase());

// `demo-page` is a page, not a `DemoPagePage`: a trailing "page" is the suffix, not a word.
if (words.length > 1 && words[words.length - 1] === "page") words.pop();

if (words.length === 0) {
  console.error("Page name must contain at least one word.");
  process.exit(1);
}

const kebab = words.join("-");
const pascal = words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join("");
const camel = words.map((word, index) => (index === 0 ? word : word.charAt(0).toUpperCase() + word.slice(1))).join("");
const upper = words.join("_").toUpperCase();
const title = String(options.title || words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" "));
const menuLabel = String(options.menu || `🧩 ${title}`);
const action = `menuTriggerShow${pascal}Modal`;
const trigger = `Show${pascal}Modal`;

// =========================================================================
//  Helpers
// =========================================================================

const created = [];
const skipped = [];

const file = (relative) => resolve(ROOT, relative);

/** Writes a file only when it does not exist; anything else is the visitor's call. */
function create(relative, content) {
  const target = file(relative);
  if (existsSync(target)) {
    skipped.push(`${relative} (already exists)`);
    return;
  }
  writeFileSync(target, content);
  created.push(relative);
}

/** Replaces `anchor` in a file with `replacement` — skipped when the marker is already there. */
function insert(relative, anchor, replacement, marker) {
  const target = file(relative);
  if (!existsSync(target)) {
    console.warn(`! ${relative} not found, skipped`);
    return;
  }

  const source = readFileSync(target, "utf8");

  // The file decides the line ending — a `\n` anchor never matches a CRLF file.
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const toEol = (text) => (eol === "\n" ? text : text.replace(/\n/g, eol));
  const anchorText = toEol(anchor);
  const replacementText = toEol(replacement);

  if (source.includes(toEol(marker || replacement))) {
    skipped.push(`${relative} (already wired)`);
    return;
  }
  if (!source.includes(anchorText)) {
    console.warn(`! anchor not found in ${relative}, skipped — wire it by hand`);
    return;
  }

  writeFileSync(target, source.replace(anchorText, replacementText + anchorText));
  created.push(relative);
}

// =========================================================================
//  1. Client — controller
// =========================================================================

create(
  `src-client/pages/${pascal}PageController.js`,
  `import { BasePageController } from "./shared/BasePageController.js";
import { UI_DEFAULT_CONFIG } from "./shared/ClientConfig.js";
import { ClientUtils } from "./shared/ClientUtils.js";

/**
 * @classdesc
 * Controller for the ${title} page.
 *
 * Opened as a modal from the spreadsheet menu (\`VIEWS.${upper}\`). The page starts empty: the
 * header and one body container, and the body is where this page's builders go.
 *
 * @extends BasePageController
 */
export class ${pascal}PageController extends BasePageController {
  /** Factory slot for this page (\`config.${camel}\`). */
  _pageKey = "${camel}";

  /**
   * @param {import("../client.types.js").ClientTypes.PageControllerDependencies} [dependencies={}]
   * @param {import("../client.types.js").ClientTypes.${pascal}PageConfig} [config={}]
   */
  constructor(dependencies = {}, config) {
    super(dependencies, config);

    this._config = ClientUtils.mergeObj(this._baseConfig, UI_DEFAULT_CONFIG.${camel}, config || {});

    this.state = {
      container: null,
    };
  }

  /** @returns {import("../client.types.js").ClientTypes.${pascal}PageConfig & import("../client.types.js").ClientTypes.MainPageConfig} */
  get config() {
    return this._config;
  }

  /**
   * Builders for this page.
   *
   * @returns {Object<string, Function>}
   */
  get ui() {
    if (this._ui) {
      return this._ui;
    }
    this._ui = {
      /** Page header. */
      header: () => this.viewFactory.createPageHeader(this.config.header),

      /** The page body — an empty container, ready for this page's content. */
      body: () => {
        this.viewFactory.prepareContainer(this.state.container, this.config.page.id);

        const body = document.createElement("div");
        body.className = "${kebab}-body";
        // TODO: build this page here (tabs, form, table …), e.g.
        //   body.append(this.viewFactory.create${pascal}Tabs(groups, state, this.submit.bind(this)));
        return body;
      },
    };

    return this._ui;
  }

  /**
   * Render the page: header on top, body below.
   *
   * @returns {Promise<HTMLElement>} The body element.
   */
  async render() {
    return this.runPage(
      async () => {
        const headerEl = this.ui.header();
        const bodyEl = this.ui.body();

        if (headerEl) this.state.container.prepend(headerEl);

        return bodyEl;
      },
      { id: this.config.page.id },
    );
  }
}
`,
);

// =========================================================================
//  2. Client — entry
// =========================================================================

create(
  `src-client/page-${kebab}.js`,
  `import { ${pascal}PageController } from "./pages/${pascal}PageController.js";

export function build${pascal}Page(options = {}) {
  const { config, ...controllerOptions } = options;
  return new ${pascal}PageController(controllerOptions, config).render();
}
`,
);

// =========================================================================
//  3. Client — config slot + type
// =========================================================================

insert(
  "src-client/pages/shared/ClientConfig.js",
  "export const UI_DEFAULT_CONFIG = {",
  `/**
 * The ${title} page — opened from the spreadsheet menu as a modal.
 *
 * @constant
 * @type {import("../../client.types.js").ClientTypes.${pascal}PageConfig}
 */
const UI_${upper}_PAGE_CONFIG = {
  page: { id: "${kebab}-page" },
  header: {
    title: "${title}",
    subtitle: "Fill this page in.",
    icon: "window",
  },
};

`,
  `const UI_${upper}_PAGE_CONFIG`,
);

insert(
  "src-client/pages/shared/ClientConfig.js",
  "  // -- Forms Page --",
  `  // -- ${title} Page --
  ${camel}: UI_${upper}_PAGE_CONFIG,
`,
  `${camel}: UI_${upper}_PAGE_CONFIG,`,
);

insert(
  "src-client/client.types.js",
  "/**\n * @typedef {Object} ClientTypes.PageControllerConfig",
  `/**
 * @typedef {Object} ClientTypes.${pascal}PageConfig
 * @property {ClientTypes.PageIdentity} [page]
 * @property {ClientTypes.HeaderProperties} [header]
 */

`,
  `ClientTypes.${pascal}PageConfig`,
);

insert(
  "src-client/client.types.js",
  " * @property {ClientTypes.ProfilePageConfig} [profile] - Defaults for the Profile page.",
  ` * @property {ClientTypes.${pascal}PageConfig} [${camel}] - Defaults for the ${title} page.
`,
  `[${camel}] - Defaults for the ${title} page.`,
);

// =========================================================================
//  4. Build config — entry + controller dist
// =========================================================================

{
  const configPath = file("build.config.json");
  const config = JSON.parse(readFileSync(configPath, "utf8"));
  const files = config.files || [];

  const hasEntry = files.some((entry) => entry.src === `src-client/page-${kebab}.js`);
  if (hasEntry) {
    skipped.push("build.config.json (already wired)");
  } else {
    const entryIndex = files.findIndex((entry) => entry.src === "src-client/page-settings.js");
    files.splice(entryIndex >= 0 ? entryIndex + 1 : files.length, 0, { src: `src-client/page-${kebab}.js` });

    const distIndex = files.findIndex((entry) => entry.src === "src-client/pages/SettingsPageController.js");
    files.splice(distIndex >= 0 ? distIndex + 1 : files.length, 0, {
      src: `src-client/pages/${pascal}PageController.js`,
      dist: "src-server/client/Controllers/",
    });

    config.files = files;
    writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);
    created.push("build.config.json");
  }
}

// =========================================================================
//  5. Server — view, menu item, trigger, consumer wrapper, initPage branch
// =========================================================================

insert(
  "src-server/manifest.js",
  "    PROFILE: {",
  `    ${upper}: {
      NAME: "${kebab}",
      TEMPLATE_FILE: "template/index",
      ENTRY: ["page-${kebab}.js"],
      LIBRARIES: ["header-builder.js", "form-builder.js", "tab-builder.js"],
      CLIENTS: ["page-${kebab}.js", "style.css"],
    },
`,
  `${upper}: {`,
);

insert(
  "src-server/manifest.js",
  "    { type: \"item\", title: \"⚙️ Settings\", action: \"menuTriggerShowSettingsModal\" },",
  `    { type: "item", title: "${menuLabel}", action: "${action}" },\n`,
  `"${action}"`,
);

insert(
  "src-server/MenuTriggers.js",
  "    NativeDashboard: () => {",
  `    ${trigger}: () => {
      // Same door as Settings: \`VIEWS.${upper}\` renders the \`${kebab}\` view inside a modal.
      lib.guiService.createModal("${kebab}", false, { title: "${title}" });
    },

`,
  `${trigger}: () => {`,
);

insert(
  "src-consumer/Code.js",
  "function menuTriggerNativeDashboard() {",
  `function ${action}() {
  menuTrigger.${trigger}();
}
`,
  `function ${action}() {`,
);

insert(
  "src-server/template/index.html",
  `        } else if (view === "profile") {`,
  `        } else if (view === "${kebab}") {
          // Build the ${title} UI (modal)
          build${pascal}Page();
`,
  `view === "${kebab}"`,
);

// =========================================================================
//  Report
// =========================================================================

console.log(`\n${title} — ${kebab}\n`);
for (const entry of created) console.log(`  + ${entry}`);
for (const entry of skipped) console.log(`  · ${entry}`);
console.log(`\nNext: fill src-client/pages/${pascal}PageController.js, then`);
console.log(`  npx tsc -p jsconfig.json --noEmit && npm run build\n`);
