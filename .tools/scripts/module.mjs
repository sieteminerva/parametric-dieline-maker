#!/usr/bin/env node
/**
 * @file module.mjs
 * @description Build gate + client-config generator for an extension library under
 * `src-modules/<id>/`.
 *
 * A module is plain Apps Script pushed with its own `.clasp.json`. Its map lives in
 * `aio.config.json` (also referenced by `build.config.json`):
 *
 *   {
 *     "id": "translation",
 *     "label": "Translation",
 *     "version": "0.1.0",
 *     "client": { "config": "client.json" },   // data-only UI declaration (JSON)
 *     "server": { "entry": "Code.js" }         // GAS entry: register(core)
 *   }
 *
 * `client.json` is the single source for the client UI. Apps Script cannot read JSON at
 * runtime, so this gate writes `ClientConfig.js` (a plain `var AIO_MODULE_CLIENT_UI = …`)
 * next to the server entry before syntax-checking everything.
 *
 * Usage: `node .tools/scripts/module.mjs build translation`
 */
import { readFileSync, readdirSync, existsSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { execFileSync } from "node:child_process";

const [action = "build", id = "translation"] = process.argv.slice(2);
const dir = resolve("src-modules", id);

/** Standard global the generated `ClientConfig.js` publishes. */
const CLIENT_GLOBAL = "AIO_MODULE_CLIENT_UI";
const CLIENT_FILE = "ClientConfig.js";

/** @param {string} message */
function fail(message) {
  console.error(`[module:${id}] FAIL — ${message}`);
  process.exit(1);
}

/** @param {string} file */
function readJson(file) {
  const path = join(dir, file);
  if (!existsSync(path)) fail(`missing ${file}`);
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    fail(`${file} is not valid JSON: ${e.message}`);
  }
}

if (!existsSync(dir)) fail(`folder src-modules/${id} not found`);

const manifest = readJson("aio.config.json");
if (manifest.id !== id) fail(`aio.config.json id "${manifest.id}" does not match folder "${id}"`);
for (const key of ["label", "version"]) {
  if (!manifest[key]) fail(`aio.config.json is missing "${key}"`);
}

// Client half (optional): data-only declaration, generated into a GAS global.
const clientConfigFile = manifest.client?.config;
if (clientConfigFile) {
  const clientConfig = readJson(clientConfigFile);
  const clientSource = [
    `/**`,
    ` * AUTO-GENERATED — do not edit.`,
    ` * Source: src-modules/${id}/${clientConfigFile} (built by .tools/scripts/module.mjs).`,
    ` */`,
    `var ${CLIENT_GLOBAL} = ${JSON.stringify(clientConfig, null, 2)};`,
    ``,
  ].join("\n");
  writeFileSync(join(dir, CLIENT_FILE), clientSource, "utf8");
}

// Server half: the GAS entry that calls `core.registerModule`.
const serverEntry = manifest.server?.entry;
if (!serverEntry) fail(`aio.config.json is missing "server.entry"`);
if (!existsSync(join(dir, serverEntry))) fail(`server.entry "${serverEntry}" not found`);

readJson("appsscript.json");
readJson(".clasp.json");

const files = readdirSync(dir).filter((file) => file.endsWith(".js"));
if (files.length === 0) fail("no .js files to publish");
for (const file of files) {
  try {
    execFileSync(process.execPath, ["--check", join(dir, file)], { stdio: "pipe" });
  } catch (e) {
    fail(`${file} failed syntax check\n${String(e.stderr || e.message)}`);
  }
}

if (action !== "build") fail(`unknown action "${action}" (expected: build)`);
const clientNote = clientConfigFile ? ` (generated ${CLIENT_FILE})` : " (server only)";
console.log(`[module:${id}] OK — v${manifest.version}, ${files.length} file(s): ${files.join(", ")}${clientNote}`);
