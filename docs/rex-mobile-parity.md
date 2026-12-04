# rex-mobile parity

How this repo's setup (lint, hooks, CI, TypeScript, tests, agent config) differs from rex-mobile (checked out at `$REX_MOBILE_DIR`, set in `mise.local.toml`), and which differences stay. `/compare-rex-mobile` keeps it current; an Orca automation runs that skill weekly.

## Last checked

The skill diffs each repo from these commits, so a run reads only what changed since. Both are `origin/main`.

<!-- compare-rex-mobile:hashes -->

| Repo           | Commit                                     | Checked    |
| -------------- | ------------------------------------------ | ---------- |
| journal-native | `c516e60b2024304137e57c79931b6ffd84d29304` | 2026-12-03 |
| rex-mobile     | `bceaba35c8d361854d94b6cbfad109642f840e5c` | 2026-12-03 |

## Setup paths

The skill compares only these paths. Add a path here when either repo gains a setup file.

```text
package.json bunfig.toml mise.toml mise.lock tsconfig*.json
.oxlintrc.json .oxfmtrc.json tools/oxlint stylelint.config.* .fallowrc.*
jest*.config.* jest.setup.ts jest/setup.ts
lefthook.yml .pre-commit-config.yaml
.github .eas cicd scripts
.claude/settings.json .claude/hooks .config/wt.toml
.gitleaks.toml .gitleaksignore renovate.json5
eas.json AGENTS.md skills-lock.json
coverage*thresholds.json playwright.config.* .gitattributes .git-blame-ignore-revs
```

## Already shared

This repo is the source. `scripts/sync-shared-setup.sh "$REX_MOBILE_DIR"` copies them across.

- `scripts/install-if-lock-changed.sh`
- `scripts/prune-worktrees.sh`
- `.claude/hooks/format-edited-file.sh`

Identical today without syncing: shellcheck on commit, Betterleaks on commit with `.gitleaks.toml`, a committed `mise.toml` and `mise.lock` installed with `--locked`, `.config/wt.toml` (comment aside), the bun `preinstall` guard, the TS 7 / TS 6 alias pair, the Bun, shellcheck, shfmt and Betterleaks versions, stylelint flags, the Jest crawl and worker settings, the jest-expo preset guard, the vendored anti-slop plugin.

## Differences that stay

Each row has a reason. Move a row here from "To align" when you decide it stays.

| Area                      | journal-native                                                                                                            | rex-mobile                                                                                                                                       | Why it stays                                                                                                 |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| CI host                   | GitHub Actions only                                                                                                       | Cloud Build only (`cicd/ci.yaml`); GitHub Actions runs `skills-update.yml`, `toolchain-update.yml` and `native-fingerprint.yml`; E2E runs on EAS | The company runs on GCP; Terraform in devteam-devops owns the trigger.                                       |
| Review flow               | PRs; an AI review (`/review-pr`) marks them ready and the owner squash-merges; CI and `secrets.yml` run on `pull_request` | PRs reviewed by the team; Cloud Build `rex-mobile-ci` checks every push                                                                          | Solo repo versus a team that reviews PRs.                                                                    |
| Deploy                    | `ci.yml` deploys the Worker, applies D1 migrations, then `eas update`                                                     | `cicd/ci.yaml` publishes JS updates from `main` after the checks; no backend here                                                                | journal-native ships its own API; REX's API lives elsewhere.                                                 |
| Platforms                 | Android and web; APK sideloaded                                                                                           | iOS, Android, web, Expo Go                                                                                                                       | The owner has an Android phone; REX ships to both stores.                                                    |
| Pre-push Jira report      | None                                                                                                                      | `mise run jira-tokens` posts a Claude token and session summary to Jira                                                                          | Work tracking only.                                                                                          |
| Jira and plan rules       | None                                                                                                                      | `.claude/rules/jira`, `.claude/rules/html-output`, `.github/instructions`                                                                        | Work tracking only.                                                                                          |
| Dependency bot            | Renovate, Monday, 7-day age gate                                                                                          | Dependabot, Thursday, 5-day cooldown                                                                                                             | rex-mobile: hosted Renovate needs a GitHub org owner (`docs/research/2026-11-14-renovate-vs-dependabot.md`). |
| Test suites               | Three gated suites: app, `src/core`, Worker; plus `node --test` for scripts                                               | One Jest suite over `src/` and `cicd/`, plus a story-coverage suite (`jest.stories.config.js`)                                                   | journal-native shares `src/core` with a Worker.                                                              |
| Fallow zones              | core, ui, worker, app                                                                                                     | lib, shared, app                                                                                                                                 | Folder layouts differ; both point dependencies down.                                                         |
| Typecheck                 | Three projects (app, Worker, Node scripts) via `tsconfig.strict.json`                                                     | One project, strict flags inline                                                                                                                 | Same flags; journal-native needs them in three places.                                                       |
| Storybook, MSW, mock mode | None                                                                                                                      | Web Storybook only, Playwright screenshots of every story, MSW handlers                                                                          | REX builds against a mocked API; the journal hits its own Worker.                                            |
| Secrets `pass` rule       | Default Betterleaks rules plus Google OAuth secret and refresh-token rules                                                | Extra `pass-keyword` rule with an `/api/` path allowlist, and `.gitleaksignore`                                                                  | Ported from rex-mobile's detect-secrets plugin for `MYSQL_PASS`-style keys.                                  |
| Vendored design system    | None                                                                                                                      | `design-system/` excluded from lint, format, secrets                                                                                             | REX mirrors the web design system.                                                                           |
| Hook runner               | lefthook                                                                                                                  | prek (`.pre-commit-config.yaml`)                                                                                                                 | Each repo keeps its own; both run the same checks.                                                           |
| Vendored skills           | Expo's skills, minus iOS, store, EAS Hosting, brownfield and eval ones                                                    | Design, Storybook and planning skills                                                                                                            | journal-native ships a sideloaded Android APK and hosts web on its Worker; REX builds UI against Storybook.  |
| Skills update             | Weekly job pushes `chore/skills-update` and reopens one issue                                                             | Weekly rolling PR                                                                                                                                | No PRs here.                                                                                                 |
| Expo install exclude      | None                                                                                                                      | `expo.install.exclude: ["@sentry/react-native", "typescript"]`                                                                                   | `expo install --check` accepts journal's Sentry version.                                                     |
| `react-hooks-js` rules    | None                                                                                                                      | `react-hooks-js/config`, `gating`                                                                                                                | Both check React Compiler options this repo leaves at defaults; `@eslint-react` covers the hooks rules.      |
| Oxlint import rules       | Errors; `namespace` and `no-named-as-default-member` off, no `no-unassigned-import`                                       | Same rules at warn, all on                                                                                                                       | TypeScript checks the first two; every side-effect import here is a polyfill, entry or setup file.           |
| Commits to `main`         | lefthook blocks commits and pushes to `main`                                                                              | No hook; branch protection stops the push                                                                                                        | Branch protection already rejects the push in both repos; the hook is a journal convenience.                 |

## To align

Pick a direction for each row, then port it or move it to "Differences that stay". **→ rex** means rex-mobile should copy journal-native.

### Hooks

| Topic            | journal-native                               | rex-mobile                       | Suggested                                                        |
| ---------------- | -------------------------------------------- | -------------------------------- | ---------------------------------------------------------------- |
| Format on commit | `oxfmt` writes and re-stages (`stage_fixed`) | `oxfmt --check` fails the commit | → rex: a commit never fails on style alone.                      |
| Oxlint           | Pre-push, pushed files only; no rule warns   | Pre-commit, `--deny-warnings`    | Decide when it runs. Warnings match: neither repo lets one pass. |
| Fallow           | Pre-push, `--changed-since origin/main`      | None                             | → rex: about 2 s there.                                          |

### Lint and format

| Topic                           | journal-native                               | rex-mobile                                                        | Suggested                                                             |
| ------------------------------- | -------------------------------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------- |
| Oxlint categories               | None; rules listed one by one                | `correctness` error, `suspicious` and `perf` warn                 | Decide.                                                               |
| Oxlint JS plugins               | adds `jest-js` and a repo plugin (`journal`) | adds `react-hooks-js`, `react-js`                                 | `jest-js` → rex.                                                      |
| `reportUnusedDisableDirectives` | `error`                                      | unset                                                             | → rex.                                                                |
| oxfmt scope                     | Formats `.claude` and `.github`              | Skips `.claude`, `.github` and `cicd/*.yaml`; formats `cicd/*.ts` | Decide.                                                               |
| `jsx-a11y`                      | Plugin off                                   | Plugin on (minus `no-autofocus`, `prefer-tag-over-role`)          | → journal (decided): web ships from this app; rex-mobile keeps it on. |

### CI

| Topic               | journal-native                                                       | rex-mobile                                                                                                     | Suggested                                                                    |
| ------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Tool cache          | `*.tsbuildinfo`, `/tmp/jest_*`                                       | `node_modules/.cache` (tsc, Jest, stylelint)                                                                   | Pick one layout.                                                             |
| `check` script      | `scripts/check.ts` (Node, tested); steps run one after another       | `scripts/check.sh` (bash); lint steps and Jest steps run as two parallel groups, the Jest suites in turn       | Pick one and add it to `sync-shared-setup.sh`.                               |
| Actions pinning     | `actions.lock` pins every action to a commit; zizmor lints workflows | Tag pins in three workflows (`skills-update.yml`, `toolchain-update.yml`, `native-fingerprint.yml`); no zizmor | → rex (decided): two of them hold write permissions.                         |
| Native change alert | After merge, CI reopens the one "Rebuild the APK" issue              | `native-fingerprint.yml` labels the PR `needs-eas-build` and comments before merge                             | Decide: the label warns before merge; the issue tracks the rebuild after it. |

### Jest, TypeScript, Bun

| Topic                          | journal-native                                                                       | rex-mobile                                                                                           | Suggested                                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| lucide imports                 | One file per icon (`lucide-react-native/icons/<name>`), entry blocked by Oxlint      | Transforms the ESM package                                                                           | → rex: the full entry reads ~4,600 files, slow under Sophos, and Metro bundles every icon. |
| Coverage ignore comments       | None in the code; nothing enforces it                                                | Banned by `coverage-ignores-test.ts`; exclusions live in `collectCoverageFrom`, each with its reason | → journal: keeps the 100% gate honest.                                                     |
| `mise.toml`                    | Node 26.13.1; Renovate bumps it                                                      | Node 26.13.0, plus prek, uv and a `jira-tokens` task; `toolchain-update.yml` bumps it                | Same Node; each repo keeps its own update bot.                                             |
| `engines` and `packageManager` | Both in `package.json`; `scripts/repo-config.test.ts` keeps Bun equal to `mise.toml` | Both dropped; `mise.toml` pins Node and Bun, a test keeps `eas.json` equal to it                     | → journal: `mise.toml` already pins both, so drop the copies.                              |
| Bun age gate                   | 7 days                                                                               | 5 days (matches global `~/.bunfig.toml`)                                                             | Pick one; update the bot config with it.                                                   |
| Bun linker                     | `linker = "hoisted"` set explicitly                                                  | Default (AGENTS.md says keep hoisted)                                                                | → rex: make it explicit.                                                                   |
| Env vars                       | varlock (`.env.schema`, typed `ENV`)                                                 | `.env.example`, `process.env`                                                                        | → rex: a typed schema catches a missing var at build time.                                 |

### Agent setup

| Topic                  | journal-native                                                                                                                     | rex-mobile                                                                                                                           | Suggested                                                               |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| Format hook matcher    | `Edit\|Write\|MultiEdit`                                                                                                           | `Edit\|Write`                                                                                                                        | → rex.                                                                  |
| Format hook `mise env` | Runs `shfmt` and `shellcheck` from PATH                                                                                            | Loads `mise env` first, since hooks skip `load-toolchain.sh`'s PATH                                                                  | → journal: this repo is the source of the shared file; port, then sync. |
| Toolchain for Claude   | None; Bash finds tools through the shell's `mise activate`                                                                         | SessionStart `load-toolchain.sh` installs `mise.toml`'s tools and puts them on Claude's PATH; prepares Claude Code cloud sessions    | Decide: matters only if journal runs in Claude Code cloud.              |
| `CLAUDE.md`            | Imports `@AGENTS.md`; `lint:conventions` checks every one                                                                          | Symlink to `AGENTS.md`; `lint:conventions` checks every one                                                                          | Pick one.                                                               |
| `setup-worktree.sh`    | `post-checkout` runs it in every new worktree; copies `mise.local.toml`, `CLAUDE.local.md`, `.dev.vars`; links `.expo/build-cache` | Links `.expo/build-cache`, writes typed routes, copies `.env.example`; prek's `post-checkout` runs only `install-if-lock-changed.sh` | Share the common part of the script.                                    |
| `setup.sh`             | Unattended, idempotent; installs `mise.toml`'s tools with `--locked`                                                               | `setup-global.sh` (bash 3.2, machine-wide) plus a `/wizard`-style `setup.sh` that prompts                                            | Decide.                                                                 |
| Expo MCP guard         | AGENTS.md forbids `eas build`; no settings rule                                                                                    | `.claude/settings.json` denies the Expo MCP build, submit, workflow, sandbox and simulator tools                                     | → journal (decided): the free tier caps builds, so enforce the rule.    |
