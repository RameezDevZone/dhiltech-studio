#!/bin/bash
# Every few minutes (studio-idle.timer): stop this host when nobody has used the
# Studio for IDLE_MINUTES and nothing is running. Before stopping it backs up
# MongoDB to S3 and schedules a wake-up 5 minutes before the next scheduled work:
# an approved post or the daily search check (/internal/idle `nextWakeAt`).
# Keep it awake for maintenance: `sudo touch /opt/studio/stay-awake` (lasts 4 hours
# from the touch; delete the file to end it sooner).
set -uo pipefail
set -a; source /opt/studio/host.env; set +a
log() { echo "studio-idle: $*"; }
cd /opt/studio

STAY=/opt/studio/stay-awake
if [ -f "$STAY" ] && [ $(( $(date +%s) - $(stat -c %Y "$STAY") )) -lt 14400 ]; then
  log "stay-awake file is set"; exit 0
fi
# deploy/deploy-aws.sh sets this for the length of a deploy (at most 30 minutes, in
# case a deploy dies without removing it).
DEPLOYING=/opt/studio/deploying
if [ -f "$DEPLOYING" ] && [ $(( $(date +%s) - $(stat -c %Y "$DEPLOYING") )) -lt 1800 ]; then
  log "deploy in progress"; exit 0
fi

NOW=$(date +%s)
UPTIME=$(cut -d. -f1 /proc/uptime)
REPORT="$(timeout 30 docker compose exec -T studio node -e \
  "fetch('http://127.0.0.1:4747/internal/idle').then(r=>r.text()).then(t=>console.log(t)).catch(()=>process.exit(1))" 2>/dev/null)"
NEXT_S=""
if [ -n "$REPORT" ] && jq -e .idleSeconds >/dev/null 2>&1 <<<"$REPORT"; then
  IDLE=$(jq -r .idleSeconds <<<"$REPORT")
  BUSY=$(jq -r '.busy | join(",")' <<<"$REPORT")
  # nextWakeAt = the earlier of the next post and the daily search check (older
  # Studio images only report nextPostAt).
  NEXT=$(jq -r '.nextWakeAt // .nextPostAt // empty' <<<"$REPORT")
  [ -z "$BUSY" ] || { log "busy: $BUSY"; exit 0; }
  [ "$IDLE" -ge $(( IDLE_MINUTES * 60 )) ] || { log "last used ${IDLE}s ago"; exit 0; }
  if [ -n "$NEXT" ]; then
    NEXT_S=$(date -d "$NEXT" +%s)
    # Due within 20 minutes: stay up and do it. Overdue by more than 30 minutes:
    # the scheduler isn't going to do it, don't let it keep the host awake.
    if [ "$NEXT_S" -lt $(( NOW + 1200 )) ] && [ "$NEXT_S" -gt $(( NOW - 1800 )) ]; then
      log "scheduled work is due at $NEXT"; exit 0
    fi
    [ "$NEXT_S" -gt "$NOW" ] || NEXT_S=""
  fi
  log "idle for ${IDLE}s, nothing running: going to sleep"
  KNOW_NEXT=1
else
  # The Studio isn't answering (still starting, or broken). Give it 45 minutes,
  # then stop anyway rather than pay for a host nobody can use.
  [ "$UPTIME" -ge 2700 ] || { log "Studio not answering yet"; exit 0; }
  log "Studio has not answered for 45+ minutes of uptime: going to sleep anyway"
  KNOW_NEXT=0
fi

IID="$(TOKEN=$(curl -sf -X PUT http://169.254.169.254/latest/api/token -H 'X-aws-ec2-metadata-token-ttl-seconds: 60'); \
  curl -sf -H "X-aws-ec2-metadata-token: $TOKEN" http://169.254.169.254/latest/meta-data/instance-id)"

if [ -n "$NEXT_S" ]; then
  WAKE=$(date -u -d "@$(( NEXT_S - 300 ))" +%Y-%m-%dT%H:%M:%S)
  TARGET="$(jq -nc --arg role "$WAKE_ROLE_ARN" --arg iid "$IID" \
    '{Arn:"arn:aws:scheduler:::aws-sdk:ec2:startInstances",RoleArn:$role,Input:({InstanceIds:[$iid]}|tojson)}')"
  aws scheduler delete-schedule --region "$REGION" --name "$WAKE_SCHEDULE_NAME" >/dev/null 2>&1 || true
  if ! aws scheduler create-schedule --region "$REGION" --name "$WAKE_SCHEDULE_NAME" \
      --schedule-expression "at($WAKE)" --schedule-expression-timezone UTC \
      --flexible-time-window Mode=OFF --action-after-completion DELETE --target "$TARGET" >/dev/null; then
    # Sleeping now would miss the post: stay up, try again next run.
    log "couldn't schedule the wake-up for the next post: staying awake"; exit 0
  fi
  log "wake-up scheduled for $WAKE UTC (next scheduled work $NEXT)"
elif [ "$KNOW_NEXT" = 1 ]; then
  aws scheduler delete-schedule --region "$REGION" --name "$WAKE_SCHEDULE_NAME" >/dev/null 2>&1 || true
fi

# Backup of every app's database (MongoDB is small; the bucket keeps 45 days, versioning keeps same-day overwrites).
F="/data/backups/mongo-$(date -u +%F).archive.gz"
if timeout 300 docker compose exec -T mongo mongodump --quiet --archive --gzip > "$F.tmp"; then
  mv "$F.tmp" "$F"
  aws s3 cp "$F" "s3://$BUCKET/backups/$(basename "$F")" --region "$REGION" --only-show-errors || log "backup upload failed"
  find /data/backups -name 'mongo-*.archive.gz' -mtime +7 -delete
else
  rm -f "$F.tmp"; log "backup failed (stopping anyway)"
fi

# studio.service stops the containers cleanly on the way down. The instance's
# shutdown behaviour is "stop", so this stops (never terminates) it.
systemctl poweroff
