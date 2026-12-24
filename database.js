
const sqlite3 = require('sqlite3');
const { open } = require('sqlite');
const bcrypt = require('bcryptjs');
const path = require('path');

let dbInstance = null;

async function getDb() {
  if (dbInstance) return dbInstance;

  const dbPath = process.env.DB_PATH || path.join(__dirname, 'database.sqlite');

  dbInstance = await open({
    filename: dbPath,
    driver: sqlite3.Database
  });

  await dbInstance.exec('PRAGMA foreign_keys = ON;');
  await initSchema(dbInstance);

  return dbInstance;
}

async function initSchema(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      is_open INTEGER NOT NULL DEFAULT 1,
      show_results_to_public INTEGER NOT NULL DEFAULT 0,
      start_at TEXT,
      end_at TEXT,
      title TEXT NOT NULL DEFAULT 'Pemilihan Ketua & Wakil Ketua OSIS 2026/2027',
      description TEXT NOT NULL DEFAULT 'Gunakan hak suara Anda secara jujur, adil, dan rahasia untuk memilih pemimpin sekolah terbaik.'
    );

    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nis TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      kelas TEXT DEFAULT 'XI',
      has_voted INTEGER NOT NULL DEFAULT 0,
      voted_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS candidates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      number INTEGER UNIQUE NOT NULL,
      name TEXT NOT NULL,
      photo_url TEXT NOT NULL,
      vision TEXT NOT NULL,
      mission TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS votes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER UNIQUE NOT NULL,
      candidate_id INTEGER NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
      FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE
    );
  `);

  // Seed default settings
  const settings = await db.get(
    'SELECT id FROM settings WHERE id = 1'
  );

  if (!settings) {
    const now = new Date();
    const nextWeek = new Date(
      now.getTime() + 7 * 24 * 60 * 60 * 1000
    );

    await db.run(
      `INSERT INTO settings
       (id, is_open, show_results_to_public, start_at, end_at)
       VALUES (1, 1, 0, ?, ?)`,
      [
        now.toISOString().slice(0, 16),
        nextWeek.toISOString().slice(0, 16)
      ]
    );
  }

  // Seed default admin
  // Username: admin
  // Password: admin123
  const admin = await db.get(
    'SELECT id FROM admins WHERE username = ?',
    ['admin']
  );

  if (!admin) {
    const hash = await bcrypt.hash('admin123', 10);

    await db.run(
      `INSERT INTO admins
       (username, password_hash, full_name)
       VALUES (?, ?, ?)`,
      ['admin', hash, 'Administrator Sekolah']
    );
  }

  // Seed demo candidates
  const candCount = await db.get(
    'SELECT COUNT(*) as count FROM candidates'
  );

  if (candCount.count === 0) {
    const demoCandidates = [
      {
        number: 1,
        name: 'Ahmad Fauzi & Siti Aminah',
        photo_url: 'https://images.unsplash.com/photo-1544717305-2782549b5136?auto=format&fit=crop&w=500&q=80',
        vision: 'Mewujudkan sekolah yang berkarakter, inovatif, dan berprestasi di era digital.',
        mission: `1. Mengoptimalkan literasi digital dan ekstrakurikuler kreatif.
2. Meningkatkan transparansi program kerja OSIS.
3. Mengadakan event tahunan olahraga dan seni antar kelas.`
      },
      {
        number: 2,
        name: 'Rizky Pratama & Nadia Putri',
        photo_url: 'https://images.unsplash.com/photo-1529390079861-591de354faf5?auto=format&fit=crop&w=500&q=80',
        vision: 'Menjadikan OSIS sebagai wadah aspirasi siswa yang inklusif, peduli lingkungan, dan harmonis.',
        mission: `1. Membuat kotak aspirasi digital yang ditindaklanjuti setiap bulan.
2. Program sekolah hijau dan bank sampah kreatif.
3. Mempererat solidaritas antar angkatan melalui kegiatan sosial.`
      },
      {
        number: 3,
        name: 'Bima Sakti & Clara Wijaya',
        photo_url: 'https://images.unsplash.com/photo-1522202176988-66273c2fd55f?auto=format&fit=crop&w=500&q=80',
        vision: 'Menciptakan lingkungan belajar yang kolaboratif, disiplin, dan siap menghadapi tantangan global.',
        mission: `1. Membentuk klub belajar sebaya dan mentoring prestasi akademik.
2. Mendorong kewirausahaan muda lewat bazar sekolah.
3. Memperkuat budaya disiplin dan saling menghargai.`
      }
    ];

    for (const c of demoCandidates) {
      await db.run(
        `INSERT INTO candidates
         (number, name, photo_url, vision, mission)
         VALUES (?, ?, ?, ?, ?)`,
        [c.number, c.name, c.photo_url, c.vision, c.mission]
      );
    }
  }

  // Seed demo students
  const studentCount = await db.get(
    'SELECT COUNT(*) as count FROM students'
  );

  if (studentCount.count === 0) {
    const demoStudents = [
      ['1001', 'Andi Saputra', 'XI IPA 1'],
      ['1002', 'Budi Santoso', 'XI IPA 2'],
      ['1003', 'Citra Lestari', 'XI IPS 1'],
      ['1004', 'Dewi Anggraini', 'XI IPS 2'],
      ['1005', 'Eko Prasetyo', 'XII IPA 1'],
      ['1006', 'Fitriani Rahman', 'XII IPS 1'],
      ['1007', 'Galih Permana', 'X 1'],
      ['1008', 'Hana Kartika', 'X 2']
    ];

    for (const [nis, name, kelas] of demoStudents) {
      await db.run(
        'INSERT INTO students (nis, name, kelas) VALUES (?, ?, ?)',
        [nis, name, kelas]
      );
    }
  }
}

module.exports = { getDb };
