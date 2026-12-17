/**
 * WARNA — UNIVERSAL REVIEW ENGINE
 *
 * Deterministic, zero-dependency static review for the files a change touches. It is the
 * rule engine behind `session.mjs review`, kept in its own module so the ritual runner stays
 * readable and the engine can be imported by a wrapper (aio-kit or a test).
 *
 * Everything is advisory data: this module never edits a file, never deletes a file, and only
 * runs a project command when the caller explicitly asks for it (`runGates`).
 *
 * Design rules:
 *   1. No hardcoded project file lists — scope comes from `git` (or a claim board upstream).
 *   2. Thresholds and patterns come from `manifest.review`, merged over a universal baseline.
 *   3. Every list is bounded, every finding carries `file` + `line`.
 *   4. A scan that cannot read a file reports it instead of silently passing.
 */
import { execSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { join, normalize, dirname } from "node:path";

export const FORMAT = 1;

/** Universal defaults. A manifest may override any value and add patterns by `id`. */
export const DEFAULT_REVIEW = {
  enabled: true,
  requiredBeforeEnd: true,
  scope: "auto",
  base: "auto",
  ignore: [
    "node_modules/**",
    "dist/**",
    "build/**",
    ".git/**",
    ".temp/**",
    ".guidance/.backup/**",
    "docs/**",
    ".archieves/**",
    "**/*.lock",
    "**/*.min.*",
  ],
  diff: {
    maxFiles: 20,
    maxAdded: 600,
    maxDeleted: 300,
    maxChurnRatio: 3.0,
    maxFileLines: 500,
    maxFileGrowth: 200,
    maxFunctionLines: 80,
    maxFileBytes: 262144,
  },
  secrets: {
    enabled: true,
    minLength: 16,
    entropy: 4.0,
    allow: ["example", "redacted", "xxxx", "changeme", "placeholder", "your-"],
  },
  patterns: [],
  boundaries: [],
  map: {},
  humanSignOff: [],
};

/** Baseline hygiene/security patterns. Manifest entries with the same `id` override them. */
const BASELINE_PATTERNS = [
  {
    id: "html-sink",
    severity: "error",
    include: ["**/*.{js,jsx,ts,tsx,mjs,cjs,vue,svelte,html,htm}"],
    regex: "\\b(innerHTML|outerHTML)\\s*=",
    message: "DOM HTML sink: sanitize the value or use textContent/DOM APIs",
  },
  {
    id: "html-sink-jsx",
    severity: "warn",
    include: ["**/*.{jsx,tsx,vue,svelte}"],
    regex: "dangerouslySetInnerHTML|\\bv-html\\b",
    message: "Raw HTML injection point: confirm the value is trusted/sanitized",
  },
  {
    id: "dynamic-code",
    severity: "error",
    include: ["**/*.{js,jsx,ts,tsx,mjs,cjs}"],
    regex: "\\b(eval|new\\s+Function)\\s*\\(",
    message: "Dynamic code execution: avoid eval/new Function",
  },
  {
    id: "shell-interp",
    severity: "error",
    include: ["**/*.{js,ts,mjs,cjs}"],
    regex: "\\bexec(Sync)?\\s*\\(\\s*[`\"'][^`\"']*\\$\\{",
    message: "Shell command built from interpolation: use execFile with an argument array",
  },
  {
    id: "hardcoded-secret",
    severity: "error",
    include: ["**/*"],
    regex: "(?:api[_-]?key|secret|token|password|passwd|private[_-]?key|access[_-]?key)\\s*[:=]\\s*[\"'][^\"'\\s]{8,}[\"']",
    flags: "gi",
    message: "Hardcoded credential: move it to an environment variable",
  },
  {
    id: "known-token",
    severity: "error",
    include: ["**/*"],
    regex: "AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----",
    message: "Known credential format detected",
  },
  {
    id: "merge-marker",
    severity: "error",
    include: ["**/*"],
    regex: "^(?:<{7}|={7}|>{7})(?:\\s|$)",
    flags: "gm",
    message: "Merge conflict marker left in the file",
  },
  {
    id: "debug-leftover",
    severity: "info",
    include: ["**/*.{js,jsx,ts,tsx,mjs,cjs}"],
    regex: "\\bconsole\\.(?:log|debug)\\s*\\(",
    message: "Debug logging left in shipped code",
  },
];

const CODE = /\.[cm]?[jt]sx?$|\.vue$|\.svelte$/i;
const MAX_FINDINGS_PER_RULE = 20;

/** `Default tag` style isn't relevant here; this is a compact glob → RegExp. */
export function glob(pattern) {
  let out = "";
  for (let index = 0; index < pattern.length; index++) {
    const char = pattern[index];
    if (char === "*") {
      if (pattern[index + 1] === "*") {
        index++;
        if (pattern[index + 1] === "/") {
          index++;
          out += "(?:.*/)?";
        } else {
          out += ".*";
        }
      } else {
        out += "[^/]*";
      }
      continue;
    }
    if (char === "?") {
      out += "[^/]";
      continue;
    }
    if (char === "{") {
      const end = pattern.indexOf("}", index);
      if (end !== -1) {
        const options = pattern
          .slice(index + 1, end)
          .split(",")
          .map((option) => option.replace(/[.+^$()|[\]\\]/g, "\\$&"));
        out += `(?:${options.join("|")})`;
        index = end;
        continue;
      }
    }
    out += /[.+^$()|[\]\\]/.test(char) ? `\\${char}` : char;
  }
  return new RegExp(`^${out}$`, "i");
}

const matchAny = (path, patterns) => patterns.some((pattern) => glob(pattern).test(path));

/** Drops block and full-line comments so prose is never mistaken for a violation. */
export function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

/** Shannon entropy per character — enough to flag a random-looking literal. */
export function entropy(value) {
  if (!value) return 0;
  const counts = new Map();
  for (const char of value) counts.set(char, (counts.get(char) ?? 0) + 1);
  let total = 0;
  for (const count of counts.values()) {
    const p = count / value.length;
    total -= p * Math.log2(p);
  }
  return total;
}

/** Line number of a character offset, 1-based. */
function lineAt(text, offset) {
  let line = 1;
  for (let index = 0; index < offset && index < text.length; index++) {
    if (text[index] === "\n") line++;
  }
  return line;
}

/**
 * Longest-block heuristic: a signature line starts a block, braces close it.
 * Advisory only — it is a scanner, not a parser.
 */
export function longFunctions(text, max) {
  const signature =
    /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function\b[\w$]*\s*\(|(?:const|let|var)\s+[\w$]+\s*=\s*(?:async\s*)?(?:\([^)]*\)|[\w$]+)\s*=>|(?:public|private|protected|static|async|get|set)\s+[\w$]+\s*\(|[\w$]+\s*\([^)]*\)\s*\{)/;
  const lines = text.split("\n");
  const found = [];

  for (let index = 0; index < lines.length; index++) {
    if (!signature.test(lines[index])) continue;
    let depth = 0;
    let opened = false;
    let end = index;
    for (; end < lines.length; end++) {
      const line = lines[end].split("//")[0];
      depth += (line.match(/\{/g) ?? []).length;
      depth -= (line.match(/\}/g) ?? []).length;
      if (depth > 0) opened = true;
      if (opened && depth <= 0) break;
      if (!opened && end - index > 4) break; // a signature with no body
    }
    const span = end - index + 1;
    if (opened && span > max) {
      found.push({ line: index + 1, span });
      index = end;
    }
  }
  return found;
}

/** Runs a command in `cwd` and captures the tail; never throws. */
function run(command, cwd, timeout) {
  const started = Date.now();
  try {
    const output = execSync(command, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout,
      shell: true,
    });
    return {
      ok: true,
      code: 0,
      timeout: false,
      durationMs: Date.now() - started,
      tail: output.trim().split(/\r?\n/).slice(-5),
    };
  } catch (error) {
    const output = `${error?.stdout ?? ""}${error?.stderr ?? ""}`;
    return {
      ok: false,
      code: typeof error?.status === "number" ? error.status : 1,
      timeout: error?.signal !== undefined || error?.code === "ETIMEDOUT",
      durationMs: Date.now() - started,
      tail: output.trim().split(/\r?\n/).filter(Boolean).slice(-5),
    };
  }
}

/** Merges the manifest's review block over the universal defaults. */
export function reviewConfig(manifest = {}) {
  const raw = manifest.review ?? {};
  const config = {
    ...DEFAULT_REVIEW,
    ...raw,
    diff: { ...DEFAULT_REVIEW.diff, ...(raw.diff ?? {}) },
    secrets: { ...DEFAULT_REVIEW.secrets, ...(raw.secrets ?? {}) },
    ignore: Array.isArray(raw.ignore) ? raw.ignore : DEFAULT_REVIEW.ignore,
    humanSignOff: Array.isArray(raw.humanSignOff) ? raw.humanSignOff : [],
    boundaries: Array.isArray(raw.boundaries) ? raw.boundaries : [],
    map: raw.map ?? {},
  };

  // Patterns merge by id: a manifest entry replaces the baseline entry with that id.
  const byId = new Map(BASELINE_PATTERNS.map((pattern) => [pattern.id, { ...pattern }]));
  for (const pattern of config.patterns ?? []) {
    if (pattern.id && pattern.enabled === false) byId.delete(pattern.id);
    else if (pattern.regex) byId.set(pattern.id ?? pattern.regex, { ...pattern });
  }
  config.patterns = [...byId.values()];

  return config;
}

/** Resolve the diff base: upstream merge-base, then origin/HEAD, then HEAD. */
function resolveBase(sh, requested) {
  if (requested && requested !== "auto") return { ref: requested, label: requested };
  const candidates = [
    ["git merge-base HEAD @{upstream}", "upstream"],
    ["git merge-base HEAD origin/HEAD", "origin/HEAD"],
    ["git rev-parse HEAD", "HEAD"],
  ];
  for (const [command, label] of candidates) {
    const value = sh(command);
    if (value) return { ref: value, label };
  }
  return { ref: null, label: "(no commits)" };
}

/** Changed paths from porcelain, with a status flag. `-uall` lists files inside new folders. */
function changedPaths(sh) {
  const rows = [];
  for (const line of sh("git status --porcelain -uall").split(/\r?\n/)) {
    if (!line.trim()) continue;
    const status = line.slice(0, 2).trim() || "??";
    let path = line.slice(3).trim();
    if (path.includes(" -> ")) path = path.split(" -> ").pop();
    if (path.startsWith('"') && path.endsWith('"')) path = path.slice(1, -1);
    path = path.replace(/\\/g, "/");
    // Porcelain reports an untracked directory as `?? dir/`; its files are listed separately.
    if (path.endsWith("/")) continue;
    rows.push({ path, status: status === "??" ? "A" : status[0].trim() || "M" });
  }
  return rows;
}

/** Per-file line counts from `git diff --numstat`, keyed by path. */
function numstat(sh, base) {
  const map = new Map();
  if (!base) return map;
  for (const line of sh(`git diff --numstat ${base} --`).split(/\r?\n/)) {
    const [added, deleted, ...rest] = line.split("\t");
    const path = rest.join("\t").replace(/\\/g, "/");
    if (!path) continue;
    map.set(path, { added: Number(added) || 0, deleted: Number(deleted) || 0 });
  }
  return map;
}

const countLines = (value) => (value ? value.split(/\r?\n/).length : 0);

/**
 * Evaluate a workspace.
 *
 * @returns `{ payload, exit }` — `payload` is the `door: "review"` JSON document.
 */
export function evaluate({ root, manifest = {}, sh, read, flags = {} }) {
  const config = reviewConfig(manifest);
  const governance = manifest.governance ?? {};
  const readOnly = governance.readOnlyZones ?? ["docs", ".archieves"];
  const ephemeral = governance.ephemeralZones ?? [".temp"];
  const diff = config.diff;

  const base = resolveBase(sh, flags.base ?? config.base);
  const stats = numstat(sh, base.ref);
  const changed = changedPaths(sh);

  const files = [];
  const findings = [];
  const signoff = [];
  let added = 0;
  let deleted = 0;
  let skipped = 0;

  for (const entry of changed) {
    if (matchAny(entry.path, config.ignore)) {
      skipped++;
      continue;
    }
    const full = join(root, entry.path);
    const stat = existsSync(full) ? statSync(full) : null;

    if (stat && stat.isFile() && stat.size > diff.maxFileBytes) {
      findings.push({
        id: "file-too-large",
        severity: "warn",
        file: entry.path,
        line: 1,
        message: `file is ${stat.size} bytes (> ${diff.maxFileBytes}); not scanned`,
      });
      continue;
    }

    const content = stat && stat.isFile() ? read(entry.path) : "";
    const lines = countLines(content);
    const fileStat = stats.get(entry.path) ?? {
      added: entry.status === "A" ? lines : 0,
      deleted: 0,
    };
    added += fileStat.added;
    deleted += fileStat.deleted;

    const baseText = base.ref && entry.status !== "A" ? sh(`git show ${base.ref}:${entry.path}`) : "";
    const growth = lines - countLines(baseText);
    const fileFindings = [];

    // ---- zone rules -----------------------------------------------------
    for (const zone of readOnly) {
      const clean = zone.replace(/^\/+|\/+$/g, "");
      if (entry.path === clean || entry.path.startsWith(`${clean}/`)) {
        fileFindings.push({
          id: "zone-read-only",
          severity: "error",
          file: entry.path,
          line: 1,
          message: `read-only zone modified (${clean}/)`,
        });
      }
    }
    for (const zone of ephemeral) {
      const clean = zone.replace(/^\/+|\/+$/g, "");
      // A tracked (non-new) file inside an ephemeral zone is a smell, not a hard error.
      if ((entry.path === clean || entry.path.startsWith(`${clean}/`)) && Boolean(baseText)) {
        fileFindings.push({
          id: "zone-ephemeral",
          severity: "warn",
          file: entry.path,
          line: 1,
          message: `tracked file inside ephemeral zone (${clean}/)`,
        });
      }
    }
    if (
      entry.status === "A" &&
      /\.md$/i.test(entry.path) &&
      readOnly.some((zone) => entry.path.startsWith(`${zone.replace(/^\/+|\/+$/g, "")}/`))
    ) {
      fileFindings.push({
        id: "docs-md-dump",
        severity: "error",
        file: entry.path,
        line: 1,
        message: "new markdown file inside a read-only zone",
      });
    }

    // ---- static patterns ------------------------------------------------
    const scanText = CODE.test(entry.path) ? stripComments(content) : content;
    if (scanText) {
      for (const pattern of config.patterns) {
        const include = pattern.include?.length ? pattern.include : ["**/*"];
        if (!matchAny(entry.path, include)) continue;
        let regex;
        try {
          regex = new RegExp(pattern.regex, pattern.flags ?? "g");
        } catch {
          fileFindings.push({
            id: "invalid-rule",
            severity: "info",
            file: entry.path,
            line: 1,
            message: `rule "${pattern.id}" has an invalid regex and was skipped`,
          });
          continue;
        }
        let hits = 0;
        for (const found of scanText.matchAll(regex)) {
          const line = lineAt(scanText, found.index ?? 0);
          const snippet = found[0].split(/\r?\n/)[0].slice(0, 120);
          fileFindings.push({
            id: pattern.id,
            severity: pattern.severity ?? "warn",
            file: entry.path,
            line,
            message: pattern.message ?? "matched review rule",
            snippet,
          });
          if (++hits >= MAX_FINDINGS_PER_RULE) break;
        }
      }

      // ---- high-entropy string literals ---------------------------------
      if (config.secrets.enabled) {
        const allow = config.secrets.allow.map((value) => value.toLowerCase());
        for (const found of scanText.matchAll(/["'`]([^"'`\r\n]{20,})["'`]/g)) {
          const value = found[1];
          // Skip paths, interpolations, prose, and anything that is not a plausible opaque token.
          if (/[\s/${}\\]/.test(value)) continue;
          if (!/[A-Z]/.test(value) || !/[a-z]/.test(value) || !/[0-9]/.test(value)) continue;
          if (allow.some((word) => value.toLowerCase().includes(word))) continue;
          if (entropy(value) < config.secrets.entropy) continue;
          fileFindings.push({
            id: "high-entropy",
            severity: "warn",
            file: entry.path,
            line: lineAt(scanText, found.index ?? 0),
            message: `high-entropy string (${entropy(value).toFixed(2)} bits/char) may be a secret`,
            snippet: `${value.slice(0, 12)}…`,
          });
        }
      }

      // ---- long-block heuristic -----------------------------------------
      if (CODE.test(entry.path)) {
        for (const block of longFunctions(scanText, diff.maxFunctionLines)) {
          fileFindings.push({
            id: "function-bloat",
            severity: "warn",
            file: entry.path,
            line: block.line,
            message: `block spans ${block.span} lines (> ${diff.maxFunctionLines})`,
          });
        }
      }

      // ---- boundary rules ------------------------------------------------
      if (config.boundaries.length && CODE.test(entry.path)) {
        for (const rule of config.boundaries) {
          if (rule.from?.length && !matchAny(entry.path, rule.from)) continue;
          for (const found of scanText.matchAll(
            /(?:import|export)[^"']*from\s*["']([^"']+)["']|require\s*\(\s*["']([^"']+)["']/g,
          )) {
            const specifier = found[1] ?? found[2];
            if (!specifier) continue;
            const target = resolveSpecifier(specifier, entry.path, config.map);
            if (!target) continue;
            if (matchAny(target, rule.deny ?? [])) {
              fileFindings.push({
                id: rule.id ?? "boundary",
                severity: rule.severity ?? "error",
                file: entry.path,
                line: lineAt(scanText, found.index ?? 0),
                message: `boundary "${rule.id ?? "rule"}": ${entry.path} must not import ${target}`,
              });
            }
          }
        }
      }
    }

    // ---- human sign-off --------------------------------------------------
    if (matchAny(entry.path, config.humanSignOff)) {
      signoff.push({ path: entry.path, reason: "humanSignOff glob" });
    }

    const errors = fileFindings.filter((item) => item.severity === "error").length;
    const warnings = fileFindings.filter((item) => item.severity === "warn").length;
    const churnRatio = fileStat.added > 0 ? fileStat.deleted / fileStat.added : fileStat.deleted > 0 ? 99 : 0;
    const risk =
      errors > 0 || signoff.some((item) => item.path === entry.path)
        ? "high"
        : lines > diff.maxFileLines || growth > diff.maxFileGrowth || warnings > 0 || churnRatio > diff.maxChurnRatio
          ? "medium"
          : "low";

    if (lines > diff.maxFileLines) {
      fileFindings.push({
        id: "file-bloat",
        severity: "warn",
        file: entry.path,
        line: 1,
        message: `file has ${lines} lines (> ${diff.maxFileLines})`,
      });
    }
    if (growth > diff.maxFileGrowth) {
      fileFindings.push({
        id: "file-growth",
        severity: "warn",
        file: entry.path,
        line: 1,
        message: `file grew by ${growth} lines (> ${diff.maxFileGrowth})`,
      });
    }
    if (churnRatio > diff.maxChurnRatio && fileStat.deleted > 0) {
      fileFindings.push({
        id: "churn",
        severity: "warn",
        file: entry.path,
        line: 1,
        message: `deleted/added ratio ${churnRatio.toFixed(2)} (> ${diff.maxChurnRatio}) — rewrite candidate`,
      });
    }

    const score =
      fileStat.added +
      fileStat.deleted * 0.5 +
      100 * Math.max(0, lines / diff.maxFileLines - 1) +
      60 * Math.max(0, growth / diff.maxFileGrowth - 1) +
      50 * errors +
      10 * warnings;

    files.push({
      path: entry.path,
      status: entry.status,
      added: fileStat.added,
      deleted: fileStat.deleted,
      lines,
      growth,
      churnRatio: Number(churnRatio.toFixed(2)),
      risk,
      humanReview: score >= 150 || errors > 0,
      score: Math.round(score),
      findings: fileFindings.map((item) => `${item.id}@${item.line}`),
    });
    findings.push(...fileFindings);
  }

  // ---- gates -------------------------------------------------------------
  const requested = flags.runGates === true ? "all" : String(flags.runGates ?? "");
  const gates = [];
  for (const [id, gate] of Object.entries(manifest.gates ?? {})) {
    const wanted = requested === "all" || requested.split(",").includes(id);
    const command = typeof gate === "string" ? gate : gate?.command;
    if (!command) {
      gates.push({ id, command: null, status: "skipped", exitCode: null, durationMs: null, tail: [] });
      continue;
    }
    const timeout = (typeof gate === "object" && gate?.timeoutMs) || 300000;
    if (!wanted) {
      gates.push({ id, command, status: "not-run", exitCode: null, durationMs: null, tail: [] });
      continue;
    }
    const result = run(command, root, timeout);
    gates.push({
      id,
      command,
      status: result.ok ? "passed" : result.timeout ? "timeout" : "failed",
      exitCode: result.code,
      durationMs: result.durationMs,
      tail: result.tail,
    });
  }

  const errors = findings.filter((item) => item.severity === "error").length;
  const warnings = findings.filter((item) => item.severity === "warn").length;
  const infos = findings.filter((item) => item.severity === "info").length;
  const gateFailed = gates.some((gate) => gate.status === "failed" || gate.status === "timeout");
  const failOn = flags.failOn ?? "error";
  const ok = errors === 0 && !gateFailed && (failOn !== "warn" || warnings === 0);

  const deepReview = files.filter((file) => file.humanReview).sort((a, b) => b.score - a.score);
  const payload = {
    door: "review",
    format: FORMAT,
    stamp: flags.stamp,
    head: flags.head,
    base: base.ref ? `${base.ref.slice(0, 8)} (${base.label})` : base.label,
    scope: { mode: flags.scope ?? config.scope, files: changed.map((entry) => entry.path), skipped },
    ok,
    blocked: errors > 0 || gateFailed || signoff.length > 0,
    failOn,
    summary: { files: files.length, added, deleted, errors, warnings, infos },
    files,
    findings,
    gates,
    deepReview: deepReview.map((file) => ({ path: file.path, score: file.score, reason: `risk ${file.risk}` })),
    signoff,
    required: Boolean(config.requiredBeforeEnd),
    next: [
      ...findings
        .filter((item) => item.severity === "error")
        .slice(0, 5)
        .map((item) => `fix ${item.id} @ ${item.file}:${item.line}`),
      ...signoff.slice(0, 5).map((item) => `human sign-off required: ${item.path}`),
    ],
    handoff: {
      ready: errors === 0 && signoff.length === 0 && !gateFailed,
      reason:
        errors > 0
          ? `${errors} error(s)`
          : gateFailed
            ? "a project gate failed"
            : signoff.length > 0
              ? `${signoff.length} path(s) need human sign-off`
              : "clean",
    },
  };

  return { payload, exit: ok ? 0 : 1 };
}

/** Resolve an import specifier to a repo-relative path (relative imports + explicit map). */
function resolveSpecifier(specifier, fromFile, map) {
  if (specifier.startsWith("./") || specifier.startsWith("../")) {
    return normalize(join(dirname(fromFile), specifier)).replace(/\\/g, "/");
  }
  for (const [name, target] of Object.entries(map ?? {})) {
    if (specifier === name || specifier.startsWith(`${name}/`)) {
      return `${target.replace(/\/$/, "")}${specifier.slice(name.length)}`;
    }
  }
  return null;
}

/** Human-readable rendering of a review payload (used when `--json` is absent). */
export function render(payload) {
  const lines = [];
  lines.push(`REVIEW ${payload.scope.mode} — ${payload.summary.files} file(s) vs ${payload.base}`);
  lines.push(
    `  +${payload.summary.added} / -${payload.summary.deleted} · ${payload.summary.errors} error(s) · ${payload.summary.warnings} warning(s) · ${payload.summary.infos} info`,
  );
  for (const finding of payload.findings.slice(0, 25)) {
    lines.push(
      `  ${finding.severity === "error" ? "✖" : finding.severity === "warn" ? "!" : "·"} ${finding.file}:${finding.line} ${finding.id} — ${finding.message}`,
    );
  }
  if (payload.findings.length > 25) lines.push(`  … ${payload.findings.length - 25} more finding(s), use --json`);
  for (const gate of payload.gates) {
    lines.push(`  gate ${gate.id}: ${gate.status}${gate.exitCode !== null ? ` (${gate.exitCode})` : ""}`);
  }
  if (payload.signoff.length) {
    lines.push(`  sign-off: ${payload.signoff.map((item) => item.path).join(", ")}`);
  }
  lines.push(`${payload.ok ? "✓ review ok" : "✖ review blocked"} — ${payload.handoff.reason}`);
  return lines.join("\n");
}
