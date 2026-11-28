# Product Requirements Document (PRD)
## Migrasi Platform Jimamet 2.0 ke Aplikasi Mobile (React Native / Expo)

---

### Dokumen Metadata
- **Project**: Jimamet 2.0 Mobile Migration
- **Versi**: 1.1.0 (Updated UI/UX Parity Specification)
- **Status**: Siap Eksekusi
- **Target Platform**: Android & iOS (Cross-Platform)
- **Teknologi Utama**: React Native (Expo SDK 52+), TypeScript, Django 6 + Daphne (Existing), Supabase PostgreSQL (Existing)

---

## 1. Ringkasan Eksekutif & Latar Belakang

### 1.1 Latar Belakang
Jimamet 2.0 saat ini berjalan sebagai platform web berbasis Next.js (Frontend) dan Django REST Framework + Daphne (Backend). Meskipun fitur deteksi makanan real-time telah diimplementasikan pada web menggunakan kamera browser (WebRTC/MediaDevices), skenario penggunaan pencatatan nutrisi harian secara praktis jauh lebih optimal pada perangkat mobile (akses kamera instan, notifikasi harian, portabilitas saat makan).

### 1.2 Tujuan Proyek
Mentransformasikan antarmuka pasien/pengguna dari web ke aplikasi mobile native yang responsif dan ergonomis, dengan memaksimalkan penggunaan kembali (*reuse*) logika bisnis, model tipe TypeScript, dan infrastruktur backend yang sudah berjalan tanpa merusak integritas sistem yang ada (*Zero Backend Breaking Changes*).

---

## 2. Cakupan Proyek (Scope of Work)

```mermaid
flowchart TD
    subgraph MobileApp ["Aplikasi Mobile (React Native / Expo)"]
        Pasien["Pengguna / Pasien"]
        Scan["Scan Makanan (Kamera HP)"]
        Summary["Ringkasan Nutrisi Harian"]
        Coach["NutriCoach AI (Gemini)"]
        Chat["Konsultasi Real-time"]
    end

    subgraph WebApp ["Web Dashboard (Next.js)"]
        AhliGizi["Ahli Gizi (Nutritionist)"]
        AdminDashboard["Monitoring Pasien & Diet Plan"]
    end

    subgraph BackendSystem ["Backend & Database (Existing)"]
        Django["Django REST + Daphne ASGI"]
        YOLO["YOLOv8 Detection Engine"]
        Supabase[("Supabase PostgreSQL")]
    end

    Pasien --> Scan & Summary & Coach & Chat
    Scan --> Django
    Coach --> Django
    Chat <--> Django
    Django --> YOLO
    Django <--> Supabase

    AhliGizi --> AdminDashboard
    AdminDashboard <--> Django
```

### 2.1 In-Scope (Aplikasi Mobile)
- **Target Pengguna**: Pasien / Pengguna Umum.
- **Fitur Utama Mobile**:
  1. Autentikasi Pengguna (Register, Login, Session Persistence via SecureStore).
  2. Dashboard Nutrisi Harian & Pelacakan Makronutrien (Kalori, Protein, Karbohidrat, Lemak).
  3. Scan & Deteksi Makanan berbasis Kamera Mobile (Integrasi server-side YOLOv8).
  4. Penyempurnaan Porsi & Nutrisi Berbasis Gemini AI (Multimodal AI Nutritionist).
  5. NutriCoach AI Chat (Interaktif konsultasi AI 24/7).
  6. Chat Konsultasi Real-Time dengan Ahli Gizi (WebSocket/Daphne).
  7. Riwayat Makanan Harian & Manajemen Profil Pengguna.

### 2.2 Out-of-Scope
- Portal Ahli Gizi: Pengelolaan rekam medis pasien oleh Ahli Gizi tetap berjalan di Web Dashboard desktop-optimized (`/ahli-gizi`).
- On-device inference: Tidak melakukan konversi YOLO ke TFLite pada tahap v1.0 (tetap memanfaatkan API Django `/api/detect-food/`).

---

## 3. Arsitektur Teknis & Tech Stack Mobile

| Layer | Komponen / Pilihan | Alasan Pemilihan (Prinsip Ponytail) |
|---|---|---|
| **Framework** | React Native (Expo SDK 52+) | Menggunakan kembali kode TypeScript dari Next.js, build mudah via EAS, ekosistem library kamera matang. |
| **Routing** | Expo Router (v4) | File-based routing yang identik dengan Next.js App Router; kurva belajar tim 0%. |
| **Styling** | NativeWind (v4) / StyleSheet | Kompatibel dengan sintaks Tailwind CSS dari Next.js web yang sudah ada. |
| **Camera & Media** | `expo-camera`, `expo-image-picker` | Standar industri untuk akses kamera dan galeri native tanpa eject ke bare React Native. |
| **Kompresi Gambar** | `expo-image-manipulator` | Mengompresi resolusi gambar sebelum diunggah agar hemat kuota dan latensi upload rendah (< 1 detik). |
| **Local Storage** | `expo-secure-store` | Penyimpanan token autentikasi terenkripsi di keychain iOS / Keystore Android. |
| **HTTP Client** | Axios / Fetch Wrapper | Porting langsung dari [`frontend/src/lib/api.ts`](file:///d:/migrasi/frontend/src/lib/api.ts). |
| **Real-time Engine** | WebSocket Native | Mendukung protokol WebSocket Daphne Django tanpa modul biner tambahan. |

---

## 3.1 Spesifikasi Desain UI/UX (1:1 Parity dengan Web)

Desain aplikasi mobile mengikuti sistem desain web **Clinical Vitality** tanpa perbedaan visual atau tematik:

### A. Palet Warna (Design Tokens)
- **Primary Green**: `#0d631b` (Aksen utama, tombol aktif, active state)
- **Primary Container**: `#2e7d32` (Header kartu kalori, highlight)
- **On-Primary**: `#ffffff` (Teks di atas elemen primary)
- **Surface Background**: `#f9f9f9` (Latar belakang aplikasi)
- **Card Background**: `#ffffff` (Kartu ringkasan, card makanan)
- **Outline / Border**: `#eeeeee` / `#bfcaba`
- **Text Primary**: `#1a1c1c`
- **Text Secondary / Muted**: `#40493d` / `#707a6c`
- **Makronutrien Colors**:
  - Protein: `#2196f3` (Biru)
  - Karbohidrat: `#ff9800` (Oranye)
  - Lemak: `#e91e63` (Merah muda / Rose)

### B. Tipografi
- **Headings / Titles**: `Plus Jakarta Sans` (Font weight 600, 700, 800)
- **Body / Labels**: `Inter` (Font weight 400, 500)

### C. Navigasi Mobile (Bottom Navigation Bar)
Terdapat 5 tab navigasi di bagian bawah layar yang selalu dapat diakses:
1. **Dashboard** (`/`): Ringkasan kalori harian, progress bar makronutrien, daftar log makanan hari ini.
2. **Input Makanan** (`/scan`): Akses kamera dan galeri untuk analisis nutrisi makanan berbasis AI.
3. **Histori** (`/history`): Kalender riwayat makanan harian dan detail rincian nutrisi lampau.
4. **NutriCoach** (`/coach`): Asisten AI percakapan 24/7 (didukung Gemini 2.5 Flash).
5. **Profil** (`/profile`): Data fisik (tinggi, berat, usia), target kalori, dan pengaturan akun.

### D. Alur Halaman Input Makanan (Kamera AI)
Mempertahankan 2 tab alur persis seperti tampilan web:
- **Tab 1: "Ambil / Upload Foto"**:
  - Tombol ambil foto menggunakan kamera snapshot native.
  - Tombol pilih foto dari galeri HP.
  - Tampilan *preview image* dengan *loading spinner* saat mendeteksi.
- **Tab 2: "Kamera Real-Time"**:
  - Viewfinder kamera layar penuh dengan overlay visual kotak target makanan.
  - Tombol tangkap instan untuk memproses frame makanan.
- **Review & Konfirmasi Card**:
  - Kartu putih melayang di bagian bawah setelah makanan terdeteksi.
  - Menampilkan nama makanan (menggunakan pemetaan `food-labels.ts`), estimasi gram porsi yang bisa diubah (+/- 10g), rincian kalori, protein, karbohidrat, dan lemak.
  - Tombol "Simpan ke Jurnal Makan" yang langsung memperbarui Dashboard.

---

## 4. Spesifikasi Fungsional (Module Requirements)

### 4.1 Modul 1: Autentikasi & Akun
- **FR-AUTH-01**: Pengguna dapat mendaftar dengan input `username`, `full_name`, `email`, `password`, serta parameter fisik (`age`, `height`, `weight`, `gender`, `activity_level`, `goal`).
- **FR-AUTH-02**: Target kalori harian dihitung otomatis di backend menggunakan rumus Harris-Benedict berdasarkan profil fisik pengguna.
- **FR-AUTH-03**: Token autentikasi disimpan di `SecureStore` dan otomatis disisipkan pada header `Authorization: Bearer <token>` di setiap request.
- **FR-AUTH-04**: Pengguna tetap login secara persisten hingga memilih opsi Logout.

### 4.2 Modul 2: Dashboard & Daily Summary
- **FR-DASH-01**: Menampilkan ringkasan konsumsi kalori hari ini vs target kalori harian dalam bentuk *circular progress bar*.
- **FR-DASH-02**: Menampilkan rincian makronutrien (Protein, Karbohidrat, Lemak) beserta persentase pemenuhannya.
- **FR-DASH-03**: Menampilkan log makanan yang dikonsumsi hari ini yang dikelompokkan berdasarkan waktu makan (Pagi, Siang, Malam, Camilan).

### 4.3 Modul 3: Scan Makanan & Deteksi AI (Core Feature)
- **FR-SCAN-01**: Membuka kamera dengan overlay visual (bidik kotak makanan) dan tombol pemilihan dari galeri.
- **FR-SCAN-02**: Gambar yang diambil otomatis dikompresi ke resolusi maksimal 1080p (JPEG quality 0.8) sebelum dikirim ke backend.
- **FR-SCAN-03**: Endpoint backend `POST /api/detect-food/` mengembalikan:
  - Bounding box deteksi objek makanan.
  - Label kelas makanan (diterjemahkan melalui `food-labels.ts`).
  - Estimasi porsi (gram) dan estimasi kalori/makro.
- **FR-SCAN-04**: Pengguna dapat mengoreksi nama makanan atau menyesuaikan estimasi gramatur porsi sebelum menyimpannya ke database via `POST /api/food/create/`.

### 4.4 Modul 4: NutriCoach AI Chat
- **FR-COACH-01**: Pengguna dapat membuat sesi chat baru atau membuka riwayat sesi sebelumnya (`/api/coach/sessions/`).
- **FR-COACH-02**: Chat didukung oleh Google Gemini 2.5 Flash yang memiliki konteks riwayat makanan dan profil kesehatan pengguna.
- **FR-COACH-03**: Rekomendasi nutrisi yang diberikan mematuhi batasan medis dan gaya hidup pengguna.

### 4.5 Modul 5: Konsultasi Real-Time Ahli Gizi
- **FR-CHAT-01**: Pengguna dapat melihat daftar konsultasi aktif dengan Ahli Gizi.
- **FR-CHAT-02**: Komunikasi pesan teks dua arah secara real-time melalui WebSocket endpoint (`/ws/consultation/<id>/`).
- **FR-CHAT-03**: Terdapat mekanisme auto-reconnect WebSocket saat aplikasi berpindah dari background ke foreground atau saat koneksi internet sempat terputus.

---

## 5. Integrasi API & Kontrak Data

Aplikasi mobile akan memanfaatkan endpoint backend yang sudah ada tanpa perubahan:

```mermaid
sequenceDiagram
    autonumber
    actor User as Pengguna (Mobile)
    participant App as React Native App
    participant Django as Django Backend
    participant YOLO as YOLOv8 Engine
    participant Gemini as Gemini 2.5 Flash
    participant DB as Supabase DB

    User->>App: Buka Kamera & Foto Makanan
    App->>App: Kompresi Gambar (1080p, 0.8 q)
    App->>Django: POST /api/detect-food/ (Multipart Form)
    Django->>YOLO: Inferensi Model (JIMAMET_MODEL.pt)
    YOLO-->>Django: Bounding Boxes & Nama Makanan
    Django->>Gemini: Estimasi Porsi & Mikronutrien
    Gemini-->>Django: Estimasi Gram & Nutrisi
    Django-->>App: JSON Prediksi Nutrisi
    App->>User: Tampilkan Hasil Deteksi & Review Form
    User->>App: Konfirmasi Simpan
    App->>Django: POST /api/food/create/
    Django->>DB: INSERT food_records & UPDATE daily_summary
    DB-->>Django: Success
    Django-->>App: 201 Created
    App->>User: Update Progress Dashboard
```

### Pemetaan Endpoint Backend:
| Modul | Method | Endpoint | Fungsi |
|---|---|---|---|
| **Auth** | `POST` | `/api/auth/login/` | Autentikasi user & perolehan token |
| **Auth** | `POST` | `/api/auth/register/` | Registrasi akun pasien baru |
| **Auth** | `GET` | `/api/auth/me/` | Verifikasi token aktif |
| **Dashboard**| `GET` | `/api/dashboard/summary/` | Ringkasan harian kalori & log makan |
| **Vision** | `POST` | `/api/detect-food/` | Unggah foto makanan & deteksi YOLO |
| **Food Log** | `POST` | `/api/food/create/` | Menyimpan makanan ke riwayat |
| **Food Log** | `DELETE`| `/api/food/<id>/delete/` | Menghapus log makanan |
| **Coach** | `POST` | `/api/coach/sessions/` | Membuat sesi konsultasi AI baru |
| **Coach** | `POST` | `/api/coach/sessions/<id>/chat/` | Mengirim prompt ke NutriCoach |
| **Consult** | `GET` | `/api/consultations/` | Mengambil daftar konsultasi ahli gizi |
| **Chat WS** | `WS` | `/ws/consultation/<id>/` | Koneksi WebSocket chat real-time |

---

## 6. Rencana Implementasi Bertahap (Sprint Roadmap)

### Sprint 1: Setup Foundation & Autentikasi (Minggu 1)
- Inisialisasi project React Native dengan Expo SDK (`npx create-expo-app`).
- Setup NativeWind / styling system dan navigasi Expo Router.
- Porting modul `api.ts`, model types, dan `food-labels.ts`.
- Implementasi screen Splash, Login, Register, dan penyimpanan token di `expo-secure-store`.

### Sprint 2: Dashboard & Daily Tracker (Minggu 2)
- Implementasi Home Dashboard (Circular Calorie Progress Bar, Macro Bars).
- Tampilan riwayat makanan hari ini (Breakfast, Lunch, Dinner, Snack).
- Pull-to-refresh & skeleton loaders untuk pengalaman native yang mulus.

### Sprint 3: Integrasi Kamera & Deteksi AI (Minggu 3)
- Integrasi `expo-camera` dengan viewfinder custom.
- Kompresi gambar client-side dengan `expo-image-manipulator`.
- Integrasi ke API `POST /api/detect-food/` dan screen konfirmasi porsi/kalori.
- Simpan makanan ke log harian dan refresh otomatis dashboard.

### Sprint 4: NutriCoach AI & Konsultasi Chat (Minggu 4)
- Screen chat NutriCoach AI dengan UI bubble modern.
- Implementasi koneksi WebSocket native ke Daphne untuk konsultasi Ahli Gizi.
- Screen Profil & Edit Parameter Fisik (Target Kalori, Berat/Tinggi Badan).

### Sprint 5: Testing, Hardening & Build (Minggu 5)
- Uji coba end-to-end pada perangkat Android & iOS fisik.
- Pengujian penanganan kondisi offline / sinyal lemah.
- Konfigurasi EAS Build untuk menghasilkan file `.apk` / `.aab` (Android) dan TestFlight (iOS).

---

## 7. Analisis Risiko & Mitigasi Teknis

1. **Ukuran File Foto Kamera HP Modern**:
   - *Risiko*: Kamera ponsel saat ini menghasilkan foto 5MB–15MB yang menyebabkan upload timeout pada koneksi seluler.
   - *Mitigasi*: Wajib melakukan resize maksimal 1080x1920 dan kompresi JPEG 80% di sisi klien sebelum dikirim ke API Django. Ukuran payload turun menjadi < 300KB tanpa mengurangi akurasi YOLO.

2. **Siklus Hidup WebSocket di Mobile**:
   - *Risiko*: OS mobile memutus koneksi socket saat aplikasi masuk ke background mode.
   - *Mitigasi*: Pasang listener `AppState` dari React Native; jalankan auto-reconnect dan sync pesan terbaru saat aplikasi kembali ke foreground.

3. **Performa Render List Makanan**:
   - *Risiko*: Riwayat makanan yang panjang menyebabkan lagging saat scrolling.
   - *Mitigasi*: Gunakan komponen native `FlashList` (Shopify) atau `FlatList` dengan `windowSize` optimal dan item memoization.
