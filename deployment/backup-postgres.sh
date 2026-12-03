#!/usr/bin/env bash
# Daily compressed PostgreSQL backup helper (keeps last 7 backups in .local/backups).
set -Eeuo pipefail
cd "$(dirname "$0")/.."
[[ -f .env.hostinger ]] || { echo 'Missing .env.hostinger'; exit 1; }
mkdir -p .local/backups
timestamp=$(date -u +%Y%m%dT%H%M%SZ)
pg_user=$(grep -E '^POSTGRES_USER=' .env.hostinger | tail -n1 | cut -d= -f2- | tr -d '\r' || echo 'motion')
pg_db=$(grep -E '^POSTGRES_DB=' .env.hostinger | tail -n1 | cut -d= -f2- | tr -d '\r' || echo 'motion')
target=".local/backups/${pg_db}-${timestamp}.sql.gz"
docker compose --project-name motion-hostinger --env-file .env.hostinger -f deployment/compose.hostinger.yaml \
  exec -T postgres pg_dump -U "$pg_user" -d "$pg_db" --clean --if-exists | gzip -9 > "$target"
find .local/backups -name "${pg_db}-*.sql.gz" -mtime +7 -delete
printf 'Backup saved: %s\n' "$target"
