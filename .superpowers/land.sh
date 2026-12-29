sleep 8
if timeout 500 gh pr checks "$1" --watch --interval 8 > /dev/null; then gh pr merge "$1" --squash --body ""; echo merged; else gh pr checks "$1"; gh run view --log-failed "$(gh run list -L1 --json databaseId -q '.[0].databaseId')" | tail -60; fi
