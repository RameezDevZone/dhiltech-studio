#!/usr/bin/env bash
# Wakes the on-demand AWS Studio host from a terminal (the browser way is opening
# https://studio.dhiltech.com and entering the password) and waits until the
# Studio answers. Run it before using the Studio's MCP from Claude Code: a sleeping
# host can't answer MCP calls, and they don't wake it.
#   ./deploy/wake-aws.sh [aws profile=skillstar, "" = default credentials (the pipeline)]
set -euo pipefail
PROFILE="${1-skillstar}"
REGION="ap-southeast-2"
AWS=(aws --region "$REGION")
[ -n "$PROFILE" ] && AWS+=(--profile "$PROFILE")
URL="https://studio.dhiltech.com/healthz"
ID="$("${AWS[@]}" ec2 describe-instances --filters Name=tag:Name,Values=skillstar-studio Name=instance-state-name,Values=pending,running,stopping,stopped --query 'Reservations[0].Instances[0].InstanceId' --output text)"
[ "$ID" != "None" ] || { echo "No skillstar-studio instance."; exit 1; }
STATE="$("${AWS[@]}" ec2 describe-instances --instance-ids "$ID" --query 'Reservations[0].Instances[0].State.Name' --output text)"
if [ "$STATE" = "stopping" ]; then
  echo "It's going to sleep; waiting for that to finish…"
  "${AWS[@]}" ec2 wait instance-stopped --instance-ids "$ID"
  STATE=stopped
fi
if [ "$STATE" = "stopped" ]; then
  echo "Waking $ID…"
  "${AWS[@]}" ec2 start-instances --instance-ids "$ID" >/dev/null
fi
"${AWS[@]}" ec2 wait instance-running --instance-ids "$ID"
for i in $(seq 1 60); do
  if curl -sf -o /dev/null "$URL"; then echo "Studio is up: https://studio.dhiltech.com"; exit 0; fi
  sleep 5
done
echo "The machine is on but the Studio isn't answering yet (first boot builds Caddy: give it a few minutes)."
exit 1
