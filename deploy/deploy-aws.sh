#!/usr/bin/env bash
# Deploys the live Studio (https://studio.dhiltech.com) through SSM (no SSH): wakes the host if it
# sleeps, copies deploy/host/ to /opt/studio, then runs deploy.sh there (.env from Secrets Manager,
# pull, restart, health check). The pipeline (deploy/buildspec.yml) runs this after every push.
#   ./deploy/deploy-aws.sh [image tag=latest] [aws profile=skillstar, "" = default credentials]
# Exits non-zero unless the deploy ends healthy. The host is the one SkillStar Studio ran on: its AWS
# names are still skillstar-studio. It is described in the SkillStar repo, skillstar-infra/terraform/studio.
set -euo pipefail
TAG="${1:-latest}"
PROFILE="${2-skillstar}"
REGION="ap-southeast-2"
AWS=(aws --region "$REGION")
[ -n "$PROFILE" ] && AWS+=(--profile "$PROFILE")
HERE="$(cd "$(dirname "$0")" && pwd)"

# The host is on demand: wake it first if it's asleep. A host that is already up may be
# near its idle limit, so the deploy holds it awake with /opt/studio/deploying (read by
# studio-idle.sh); after the restart, the restart itself counts as fresh use.
STATE="$("${AWS[@]}" ec2 describe-instances --filters Name=tag:Name,Values=skillstar-studio Name=instance-state-name,Values=pending,running,stopping,stopped --query 'Reservations[0].Instances[0].State.Name' --output text)"
if [ "$STATE" != "running" ]; then "$HERE/wake-aws.sh" "$PROFILE" || true; fi
ID="$("${AWS[@]}" ec2 describe-instances --filters Name=tag:Name,Values=skillstar-studio Name=instance-state-name,Values=running --query 'Reservations[0].Instances[0].InstanceId' --output text)"
[ "$ID" != "None" ] || { echo "No running skillstar-studio instance."; exit 1; }

# A host that has just woken needs its SSM agent online before it takes commands.
for _ in $(seq 1 36); do
  PING="$("${AWS[@]}" ssm describe-instance-information --filters "Key=InstanceIds,Values=$ID" --query 'InstanceInformationList[0].PingStatus' --output text 2>/dev/null || true)"
  [ "$PING" = "Online" ] && break
  sleep 5
done

# deploy/host/ → /opt/studio (compose file, deploy.sh, the sleep script), as one small archive.
FILES_B64="$(tar -C "$HERE/host" --owner=0 --group=0 -czf - docker-compose.yml deploy.sh studio-idle.sh | base64 | tr -d '\r\n')"
# Each deploy pulls a ~2.6 GB image and may rebuild Caddy (several GB of Go build) on a small
# root disk. First drop unused images older than a day (the running one stays as the rollback)
# and the whole build cache, which image prune leaves behind: it grew to 7.5 GB and every deploy
# from 2026-12-13 to 12-22 failed with "no space left on device".
PRUNE="docker image prune -af --filter until=24h || true; docker builder prune -af || true"
# The commands run as one script whose exit code is the last command's: keep deploy.sh's.
DEPLOY="/opt/studio/deploy.sh $TAG; RC=\$?; rm -f /opt/studio/deploying; exit \$RC"
# Unpacked beside, then moved in one by one: a script that is running keeps its own copy.
COPY="set -e; rm -rf /opt/studio/.new; mkdir -p /opt/studio/.new; echo $FILES_B64 | base64 -d | tar -xzf - -C /opt/studio/.new; chmod 755 /opt/studio/.new/*.sh; mv -f /opt/studio/.new/* /opt/studio/; rmdir /opt/studio/.new; set +e"
PARAMS="$(jq -nc --arg copy "$COPY" --arg prune "$PRUNE" --arg deploy "$DEPLOY" '{commands: ["touch /opt/studio/deploying", $copy, $prune, $deploy], executionTimeout: ["900"]}')"
CMD="$("${AWS[@]}" ssm send-command --instance-ids "$ID" --document-name AWS-RunShellScript --comment "studio deploy $TAG" --parameters "$PARAMS" --query Command.CommandId --output text)"
echo "Deploying $TAG to $ID (command $CMD)…"

STATUS=Pending
for _ in $(seq 1 90); do
  sleep 10
  STATUS="$("${AWS[@]}" ssm get-command-invocation --command-id "$CMD" --instance-id "$ID" --query Status --output text 2>/dev/null || echo Pending)"
  case "$STATUS" in Success | Failed | Cancelled | TimedOut) break ;; esac
done
"${AWS[@]}" ssm get-command-invocation --command-id "$CMD" --instance-id "$ID" --query '[StandardOutputContent,StandardErrorContent]' --output text | tail -20 || true
echo "Deploy status: $STATUS"
[ "$STATUS" = "Success" ]
