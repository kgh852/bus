set -e
N=$1; BASE=$2; TITLE=$3; BODY=$4
S=~/.claude/plugins/cache/claude-plugins-official/superpowers/7.0.2/skills/executing-plans/scripts
npm run build >/dev/null; npm run lint >/dev/null
git add -A; ! git diff --cached | grep -q e20f1f23 
git commit -q -m "$TITLE"
"$S/task-done" docs/superpowers/plans/2026-12-29-bus-v1.md $N $BASE -- npm test | tail -2
git push -q -u origin HEAD 2>/dev/null
gh pr create --title "$TITLE" --body "$BODY"
