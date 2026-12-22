#!/usr/bin/env node
/**
 * Publish the client snapshot from `master` to the public `main` branch.
 *
 * `master` is the private workspace (server `src/`, `.env`, guidance). This repo's
 * `origin/main` is an orphan branch carrying only the browser client and the Pages
 * workflow. Commit locally first (so the message is yours), then run:
 *
 *   npm run publish:client            # sync whitelist → commit on main → push
 *   npm run publish:client -- --dry-run
 *   npm run publish:client -- -m "custom message"
 *
 * Only the whitelist below is copied; anything else (`src/`, `.env`, `.guidance/`,
 * `.archieves/`, `.temp/`, …) can never reach `origin/main`.
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const WORKTREE = join(ROOT, ".temp", "publish");
const REMOTE = "origin";
const PUBLIC_BRANCH = "main";

/** Everything that may be published. Adding a path here is the only way it ships. */
const PUBLISH_DIRS = ["app", "public", ".tools", ".github"];
const PUBLISH_FILES = [
  "index.html",
  "package.json",
  "package-lock.json",
  "vite.config.ts",
  "build.config.json",
  "jsconfig.json",
  "README.md",
];

/** Appended to `.gitignore` on the public branch so private paths stay untracked there. */
const PRIVATE_IGNORES = `
# Not published: server source and private workspace.
src/
.env
.env.*
.guidance/
.archieves/
.temp/
.clasp.json
.claspignore
.clinerules.md
AGENTS.md
`;

const COPY_SKIP = new Set(["node_modules", "dist", ".temp", ".vite-temp", ".DS_Store"]);

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const noPush = args.includes("--no-push");
const messageFlag = (() => {
  const index = args.findIndex((arg) => arg === "-m" || arg === "--message");
  return index >= 0 ? args[index + 1] : undefined;
})();

const git = (cwd, ...gitArgs) => execFileSync("git", gitArgs, { cwd, encoding: "utf8" }).trim();

function cleanup() {
  try {
    if (existsSync(WORKTREE)) {
      git(ROOT, "worktree", "remove", "--force", WORKTREE);
    }
  } catch {
    // The worktree may already be gone; remove the directory as a fallback.
  }
  try {
    rmSync(WORKTREE, { recursive: true, force: true });
  } catch {
    // Nothing else to clean.
  }
  try {
    git(ROOT, "worktree", "prune");
  } catch {
    // Prune is best effort.
  }
}

function syncTree() {
  // 1. Local commit must exist and the tree must be clean: the public commit mirrors it.
  const dirty = git(ROOT, "status", "--porcelain");
  if (dirty) {
    throw new Error(
      "Working tree belum bersih. Commit dulu di master (supaya commit message kamu sendiri), lalu jalankan lagi.",
    );
  }
  try {
    git(ROOT, "rev-parse", "--verify", PUBLIC_BRANCH);
  } catch {
    throw new Error(`Branch publik "${PUBLIC_BRANCH}" belum ada. Buat dulu (orphan) sebelum publish.`);
  }

  // 2. Worktree sementara dari branch publik, lalu kosongkan isinya (kecuali .git).
  cleanup();
  mkdirSync(join(ROOT, ".temp"), { recursive: true });
  git(ROOT, "worktree", "add", WORKTREE, PUBLIC_BRANCH);
  for (const entry of readdirSync(WORKTREE)) {
    if (entry === ".git") continue;
    rmSync(join(WORKTREE, entry), { recursive: true, force: true });
  }

  // 3. Salin whitelist client saja.
  for (const dir of PUBLISH_DIRS) {
    const source = join(ROOT, dir);
    if (!existsSync(source)) continue;
    cpSync(source, join(WORKTREE, dir), {
      recursive: true,
      filter: (path) => !path.split(/[\\/]/).some((part) => COPY_SKIP.has(part)),
    });
  }
  for (const file of PUBLISH_FILES) {
    const source = join(ROOT, file);
    if (existsSync(source)) cpSync(source, join(WORKTREE, file));
  }

  // 4. Public `.gitignore` = local ignores + private paths.
  const baseIgnore = existsSync(join(ROOT, ".gitignore")) ? readFileSync(join(ROOT, ".gitignore"), "utf8") : "";
  writeFileSync(
    join(WORKTREE, ".gitignore"),
    baseIgnore.includes("Not published: server source") ? baseIgnore : baseIgnore + PRIVATE_IGNORES,
  );

  git(WORKTREE, "add", "-A");
  const changes = git(WORKTREE, "status", "--porcelain");
  if (!changes) {
    console.log("[publish] tidak ada perubahan client untuk dipublish.");
    return false;
  }

  console.log("[publish] file yang berubah di branch main:\n" + changes);
  if (dryRun) {
    console.log("[publish] --dry-run: tidak commit / push.");
    return false;
  }

  // 5. Commit memakai subjek commit lokal terakhir, lalu push.
  const sha = git(ROOT, "rev-parse", "--short", "HEAD");
  const subject = git(ROOT, "log", "-1", "--format=%s");
  const message = messageFlag || `publish: ${subject} (${sha})`;
  git(WORKTREE, "commit", "-m", message);
  console.log(`[publish] commit main: ${git(WORKTREE, "log", "-1", "--oneline")}`);

  if (noPush) {
    console.log("[publish] --no-push: commit dibuat di branch main lokal.");
    return true;
  }
  git(WORKTREE, "push", REMOTE, PUBLIC_BRANCH);
  console.log(`[publish] pushed → ${REMOTE}/${PUBLIC_BRANCH}`);
  return true;
}

try {
  syncTree();
} catch (error) {
  console.error(`[publish] gagal: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  cleanup();
}
