# Session Ritual Runner — `session.mjs`

The WARNA session bridge. Read-only: it never edits the repo; it prints the state and the
skeletons you paste elsewhere.

```bash
node .tools/scripts/session.mjs start   # STEP 0: tree, git log, logbook cards, claims, lint
node .tools/scripts/session.mjs cp      # CP-3 block (three pointer lines)
node .tools/scripts/session.mjs end     # pre-compact handoff checklist + skeletons
node .tools/scripts/session.mjs lint    # budgets, card cap, read-only zones
node .tools/scripts/session.mjs --help  # flags and examples
```

## Interactive vs non-interactive

`cp` and `end` ask for their fields. A field is prompted **only** when all of these are true:

1. `stdin` is a TTY, and
2. `stdout` is a TTY, and
3. neither `--no-prompt` nor `--json` was passed.

Every prompt also gives up after `--prompt-timeout` ms (default **45000**) and continues
with the default value, so an unattended terminal can never hold the ritual open. After the
first timeout the remaining questions use their defaults immediately.

When any condition fails, each field falls back to its flag value, then to its default:

| Field    | Flag         | Default                  |
| -------- | ------------ | ------------------------ |
| Gate     | `--gate`     | empty → `NOT RECORDED`   |
| Task doc | `--doc`      | empty → `none / cleaned` |
| Memory   | `--task`     | empty → `no memory file` |
| Proved   | `--proved`   | the gate value           |
| Unproved | `--unproved` | `nothing outstanding`    |
| Next     | `--next`     | empty                    |

`cp` takes `--dimension`, `--changed`, `--proved`, `--next`, `--blocks`, `--n`.

## Agents: always pass `--no-prompt`

The npm scripts already do:

```bash
npm run session:cp     # node .tools/scripts/session.mjs cp --no-prompt
npm run session:end    # node .tools/scripts/session.mjs end --no-prompt
```

Fill the fields on the same line so the handoff carries real numbers:

```bash
node .tools/scripts/session.mjs end --no-prompt \
  --gate "typecheck + build OK" \
  --proved "npm run build → OK; lint OK" \
  --unproved "GitHub Pages not enabled" \
  --next "enable Pages on origin/main"
```

## Windows alias: `node` is `winpty node.exe`

In this workspace `node` is aliased to `winpty node.exe`. **Any pipe or redirect** of its
stdout makes winpty print `stdout is not a tty` and exit before the script runs:

```bash
node .tools/scripts/session.mjs end --no-prompt > .temp/handoff.txt   # wrong
node.exe .tools/scripts/session.mjs end --no-prompt > .temp/handoff.txt # right
```

Use `node.exe` whenever you pipe/redirect; otherwise drop the pipe. `start` and `lint` are
safe to run without flags, but a pipe still needs `node.exe`.

## Flags

```
--no-prompt        never prompt, print the skeleton with placeholders
--prompt-timeout   ms before a prompt falls back to its default (default 45000)
--ignore-dirty     do not treat uncommitted work as a blocker
--committed        the batch is committed even though the tree is dirty
--json             emit pure JSON output (implies --no-prompt)
--no-colour        disable ANSI colours
```
