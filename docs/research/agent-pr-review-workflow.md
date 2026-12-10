# Agent PR workflow with an AI review gate

Researched 2026-11-28 for #49. Sources: GitHub docs (pull requests, reviews, search, branch protection, Actions events), the `gh` manual, `orca automations --help` and the Orca automations reference, the `review-pr` and `code-review` skills, and this repo's workflows.

Since then, #53 added the `pull_request` CI trigger and a ruleset that rejects direct pushes to `main` and requires `check`. #42 applied the workflow below. On 2026-12-09 the owner retired it: agents now commit straight to `main` (see `AGENTS.md`).

## Answer

**Use draft vs ready as the review state. Draft means "waiting for AI review"; ready means "AI-reviewed, the owner may look".**

- **Agents open drafts**: every agent PR starts as a draft (`gh pr create --draft`).
- **The AI reviewer flips it**: after `/review-pr` finishes with no `High` finding left, it runs `gh pr ready`.
- **Orca finds the work**: a scheduled Orca automation lists open drafts and reviews the oldest one per run.
- **New pushes reset it**: an agent that pushes to a ready PR first runs `gh pr ready --undo`, so it gets reviewed again.
- **No GitHub approvals**: every PR and every review comes from the `Fullchee` account, and authors cannot approve their own PRs.
- **CI needs one change**: `ci.yml` runs only on `main` pushes today; add a `pull_request` trigger so each PR gets the `check` job.

## 1. How a PR shows its review state

| Option                                              | How it reads                                  | Blocks merge?                | Can the AI set it?            | Verdict       |
| --------------------------------------------------- | --------------------------------------------- | ---------------------------- | ----------------------------- | ------------- |
| **Draft vs ready**                                  | Draft = needs AI review; ready = owner's turn | Yes, drafts cannot merge     | Yes, `gh pr ready`            | **Use this**  |
| **Labels** (`needs-ai-review`, `ready-for-human`)   | Any label you define                          | No                           | Yes, `gh pr edit --add-label` | Second choice |
| **GitHub review status** (`review:none`, approvals) | Built-in review decision                      | Only with required approvals | No, not as the same account   | Reject        |

### Draft vs ready (recommended)

- **Built in**: "Draft pull requests cannot be merged, and code owners are not automatically requested to review them." ([About pull requests](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/proposing-changes-to-your-work-with-pull-requests/about-pull-requests))
- **Safe by default**: an unreviewed PR cannot be merged by accident, even by the owner, until it is marked ready. ([Changing the stage of a PR](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/proposing-changes-to-your-work-with-pull-requests/changing-the-stage-of-a-pull-request))
- **One command each way**: `gh pr ready` marks it ready; `gh pr ready --undo` converts it back to draft. ([gh pr ready](https://cli.github.com/manual/gh_pr_ready))
- **Easy to query**: `gh pr list --draft` or the search qualifier `draft:true`. ([Search: draft PRs](https://docs.github.com/en/search-github/searching-on-github/searching-issues-and-pull-requests#search-for-draft-pull-requests), `gh pr list --help`)
- **Visible**: GitHub's PR list shows the draft badge, so the owner's queue is "open, not draft".
- **Limit**: draft only has two states. A failed AI review (a `High` finding it could not fix) stays draft; the summary comment says why.

### Labels

- **Work on PRs**: "Once a label exists, you can use the label on any issue, pull request, or discussion within that repository." ([Managing labels](https://docs.github.com/en/issues/using-labels-and-milestones-to-track-work/managing-labels))
- **No merge block**: a `needs-ai-review` PR can still be merged by mistake.
- **Name clash**: `ready-for-human` already means "requires human implementation" for issues (`docs/agents/triage-labels.md`). Reusing it on PRs gives one label two meanings.
- **Two labels must stay in sync**: an agent can add one and forget to remove the other.

### GitHub review status

- **Self-approval is blocked**: "Pull request authors cannot approve their own pull requests." ([Approving a PR with required reviews](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/reviewing-changes-in-pull-requests/approving-a-pull-request-with-required-reviews))
- **Same account everywhere**: agents open PRs and post reviews as `Fullchee` (`GH_TOKEN=$(gh auth token --user Fullchee)`). An "Approve" from the AI is impossible.
- **`review:none` can't tell**: it "matches pull requests that have not been reviewed" ([Search: review status](https://docs.github.com/en/search-github/searching-on-github/searching-issues-and-pull-requests#search-by-pull-request-review-status-and-reviewer)). `/review-pr` posts a plain comment, not a review (`~/.claude/skills/review-pr/SKILL.md` step 10). So every PR stays `review:none`.
- **A second account or GitHub App** could approve. It adds a token to manage and a bot identity on a public repo, for a one-owner project. Not worth it.

## 2. The Orca automation that reviews drafts

### Scheduled project automation (recommended)

`orca automations create` takes a schedule, a prompt, an agent and a repo; with `--repo` it makes a new worktree per run (`orca automations create --help`).

```bash
orca automations create \
  --name "AI review of draft PRs" \
  --provider claude --repo name:journal --setup run \
  --trigger "*/30 * * * *" \
  --precheck 'GH_TOKEN=$(gh auth token --user Fullchee) gh pr list -R Fullchee/journal --draft --json number --jq "length > 0" | grep -q true' \
  --prompt "Review the oldest open draft PR in Fullchee/journal with /review-pr <number>. Use GH_TOKEN=\$(gh auth token --user Fullchee) for every gh call. Then post one summary comment, even with no fixes. If no High finding is left unfixed, run gh pr ready <number>. Otherwise leave it as a draft."
```

- **Precheck skips empty runs**: "exit code 0 continues; any other exit, error, or timeout skips the run" (`orca skills get orca-cli --reference automations`). No draft PRs means no agent starts.
- **`--setup run`**: `/review-pr` runs tests while it fixes, so the worktree needs `bun install`. Explicit choices override the repo's setup policy (`orca automations create --help`).
- **One PR per run**: keeps each run short and stops two runs from reviewing the same PR. The next run takes the next draft.
- **The finder query**:

```bash
gh pr list -R Fullchee/journal --draft --state open \
  --json number,title,headRefOid,isDraft,labels,updatedAt \
  --jq 'sort_by(.updatedAt) | .[0]'
```

Equivalent search: `gh pr list --search "is:open draft:true"` ([Search syntax](https://docs.github.com/en/search-github/searching-on-github/searching-issues-and-pull-requests)).

### Event-driven bot (optional, faster)

- **Event exists**: `github.pr_opened in=Fullchee/journal from=me` starts a bot run for PRs you open, "the ones your agents' workers open too" (`orca automations trigger-options --source github`; automations reference).
- **But own pushes start nothing**: "Your own pushes, comments, reviews and labels start nothing (the bot works as you)". So `github.pr_pushed` and `github.pr_ready` never fire for this repo's agents.
- **Needs more setup**: a bot, its GitHub connector, and the Orca GitHub app on the repo.
- **Use it only as an add-on**: the schedule still has to catch re-reviews after new pushes.

### How the reviewer posts results

- **`/review-pr`** runs Bugs, Style, Cross-file and Spec passes in sub-agents, fixes real findings, commits and pushes them, and posts **one summary comment**. It posts "no other reviews or comments" (`~/.claude/skills/review-pr/SKILL.md`).
- **Gap 1, no comment without fixes**: step 10 posts only "when the target is a PR and at least one fix was made". The automation prompt must ask for a comment every time, so the owner sees a clean review too.
- **Gap 2, Spec pass reads Jira**: step 3 looks for a Jira ticket. This repo uses GitHub issues, so the Spec pass skips. The default Bugs provider, `/code-review`, does read `#123`-style refs in commit messages as its spec (`~/.claude/skills/code-review/SKILL.md` step 2). Put `Closes #N` in every PR body and commit.
- **Gap 3, no repo rules**: `review-pr/repos/` holds only `watrhub-django`. Journal PRs get only the generic rules plus `/code-review`'s standards pass, which reads `AGENTS.md`.
- **Verdict drives the state**: `/review-pr` reports `Changes needed` when a `High` row is unfixed, else `Ready to merge`. Map `Ready to merge` to `gh pr ready`.
- **Fixes need push access**: `/review-pr` pushes to the PR branch and never force pushes (`~/.claude/skills/push-fixes/SKILL.md`). The run needs the `Fullchee` push setup from the global failure log.

### Avoiding re-review

- **Draft state is the marker**: once the reviewer runs `gh pr ready`, the PR drops out of `--draft` and is never picked again.
- **Re-review on new pushes**: GitHub does not move a PR back to draft on a push. Any agent that pushes to a ready PR runs `gh pr ready --undo` first. The next scheduled run then reviews it again.
- **Owner pushes**: when the owner pushes a small fix, they choose. Leave it ready, or run `gh pr ready --undo` to ask for another AI pass.
- **Audit trail**: end each summary comment with `Reviewed at <short sha>`. A later run can compare it with `headRefOid` from `gh pr list --json` to review only the new commits.

## 3. How it fits this repo

### CI

- **Today, PRs get no CI**: `.github/workflows/ci.yml` runs on `push` to `main` and `workflow_dispatch` only. `secrets.yml` runs on `main` pushes and a weekly schedule.
- **Add `pull_request`**: by default it runs on `opened`, `synchronize` and `reopened` ([Events that trigger workflows](https://docs.github.com/en/actions/writing-workflows/choosing-when-your-workflow-runs/events-that-trigger-workflows#pull_request)). Keep the same `paths-ignore`, so docs-only PRs skip `check`.
- **Release stays on `main`**: the `release` job has `if: github.ref == 'refs/heads/main'`. On a PR, `GITHUB_REF` is `refs/pull/<n>/merge`, so a PR never deploys or publishes an update.
- **Concurrency still works**: the `check` group is `check-${{ github.ref }}`, so each PR gets its own group.
- **Secrets scan**: add `pull_request` to `secrets.yml` too, so a leaked token fails before merge, not after.
- **Forks**: the repo is public. `pull_request` runs from forks get no secrets; `check` needs none, so this is safe.

### EAS updates

- **Merge = ship**: every non-docs `main` push deploys the Worker and runs `eas update --channel production` (`docs/eas.md`, `ci.yml` `release` job). Merging a PR ships it to the phone.
- **Native changes**: the fingerprint check still reopens "Rebuild the APK" after the merge. Nothing changes there.
- **Squash merge keeps one commit**: `gh pr merge <n> --squash --delete-branch`. The PR title becomes the commit subject, so titles must be conventional commits (for example `feat(habits): add streak badge`). The update message is `git log -1 --format=%s`, so it shows that title.

### Account, ownership and protection

- **Write as `Fullchee`**: every `gh pr create`, `gh pr ready` and `gh pr comment` needs `GH_TOKEN=$(gh auth token --user Fullchee)`; the active `gh` account is the work one.
- **No required approvals**: GitHub can "require that all pull requests receive a specific number of approving reviews" ([About protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)). With one owner who cannot self-approve, that blocks every merge unless the owner bypasses it.
- **No ruleset for now**: `main` has no protection and no rulesets (`gh api repos/Fullchee/journal/rulesets` returns `[]`). A required `check` status would block docs-only PRs, since `paths-ignore` means `check` never reports. Admins bypass branch protection by default anyway.
- **The gate is the draft**: draft PRs cannot merge, which is the one guard this setup needs.
- **The owner reviews by choice**: issue #42 says the owner may or may not read every change. Ready PRs wait in the list; the owner merges them, or tells an agent to.

## AGENTS.md changes for #42

Applied in #42. The "Current" quotes are the rules as of this research; #53 had already replaced rule 1 with PRs that merged themselves once CI passed, which #42 replaced with draft PRs.

1. **The no-PR rule**
   - Before #53: no PRs; agents squash-merged branches into `main` locally.
   - Proposed: "Open every change as a draft PR (`gh pr create --draft`) with a conventional-commit title and `Closes #N` in the body. An AI review marks it ready; the owner squash-merges ready PRs (`gh pr merge --squash --delete-branch`). See `docs/agents/pr-workflow.md`."
2. **Fan-out rule**
   - Current: "After `/triage` or a plan, fan unblocked `ready-for-agent` issues out to parallel worktree agents without asking. Land shared setup on `main` first and name one owner per shared file in each brief."
   - Proposed: "After `/triage` or a plan, fan unblocked `ready-for-agent` issues out to parallel worktree agents without asking; each opens one draft PR. Merge the shared-setup PR first and name one owner per shared file in each brief."
3. **Closing issues**
   - Current: "Close an issue once its work ships to `main`; the owner opens a new ticket for changes, so skip `ready-for-human` for verification (2026-11-10)."
   - Proposed: "Put `Closes #N` in the PR body so the merge closes the issue; the owner opens a new ticket for changes, so skip `ready-for-human` for verification (2026-11-10)."
4. **Checking merged `main`**
   - Before #53: "After parallel agents push to `main`, run `bun run lint` and `bun run test` on the merged `main` before calling the work done: each agent checked only its own tree (2026-11-12)."
   - Proposed: "After merging several PRs in a row, check the `main` CI run: each PR's check ran against an older `main` (2026-11-12)."
5. **Rejected pushes**
   - Current: "When a push is rejected after a green pre-push hook, another session pushed meanwhile: fetch, rebase your own commits, and push with `--no-verify` only if upstream's new commits touch none of your files."
   - Proposed: keep it, and add "Before pushing to a PR that is not a draft, run `gh pr ready --undo <n>` so the AI review runs again."
6. **Waiting on CI**
   - Current: "Tests and full fallow run only in CI, on purpose: push without waiting on CI."
   - Proposed: keep it, and add "CI runs on each PR; the AI reviewer may wait for it, the pushing agent does not."

Also:

- **Add a rule**: "Run every `gh` write in this repo with `GH_TOKEN=$(gh auth token --user Fullchee)`." It lives in the global failure log today; agents in Orca runs may not load it.
- **Add a doc**: `docs/agents/pr-workflow.md` with the steps below, linked from rule 1 (done in #42).
- **Leave alone**: `docs/agents/issue-tracker.md` "PRs as a request surface: no". It is about outside PRs, not agent PRs.
- **Global `CLAUDE.md`**: "When work goes straight to `main`, say ..." stays true and needs no change.

## Recommended workflow

1. **Agent implements**: in a worktree, on a branch named for the issue (for example `feat/42-streak-badge`).
2. **Agent opens a draft**: `GH_TOKEN=$(gh auth token --user Fullchee) gh pr create --draft --title "feat(habits): add streak badge" --body "Closes #123"`.
3. **CI runs**: the new `pull_request` trigger runs `check` and the secrets scan on the PR.
4. **Orca picks it up**: within 30 minutes the scheduled automation's precheck finds the draft and starts a run.
5. **AI reviews**: the run calls `/review-pr <n>`, pushes fix commits, and posts one summary comment ending `Reviewed at <sha>`.
6. **AI marks ready**: no unfixed `High` finding means `gh pr ready <n>`; otherwise it stays draft with the reasons in the comment.
7. **New pushes reset it**: any agent pushing to a ready PR first runs `gh pr ready --undo <n>`.
8. **Owner merges**: read the ready PR, or skip reading, then `gh pr merge <n> --squash --delete-branch`.
9. **Ship**: the `main` push deploys the Worker and publishes the EAS update; the merge closes the issue.
