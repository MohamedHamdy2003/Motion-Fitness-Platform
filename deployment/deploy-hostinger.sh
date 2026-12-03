#!/usr/bin/env bash
set -Eeuo pipefail
cd "$(dirname "$0")/.."
mkdir -p .local
exec 9>.local/hostinger-deploy.lock
flock -n 9 || { echo 'Another deployment is active'; exit 1; }
[[ -f .env.hostinger ]] || { echo 'Prepare .env.hostinger first (copy from deployment/hostinger.env.example)'; exit 1; }
revision=$(git rev-parse HEAD)
[[ -z "$(git status --porcelain --untracked-files=no)" ]] || { echo 'Deploy a clean checkout'; exit 1; }
if [[ -n "${1:-}" && "$revision" != "$1" ]]; then echo 'Checkout does not match expected commit'; exit 1; fi
export MOTION_IMAGE="motion-api:$revision"
export MOTION_ADMIN_IMAGE="motion-admin:$revision"
export MOTION_AI_IMAGE="motion-ai:$revision"
compose=(docker compose --project-name motion-hostinger --env-file .env.hostinger -f deployment/compose.hostinger.yaml)
"${compose[@]}" config --quiet
# Validate the reverse proxy configuration before building or migrating.
"${compose[@]}" run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
previous_api=$(docker inspect --format '{{.Config.Image}}' "$("${compose[@]}" ps -q api)" 2>/dev/null || true)
previous_admin=$(docker inspect --format '{{.Config.Image}}' "$("${compose[@]}" ps -q admin)" 2>/dev/null || true)

# Reclaim unused images and BuildKit cache before building on VPS storage.
docker container prune -f || true
docker image prune -af || true
docker builder prune -af || true

# Build API and standalone Admin Portal containers.
docker build --tag "$MOTION_IMAGE" .
docker build --tag "$MOTION_ADMIN_IMAGE" admin-dashboard

# Bring up foundational stateful services first (PostgreSQL + RustFS S3 storage).
"${compose[@]}" up --detach --wait --wait-timeout 90 postgres storage

# Ensure the S3 media bucket exists in self-hosted storage (idempotent).
"${compose[@]}" run --rm --no-deps api node -e '
const { S3Client, HeadBucketCommand, CreateBucketCommand } = require("@aws-sdk/client-s3");
(async () => {
  const bucket = process.env.S3_BUCKET;
  if (!bucket || !process.env.S3_ACCESS_KEY_ID || !process.env.S3_SECRET_ACCESS_KEY) return;
  const client = new S3Client({
    endpoint: process.env.S3_ENDPOINT || undefined,
    region: process.env.S3_REGION || "us-east-1",
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true",
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY_ID,
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
    },
  });
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
    console.log("Storage bucket ready:", bucket);
  } catch {
    await client.send(new CreateBucketCommand({ Bucket: bucket }));
    console.log("Created storage bucket:", bucket);
  }
})();
'

# Build and start the isolated private AI sidecar when AI retention & token are configured.
ai_approved=$(grep -E '^AI_RETENTION_APPROVED=' .env.hostinger | tail -n1 | cut -d= -f2- | tr -d '\r' || true)
ai_token=$(grep -E '^AI_SERVICE_TOKEN=' .env.hostinger | tail -n1 | cut -d= -f2- | tr -d '\r' || true)
if [[ "$ai_approved" == "true" && ${#ai_token} -ge 32 ]]; then
  docker build --tag "$MOTION_AI_IMAGE" ai-service
  "${compose[@]}" --profile ai up --detach --wait --wait-timeout 90 ai
fi

# Migrate and seed before replacing the running API. Schema changes must be backward-compatible.
"${compose[@]}" run --rm --no-deps api node dist/infrastructure/database/migrate.js
"${compose[@]}" run --rm --no-deps api node dist/infrastructure/database/seeds/seed-lookups.js
"${compose[@]}" run --rm --no-deps api node dist/infrastructure/database/seeds/seed-content.js
"${compose[@]}" run --rm --no-deps api node dist/infrastructure/database/seeds/seed-programs.js

if ! "${compose[@]}" up --detach --wait --wait-timeout 150 api; then
  echo 'New API failed readiness; database migrations are NOT reverted.'
  if [[ -n "$previous_api" ]]; then
    export MOTION_IMAGE="$previous_api"
    "${compose[@]}" up --detach --wait --wait-timeout 150 api || true
  else
    "${compose[@]}" stop api || true
  fi
  exit 1
fi

if ! "${compose[@]}" up --detach --wait --wait-timeout 60 admin; then
  echo 'New Admin Portal failed readiness; rolling back admin container.'
  if [[ -n "$previous_admin" ]]; then
    export MOTION_ADMIN_IMAGE="$previous_admin"
    "${compose[@]}" up --detach --wait --wait-timeout 60 admin || true
  else
    "${compose[@]}" stop admin || true
  fi
  exit 1
fi

"${compose[@]}" up --detach --wait --wait-timeout 60 caddy
"${compose[@]}" exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
docker image prune -af || true
docker builder prune -af --keep-storage=512MB 2>/dev/null || docker builder prune -af || true
printf '%s\n' "$revision" > .local/hostinger-deployed-revision
printf 'Hostinger deployment ready: %s\n' "$revision"
