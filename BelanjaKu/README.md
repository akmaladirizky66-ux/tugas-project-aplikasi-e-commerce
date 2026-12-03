# Anon - An eCommerce Website

![GitHub repo size](https://img.shields.io/github/repo-size/codewithsadee/anon-ecommerce-website)
![GitHub stars](https://img.shields.io/github/stars/codewithsadee/anon-ecommerce-website?style=social)
![GitHub forks](https://img.shields.io/github/forks/codewithsadee/anon-ecommerce-website?style=social)
[![Twitter Follow](https://img.shields.io/twitter/follow/codewithsadee_?style=social)](https://twitter.com/intent/follow?screen_name=codewithsadee_)
[![YouTube Video Views](https://img.shields.io/youtube/views/3l8Lob4ysI0?style=social)](https://youtu.be/3l8Lob4ysI0)

Anon is a fully responsive ecommerce website, maximum compatiblities in all mobile devices, built using HTML, CSS, and JavaScript.

## Demo

![Anon Desktop Demo](./website-demo-image/desktop.png "Desktop Demo")
![Anon Mobile Demo](./website-demo-image/mobile.png "Mobile Demo")

## Prerequisites

Before you begin, ensure you have met the following requirements:

* [Git](https://git-scm.com/downloads "Download Git") must be installed on your operating system.

## Installing Anon

To install **Anon**, follow these steps:

Linux and macOS:

```bash
sudo git clone https://github.com/codewithsadee/anon-ecommerce-website.git
```

Windows:

```bash
git clone https://github.com/codewithsadee/anon-ecommerce-website.git
```

## Contact

If you want to contact me you can reach me at [Twitter](https://www.twitter.com/codewithsadee).

## Backend BelanjaKu

Backend ini menyediakan REST API dengan Node.js, Express, Sequelize, dan SQLite. Redis dipakai untuk cache daftar produk; bila Redis tidak aktif, API tetap berjalan tanpa cache dan benchmark akan memberi respons `503`.

### Menjalankan secara lokal

1. Pasang Node.js 20 atau lebih baru.
2. Dari folder proyek, jalankan `npm install`.
3. Salin `.env.example` menjadi `.env`, lalu isi `JWT_SECRET` dengan nilai acak minimal 32 karakter. Contoh membuatnya di PowerShell:

   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

4. Jalankan Redis lokal atau `docker compose up -d redis`.
5. Jalankan `npm run db:seed` untuk mengisi contoh produk.
6. Jalankan `npm start`. API tersedia di `http://localhost:3000`.
7. Buka website memakai VS Code Live Server pada port `5500` (origin tersebut sudah diizinkan CORS secara default). Halaman katalog dan checkout akan mengambil produk, ongkir, dan menyimpan pesanan melalui API.

Untuk membuat akun admin, set `ADMIN_EMAIL` dan `ADMIN_PASSWORD` di `.env` (password 12–72 byte UTF-8), lalu jalankan `npm run db:create-admin`. Endpoint admin membutuhkan token Bearer yang didapat dari login.

### Endpoint utama

| Method | Endpoint | Keterangan |
| --- | --- | --- |
| `GET` | `/api/health` | Status database dan Redis |
| `GET` | `/api/checkout/config` | Tarif ongkir untuk ringkasan checkout |
| `POST` | `/api/auth/register` | Daftar akun pelanggan |
| `POST` | `/api/auth/login` | Login dan mendapatkan JWT |
| `GET` | `/api/auth/me` | Profil pengguna dengan autentikasi |
| `GET` | `/api/products?search=&category=&page=1&limit=12` | Daftar produk dengan pagination dan cache |
| `GET` | `/api/products/benchmark?iterations=20` | Perbandingan waktu baca Redis dan database |
| `POST`, `PATCH`, `DELETE` | `/api/products` | Kelola produk; hanya admin |
| `POST` | `/api/orders` | Buat pesanan; harga dan stok dihitung oleh server |
| `GET` | `/api/orders` | Daftar pesanan; hanya admin |
| `GET`, `POST` | `/api/admin/backups` | Lihat atau buat backup SQLite; hanya admin |
| `POST` | `/api/admin/backups/:name/restore` | Pulihkan backup yang valid; hanya admin |

Contoh body untuk membuat pesanan:

```json
{
  "customer": {
    "name": "Nama Pelanggan",
    "email": "pelanggan@example.com",
    "address": "Jl. Contoh No. 1",
    "city": "Jakarta",
    "postalCode": "12345",
    "paymentMethod": "Bank Transfer"
  },
  "items": [
    { "productId": "UUID_PRODUK_DARI_API", "quantity": 1 }
  ]
}
```

Nilai harga dari browser tidak diterima saat membuat pesanan. Password disimpan sebagai hash bcrypt, token admin dibatasi peran, endpoint sensitif dibatasi laju permintaannya, dan input pencarian/produk memakai parameter ORM alih-alih menyusun query SQL dari input pengguna.

Jalankan `npm test` untuk tes integrasi API. Database lokal disimpan di `backend/data/`, sementara file backup berada di `backend/backups/`; keduanya dikecualikan dari Git.

## License

This project is **free to use** and does not contains any license.
