# PR workflow: draft, AI review, owner merge

Every change reaches `main` through a PR. Draft means "waiting for AI review"; ready means "AI-reviewed, the owner's turn". Drafts cannot merge, so an unreviewed PR never ships by accident. Research and alternatives: `docs/research/agent-pr-review-workflow.md` (#49).

Run every `gh` write as `GH_TOKEN=$(gh auth token --user Fullchee) gh …`: the active `gh` account is the work one.

## Flow

1. **Agent implements**: in a worktree, on a branch named for the issue (`feat/42-streak-badge`).
2. **Agent opens a draft**: `gh pr create --draft -R Fullchee/journal --title "feat(habits): add streak badge" --body "Closes #42"`. The title is a conventional commit: the squash commit takes it, and so does the EAS update message. Never enable auto-merge.
3. **CI runs**: the `pull_request` trigger runs `check` and the secrets scan. The ruleset requires `check`.
4. **Orca picks it up**: the scheduled automation below finds the oldest draft and starts a run.
5. **AI reviews**: the run calls `/review-pr <n>`, pushes fix commits, and posts one summary comment ending `Reviewed at <short sha>`.
6. **AI marks ready**: no unfixed `High` finding means `gh pr ready <n>`. Otherwise the PR stays a draft, with the reasons in the comment.
7. **New pushes reset it**: any agent pushing to a ready PR first runs `gh pr ready --undo <n>`, so the next run reviews it again. The owner may skip this for their own small fixes.
8. **Owner merges**: read the ready PR or not, then `gh pr merge <n> --squash --delete-branch`.
9. **Ship**: the `main` push deploys the Worker and publishes the EAS update; `Closes #N` closes the issue.

## The review automation

The owner creates it once:

```bash
orca automations create \
  --name "AI review of draft PRs" \
  --provider claude --repo name:journal --setup run \
  --trigger "*/30 * * * *" \
  --precheck 'GH_TOKEN=$(gh auth token --user Fullchee) gh pr list -R Fullchee/journal --draft --json number --jq "length > 0" | grep -q true' \
  --prompt "Review the oldest open draft PR in Fullchee/journal with /review-pr <number>. Use GH_TOKEN=\$(gh auth token --user Fullchee) for every gh call. Then post one summary comment, even with no fixes. If no High finding is left unfixed, run gh pr ready <number>. Otherwise leave it as a draft."
```

- **Precheck**: with no drafts open, no agent starts.
- **`--setup run`**: `/review-pr` runs tests while it fixes, so the worktree needs `bun install`.
- **One PR per run**: keeps runs short and stops two runs reviewing the same PR.

Find the next draft by hand:

```bash
gh pr list -R Fullchee/journal --draft --state open \
  --json number,title,headRefOid,updatedAt \
  --jq 'sort_by(.updatedAt) | .[0]'
```
