# AFES STUDIO

Workspace AI lokal untuk membantu membuat game di Roblox Studio. AFES STUDIO memakai antarmuka hitam-perak dengan aksen kilau, memiliki 51 skill kerja Roblox, riwayat percakapan lokal, dukungan beberapa provider AI, dan konektor MCP ke Roblox Studio.

Peta menu, fitur Bebeq Studio yang sudah diperiksa, perbandingan dengan AFES, dan urutan ide pembaruan ada di [BEBEQ-STUDIO-REFERENCE.md](BEBEQ-STUDIO-REFERENCE.md).

## Menjalankan aplikasi

Persyaratan: Node.js 22.12 atau lebih baru untuk dependensi desktop Electron dan Node.js.

Di Windows, klik dua kali `Run-AFES-STUDIO.cmd`. Script memasang MCP client jika belum ada, membuka server lokal, lalu membuka aplikasi di browser. Biarkan jendela **AFES STUDIO Server** terbuka selama aplikasi dipakai.

Untuk memasang lewat Windows, ekstrak paket `AFES-STUDIO-Windows-Installer.zip`, lalu klik dua kali `Install-AFES-STUDIO.cmd`. Pemasang membuat pintasan Start Menu dan Desktop. Riwayat pengguna yang dipasang tersimpan terpisah di `%LOCALAPPDATA%\AFES STUDIO\data` supaya tetap ada saat aplikasi diperbarui.

Alternatif terminal:

1. Buka terminal di folder proyek ini.
2. Jalankan `npm install` sekali untuk memasang MCP client.
3. Jalankan `npm start`.
4. Buka `http://127.0.0.1:4317` di browser yang sama pada komputer ini.

Untuk memindahkan port, atur variabel lingkungan `PORT` sebelum menjalankan `npm start`.

## Menghubungkan Roblox Studio

1. Buka Roblox Studio versi terbaru.
2. Buka Assistant → `…` → **Manage MCP Servers**.
3. Aktifkan **Enable Studio as MCP server**.
4. Di aplikasi ini buka **Koneksi Studio**, lalu pilih **Hubungkan Roblox Studio**.

Di Windows aplikasi menjalankan `%LOCALAPPDATA%\Roblox\mcp.bat` melalui stdio, mengikuti koneksi MCP Roblox Studio. Setelah tersambung, aplikasi membaca daftar tool langsung dari server Studio. Pilih izin MCP di **Pengaturan → Keamanan & review**: Tanya per pesan, Rencana saja, atau MCP otomatis. Mode Tanya memakai kontrol **Tanya Studio** pada composer.

Panduan Roblox: <https://create.roblox.com/docs/studio/mcp>

## Provider AI

Tersedia OpenAI, Anthropic, Gemini, DeepSeek, OpenRouter, Groq, Together AI, Ollama lokal, dan endpoint OpenAI-compatible khusus. Masukkan ID model yang tersedia pada akun Anda. Preset yang terlihat di aplikasi adalah contoh dan dapat berubah.

### Ollama lokal tanpa API key

1. Pasang Ollama dari [halaman resmi Ollama untuk Windows](https://ollama.com/download/windows), lalu buka Ollama dari menu Start.
2. Buka PowerShell dan unduh model awal:

   ```powershell
   ollama pull qwen3:4b
   ```

   Model ini sekitar 2,5 GB. Untuk perangkat dengan memori terbatas, gunakan `ollama pull qwen3:1.7b`.
3. Di AFES STUDIO buka **Pengaturan → Agent**, pilih **Ollama lokal**, lalu pilih ID model yang sudah diunduh.
4. Tekan **Cek Ollama**. Setelah status mengatakan model siap, kirim pesan seperti biasa. API key dikosongkan untuk Ollama lokal.

AFES memanggil API Ollama di `127.0.0.1:11434`; prompt tetap di komputer saat menggunakan model lokal. Fungsi tool MCP bergantung pada dukungan tool calling dari model yang dipilih.

Kunci API tidak disimpan di server lokal. Pada aplikasi desktop, API key tersimpan terenkripsi (Windows DPAPI) di `%APPDATA%\AFES STUDIO\provider-credentials.enc.json` begitu Anda menekan **Selesai** pada Pengaturan. Pada versi web di browser, API key tersimpan di localStorage browser yang sama. Aplikasi hanya mengirimkannya dari browser ke server lokal untuk permintaan AI. Prompt dikirim ke provider yang dipilih.

## Aplikasi desktop Windows dan auto-update

AFES STUDIO memakai Electron untuk jendela Windows dan menjalankan `server.mjs` sebagai utility process tersembunyi. Port desktop dibaca dari default `PORT` di `server.mjs`; data pengguna desktop diletakkan di direktori data aplikasi Windows agar tetap ada setelah aplikasi diperbarui.

Di terminal pada folder proyek jalankan:

```powershell
npm ci
npm start
```

`npm start` membuka versi desktop. Untuk tetap menjalankan versi web di browser, gunakan `npm run start:web`. Build installer Windows lokal dengan `npm run build`; hasilnya berada di `dist/`.

Konfigurasi GitHub Release AFES STUDIO saat ini memakai owner `asrulrafliyana95-wq` dan repo `afes-studio` pada `repository.url` serta `build.publish` di `package.json`. Versi tag harus sama dengan `version` di `package.json`, tanpa huruf `v` pada nilai version. Contoh: ubah versi ke `1.0.1`, lalu jalankan:

```powershell
git tag v1.0.1
git push origin v1.0.1
```

Push tag `v*` menjalankan `.github/workflows/release.yml`. Workflow membuat NSIS `.exe` dan mengirim installer, `.blockmap`, serta `latest.yml` ke GitHub Release menggunakan `GITHUB_TOKEN` bawaan dengan izin `contents: write`. Aplikasi desktop terpaket memeriksa rilis saat dibuka, mengunduh versi baru di latar belakang, lalu memasangnya saat aplikasi ditutup atau setelah Anda memilih **Mulai ulang dan pasang**.

Untuk pemakaian online, deploy backend `cloud/` terlebih dahulu dan isi `public/cloud-config.js`: `apiBase` harus menjadi origin HTTPS publik backend AFES tanpa `/v1`, sedangkan `googleClientId` adalah OAuth Web client ID publik. Tambahkan origin `http://127.0.0.1:4317` pada Google OAuth dan `ALLOWED_ORIGINS` cloud server. Simpan database, Google client secret, dan Paddle secrets hanya di secret manager server. Jika nilai cloud config kosong, desktop tetap dapat menjalankan AI provider dengan API key pengguna, tetapi akun cloud tidak aktif. Credit purchase masih tertutup dalam cloud starter sampai inference, metering, dan refund flow selesai.

## Login Google, saldo, dan pembayaran

1. Di Google Cloud Console, buat OAuth Client ID dengan tipe **Web application** dan siapkan layar persetujuan OAuth.
2. Tambahkan `http://127.0.0.1:4317` dan `http://localhost:4317` ke **Authorized JavaScript origins**.
3. Buka **Masuk Google** di AFES STUDIO, tempel Client ID yang berakhiran `.apps.googleusercontent.com`, lalu tekan **Simpan**.
4. Gunakan tombol resmi **Sign in with Google** yang muncul.

Pada aplikasi standar, login Google hanya menampilkan profil secara lokal. Untuk akun AFES cloud, sesi, saldo, dan pembayaran, tim yang menerbitkan aplikasi perlu mengisi URL API cloud dan Web Client ID di `public/cloud-config.js`, lalu menyiapkan layanan sesuai `cloud/README.md`. Build yang dibagikan kepada umum memerlukan domain HTTPS, PostgreSQL, OAuth produksi, dan akun penjual pembayaran.

Saldo AFES serta pembelian sengaja nonaktif sampai tersedia kontrak penggunaan model, tarif yang terukur, sistem pengurangan saldo, dan penanganan pengembalian dana. Pengguna tetap dapat memakai provider dengan API key milik sendiri di **Pengaturan → Model AI**; billing pemakaian itu ditangani langsung oleh providernya. Login Google tidak menggabungkan saldo atau langganan AI antar-provider. Baca [panduan resmi Google Sign-In](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid) untuk menyiapkan OAuth.

## Riwayat dan skill

Riwayat disimpan di `data/sessions.json` dalam folder proyek ini. Percakapan terhapus bisa dipulihkan dari Sampah selama 30 hari. Catatan Memori global dan per place tersimpan lokal di browser; bila Memori aktif, catatan itu ikut dikirim ke provider AI yang dipilih bersama prompt. Ada tepat 51 skill Roblox dalam `public/skills.json`; pilih skill dari panel Skill untuk menyertakan panduan khusus pada prompt berikutnya.

Pengaturan Tampilan menyimpan tema gelap/terang, warna aksen, ukuran teks, kepadatan, dan animasi. Pengaturan Agent menetapkan batas panggilan MCP per pesan (6, 12, 18, atau 24). Panel Studio menampilkan daftar sesi MCP dan catatan aktivitas tool percakapan dengan filter semua/error/peringatan.

## Batas koneksi

Aplikasi berjalan pada `127.0.0.1`, bukan layanan cloud. Roblox Studio harus berjalan dan MCP-nya harus diaktifkan. Implementasi konektor otomatis mencakup Windows dan macOS. Koneksi Studio tidak aktif sampai tombol Hubungkan ditekan.
