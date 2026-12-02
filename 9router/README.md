# Setup 9Router untuk Jimamet 2.0

Folder ini menjalankan gateway lokal **9Router** (OpenAI-compatible API di `http://127.0.0.1:20128/v1`) agar fitur **NutriCoach AI** dan **estimasi porsi/nutrisi** tidak bergantung pada satu API key Gemini saja.

## Langkah Setup Awal

1. **Jalankan 9Router**
   Klik dua kali `run-9router.bat` (atau jalankan `start-all.bat` dari root proyek).
2. **Buka Dashboard**
   Kunjungi `http://127.0.0.1:20128` di browser. Password default awal adalah `123456` (segera ganti setelah masuk).
3. **Hubungkan Providers**
   Di menu **Providers**, login OAuth atau masukkan API key provider yang ingin dipakai (misalnya Gemini/Google, Groq, Qwen, iFlow, GitHub Copilot, atau OpenRouter).
4. **Buat Combo `jimamet-ai`**
   Di menu **Combos**, buat combo bernama `jimamet-ai`. Letakkan model yang mendukung gambar/vision (seperti Gemini Flash) di urutan pertama agar estimasi porsi foto makanan bekerja optimal, diikuti model teks cadangan.
5. **Isi API Key di Backend**
   Salin API Key dari dashboard 9Router lalu tempel ke `NINEROUTER_API_KEY=` di `backend/.env`, lalu restart server backend.

> **Catatan:** Secara default `NINEROUTER_MODEL` di `backend/.env` diset ke `jimamet-ai`, dan dapat diganti ke model ID 9Router mana pun.
