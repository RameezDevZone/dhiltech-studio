#!/usr/bin/env bash
# Brings a SkillStar Studio backup (its own scripts/backup.sh: mongo.archive.gz + library.tar.gz)
# into this Studio as the app "skillstar". Read docs/moving-in.md first.
#   ./scripts/move-in-skillstar.sh <backup folder>
# It only writes SkillStar's database and library/skillstar here. Posting is left OFF, so the old
# Studio and this one can never both post the same approved post.
set -euo pipefail
cd "$(dirname "$0")/.."
SRC="${1:?Usage: scripts/move-in-skillstar.sh <SkillStar Studio backup folder>}"
[ -f "$SRC/mongo.archive.gz" ] || { echo "No mongo.archive.gz in $SRC"; exit 1; }
[ -f .env ] || { echo "Run npm run setup first."; exit 1; }
DB="$(node -e 'process.loadEnvFile(".env"); const u = new URL(process.env.MONGO_URL || "mongodb://x/dhiltech_studio"); console.log((u.pathname.slice(1) || "dhiltech_studio") + "_skillstar")')"
read -r -p "This replaces the database $DB and library/skillstar here with the backup. Type MOVE to go on: " ok
[ "$ok" = "MOVE" ] || { echo "Stopped."; exit 1; }
if [ -f "$SRC/env" ]; then
  OLD="$(sed -n 's/^STUDIO_SECRET_KEY=//p' "$SRC/env" | tr -d '\r' | tail -1)"
  NEW="$(sed -n 's/^STUDIO_SECRET_KEY=//p' .env | tr -d '\r' | tail -1)"
  if [ "$OLD" != "$NEW" ]; then
    echo "Note: .env here has another STUDIO_SECRET_KEY than the old Studio. Its saved keys and sign-ins"
    echo "can't be read until you use the old key here, or enter them again in Settings (docs/moving-in.md)."
  fi
fi
docker compose up -d --wait mongo
docker compose exec -T mongo mongorestore --quiet --archive --gzip --drop \
  --nsInclude 'skillstar_studio.*' --nsFrom 'skillstar_studio.*' --nsTo "$DB.*" < "$SRC/mongo.archive.gz"
if [ -f "$SRC/library.tar.gz" ]; then
  if [ -d library/skillstar ]; then mv library/skillstar "library/skillstar.before-move-$(date +%s)"; fi
  mkdir -p library/skillstar
  tar -xzf "$SRC/library.tar.gz" -C library/skillstar --strip-components=1
fi
node bin/studio.mjs moved-in --app skillstar
