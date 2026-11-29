---
name: land-renovate-updates
description: Open a draft PR for each update on the Renovate Dependency Dashboard (#1) that passes `bun run check`, and record why the rest failed. Run weekly by an Orca automation.
disable-model-invocation: true
---

# Land Renovate updates

Renovate lists pending updates on the Dependency Dashboard, issue #1. This skill applies each one in this worktree, keeps the ones that go **green** under `bun run check`, and reports the **red** ones on #1. Run every `gh` command as `GH_TOKEN=$(gh auth token --user Fullchee) gh … -R Fullchee/journal`.

An **update** is one dashboard checkbox line, a single package or a Renovate group (`oxc tooling`, `dev dependencies`). The packages in a group move together, in one commit.

## Steps

1. Read the merge rules in `AGENTS.md` ("Agent workflow"). Today they say: one draft PR per change, never auto-merge; the owner merges. Follow them if they changed.

2. List the updates. Done when you have, for each update, its packages and new versions.

   ```bash
   gh issue view 1 -R Fullchee/journal --json body -q .body > /tmp/dashboard.md
   grep -E -- '- \[[ x]\] <!-- [a-z-]+-branch=' /tmp/dashboard.md   # one line per update
   grep -F 'Updates:' /tmp/dashboard.md                              # package, current → new
   ```

   An open Renovate branch or PR for an update (`gh pr list --author app/renovate`, `git ls-remote origin 'refs/heads/renovate/*'`) shows the exact `package.json` change: read it with `git diff origin/main...origin/<branch> -- package.json`.

   No updates: reply "No Renovate updates" and stop.

3. For each update, one at a time, on its own branch off `origin/main` (`git fetch origin main && git switch -c chore/deps-<slug> FETCH_HEAD`):
   1. Apply it. Write the new version in `package.json` in the form the old one used (keep `^`, `~` or an exact pin), then `bun install`. For an Expo or React Native package (the Expo SDK list in `renovate.json5`), run `bunx expo install <pkg>` instead, so the SDK picks the version.
   2. `bun install` refuses a version younger than `minimumReleaseAge` (`bunfig.toml`): that update is red, reason "too new". Never lower the setting.
   3. Run `bun run check`. Read the whole output of a failed step.
   4. **Green**: commit only `package.json` and `bun.lock`, with Renovate's line as the subject: `git commit -m "chore(deps): update oxc tooling (oxfmt, oxlint)" -- package.json bun.lock`.
   5. **Red**: note the failing step and its first error, then `git restore package.json bun.lock && bun install`.

   Done when every update is either committed or noted with a reason.

4. A native package (one with an `android/` folder, or labelled `native-risk` in `renovate.json5`) lands like any other. CI's fingerprint check flags the change and the owner rebuilds the APK; never build it here.

5. Open one draft PR per green update, from its branch. `main` rejects direct pushes; never enable auto-merge:

   ```bash
   git log --oneline FETCH_HEAD..   # only this update's commit
   ```

   Then, as separate commands:

   ```bash
   git push -u origin HEAD 2>&1 | grep -E -- '->|rejected|error:'
   gh pr create --draft -R Fullchee/journal --fill
   ```

   `--fill` titles the PR with the commit subject, which the squash merge keeps. The AI review marks it ready and the owner merges it (`docs/agents/pr-workflow.md`).

6. Refresh #1. Tick its "run again" box so Renovate redraws the dashboard:

   ```bash
   sed 's/- \[ \] <!-- manual job -->/- [x] <!-- manual job -->/' /tmp/dashboard.md > /tmp/dashboard.new.md
   gh issue edit 1 -R Fullchee/journal --body-file /tmp/dashboard.new.md
   ```

   With red updates, comment on #1: one bullet per update, its failing step and first error.

## Report

- Green: one bullet per update, with its draft PR link.
- Red: one bullet per update, with its reason.
- Whether any green update changes native code (the owner then rebuilds the APK).
