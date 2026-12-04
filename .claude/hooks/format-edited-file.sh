#!/usr/bin/env bash
# Formats each file Claude edits, in the main checkout or any worktree of this repo.
f=$(jq -r '.tool_input.file_path')
dir=$(dirname "$f")
[ "$(git -C "$dir" rev-parse --path-format=absolute --git-common-dir 2>/dev/null)" = \
	"$(git -C "$CLAUDE_PROJECT_DIR" rev-parse --path-format=absolute --git-common-dir)" ] || exit 0
# oxfmt and oxlint read their config from the working directory, so run them from the file's worktree.
cd "$(git -C "$dir" rev-parse --show-toplevel)" || exit 0
node_modules/.bin/oxfmt --no-error-on-unmatched-pattern "$f" >/dev/null 2>&1
case "$f" in
*.js | *.cjs | *.mjs | *.jsx | *.ts | *.tsx)
	# Joining lines can break anti-slop's blank-line rule, which only --fix repairs.
	node_modules/.bin/oxlint --fix "$f" >/dev/null 2>&1
	;;
*.sh)
	# Hooks don't get load-toolchain.sh's PATH, so take mise.toml's shfmt and shellcheck from mise here.
	if command -v mise >/dev/null 2>&1 && mise_env=$(mise env --shell bash); then eval "$mise_env"; fi
	# lint:sh fails on unformatted scripts.
	shfmt --write "$f" >/dev/null 2>&1
	# Exit 2 hands shellcheck's findings back to Claude.
	if ! out=$(shellcheck "$f" 2>&1); then
		echo "$out" >&2
		exit 2
	fi
	;;
*.css)
	# Exit 2 hands the errors --fix can't solve back to Claude.
	if ! out=$(node_modules/.bin/stylelint --fix --allow-empty-input "$f" 2>&1); then
		echo "$out" >&2
		exit 2
	fi
	;;
esac
exit 0
