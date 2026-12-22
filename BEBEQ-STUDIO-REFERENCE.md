# Acuan fitur dan tampilan Bebeq Studio

Catatan ini merangkum aplikasi Bebeq Studio 0.1.10 yang diperiksa pada komputer pengguna. Isinya dipakai sebagai daftar acuan untuk pembaruan AFES STUDIO. Nama, ikon, warna utama, dan materi Bebeq tidak disalin; AFES tetap memakai identitas silver-black dengan aksen kilau.

## Pola tampilan yang diamati

- Bilah atas memuat nama dan versi aplikasi, pemilih tema, saldo dan tombol isi saldo, akun, serta kontrol jendela.
- Ruang kerja desktop memakai tiga kolom: daftar percakapan di kiri, ruang chat di tengah, dan panel Roblox Studio di kanan. Lebar kolom dapat diubah.
- Pengaturan dibuka sebagai jendela besar di tengah layar. Ada bilah judul, navigasi kategori bertingkat di kiri, dan isi halaman yang bisa digulir di kanan.
- Setiap halaman pengaturan memakai ikon, judul, penjelasan singkat, lalu kartu berkelompok. Status dan aksi ditaruh pada baris yang sama. Pilihan aktif mudah dikenali.
- Chat memakai kartu contoh tugas, kotak input lebar, dan kontrol model, skill, Studio, mode izin, lampiran, serta pengiriman yang dikelompokkan di dekat input.
- Palet yang terlihat pada Bebeq adalah hitam/abu gelap dengan aksen kuning-oranye terang. Untuk AFES, struktur kontras dan kilau dapat diadaptasi memakai perak sebagai aksen utama.

## Peta menu dan fitur

### Ruang kerja utama

| Area | Fitur yang terlihat |
| --- | --- |
| Bilah atas | Versi aplikasi, mode terang/malam, kondisi saldo, isi saldo, akun, kontrol jendela. |
| Percakapan | Percakapan baru, pencarian riwayat, daftar percakapan, panel Memori, panel Skill, Pengaturan. |
| Chat | Empat prompt contoh, lampiran gambar/file, pilihan model, skill per pesan (maks. tiga), tangkapan layar Studio (Eyes), pilihan place, mode izin, kirim. |
| Panel Studio | Pilih place yang tersambung, segarkan daftar, buka pengaturan koneksi, tab Explorer/Konsol/Gaya UI. Explorer punya pencarian objek, pohon layanan, dan area Properties. Status koneksi dan jumlah tool ditampilkan. |
| Pemilih model | Pencarian; tab Langganan, Claude, GPT, Gemini, GLM, DeepSeek, Qwen, Kimi, MiniMax; tiga preset Hemat/Pintar/Terbaik; daftar 96 model yang menampilkan perkiraan BP dan tanda dukungan tool/vision. |
| Saldo | Tab paket langganan dan isi saldo BP, pilihan nominal, nominal khusus, bonus saldo, serta pembayaran QRIS. Pemeriksaan berhenti sebelum transaksi. |

### Pengaturan

| Kategori | Fitur yang diamati |
| --- | --- |
| Persiapan | Checklist lima langkah, progress bar, status siap/belum, dan aksi untuk menyiapkan akun, saldo, Studio, model, dan memori. |
| Tampilan | Tema terang/malam/ikuti Windows; enam warna aksen; empat ukuran teks; ringkasan saja; detail langkah agent; kepadatan lega/rapat; animasi; lebar panel dan reset lebar. |
| Agent | Mesin Bebeq AI, Claude Code, Codex, Antigravity; model; batas langkah; Eyes; ringkas otomatis dan batas konteks; model gambar; konfigurasi server MCP termasuk Roblox Studio dan server tambahan. |
| Keamanan & review | Mode Tanya dulu, Script otomatis, Rencana dulu, Tanpa izin; cadangan script; cek Output setelah perubahan; ikuti gaya UI; skill resmi Roblox; pencarian dokumentasi; perilaku tombol Enter; tampilkan saldo dan perkiraan biaya. |
| Pintasan | Ctrl+N percakapan baru; Ctrl+K cari; Ctrl+B tampil/sembunyikan daftar; Ctrl+J panel Studio; Ctrl+L fokus input; Ctrl+U lampiran; Ctrl+, pengaturan; Esc berhenti/tutup; Enter kirim; Shift+Enter baris baru. |
| Memori | Aktif/nonaktif; izin agent menulis catatan; folder lokal atau vault Obsidian; buka folder; catatan global dan ringkasan per game dalam Markdown. |
| Skill | Pencarian, tambah skill, kategori, sakelar aktif, hitungan skill; detail instruksi dan kapan dipakai; lampirkan ke pesan berikut; salin/ubah; asal dan tanggal tinjau. Terlihat jumlah 60 skill aktif. |
| Roblox Studio | Status koneksi dan jumlah tool; putus/sambung ulang; jalur MCP otomatis atau pilih file; panduan menyalakan MCP di Roblox Studio. |
| Akun | Profil Discord, keluar, saldo, kode redeem, daftar perangkat lain dan riwayat penggunaan melalui panel akun. |
| Sampah | Percakapan terhapus disimpan 30 hari; pulihkan, hapus permanen satu item, atau kosongkan sampah. |
| Tentang | Versi dan pembaruan skill, cek update, lokasi data, lisensi pihak ketiga, serta reset tampilan. |

## Perbandingan dengan AFES STUDIO saat ini

Sudah diterapkan di AFES: tema gelap/terang, aksen perak/amber/biru/ungu, ukuran teks, kepadatan, animasi, pilihan izin Tanya per pesan/Rencana saja/MCP otomatis, batas panggilan tool, catatan memori lokal global dan per place, Sampah dengan pemulihan dan penghapusan permanen, serta filter output tool semua/error/peringatan. Panel Studio juga menampilkan sesi MCP dan tool terkait UI, sementara percakapan serta 51 skill tetap tersedia.

Belum setara: Explorer belum menampilkan pohon objek dan Properties place seperti Bebeq; output panel berisi aktivitas tool AFES dan belum membaca tab Output Roblox secara langsung. Pemilih model belum memiliki daftar model terpusat, harga, preset kemampuan, vision, atau pilihan skill per pesan; pengelola memori belum mendukung vault Obsidian. Belum ada cadangan script otomatis, undo perubahan, multi-server MCP, akun/perangkat cloud, saldo, atau pembayaran.

Saldo AFES, langganan, OAuth produksi, dan pembayaran belum aktif sampai backend cloud, kredensial OAuth, dan akun pembayaran tersedia. UI atau data tiruan tidak boleh menyatakan transaksi sungguhan berhasil.

## Urutan pembaruan AFES yang disarankan

1. **Lengkapi koneksi Studio.** Gunakan tool MCP yang tersedia untuk membangun pohon Explorer yang bisa dicari, baca tab Output Studio, dan tampilkan Properties dengan aksi coba lagi saat timeout.
2. **Perkuat keamanan perubahan.** Tambahkan tinjauan perubahan, cadangan script, dan pemulihan sebelum AFES menerapkan edit ke place.
3. **Tingkatkan pemilih model dan agent.** Tambahkan daftar model yang bisa diperbarui, kategori provider, preset kemampuan, dukungan tool/vision, dan estimasi biaya dengan sumber tarif yang jelas.
4. **Perluas Memori dan Skill.** Sediakan ekspor Markdown/vault serta pemilihan skill per pesan berikutnya tanpa harus membuka daftar penuh.
5. **Siapkan akun dan billing cloud.** Setelah layanan produksi tersedia, tambah saldo/riwayat transaksi, paket, dan perangkat tersambung. Jangan aktifkan transaksi sebelum endpoint dan webhook pembayaran benar-benar tersedia.
6. **Lengkapi onboarding dan Tentang.** Tambahkan informasi build, cek pembaruan, lokasi data, lisensi, dan reset tampilan.

## Catatan reliabilitas saat pemeriksaan

Panel Studio Bebeq sempat menampilkan “Roblox Studio tidak menjawab dalam 30 detik”, lalu pohon Explorer muncul kembali setelah sesi Roblox Studio berubah. AFES sebaiknya mempertahankan tampilan error, batas waktu, dan aksi coba lagi yang jelas; jangan mengunci seluruh jendela saat MCP lambat.
