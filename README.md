# Jimamet

Jimamet adalah platform pelacakan nutrisi dan konsultasi gizi yang terdiri atas layanan API/WebSocket Django, aplikasi web Next.js, dan aplikasi mobile React Native (Expo). Pengguna dapat memindai makanan dengan kamera atau foto, memantau kalori serta zat gizi makro harian, berdiskusi dengan NutriCoach AI, dan berkonsultasi langsung dengan ahli gizi.

## Ringkasan Teknologi

| Komponen | Stack |
|---|---|
| Backend API & WS | Django, Django REST Framework, Daphne (ASGI), Django Channels |
| Web App | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4 |
| Mobile App | React Native, Expo 58, Expo Router, TypeScript |
| Basis Data | Supabase (PostgreSQL, UUID primary key, Row Level Security, pgvector) |
| AI Chat & RAG | 9Router lokal (`oc/nemotron-3.5-super-vl-free`), fallback opsional OpenRouter + Hybrid RAG (Dual TF-IDF + opsional `pgvector`) |
| AI Vision | Ultralytics YOLOv8 (`backend/ml_models/JIMAMET_MODEL.pt`) + katalog tervalidasi & pencocokan TF-IDF gizi makanan Indonesia |

## Ruang Lingkup Fitur

| Modul | Fungsi Utama |
|---|---|
| Dashboard nutrisi | Memantau kalori harian, protein, karbohidrat, lemak, serat, dan grafik tren 7 hari dalam zona waktu WIB |
| Scan AI makanan | Mendeteksi makanan dari unggah foto, kamera *real-time* (WebSocket), dan video disertai penyesuaian porsi |
| Histori konsumsi | Mengelompokkan riwayat makan per tanggal WIB dengan filter tanggal, paginasi, dan penghapusan catatan beserta foto |
| NutriCoach AI | Menjawab konsultasi gizi berbasis sesi dengan membaca profil dan asupan hari ini serta mendeteksi kondisi medis untuk rujukan |
| Profil & kalkulator TDEE | Mengelola metrik tubuh, BMI, dan target kalori harian (rumus Mifflin-St Jeor, batas aman minimum 1.200 kkal/hari) |
| Portal Ahli Gizi (`/ahli-gizi`) | Menampilkan ringkasan antrean *live*, filter status konsultasi, rekam profil dan konsumsi pasien (termasuk serat & gula), catatan klinis, serta ruang chat *real-time* |

## Prasyarat

- Node.js 20 atau lebih baru dan npm
- Python 3.12 atau lebih baru (syarat Django 6.0)
- Proyek Supabase (Project URL dan `service_role` key)
- Penyedia AI utama: 9Router lokal (`NINEROUTER_API_KEY`), dengan fallback opsional OpenRouter (`OPENROUTER_API_KEY`)
- Berkas bobot YOLOv8 di `backend/ml_models/JIMAMET_MODEL.pt` (atau `best.pt`)

## Cara Menjalankan Lokal

### 1. Clone repositori

```bash
git clone https://github.com/Cahyooo69/jimamet3.0.git
cd jimamet3.0
```

### 2. Siapkan basis data Supabase

1. Buat proyek baru di [Supabase Dashboard](https://supabase.com/dashboard).
2. Buka **SQL Editor**, salin isi berkas `backend/sql/full_schema.sql`, lalu jalankan (**Run**).
3. Untuk pengujian lokal saja, jalankan juga `backend/sql/seed_dev.sql` agar akun ahli gizi contoh tersedia (jangan jalankan `seed_dev.sql` di server produksi).
4. Salin **Project URL** dan **Service Role Key** dari menu **Project Settings > API**.

Skrip `full_schema.sql` membuat seluruh tabel, indeks, storage bucket, fungsi `pgvector`, dan kebijakan RLS tanpa menanam akun bawaan di produksi.

### 3. Jalankan Backend (Django + Daphne)

```bash
cd backend
python -m venv venv

# Windows
venv\Scripts\activate
# macOS / Linux
source venv/bin/activate

pip install -r requirements.txt
```

Salin `backend/.env.example` menjadi `backend/.env`, kemudian isi nilainya:

```env
SECRET_KEY=ganti-dengan-secret-key-acak-minimal-50-karakter
DEBUG=True
ALLOWED_HOSTS=localhost,127.0.0.1
CORS_ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000

SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_KEY=your-supabase-service-role-key
SUPABASE_REST_URL=https://your-project-ref.supabase.co/rest/v1/

NINEROUTER_BASE_URL=http://127.0.0.1:20128/v1
NINEROUTER_MODEL=oc/nemotron-3.5-super-vl-free
NINEROUTER_API_KEY=

# Fallback opsional apabila 9Router tidak aktif
OPENROUTER_API_KEY=
```

Nyalakan server ASGI untuk melayani HTTP sekaligus WebSocket:

```bash
python -m daphne -b 0.0.0.0 -p 8000 config.asgi:application
```

Backend berjalan di `http://localhost:8000`.

### 4. Jalankan Web (Next.js)

Buka terminal baru:

```bash
cd frontend
npm install
```

Buat berkas `frontend/.env.local`:

```env
NEXT_PUBLIC_API_URL=http://localhost:8000/api
```

Jalankan server pengembangan:

```bash
npm run dev
```

Aplikasi web tersedia di `http://localhost:3000`. Untuk menguji kamera melalui browser HP di jaringan lokal, gunakan `npm run dev:https`.

### 5. Jalankan Mobile (Expo)

Buka terminal baru:

```bash
cd mobile
npm install
npx expo start --lan
```

Pindai kode QR melalui aplikasi Expo Go pada ponsel yang terhubung ke jaringan Wi-Fi yang sama. Untuk build produksi atau alamat server khusus, atur `EXPO_PUBLIC_API_URL` dan `EXPO_PUBLIC_WS_URL` di `mobile/.env`.

### Skrip Peluncur Cepat (Windows)

| Skrip | Fungsi |
|---|---|
| `start-all.bat` | Menjalankan 9Router (20128), Backend (8000), Web (3000), dan Mobile Expo (8081) sekaligus |
| `start-all.bat https` | Menjalankan keempat layanan dengan Web dalam mode HTTPS untuk akses kamera lewat LAN |
| `run-mobile.bat` | Menjalankan Expo Metro tersendiri dengan cache bersih |
| `allow-port-8000.ps1` | Membuka port 8000 dan 8081 pada Windows Firewall khusus profil jaringan *Private* |

## Akun Uji Coba (Lokal Saja)

- Portal Ahli Gizi (`/ahli-gizi`): jalankan `backend/sql/seed_dev.sql` khusus di lingkungan lokal untuk membuat akun uji coba `drsarah` / `Gizi1234!`. Di produksi, buat akun ahli gizi sendiri dengan password PBKDF2 unik.
- Portal Pasien (`/dashboard` & aplikasi mobile): daftar akun baru langsung melalui tab registrasi pada halaman login.

## Deploy di VPS Linux (Ubuntu + Nginx + systemd)

Repositori sudah menyertakan konfigurasi siap pakai di folder `deploy/` (`systemd`, `nginx`, `setup-vps.sh`, dan `redeploy.sh`).

### Cara Cepat (Skrip Otomatis)

1. **Basis data Supabase**:
   - Proyek baru: jalankan `backend/sql/full_schema.sql` di Supabase SQL Editor (jangan jalankan `seed_dev.sql` di produksi).
   - Proyek lama (sudah berisi data): jalankan migrasi idempoten di `backend/sql/` (`add_validated_foods.sql`, `harden_and_index.sql`, `consultation_status_migration.sql`, `consultation_message_status_migration.sql`, `consultation_message_edit_migration.sql`, dan opsional `rag_pgvector_migration.sql`).
2. **Clone repo & jalankan setup di VPS Ubuntu (22.04 / 24.04)**:
   ```bash
   git clone https://github.com/Cahyooo69/jimamet3.0.git
   cd jimamet3.0
   chmod +x deploy/setup-vps.sh deploy/redeploy.sh

   # Mode IP publik (HTTP sementara, Web di port 80 & Mobile API di port 8080):
   sudo ./deploy/setup-vps.sh

   # Atau langsung mode domain (jika DNS sudah diarahkan ke VPS):
   # sudo WEB_DOMAIN=domain-anda.com API_DOMAIN=api.domain-anda.com ./deploy/setup-vps.sh
   ```
   Skrip otomatis memasang Python 3.12+, Node.js 20+, Redis, Nginx, PyTorch CPU, membangun Next.js, membuat `backend/.env` & `frontend/.env.local` dengan `SECRET_KEY` + `TRUSTED_PROXY_SECRET` acak, serta memasang 3 layanan `systemd` (`jimamet-9router`, `jimamet-backend`, `jimamet-frontend`).
3. **Lengkapi kredensial & aktifkan 9Router (headless via SSH tunnel)**:
   - Buka dashboard 9Router secara aman dari laptop Anda tanpa membuka port 20128 ke publik:
     ```bash
     ssh -L 20128:127.0.0.1:20128 <user-vps>@<IP_VPS>
     ```
     Akses `http://127.0.0.1:20128/dashboard`, hubungkan provider, lalu salin API key ke `NINEROUTER_API_KEY`.
   - Isi `SUPABASE_URL`, `SUPABASE_KEY`, `SUPABASE_REST_URL`, dan `NINEROUTER_API_KEY` pada `backend/.env`.
   - Restart layanan dan verifikasi kesiapan:
     ```bash
     sudo systemctl restart jimamet-backend jimamet-frontend
     curl -s -H "X-Forwarded-Proto: https" http://127.0.0.1:8000/api/ready/
     ```
     Pastikan respons mengembalikan `"status": "ready"` dengan `"supabase": true`, `"yolo_model": true`, dan `"validated_foods_cloud": true`.
4. **Koneksi Aplikasi Mobile (`mobile/.env`)**:
   - Mode IP HTTP sementara (Expo Go): salin `mobile/.env.example` ke `mobile/.env`, isi `EXPO_PUBLIC_API_URL=http://<IP_VPS>:8080/api` dan `EXPO_PUBLIC_WS_URL=ws://<IP_VPS>:8080`.
   - Mode produksi (APK/AAB rilis): wajib HTTPS (`EXPO_PUBLIC_API_URL=https://api.domain-anda.com/api`, `EXPO_PUBLIC_WS_URL=wss://api.domain-anda.com`).
5. **Upgrade ke Domain + HTTPS (Certbot)**:
   Jalankan ulang setup dengan domain, lalu aktifkan TLS:
   ```bash
   sudo WEB_DOMAIN=domain-anda.com API_DOMAIN=api.domain-anda.com ./deploy/setup-vps.sh
   sudo apt install -y certbot python3-certbot-nginx
   sudo certbot --nginx -d domain-anda.com -d api.domain-anda.com
   ```
   Setelah HTTPS aktif, ubah `ALLOWED_HOSTS`, `CORS_ALLOWED_ORIGINS`, `CSRF_TRUSTED_ORIGINS`, dan `SECURE_SSL_REDIRECT=True` di `backend/.env`, lalu `sudo systemctl restart jimamet-backend`.
6. **Update kode berikutnya (redeploy)**:
   ```bash
   git pull && sudo ./deploy/redeploy.sh
   ```

*Catatan mode HTTP IP*: unggah foto/video, NutriCoach AI, dan konsultasi ahli gizi berjalan normal di HTTP IP, tetapi browser modern mewajibkan HTTPS untuk akses kamera langsung (`getUserMedia`); fitur kamera langsung browser aktif otomatis setelah domain + Certbot dipasang.

## Struktur Direktori

```text
.
├── backend/
│   ├── api/
│   │   ├── controllers/        # Layer HTTP tipis (validasi request & kode status)
│   │   ├── services/           # Logika bisnis, router AI, RAG, deteksi YOLO, dan siaran event
│   │   ├── models/             # Akses data ke Supabase (Direct PostgreSQL / PostgREST)
│   │   ├── tests/              # Pengujian unit layanan, RAG, RBAC, dan integrasi WebSocket
│   │   ├── cache.py            # Helper cache berbasis TTL
│   │   ├── consumers.py        # Consumer WebSocket chat konsultasi & kamera real-time
│   │   ├── supabase_auth.py    # Autentikasi token bertanda tangan, tiket WS, dan izin peran
│   │   └── urls.py             # Definisi endpoint REST API
│   ├── config/                 # Konfigurasi Django, Channels, dan ASGI
│   ├── ml_models/              # Bobot model YOLOv8 (JIMAMET_MODEL.pt)
│   └── sql/full_schema.sql     # Skema utama basis data Supabase
├── frontend/
│   ├── scripts/                # Server HTTPS lokal & tes keamanan allowlist proxy
│   └── src/
│       ├── app/                # Halaman Next.js (dashboard, ahli-gizi, login, route auth & proxy)
│       ├── components/         # Komponen modular (coach, food-analysis, profile, skeleton)
│       └── lib/                # Client API ber-cache, guard proxy, dan label makanan
├── mobile/
│   ├── app/                    # Layar Expo Router ((auth) & (tabs))
│   ├── components/             # Komponen ruang konsultasi, riwayat sesi, dan kartu profil
│   ├── constants/              # Token warna antarmuka
│   └── lib/                    # Client API mobile (SecureStore) & label makanan
└── 9router/                    # Peluncur gateway AI lokal
```

### Skema Basis Data (`full_schema.sql`)

Data disimpan pada tabel PostgreSQL di Supabase dengan Row Level Security aktif:

| Tabel | Kegunaan |
|---|---|
| `users` | Akun pasien, metrik tubuh, tujuan kesehatan, dan `daily_calorie_target` |
| `images` | Referensi foto makanan yang tersimpan |
| `food_records` | Catatan konsumsi makanan beserta kalori, protein, karbohidrat, lemak, serat, dan gula |
| `nutritionists` | Akun dan spesialisasi ahli gizi |
| `consultations` | Permintaan konsultasi rujukan beserta status, penangan (`handled_by` / `handled_by_id`), dan `nutritionist_notes` |
| `consultation_messages` | Pesan obrolan antara pasien dan ahli gizi (dengan `status`, `read_at`, `edited_at`) |
| `coach_sessions` | Sesi percakapan NutriCoach AI milik pasien |
| `coach_messages` | Riwayat pesan pengguna dan jawaban NutriCoach AI per sesi |
| `validated_foods` | Katalog makanan tervalidasi ahli gizi dan pengajuan makanan pasien |
| `rag_documents` | Vector store opsional `pgvector(768)` pangan Indonesia & pedoman gizi klinis |

### Keamanan & Isolasi Sesi

- Password pasien dan ahli gizi di-hash menggunakan Django PBKDF2.
- Login menerbitkan token bertanda tangan per perangkat (`usr_` untuk pasien, `ag_` untuk ahli gizi) yang dapat dicabut satu per satu saat logout tanpa memutus perangkat lain.
- Aplikasi web memisahkan HttpOnly cookie per portal (`auth_token_user` untuk `/dashboard` dan `auth_token_ag` untuk `/ahli-gizi`) melalui header `X-Portal-Role` serta meneruskan request lewat `/api/proxy/[...path]` yang dibatasi allowlist, sehingga sesi pasien dan ahli gizi tidak saling menimpa pada browser yang sama. Aplikasi mobile menyimpan token di `expo-secure-store`.
- Seluruh koneksi WebSocket memakai tiket sekali pakai berumur 2 menit dari `/api/auth/ws-token/`.
- Penghapusan pesan konsultasi diverifikasi berdasarkan pengirim asli dan diblokir otomatis setelah sesi berstatus selesai atau dibatalkan.

## Daftar Endpoint API & WebSocket

### Health & Autentikasi

| Metode | Endpoint | Keterangan | Akses |
|---|---|---|---|
| GET | `/api/health/` | Pemeriksaan status hidup server | Publik |
| GET | `/api/ready/` | Pemeriksaan koneksi Supabase dan ketersediaan model YOLO | Publik |
| POST | `/api/auth/register/` | Registrasi akun pasien baru | Publik |
| POST | `/api/auth/login/` | Login pasien atau ahli gizi | Publik |
| POST | `/api/auth/logout/` | Pencabutan token sesi perangkat aktif | Token |
| GET | `/api/auth/me/` | Informasi pengguna yang sedang login | Token |
| GET | `/api/auth/ws-token/` | Penerbitan tiket WebSocket sekali pakai | Token |

### Profil, Makanan & Dashboard

| Metode | Endpoint | Keterangan | Akses |
|---|---|---|---|
| GET | `/api/profile/` | Profil tubuh dan target kalori harian | Pasien |
| PUT / PATCH | `/api/profile/update/` | Pembaruan profil dan perhitungan ulang TDEE | Pasien |
| GET | `/api/dashboard/summary/` | Ringkasan gizi harian dan tren kalori 7 hari | Pasien |
| GET | `/api/food/` | Riwayat makanan dengan filter tanggal ISO dan paginasi | Pasien |
| POST | `/api/food/create/` | Penyimpanan catatan konsumsi makanan dan kompresi foto | Pasien |
| DELETE | `/api/food/<uuid>/delete/` | Penghapusan catatan makanan beserta fotonya | Pasien |

### Deteksi AI Makanan

| Metode / Protokol | Endpoint | Keterangan | Akses |
|---|---|---|---|
| POST | `/api/detect-food/` | Deteksi foto makanan (YOLO + estimasi gizi AI/CSV) | Pasien |
| POST | `/api/detect-frame/` | Deteksi satu frame kamera | Pasien |
| POST | `/api/detect-video/` | Deteksi sampel frame video makanan | Pasien |
| WS | `/ws/detect-stream/?ws_token=...` | Streaming deteksi kamera *real-time* | Tiket WS Pasien |

### NutriCoach AI & Konsultasi Ahli Gizi

| Metode / Protokol | Endpoint | Keterangan | Akses |
|---|---|---|---|
| GET | `/api/coach/sessions/` | Daftar sesi percakapan NutriCoach AI | Pasien |
| POST | `/api/coach/sessions/create/` | Pembuatan sesi NutriCoach AI baru | Pasien |
| GET | `/api/coach/sessions/<uuid>/` | Detail sesi beserta riwayat pesan | Pasien |
| DELETE | `/api/coach/sessions/<uuid>/delete/` | Penghapusan sesi percakapan | Pasien |
| POST | `/api/coach/sessions/<uuid>/chat/` | Pengiriman pesan ke NutriCoach AI | Pasien |
| GET | `/api/consultations/` | Daftar konsultasi sesuai peran pengguna | Token |
| POST | `/api/consultations/create/` | Pembuatan rujukan konsultasi ke ahli gizi | Pasien |
| PATCH | `/api/consultations/<uuid>/update/` | Klaim pasien, simpan catatan, atau selesaikan sesi secara atomik | Ahli Gizi |
| DELETE | `/api/consultations/<uuid>/delete/` | Penghapusan data konsultasi | Pemilik / Ahli Gizi |
| GET | `/api/consultations/<uuid>/patient/` | Profil pasien dan riwayat konsumsi terbaru | Pemilik / Ahli Gizi |
| GET | `/api/consultations/<uuid>/chat/` | Riwayat pesan di ruang konsultasi | Pemilik / Ahli Gizi |
| POST | `/api/consultations/<uuid>/chat/send/` | Pengiriman pesan konsultasi | Pemilik / Ahli Gizi |
| DELETE | `/api/chat/<uuid>/delete/` | Penghapusan pesan milik sendiri selama sesi terbuka | Pengirim Asli |
| WS | `/ws/consultation/<uuid>/?ws_token=...` | Sinkronisasi *real-time* pesan baru, hapus pesan, catatan, dan status sesi | Tiket WS |

## Pengujian & Verifikasi

```bash
# Pengujian backend & integrasi WebSocket (74 test)
cd backend
venv\Scripts\python.exe manage.py test api.tests

# Pemeriksaan tipe ketat, lint, & guard proxy pada Web
cd frontend
npx tsc --noEmit --noUnusedLocals --noUnusedParameters
npm run lint
node --test scripts/test-proxy-guard.mjs

# Pemeriksaan tipe ketat pada Mobile
cd mobile
npx tsc --noEmit --noUnusedLocals --noUnusedParameters
```
