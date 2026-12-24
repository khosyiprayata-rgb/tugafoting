require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const { getDb } = require('./database');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'fallback_dev_secret_change_me';

app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Rate limiting to prevent brute force
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  message: { error: 'Terlalu banyak percobaan. Silakan coba lagi nanti.' }
});

// Helper: verify JWT token
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Token autentikasi tidak ditemukan.' });

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.status(403).json({ error: 'Sesi tidak valid atau telah kedaluwarsa.' });
    req.user = user;
    next();
  });
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Akses ditolak. Khusus Administrator.' });
  }
  next();
}

function requireStudent(req, res, next) {
  if (!req.user || req.user.role !== 'student') {
    return res.status(403).json({ error: 'Akses ditolak. Silakan login sebagai siswa.' });
  }
  next();
}

function isVotingCurrentlyActive(settings) {
  if (!settings || !settings.is_open) return { active: false, reason: 'Voting sedang ditutup oleh admin.' };
  const now = new Date();
  if (settings.start_at && now < new Date(settings.start_at)) {
    return { active: false, reason: 'Periode voting belum dimulai.' };
  }
  if (settings.end_at && now > new Date(settings.end_at)) {
    return { active: false, reason: 'Periode voting telah berakhir.' };
  }
  return { active: true, reason: '' };
}

// ==================== PUBLIC API ====================

app.get('/api/public/summary', async (req, res) => {
  try {
    const db = await getDb();
    const settings = await db.get('SELECT * FROM settings WHERE id = 1');
    const totalStudents = (await db.get('SELECT COUNT(*) as c FROM students')).c;
    const totalVoted = (await db.get('SELECT COUNT(*) as c FROM students WHERE has_voted = 1')).c;
    const totalCandidates = (await db.get('SELECT COUNT(*) as c FROM candidates')).c;
    const status = isVotingCurrentlyActive(settings);

    res.json({
      title: settings.title,
      description: settings.description,
      is_open: Boolean(settings.is_open),
      show_results_to_public: Boolean(settings.show_results_to_public),
      start_at: settings.start_at,
      end_at: settings.end_at,
      voting_active: status.active,
      voting_status_message: status.reason,
      total_students: totalStudents,
      total_voted: totalVoted,
      total_not_voted: totalStudents - totalVoted,
      total_candidates: totalCandidates
    });
  } catch (err) {
    res.status(500).json({ error: 'Gagal memuat ringkasan voting.' });
  }
});

app.get('/api/candidates', async (req, res) => {
  try {
    const db = await getDb();
    const candidates = await db.all('SELECT id, number, name, photo_url, vision, mission FROM candidates ORDER BY number ASC');
    res.json(candidates);
  } catch (err) {
    res.status(500).json({ error: 'Gagal memuat data kandidat.' });
  }
});

// Public results (respects admin setting)
app.get('/api/results', async (req, res) => {
  try {
    const db = await getDb();
    const settings = await db.get('SELECT * FROM settings WHERE id = 1');
    const status = isVotingCurrentlyActive(settings);

    // Check if request has valid admin token
    let isAdmin = false;
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    if (token) {
      try {
        const decoded = jwt.verify(token, JWT_SECRET);
        if (decoded.role === 'admin') isAdmin = true;
      } catch (_) {}
    }

    if (!isAdmin && status.active && !settings.show_results_to_public) {
      return res.status(403).json({
        error: 'Hasil voting disembunyikan sementara oleh admin hingga voting ditutup.',
        hidden: true
      });
    }

    const totalVotes = (await db.get('SELECT COUNT(*) as c FROM votes')).c;
    const rows = await db.all(`
      SELECT c.id, c.number, c.name, c.photo_url, COUNT(v.id) as vote_count
      FROM candidates c
      LEFT JOIN votes v ON c.id = v.candidate_id
      GROUP BY c.id
      ORDER BY vote_count DESC, c.number ASC
    `);

    const results = rows.map((r) => ({
      ...r,
      percentage: totalVotes > 0 ? Number(((r.vote_count / totalVotes) * 100).toFixed(1)) : 0
    }));

    res.json({ total_votes: totalVotes, results, voting_active: status.active });
  } catch (err) {
    res.status(500).json({ error: 'Gagal memuat hasil voting.' });
  }
});

// ==================== STUDENT AUTH & VOTING ====================

app.post('/api/auth/student', authLimiter, async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    const nis = String(req.body.nis || '').trim();

    if (!name || !nis) {
      return res.status(400).json({ error: 'Nama dan NIS wajib diisi.' });
    }

    const db = await getDb();
    const student = await db.get(
      'SELECT * FROM students WHERE nis = ? AND LOWER(name) = LOWER(?)',
      [nis, name]
    );

    if (!student) {
      return res.status(401).json({ error: 'Data siswa tidak ditemukan. Pastikan Nama dan NIS sesuai data terdaftar.' });
    }

    const settings = await db.get('SELECT * FROM settings WHERE id = 1');
    const status = isVotingCurrentlyActive(settings);
    if (!status.active) {
      return res.status(403).json({ error: status.reason });
    }

    if (student.has_voted) {
      return res.status(409).json({ error: 'Anda sudah menggunakan hak suara. Setiap siswa hanya dapat memilih 1 kali.' });
    }

    const token = jwt.sign(
      { id: student.id, nis: student.nis, name: student.name, role: 'student' },
      JWT_SECRET,
      { expiresIn: '2h' }
    );

    res.json({
      token,
      student: { id: student.id, nis: student.nis, name: student.name, kelas: student.kelas, has_voted: Boolean(student.has_voted) }
    });
  } catch (err) {
    res.status(500).json({ error: 'Terjadi kesalahan saat login siswa.' });
  }
});

app.post('/api/vote', authenticateToken, requireStudent, async (req, res) => {
  const candidateId = Number(req.body.candidate_id);
  if (!Number.isInteger(candidateId) || candidateId <= 0) {
    return res.status(400).json({ error: 'Kandidat tidak valid.' });
  }

  const db = await getDb();
  try {
    const settings = await db.get('SELECT * FROM settings WHERE id = 1');
    const status = isVotingCurrentlyActive(settings);
    if (!status.active) {
      return res.status(403).json({ error: status.reason });
    }

    const candidate = await db.get('SELECT id, name, number FROM candidates WHERE id = ?', [candidateId]);
    if (!candidate) {
      return res.status(404).json({ error: 'Kandidat tidak ditemukan.' });
    }

    await db.exec('BEGIN TRANSACTION');
    const student = await db.get('SELECT has_voted FROM students WHERE id = ?', [req.user.id]);
    if (!student || student.has_voted) {
      await db.exec('ROLLBACK');
      return res.status(409).json({ error: 'Anda sudah melakukan voting sebelumnya.' });
    }

    await db.run('INSERT INTO votes (student_id, candidate_id) VALUES (?, ?)', [req.user.id, candidateId]);
    await db.run('UPDATE students SET has_voted = 1, voted_at = CURRENT_TIMESTAMP WHERE id = ?', [req.user.id]);
    await db.exec('COMMIT');

    res.json({ message: `Terima kasih! Suara Anda untuk kandidat #${candidate.number} (${candidate.name}) berhasil disimpan.` });
  } catch (err) {
    await db.exec('ROLLBACK').catch(() => {});
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Satu siswa hanya dapat memberikan satu suara.' });
    }
    res.status(500).json({ error: 'Gagal menyimpan suara.' });
  }
});

// ==================== ADMIN AUTH & DASHBOARD ====================

app.post('/api/auth/admin', authLimiter, async (req, res) => {
  try {
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');

    if (!username || !password) {
      return res.status(400).json({ error: 'Username dan password wajib diisi.' });
    }

    const db = await getDb();
    const admin = await db.get('SELECT * FROM admins WHERE username = ?', [username]);
    if (!admin) {
      return res.status(401).json({ error: 'Username atau password salah.' });
    }

    const valid = await bcrypt.compare(password, admin.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Username atau password salah.' });
    }

    const token = jwt.sign(
      { id: admin.id, username: admin.username, role: 'admin' },
      JWT_SECRET,
      { expiresIn: '8h' }
    );

    res.json({ token, admin: { id: admin.id, username: admin.username, full_name: admin.full_name } });
  } catch (err) {
    res.status(500).json({ error: 'Gagal memproses login admin.' });
  }
});

// Admin: Dashboard overview
app.get('/api/admin/overview', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const db = await getDb();
    const settings = await db.get('SELECT * FROM settings WHERE id = 1');
    const totalStudents = (await db.get('SELECT COUNT(*) as c FROM students')).c;
    const totalVoted = (await db.get('SELECT COUNT(*) as c FROM students WHERE has_voted = 1')).c;
    const totalCandidates = (await db.get('SELECT COUNT(*) as c FROM candidates')).c;

    res.json({
      settings: {
        ...settings,
        is_open: Boolean(settings.is_open),
        show_results_to_public: Boolean(settings.show_results_to_public)
      },
      stats: {
        total_students: totalStudents,
        total_voted: totalVoted,
        total_not_voted: totalStudents - totalVoted,
        total_candidates: totalCandidates
      }
    });
  } catch (err) {
    res.status(500).json({ error: 'Gagal memuat overview admin.' });
  }
});

// Admin: Update settings (open/close voting, period, visibility)
app.put('/api/admin/settings', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const db = await getDb();
    const { is_open, show_results_to_public, start_at, end_at, title, description } = req.body;
    await db.run(
      `UPDATE settings SET is_open = ?, show_results_to_public = ?, start_at = ?, end_at = ?, title = ?, description = ? WHERE id = 1`,
      [
        is_open ? 1 : 0,
        show_results_to_public ? 1 : 0,
        start_at || null,
        end_at || null,
        String(title || 'VOTING SISWA').trim(),
        String(description || '').trim()
      ]
    );
    res.json({ message: 'Pengaturan voting berhasil diperbarui.' });
  } catch (err) {
    res.status(500).json({ error: 'Gagal memperbarui pengaturan.' });
  }
});

// Admin: CRUD Candidates
app.post('/api/admin/candidates', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const number = Number(req.body.number);
    const name = String(req.body.name || '').trim();
    const photo_url = String(req.body.photo_url || '').trim() || 'https://images.unsplash.com/photo-1522202176988-66273c2fd55f?auto=format&fit=crop&w=500&q=80';
    const vision = String(req.body.vision || '').trim();
    const mission = String(req.body.mission || '').trim();

    if (!Number.isInteger(number) || number <= 0 || !name || !vision || !mission) {
      return res.status(400).json({ error: 'Nomor urut, nama, visi, dan misi wajib diisi dengan benar.' });
    }

    const db = await getDb();
    const result = await db.run(
      'INSERT INTO candidates (number, name, photo_url, vision, mission) VALUES (?, ?, ?, ?, ?)',
      [number, name, photo_url, vision, mission]
    );
    res.status(201).json({ id: result.lastID, message: 'Kandidat berhasil ditambahkan.' });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Nomor urut kandidat sudah digunakan.' });
    }
    res.status(500).json({ error: 'Gagal menambahkan kandidat.' });
  }
});

app.put('/api/admin/candidates/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const number = Number(req.body.number);
    const name = String(req.body.name || '').trim();
    const photo_url = String(req.body.photo_url || '').trim();
    const vision = String(req.body.vision || '').trim();
    const mission = String(req.body.mission || '').trim();

    if (!Number.isInteger(number) || number <= 0 || !name || !vision || !mission) {
      return res.status(400).json({ error: 'Data kandidat tidak lengkap.' });
    }

    const db = await getDb();
    await db.run(
      'UPDATE candidates SET number = ?, name = ?, photo_url = ?, vision = ?, mission = ? WHERE id = ?',
      [number, name, photo_url, vision, mission, id]
    );
    res.json({ message: 'Data kandidat berhasil diperbarui.' });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Nomor urut kandidat sudah digunakan.' });
    }
    res.status(500).json({ error: 'Gagal mengedit kandidat.' });
  }
});

app.delete('/api/admin/candidates/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const db = await getDb();
    await db.run('DELETE FROM candidates WHERE id = ?', [id]);
    res.json({ message: 'Kandidat berhasil dihapus.' });
  } catch (err) {
    res.status(500).json({ error: 'Gagal menghapus kandidat.' });
  }
});

// Admin: Manage Students
app.get('/api/admin/students', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const db = await getDb();
    const students = await db.all('SELECT id, nis, name, kelas, has_voted, voted_at FROM students ORDER BY nis ASC');
    res.json(students);
  } catch (err) {
    res.status(500).json({ error: 'Gagal memuat data siswa.' });
  }
});

app.post('/api/admin/students', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const nis = String(req.body.nis || '').trim();
    const name = String(req.body.name || '').trim();
    const kelas = String(req.body.kelas || 'XI').trim();

    if (!nis || !name) {
      return res.status(400).json({ error: 'NIS dan Nama siswa wajib diisi.' });
    }

    const db = await getDb();
    await db.run('INSERT INTO students (nis, name, kelas) VALUES (?, ?, ?)', [nis, name, kelas]);
    res.status(201).json({ message: 'Data siswa berhasil ditambahkan.' });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'NIS tersebut sudah terdaftar.' });
    }
    res.status(500).json({ error: 'Gagal menambahkan data siswa.' });
  }
});

app.delete('/api/admin/students/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const db = await getDb();
    await db.run('DELETE FROM students WHERE id = ?', [id]);
    res.json({ message: 'Data siswa berhasil dihapus.' });
  } catch (err) {
    res.status(500).json({ error: 'Gagal menghapus data siswa.' });
  }
});

// Fallback SPA
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

getDb().then(() => {
  app.listen(PORT, () => {
    console.log(`Server VOTING SISWA berjalan di http://localhost:${PORT}`);
  });
}).catch((err) => {
  console.error('Gagal inisialisasi database:', err);
  process.exit(1);
});
