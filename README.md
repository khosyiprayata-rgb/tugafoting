# Aplikasi VOTING SISWA (Node.js + Express + SQLite)

Aplikasi voting sekolah modern, aman, responsif, dan siap pakai dengan backend **Node.js (Express)**, database **SQLite** (tanpa perlu setup server database tambahan), autentikasi **JWT**, dan password admin terenkripsi **bcrypt**.

## Fitur Utama
- **Halaman Utama**: Ringkasan jumlah siswa terdaftar, sudah voting, belum voting, dan jumlah kandidat secara real-time.
- **Login Siswa**: Validasi Nama & NIS terhadap database. Satu siswa hanya bisa memilih 1 kali (dijaga dengan constraint `UNIQUE` di database & transaksi).
- **Halaman Voting**: Kartu kandidat lengkap dengan foto, nomor urut, visi, misi, dan modal konfirmasi sebelum suara disimpan.
- **Hasil Voting**: Diagram batang interaktif (Chart.js), persentase, dan peringkat otomatis. Bisa disembunyikan admin hingga voting ditutup.
- **Dashboard Admin**: Login aman (bcrypt + JWT), buka/tutup voting, atur periode, CRUD kandidat, dan manajemen data siswa.

## Cara Instalasi & Menjalankan
1. Pastikan **Node.js** (v18+) sudah terpasang di komputer Anda.
2. Ekstrak file ZIP ini lalu buka terminal di dalam folder `voting-siswa-app`.
3. Install dependencies:
   ```bash
   npm install
   ```
4. Jalankan server:
   ```bash
   npm start
   ```
5. Buka browser ke alamat: **http://localhost:3000**

## Akun Demo untuk Pengujian
- **Admin**: username `admin` | password `admin123`
- **Siswa**:
  - Nama: `Andi Saputra` | NIS: `1001`
  - Nama: `Budi Santoso` | NIS: `1002`
  - Nama: `Citra Lestari` | NIS: `1003`
