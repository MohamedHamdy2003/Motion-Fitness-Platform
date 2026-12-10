#!/usr/bin/env bash
# Daily compressed RustFS object-storage volume backup helper (atomic write, 0600 permissions, keeps last 7 valid backups).
set -Eeuo pipefail
umask 077
cd "$(dirname "$0")/.."
mkdir -p .local/backups
exec 6>.local/hostinger-storage-backup.lock
flock -n 6 || { echo 'Another storage backup is active'; exit 1; }
[[ -f .env.hostinger ]] || { echo 'Missing .env.hostinger'; exit 1; }

compose=(docker compose --project-name motion-hostinger --env-file .env.hostinger -f deployment/compose.hostinger.yaml)
storage_container=$("${compose[@]}" ps -q storage 2>/dev/null || true)
if [[ -z "$storage_container" ]]; then
  echo 'Storage container is not running; skipping storage backup.'
  exit 1
fi

volume_name=$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' "$storage_container")
volume_name="${volume_name:-motion-hostinger_storage_data}"

timestamp=$(date -u +%Y%m%dT%H%M%SZ)
target=".local/backups/storage-${timestamp}.tar.gz"
tmp="${target}.tmp"
trap 'rm -f "$tmp"' EXIT

docker run --rm \
  -v "${volume_name}:/data:ro" \
  alpine:3.20 \
  sh -c 'tar -C /data -czf - .' > "$tmp"

gzip -t "$tmp"
mv -f "$tmp" "$target"
chmod 600 "$target"

# Keep the 7 most recent valid storage backups.
ls -1t .local/backups/storage-*.tar.gz 2>/dev/null | tail -n +8 | xargs -r rm -f --
printf 'Storage backup saved: %s\n' "$target"
