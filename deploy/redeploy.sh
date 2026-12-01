#!/usr/bin/env bash
# Fast zero-guess redeploy after `git pull` on Ubuntu VPS
# Usage: git pull && sudo ./deploy/redeploy.sh

set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "[ERROR] Jalankan dengan sudo: sudo ./deploy/redeploy.sh" >&2
  exit 1
fi

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_USER="${APP_USER:-${SUDO_USER:-$(stat -c '%U' "${APP_DIR}")}}"

echo "[1/3] Memperbarui dependensi backend..."
sudo -u "${APP_USER}" "${APP_DIR}/backend/venv/bin/pip" install -r "${APP_DIR}/backend/requirements.txt"

echo "[2/3] Memperbarui 9Router & membangun ulang Frontend..."
sudo -u "${APP_USER}" bash -lc "cd '${APP_DIR}/9router' && npm ci --no-audit --no-fund"
sudo -u "${APP_USER}" bash -lc "cd '${APP_DIR}/frontend' && npm ci --no-audit --no-fund && npm run build"

echo "[3/3] Restart layanan & cek /api/ready/..."
systemctl restart jimamet-9router jimamet-backend jimamet-frontend
sleep 2
curl -fsS -H "X-Forwarded-Proto: https" http://127.0.0.1:8000/api/ready/ && echo ""
