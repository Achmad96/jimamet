# Jimamet

Jimamet adalah platform pelacakan nutrisi dan konsultasi gizi berbasis web, mobile, dan API. Pengguna dapat memindai makanan dengan AI, memantau asupan kalori dan makro harian, berdiskusi dengan NutriCoach AI, serta berkonsultasi langsung dengan ahli gizi.

## Ringkasan Teknologi

| Komponen | Stack |
|---|---|
| Backend API | Django, Django REST Framework, Daphne (ASGI), Django Channels |
| Web App | Next.js 16 (App Router), React 19, TypeScript, CSS Modules |
| Mobile App | React Native, Expo 58, Expo Router, TypeScript |
| Database | Supabase (PostgreSQL, UUID primary key, Row Level Security) |
| AI Chat & Estimasi | 9Router local gateway (prioritas), fallback Gemini & OpenRouter |
| AI Vision | Ultralytics YOLOv8 (`backend/ml_models/best.pt`) + referensi gizi makanan Indonesia |

## Fitur Utama

- **Dashboard nutrisi**: memantau kalori harian, protein, karbohidrat, lemak, serat, dan tren konsumsi 7 hari (zona waktu WIB).
- **Scan AI makanan**: deteksi makanan dari unggah foto, kamera real-time (WebSocket), dan video, lengkap dengan estimasi nutrisi, penyesuaian porsi, dan pemilihan beberapa hidangan.
- **Histori konsumsi**: pengelompokan riwayat makanan per tanggal WIB, filter rentang tanggal, pagination, dan hapus catatan beserta gambarnya.
- **NutriCoach AI & konsultasi ahli gizi**: obrolan berbasis sesi yang membaca profil dan asupan hari ini, deteksi kondisi medis untuk rujukan ke ahli gizi, serta ruang chat pasien dengan ahli gizi.
- **Profil & kalkulator kesehatan**: pengelolaan metrik tubuh, indeks massa tubuh (BMI) dengan indikator posisi, dan perhitungan target kalori harian (Mifflin-St Jeor, batas aman minimum 1.200 kkal/hari).
- **Portal Ahli Gizi (`/ahli-gizi`)**: manajemen antrean konsultasi, ringkasan profil dan riwayat makan pasien, serta balas chat pasien.

## Prasyarat

- Node.js 18 atau lebih baru dan npm
- Python 3.10 atau lebih baru
- Akun Supabase (Project URL dan `service_role` key)
- Minimal satu provider AI: 9Router lokal (`NINEROUTER_API_KEY`), Google Gemini (`GEMINI_API_KEY`), atau OpenRouter (`OPENROUTER_API_KEY`)
- Model YOLOv8 untuk deteksi makanan yang disimpan di `backend/ml_models/best.pt`

## Cara Menjalankan Lokal

### 1. Clone repository

```bash
git clone https://github.com/Cahyooo69/jimamet3.0.git
cd jimamet3.0
```

### 2. Setup database Supabase

1. Buat project baru di [Supabase Dashboard](https://supabase.com/dashboard).
2. Buka **SQL Editor**, salin isi file `backend/sql/schema_v2.sql`, lalu jalankan (**Run**).
3. Ambil **Project URL** dan **Service Role Key** dari **Project Settings > API**.

File `schema_v2.sql` membuat seluruh tabel, index, kebijakan RLS, dan satu akun ahli gizi bawaan.

### 3. Setup Backend (Django + Daphne)

```bash
cd backend
python -m venv venv

# Windows
venv\Scripts\activate
# macOS / Linux
source venv/bin/activate

pip install -r requirements.txt
```

Salin `backend/.env.example` menjadi `backend/.env`, lalu isi nilainya:

```env
SECRET_KEY=ganti-dengan-secret-key-acak-minimal-50-karakter
DEBUG=True
ALLOWED_HOSTS=localhost,127.0.0.1
CORS_ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000

SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_KEY=your-supabase-service-role-key
SUPABASE_REST_URL=https://your-project-ref.supabase.co/rest/v1/
SUPABASE_WEBHOOK_SECRET=ganti-dengan-rahasia-webhook

NINEROUTER_BASE_URL=http://127.0.0.1:20128/v1
NINEROUTER_MODEL=jimamet-ai
NINEROUTER_API_KEY=

# Fallback opsional bila 9Router tidak aktif
GEMINI_API_KEY=
OPENROUTER_API_KEY=
```

Jalankan server ASGI (mendukung HTTP dan WebSocket):

```bash
python -m daphne -b 0.0.0.0 -p 8000 config.asgi:application
```

Backend tersedia di `http://localhost:8000`.

### 4. Setup Web (Next.js)

Buka terminal baru:

```bash
cd frontend
npm install
```

Buat file `frontend/.env.local`:

```env
NEXT_PUBLIC_API_URL=http://localhost:8000/api
```

Jalankan server pengembangan:

```bash
npm run dev
```

Web dapat dibuka di `http://localhost:3000`. Untuk menguji kamera di browser HP melalui LAN, gunakan `npm run dev:https`.

### 5. Setup Mobile (Expo)

Buka terminal baru:

```bash
cd mobile
npm install
npx expo start --lan
```

Pindai QR code dari aplikasi Expo Go di perangkat yang terhubung ke jaringan Wi-Fi yang sama. Untuk build produksi atau host kustom, atur `EXPO_PUBLIC_API_URL` dan `EXPO_PUBLIC_WS_URL` di `mobile/.env`.

### Menjalankan Sekaligus di Windows

Root repository menyediakan skrip bantu untuk pengembangan lokal:

| Skrip | Fungsi |
|---|---|
| `start-all.bat` | Menjalankan 9Router, Backend (8000), Frontend (3000), dan Mobile Expo (8081) sekaligus |
| `start-all.bat https` | Sama seperti di atas, dengan Frontend dalam mode HTTPS |
| `run.bat` | Menjalankan Backend dan Frontend (HTTP) |
| `run-https.bat` | Menjalankan Backend dan Frontend (HTTPS) |
| `run-mobile.bat` | Menjalankan Expo Metro dengan cache bersih |

## Akun Uji Coba

- **Ahli Gizi (`/ahli-gizi`)**: username `drsarah`, password `Gizi1234!`
- **Pasien (`/dashboard`)**: belum ada akun bawaan. Buat akun baru melalui menu daftar pada halaman login.

## Arsitektur & Struktur Folder

```text
.
├── backend/
│   ├── api/
│   │   ├── controllers/        # Layer HTTP tipis (validasi request & status code)
│   │   ├── services/           # Logika bisnis, AI router, deteksi YOLO, dan validasi
│   │   ├── models/             # Akses data ke Supabase REST API
│   │   ├── tests/              # Unit test layanan, RBAC, dan WebSocket
│   │   ├── cache.py            # Helper cache berbasis TTL
│   │   ├── consumers.py        # WebSocket consumer deteksi kamera real-time
│   │   ├── supabase_auth.py    # Autentikasi token bertanda tangan & permission role
│   │   └── urls.py             # Definisi endpoint API
│   ├── config/                 # Konfigurasi Django & ASGI
│   ├── ml_models/              # Tempat menyimpan model best.pt
│   └── sql/schema_v2.sql       # Skema database utama Supabase
├── frontend/
│   └── src/
│       ├── app/                # Halaman Web (dashboard, ahli-gizi, login, API proxy)
│       ├── components/         # Komponen modular (coach, food-analysis, profile, skeleton)
│       └── lib/                # Client API, allowlist proxy, dan pemetaan label makanan
├── mobile/
│   ├── app/                    # Layar Expo Router (auth & tabs)
│   ├── components/             # Komponen modular (coach, profile)
│   └── lib/                    # Client API mobile (SecureStore) & label makanan
└── 9router/                    # Launcher gateway AI lokal
```

### Skema Database (`schema_v2.sql`)

Seluruh data aplikasi disimpan di 8 tabel Supabase PostgreSQL dengan UUID primary key dan Row Level Security aktif:

| Tabel | Kegunaan |
|---|---|
| `users` | Akun pasien, metrik tubuh, target kesehatan, dan `daily_calorie_target` |
| `images` | Referensi gambar makanan yang diunggah |
| `food_records` | Catatan konsumsi makanan dan kandungan makro |
| `nutritionists` | Akun ahli gizi |
| `consultations` | Permintaan konsultasi dari pasien ke ahli gizi |
| `consultation_messages` | Pesan obrolan di dalam ruang konsultasi |
| `coach_sessions` | Daftar sesi percakapan NutriCoach AI |
| `coach_messages` | Pesan pengguna dan respons AI per sesi |

### Keamanan & Autentikasi

- Password pasien dan ahli gizi di-hash dengan Django PBKDF2.
- Login menerbitkan token bertanda tangan per perangkat (`usr_` untuk pasien, `ag_` untuk ahli gizi) sehingga sesi web dan mobile tetap aktif bersamaan dan dapat dicabut satu per satu saat logout.
- Web menyimpan token pada HttpOnly cookie dan meneruskan permintaan melalui proxy Next.js (`/api/proxy/[...path]`) dengan allowlist prefix. Mobile menyimpan token di `expo-secure-store`.
- Koneksi WebSocket kamera memakai tiket sekali pakai berumur pendek dari `/api/auth/ws-token/`.
- Endpoint pasien dibatasi dengan `IsPatientUser`, sedangkan konsultasi dan chat memeriksa kepemilikan data serta peran pengguna.

## Daftar Endpoint API

### Health & Auth

| Method | Endpoint | Keterangan | Auth |
|---|---|---|---|
| GET | `/api/health/` | Status hidup layanan | Publik |
| GET | `/api/ready/` | Pemeriksaan kesiapan DB dan model YOLO | Publik |
| POST | `/api/auth/register/` | Registrasi akun pasien | Publik |
| POST | `/api/auth/login/` | Login pasien atau ahli gizi | Publik |
| POST | `/api/auth/logout/` | Cabut token sesi aktif | Token |
| GET | `/api/auth/me/` | Data pengguna aktif | Token |
| GET | `/api/auth/ws-token/` | Tiket sekali pakai untuk WebSocket | Token |
| POST | `/api/auth/webhook/supabase/` | Webhook sinkronisasi Supabase | Webhook Secret |

### Profile, Makanan & Dashboard (Khusus Pasien)

| Method | Endpoint | Keterangan | Auth |
|---|---|---|---|
| GET | `/api/profile/` | Ambil profil dan target kalori | Pasien |
| PUT / PATCH | `/api/profile/update/` | Perbarui profil dan hitung ulang TDEE | Pasien |
| GET | `/api/dashboard/summary/` | Ringkasan nutrisi harian dan grafik 7 hari | Pasien |
| GET | `/api/food/` | Daftar histori makanan (mendukung filter tanggal & pagination) | Pasien |
| POST | `/api/food/create/` | Simpan catatan makanan baru | Pasien |
| DELETE | `/api/food/<uuid>/delete/` | Hapus catatan makanan dan gambarnya | Pasien |

### Deteksi AI Makanan (Khusus Pasien)

| Method / Protokol | Endpoint | Keterangan | Auth |
|---|---|---|---|
| POST | `/api/detect-food/` | Analisis foto makanan (YOLO + nutrisi AI) | Pasien |
| POST | `/api/detect-frame/` | Analisis satu frame kamera | Pasien |
| POST | `/api/detect-video/` | Analisis video makanan | Pasien |
| WS | `/ws/detect-stream/?ws_token=...` | Deteksi kamera real-time | Tiket WS Pasien |

### NutriCoach AI & Konsultasi

| Method | Endpoint | Keterangan | Auth |
|---|---|---|---|
| GET | `/api/coach/sessions/` | Daftar sesi NutriCoach | Pasien |
| POST | `/api/coach/sessions/create/` | Buat sesi NutriCoach baru | Pasien |
| GET | `/api/coach/sessions/<uuid>/` | Detail sesi dan daftar pesan | Pasien |
| DELETE | `/api/coach/sessions/<uuid>/delete/` | Hapus sesi | Pasien |
| POST | `/api/coach/sessions/<uuid>/chat/` | Kirim pesan ke NutriCoach AI | Pasien |
| GET | `/api/consultations/` | Daftar konsultasi (sesuai peran) | Token |
| POST | `/api/consultations/create/` | Buat rujukan konsultasi baru | Pasien |
| PATCH | `/api/consultations/<uuid>/update/` | Perbarui status atau catatan ahli gizi | Ahli Gizi |
| DELETE | `/api/consultations/<uuid>/delete/` | Hapus konsultasi | Pemilik / Ahli Gizi |
| GET | `/api/consultations/<uuid>/patient/` | Detail profil dan riwayat makan pasien | Pemilik / Ahli Gizi |
| GET | `/api/consultations/<uuid>/chat/` | Daftar pesan ruang konsultasi | Pemilik / Ahli Gizi |
| POST | `/api/consultations/<uuid>/chat/send/` | Kirim pesan ruang konsultasi | Pemilik / Ahli Gizi |
| DELETE | `/api/chat/<uuid>/delete/` | Hapus pesan chat | Pemilik / Ahli Gizi |

## Pengujian & Verifikasi

```bash
# Backend unit tests (59 test: layanan, RBAC, cache, deteksi, WebSocket)
cd backend
venv\Scripts\python.exe manage.py test api.tests

# Typecheck ketat Web
cd frontend
npx tsc --noEmit --noUnusedLocals --noUnusedParameters

# Typecheck ketat Mobile
cd mobile
npx tsc --noEmit --noUnusedLocals --noUnusedParameters
```
