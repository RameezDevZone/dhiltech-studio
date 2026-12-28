#!/bin/bash
# On the host: refreshes .env from Secrets Manager, pulls the image and (re)starts the stack.
# Usage: deploy.sh [image-tag]. Host values come from /opt/studio/host.env (written by Terraform):
# REGION BUCKET ORIGIN_DOMAIN STUDIO_DOMAIN SECRET_ID IMAGE_REPO ACME_EMAIL
set -euo pipefail
cd /opt/studio
set -a; source /opt/studio/host.env; set +a
: "${STUDIO_DOMAIN:?}" "${SECRET_ID:?}" "${IMAGE_REPO:?}" "${ACME_EMAIL:?}"
IMAGE="$IMAGE_REPO:${1:-latest}"
SECRET="$(aws secretsmanager get-secret-value --region "$REGION" --secret-id "$SECRET_ID" --query SecretString --output text)"
umask 077
{
  echo "$SECRET" | jq -r 'to_entries[] | "\(.key)=\(.value)"'
  echo "STUDIO_PUBLIC_URL=https://$STUDIO_DOMAIN"
  echo "STUDIO_ALLOWED_HOSTS=$STUDIO_DOMAIN"
  echo "STUDIO_STORAGE_DRIVER=s3"
  echo "STUDIO_S3_BUCKET=$BUCKET"
  echo "STUDIO_S3_REGION=$REGION"
  echo "STUDIO_S3_PREFIX=studio/"
  echo "STUDIO_IMAGE=$IMAGE"
  echo "STUDIO_DOMAIN=$STUDIO_DOMAIN"
  echo "ORIGIN_DOMAIN=$ORIGIN_DOMAIN"
  echo "ACME_EMAIL=$ACME_EMAIL"
  echo "AWS_REGION=$REGION"
} > .env
aws ecr get-login-password --region "$REGION" | docker login --username AWS --password-stdin "${IMAGE_REPO%%/*}"
docker compose pull --quiet --ignore-buildable
docker compose build caddy   # cached after the first build
docker compose up -d --remove-orphans
for _ in $(seq 1 30); do
  if docker compose exec -T studio node -e "fetch('http://127.0.0.1:4747/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"; then echo "healthy"; exit 0; fi
  sleep 5
done
echo "Studio did not become healthy"; docker compose logs --tail 50 studio; exit 1
