#!/usr/bin/env bash
# Restores a backup made by backup.sh (a new laptop, another server). It REPLACES the
# Studio databases and library here.
#   ./scripts/restore.sh backups/2027-01-05-1030
set -euo pipefail
cd "$(dirname "$0")/.."
SRC="${1:?Usage: scripts/restore.sh <backup folder>}"
[ -f "$SRC/mongo.archive.gz" ] || { echo "No mongo.archive.gz in $SRC"; exit 1; }
read -r -p "This replaces the Studio's databases and library on this machine. Type RESTORE to go on: " ok
[ "$ok" = "RESTORE" ] || { echo "Stopped."; exit 1; }
if [ -f "$SRC/env" ]; then
  if [ -f .env ] && ! cmp -s "$SRC/env" .env; then cp .env ".env.before-restore"; echo "Kept the old .env as .env.before-restore"; fi
  cp "$SRC/env" .env && chmod 600 .env
fi
docker compose up -d --wait mongo
docker compose exec -T mongo mongorestore --quiet --archive --gzip --drop --nsInclude 'dhiltech_studio*.*' < "$SRC/mongo.archive.gz"
if [ -f "$SRC/library.tar.gz" ]; then
  if [ -d library ]; then mv library "library.before-restore-$(date +%s)"; fi
  tar -xzf "$SRC/library.tar.gz"
fi
echo "Restored. Start the Studio again: npm run studio"
