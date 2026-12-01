#!/usr/bin/env bash
# Jimamet Ubuntu VPS One-Shot Setup (Native systemd + Nginx + Redis + 9Router headless)
# Usage:
#   IP-only HTTP mode (initial):
#     sudo ./deploy/setup-vps.sh
#   Domain mode (then run certbot):
#     sudo WEB_DOMAIN=domain-anda.com API_DOMAIN=api.domain-anda.com ./deploy/setup-vps.sh

set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "[ERROR] Jalankan skrip ini dengan sudo: sudo ./deploy/setup-vps.sh" >&2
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
APP_GROUP="$(id -gn "${APP_USER}")"
BACKEND_USER="${BACKEND_USER:-jimamet-backend}"
FRONTEND_USER="${FRONTEND_USER:-jimamet-frontend}"
NINEROUTER_USER="${NINEROUTER_USER:-jimamet-9router}"
WEB_DOMAIN="${WEB_DOMAIN:-}"
API_DOMAIN="${API_DOMAIN:-}"

if [[ -n "${WEB_DOMAIN}" || -n "${API_DOMAIN}" ]]; then
  if [[ -z "${WEB_DOMAIN}" || -z "${API_DOMAIN}" ]]; then
    echo "[ERROR] WEB_DOMAIN dan API_DOMAIN harus diisi keduanya sekaligus." >&2
    exit 1
  fi
  if [[ ! "${WEB_DOMAIN}" =~ ^[A-Za-z0-9.-]+$ || ! "${API_DOMAIN}" =~ ^[A-Za-z0-9.-]+$ ]]; then
    echo "[ERROR] Format WEB_DOMAIN atau API_DOMAIN tidak valid." >&2
    exit 1
  fi
fi

if [[ "${BACKEND_USER}" == "${FRONTEND_USER}" || "${BACKEND_USER}" == "${NINEROUTER_USER}" || "${FRONTEND_USER}" == "${NINEROUTER_USER}" ]]; then
  echo "[ERROR] BACKEND_USER, FRONTEND_USER, dan NINEROUTER_USER harus berbeda untuk isolasi rahasia." >&2
  exit 1
fi
if [[ "${APP_USER}" == "${BACKEND_USER}" || "${APP_USER}" == "${FRONTEND_USER}" || "${APP_USER}" == "${NINEROUTER_USER}" ]]; then
  echo "[ERROR] APP_USER (${APP_USER}) tidak boleh sama dengan user layanan (${BACKEND_USER}, ${FRONTEND_USER}, ${NINEROUTER_USER})." >&2
  exit 1
fi

ensure_service_user() {
  local svc_user="$1"
  if ! id -u "${svc_user}" >/dev/null 2>&1; then
    useradd --system --no-create-home --shell /usr/sbin/nologin --user-group "${svc_user}"
  fi
}

ensure_service_user "${BACKEND_USER}"
ensure_service_user "${FRONTEND_USER}"
ensure_service_user "${NINEROUTER_USER}"
BACKEND_GROUP="$(id -gn "${BACKEND_USER}")"
FRONTEND_GROUP="$(id -gn "${FRONTEND_USER}")"
NINEROUTER_GROUP="$(id -gn "${NINEROUTER_USER}")"
if [[ "${APP_GROUP}" == "${BACKEND_GROUP}" || "${APP_GROUP}" == "${FRONTEND_GROUP}" || "${APP_GROUP}" == "${NINEROUTER_GROUP}" ]]; then
  echo "[ERROR] Grup APP_USER (${APP_GROUP}) tidak boleh sama dengan grup layanan." >&2
  exit 1
fi

if [[ "${APP_DIR}" == /home/* || "${APP_DIR}" == /root/* || "${APP_DIR}" == /run/user/* ]]; then
  PROTECT_HOME="read-only"
  # Allow dedicated service users to traverse ancestor directories (execute bit only, no directory listing)
  _cur="${APP_DIR}"
  while [[ "${_cur}" != "/" && "${_cur}" != "." ]]; do
    chmod o+x "${_cur}" 2>/dev/null || true
    _cur="$(dirname "${_cur}")"
  done
  echo "[WARN] APP_DIR berada di dalam /home atau /root; ProtectHome=read-only aktif. Gunakan /opt/jimamet untuk ProtectHome=true."
else
  PROTECT_HOME="true"
fi

echo "=== Jimamet VPS Setup ==="
echo "App dir        : ${APP_DIR}"
echo "Build user     : ${APP_USER}:${APP_GROUP}"
echo "Service users  : backend=${BACKEND_USER}, frontend=${FRONTEND_USER}, 9router=${NINEROUTER_USER}"

# 1. Create 2GB swap on <=4GB RAM VPS if no swap exists so Next.js build & pip do not OOM
TOTAL_RAM_MB="$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)"
if [[ "${TOTAL_RAM_MB}" -le 4096 ]] && [[ -z "$(swapon --show --noheadings)" ]]; then
  echo "[1/7] Menambahkan 2GB /swapfile (RAM terdeteksi ${TOTAL_RAM_MB}MB)..."
  fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# 2. Install base packages, Redis, Nginx, Python 3.12+, and Node.js 20+
echo "[2/7] Memasang paket sistem (Nginx, Redis, Python 3.12+, Node.js 20+)..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl git ca-certificates gnupg nginx redis-server libglib2.0-0 libgl1

PY_BIN=""
for candidate in python3.13 python3.12 python3; do
  if command -v "${candidate}" >/dev/null 2>&1; then
    if "${candidate}" -c 'import sys; raise SystemExit(0 if sys.version_info >= (3, 12) else 1)' 2>/dev/null; then
      PY_BIN="$(command -v "${candidate}")"
      break
    fi
  fi
done

if [[ -z "${PY_BIN}" ]]; then
  apt-get install -y software-properties-common
  add-apt-repository -y ppa:deadsnakes/ppa
  apt-get update -y
  apt-get install -y python3.12 python3.12-venv
  PY_BIN="$(command -v python3.12)"
else
  PY_VER="$("${PY_BIN}" -c 'import sys; print(f"{sys.version_info.major}.{sys.version_info.minor}")')"
  apt-get install -y "python${PY_VER}-venv" || apt-get install -y python3-venv
fi
echo "Python   : ${PY_BIN} ($("${PY_BIN}" --version))"

NODE_MAJOR=0
if command -v node >/dev/null 2>&1; then
  NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
fi
if [[ "${NODE_MAJOR}" -lt 20 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi
NODE_BIN="$(dirname "$(command -v node)")"
echo "Node.js  : $(node -v) (${NODE_BIN})"

systemctl enable --now redis-server

# 3. Backend venv + CPU PyTorch + requirements
echo "[3/7] Menyiapkan Python venv backend (PyTorch CPU + requirements.txt)..."
if [[ ! -d "${APP_DIR}/backend/venv" ]]; then
  sudo -u "${APP_USER}" "${PY_BIN}" -m venv "${APP_DIR}/backend/venv"
fi
sudo -u "${APP_USER}" "${APP_DIR}/backend/venv/bin/pip" install --upgrade pip wheel
if ! sudo -u "${APP_USER}" "${APP_DIR}/backend/venv/bin/python" -c "import torch" >/dev/null 2>&1; then
  sudo -u "${APP_USER}" "${APP_DIR}/backend/venv/bin/pip" install --index-url https://download.pytorch.org/whl/cpu torch torchvision
fi
sudo -u "${APP_USER}" "${APP_DIR}/backend/venv/bin/pip" install -r "${APP_DIR}/backend/requirements.txt"

# 4. Install 9Router headless & build Next.js frontend
echo "[4/7] Memasang 9Router dan membangun Frontend Next.js..."
sudo -u "${APP_USER}" bash -lc "cd '${APP_DIR}/9router' && npm ci --no-audit --no-fund"
rm -rf "${APP_DIR}/frontend/.next/cache"
sudo -u "${APP_USER}" bash -lc "cd '${APP_DIR}/frontend' && npm ci --no-audit --no-fund && npm run build"

# 5. Generate starter .env files if missing (never overwrites existing secrets)
echo "[5/7] Menyiapkan berkas environment..."
VPS_IP="${VPS_IP:-$(curl -fsS --max-time 5 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')}"
CPU_CORES="$(nproc 2>/dev/null || echo 1)"
TORCH_THREADS="$(( CPU_CORES < 2 ? 1 : 2 ))"
SECRET_KEY_GEN="$("${PY_BIN}" -c 'import secrets; print(secrets.token_urlsafe(50))')"
PROXY_SECRET_GEN="$("${PY_BIN}" -c 'import secrets; print(secrets.token_urlsafe(36))')"

if [[ -n "${WEB_DOMAIN}" && -n "${API_DOMAIN}" ]]; then
  DEFAULT_HOSTS="${WEB_DOMAIN},${API_DOMAIN},127.0.0.1,localhost"
  DEFAULT_ORIGINS="https://${WEB_DOMAIN}"
  DEFAULT_SSL_REDIRECT="True"
  DEFAULT_HSTS_LINE="SECURE_HSTS_SECONDS=31536000"
  DEFAULT_COOKIE_LINE="COOKIE_SECURE=true"
else
  DEFAULT_HOSTS="${VPS_IP},127.0.0.1,localhost"
  DEFAULT_ORIGINS="http://${VPS_IP}"
  DEFAULT_SSL_REDIRECT="False"
  # Leave unset in IP mode so upgrading SECURE_SSL_REDIRECT=True auto-enables 1-year HSTS
  DEFAULT_HSTS_LINE="# SECURE_HSTS_SECONDS=31536000"
  # Leave unset in IP mode so Next.js auto-detects X-Forwarded-Proto when upgraded to HTTPS
  DEFAULT_COOKIE_LINE="# COOKIE_SECURE=true"
fi

BACKEND_ENV="${APP_DIR}/backend/.env"
BACKEND_ENV_EXISTED=0
if [[ -f "${BACKEND_ENV}" ]]; then
  BACKEND_ENV_EXISTED=1
else
  # Pre-create with 0640 root:BACKEND_GROUP so secrets are never briefly world-readable (no TOCTOU window)
  install -o root -g "${BACKEND_GROUP}" -m 640 /dev/null "${BACKEND_ENV}"
  cat > "${BACKEND_ENV}" <<EOF
DEBUG=False
SECRET_KEY=${SECRET_KEY_GEN}
ALLOWED_HOSTS=${DEFAULT_HOSTS}
CORS_ALLOWED_ORIGINS=${DEFAULT_ORIGINS}
CSRF_TRUSTED_ORIGINS=${DEFAULT_ORIGINS}
SECURE_SSL_REDIRECT=${DEFAULT_SSL_REDIRECT}
${DEFAULT_HSTS_LINE}
NUM_PROXIES=1
TRUSTED_PROXY_SECRET=${PROXY_SECRET_GEN}
REDIS_URL=redis://127.0.0.1:6379/0
TORCH_NUM_THREADS=${TORCH_THREADS}

# ISI DATA SUPABASE ASLI DI BAWAH INI:
SUPABASE_URL=REPLACE_WITH_SUPABASE_URL
SUPABASE_KEY=REPLACE_WITH_SUPABASE_SERVICE_ROLE_KEY
SUPABASE_REST_URL=REPLACE_WITH_SUPABASE_REST_URL

# 9Router lokal (full AI lewat 9Router, tanpa Gemini API)
NINEROUTER_BASE_URL=http://127.0.0.1:20128/v1
NINEROUTER_MODEL=oc/nemotron-3.5-super-vl-free
NINEROUTER_API_KEY=REPLACE_WITH_NINEROUTER_API_KEY
EOF
  echo "  -> Dibuat template ${BACKEND_ENV}"
fi
# Isolate backend/.env strictly to root (rw) and jimamet-backend (r); unreadable by frontend & 9router
chown "root:${BACKEND_GROUP}" "${BACKEND_ENV}"
chmod 640 "${BACKEND_ENV}"

# Keep frontend TRUSTED_PROXY_SECRET in sync with backend/.env
EFFECTIVE_PROXY_SECRET="$(grep -E '^TRUSTED_PROXY_SECRET=' "${BACKEND_ENV}" | head -n1 | cut -d'=' -f2- || true)"
EFFECTIVE_PROXY_SECRET="${EFFECTIVE_PROXY_SECRET:-${PROXY_SECRET_GEN}}"

FRONTEND_ENV="${APP_DIR}/frontend/.env.local"
if [[ ! -f "${FRONTEND_ENV}" ]]; then
  install -o "${APP_USER}" -g "${FRONTEND_GROUP}" -m 640 /dev/null "${FRONTEND_ENV}"
  cat > "${FRONTEND_ENV}" <<EOF
INTERNAL_API_URL=http://127.0.0.1:8000/api
TRUSTED_PROXY_SECRET=${EFFECTIVE_PROXY_SECRET}
${DEFAULT_COOKIE_LINE}
EOF
  echo "  -> Dibuat ${FRONTEND_ENV}"
elif [[ -n "${WEB_DOMAIN}" && -n "${API_DOMAIN}" ]]; then
  # Ensure IP-to-Domain upgrades flip COOKIE_SECURE=true in existing frontend/.env.local
  if grep -qE '^#?[[:space:]]*COOKIE_SECURE=' "${FRONTEND_ENV}"; then
    sed -i -E 's|^#?[[:space:]]*COOKIE_SECURE=.*|COOKIE_SECURE=true|' "${FRONTEND_ENV}"
  else
    echo "COOKIE_SECURE=true" >> "${FRONTEND_ENV}"
  fi
fi
# Readable by APP_USER (for next build) and jimamet-frontend only; unreadable by backend & 9router
chown "${APP_USER}:${FRONTEND_GROUP}" "${FRONTEND_ENV}"
chmod 640 "${FRONTEND_ENV}"

mkdir -p "${APP_DIR}/frontend/.next/cache"
chown -R "${FRONTEND_USER}:${FRONTEND_GROUP}" "${APP_DIR}/frontend/.next/cache"

# 6. Install systemd units
echo "[6/7] Memasang layanan systemd..."
for svc in jimamet-9router.service jimamet-backend.service jimamet-frontend.service; do
  sed \
    -e "s|__APP_DIR__|${APP_DIR}|g" \
    -e "s|__BACKEND_USER__|${BACKEND_USER}|g" \
    -e "s|__BACKEND_GROUP__|${BACKEND_GROUP}|g" \
    -e "s|__FRONTEND_USER__|${FRONTEND_USER}|g" \
    -e "s|__FRONTEND_GROUP__|${FRONTEND_GROUP}|g" \
    -e "s|__NINEROUTER_USER__|${NINEROUTER_USER}|g" \
    -e "s|__NINEROUTER_GROUP__|${NINEROUTER_GROUP}|g" \
    -e "s|__PROTECT_HOME__|${PROTECT_HOME}|g" \
    -e "s|__NODE_BIN__|${NODE_BIN}|g" \
    "${APP_DIR}/deploy/systemd/${svc}" > "/etc/systemd/system/${svc}"
done
systemctl daemon-reload
systemctl enable jimamet-9router jimamet-backend jimamet-frontend

# 7. Install Nginx config
echo "[7/7] Memasang konfigurasi Nginx..."
NGINX_AVAIL="/etc/nginx/sites-available/jimamet.conf"
if [[ -n "${WEB_DOMAIN}" && -n "${API_DOMAIN}" ]]; then
  sed \
    -e "s|__WEB_DOMAIN__|${WEB_DOMAIN}|g" \
    -e "s|__API_DOMAIN__|${API_DOMAIN}|g" \
    "${APP_DIR}/deploy/nginx/jimamet-domain.conf" > "${NGINX_AVAIL}"
else
  cp "${APP_DIR}/deploy/nginx/jimamet-ip.conf" "${NGINX_AVAIL}"
fi
ln -sf "${NGINX_AVAIL}" /etc/nginx/sites-enabled/jimamet.conf
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl enable --now nginx
systemctl reload nginx

# Always start 9Router so user can configure API key via SSH tunnel
systemctl restart jimamet-9router

echo ""
echo "=== Setup Selesai ==="
if grep -q 'REPLACE_WITH_' "${BACKEND_ENV}"; then
  echo "[TINDAKAN WAJIB] Lengkapi kredensial di ${BACKEND_ENV}:"
  echo "  1. Isi SUPABASE_URL, SUPABASE_KEY, dan SUPABASE_REST_URL."
  echo "  2. Buka dashboard 9Router lewat SSH tunnel dari laptop Anda:"
  echo "       ssh -L 20128:127.0.0.1:20128 ${APP_USER}@${VPS_IP}"
  echo "     Lalu buka http://127.0.0.1:20128/dashboard untuk buat/salin API key ke NINEROUTER_API_KEY."
  echo "  3. Setelah selesai edit ${BACKEND_ENV}, nyalakan backend & frontend:"
  echo "       sudo systemctl restart jimamet-backend jimamet-frontend"
  echo "       curl -s -H 'X-Forwarded-Proto: https' http://127.0.0.1:8000/api/ready/"
else
  systemctl restart jimamet-backend jimamet-frontend
  sleep 2
  echo "Status /api/ready/:"
  curl -fsS -H "X-Forwarded-Proto: https" http://127.0.0.1:8000/api/ready/ || echo "(Backend masih booting, cek: journalctl -u jimamet-backend -n 50)"
fi

echo ""
if [[ -n "${WEB_DOMAIN}" && -n "${API_DOMAIN}" ]]; then
  echo "Aktifkan HTTPS dengan Certbot (redirect HTTP->HTTPS & HSTS otomatis):"
  echo "  sudo apt install -y certbot python3-certbot-nginx"
  echo "  sudo certbot --nginx --redirect --hsts -d ${WEB_DOMAIN} -d ${API_DOMAIN}"
  if [[ "${BACKEND_ENV_EXISTED}" -eq 1 ]]; then
    echo "Catatan upgrade dari mode IP: pastikan ${BACKEND_ENV} hanya mencantumkan https://${WEB_DOMAIN} di CORS_ALLOWED_ORIGINS/CSRF_TRUSTED_ORIGINS, SECURE_SSL_REDIRECT=True, dan SECURE_HSTS_SECONDS=31536000 (lalu sudo systemctl restart jimamet-backend)."
  fi
else
  echo "Akses sementara (HTTP IP):"
  echo "  Web App    : http://${VPS_IP}"
  echo "  Mobile API : http://${VPS_IP}:8080/api (untuk Expo Go: EXPO_PUBLIC_API_URL=http://${VPS_IP}:8080/api)"
  echo "Firewall (jika UFW dipakai): sudo ufw allow 80/tcp && sudo ufw allow 8080/tcp"
fi
