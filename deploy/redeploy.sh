#!/usr/bin/env bash
# Fast zero-guess redeploy after `git pull` on Ubuntu VPS
# Usage: git pull && sudo ./deploy/redeploy.sh

set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "[ERROR] Jalankan dengan sudo: sudo ./deploy/redeploy.sh" >&2
  exit 1
fi

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIR_OWNER="$(stat -c '%U' "${APP_DIR}")"
if [[ -z "${APP_USER:-}" ]]; then
  if [[ -n "${SUDO_USER:-}" ]] && sudo -u "${SUDO_USER}" test -w "${APP_DIR}" 2>/dev/null; then
    APP_USER="${SUDO_USER}"
  else
    APP_USER="${DIR_OWNER}"
  fi
fi
BACKEND_USER="${BACKEND_USER:-jimamet-backend}"
FRONTEND_USER="${FRONTEND_USER:-jimamet-frontend}"

echo "[1/3] Memperbarui dependensi backend..."
sudo -u "${APP_USER}" "${APP_DIR}/backend/venv/bin/pip" install -r "${APP_DIR}/backend/requirements.txt"

echo "[2/3] Memperbarui 9Router & membangun ulang Frontend..."
sudo -u "${APP_USER}" bash -lc "cd '${APP_DIR}/9router' && npm ci --no-audit --no-fund"
rm -rf "${APP_DIR}/frontend/.next/cache"
sudo -u "${APP_USER}" bash -lc "cd '${APP_DIR}/frontend' && npm ci --no-audit --no-fund && npm run build"

if id -u "${FRONTEND_USER}" >/dev/null 2>&1; then
  FRONTEND_GROUP="$(id -gn "${FRONTEND_USER}")"
  mkdir -p "${APP_DIR}/frontend/.next/cache"
  chown -R "${FRONTEND_USER}:${FRONTEND_GROUP}" "${APP_DIR}/frontend/.next/cache"
  if [[ -f "${APP_DIR}/frontend/.env.local" ]]; then
    chown "${APP_USER}:${FRONTEND_GROUP}" "${APP_DIR}/frontend/.env.local"
    chmod 640 "${APP_DIR}/frontend/.env.local"
  fi
fi

if id -u "${BACKEND_USER}" >/dev/null 2>&1 && [[ -f "${APP_DIR}/backend/.env" ]]; then
  BACKEND_GROUP="$(id -gn "${BACKEND_USER}")"
  chown "root:${BACKEND_GROUP}" "${APP_DIR}/backend/.env"
  chmod 640 "${APP_DIR}/backend/.env"
fi

echo "[3/3] Restart layanan & cek /api/ready/..."
systemctl restart jimamet-9router jimamet-backend jimamet-frontend
READY_OK=0
for _ in $(seq 1 15); do
  if curl -fsS -H "X-Forwarded-Proto: https" http://127.0.0.1:8000/api/ready/; then
    echo ""
    READY_OK=1
    break
  fi
  sleep 1
done
if [[ "${READY_OK}" -ne 1 ]]; then
  echo "[WARN] Backend belum merespons /api/ready/ dalam 15 detik; cek: journalctl -u jimamet-backend -n 50" >&2
  exit 1
fi
