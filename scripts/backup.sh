#!/usr/bin/env bash
# Backs up the Studio: MongoDB (every app: settings, encrypted secrets, posts, people, asset
# index), the library folder, and .env (holds STUDIO_SECRET_KEY, without which the saved
# secrets can't be read). Output: backups/<date-time>/. Keep it private.
#   ./scripts/backup.sh
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="backups/$(date +%Y-%m-%d-%H%M)"
mkdir -p "$OUT"
chmod 700 backups "$OUT"
docker compose exec -T mongo mongodump --quiet --archive --gzip > "$OUT/mongo.archive.gz"
if [ -d library ]; then tar -czf "$OUT/library.tar.gz" --exclude='library/*/tmp' --exclude='library/*/cache' library; fi
if [ -f .env ]; then cp .env "$OUT/env"; fi
chmod 600 "$OUT"/*
echo "Backup in $OUT:"
ls -lh "$OUT"
echo "It contains your secret key (.env): store it somewhere private."
