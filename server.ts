import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  fetchCsvFromGoogleDrive,
  importCsvIntoDatabase,
  inferPakejFromKelas,
  parseGoogleDriveCsvUrl,
} from './server/csvParser';
import {
  AdminTokenPayload,
  appendLog,
  buildExamDatasetSummaries,
  buildStudentExamMap,
  buildStudentSlip,
  createBackupFile,
  getAdminStats,
  getBackupFilePath,
  getCustomLogoFile,
  getEffectiveGasWebAppUrl,
  getEnvGasWebAppUrl,
  getExamKey,
  hasCustomDatabaseData,
  hashPassword,
  isFreshSeedDatabase,
  listBackupFiles,
  loadDatabase,
  normalizeIc,
  pullDatabaseFromGas,
  resolveStudentForExam,
  restoreDatabaseFromPayload,
  restoreDummySeedData,
  sanitizeAdminRecord,
  saveDatabase,
  saveUploadedLogo,
  signAdminToken,
  syncDatabaseToGasIfConfigured,
  tryPullDatabaseFromGasOnBoot,
  validateGasWebAppUrl,
  verifyAdminToken,
  verifyPassword,
  writeRollingSafetyBackup,
} from './server/db';
import {
  computeGradeFromScale,
  getGradeScaleForStudent,
  isLowerSecondaryForm,
  isPeralihanClass,
} from './server/seed';
import type {
  CsvDriveLinkConfig,
  FormGradeAnalysisRow,
  FormSubjectGradeGroup,
  SchoolTier,
  StudentRecord,
  SubjectGradeAnalysisRow,
  TierGradeSummary,
} from './src/types';

dotenv.config();

interface AuthenticatedRequest extends Request {
  adminUser?: AdminTokenPayload;
}

function getEnvAdminPassword(): string {
  return (process.env.ADMIN_PASSWORD || '').trim();
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Akses pentadbir memerlukan pengesahan log masuk.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const payload = verifyAdminToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Sesi pentadbir telah tamat atau tidak sah. Sila log masuk semula.' });
    return;
  }
  req.adminUser = payload;
  next();
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '50mb' }));

  // Ensure DB initialized on startup & auto-pull from Google Sheets if configured and DB is fresh seed
  loadDatabase();
  await tryPullDatabaseFromGasOnBoot();

  // ============================================================================
  // PUBLIC ROUTES (No full DB or unmasked PII ever exposed)
  // ============================================================================
  app.get('/api/public/config', (_req, res) => {
    const db = loadDatabase();
    const dummyStudents = db.MURID.filter((m) => m.isDummy);
    const preferredOrder = ['stu-01', 'stu-03', 'stu-07', 'stu-10', 'stu-11', 'stu-12'];
    const orderedDummies = [
      ...preferredOrder
        .map((id) => dummyStudents.find((s) => s.id === id))
        .filter((s): s is StudentRecord => Boolean(s)),
      ...dummyStudents.filter((s) => !preferredOrder.includes(s.id)),
    ];

    const sampleTestRecords: Array<{ ic: string; tahun: string; exam: string; label: string }> = [];
    for (const stu of orderedDummies) {
      if (sampleTestRecords.length >= 6) break;
      const firstRes = db.KEPUTUSAN.find((r) => r.muridId === stu.id);
      if (!firstRes) continue;
      const examLabel =
        firstRes.jenisPeperiksaan === 'PERCUBAAN SPM'
          ? 'Percubaan SPM'
          : firstRes.jenisPeperiksaan;
      sampleTestRecords.push({
        ic: stu.noIc,
        tahun: firstRes.tahun,
        exam: firstRes.jenisPeperiksaan,
        label: `${stu.kelas} · ${examLabel} ${firstRes.tahun}`,
      });
    }

    res.json({
      namaSekolah: db.TETAPAN.namaSekolah,
      alamatSekolah: db.TETAPAN.alamatSekolah,
      logoUrl: db.TETAPAN.logoUrl,
      senaraiTahun: db.TETAPAN.senaraiTahun,
      senaraiPeperiksaan: db.TETAPAN.senaraiPeperiksaan.filter((e) => e.aktif),
      sampleTestRecords,
    });
  });

  app.get('/api/public/logo', (_req, res) => {
    const customLogo = getCustomLogoFile();
    if (customLogo) {
      res.setHeader('Content-Type', customLogo.contentType);
      res.setHeader('Cache-Control', 'no-cache');
      fs.createReadStream(customLogo.filePath).pipe(res);
      return;
    }
    const defaultLogo = path.resolve(
      process.cwd(),
      'public/assets/aistudio/indeSMKTD_without_background_469b5a8a.png'
    );
    if (fs.existsSync(defaultLogo)) {
      res.setHeader('Content-Type', 'image/png');
      fs.createReadStream(defaultLogo).pipe(res);
      return;
    }
    res.status(404).end();
  });

  app.post('/api/public/semak', async (req, res) => {
    const { tahun, jenisPeperiksaan, noIc } = req.body || {};

    if (!tahun || typeof tahun !== 'string') {
      res.status(400).json({ error: 'Sila pilih tahun peperiksaan terlebih dahulu.' });
      return;
    }
    if (!jenisPeperiksaan || typeof jenisPeperiksaan !== 'string') {
      res.status(400).json({ error: 'Sila pilih jenis peperiksaan atau ujian terlebih dahulu.' });
      return;
    }
    if (!noIc || typeof noIc !== 'string') {
      res.status(400).json({ error: 'Sila masukkan nombor kad pengenalan murid.' });
      return;
    }

    const cleanIc = normalizeIc(noIc);
    if (!/^\d{12}$/.test(cleanIc)) {
      res.status(400).json({
        error: 'Format nombor kad pengenalan tidak sah. Sila masukkan 12 digit tanpa sengkang (contoh: 090722080754).',
      });
      return;
    }

    const cleanTahun = tahun.trim();
    const cleanExam = jenisPeperiksaan.trim();
    const db = loadDatabase();

    let student = db.MURID.find((s) => normalizeIc(s.noIc) === cleanIc);
    let slip = student ? buildStudentSlip(db, student, cleanTahun, cleanExam) : null;

    // Auto-sync from linked Google Drive CSV if configured for this year & exam
    const matchingLinks = (db.TETAPAN.csvDriveLinks || []).filter(
      (lnk) =>
        lnk.autoSyncOnCheck &&
        lnk.driveUrl &&
        lnk.tahun === cleanTahun &&
        lnk.jenisPeperiksaan.toUpperCase() === cleanExam.toUpperCase()
    );

    if (matchingLinks.length > 0) {
      const fiveMinsMs = 5 * 60 * 1000;
      const nowMs = Date.now();
      let syncedAny = false;

      for (const lnk of matchingLinks) {
        const lastSyncMs = lnk.lastSyncedAt ? Date.parse(lnk.lastSyncedAt) : 0;
        const isStale = !lastSyncMs || nowMs - lastSyncMs > fiveMinsMs;
        if (!slip || isStale) {
          try {
            const downloaded = await fetchCsvFromGoogleDrive(lnk.driveUrl);
            const summary = importCsvIntoDatabase(db, {
              csvText: downloaded.csvText,
              tahun: lnk.tahun,
              jenisPeperiksaan: lnk.jenisPeperiksaan,
            });
            lnk.lastSyncedAt = new Date().toISOString();
            lnk.lastStatus = 'BERJAYA';
            lnk.lastError = '';
            lnk.studentCount = summary.totalValidStudents;
            syncedAny = true;
          } catch (err: any) {
            lnk.lastStatus = 'RALAT';
            lnk.lastError = err?.message || 'Gagal menyegerak pautan CSV Drive.';
          }
        }
      }

      if (syncedAny) {
        saveDatabase(db);
        student = db.MURID.find((s) => normalizeIc(s.noIc) === cleanIc);
        slip = student ? buildStudentSlip(db, student, cleanTahun, cleanExam) : null;
      }
    }

    if (!student || !slip) {
      res.status(404).json({
        error:
          'Rekod keputusan bagi kombinasi Tahun, Jenis Peperiksaan dan No. Kad Pengenalan tersebut tidak dijumpai. Sila semak semula maklumat anda.',
      });
      return;
    }

    res.json(slip);
  });

  // ============================================================================
  // ADMIN AUTH ROUTES
  // ============================================================================
  app.get('/api/admin/auth/status', (_req, res) => {
    const db = loadDatabase();
    const envPassSet = getEnvAdminPassword() !== '';
    const hasClaimedAdmins = db.PENTADBIR.length > 0;
    res.json({
      needsSetup: !envPassSet && !hasClaimedAdmins,
      envAdminActive: envPassSet,
    });
  });

  app.post('/api/admin/auth/setup', (req, res) => {
    const db = loadDatabase();
    if (getEnvAdminPassword() !== '' || db.PENTADBIR.length > 0) {
      res.status(403).json({
        error: 'Akaun pentadbir utama telah ditetapkan. Sila gunakan borang log masuk.',
      });
      return;
    }

    const { username, nama, emel, password } = req.body || {};
    if (
      !username ||
      typeof username !== 'string' ||
      !nama ||
      typeof nama !== 'string' ||
      !password ||
      typeof password !== 'string' ||
      password.length < 8
    ) {
      res.status(400).json({
        error: 'Sila lengkapkan nama pengguna, nama penuh dan kata laluan minimum 8 aksara.',
      });
      return;
    }

    const { hash, salt } = hashPassword(password);
    const newAdmin = {
      id: `adm-${Date.now()}`,
      username: username.trim().toLowerCase(),
      nama: nama.trim(),
      emel: typeof emel === 'string' ? emel.trim() : '',
      peranan: 'SUPER_ADMIN' as const,
      passwordHash: hash,
      passwordSalt: salt,
      createdAt: new Date().toISOString(),
    };

    db.PENTADBIR.push(newAdmin);
    appendLog(db, newAdmin.nama, 'TUNTUT AKAUN PENTADBIR', `Akaun pentadbir utama (${newAdmin.username}) didaftarkan.`);
    saveDatabase(db);

    const token = signAdminToken({
      id: newAdmin.id,
      username: newAdmin.username,
      nama: newAdmin.nama,
      peranan: newAdmin.peranan,
    });

    res.json({
      token,
      admin: sanitizeAdminRecord(newAdmin),
    });
  });

  app.post('/api/admin/auth/login', (req, res) => {
    const { username, password } = req.body || {};
    if (!username || typeof username !== 'string' || !password || typeof password !== 'string') {
      res.status(400).json({ error: 'Sila masukkan nama pengguna dan kata laluan.' });
      return;
    }

    const db = loadDatabase();
    const cleanUser = username.trim().toLowerCase();
    const envPass = getEnvAdminPassword();

    // If ADMIN_PASSWORD env var is set, it authorizes login for 'admin' or matching account
    if (envPass !== '') {
      const a = Buffer.from(password, 'utf-8');
      const b = Buffer.from(envPass, 'utf-8');
      const matchesEnv = a.length === b.length && crypto.timingSafeEqual(a, b);
      if (matchesEnv && (cleanUser === 'admin' || cleanUser === 'pentadbir')) {
        const token = signAdminToken({
          id: 'adm-env',
          username: cleanUser,
          nama: 'Pentadbir Sistem',
          peranan: 'SUPER_ADMIN',
        });
        appendLog(db, 'Pentadbir Sistem', 'LOG MASUK', 'Log masuk pentadbir berjaya melalui konfigurasi persekitaran.');
        saveDatabase(db);
        res.json({
          token,
          admin: {
            id: 'adm-env',
            username: cleanUser,
            nama: 'Pentadbir Sistem',
            emel: '',
            peranan: 'SUPER_ADMIN',
            createdAt: new Date().toISOString(),
          },
        });
        return;
      }
    }

    const foundAdmin = db.PENTADBIR.find(
      (u) => u.username.toLowerCase() === cleanUser || (u.emel && u.emel.toLowerCase() === cleanUser)
    );
    if (!foundAdmin || !verifyPassword(password, foundAdmin.passwordHash, foundAdmin.passwordSalt)) {
      res.status(401).json({ error: 'Nama pengguna atau kata laluan tidak sah.' });
      return;
    }

    appendLog(db, foundAdmin.nama, 'LOG MASUK', `Log masuk pentadbir (${foundAdmin.username}) berjaya.`);
    saveDatabase(db);

    const token = signAdminToken({
      id: foundAdmin.id,
      username: foundAdmin.username,
      nama: foundAdmin.nama,
      peranan: foundAdmin.peranan,
    });

    res.json({
      token,
      admin: sanitizeAdminRecord(foundAdmin),
    });
  });

  // ============================================================================
  // PROTECTED ADMIN ROUTES
  // ============================================================================
  app.get('/api/admin/dashboard', requireAdmin, (_req: AuthenticatedRequest, res) => {
    const db = loadDatabase();
    res.json({
      stats: getAdminStats(db),
      students: db.MURID,
      studentExams: buildStudentExamMap(db),
      examDatasetSummaries: buildExamDatasetSummaries(db),
      subjects: db.SUBJEK,
      settings: db.TETAPAN,
      admins: db.PENTADBIR.map(sanitizeAdminRecord),
      logs: db.LOG_AKTIVITI.slice(0, 100),
      backups: listBackupFiles(),
      persistenceStatus: {
        hasCustomData: hasCustomDatabaseData(db),
        isFreshSeedReset: isFreshSeedDatabase(db),
        hasGasConnected: Boolean(getEffectiveGasWebAppUrl(db)),
        gasConfiguredFromEnv: Boolean(getEnvGasWebAppUrl()),
      },
    });
  });

  // Students CRUD
  app.post('/api/admin/students', requireAdmin, (req: AuthenticatedRequest, res) => {
    const { idMurid, nama, noIc, tingkatan, kelas, pakej, guruKelas, kelasTahunDepan, emelDelima, isDummy } = req.body || {};
    const cleanIc = normalizeIc(String(noIc || ''));
    if (!nama || !/^\d{12}$/.test(cleanIc) || !tingkatan || !kelas) {
      res.status(400).json({ error: 'Sila lengkapkan Nama, No. Kad Pengenalan (12 digit), Tingkatan dan Kelas.' });
      return;
    }

    const db = loadDatabase();
    if (db.MURID.some((m) => normalizeIc(m.noIc) === cleanIc)) {
      res.status(409).json({ error: 'No. Kad Pengenalan murid tersebut telah wujud dalam pangkalan data.' });
      return;
    }

    const cleanKelas = String(kelas).trim().toUpperCase();
    const resolvedTingkatan = isPeralihanClass(cleanKelas) ? 'Peralihan' : String(tingkatan).trim();
    const newStudent: StudentRecord = {
      id: `stu-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      idMurid: String(idMurid || `STD-${Date.now().toString().slice(-6)}`).trim(),
      nama: String(nama).trim().toUpperCase(),
      noIc: cleanIc,
      tingkatan: resolvedTingkatan,
      kelas: cleanKelas,
      pakej: String(pakej || inferPakejFromKelas(cleanKelas)).trim(),
      guruKelas: guruKelas ? String(guruKelas).trim() : '',
      kelasTahunDepan: kelasTahunDepan ? String(kelasTahunDepan).trim().toUpperCase() : '',
      emelDelima: emelDelima ? String(emelDelima).trim() : '',
      isDummy: Boolean(isDummy),
    };

    db.MURID.push(newStudent);
    appendLog(db, req.adminUser!.nama, 'TAMBAH MURID', `Menambah rekod murid ${newStudent.nama} (${newStudent.kelas}).`);
    saveDatabase(db);
    void syncDatabaseToGasIfConfigured(db);
    res.status(201).json({ student: newStudent });
  });

  app.put('/api/admin/students/:id', requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = loadDatabase();
    const idx = db.MURID.findIndex((m) => m.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Rekod murid tidak dijumpai.' });
      return;
    }

    const { idMurid, nama, noIc, tingkatan, kelas, pakej, guruKelas, kelasTahunDepan, emelDelima, isDummy } = req.body || {};
    const cleanIc = normalizeIc(String(noIc || db.MURID[idx].noIc));
    if (!/^\d{12}$/.test(cleanIc)) {
      res.status(400).json({ error: 'Format No. Kad Pengenalan mestilah 12 digit.' });
      return;
    }

    const duplicateIc = db.MURID.find((m, i) => i !== idx && normalizeIc(m.noIc) === cleanIc);
    if (duplicateIc) {
      res.status(409).json({ error: 'No. Kad Pengenalan tersebut telah digunakan oleh murid lain.' });
      return;
    }

    const nextKelas = kelas !== undefined ? String(kelas).trim().toUpperCase() : db.MURID[idx].kelas;
    const rawNextTingkatan =
      tingkatan !== undefined ? String(tingkatan).trim() : db.MURID[idx].tingkatan;
    const updated: StudentRecord = {
      ...db.MURID[idx],
      idMurid: idMurid !== undefined ? String(idMurid).trim() : db.MURID[idx].idMurid,
      nama: nama !== undefined ? String(nama).trim().toUpperCase() : db.MURID[idx].nama,
      noIc: cleanIc,
      tingkatan: isPeralihanClass(nextKelas) ? 'Peralihan' : rawNextTingkatan,
      kelas: nextKelas,
      pakej: pakej !== undefined ? String(pakej).trim() : db.MURID[idx].pakej,
      guruKelas: guruKelas !== undefined ? String(guruKelas).trim() : db.MURID[idx].guruKelas,
      kelasTahunDepan:
        kelasTahunDepan !== undefined
          ? String(kelasTahunDepan).trim().toUpperCase()
          : db.MURID[idx].kelasTahunDepan,
      emelDelima: emelDelima !== undefined ? String(emelDelima).trim() : db.MURID[idx].emelDelima,
      isDummy: isDummy !== undefined ? Boolean(isDummy) : db.MURID[idx].isDummy,
    };

    db.MURID[idx] = updated;
    appendLog(db, req.adminUser!.nama, 'KEMAS KINI MURID', `Mengemas kini maklumat ${updated.nama} (${updated.kelas}).`);
    saveDatabase(db);
    void syncDatabaseToGasIfConfigured(db);
    res.json({ student: updated });
  });

  app.delete('/api/admin/students/:id', requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = loadDatabase();
    const target = db.MURID.find((m) => m.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Rekod murid tidak dijumpai.' });
      return;
    }
    const beforeRes = db.KEPUTUSAN.length;
    db.MURID = db.MURID.filter((m) => m.id !== req.params.id);
    db.KEPUTUSAN = db.KEPUTUSAN.filter((r) => r.muridId !== req.params.id);
    const removedRes = beforeRes - db.KEPUTUSAN.length;

    appendLog(
      db,
      req.adminUser!.nama,
      'PADAM MURID',
      `Memadam rekod ${target.nama} berserta ${removedRes} rekod keputusan berkaitan.`
    );
    saveDatabase(db);
    void syncDatabaseToGasIfConfigured(db);
    res.json({ success: true, removedResults: removedRes });
  });

  app.post('/api/admin/students/bulk-delete', requireAdmin, (req: AuthenticatedRequest, res) => {
    const { studentIds } = req.body || {};
    if (!Array.isArray(studentIds) || studentIds.length === 0) {
      res.status(400).json({ error: 'Sila tandakan sekurang-kurangnya seorang murid untuk dipadam.' });
      return;
    }

    const idSet = new Set(
      studentIds
        .filter((id): id is string => typeof id === 'string' && id.trim() !== '')
        .map((id) => id.trim())
    );
    if (idSet.size === 0) {
      res.status(400).json({ error: 'Senarai ID murid yang dipilih tidak sah.' });
      return;
    }

    const db = loadDatabase();
    const beforeStu = db.MURID.length;
    const beforeRes = db.KEPUTUSAN.length;
    db.MURID = db.MURID.filter((m) => !idSet.has(m.id));
    db.KEPUTUSAN = db.KEPUTUSAN.filter((r) => !idSet.has(r.muridId));
    const removedStudents = beforeStu - db.MURID.length;
    const removedResults = beforeRes - db.KEPUTUSAN.length;

    if (removedStudents === 0) {
      res.status(404).json({ error: 'Tiada rekod murid yang sepadan ditemui untuk dipadam.' });
      return;
    }

    appendLog(
      db,
      req.adminUser!.nama,
      'PADAM MURID PUKAL',
      `Memadam ${removedStudents} rekod murid bertanda berserta ${removedResults} rekod keputusan berkaitan.`
    );
    saveDatabase(db);
    void syncDatabaseToGasIfConfigured(db);
    res.json({ success: true, removedStudents, removedResults });
  });

  app.post('/api/admin/students/restore-dummy', requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = loadDatabase();
    const summary = restoreDummySeedData(db);
    appendLog(
      db,
      req.adminUser!.nama,
      'PULIH DATA UJIAN',
      `Memulihkan ${summary.restoredStudents} murid ujian dan ${summary.restoredResults} rekod markah ujian (dummy).`
    );
    saveDatabase(db);
    res.json({ success: true, ...summary });
  });

  // Admin view slip for any student
  app.get('/api/admin/students/:id/slip', requireAdmin, (req: AuthenticatedRequest, res) => {
    const { tahun, jenisPeperiksaan, autoFallback } = req.query;
    const db = loadDatabase();
    const student = db.MURID.find((m) => m.id === req.params.id);
    if (!student) {
      res.status(404).json({ error: 'Murid tidak dijumpai.' });
      return;
    }

    let useTahun = typeof tahun === 'string' && tahun ? tahun : db.TETAPAN.senaraiTahun[0] || '2026';
    let useExam =
      typeof jenisPeperiksaan === 'string' && jenisPeperiksaan
        ? jenisPeperiksaan
        : db.TETAPAN.senaraiPeperiksaan[0]?.kod || 'PERCUBAAN SPM';

    let slip = buildStudentSlip(db, student, useTahun, useExam);
    if (!slip && autoFallback === '1') {
      const firstResult = db.KEPUTUSAN.find((r) => r.muridId === student.id);
      if (firstResult) {
        useTahun = firstResult.tahun;
        useExam = firstResult.jenisPeperiksaan;
        slip = buildStudentSlip(db, student, useTahun, useExam);
      }
    }

    if (!slip) {
      res.status(404).json({ error: `Tiada rekod keputusan bagi ${student.nama} untuk ${useExam} (${useTahun}).` });
      return;
    }
    res.json(slip);
  });

  // Results querying & CRUD
  app.get('/api/admin/results', requireAdmin, (req: AuthenticatedRequest, res) => {
    const { muridId, tahun, jenisPeperiksaan, kelas } = req.query;
    const db = loadDatabase();
    let list = db.KEPUTUSAN;

    if (typeof muridId === 'string' && muridId) {
      list = list.filter((r) => r.muridId === muridId);
    }
    if (typeof tahun === 'string' && tahun) {
      list = list.filter((r) => r.tahun === tahun);
    }
    if (typeof jenisPeperiksaan === 'string' && jenisPeperiksaan) {
      list = list.filter((r) => r.jenisPeperiksaan.toUpperCase() === jenisPeperiksaan.toUpperCase());
    }
    if (typeof kelas === 'string' && kelas) {
      const targetTahun = typeof tahun === 'string' && tahun ? tahun : '';
      const targetExam = typeof jenisPeperiksaan === 'string' && jenisPeperiksaan ? jenisPeperiksaan : '';
      const studentIdsInClass = new Set(
        db.MURID.filter((m) => {
          if (targetTahun && targetExam) {
            return resolveStudentForExam(db, m, targetTahun, targetExam).kelas === kelas;
          }
          if (m.kelas === kelas) return true;
          return Object.values(m.examProfiles || {}).some((p) => p.kelas === kelas);
        }).map((m) => m.id)
      );
      list = list.filter((r) => studentIdsInClass.has(r.muridId) || (r.kelas && r.kelas === kelas));
    }

    res.json({ results: list });
  });

  app.post('/api/admin/results/upsert', requireAdmin, (req: AuthenticatedRequest, res) => {
    const {
      muridId,
      tahun,
      jenisPeperiksaan,
      entries,
      ulasanGuru,
      kehadiran,
      jumlahHariTidakHadir,
      kedudukanKelas,
      kedudukanTingkatan,
      kelasTahunDepan,
    } = req.body || {};
    if (!muridId || !tahun || !jenisPeperiksaan || !Array.isArray(entries)) {
      res.status(400).json({ error: 'Data keputusan tidak lengkap.' });
      return;
    }

    const db = loadDatabase();
    const student = db.MURID.find((m) => m.id === muridId);
    if (!student) {
      res.status(404).json({ error: 'Murid tidak dijumpai.' });
      return;
    }

    const cleanTahun = String(tahun).trim();
    const cleanExam = String(jenisPeperiksaan).trim().toUpperCase();
    const examKey = getExamKey(cleanTahun, cleanExam);
    const examStudent = resolveStudentForExam(db, student, cleanTahun, cleanExam);
    const normalizedNextYearClass =
      kelasTahunDepan !== undefined ? String(kelasTahunDepan).trim().toUpperCase() : undefined;
    if (normalizedNextYearClass !== undefined) {
      student.kelasTahunDepan = normalizedNextYearClass;
    }

    const subjectMap = new Map(db.SUBJEK.map((s) => [s.kod, s.nama]));
    const now = new Date().toISOString();

    if (!student.examProfiles) {
      student.examProfiles = {};
    }
    const prevProfile = student.examProfiles[examKey];
    student.examProfiles[examKey] = {
      tahun: cleanTahun,
      jenisPeperiksaan: cleanExam,
      idMurid: prevProfile?.idMurid || examStudent.idMurid,
      nama: prevProfile?.nama || examStudent.nama,
      tingkatan: examStudent.tingkatan,
      kelas: examStudent.kelas,
      pakej: examStudent.pakej,
      emelDelima: examStudent.emelDelima,
      guruKelas: examStudent.guruKelas,
      kelasTahunDepan:
        normalizedNextYearClass !== undefined ? normalizedNextYearClass : examStudent.kelasTahunDepan,
      kedudukanKelas: kedudukanKelas !== undefined ? String(kedudukanKelas) : prevProfile?.kedudukanKelas || '',
      kedudukanTingkatan:
        kedudukanTingkatan !== undefined ? String(kedudukanTingkatan) : prevProfile?.kedudukanTingkatan || '',
      kehadiran: kehadiran !== undefined ? String(kehadiran) : prevProfile?.kehadiran || '',
      jumlahHariTidakHadir:
        jumlahHariTidakHadir !== undefined ? String(jumlahHariTidakHadir) : prevProfile?.jumlahHariTidakHadir || '',
      ulasanGuru: ulasanGuru !== undefined ? String(ulasanGuru) : prevProfile?.ulasanGuru || '',
      updatedAt: now,
    };

    // Replace existing subject entries for this student + year + exam that are included, or update all passed entries
    const incomingCodes = new Set<string>();
    let updatedCount = 0;

    for (const item of entries) {
      const kod = String(item.subjekKod || '').trim().toUpperCase();
      if (!kod) continue;
      incomingCodes.add(kod);

      let markah: number | 'TH' = 'TH';
      if (item.markah !== 'TH' && String(item.markah).toUpperCase() !== 'TH') {
        const num = Number(item.markah);
        if (Number.isNaN(num) || num < 0 || num > 100) {
          res.status(400).json({ error: `Markah tidak sah untuk ${kod}. Mesti di antara 0 hingga 100 atau TH.` });
          return;
        }
        markah = Math.round(num);
      }

      const activeScale = getGradeScaleForStudent(examStudent.tingkatan, db.TETAPAN, examStudent.kelas);
      const gred =
        item.gred && String(item.gred).trim() !== ''
          ? String(item.gred).trim().toUpperCase()
          : computeGradeFromScale(markah, activeScale);

      const existingIdx = db.KEPUTUSAN.findIndex(
        (r) =>
          r.muridId === muridId &&
          r.tahun === cleanTahun &&
          r.jenisPeperiksaan.toUpperCase() === cleanExam &&
          r.subjekKod === kod
      );

      if (existingIdx !== -1) {
        db.KEPUTUSAN[existingIdx] = {
          ...db.KEPUTUSAN[existingIdx],
          idMurid: examStudent.idMurid,
          namaMurid: examStudent.nama,
          tingkatan: examStudent.tingkatan,
          kelas: examStudent.kelas,
          pakej: examStudent.pakej,
          emelDelima: examStudent.emelDelima,
          guruKelas: examStudent.guruKelas,
          markah,
          gred,
          ulasanGuru: ulasanGuru !== undefined ? String(ulasanGuru) : db.KEPUTUSAN[existingIdx].ulasanGuru,
          kehadiran: kehadiran !== undefined ? String(kehadiran) : db.KEPUTUSAN[existingIdx].kehadiran,
          jumlahHariTidakHadir:
            jumlahHariTidakHadir !== undefined
              ? String(jumlahHariTidakHadir)
              : db.KEPUTUSAN[existingIdx].jumlahHariTidakHadir,
          kedudukanKelas:
            kedudukanKelas !== undefined ? String(kedudukanKelas) : db.KEPUTUSAN[existingIdx].kedudukanKelas,
          kedudukanTingkatan:
            kedudukanTingkatan !== undefined
              ? String(kedudukanTingkatan)
              : db.KEPUTUSAN[existingIdx].kedudukanTingkatan,
          kelasTahunDepan:
            normalizedNextYearClass !== undefined
              ? normalizedNextYearClass
              : db.KEPUTUSAN[existingIdx].kelasTahunDepan,
          updatedAt: now,
        };
      } else {
        db.KEPUTUSAN.push({
          id: `res-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
          muridId,
          tahun: cleanTahun,
          jenisPeperiksaan: cleanExam,
          subjekKod: kod,
          subjekNama: subjectMap.get(kod) || kod,
          markah,
          gred,
          idMurid: examStudent.idMurid,
          namaMurid: examStudent.nama,
          tingkatan: examStudent.tingkatan,
          kelas: examStudent.kelas,
          pakej: examStudent.pakej,
          emelDelima: examStudent.emelDelima,
          guruKelas: examStudent.guruKelas,
          ulasanGuru: ulasanGuru ? String(ulasanGuru) : '',
          kehadiran: kehadiran ? String(kehadiran) : '',
          jumlahHariTidakHadir: jumlahHariTidakHadir !== undefined ? String(jumlahHariTidakHadir) : '',
          kedudukanKelas: kedudukanKelas ? String(kedudukanKelas) : '',
          kedudukanTingkatan: kedudukanTingkatan ? String(kedudukanTingkatan) : '',
          kelasTahunDepan: normalizedNextYearClass || '',
          updatedAt: now,
        });
      }
      updatedCount++;
    }

    // If replaceMode is true, remove subjects not in incomingCodes for this student/year/exam
    if (req.body.replaceMode) {
      db.KEPUTUSAN = db.KEPUTUSAN.filter(
        (r) =>
          !(
            r.muridId === muridId &&
            r.tahun === cleanTahun &&
            r.jenisPeperiksaan.toUpperCase() === cleanExam &&
            !incomingCodes.has(r.subjekKod)
          )
      );
    }

    appendLog(
      db,
      req.adminUser!.nama,
      'KEMAS KINI KEPUTUSAN',
      `Mengemas kini ${updatedCount} rekod mata pelajaran untuk ${examStudent.nama} (${cleanExam} ${cleanTahun}).`
    );
    saveDatabase(db);
    void syncDatabaseToGasIfConfigured(db);

    res.json({ success: true, updatedCount });
  });

  app.post('/api/admin/results/bulk', requireAdmin, (req: AuthenticatedRequest, res) => {
    const { tahun, jenisPeperiksaan, subjekKod, rows } = req.body || {};
    if (!tahun || !jenisPeperiksaan || !subjekKod || !Array.isArray(rows)) {
      res.status(400).json({ error: 'Sila lengkapkan Tahun, Peperiksaan, Subjek dan senarai markah.' });
      return;
    }

    const db = loadDatabase();
    const subject = db.SUBJEK.find((s) => s.kod === String(subjekKod).toUpperCase());
    if (!subject) {
      res.status(404).json({ error: 'Kod mata pelajaran tidak sah.' });
      return;
    }

    const cleanTahun = String(tahun).trim();
    const cleanExam = String(jenisPeperiksaan).trim().toUpperCase();
    const examKey = getExamKey(cleanTahun, cleanExam);
    const now = new Date().toISOString();
    let count = 0;

    for (const row of rows) {
      const muridId = String(row.muridId || '');
      if (!muridId) continue;
      if (row.markah === '' || row.markah === null || row.markah === undefined) continue;

      let markah: number | 'TH' = 'TH';
      if (String(row.markah).toUpperCase() !== 'TH') {
        const num = Number(row.markah);
        if (Number.isNaN(num) || num < 0 || num > 100) continue;
        markah = Math.round(num);
      }

      const stu = db.MURID.find((m) => m.id === muridId);
      const examStu = stu ? resolveStudentForExam(db, stu, cleanTahun, cleanExam) : undefined;
      if (stu && examStu) {
        if (!stu.examProfiles) stu.examProfiles = {};
        if (!stu.examProfiles[examKey]) {
          stu.examProfiles[examKey] = {
            tahun: cleanTahun,
            jenisPeperiksaan: cleanExam,
            idMurid: examStu.idMurid,
            nama: examStu.nama,
            tingkatan: examStu.tingkatan,
            kelas: examStu.kelas,
            pakej: examStu.pakej,
            emelDelima: examStu.emelDelima,
            guruKelas: examStu.guruKelas,
            kelasTahunDepan: examStu.kelasTahunDepan,
            updatedAt: now,
          };
        } else {
          stu.examProfiles[examKey].updatedAt = now;
        }
      }

      const activeScale = getGradeScaleForStudent(examStu?.tingkatan, db.TETAPAN, examStu?.kelas);
      const gred =
        row.gred && String(row.gred).trim() !== ''
          ? String(row.gred).trim().toUpperCase()
          : computeGradeFromScale(markah, activeScale);

      const idx = db.KEPUTUSAN.findIndex(
        (r) =>
          r.muridId === muridId &&
          r.tahun === cleanTahun &&
          r.jenisPeperiksaan.toUpperCase() === cleanExam &&
          r.subjekKod === subject.kod
      );

      if (idx !== -1) {
        db.KEPUTUSAN[idx] = {
          ...db.KEPUTUSAN[idx],
          idMurid: examStu?.idMurid ?? db.KEPUTUSAN[idx].idMurid,
          namaMurid: examStu?.nama ?? db.KEPUTUSAN[idx].namaMurid,
          tingkatan: examStu?.tingkatan ?? db.KEPUTUSAN[idx].tingkatan,
          kelas: examStu?.kelas ?? db.KEPUTUSAN[idx].kelas,
          pakej: examStu?.pakej ?? db.KEPUTUSAN[idx].pakej,
          emelDelima: examStu?.emelDelima ?? db.KEPUTUSAN[idx].emelDelima,
          guruKelas: examStu?.guruKelas ?? db.KEPUTUSAN[idx].guruKelas,
          markah,
          gred,
          updatedAt: now,
        };
      } else {
        db.KEPUTUSAN.push({
          id: `res-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
          muridId,
          tahun: cleanTahun,
          jenisPeperiksaan: cleanExam,
          subjekKod: subject.kod,
          subjekNama: subject.nama,
          markah,
          gred,
          idMurid: examStu?.idMurid,
          namaMurid: examStu?.nama,
          tingkatan: examStu?.tingkatan,
          kelas: examStu?.kelas,
          pakej: examStu?.pakej,
          emelDelima: examStu?.emelDelima,
          guruKelas: examStu?.guruKelas,
          updatedAt: now,
        });
      }
      count++;
    }

    appendLog(
      db,
      req.adminUser!.nama,
      'KEMAS KINI BERKUMPULAN',
      `Mengemas kini markah ${subject.nama} (${jenisPeperiksaan} ${tahun}) untuk ${count} murid.`
    );
    saveDatabase(db);
    void syncDatabaseToGasIfConfigured(db);
    res.json({ success: true, count });
  });

  app.delete('/api/admin/results/:id', requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = loadDatabase();
    const target = db.KEPUTUSAN.find((r) => r.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Rekod keputusan tidak dijumpai.' });
      return;
    }
    db.KEPUTUSAN = db.KEPUTUSAN.filter((r) => r.id !== req.params.id);
    appendLog(
      db,
      req.adminUser!.nama,
      'PADAM KEPUTUSAN',
      `Memadam markah ${target.subjekNama} (${target.jenisPeperiksaan} ${target.tahun}).`
    );
    saveDatabase(db);
    void syncDatabaseToGasIfConfigured(db);
    res.json({ success: true });
  });

  // CSV Import supporting school RESULT_UASA_DAN_PAT format & standard format
  app.post('/api/admin/import-csv', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const { csvText, tahun, jenisPeperiksaan, markAsDummy } = req.body || {};
    if (!csvText || typeof csvText !== 'string' || !tahun || !jenisPeperiksaan) {
      res.status(400).json({ error: 'Sila pilih fail CSV, Tahun dan Jenis Peperiksaan.' });
      return;
    }

    const db = loadDatabase();
    try {
      const summary = importCsvIntoDatabase(db, {
        csvText,
        tahun: String(tahun).trim(),
        jenisPeperiksaan: String(jenisPeperiksaan).trim(),
        markAsDummy: markAsDummy !== undefined ? Boolean(markAsDummy) : undefined,
      });

      appendLog(
        db,
        req.adminUser!.nama,
        'IMPORT DATA CSV',
        `Mengimport ${summary.importedStudents} murid baharu, mengemas kini ${summary.updatedStudents} murid dan ${summary.importedResults} rekod markah (${jenisPeperiksaan} ${tahun}).`
      );
      saveDatabase(db);
      writeRollingSafetyBackup(db);

      const gasSync = await syncDatabaseToGasIfConfigured(db);
      if (gasSync.ok) {
        appendLog(
          db,
          req.adminUser!.nama,
          'AUTO-SEGERAK GOOGLE SHEETS',
          `Data CSV (${jenisPeperiksaan} ${tahun}) berjaya disegerakkan secara automatik ke Google Sheets.`
        );
        saveDatabase(db);
      }

      res.json({
        success: true,
        ...summary,
        gasSync,
      });
    } catch (err: any) {
      console.error('Ralat import CSV:', err?.message || err);
      res.status(400).json({ error: err?.message || 'Gagal memproses fail CSV.' });
    }
  });

  // Google Drive CSV Link Management & Instant Sync + Slip Ready Listing
  app.get('/api/admin/csv-links', requireAdmin, (_req: AuthenticatedRequest, res) => {
    const db = loadDatabase();
    res.json({ links: db.TETAPAN.csvDriveLinks || [] });
  });

  app.post('/api/admin/csv-links', requireAdmin, (req: AuthenticatedRequest, res) => {
    const { id, tahun, jenisPeperiksaan, label, driveUrl, autoSyncOnCheck } = req.body || {};
    if (!tahun || !jenisPeperiksaan || !driveUrl) {
      res.status(400).json({ error: 'Sila lengkapkan Tahun, Jenis Peperiksaan dan Pautan Fail CSV Google Drive.' });
      return;
    }

    const parsed = parseGoogleDriveCsvUrl(String(driveUrl));
    if (parsed.error) {
      res.status(400).json({ error: parsed.error });
      return;
    }

    const db = loadDatabase();
    if (!Array.isArray(db.TETAPAN.csvDriveLinks)) {
      db.TETAPAN.csvDriveLinks = [];
    }

    const cleanTahun = String(tahun).trim();
    const cleanExam = String(jenisPeperiksaan).trim().toUpperCase();
    const cleanLabel = String(label || `CSV ${cleanExam} ${cleanTahun}`).trim();

    let existing = id ? db.TETAPAN.csvDriveLinks.find((l) => l.id === id) : undefined;
    if (existing) {
      existing.tahun = cleanTahun;
      existing.jenisPeperiksaan = cleanExam;
      existing.label = cleanLabel;
      existing.driveUrl = String(driveUrl).trim();
      existing.fileId = parsed.fileId || undefined;
      existing.autoSyncOnCheck = Boolean(autoSyncOnCheck ?? true);
    } else {
      existing = {
        id: `csvlnk-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
        tahun: cleanTahun,
        jenisPeperiksaan: cleanExam,
        label: cleanLabel,
        driveUrl: String(driveUrl).trim(),
        fileId: parsed.fileId || undefined,
        autoSyncOnCheck: Boolean(autoSyncOnCheck ?? true),
        lastStatus: 'MENUNGGU SEGERAKAN',
      };
      db.TETAPAN.csvDriveLinks.unshift(existing);
    }

    appendLog(
      db,
      req.adminUser!.nama,
      'PAUTAN CSV DRIVE',
      `Menyimpan pautan CSV Google Drive "${existing.label}" untuk ${existing.jenisPeperiksaan} ${existing.tahun}.`
    );
    saveDatabase(db);
    res.json({ success: true, link: existing, links: db.TETAPAN.csvDriveLinks });
  });

  app.delete('/api/admin/csv-links/:id', requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = loadDatabase();
    const links = db.TETAPAN.csvDriveLinks || [];
    const target = links.find((l) => l.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Pautan CSV Google Drive tidak dijumpai.' });
      return;
    }
    db.TETAPAN.csvDriveLinks = links.filter((l) => l.id !== req.params.id);
    appendLog(
      db,
      req.adminUser!.nama,
      'PADAM PAUTAN CSV',
      `Memadam pautan CSV Google Drive "${target.label}".`
    );
    saveDatabase(db);
    res.json({ success: true, links: db.TETAPAN.csvDriveLinks });
  });

  app.post('/api/admin/csv-links/sync-url', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const {
      linkId,
      driveUrl,
      source,
      tahun,
      jenisPeperiksaan,
      label,
      autoSyncOnCheck,
      saveLink,
      markAsDummy,
    } = req.body || {};

    const db = loadDatabase();
    if (!Array.isArray(db.TETAPAN.csvDriveLinks)) {
      db.TETAPAN.csvDriveLinks = [];
    }

    let existingLink: CsvDriveLinkConfig | undefined = linkId
      ? db.TETAPAN.csvDriveLinks.find((l) => l.id === linkId)
      : undefined;

    const targetTahun = String(tahun || existingLink?.tahun || '').trim();
    const targetExam = String(jenisPeperiksaan || existingLink?.jenisPeperiksaan || '')
      .trim()
      .toUpperCase();

    if (!targetTahun || !targetExam) {
      res.status(400).json({ error: 'Sila pilih Tahun dan Jenis Peperiksaan terlebih dahulu.' });
      return;
    }

    let csvText = '';
    let resolvedFileId: string | undefined;
    let sourceLabel = '';

    try {
      if (source === 'attached_sample') {
        const samplePath = path.resolve(
          process.cwd(),
          'public/assets/aistudio/RESULT_UASA_DAN_PAT_2026_e3c09cb8.csv'
        );
        if (!fs.existsSync(samplePath)) {
          res.status(404).json({ error: 'Fail CSV rasmi sekolah tidak ditemui di pelayan.' });
          return;
        }
        csvText = fs.readFileSync(samplePath, 'utf-8');
        sourceLabel = 'RESULT_UASA_DAN_PAT_2026_e3c09cb8.csv';
      } else {
        const targetUrl = String(driveUrl || existingLink?.driveUrl || '').trim();
        if (!targetUrl) {
          res.status(400).json({ error: 'Sila masukkan pautan atau ID fail CSV Google Drive.' });
          return;
        }
        const downloaded = await fetchCsvFromGoogleDrive(targetUrl);
        csvText = downloaded.csvText;
        resolvedFileId = downloaded.fileId || undefined;
        sourceLabel = String(label || existingLink?.label || `CSV Drive (${targetExam} ${targetTahun})`).trim();

        if (existingLink) {
          existingLink.driveUrl = targetUrl;
          existingLink.fileId = resolvedFileId;
          existingLink.tahun = targetTahun;
          existingLink.jenisPeperiksaan = targetExam;
          existingLink.label = sourceLabel;
          if (autoSyncOnCheck !== undefined) {
            existingLink.autoSyncOnCheck = Boolean(autoSyncOnCheck);
          }
        } else if (saveLink !== false) {
          existingLink = {
            id: `csvlnk-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
            tahun: targetTahun,
            jenisPeperiksaan: targetExam,
            label: sourceLabel,
            driveUrl: targetUrl,
            fileId: resolvedFileId,
            autoSyncOnCheck: Boolean(autoSyncOnCheck ?? true),
          };
          db.TETAPAN.csvDriveLinks.unshift(existingLink);
        }
      }

      const summary = importCsvIntoDatabase(db, {
        csvText,
        tahun: targetTahun,
        jenisPeperiksaan: targetExam,
        markAsDummy: markAsDummy !== undefined ? Boolean(markAsDummy) : undefined,
      });

      if (existingLink) {
        existingLink.lastSyncedAt = new Date().toISOString();
        existingLink.lastStatus = 'BERJAYA';
        existingLink.lastError = '';
        existingLink.studentCount = summary.totalValidStudents;
      }

      appendLog(
        db,
        req.adminUser!.nama,
        'SEGERAK CSV DRIVE',
        `Menyegerak ${summary.totalValidStudents} murid (${summary.importedResults} markah) daripada "${sourceLabel}" untuk ${targetExam} ${targetTahun}.`
      );
      saveDatabase(db);
      writeRollingSafetyBackup(db);

      const gasSync = await syncDatabaseToGasIfConfigured(db);

      res.json({
        success: true,
        ...summary,
        link: existingLink || null,
        links: db.TETAPAN.csvDriveLinks,
        gasSync,
      });
    } catch (err: any) {
      if (existingLink) {
        existingLink.lastStatus = 'RALAT';
        existingLink.lastError = err?.message || 'Ralat penyegerakan CSV.';
        saveDatabase(db);
      }
      res.status(400).json({ error: err?.message || 'Gagal menyegerakkan fail CSV Google Drive.' });
    }
  });

  // List students who have slips ready for a given Year + Exam (for instant slip/PDF generation)
  app.get('/api/admin/slips/by-exam', requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = loadDatabase();
    const tahun = String(req.query.tahun || db.TETAPAN.senaraiTahun[0] || '2026').trim();
    const jenisPeperiksaan = String(
      req.query.jenisPeperiksaan || db.TETAPAN.senaraiPeperiksaan[0]?.kod || 'PERCUBAAN SPM'
    )
      .trim()
      .toUpperCase();
    const kelasFilter = String(req.query.kelas || '').trim().toUpperCase();
    const q = String(req.query.q || '').trim().toLowerCase();

    const examKey = getExamKey(tahun, jenisPeperiksaan);
    const examResultsByStudent = new Map<string, typeof db.KEPUTUSAN>();
    for (const r of db.KEPUTUSAN) {
      if (r.tahun === tahun && r.jenisPeperiksaan.toUpperCase() === jenisPeperiksaan) {
        const list = examResultsByStudent.get(r.muridId);
        if (list) list.push(r);
        else examResultsByStudent.set(r.muridId, [r]);
      }
    }

    const examEntries = db.MURID.filter(
      (m) => examResultsByStudent.has(m.id) || Boolean(m.examProfiles?.[examKey])
    ).map((stu) => ({
      stu,
      resolved: resolveStudentForExam(
        db,
        stu,
        tahun,
        jenisPeperiksaan,
        examResultsByStudent.get(stu.id) || []
      ),
      hasResults: examResultsByStudent.has(stu.id),
    }));

    const matchingEntries = examEntries.filter(({ stu, resolved }) => {
      if (kelasFilter && resolved.kelas.toUpperCase() !== kelasFilter) return false;
      if (q) {
        return (
          resolved.nama.toLowerCase().includes(q) ||
          stu.noIc.includes(q) ||
          resolved.kelas.toLowerCase().includes(q) ||
          resolved.emelDelima.toLowerCase().includes(q)
        );
      }
      return true;
    });

    const items = matchingEntries.map(({ stu, resolved }) => {
      const slip = buildStudentSlip(
        db,
        stu,
        tahun,
        jenisPeperiksaan,
        examResultsByStudent.get(stu.id) || []
      );
      const prof = stu.examProfiles?.[examKey];
      return {
        id: stu.id,
        idMurid: resolved.idMurid,
        nama: resolved.nama,
        noIc: stu.noIc,
        kelas: resolved.kelas,
        tingkatan: resolved.tingkatan,
        emelDelima: resolved.emelDelima,
        jumlahSubjek: slip?.rumusan.jumlahSubjek || 0,
        bilanganLulus: slip?.rumusan.bilanganLulus || 0,
        purataMarkah: slip?.rumusan.purataMarkah || 0,
        kedudukanKelas: slip?.maklumatMurid.kedudukanKelas || prof?.kedudukanKelas || '—',
        kedudukanTingkatan: slip?.maklumatMurid.kedudukanTingkatan || prof?.kedudukanTingkatan || '—',
        jumlahHariTidakHadir: slip?.maklumatMurid.jumlahHariTidakHadir ?? prof?.jumlahHariTidakHadir ?? '—',
        kelasTahunDepan: slip?.maklumatMurid.kelasTahunDepan || resolved.kelasTahunDepan || '',
      };
    });

    const availableClasses = Array.from(
      new Set(examEntries.map(({ resolved }) => resolved.kelas).filter(Boolean))
    ).sort();

    const classCountMap = new Map<string, { kelas: string; tingkatan: string; count: number }>();
    for (const { resolved, hasResults } of examEntries) {
      if (!hasResults) continue;
      const existing = classCountMap.get(resolved.kelas);
      if (existing) {
        existing.count++;
      } else {
        classCountMap.set(resolved.kelas, {
          kelas: resolved.kelas,
          tingkatan: resolved.tingkatan,
          count: 1,
        });
      }
    }
    const classSummaries = Array.from(classCountMap.values()).sort((a, b) =>
      a.kelas.localeCompare(b.kelas)
    );

    res.json({
      tahun,
      jenisPeperiksaan,
      classes: availableClasses,
      classSummaries,
      total: items.length,
      items,
    });
  });

  app.get('/api/admin/slips/bulk-by-class', requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = loadDatabase();
    const tahun = String(req.query.tahun || '').trim();
    const jenisPeperiksaan = String(req.query.jenisPeperiksaan || '').trim().toUpperCase();
    const kelas = String(req.query.kelas || '').trim().toUpperCase();

    if (!tahun || !jenisPeperiksaan || !kelas) {
      res.status(400).json({ error: 'Sila nyatakan Tahun, Jenis Peperiksaan dan Kelas.' });
      return;
    }

    const classStudents = db.MURID.map((m) => ({
      stu: m,
      resolved: resolveStudentForExam(db, m, tahun, jenisPeperiksaan),
    }))
      .filter(({ resolved }) => resolved.kelas.toUpperCase() === kelas)
      .sort((a, b) => a.resolved.nama.localeCompare(b.resolved.nama))
      .map(({ stu }) => stu);

    const slips = classStudents
      .map((stu) => buildStudentSlip(db, stu, tahun, jenisPeperiksaan))
      .filter((s): s is NonNullable<typeof s> => s !== null);

    if (slips.length === 0) {
      res.status(404).json({
        error: `Tiada rekod slip keputusan ditemui bagi kelas ${kelas} untuk ${jenisPeperiksaan} (${tahun}).`,
      });
      return;
    }

    appendLog(
      db,
      req.adminUser!.nama,
      'JANA SLIP PUKAL KELAS',
      `Menjana ${slips.length} slip keputusan pukal bagi kelas ${kelas} (${jenisPeperiksaan} ${tahun}).`
    );
    saveDatabase(db);

    res.json({
      tahun,
      jenisPeperiksaan,
      kelas,
      total: slips.length,
      slips,
    });
  });

  // Reports
  app.get('/api/admin/reports', requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = loadDatabase();
    const tahun =
      typeof req.query.tahun === 'string' && req.query.tahun
        ? req.query.tahun
        : db.TETAPAN.senaraiTahun[0] || '2026';
    const jenisPeperiksaan =
      typeof req.query.jenisPeperiksaan === 'string' && req.query.jenisPeperiksaan
        ? req.query.jenisPeperiksaan
        : 'PERCUBAAN SPM';
    const filterTingkatan = typeof req.query.tingkatan === 'string' ? req.query.tingkatan.trim() : '';
    const filterKelas = typeof req.query.kelas === 'string' ? req.query.kelas.trim() : '';

    const FORM_ORDER = ['Peralihan', 'Tingkatan 1', 'Tingkatan 2', 'Tingkatan 3', 'Tingkatan 4', 'Tingkatan 5'];
    const formRank = (t: string): number => {
      const idx = FORM_ORDER.findIndex((f) => f.toUpperCase() === t.trim().toUpperCase());
      return idx >= 0 ? idx : 99;
    };

    const reportResultsByStudent = new Map<string, typeof db.KEPUTUSAN>();
    const cleanReportExam = jenisPeperiksaan.toUpperCase();
    for (const r of db.KEPUTUSAN) {
      if (r.tahun === tahun && r.jenisPeperiksaan.toUpperCase() === cleanReportExam) {
        const list = reportResultsByStudent.get(r.muridId);
        if (list) list.push(r);
        else reportResultsByStudent.set(r.muridId, [r]);
      }
    }

    const resolvedEntries = db.MURID.map((m) => ({
      stu: m,
      resolved: resolveStudentForExam(
        db,
        m,
        tahun,
        jenisPeperiksaan,
        reportResultsByStudent.get(m.id) || []
      ),
    }));
    const resolvedMap = new Map(resolvedEntries.map(({ stu, resolved }) => [stu.id, resolved]));

    const tingkatanList = Array.from(
      new Set(resolvedEntries.map(({ resolved }) => resolved.tingkatan).filter(Boolean))
    ).sort((a, b) => formRank(a) - formRank(b) || a.localeCompare(b));

    const matchesTingkatan = (tingkatan: string, kelas?: string): boolean => {
      if (!filterTingkatan) return true;
      if (filterTingkatan === 'MENENGAH_ATAS') return !isLowerSecondaryForm(tingkatan, kelas);
      if (filterTingkatan === 'MENENGAH_RENDAH') return isLowerSecondaryForm(tingkatan, kelas);
      return tingkatan.trim().toUpperCase() === filterTingkatan.toUpperCase();
    };

    const studentsByTingkatan = resolvedEntries.filter(({ resolved }) =>
      matchesTingkatan(resolved.tingkatan, resolved.kelas)
    );
    const availableClasses = Array.from(
      new Set(studentsByTingkatan.map(({ resolved }) => resolved.kelas).filter(Boolean))
    ).sort();
    const filteredEntries = filterKelas
      ? studentsByTingkatan.filter(({ resolved }) => resolved.kelas === filterKelas)
      : studentsByTingkatan;

    const studentSummaries = filteredEntries.map(({ stu, resolved }) => {
      const slip = buildStudentSlip(
        db,
        stu,
        tahun,
        jenisPeperiksaan,
        reportResultsByStudent.get(stu.id) || []
      );
      return {
        id: stu.id,
        idMurid: resolved.idMurid,
        nama: resolved.nama,
        kelas: resolved.kelas,
        tingkatan: resolved.tingkatan,
        emelDelima: resolved.emelDelima,
        kehadiran: slip?.maklumatMurid.kehadiran || '—',
        jumlahHariTidakHadir: slip?.maklumatMurid.jumlahHariTidakHadir ?? '—',
        kedudukanKelas: slip?.maklumatMurid.kedudukanKelas || '—',
        kedudukanTingkatan: slip?.maklumatMurid.kedudukanTingkatan || '—',
        kelasTahunDepan: slip?.maklumatMurid.kelasTahunDepan || resolved.kelasTahunDepan || '',
        adaKeputusan: Boolean(slip),
        jumlahSubjek: slip?.rumusan.jumlahSubjek ?? 0,
        bilanganLulus: slip?.rumusan.bilanganLulus ?? 0,
        bilanganGagal: slip?.rumusan.bilanganGagal ?? 0,
        purataMarkah: slip?.rumusan.purataMarkah ?? 0,
        gredPurata: slip?.rumusan.gredPurata ?? 0,
        ringkasanGred: slip?.rumusan.ringkasanGred ?? '-',
      };
    });

    // Subject performance & Grade analysis
    const studentIds = new Set(filteredEntries.map(({ stu }) => stu.id));
    const filteredResults = db.KEPUTUSAN.filter(
      (r) =>
        studentIds.has(r.muridId) &&
        r.tahun === tahun &&
        r.jenisPeperiksaan.toUpperCase() === jenisPeperiksaan.toUpperCase()
    );

    const upperScale = [...getGradeScaleForStudent('Tingkatan 5', db.TETAPAN)].sort(
      (a, b) => a.nilaiGred - b.nilaiGred
    );
    const lowerScale = [...getGradeScaleForStudent('Tingkatan 1', db.TETAPAN)].sort(
      (a, b) => a.nilaiGred - b.nilaiGred
    );
    const upperBaseKeys = [...upperScale.map((g) => g.gred.toUpperCase()), 'TH'];
    const lowerBaseKeys = [...lowerScale.map((g) => g.gred.toUpperCase()), 'TH'];
    const upperRuleMap = new Map(upperScale.map((g) => [g.gred.toUpperCase(), g]));
    const lowerRuleMap = new Map(lowerScale.map((g) => [g.gred.toUpperCase(), g]));
    const upperMaxGp = Math.max(...upperScale.map((g) => g.nilaiGred), 9);
    const lowerMaxGp = Math.max(...lowerScale.map((g) => g.nilaiGred), 6) + 1;

    const subjectOrder = new Map(db.SUBJEK.map((s, idx) => [s.kod, idx]));

    const subjectPerfMap = new Map<
      string,
      {
        kod: string;
        nama: string;
        calon: number;
        hadir: number;
        lulus: number;
        gagal: number;
        jumlahMarkah: number;
        jumlahNilaiGred: number;
      }
    >();

    const gradeCounts: Record<string, number> = {
      'A+': 0,
      A: 0,
      'A-': 0,
      'B+': 0,
      B: 0,
      'C+': 0,
      C: 0,
      D: 0,
      E: 0,
      F: 0,
      G: 0,
      TH: 0,
    };

    interface GradeAccumulator {
      murids: Set<string>;
      totalRekod: number;
      hadir: number;
      lulus: number;
      gagal: number;
      jumlahMarkah: number;
      jumlahNilaiGred: number;
      counts: Record<string, number>;
    }

    const createAcc = (baseKeys: string[]): GradeAccumulator => {
      const counts: Record<string, number> = {};
      for (const k of baseKeys) counts[k] = 0;
      return {
        murids: new Set<string>(),
        totalRekod: 0,
        hadir: 0,
        lulus: 0,
        gagal: 0,
        jumlahMarkah: 0,
        jumlahNilaiGred: 0,
        counts,
      };
    };

    const tierAcc: Record<SchoolTier, GradeAccumulator> = {
      MENENGAH_ATAS: createAcc(upperBaseKeys),
      MENENGAH_RENDAH: createAcc(lowerBaseKeys),
    };

    const formAccMap = new Map<string, { tingkatan: string; tier: SchoolTier; acc: GradeAccumulator }>();
    const subjectTierAccMap = new Map<
      string,
      { kod: string; nama: string; tier: SchoolTier; acc: GradeAccumulator }
    >();
    const subjectFormAccMap = new Map<
      string,
      {
        tingkatan: string;
        tier: SchoolTier;
        subjects: Map<string, { kod: string; nama: string; acc: GradeAccumulator }>;
      }
    >();

    const recordIntoAcc = (
      acc: GradeAccumulator,
      muridId: string,
      gred: string,
      markah: number | 'TH',
      isLulus: boolean,
      nilaiGred: number
    ) => {
      acc.murids.add(muridId);
      acc.totalRekod++;
      acc.counts[gred] = (acc.counts[gred] || 0) + 1;
      if (typeof markah === 'number') {
        acc.hadir++;
        acc.jumlahMarkah += markah;
      }
      if (isLulus) acc.lulus++;
      else acc.gagal++;
      acc.jumlahNilaiGred += nilaiGred;
    };

    for (const r of filteredResults) {
      const resolvedStu = resolvedMap.get(r.muridId);
      const rawKelas = resolvedStu?.kelas || r.kelas || '';
      const tingkatan = isPeralihanClass(rawKelas)
        ? 'Peralihan'
        : resolvedStu?.tingkatan || r.tingkatan || 'Tingkatan 5';
      const isLower = isLowerSecondaryForm(tingkatan, rawKelas);
      const tier: SchoolTier = isLower ? 'MENENGAH_RENDAH' : 'MENENGAH_ATAS';
      const baseKeys = isLower ? lowerBaseKeys : upperBaseKeys;
      const ruleMap = isLower ? lowerRuleMap : upperRuleMap;
      const activeScale = isLower ? lowerScale : upperScale;

      const gred =
        r.markah === 'TH'
          ? 'TH'
          : String(r.gred || computeGradeFromScale(r.markah, activeScale)).toUpperCase();
      gradeCounts[gred] = (gradeCounts[gred] || 0) + 1;

      const rule = ruleMap.get(gred);
      const isLulus =
        typeof r.markah === 'number'
          ? rule
            ? rule.lulus
            : gred !== 'G' && gred !== 'F' && gred !== 'TH'
          : false;
      const nilaiGred =
        gred === 'TH'
          ? isLower
            ? lowerMaxGp
            : upperMaxGp
          : rule
            ? rule.nilaiGred
            : isLower
              ? lowerMaxGp - 1
              : upperMaxGp;

      // Aggregate Tier
      recordIntoAcc(tierAcc[tier], r.muridId, gred, r.markah, isLulus, nilaiGred);

      // Aggregate Form (Tingkatan)
      let fBucket = formAccMap.get(tingkatan);
      if (!fBucket) {
        fBucket = { tingkatan, tier, acc: createAcc(baseKeys) };
        formAccMap.set(tingkatan, fBucket);
      }
      recordIntoAcc(fBucket.acc, r.muridId, gred, r.markah, isLulus, nilaiGred);

      // Aggregate Subject + Tier
      const subTierKey = `${tier}|${r.subjekKod}`;
      let sTierBucket = subjectTierAccMap.get(subTierKey);
      if (!sTierBucket) {
        sTierBucket = { kod: r.subjekKod, nama: r.subjekNama, tier, acc: createAcc(baseKeys) };
        subjectTierAccMap.set(subTierKey, sTierBucket);
      }
      recordIntoAcc(sTierBucket.acc, r.muridId, gred, r.markah, isLulus, nilaiGred);

      // Aggregate Subject within Form (Tingkatan)
      let sfBucket = subjectFormAccMap.get(tingkatan);
      if (!sfBucket) {
        sfBucket = { tingkatan, tier, subjects: new Map() };
        subjectFormAccMap.set(tingkatan, sfBucket);
      }
      let sfSub = sfBucket.subjects.get(r.subjekKod);
      if (!sfSub) {
        sfSub = { kod: r.subjekKod, nama: r.subjekNama, acc: createAcc(baseKeys) };
        sfBucket.subjects.set(r.subjekKod, sfSub);
      }
      recordIntoAcc(sfSub.acc, r.muridId, gred, r.markah, isLulus, nilaiGred);

      // Legacy subjectPerformance (combined)
      const entry = subjectPerfMap.get(r.subjekKod) || {
        kod: r.subjekKod,
        nama: r.subjekNama,
        calon: 0,
        hadir: 0,
        lulus: 0,
        gagal: 0,
        jumlahMarkah: 0,
        jumlahNilaiGred: 0,
      };
      entry.calon++;
      if (typeof r.markah === 'number') {
        entry.hadir++;
        entry.jumlahMarkah += r.markah;
      }
      if (isLulus) entry.lulus++;
      else entry.gagal++;
      entry.jumlahNilaiGred += nilaiGred;
      subjectPerfMap.set(r.subjekKod, entry);
    }

    const resolveGradeKeys = (baseKeys: string[], counts: Record<string, number>): string[] => {
      const extras = Object.keys(counts).filter((k) => !baseKeys.includes(k) && counts[k] > 0);
      return [...baseKeys, ...extras];
    };

    const buildTierSummary = (
      tier: SchoolTier,
      label: string,
      sublabel: string,
      baseKeys: string[]
    ): TierGradeSummary => {
      const acc = tierAcc[tier];
      return {
        tier,
        label,
        sublabel,
        gradeKeys: resolveGradeKeys(baseKeys, acc.counts),
        muridCount: acc.murids.size,
        totalRekod: acc.totalRekod,
        lulusCount: acc.lulus,
        gagalCount: acc.gagal,
        peratusLulus: acc.totalRekod > 0 ? Number(((acc.lulus / acc.totalRekod) * 100).toFixed(1)) : 0,
        purataMarkah: acc.hadir > 0 ? Number((acc.jumlahMarkah / acc.hadir).toFixed(2)) : 0,
        gredPurata: acc.totalRekod > 0 ? Number((acc.jumlahNilaiGred / acc.totalRekod).toFixed(2)) : 0,
        counts: acc.counts,
      };
    };

    const gradeAnalysisByTier = {
      menengahAtas: buildTierSummary(
        'MENENGAH_ATAS',
        'Menengah Atas',
        'Tingkatan 4 & 5 · Skala Gred A+ hingga G',
        upperBaseKeys
      ),
      menengahRendah: buildTierSummary(
        'MENENGAH_RENDAH',
        'Menengah Rendah',
        'Peralihan, Tingkatan 1, 2 & 3 · Skala Gred A hingga F',
        lowerBaseKeys
      ),
    };

    const gradeAnalysisByForm: FormGradeAnalysisRow[] = Array.from(formAccMap.values())
      .sort((a, b) => formRank(a.tingkatan) - formRank(b.tingkatan) || a.tingkatan.localeCompare(b.tingkatan))
      .map((item) => {
        const baseKeys = item.tier === 'MENENGAH_RENDAH' ? lowerBaseKeys : upperBaseKeys;
        const acc = item.acc;
        return {
          tingkatan: item.tingkatan,
          tier: item.tier,
          gradeKeys: resolveGradeKeys(baseKeys, acc.counts),
          muridCount: acc.murids.size,
          totalRekod: acc.totalRekod,
          lulusCount: acc.lulus,
          gagalCount: acc.gagal,
          peratusLulus: acc.totalRekod > 0 ? Number(((acc.lulus / acc.totalRekod) * 100).toFixed(1)) : 0,
          purataMarkah: acc.hadir > 0 ? Number((acc.jumlahMarkah / acc.hadir).toFixed(2)) : 0,
          gredPurata: acc.totalRekod > 0 ? Number((acc.jumlahNilaiGred / acc.totalRekod).toFixed(2)) : 0,
          counts: acc.counts,
        };
      });

    const toSubjectGradeRow = (
      kod: string,
      nama: string,
      tier: SchoolTier,
      acc: GradeAccumulator
    ): SubjectGradeAnalysisRow => {
      const baseKeys = tier === 'MENENGAH_RENDAH' ? lowerBaseKeys : upperBaseKeys;
      return {
        kod,
        nama,
        tier,
        gradeKeys: resolveGradeKeys(baseKeys, acc.counts),
        calon: acc.totalRekod,
        hadir: acc.hadir,
        lulus: acc.lulus,
        gagal: acc.gagal,
        peratusLulus: acc.totalRekod > 0 ? Number(((acc.lulus / acc.totalRekod) * 100).toFixed(1)) : 0,
        purataMarkah: acc.hadir > 0 ? Number((acc.jumlahMarkah / acc.hadir).toFixed(2)) : 0,
        gredPurata: acc.totalRekod > 0 ? Number((acc.jumlahNilaiGred / acc.totalRekod).toFixed(2)) : 0,
        counts: acc.counts,
      };
    };

    const sortSub = (a: { kod: string; nama: string }, b: { kod: string; nama: string }) =>
      (subjectOrder.get(a.kod) ?? 99) - (subjectOrder.get(b.kod) ?? 99) || a.nama.localeCompare(b.nama);

    const allSubjectTierRows = Array.from(subjectTierAccMap.values()).sort(sortSub);
    const gradeAnalysisBySubject = {
      menengahAtas: allSubjectTierRows
        .filter((s) => s.tier === 'MENENGAH_ATAS')
        .map((s) => toSubjectGradeRow(s.kod, s.nama, s.tier, s.acc)),
      menengahRendah: allSubjectTierRows
        .filter((s) => s.tier === 'MENENGAH_RENDAH')
        .map((s) => toSubjectGradeRow(s.kod, s.nama, s.tier, s.acc)),
    };

    const subjectGradeByForm: FormSubjectGradeGroup[] = Array.from(subjectFormAccMap.values())
      .sort((a, b) => formRank(a.tingkatan) - formRank(b.tingkatan) || a.tingkatan.localeCompare(b.tingkatan))
      .map((fg) => {
        const baseKeys = fg.tier === 'MENENGAH_RENDAH' ? lowerBaseKeys : upperBaseKeys;
        const subjects = Array.from(fg.subjects.values())
          .sort(sortSub)
          .map((s) => toSubjectGradeRow(s.kod, s.nama, fg.tier, s.acc));
        return {
          tingkatan: fg.tingkatan,
          tier: fg.tier,
          gradeKeys: baseKeys,
          subjects,
        };
      });

    const subjectPerformance = Array.from(subjectPerfMap.values())
      .sort(sortSub)
      .map((s) => ({
        ...s,
        purataMarkah: s.hadir > 0 ? Number((s.jumlahMarkah / s.hadir).toFixed(2)) : 0,
        peratusLulus: s.calon > 0 ? Number(((s.lulus / s.calon) * 100).toFixed(1)) : 0,
        gredPurata: s.calon > 0 ? Number((s.jumlahNilaiGred / s.calon).toFixed(2)) : 0,
      }));

    res.json({
      tahun,
      jenisPeperiksaan,
      tingkatanList,
      classes: availableClasses,
      studentSummaries,
      subjectPerformance,
      gradeAnalysis: gradeCounts,
      gradeAnalysisByTier,
      gradeAnalysisByForm,
      gradeAnalysisBySubject,
      subjectGradeByForm,
    });
  });

  // Settings & Logo
  app.put('/api/admin/settings', requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = loadDatabase();
    const {
      namaSekolah,
      alamatSekolah,
      senaraiTahun,
      senaraiPeperiksaan,
      skalaGred,
      skalaGredMenengahRendah,
      gasWebAppUrl,
    } = req.body || {};

    if (gasWebAppUrl !== undefined && !validateGasWebAppUrl(String(gasWebAppUrl).trim())) {
      res.status(400).json({
        error: 'URL Web App Google Apps Script tidak sah. Mesti bermula dengan https://script.google.com atau https://script.googleusercontent.com.',
      });
      return;
    }

    const sanitizeGradeScale = (rawScale: unknown) => {
      if (!Array.isArray(rawScale)) return null;
      const cleaned = rawScale
        .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
        .map((item) => {
          const minM = Number(item.minMarkah);
          const maxM = Number(item.maxMarkah);
          const nilaiG = Number(item.nilaiGred);
          return {
            gred: String(item.gred || '').trim().toUpperCase().slice(0, 6),
            minMarkah: Number.isFinite(minM) ? Math.max(0, Math.min(100, Math.round(minM))) : 0,
            maxMarkah: Number.isFinite(maxM) ? Math.max(0, Math.min(100, Math.round(maxM))) : 100,
            lulus: Boolean(item.lulus),
            nilaiGred: Number.isFinite(nilaiG) ? Math.max(0, Math.min(20, Number(nilaiG.toFixed(2)))) : 0,
            keterangan: String(item.keterangan || '').trim().slice(0, 120),
          };
        })
        .filter((r) => r.gred !== '');
      return cleaned.length > 0 ? cleaned : null;
    };

    if (namaSekolah !== undefined) db.TETAPAN.namaSekolah = String(namaSekolah).trim();
    if (alamatSekolah !== undefined) db.TETAPAN.alamatSekolah = String(alamatSekolah).trim();
    if (Array.isArray(senaraiTahun)) db.TETAPAN.senaraiTahun = senaraiTahun.map((y) => String(y).trim()).filter(Boolean);
    if (Array.isArray(senaraiPeperiksaan)) db.TETAPAN.senaraiPeperiksaan = senaraiPeperiksaan;
    if (skalaGred !== undefined) {
      const sanitizedUpper = sanitizeGradeScale(skalaGred);
      if (!sanitizedUpper) {
        res.status(400).json({ error: 'Format skala gred Menengah Atas tidak sah.' });
        return;
      }
      db.TETAPAN.skalaGred = sanitizedUpper;
    }
    if (skalaGredMenengahRendah !== undefined) {
      const sanitizedLower = sanitizeGradeScale(skalaGredMenengahRendah);
      if (!sanitizedLower) {
        res.status(400).json({ error: 'Format skala gred Menengah Rendah (Peralihan, 1, 2 & 3) tidak sah.' });
        return;
      }
      db.TETAPAN.skalaGredMenengahRendah = sanitizedLower;
    }
    if (gasWebAppUrl !== undefined) db.TETAPAN.gasWebAppUrl = String(gasWebAppUrl).trim();

    appendLog(db, req.adminUser!.nama, 'KEMAS KINI TETAPAN', 'Tetapan portal, peperiksaan atau skala gred dikemas kini.');
    saveDatabase(db);
    void syncDatabaseToGasIfConfigured(db);
    res.json({ settings: db.TETAPAN });
  });

  app.post('/api/admin/settings/logo', requireAdmin, (req: AuthenticatedRequest, res) => {
    const { dataUrl } = req.body || {};
    if (!dataUrl || typeof dataUrl !== 'string') {
      res.status(400).json({ error: 'Fail imej logo tidak disertakan.' });
      return;
    }
    try {
      const logoUrl = saveUploadedLogo(dataUrl);
      const db = loadDatabase();
      db.TETAPAN.logoUrl = logoUrl;
      appendLog(db, req.adminUser!.nama, 'MUAT NAIK LOGO', 'Logo sekolah baharu berjaya dimuat naik.');
      saveDatabase(db);
      res.json({ logoUrl });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Gagal memuat naik logo sekolah.' });
    }
  });

  // Admin accounts management
  app.post('/api/admin/admins', requireAdmin, (req: AuthenticatedRequest, res) => {
    const { username, nama, emel, password, peranan } = req.body || {};
    if (!username || !nama || !password || String(password).length < 8) {
      res.status(400).json({ error: 'Nama pengguna, nama penuh dan kata laluan (min 8 aksara) diperlukan.' });
      return;
    }

    const db = loadDatabase();
    const cleanUsername = String(username).trim().toLowerCase();
    if (db.PENTADBIR.some((a) => a.username.toLowerCase() === cleanUsername)) {
      res.status(409).json({ error: 'Nama pengguna pentadbir sudah wujud.' });
      return;
    }

    const { hash, salt } = hashPassword(String(password));
    const newAdmin = {
      id: `adm-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      username: cleanUsername,
      nama: String(nama).trim(),
      emel: emel ? String(emel).trim() : '',
      peranan: (peranan === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'PENTADBIR') as 'SUPER_ADMIN' | 'PENTADBIR',
      passwordHash: hash,
      passwordSalt: salt,
      createdAt: new Date().toISOString(),
    };

    db.PENTADBIR.push(newAdmin);
    appendLog(db, req.adminUser!.nama, 'TAMBAH PENTADBIR', `Mendaftar akaun pentadbir ${newAdmin.nama} (${newAdmin.username}).`);
    saveDatabase(db);
    res.status(201).json({ admin: sanitizeAdminRecord(newAdmin) });
  });

  app.delete('/api/admin/admins/:id', requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = loadDatabase();
    if (db.PENTADBIR.length <= 1 && getEnvAdminPassword() === '') {
      res.status(400).json({ error: 'Tidak boleh memadam satu-satunya pentadbir aktif.' });
      return;
    }
    const target = db.PENTADBIR.find((a) => a.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Akaun pentadbir tidak dijumpai.' });
      return;
    }
    db.PENTADBIR = db.PENTADBIR.filter((a) => a.id !== req.params.id);
    appendLog(db, req.adminUser!.nama, 'PADAM PENTADBIR', `Memadam akaun pentadbir ${target.username}.`);
    saveDatabase(db);
    res.json({ success: true });
  });

  // Backups & Restore
  app.post('/api/admin/backups', requireAdmin, (req: AuthenticatedRequest, res) => {
    const backup = createBackupFile(req.adminUser!.nama);
    res.json({ backup });
  });

  app.get('/api/admin/backups/export-current', requireAdmin, (_req: AuthenticatedRequest, res) => {
    const db = loadDatabase();
    res.json({
      exportedAt: new Date().toISOString(),
      lastUpdated: db.TETAPAN.lastUpdated,
      hasCustomData: hasCustomDatabaseData(db),
      isFreshSeedReset: isFreshSeedDatabase(db),
      payload: {
        MURID: db.MURID,
        KEPUTUSAN: db.KEPUTUSAN,
        SUBJEK: db.SUBJEK,
        TETAPAN: db.TETAPAN,
        LOG_AKTIVITI: db.LOG_AKTIVITI.slice(0, 200),
      },
    });
  });

  app.post('/api/admin/backups/restore', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body || {};
      const rawPayload = body.payload && typeof body.payload === 'object' ? body.payload : body;
      const sourceLabel =
        typeof body.sourceLabel === 'string' && body.sourceLabel.trim()
          ? body.sourceLabel.trim()
          : 'Fail Sandaran JSON';
      const summary = restoreDatabaseFromPayload(rawPayload, req.adminUser!.nama, {
        sourceLabel,
        preserveCurrentAdmins: true,
      });
      const updatedDb = loadDatabase();
      const gasSync = await syncDatabaseToGasIfConfigured(updatedDb);
      res.json({ success: true, ...summary, gasSync });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Gagal memulihkan data sandaran.' });
    }
  });

  app.get('/api/admin/backups/:filename/download', requireAdmin, (req: AuthenticatedRequest, res) => {
    const filePath = getBackupFilePath(String(req.params.filename || ''));
    if (!filePath) {
      res.status(404).json({ error: 'Fail sandaran tidak dijumpai.' });
      return;
    }
    res.download(filePath, path.basename(filePath));
  });

  // Google Apps Script Source Bundle & Live Two-Way Sync Proxy
  app.get('/api/admin/gas/bundle', requireAdmin, (_req: AuthenticatedRequest, res) => {
    const gasDir = path.resolve(process.cwd(), 'gas');
    const files = ['Code.gs', 'Index.html', 'CSS.html', 'JavaScript.html'];
    const bundle: Record<string, string> = {};
    for (const f of files) {
      const p = path.join(gasDir, f);
      bundle[f] = fs.existsSync(p) ? fs.readFileSync(p, 'utf-8') : '';
    }
    res.json({ files: bundle });
  });

  app.post('/api/admin/gas/sync', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const db = loadDatabase();
    const url = getEffectiveGasWebAppUrl(db);
    if (!url || !validateGasWebAppUrl(url)) {
      res.status(400).json({ error: 'Sila tetapkan URL Web App Google Apps Script yang sah terlebih dahulu.' });
      return;
    }

    const result = await syncDatabaseToGasIfConfigured(db);
    if (!result.ok) {
      res.status(502).json({
        error: result.error || 'Ralat penyegerakan dengan Google Apps Script.',
        detail: result.response,
      });
      return;
    }
    appendLog(db, req.adminUser!.nama, 'SEGERAK GOOGLE SHEETS', 'Data pangkalan disegerakkan ke Google Apps Script Web App.');
    saveDatabase(db);
    res.json({ success: true, response: result.response });
  });

  app.post('/api/admin/gas/pull', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const summary = await pullDatabaseFromGas(req.adminUser!.nama);
      res.json({ success: true, ...summary });
    } catch (err: any) {
      res.status(502).json({
        error: err?.message || 'Gagal menarik data daripada Google Sheets.',
      });
    }
  });

  // ============================================================================
  // VITE DEV MIDDLEWARE / STATIC PRODUCTION SERVING
  // ============================================================================
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Portal Semakan Keputusan SMK Tasek Damai berjalan di http://localhost:${PORT}`);
  });
}

startServer();
