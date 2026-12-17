import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import type {
  ActivityLogRecord,
  AdminStats,
  AdminUserRecord,
  DatabaseSchema,
  ExamDatasetSummary,
  PortalSettings,
  ResultRecord,
  SlipSubjectRow,
  SlipSummary,
  StudentExamRef,
  StudentRecord,
  StudentSlipResponse,
} from '../src/types';
import {
  computeGradeFromScale,
  createInitialSeedDatabase,
  DEFAULT_LOWER_SECONDARY_GRADE_SCALE,
  getGradeScaleForStudent,
  isLowerSecondaryForm,
  isPeralihanClass,
} from './seed';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'database.json');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const PERSISTED_SNAPSHOT_FILE = path.resolve(process.cwd(), 'server', 'persisted-snapshot.json.gz');
const PERSISTED_SNAPSHOT_TEXT_FILE = path.resolve(process.cwd(), 'server', 'persisted-snapshot.b64');

function ensureDirs() {
  for (const dir of [DATA_DIR, BACKUP_DIR, UPLOAD_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

let cachedDb: DatabaseSchema | null = null;

function normalizeLoadedSnapshot(parsed: DatabaseSchema): DatabaseSchema | null {
  if (!parsed || !Array.isArray(parsed.MURID) || !Array.isArray(parsed.KEPUTUSAN)) {
    return null;
  }
  if (!Array.isArray(parsed.PENTADBIR)) parsed.PENTADBIR = [];
  if (!Array.isArray(parsed.LOG_AKTIVITI)) parsed.LOG_AKTIVITI = [];
  if (!parsed.TETAPAN || typeof parsed.TETAPAN !== 'object') return null;
  if (!Array.isArray(parsed.TETAPAN.csvDriveLinks)) {
    parsed.TETAPAN.csvDriveLinks = [];
  }
  if (
    !Array.isArray(parsed.TETAPAN.skalaGredMenengahRendah) ||
    parsed.TETAPAN.skalaGredMenengahRendah.length === 0
  ) {
    parsed.TETAPAN.skalaGredMenengahRendah = DEFAULT_LOWER_SECONDARY_GRADE_SCALE;
  }
  const envGas = getEnvGasWebAppUrl();
  if (!parsed.TETAPAN.gasWebAppUrl && envGas) {
    parsed.TETAPAN.gasWebAppUrl = envGas;
  }
  return parsed;
}

const SPM_ONLY_GRADES = new Set(['A+', 'A-', 'B+', 'C+', 'G']);

export function fixMisclassifiedPeralihanRecords(db: DatabaseSchema): boolean {
  let changed = false;
  const lowerScale = getGradeScaleForStudent('Peralihan', db.TETAPAN);
  const peralihanStudentIds = new Set<string>();

  for (const stu of db.MURID) {
    const profileValues = stu.examProfiles ? Object.values(stu.examProfiles) : [];
    const stuIsPeralihan =
      isPeralihanClass(stu.kelas) || profileValues.some((p) => isPeralihanClass(p.kelas));
    if (stuIsPeralihan) {
      peralihanStudentIds.add(stu.id);
      if (stu.tingkatan !== 'Peralihan') {
        stu.tingkatan = 'Peralihan';
        changed = true;
      }
      if (!stu.pakej || stu.pakej === 'Aliran Umum') {
        stu.pakej = 'Kelas Peralihan (Amalan Bahasa Melayu)';
        changed = true;
      }
    }
    if (stu.examProfiles) {
      for (const prof of Object.values(stu.examProfiles)) {
        if (isPeralihanClass(prof.kelas) || (stuIsPeralihan && !prof.kelas)) {
          if (prof.tingkatan !== 'Peralihan') {
            prof.tingkatan = 'Peralihan';
            changed = true;
          }
          if (!prof.pakej || prof.pakej === 'Aliran Umum') {
            prof.pakej = 'Kelas Peralihan (Amalan Bahasa Melayu)';
            changed = true;
          }
        }
      }
    }
  }

  for (const res of db.KEPUTUSAN) {
    const isPerRes =
      isPeralihanClass(res.kelas) ||
      res.tingkatan === 'Peralihan' ||
      (!res.kelas && peralihanStudentIds.has(res.muridId));
    if (!isPerRes) continue;
    if (res.tingkatan !== 'Peralihan') {
      res.tingkatan = 'Peralihan';
      changed = true;
    }
    if (res.pakej === 'Aliran Umum') {
      res.pakej = 'Kelas Peralihan (Amalan Bahasa Melayu)';
      changed = true;
    }
    const gredUpper = String(res.gred || '').trim().toUpperCase();
    if (typeof res.markah === 'number' && (!gredUpper || SPM_ONLY_GRADES.has(gredUpper))) {
      const fixedGred = computeGradeFromScale(res.markah, lowerScale);
      if (fixedGred !== gredUpper) {
        res.gred = fixedGred;
        changed = true;
      }
    }
  }

  return changed;
}

function writeFileAtomically(targetPath: string, data: string | Buffer): void {
  const tmpPath = `${targetPath}.tmp`;
  const fd = fs.openSync(tmpPath, 'w');
  try {
    if (typeof data === 'string') {
      fs.writeFileSync(fd, data, 'utf-8');
    } else {
      fs.writeFileSync(fd, data);
    }
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmpPath, targetPath);
}

function writePersistedWorkspaceSnapshot(db: DatabaseSchema, force = false): void {
  if (!force && isFreshSeedDatabase(db)) return;
  try {
    const serverDir = path.dirname(PERSISTED_SNAPSHOT_FILE);
    if (!fs.existsSync(serverDir)) {
      fs.mkdirSync(serverDir, { recursive: true });
    }
    // Strip admin credentials so secrets are never written into workspace files
    const sanitized: DatabaseSchema = {
      MURID: db.MURID,
      KEPUTUSAN: db.KEPUTUSAN,
      SUBJEK: db.SUBJEK,
      TETAPAN: db.TETAPAN,
      PENTADBIR: [],
      LOG_AKTIVITI: (db.LOG_AKTIVITI || []).slice(0, 250),
    };
    const compressed = zlib.gzipSync(Buffer.from(JSON.stringify(sanitized), 'utf-8'), { level: 6 });
    writeFileAtomically(PERSISTED_SNAPSHOT_FILE, compressed);

    const b64Raw = compressed.toString('base64');
    const wrappedLines: string[] = [];
    for (let i = 0; i < b64Raw.length; i += 100) {
      wrappedLines.push(b64Raw.slice(i, i + 100));
    }
    writeFileAtomically(PERSISTED_SNAPSHOT_TEXT_FILE, wrappedLines.join('\n') + '\n');
  } catch {
    // Non-fatal if workspace directory is read-only in production
  }
}

function parseSnapshotBuffer(compressed: Buffer): DatabaseSchema | null {
  try {
    const jsonStr = zlib.gunzipSync(compressed).toString('utf-8');
    const parsed = JSON.parse(jsonStr) as DatabaseSchema;
    return normalizeLoadedSnapshot(parsed);
  } catch {
    return null;
  }
}

function readPersistedWorkspaceSnapshot(): DatabaseSchema | null {
  let gzCandidate: DatabaseSchema | null = null;
  let b64Candidate: DatabaseSchema | null = null;

  try {
    if (fs.existsSync(PERSISTED_SNAPSHOT_FILE)) {
      gzCandidate = parseSnapshotBuffer(fs.readFileSync(PERSISTED_SNAPSHOT_FILE));
    }
  } catch {
    gzCandidate = null;
  }

  try {
    if (fs.existsSync(PERSISTED_SNAPSHOT_TEXT_FILE)) {
      const text = fs.readFileSync(PERSISTED_SNAPSHOT_TEXT_FILE, 'utf-8').replace(/\s+/g, '');
      if (text.length > 0) {
        b64Candidate = parseSnapshotBuffer(Buffer.from(text, 'base64'));
      }
    }
  } catch {
    b64Candidate = null;
  }

  if (gzCandidate && b64Candidate) {
    const gzTime = Date.parse(gzCandidate.TETAPAN?.lastUpdated || '');
    const b64Time = Date.parse(b64Candidate.TETAPAN?.lastUpdated || '');
    if (Number.isFinite(b64Time) && (!Number.isFinite(gzTime) || b64Time > gzTime)) {
      return b64Candidate;
    }
    return gzCandidate;
  }
  return gzCandidate || b64Candidate;
}

function writeDbFileOnly(db: DatabaseSchema): void {
  ensureDirs();
  db.TETAPAN.lastUpdated = db.TETAPAN.lastUpdated || new Date().toISOString();
  cachedDb = db;
  const tmpFile = `${DB_FILE}.tmp`;
  const jsonContent = JSON.stringify(db, null, 2);
  const fd = fs.openSync(tmpFile, 'w');
  try {
    fs.writeFileSync(fd, jsonContent, 'utf-8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmpFile, DB_FILE);
}

export function loadDatabase(): DatabaseSchema {
  ensureDirs();
  if (cachedDb) return cachedDb;

  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as DatabaseSchema;
      if (parsed && Array.isArray(parsed.MURID) && Array.isArray(parsed.KEPUTUSAN)) {
        // Gentle backfill for dummy seed records created before emelDelima / kedudukan / jumlahHariTidakHadir fields existed
        const needsBackfill =
          parsed.MURID.some((m) => m.isDummy && !m.emelDelima) ||
          parsed.KEPUTUSAN.some((r) => r.id.startsWith('res-0') && r.jumlahHariTidakHadir === undefined);
        if (needsBackfill) {
          const freshSeed = createInitialSeedDatabase();
          const seedStudentMap = new Map(freshSeed.MURID.map((s) => [s.id, s]));
          const seedResultMap = new Map(freshSeed.KEPUTUSAN.map((r) => [r.id, r]));
          parsed.MURID = parsed.MURID.map((m) => {
            const seedStu = seedStudentMap.get(m.id);
            return seedStu && !m.emelDelima ? { ...m, emelDelima: seedStu.emelDelima } : m;
          });
          parsed.KEPUTUSAN = parsed.KEPUTUSAN.map((r) => {
            const seedRes = seedResultMap.get(r.id);
            if (!seedRes) return r;
            return {
              ...r,
              jumlahHariTidakHadir: r.jumlahHariTidakHadir ?? seedRes.jumlahHariTidakHadir,
              kedudukanKelas: r.kedudukanKelas ?? seedRes.kedudukanKelas,
              kedudukanTingkatan: r.kedudukanTingkatan ?? seedRes.kedudukanTingkatan,
            };
          });
        }
        if (!Array.isArray(parsed.TETAPAN.csvDriveLinks)) {
          parsed.TETAPAN.csvDriveLinks = [];
        }
        if (
          !Array.isArray(parsed.TETAPAN.skalaGredMenengahRendah) ||
          parsed.TETAPAN.skalaGredMenengahRendah.length === 0
        ) {
          parsed.TETAPAN.skalaGredMenengahRendah = DEFAULT_LOWER_SECONDARY_GRADE_SCALE;
        }
        // Backfill lower-secondary dummy seed grades (Peralihan, Tingkatan 1-3 -> A-F)
        const lowerDummyIds = new Set(
          parsed.MURID.filter((m) => m.isDummy && isLowerSecondaryForm(m.tingkatan)).map((m) => m.id)
        );
        if (lowerDummyIds.size > 0) {
          parsed.KEPUTUSAN = parsed.KEPUTUSAN.map((r) => {
            if (r.id.startsWith('res-0') && lowerDummyIds.has(r.muridId)) {
              return {
                ...r,
                gred: computeGradeFromScale(r.markah, parsed.TETAPAN.skalaGredMenengahRendah),
              };
            }
            return r;
          });
        }
        if (!parsed.TETAPAN.gasWebAppUrl) {
          const envGas = getEnvGasWebAppUrl();
          if (envGas) parsed.TETAPAN.gasWebAppUrl = envGas;
        }
        const peralihanFixed = fixMisclassifiedPeralihanRecords(parsed);
        if (isFreshSeedDatabase(parsed)) {
          const persisted = readPersistedWorkspaceSnapshot();
          if (persisted && !isFreshSeedDatabase(persisted)) {
            fixMisclassifiedPeralihanRecords(persisted);
            writeDbFileOnly(persisted);
            writeRollingSafetyBackup(persisted);
            return persisted;
          }
        } else if (
          peralihanFixed ||
          !fs.existsSync(PERSISTED_SNAPSHOT_FILE) ||
          !fs.existsSync(PERSISTED_SNAPSHOT_TEXT_FILE)
        ) {
          if (peralihanFixed) {
            writeDbFileOnly(parsed);
            writeRollingSafetyBackup(parsed);
          }
          writePersistedWorkspaceSnapshot(parsed);
        }
        cachedDb = parsed;
        return cachedDb;
      }
    } catch {
      // Fallback to persisted snapshot or seed if corrupted
    }
  }

  const persisted = readPersistedWorkspaceSnapshot();
  if (persisted) {
    const peralihanFixed = fixMisclassifiedPeralihanRecords(persisted);
    writeDbFileOnly(persisted);
    writeRollingSafetyBackup(persisted);
    if (
      peralihanFixed ||
      !fs.existsSync(PERSISTED_SNAPSHOT_FILE) ||
      !fs.existsSync(PERSISTED_SNAPSHOT_TEXT_FILE)
    ) {
      writePersistedWorkspaceSnapshot(persisted, true);
    }
    return persisted;
  }

  cachedDb = createInitialSeedDatabase();
  const envGas = getEnvGasWebAppUrl();
  if (envGas) {
    cachedDb.TETAPAN.gasWebAppUrl = envGas;
  }
  writeDbFileOnly(cachedDb);
  return cachedDb;
}

export function saveDatabase(db: DatabaseSchema): void {
  db.TETAPAN.lastUpdated = new Date().toISOString();
  writeDbFileOnly(db);
  if (!isFreshSeedDatabase(db)) {
    writePersistedWorkspaceSnapshot(db);
    writeRollingSafetyBackup(db);
  }
}

export function restoreDummySeedData(db: DatabaseSchema): {
  restoredStudents: number;
  restoredResults: number;
} {
  const freshSeed = createInitialSeedDatabase();
  const icToStudent = new Map<string, StudentRecord>();
  for (const m of db.MURID) {
    icToStudent.set(normalizeIc(m.noIc), m);
  }

  let restoredStudents = 0;
  const seedIdToActualId = new Map<string, string>();
  const seedStudentMap = new Map(freshSeed.MURID.map((s) => [s.id, s]));

  for (let idx = 0; idx < freshSeed.MURID.length; idx++) {
    const dummyStu = freshSeed.MURID[idx];
    let targetIc = normalizeIc(dummyStu.noIc);
    const existingById = db.MURID.find((m) => m.id === dummyStu.id);
    const existingByIc = icToStudent.get(targetIc);

    if (existingById && existingById.isDummy) {
      seedIdToActualId.set(dummyStu.id, existingById.id);
      continue;
    }

    if (existingByIc && existingByIc.isDummy) {
      seedIdToActualId.set(dummyStu.id, existingByIc.id);
      continue;
    }

    // Never overwrite or flag a real (non-dummy) student! Pick a safe synthetic dummy IC if collided
    if (existingByIc && !existingByIc.isDummy) {
      targetIc = `09990008${String(idx + 1).padStart(4, '0')}`;
      const syntheticExisting = icToStudent.get(targetIc);
      if (syntheticExisting && syntheticExisting.isDummy) {
        seedIdToActualId.set(dummyStu.id, syntheticExisting.id);
        continue;
      }
      if (syntheticExisting) continue;
    }

    const insertedStudent: StudentRecord = {
      ...dummyStu,
      noIc: targetIc,
      isDummy: true,
    };
    db.MURID.push(insertedStudent);
    seedIdToActualId.set(dummyStu.id, insertedStudent.id);
    icToStudent.set(targetIc, insertedStudent);
    restoredStudents++;
  }

  const existingResultKeys = new Set(
    db.KEPUTUSAN.map(
      (r) => `${r.muridId}|${r.tahun}|${r.jenisPeperiksaan.toUpperCase()}|${r.subjekKod}`
    )
  );

  let restoredResults = 0;
  for (const dummyRes of freshSeed.KEPUTUSAN) {
    const actualStudentId = seedIdToActualId.get(dummyRes.muridId);
    if (!actualStudentId) continue;

    const key = `${actualStudentId}|${dummyRes.tahun}|${dummyRes.jenisPeperiksaan.toUpperCase()}|${dummyRes.subjekKod}`;
    if (existingResultKeys.has(key)) continue;

    const seedStu = seedStudentMap.get(dummyRes.muridId);
    const activeScale = getGradeScaleForStudent(seedStu?.tingkatan, db.TETAPAN);
    const gred = computeGradeFromScale(dummyRes.markah, activeScale);

    db.KEPUTUSAN.push({
      ...dummyRes,
      muridId: actualStudentId,
      gred,
    });
    existingResultKeys.add(key);
    restoredResults++;
  }

  return { restoredStudents, restoredResults };
}

export function appendLog(db: DatabaseSchema, adminNama: string, tindakan: string, butiran: string): void {
  const entry: ActivityLogRecord = {
    id: `log-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    timestamp: new Date().toISOString(),
    adminNama,
    tindakan,
    butiran,
  };
  db.LOG_AKTIVITI.unshift(entry);
  if (db.LOG_AKTIVITI.length > 500) {
    db.LOG_AKTIVITI = db.LOG_AKTIVITI.slice(0, 500);
  }
}

export function createBackupFile(adminNama: string): { filename: string; createdAt: string; sizeBytes: number } {
  ensureDirs();
  const db = loadDatabase();
  const safeTimestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `SANDARAN_DATABASE_${safeTimestamp}.json`;
  const targetPath = path.resolve(BACKUP_DIR, filename);
  if (!targetPath.startsWith(BACKUP_DIR + path.sep)) {
    throw new Error('Laluan fail sandaran tidak sah');
  }
  const content = JSON.stringify(db, null, 2);
  fs.writeFileSync(targetPath, content, 'utf-8');
  appendLog(db, adminNama, 'CIPTA SANDARAN', `Fail sandaran ${filename} berjaya dijana.`);
  saveDatabase(db);
  return {
    filename,
    createdAt: new Date().toISOString(),
    sizeBytes: Buffer.byteLength(content, 'utf-8'),
  };
}

export function writeRollingSafetyBackup(db: DatabaseSchema): void {
  if (isFreshSeedDatabase(db)) return;
  try {
    ensureDirs();
    const targetPath = path.join(BACKUP_DIR, 'SANDARAN_AUTO_TERKINI.json');
    const tmpPath = `${targetPath}.tmp`;
    const content = JSON.stringify(db);
    const fd = fs.openSync(tmpPath, 'w');
    try {
      fs.writeFileSync(fd, content, 'utf-8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmpPath, targetPath);
  } catch {
    // Non-fatal
  }
}

export function listBackupFiles(): Array<{ filename: string; createdAt: string; sizeBytes: number }> {
  ensureDirs();
  const files = fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.json'));
  return files
    .map((filename) => {
      const fullPath = path.resolve(BACKUP_DIR, filename);
      if (!fullPath.startsWith(BACKUP_DIR + path.sep)) return null;
      const stat = fs.statSync(fullPath);
      return {
        filename,
        createdAt: stat.mtime.toISOString(),
        sizeBytes: stat.size,
      };
    })
    .filter((item): item is { filename: string; createdAt: string; sizeBytes: number } => item !== null)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getBackupFilePath(filename: string): string | null {
  ensureDirs();
  const cleanName = path.basename(filename);
  if (!cleanName.endsWith('.json')) return null;
  const targetPath = path.resolve(BACKUP_DIR, cleanName);
  if (!targetPath.startsWith(BACKUP_DIR + path.sep)) return null;
  if (!fs.existsSync(targetPath)) return null;
  return targetPath;
}

export function saveUploadedLogo(base64DataUrl: string): string {
  ensureDirs();
  const match = base64DataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    throw new Error('Format fail logo tidak disokong. Sila muat naik fail PNG, JPG atau WEBP sahaja.');
  }
  const mime = match[1];
  const base64Body = match[2];
  const buffer = Buffer.from(base64Body, 'base64');
  if (buffer.length > 2 * 1024 * 1024) {
    throw new Error('Saiz fail logo melebihi had maksimum 2MB.');
  }
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
  // Remove previous custom logos
  for (const oldExt of ['png', 'jpg', 'webp']) {
    const oldPath = path.join(UPLOAD_DIR, `school-logo.${oldExt}`);
    if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
  }
  const targetPath = path.join(UPLOAD_DIR, `school-logo.${ext}`);
  fs.writeFileSync(targetPath, buffer);
  return `/api/public/logo?v=${Date.now()}`;
}

export function getCustomLogoFile(): { filePath: string; contentType: string } | null {
  ensureDirs();
  const candidates: Array<{ ext: string; mime: string }> = [
    { ext: 'png', mime: 'image/png' },
    { ext: 'jpg', mime: 'image/jpeg' },
    { ext: 'webp', mime: 'image/webp' },
  ];
  for (const c of candidates) {
    const p = path.join(UPLOAD_DIR, `school-logo.${c.ext}`);
    if (fs.existsSync(p)) {
      return { filePath: p, contentType: c.mime };
    }
  }
  return null;
}

export function normalizeIc(rawIc: string): string {
  return rawIc.replace(/[\s-]/g, '').trim();
}

export function maskIcNumber(noIc: string): string {
  const digits = normalizeIc(noIc);
  if (digits.length < 12) return '******-**-****';
  return `******-**-${digits.slice(-4)}`;
}

export function getExamKey(tahun: string, jenisPeperiksaan: string): string {
  return `${String(tahun).trim()}|${String(jenisPeperiksaan).trim().toUpperCase()}`;
}

export function resolveStudentForExam(
  db: DatabaseSchema,
  student: StudentRecord,
  tahun: string,
  jenisPeperiksaan: string,
  preFilteredResults?: ResultRecord[]
): {
  idMurid: string;
  nama: string;
  tingkatan: string;
  kelas: string;
  pakej: string;
  emelDelima: string;
  guruKelas: string;
  kelasTahunDepan: string;
} {
  const cleanTahun = String(tahun).trim();
  const cleanExam = String(jenisPeperiksaan).trim().toUpperCase();
  const examProfile = student.examProfiles?.[getExamKey(cleanTahun, cleanExam)];
  const results =
    preFilteredResults ??
    db.KEPUTUSAN.filter(
      (r) =>
        r.muridId === student.id &&
        r.tahun === cleanTahun &&
        r.jenisPeperiksaan.toUpperCase() === cleanExam
    );

  const firstIdMurid = results.find((r) => r.idMurid && r.idMurid.trim() !== '')?.idMurid;
  const firstNama = results.find((r) => r.namaMurid && r.namaMurid.trim() !== '')?.namaMurid;
  const firstTingkatan = results.find((r) => r.tingkatan && r.tingkatan.trim() !== '')?.tingkatan;
  const firstKelas = results.find((r) => r.kelas && r.kelas.trim() !== '')?.kelas;
  const firstPakej = results.find((r) => r.pakej && r.pakej.trim() !== '')?.pakej;
  const firstEmel = results.find((r) => r.emelDelima && r.emelDelima.trim() !== '')?.emelDelima;
  const firstGuru = results.find((r) => r.guruKelas && r.guruKelas.trim() !== '')?.guruKelas;
  const firstNextClass = results.find(
    (r) => r.kelasTahunDepan && r.kelasTahunDepan.trim() !== ''
  )?.kelasTahunDepan;

  const resolvedKelas = examProfile?.kelas || firstKelas || student.kelas;
  const rawTingkatan = examProfile?.tingkatan || firstTingkatan || student.tingkatan;
  const resolvedTingkatan = isPeralihanClass(resolvedKelas) ? 'Peralihan' : rawTingkatan;

  return {
    idMurid: examProfile?.idMurid || firstIdMurid || student.idMurid,
    nama: examProfile?.nama || firstNama || student.nama,
    tingkatan: resolvedTingkatan,
    kelas: resolvedKelas,
    pakej: examProfile?.pakej || firstPakej || student.pakej,
    emelDelima: examProfile?.emelDelima ?? firstEmel ?? student.emelDelima ?? '',
    guruKelas: examProfile?.guruKelas ?? firstGuru ?? student.guruKelas ?? '',
    kelasTahunDepan:
      examProfile?.kelasTahunDepan ?? firstNextClass ?? student.kelasTahunDepan ?? '',
  };
}

export function buildStudentExamMap(db: DatabaseSchema): Record<string, StudentExamRef[]> {
  const resultCounts = new Map<string, Map<string, { tahun: string; exam: string; count: number; sample?: ResultRecord }>>();
  for (const r of db.KEPUTUSAN) {
    const key = getExamKey(r.tahun, r.jenisPeperiksaan);
    let stuMap = resultCounts.get(r.muridId);
    if (!stuMap) {
      stuMap = new Map();
      resultCounts.set(r.muridId, stuMap);
    }
    const existing = stuMap.get(key);
    if (existing) {
      existing.count++;
    } else {
      stuMap.set(key, {
        tahun: r.tahun,
        exam: r.jenisPeperiksaan.toUpperCase(),
        count: 1,
        sample: r,
      });
    }
  }

  const out: Record<string, StudentExamRef[]> = {};
  for (const stu of db.MURID) {
    const refs = new Map<string, StudentExamRef>();

    if (stu.examProfiles) {
      for (const [key, prof] of Object.entries(stu.examProfiles)) {
        const resInfo = resultCounts.get(stu.id)?.get(key);
        refs.set(key, {
          tahun: prof.tahun,
          jenisPeperiksaan: prof.jenisPeperiksaan.toUpperCase(),
          tingkatan: prof.tingkatan || stu.tingkatan,
          kelas: prof.kelas || stu.kelas,
          kelasTahunDepan: prof.kelasTahunDepan ?? stu.kelasTahunDepan ?? '',
          subjectCount: resInfo?.count || 0,
        });
      }
    }

    const stuResults = resultCounts.get(stu.id);
    if (stuResults) {
      for (const [key, info] of stuResults.entries()) {
        if (!refs.has(key)) {
          refs.set(key, {
            tahun: info.tahun,
            jenisPeperiksaan: info.exam,
            tingkatan: info.sample?.tingkatan || stu.tingkatan,
            kelas: info.sample?.kelas || stu.kelas,
            kelasTahunDepan: info.sample?.kelasTahunDepan ?? stu.kelasTahunDepan ?? '',
            subjectCount: info.count,
          });
        }
      }
    }

    out[stu.id] = Array.from(refs.values()).sort(
      (a, b) => b.tahun.localeCompare(a.tahun) || a.jenisPeperiksaan.localeCompare(b.jenisPeperiksaan)
    );
  }
  return out;
}

export function buildExamDatasetSummaries(db: DatabaseSchema): ExamDatasetSummary[] {
  const FORM_ORDER = ['Peralihan', 'Tingkatan 1', 'Tingkatan 2', 'Tingkatan 3', 'Tingkatan 4', 'Tingkatan 5'];
  const studentMap = new Map(db.MURID.map((m) => [m.id, m]));
  const map = new Map<
    string,
    {
      tahun: string;
      jenisPeperiksaan: string;
      studentForms: Map<string, string>;
      resultCount: number;
    }
  >();

  for (const r of db.KEPUTUSAN) {
    const examUpper = r.jenisPeperiksaan.toUpperCase();
    const key = getExamKey(r.tahun, examUpper);
    let entry = map.get(key);
    if (!entry) {
      entry = { tahun: r.tahun, jenisPeperiksaan: examUpper, studentForms: new Map(), resultCount: 0 };
      map.set(key, entry);
    }
    const stu = studentMap.get(r.muridId);
    const prof = stu?.examProfiles?.[key];
    const resolvedKelas = prof?.kelas || r.kelas || stu?.kelas || '';
    const form = isPeralihanClass(resolvedKelas)
      ? 'Peralihan'
      : prof?.tingkatan || r.tingkatan || stu?.tingkatan || 'Lain-lain';
    entry.studentForms.set(r.muridId, form);
    entry.resultCount++;
  }

  for (const stu of db.MURID) {
    if (!stu.examProfiles) continue;
    for (const [key, prof] of Object.entries(stu.examProfiles)) {
      let entry = map.get(key);
      if (!entry) {
        entry = {
          tahun: prof.tahun,
          jenisPeperiksaan: prof.jenisPeperiksaan.toUpperCase(),
          studentForms: new Map(),
          resultCount: 0,
        };
        map.set(key, entry);
      }
      if (!entry.studentForms.has(stu.id)) {
        const resolvedKelas = prof.kelas || stu.kelas || '';
        entry.studentForms.set(
          stu.id,
          isPeralihanClass(resolvedKelas) ? 'Peralihan' : prof.tingkatan || stu.tingkatan || 'Lain-lain'
        );
      }
    }
  }

  return Array.from(map.values())
    .map((e) => {
      const formTally = new Map<string, number>();
      for (const f of e.studentForms.values()) {
        formTally.set(f, (formTally.get(f) || 0) + 1);
      }
      const formCounts = Array.from(formTally.entries())
        .map(([tingkatan, count]) => ({ tingkatan, count }))
        .sort((a, b) => {
          const ia = FORM_ORDER.indexOf(a.tingkatan);
          const ib = FORM_ORDER.indexOf(b.tingkatan);
          return (ia >= 0 ? ia : 99) - (ib >= 0 ? ib : 99) || a.tingkatan.localeCompare(b.tingkatan);
        });
      return {
        tahun: e.tahun,
        jenisPeperiksaan: e.jenisPeperiksaan,
        studentCount: e.studentForms.size,
        resultCount: e.resultCount,
        formCounts,
      };
    })
    .sort((a, b) => b.tahun.localeCompare(a.tahun) || a.jenisPeperiksaan.localeCompare(b.jenisPeperiksaan));
}

export function buildStudentSlip(
  db: DatabaseSchema,
  student: StudentRecord,
  tahun: string,
  jenisPeperiksaan: string,
  preFilteredResults?: ResultRecord[]
): StudentSlipResponse | null {
  const cleanTahun = String(tahun).trim();
  const cleanExam = String(jenisPeperiksaan).trim().toUpperCase();
  const matchingResults =
    preFilteredResults ??
    db.KEPUTUSAN.filter(
      (r) =>
        r.muridId === student.id &&
        r.tahun === cleanTahun &&
        r.jenisPeperiksaan.toUpperCase() === cleanExam
    );

  if (matchingResults.length === 0) {
    return null;
  }

  const subjectOrder = new Map(db.SUBJEK.map((s, idx) => [s.kod, idx]));
  const sortedResults = [...matchingResults].sort(
    (a, b) => (subjectOrder.get(a.subjekKod) ?? 99) - (subjectOrder.get(b.subjekKod) ?? 99)
  );

  const examStudent = resolveStudentForExam(db, student, tahun, jenisPeperiksaan, sortedResults);
  const isLowerSec = isLowerSecondaryForm(examStudent.tingkatan, examStudent.kelas);
  const activeScale = getGradeScaleForStudent(examStudent.tingkatan, db.TETAPAN, examStudent.kelas);
  const scaleMap = new Map(activeScale.map((g) => [g.gred.toUpperCase(), g]));
  const maxScaleGp = Math.max(...activeScale.map((g) => g.nilaiGred), 6);

  const rows: SlipSubjectRow[] = sortedResults.map((res, index) => {
    const gredUpper = (res.gred || computeGradeFromScale(res.markah, activeScale)).toUpperCase();
    const rule = scaleMap.get(gredUpper);
    const isLulus =
      res.markah === 'TH' ? false : rule ? rule.lulus : gredUpper !== 'G' && gredUpper !== 'F' && gredUpper !== 'TH';
    return {
      bil: index + 1,
      kod: res.subjekKod,
      mataPelajaran: res.subjekNama,
      markah: res.markah,
      gred: gredUpper,
      lulus: isLulus,
    };
  });

  const jumlahSubjek = rows.length;
  const bilanganTidakHadir = rows.filter((r) => r.markah === 'TH' || r.gred === 'TH').length;
  const bilanganLulus = rows.filter((r) => r.lulus).length;
  const bilanganGagal = jumlahSubjek - bilanganLulus;

  const numericMarks = rows.filter((r): r is SlipSubjectRow & { markah: number } => typeof r.markah === 'number');
  const purataMarkah =
    numericMarks.length > 0
      ? Number((numericMarks.reduce((acc, r) => acc + r.markah, 0) / numericMarks.length).toFixed(2))
      : 0;

  const totalGradePoints = rows.reduce((acc, r) => {
    if (r.gred === 'TH') return acc + (isLowerSec ? maxScaleGp + 1 : 9);
    const rule = scaleMap.get(r.gred);
    return acc + (rule ? rule.nilaiGred : isLowerSec ? maxScaleGp : 9);
  }, 0);
  const gredPurata = jumlahSubjek > 0 ? Number((totalGradePoints / jumlahSubjek).toFixed(2)) : 0;

  // Compute exact grade breakdown string strictly from observed data
  const gradeCounts = new Map<string, number>();
  for (const row of rows) {
    gradeCounts.set(row.gred, (gradeCounts.get(row.gred) || 0) + 1);
  }
  const baseOrder = isLowerSec
    ? ['A', 'B', 'C', 'D', 'E', 'F', 'TH']
    : ['A+', 'A', 'A-', 'B+', 'B', 'C+', 'C', 'D', 'E', 'G', 'TH'];
  const extraGrades = Array.from(gradeCounts.keys()).filter((g) => !baseOrder.includes(g));
  const orderedGrades = [...baseOrder, ...extraGrades];
  const ringkasanGred = orderedGrades
    .filter((g) => (gradeCounts.get(g) || 0) > 0)
    .map((g) => `${gradeCounts.get(g)}[${g}]`)
    .join(' ');

  // Factual achievement summary derived solely from actual rows
  const bmRow = rows.find((r) => r.kod === 'BM');
  const sejRow = rows.find((r) => r.kod === 'SEJ');
  let ringkasanPencapaian = '';
  if (bilanganTidakHadir === jumlahSubjek) {
    ringkasanPencapaian = 'Tidak hadir bagi semua mata pelajaran yang didaftarkan.';
  } else if (bilanganGagal === 0) {
    ringkasanPencapaian = `Menguasai / Lulus semua ${jumlahSubjek} mata pelajaran yang diambil (${ringkasanGred}).`;
  } else if (bmRow && sejRow && bmRow.lulus && sejRow.lulus) {
    ringkasanPencapaian = `Lulus ${bilanganLulus} daripada ${jumlahSubjek} mata pelajaran (Lulus teras Bahasa Melayu & Sejarah).`;
  } else {
    ringkasanPencapaian = `Lulus ${bilanganLulus} daripada ${jumlahSubjek} mata pelajaran; ${bilanganGagal} mata pelajaran memerlukan pemulihan.`;
  }

  const examConfig = db.TETAPAN.senaraiPeperiksaan.find(
    (e) => e.kod.toUpperCase() === jenisPeperiksaan.toUpperCase()
  );

  const examProfile = student.examProfiles?.[getExamKey(tahun, jenisPeperiksaan)];
  const firstWithComment = sortedResults.find((r) => r.ulasanGuru && r.ulasanGuru.trim() !== '');
  const firstWithAttendance = sortedResults.find((r) => r.kehadiran && r.kehadiran.trim() !== '');
  const firstWithAbsentDays = sortedResults.find(
    (r) => r.jumlahHariTidakHadir !== undefined && r.jumlahHariTidakHadir.trim() !== ''
  );
  const firstWithClassRank = sortedResults.find((r) => r.kedudukanKelas && r.kedudukanKelas.trim() !== '');
  const firstWithFormRank = sortedResults.find((r) => r.kedudukanTingkatan && r.kedudukanTingkatan.trim() !== '');

  return {
    maklumatMurid: {
      nama: examStudent.nama,
      noIcBertopeng: maskIcNumber(student.noIc),
      tingkatan: examStudent.tingkatan,
      kelas: examStudent.kelas,
      pakej: examStudent.pakej,
      emelDelima: examStudent.emelDelima,
      namaPeperiksaan: examConfig ? examConfig.nama : jenisPeperiksaan,
      kodPeperiksaan: jenisPeperiksaan,
      tahunPeperiksaan: tahun,
      guruKelas: examStudent.guruKelas,
      kehadiran: firstWithAttendance?.kehadiran || examProfile?.kehadiran,
      jumlahHariTidakHadir: firstWithAbsentDays?.jumlahHariTidakHadir ?? examProfile?.jumlahHariTidakHadir,
      kedudukanKelas: firstWithClassRank?.kedudukanKelas || examProfile?.kedudukanKelas,
      kedudukanTingkatan: firstWithFormRank?.kedudukanTingkatan || examProfile?.kedudukanTingkatan,
      kelasTahunDepan: examStudent.kelasTahunDepan,
      ulasanGuru: firstWithComment?.ulasanGuru || examProfile?.ulasanGuru,
    },
    keputusan: rows,
    rumusan: {
      jumlahSubjek,
      bilanganLulus,
      bilanganGagal,
      bilanganTidakHadir,
      purataMarkah,
      gredPurata,
      ringkasanGred,
      ringkasanPencapaian,
    },
    tetapanSekolah: {
      namaSekolah: db.TETAPAN.namaSekolah,
      alamatSekolah: db.TETAPAN.alamatSekolah,
      logoUrl: db.TETAPAN.logoUrl,
    },
    tarikhJana: new Date().toISOString(),
  };
}

export function getAdminStats(db: DatabaseSchema): AdminStats {
  const studentsWithResults = new Set(db.KEPUTUSAN.map((k) => k.muridId));
  return {
    jumlahMurid: db.MURID.length,
    jumlahMuridAdaKeputusan: studentsWithResults.size,
    jumlahRekodKeputusan: db.KEPUTUSAN.length,
    jumlahSubjekAktif: db.SUBJEK.filter((s) => s.aktif).length,
    tarikhKemasKiniTerakhir: db.TETAPAN.lastUpdated,
    hasGasConnection: Boolean(db.TETAPAN.gasWebAppUrl && db.TETAPAN.gasWebAppUrl.startsWith('https://')),
  };
}

export function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const usedSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, usedSalt, 64).toString('hex');
  return { hash: derived, salt: usedSalt };
}

export function verifyPassword(password: string, storedHash: string, salt: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(storedHash, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

const SESSION_SECRET_FILE = path.join(DATA_DIR, '.session-secret');
let cachedFallbackSecret: string | null = null;

function getSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim() !== '') {
    return process.env.SESSION_SECRET.trim();
  }
  if (cachedFallbackSecret) return cachedFallbackSecret;
  ensureDirs();
  try {
    if (fs.existsSync(SESSION_SECRET_FILE)) {
      const saved = fs.readFileSync(SESSION_SECRET_FILE, 'utf-8').trim();
      if (saved.length >= 32) {
        cachedFallbackSecret = saved;
        return saved;
      }
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SESSION_SECRET_FILE, generated, { encoding: 'utf-8', mode: 0o600 });
    cachedFallbackSecret = generated;
    return generated;
  } catch {
    cachedFallbackSecret = crypto.randomBytes(32).toString('hex');
    return cachedFallbackSecret;
  }
}

export interface AdminTokenPayload {
  id: string;
  username: string;
  nama: string;
  peranan: 'SUPER_ADMIN' | 'PENTADBIR';
  exp: number;
}

export function signAdminToken(payload: Omit<AdminTokenPayload, 'exp'>): string {
  const fullPayload: AdminTokenPayload = {
    ...payload,
    exp: Date.now() + 8 * 60 * 60 * 1000, // 8 jam
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyAdminToken(token: string): AdminTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as AdminTokenPayload;
    if (!parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function sanitizeAdminRecord(admin: AdminUserRecord): Omit<AdminUserRecord, 'passwordHash' | 'passwordSalt'> {
  const { passwordHash: _ph, passwordSalt: _ps, ...rest } = admin;
  return rest;
}

export function validateGasWebAppUrl(url: string): boolean {
  if (!url) return true; // empty clears connection
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'script.google.com' || host === 'script.googleusercontent.com';
  } catch {
    return false;
  }
}

export function getEnvGasWebAppUrl(): string {
  const raw = (process.env.GAS_WEB_APP_URL || '').trim();
  if (!raw || !validateGasWebAppUrl(raw)) return '';
  return raw;
}

export function getEffectiveGasWebAppUrl(db: DatabaseSchema): string {
  const saved = (db.TETAPAN.gasWebAppUrl || '').trim();
  if (saved && validateGasWebAppUrl(saved)) return saved;
  return getEnvGasWebAppUrl();
}

export function hasCustomDatabaseData(db: DatabaseSchema): boolean {
  const hasRealStudent = db.MURID.some((m) => !m.isDummy);
  const hasExtraStudents = db.MURID.length > 12;
  const hasExamProfiles = db.MURID.some(
    (m) => m.examProfiles && Object.keys(m.examProfiles).length > 0
  );
  const hasCsvLinks = (db.TETAPAN.csvDriveLinks || []).length > 0;
  const hasCustomResults = db.KEPUTUSAN.some((r) => !/^res-\d+$/.test(r.id));
  return hasRealStudent || hasExtraStudents || hasExamProfiles || hasCsvLinks || hasCustomResults;
}

const DATA_MUTATION_LOG_ACTIONS = new Set([
  'TAMBAH MURID',
  'KEMAS KINI MURID',
  'PADAM MURID',
  'PADAM MURID PUKAL',
  'PULIH DATA UJIAN',
  'KEMAS KINI KEPUTUSAN',
  'KEMAS KINI BERKUMPULAN',
  'PADAM KEPUTUSAN',
  'IMPORT DATA CSV',
  'SEGERAK CSV DRIVE',
  'PAUTAN CSV DRIVE',
  'PADAM PAUTAN CSV',
  'KEMAS KINI TETAPAN',
  'MUAT NAIK LOGO',
  'PULIH PANGKALAN DATA',
]);

export function isFreshSeedDatabase(db: DatabaseSchema): boolean {
  if (hasCustomDatabaseData(db)) return false;
  if (db.MURID.length !== 12) return false;
  const logs = db.LOG_AKTIVITI || [];
  return !logs.some((l) => DATA_MUTATION_LOG_ACTIONS.has(l.tindakan));
}

export function restoreDatabaseFromPayload(
  rawPayload: unknown,
  adminNama: string,
  options?: { sourceLabel?: string; preserveCurrentAdmins?: boolean }
): { studentCount: number; resultCount: number; examDatasetCount: number } {
  if (!rawPayload || typeof rawPayload !== 'object') {
    throw new Error('Format fail sandaran tidak sah (bukan objek JSON).');
  }
  const candidate = rawPayload as Partial<DatabaseSchema>;
  if (!Array.isArray(candidate.MURID) || !Array.isArray(candidate.KEPUTUSAN)) {
    throw new Error('Fail sandaran tidak lengkap: senarai MURID dan KEPUTUSAN diperlukan.');
  }

  const currentDb = loadDatabase();
  if (hasCustomDatabaseData(currentDb)) {
    try {
      ensureDirs();
      const safeTimestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const prePath = path.join(BACKUP_DIR, `PRA_PEMULIHAN_${safeTimestamp}.json`);
      fs.writeFileSync(prePath, JSON.stringify(currentDb, null, 2), 'utf-8');
    } catch {
      // Non-fatal if pre-restore backup fails
    }
  }

  const normalizeRestoredIc = (raw: string) => {
    const digits = String(raw || '').replace(/^'+/, '').replace(/[\s-]/g, '').trim();
    return /^\d{11}$/.test(digits) ? `0${digits}` : digits;
  };

  const normalizedStudents: StudentRecord[] = candidate.MURID.filter(
    (m): m is StudentRecord => Boolean(m && typeof m === 'object' && m.id && m.nama)
  ).map((m) => ({
    ...m,
    id: String(m.id),
    idMurid: String(m.idMurid || ''),
    nama: String(m.nama).trim().toUpperCase(),
    noIc: normalizeRestoredIc(m.noIc),
    tingkatan: String(m.tingkatan || 'Tingkatan 5').trim(),
    kelas: String(m.kelas || 'UMUM').trim().toUpperCase(),
    pakej: String(m.pakej || 'Aliran Umum').trim(),
    emelDelima: m.emelDelima ? String(m.emelDelima).trim() : '',
    guruKelas: m.guruKelas ? String(m.guruKelas).trim() : '',
    kelasTahunDepan: m.kelasTahunDepan ? String(m.kelasTahunDepan).trim().toUpperCase() : '',
    isDummy: Boolean(m.isDummy),
  }));

  const validStudentIds = new Set(normalizedStudents.map((s) => s.id));
  const normalizedResults: ResultRecord[] = candidate.KEPUTUSAN.filter(
    (r): r is ResultRecord =>
      Boolean(r && typeof r === 'object' && r.id && r.muridId && validStudentIds.has(String(r.muridId)))
  ).map((r) => ({
    ...r,
    id: String(r.id),
    muridId: String(r.muridId),
    tahun: String(r.tahun || '2026').trim(),
    jenisPeperiksaan: String(r.jenisPeperiksaan || 'UASA').trim().toUpperCase(),
    subjekKod: String(r.subjekKod || '').trim().toUpperCase(),
    subjekNama: String(r.subjekNama || r.subjekKod || '').trim(),
    markah:
      r.markah === 'TH' || String(r.markah).toUpperCase() === 'TH'
        ? 'TH'
        : Math.max(0, Math.min(100, Math.round(Number(r.markah) || 0))),
    gred: String(r.gred || '').trim().toUpperCase(),
    updatedAt: r.updatedAt || new Date().toISOString(),
  }));

  const incomingSettings =
    candidate.TETAPAN && typeof candidate.TETAPAN === 'object' ? candidate.TETAPAN : ({} as Partial<PortalSettings>);
  const resolvedGasUrl =
    (incomingSettings.gasWebAppUrl && validateGasWebAppUrl(incomingSettings.gasWebAppUrl)
      ? incomingSettings.gasWebAppUrl
      : '') ||
    currentDb.TETAPAN.gasWebAppUrl ||
    getEnvGasWebAppUrl();

  const nextSettings: PortalSettings = {
    namaSekolah: incomingSettings.namaSekolah || currentDb.TETAPAN.namaSekolah,
    alamatSekolah: incomingSettings.alamatSekolah || currentDb.TETAPAN.alamatSekolah,
    logoUrl: incomingSettings.logoUrl || currentDb.TETAPAN.logoUrl,
    senaraiTahun:
      Array.isArray(incomingSettings.senaraiTahun) && incomingSettings.senaraiTahun.length > 0
        ? incomingSettings.senaraiTahun.map((y) => String(y).trim()).filter(Boolean)
        : currentDb.TETAPAN.senaraiTahun,
    senaraiPeperiksaan:
      Array.isArray(incomingSettings.senaraiPeperiksaan) && incomingSettings.senaraiPeperiksaan.length > 0
        ? incomingSettings.senaraiPeperiksaan
        : currentDb.TETAPAN.senaraiPeperiksaan,
    skalaGred:
      Array.isArray(incomingSettings.skalaGred) && incomingSettings.skalaGred.length > 0
        ? incomingSettings.skalaGred
        : currentDb.TETAPAN.skalaGred,
    skalaGredMenengahRendah:
      Array.isArray(incomingSettings.skalaGredMenengahRendah) &&
      incomingSettings.skalaGredMenengahRendah.length > 0
        ? incomingSettings.skalaGredMenengahRendah
        : currentDb.TETAPAN.skalaGredMenengahRendah || DEFAULT_LOWER_SECONDARY_GRADE_SCALE,
    gasWebAppUrl: resolvedGasUrl,
    csvDriveLinks: Array.isArray(incomingSettings.csvDriveLinks)
      ? incomingSettings.csvDriveLinks
      : currentDb.TETAPAN.csvDriveLinks || [],
    lastUpdated: new Date().toISOString(),
  };

  const nextSubjects =
    Array.isArray(candidate.SUBJEK) && candidate.SUBJEK.length > 0 ? candidate.SUBJEK : currentDb.SUBJEK;

  const preserveAdmins = options?.preserveCurrentAdmins !== false;
  const nextAdmins =
    preserveAdmins && currentDb.PENTADBIR.length > 0
      ? currentDb.PENTADBIR
      : Array.isArray(candidate.PENTADBIR) && candidate.PENTADBIR.length > 0
      ? candidate.PENTADBIR
      : currentDb.PENTADBIR;

  const nextLogs = Array.isArray(candidate.LOG_AKTIVITI)
    ? candidate.LOG_AKTIVITI.slice(0, 450)
    : [...currentDb.LOG_AKTIVITI.slice(0, 450)];

  const nextDb: DatabaseSchema = {
    MURID: normalizedStudents,
    KEPUTUSAN: normalizedResults,
    SUBJEK: nextSubjects,
    TETAPAN: nextSettings,
    PENTADBIR: nextAdmins,
    LOG_AKTIVITI: nextLogs,
  };
  fixMisclassifiedPeralihanRecords(nextDb);

  const sourceLabel = options?.sourceLabel || 'Sandaran JSON';
  appendLog(
    nextDb,
    adminNama,
    'PULIH PANGKALAN DATA',
    `Memulihkan ${normalizedStudents.length} murid dan ${normalizedResults.length} rekod markah daripada ${sourceLabel}.`
  );
  saveDatabase(nextDb);
  writeRollingSafetyBackup(nextDb);

  const examDatasetCount = buildExamDatasetSummaries(nextDb).length;
  return {
    studentCount: normalizedStudents.length,
    resultCount: normalizedResults.length,
    examDatasetCount,
  };
}

export async function syncDatabaseToGasIfConfigured(
  db: DatabaseSchema
): Promise<{ ok: boolean; skipped?: boolean; error?: string; response?: unknown }> {
  const url = getEffectiveGasWebAppUrl(db);
  if (!url) {
    return { ok: false, skipped: true };
  }

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({
        action: 'syncFromPortal',
        payload: {
          MURID: db.MURID,
          KEPUTUSAN: db.KEPUTUSAN,
          SUBJEK: db.SUBJEK,
          TETAPAN: db.TETAPAN,
          LOG_AKTIVITI: db.LOG_AKTIVITI.slice(0, 50),
        },
      }),
    });
    const text = await response.text();
    let parsed: any = {};
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { raw: text.slice(0, 300) };
    }
    if (!response.ok || parsed?.ok === false) {
      return {
        ok: false,
        error: parsed?.error || `Ralat HTTP ${response.status} daripada Google Apps Script.`,
        response: parsed,
      };
    }
    return { ok: true, response: parsed };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || 'Gagal menghubungi Google Apps Script.',
    };
  }
}

export async function pullDatabaseFromGas(
  adminNama: string
): Promise<{ studentCount: number; resultCount: number; examDatasetCount: number }> {
  const db = loadDatabase();
  const url = getEffectiveGasWebAppUrl(db);
  if (!url) {
    throw new Error('URL Web App Google Apps Script belum dikonfigurasikan.');
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(20000),
    body: JSON.stringify({ action: 'pullToPortal' }),
  });

  const text = await response.text();
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(
      'Google Apps Script memulangkan respons bukan JSON. Pastikan anda telah mengemas kini dan Deploy semula Code.gs versi terkini.'
    );
  }

  if (!response.ok || !data?.ok || !data?.payload) {
    throw new Error(
      data?.error ||
        'Gagal menarik pangkalan data daripada Google Sheets. Pastikan Code.gs menyokong tindakan pullToPortal.'
    );
  }

  return restoreDatabaseFromPayload(data.payload, adminNama, {
    sourceLabel: 'Google Sheets (GAS)',
    preserveCurrentAdmins: true,
  });
}

export async function tryPullDatabaseFromGasOnBoot(): Promise<void> {
  const db = loadDatabase();
  if (hasCustomDatabaseData(db)) return;
  const url = getEffectiveGasWebAppUrl(db);
  if (!url) return;

  try {
    const summary = await pullDatabaseFromGas('Sistem Auto-Pulih');
    console.log(
      `Auto-pulih Google Sheets berjaya: ${summary.studentCount} murid, ${summary.resultCount} rekod keputusan.`
    );
  } catch (err: any) {
    console.warn(`Auto-pulih Google Sheets dilangkau: ${err?.message || 'Ralat rangkaian'}`);
  }
}

export function sanitizeSettingsForAdmin(settings: PortalSettings): PortalSettings {
  return { ...settings };
}
