# bongkar

Web statis: upload zip, isinya dibuka di browser, lalu masuk ke repo GitHub sebagai **satu commit** (Git Data API). Tidak ada server, tidak ada build.

- Tema soft brutalism, font Metal Mania (self-host di `fonts/`)
- GSAP + ScrollTrigger + Lenis (CDN) untuk judul per kata, parallax, kartu masuk dan hover, marker highlight
- Tombol, checkbox, progress, dan toast dari [sakuga-vfx](https://github.com/finktheartist/sakuga-vfx) (MIT, di `vendor/sakuga/`)
- JSZip (di `vendor/`) untuk membuka zip

## Pakai
1. Buat token fine-grained di https://github.com/settings/personal-access-tokens/new
   - Repository access: repo yang dituju (atau semua kalau mau buat repo baru)
   - Permissions: **Contents** read and write, tambah **Workflows** read and write kalau zip berisi `.github/workflows`, tambah **Administration** read and write kalau mau membuat repo baru
2. Buka situsnya, pilih zip, isi token dan `user/repo`, klik commit.

Opsi: buang folder pembungkus paling luar, ganti isi lama (hapus file yang tidak ada di zip) atau tambahkan saja, buat repo private kalau belum ada, folder tujuan, branch.

Author commit diambil dari akun pemilik token (nama + email noreply GitHub).

## Deploy
Vercel: import repo, Framework Preset **Other**, tanpa build command. Atau GitHub Pages dari root.

## Batas
- File di atas 100 MB ditolak GitHub (peringatan di 50 MB).
- Token hanya dipakai di browser dan dikirim ke `api.github.com`. Centang "ingat di browser ini" menyimpannya di localStorage perangkat itu saja.
