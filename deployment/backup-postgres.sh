#!/usr/bin/env bash
# Daily compressed PostgreSQL backup helper (atomic write, 0600 permissions, keeps last 7 valid backups).
set -Eeuo pipefail
umask 077
cd "$(dirname "$0")/.."
mkdir -p .local/backups
exec 7>.local/hostinger-backup.lock
flock -n 7 || { echo 'Another backup is active'; exit 1; }
[[ -f .env.hostinger ]] || { echo 'Missing .env.hostinger'; exit 1; }

read_env() {
  local raw
  raw=$(grep -E "^${1}=" .env.hostinger | tail -n1 | cut -d= -f2- | tr -d '\r' || true)
  raw="${raw%\"}"
  raw="${raw#\"}"
  raw="${raw%\'}"
  raw="${raw#\'}"
  printf '%s' "$raw"
}

timestamp=$(date -u +%Y%m%dT%H%M%SZ)
pg_user=$(read_env POSTGRES_USER)
pg_db=$(read_env POSTGRES_DB)
pg_user="${pg_user:-motion}"
pg_db="${pg_db:-motion}"
target=".local/backups/${pg_db}-${timestamp}.sql.gz"
tmp="${target}.tmp"
trap 'rm -f "$tmp"' EXIT

docker compose --project-name motion-hostinger --env-file .env.hostinger -f deployment/compose.hostinger.yaml \
  exec -T postgres pg_dump -U "$pg_user" -d "$pg_db" --clean --if-exists | gzip -6 > "$tmp"
gzip -t "$tmp"
mv -f "$tmp" "$target"
chmod 600 "$target"

# Keep the 7 most recent valid backups regardless of clock drift or missed runs.
ls -1t ".local/backups/${pg_db}-"*.sql.gz 2>/dev/null | tail -n +8 | xargs -r rm -f --
printf 'Backup saved: %s\n' "$target"
