#!/usr/bin/env bash
# The operator's 게시판 on hazelle.app from the shell: reads posts, comments as 운영자, sets a post's status.
#   scripts/board.sh list [name=value ...]   the list route's query: visibility=operator, status=open, category=bug,
#                                            q=words, limit=20, after=<the next of the answer before>
#   scripts/board.sh show <post>
#   scripts/board.sh comment <post> <text> [the comment it answers]
#   scripts/board.sh status <post> open|seen|working|done|declined [the version, with done]
# Runs scripts/board.mjs inside the app's container over ssh, so it needs what deploy.sh needs to reach the machine:
# the Terraform state in infra/ and ssh as root. The app gets no route, token or port for it: root on the machine is
# the operator already.
set -euo pipefail
cd "$(dirname "$0")/.."
job=$(node -e 'process.stdout.write(Buffer.from(JSON.stringify(process.argv.slice(1))).toString("base64"))' -- "$@")
host=$(terraform -chdir=infra output -raw ip)
ssh -o BatchMode=yes -o ConnectTimeout=15 "root@$host" "hazelle-compose exec -T -e JOB=$job app node --disable-warning=ExperimentalWarning --input-type=module -" <scripts/board.mjs
