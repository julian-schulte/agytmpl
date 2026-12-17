#!/usr/bin/env bash
# Crontab-Beispiel für täglichen Lauf um 02:00 Uhr:
# 0 2 * * * /pfad/zu/agytmpl/scripts/cron-sync.sh >> /var/log/agy-templates-sync.log 2>&1
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP_DIR"

BEFORE_SHA="$(node -e "try{console.log(JSON.parse(require('fs').readFileSync('public/catalog/manifest.json','utf8')).sourceCommitSha||'')}catch{}")"
node scripts/sync-from-github.mjs --if-changed
AFTER_SHA="$(node -e "try{console.log(JSON.parse(require('fs').readFileSync('public/catalog/manifest.json','utf8')).sourceCommitSha||'')}catch{}")"

if [ "$BEFORE_SHA" != "$AFTER_SHA" ] || [ ! -d "dist" ]; then
  echo "[cron] Update erkannt ($BEFORE_SHA -> $AFTER_SHA). Baue AGY TEMPLATES neu..."
  npm run build
  echo "[cron] Build abgeschlossen."
else
  echo "[cron] Keine Änderungen im Fork ($AFTER_SHA). Kein Rebuild nötig."
fi
