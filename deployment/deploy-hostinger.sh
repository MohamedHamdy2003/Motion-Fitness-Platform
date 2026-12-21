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

read_env() {
  local raw
  raw=$(grep -E "^${1}=" .env.hostinger | tail -n1 | cut -d= -f2- | tr -d '\r' || true)
  raw="${raw%\"}"
  raw="${raw#\"}"
  raw="${raw%\'}"
  raw="${raw#\'}"
  printf '%s' "$raw"
}

export DOCKER_BUILDKIT=1
export MOTION_IMAGE="motion-api:$revision"
export MOTION_ADMIN_IMAGE="motion-admin:$revision"
export MOTION_AI_IMAGE="motion-ai:$revision"

for secret_key in POSTGRES_PASSWORD JWT_SECRET S3_SECRET_ACCESS_KEY; do
  secret_val=$(read_env "$secret_key")
  if [[ -z "$secret_val" || "$secret_val" == *replace-with* ]]; then
    echo "Refusing to deploy: $secret_key is empty or still contains a placeholder value in .env.hostinger"
    exit 1
  fi
done

ai_approved=$(read_env AI_RETENTION_APPROVED)
ai_token=$(read_env AI_SERVICE_TOKEN)
gemini_key=$(read_env GEMINI_API_KEY)
google_ai_key=$(read_env GOOGLE_GENERATIVE_AI_API_KEY)
if [[ "$ai_approved" == "true" ]]; then
  if [[ ${#ai_token} -lt 32 || "$ai_token" == *replace-with* ]]; then
    echo 'Refusing to deploy: AI_RETENTION_APPROVED=true requires a real 32+ char AI_SERVICE_TOKEN'
    exit 1
  fi
  if [[ -z "$gemini_key" && -z "$google_ai_key" ]]; then
    echo 'Refusing to deploy: AI_RETENTION_APPROVED=true requires GEMINI_API_KEY (or GOOGLE_GENERATIVE_AI_API_KEY)'
    exit 1
  fi
fi

sub_enforced=$(read_env SUBSCRIPTION_ENFORCEMENT_ENABLED)
rc_api_key=$(read_env REVENUECAT_SECRET_API_KEY)
rc_webhook_auth=$(read_env REVENUECAT_WEBHOOK_AUTH)
if [[ "$rc_api_key" == *replace-with* || "$rc_webhook_auth" == *replace-with* ]]; then
  echo 'Refusing to deploy: REVENUECAT_SECRET_API_KEY or REVENUECAT_WEBHOOK_AUTH still contains a placeholder value in .env.hostinger'
  exit 1
fi
if [[ "${sub_enforced:-true}" == "true" && ( -z "$rc_api_key" || -z "$rc_webhook_auth" ) ]]; then
  echo 'WARNING: SUBSCRIPTION_ENFORCEMENT_ENABLED=true but REVENUECAT_SECRET_API_KEY or REVENUECAT_WEBHOOK_AUTH is empty in .env.hostinger — paid IAP verification and webhooks will return 503 until configured.' >&2
fi

compose=(docker compose --project-name motion-hostinger --env-file .env.hostinger -f deployment/compose.hostinger.yaml)
"${compose[@]}" config --quiet
# Validate the reverse proxy configuration before building or migrating.
"${compose[@]}" run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile

previous_api=$(docker inspect --format '{{.Config.Image}}' "$("${compose[@]}" ps -q api)" 2>/dev/null || true)
previous_admin=$(docker inspect --format '{{.Config.Image}}' "$("${compose[@]}" ps -q admin)" 2>/dev/null || true)
previous_ai=$(docker inspect --format '{{.Config.Image}}' "$("${compose[@]}" --profile ai ps -q ai)" 2>/dev/null || true)

# Build API and standalone Admin Portal containers reusing BuildKit layer cache.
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
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY_ID,
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
    },
  });
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
    console.log("Storage bucket ready:", bucket);
  } catch (err) {
    const status = err?.$metadata?.httpStatusCode;
    if (status && status !== 404 && status !== 400) throw err;
    await client.send(new CreateBucketCommand({ Bucket: bucket }));
    console.log("Created storage bucket:", bucket);
  }
})();
'

# Build and start the isolated private AI sidecar when AI retention & token are configured.
if [[ "$ai_approved" == "true" && ${#ai_token} -ge 32 ]]; then
  docker build --tag "$MOTION_AI_IMAGE" ai-service
  if ! "${compose[@]}" --profile ai up --detach --wait --wait-timeout 90 ai; then
    echo 'New AI sidecar failed readiness; rolling back ai container.'
    if [[ -n "$previous_ai" ]]; then
      export MOTION_AI_IMAGE="$previous_ai"
      "${compose[@]}" --profile ai up --detach --wait --wait-timeout 90 ai || true
    else
      "${compose[@]}" --profile ai stop ai || true
    fi
    exit 1
  fi
fi

# Take a pre-migration PostgreSQL safety backup if an existing database is already initialized.
if [[ -n "$previous_api" && -f deployment/backup-postgres.sh ]]; then
  echo 'Taking pre-migration PostgreSQL backup...'
  bash deployment/backup-postgres.sh
fi

# Migrate and seed reference lookups before replacing the running API.
# Program/library catalog seeding only runs on a fresh unseeded database or when MOTION_AUTO_SEED_PROGRAMS=true,
# so routine deploys never resurrect deleted seeded programs or touch admin-managed content.
"${compose[@]}" run --rm --no-deps api node dist/infrastructure/database/migrate.js
"${compose[@]}" run --rm --no-deps api node dist/infrastructure/database/seeds/seed-lookups.js
should_seed_programs="${MOTION_AUTO_SEED_PROGRAMS:-false}"
if [[ "$should_seed_programs" != "true" ]]; then
  seed_count=$("${compose[@]}" run --rm --no-deps api node -e "const { Client } = require('pg'); (async () => { const c = new Client({ connectionString: process.env.DATABASE_URL }); await c.connect(); const r = await c.query('SELECT count(*)::int AS count FROM content_seed_imports'); await c.end(); process.stdout.write(String(r.rows[0]?.count ?? 0)); })().catch(() => process.exit(1));" || echo "1")
  if [[ "$seed_count" == "0" ]]; then
    should_seed_programs="true"
  fi
fi
if [[ "$should_seed_programs" == "true" ]]; then
  "${compose[@]}" run --rm --no-deps api node dist/infrastructure/database/seeds/seed-programs.js
fi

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

# Reclaim old unused containers/images AFTER healthy deploy while retaining BuildKit cache for fast rebuilds.
docker container prune -f || true
docker image prune -af --filter "until=24h" 2>/dev/null || docker image prune -f || true
docker builder prune -f --keep-storage=3GB 2>/dev/null || true

printf '%s\n' "$revision" > .local/hostinger-deployed-revision
printf 'Hostinger deployment ready: %s\n' "$revision"
