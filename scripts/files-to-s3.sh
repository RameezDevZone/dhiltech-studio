#!/usr/bin/env bash
# Copies the local library folder into an S3 bucket, for switching Settings → Storage to
# "s3". One folder per app: <prefix><app>/... Needs the AWS CLI.
#   ./scripts/files-to-s3.sh <bucket> <aws profile> [prefix=studio/]
set -euo pipefail
cd "$(dirname "$0")/.."
USAGE="Usage: scripts/files-to-s3.sh <bucket> <aws profile> [prefix]"
BUCKET="${1:?$USAGE}"
PROFILE="${2:?$USAGE}"
PREFIX="${3:-studio/}"
aws s3 sync library "s3://$BUCKET/$PREFIX" --exclude '*/tmp/*' --exclude '*/cache/*' --profile "$PROFILE"
echo "Copied. Now set Settings → Storage: s3, bucket $BUCKET, prefix $PREFIX."
