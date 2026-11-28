# Cara meng-online-kan di Hugging Face Spaces

> **Perhatian (27 Nov 2026):** Space Docker di Hugging Face sekarang **wajib paket berbayar (PRO)**.
> Yang masih gratis hanya Static Space. Untuk versi gratis, pakai `Jalankan Website.bat` (website online dari komputermu).
> Panduan di bawah hanya berlaku kalau kamu berlangganan PRO.

Website, server, Whisper dan Remotion semuanya berjalan dalam **satu Space** gratis.
Kamu cukup punya akun Hugging Face. Tidak perlu kartu kredit.

## 1. Buat akun Hugging Face
1. Buka https://huggingface.co/join dan daftar (gratis).
2. Konfirmasi email kamu.

## 2. Buat Space baru
1. Buka https://huggingface.co/new-space
2. Isi:
   - **Space name:** misalnya `ai-video-generator`
   - **License:** bebas (misalnya `other`)
   - **Select the Space SDK:** pilih **Docker** → template **Blank**
   - **Space hardware:** **CPU basic · FREE**
   - **Visibility:** **Public**. (Kalau Private, website tidak bisa dibuka tanpa login Hugging Face. Kita kunci pakai password aplikasi saja.)
3. Klik **Create Space**.

## 3. Pasang password website
Di halaman Space → **Settings** → **Variables and secrets** → **New secret**:
- **Name:** `APP_PASSWORD`
- **Value:** password pilihanmu (ini yang nanti diketik di website)

Opsional, sebagai **Variable** biasa:
- `WHISPER_LANGUAGE` = `id` kalau narasimu selalu bahasa Indonesia (lebih akurat dan sedikit lebih cepat).

## 4. Buat token untuk upload kode
1. Buka https://huggingface.co/settings/tokens → **Create new token**
2. Pilih tipe **Write**, beri nama misalnya `upload-space`, lalu klik **Create**.
3. Salin tokennya. **Jangan bagikan token ini ke siapa pun, termasuk di chat.**

## 5. Kirim kode ke Space
Jalankan di terminal, dari folder `ai-video-generator`. Ganti `USERNAME` dengan nama akun Hugging Face kamu:

```bash
git remote add space https://huggingface.co/spaces/USERNAME/ai-video-generator
```
```bash
git push space main
```

Saat diminta login:
- **Username:** nama akun Hugging Face kamu
- **Password:** **token** dari langkah 4 (bukan password akun)

Kalau push ditolak karena Space sudah punya file awal (README), jalankan sekali:
```bash
git push space main --force
```

## 6. Tunggu proses build
Buka tab **Logs** di halaman Space. Build pertama butuh sekitar **10–20 menit**, karena harus memasang FFmpeg,
Chrome, Remotion dan mengunduh model Whisper. Setelah statusnya **Running**, website-mu online di:

```
https://USERNAME-ai-video-generator.hf.space
```

## Update setelah ada perubahan
Setiap ada perubahan kode, cukup:
```bash
git push space main
```
Space akan build ulang otomatis.

## Batasan versi gratis
- **Render lebih lambat** daripada di komputermu. Video 1 menit kira-kira 5–10 menit.
- **Server tidur** kalau tidak dipakai sekitar 2 hari. Saat dibuka lagi, tunggu sekitar 1 menit sampai bangun.
- **File tidak permanen.** Video bisa hilang kalau Space restart atau build ulang, jadi langsung **download** setelah selesai.
- **Satu video diproses dalam satu waktu.** Yang lain mengantre.
