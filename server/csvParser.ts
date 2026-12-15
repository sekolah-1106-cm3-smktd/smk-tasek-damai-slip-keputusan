import crypto from 'crypto';
import type { DatabaseSchema, StudentExamProfile, StudentRecord } from '../src/types';
import { getExamKey } from './db';
import { computeGradeFromScale, getGradeScaleForStudent } from './seed';

/**
 * RFC-4180 compliant CSV parser supporting quoted newlines and escaped quotes,
 * plus Google Drive CSV link normalizer & importer for both standard portal CSV
 * and school RESULT_UASA_DAN_PAT CSV format.
 */

export function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  const cleanText = csvText.replace(/^\uFEFF/, '');

  for (let i = 0; i < cleanText.length; i++) {
    const char = cleanText[i];
    const nextChar = cleanText[i + 1];

    if (inQuotes) {
      if (char === '"' && nextChar === '"') {
        currentCell += '"';
        i++;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        currentCell += char;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
      } else if (char === ',') {
        currentRow.push(currentCell.trim());
        currentCell = '';
      } else if (char === '\r' && nextChar === '\n') {
        currentRow.push(currentCell.trim());
        rows.push(currentRow);
        currentRow = [];
        currentCell = '';
        i++;
      } else if (char === '\n' || char === '\r') {
        currentRow.push(currentCell.trim());
        rows.push(currentRow);
        currentRow = [];
        currentCell = '';
      } else {
        currentCell += char;
      }
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    rows.push(currentRow);
  }

  return rows.filter((row) => row.some((cell) => cell !== ''));
}

export const CSV_SUBJECT_HEADER_MAP: Record<string, { kod: string; nama: string }> = {
  'BAHASA MELAYU': { kod: 'BM', nama: 'Bahasa Melayu' },
  'BAHASA INGGERIS': { kod: 'BI', nama: 'Bahasa Inggeris' },
  'MATEMATIK': { kod: 'MAT', nama: 'Matematik' },
  'SEJARAH': { kod: 'SEJ', nama: 'Sejarah' },
  'PENDIDIKAN ISLAM': { kod: 'PI', nama: 'Pendidikan Islam' },
  'PENDIDIKAN MORAL': { kod: 'PM', nama: 'Pendidikan Moral' },
  'FIZIK': { kod: 'FIZ', nama: 'Fizik' },
  'KIMIA': { kod: 'KIM', nama: 'Kimia' },
  'BIOLOGI': { kod: 'BIO', nama: 'Biologi' },
  'MATEMATIK TAMBAHAN': { kod: 'MT', nama: 'Matematik Tambahan' },
  'PERNIAGAAN': { kod: 'PN', nama: 'Perniagaan' },
  'PRINSIP PERAKAUNAN': { kod: 'PA', nama: 'Prinsip Perakaunan' },
  'REKA BENTUK TEKNOLOGI': { kod: 'RBT', nama: 'Reka Bentuk Teknologi' },
  'REKA BENTUK DAN TEKNOLOGI': { kod: 'RBT', nama: 'Reka Bentuk Teknologi' },
  'GEOGRAFI': { kod: 'GEO', nama: 'Geografi' },
  'KESUSASTERAAN MELAYU KOMUNIKATIF': { kod: 'KMK', nama: 'Kesusasteraan Melayu Komunikatif' },
  'BAHASA TAMIL': { kod: 'BT', nama: 'Bahasa Tamil' },
  'AMALAN BAHASA MELAYU': { kod: 'ABM', nama: 'Amalan Bahasa Melayu' },
  'KESUSASTERAAN TAMIL': { kod: 'KT', nama: 'Kesusasteraan Tamil' },
  'MATEMATIK ALIRAN KEMAHIRAN': { kod: 'MAK', nama: 'Matematik Aliran Kemahiran' },
  'PENDIDIKAN ISLAM ALIRAN KEMAHIRAN': { kod: 'PIAK', nama: 'Pendidikan Islam Aliran Kemahiran' },
  'PENDIDIKAN MORAL ALIRAN KEMAHIRAN': { kod: 'PMAK', nama: 'Pendidikan Moral Aliran Kemahiran' },
  'SAINS': { kod: 'SNS', nama: 'Sains' },
  'PENDIDIKAN SENI VISUAL': { kod: 'PSV', nama: 'Pendidikan Seni Visual' },
  'PENDIDIKAN JASMANI DAN PENDIDIKAN KESIHATAN': { kod: 'PJPK', nama: 'Pendidikan Jasmani dan Pendidikan Kesihatan' },
};

export function inferTingkatanFromKelas(kelas: string): string {
  const match = kelas.trim().match(/^([1-5]|P)/i);
  if (!match) return 'Tingkatan 5';
  const token = match[1].toUpperCase();
  if (token === 'P') return 'Peralihan';
  return `Tingkatan ${token}`;
}

export function inferPakejFromKelas(kelas: string): string {
  const upper = kelas.toUpperCase();
  if (upper.includes('STEM')) return 'Aliran STEM';
  if (upper.includes('AK')) return 'Aliran Perakaunan & Perniagaan';
  if (upper.includes('BS')) return 'Aliran Perniagaan & Sains Sosial';
  if (upper.includes('PVMA')) return 'Aliran Kemahiran (PVMA)';
  if (upper.includes('SM')) return 'Aliran Sastera & Kemanusiaan';
  if (upper.includes('SV')) return 'Aliran Seni Visual';
  return 'Aliran Umum';
}

const ALLOWED_DRIVE_HOSTS = new Set([
  'drive.google.com',
  'docs.google.com',
  'drive.usercontent.google.com',
]);

function isAllowedGoogleRedirectHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return ALLOWED_DRIVE_HOSTS.has(lower) || lower.endsWith('.googleusercontent.com');
}

export interface ParsedDriveCsvUrl {
  fileId: string | null;
  downloadUrl: string;
  sourceType: 'drive_file' | 'google_sheet';
  error?: string;
}

export function parseGoogleDriveCsvUrl(input: string): ParsedDriveCsvUrl {
  const raw = (input || '').trim();
  if (!raw) {
    return {
      fileId: null,
      downloadUrl: '',
      sourceType: 'drive_file',
      error: 'Sila masukkan pautan atau ID fail CSV Google Drive.',
    };
  }

  // Allow direct raw Google Drive File ID (alphanumeric, - and _, min 15 chars)
  if (/^[a-zA-Z0-9_-]{15,}$/.test(raw)) {
    return {
      fileId: raw,
      downloadUrl: `https://drive.google.com/uc?export=download&id=${encodeURIComponent(raw)}`,
      sourceType: 'drive_file',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return {
      fileId: null,
      downloadUrl: '',
      sourceType: 'drive_file',
      error: 'Format pautan Google Drive tidak sah.',
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      fileId: null,
      downloadUrl: '',
      sourceType: 'drive_file',
      error: 'Pautan mestilah menggunakan protokol HTTPS yang selamat.',
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_DRIVE_HOSTS.has(host)) {
    return {
      fileId: null,
      downloadUrl: '',
      sourceType: 'drive_file',
      error:
        'Hanya pautan rasmi Google Drive (drive.google.com) atau Google Sheets (docs.google.com) dibenarkan.',
    };
  }

  if (host === 'docs.google.com') {
    const sheetMatch = parsed.pathname.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
    if (!sheetMatch) {
      return {
        fileId: null,
        downloadUrl: '',
        sourceType: 'google_sheet',
        error: 'Pautan Google Sheets tidak mengandungi ID hamparan yang sah.',
      };
    }
    const fileId = sheetMatch[1];
    const gidFromQuery = parsed.searchParams.get('gid');
    const gidFromHash = parsed.hash.match(/gid=(\d+)/)?.[1];
    const gid = gidFromQuery || gidFromHash;
    const downloadUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
      fileId
    )}/export?format=csv${gid ? `&gid=${encodeURIComponent(gid)}` : ''}`;
    return { fileId, downloadUrl, sourceType: 'google_sheet' };
  }

  const fileMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  const queryId = parsed.searchParams.get('id');
  const fileId = fileMatch?.[1] || (queryId && /^[a-zA-Z0-9_-]{10,}$/.test(queryId) ? queryId : null);

  if (!fileId) {
    return {
      fileId: null,
      downloadUrl: '',
      sourceType: 'drive_file',
      error: 'Pautan Google Drive tidak mengandungi ID fail yang sah.',
    };
  }

  return {
    fileId,
    downloadUrl: `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`,
    sourceType: 'drive_file',
  };
}

const MAX_CSV_BYTES = 10 * 1024 * 1024;

export async function fetchCsvFromGoogleDrive(inputUrl: string): Promise<{
  csvText: string;
  fileId: string | null;
  downloadUrl: string;
}> {
  const parsed = parseGoogleDriveCsvUrl(inputUrl);
  if (parsed.error || !parsed.downloadUrl) {
    throw new Error(parsed.error || 'Pautan Google Drive tidak sah.');
  }

  const fetchValidated = async (targetUrl: string): Promise<string> => {
    const res = await fetch(targetUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(15000),
      headers: {
        Accept: 'text/csv,text/plain,*/*',
      },
    });

    if (res.url) {
      const finalUrl = new URL(res.url);
      if (finalUrl.protocol !== 'https:' || !isAllowedGoogleRedirectHost(finalUrl.hostname)) {
        throw new Error('Ubah hala pautan fail tidak menuju ke domain Google yang sah.');
      }
    }

    if (!res.ok) {
      if (res.status === 401 || res.status === 403 || res.status === 404) {
        throw new Error(
          'Fail CSV Google Drive tidak ditemui atau tiada akses awam. Pastikan tetapan perkongsian fail ialah "Sesiapa yang mempunyai pautan (Viewer)".'
        );
      }
      throw new Error(`Gagal memuat turun fail CSV dari Google Drive (Kod HTTP ${res.status}).`);
    }

    const text = await res.text();
    if (Buffer.byteLength(text, 'utf-8') > MAX_CSV_BYTES) {
      throw new Error('Saiz fail CSV melebihi had maksimum 10MB.');
    }
    return text;
  };

  let body = await fetchValidated(parsed.downloadUrl);
  const trimmedHead = body.trimStart().slice(0, 300).toLowerCase();

  if (trimmedHead.startsWith('<!doctype html') || trimmedHead.startsWith('<html')) {
    // Handle Google Drive large-file download warning confirmation token if present
    const confirmMatch = body.match(/name="confirm"\s+value="([^"]+)"/i) || body.match(/[?&]confirm=([a-zA-Z0-9_-]+)/);
    const uuidMatch = body.match(/name="uuid"\s+value="([^"]+)"/i);
    if (parsed.fileId && confirmMatch) {
      const confirmUrl = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(
        parsed.fileId
      )}&export=download&confirm=${encodeURIComponent(confirmMatch[1])}${
        uuidMatch ? `&uuid=${encodeURIComponent(uuidMatch[1])}` : ''
      }`;
      body = await fetchValidated(confirmUrl);
    }
  }

  const recheckHead = body.trimStart().slice(0, 300).toLowerCase();
  if (recheckHead.startsWith('<!doctype html') || recheckHead.startsWith('<html')) {
    throw new Error(
      'Fail CSV Google Drive memerlukan log masuk atau tidak dikongsi secara awam. Tukar perkongsian Google Drive kepada "Sesiapa yang mempunyai pautan (Viewer)" atau gunakan mod Google Apps Script.'
    );
  }

  return {
    csvText: body,
    fileId: parsed.fileId,
    downloadUrl: parsed.downloadUrl,
  };
}

export interface CsvImportSummary {
  importedStudents: number;
  updatedStudents: number;
  importedResults: number;
  skippedRows: number;
  totalValidStudents: number;
  syncedStudentIds: string[];
}

export function importCsvIntoDatabase(
  db: DatabaseSchema,
  options: {
    csvText: string;
    tahun: string;
    jenisPeperiksaan: string;
    markAsDummy?: boolean;
  }
): CsvImportSummary {
  const { csvText, tahun, jenisPeperiksaan, markAsDummy } = options;
  const parsedRows = parseCsvRows(csvText);
  if (parsedRows.length < 2) {
    throw new Error('Fail CSV kosong atau tidak mengandungi baris data.');
  }

  const headers = parsedRows[0].map((h) => h.trim().toUpperCase());
  const now = new Date().toISOString();

  const colIdx = {
    idMurid: headers.findIndex((h) => h === 'ID MURID' || h === 'ID_MURID'),
    nama: headers.findIndex((h) => h === 'NAMA PELAJAR' || h === 'NAMA MURID' || h === 'NAMA'),
    ic: headers.findIndex((h) => h === 'IC MURID' || h === 'NO IC' || h === 'NO. KP' || h === 'IC'),
    emel: headers.findIndex((h) => h.includes('E-MEL') || h.includes('EMEL DELIMA') || h.includes('EMAIL')),
    kelas: headers.findIndex((h) => h === 'KELAS'),
    kelasTahunDepan: headers.findIndex(
      (h) =>
        h === 'KELAS TAHUN DEPAN' ||
        h === 'KELAS TAHUN HADAPAN' ||
        h === 'KELAS BAHARU' ||
        h === 'KELAS PENEMPATAN' ||
        h.includes('KELAS TAHUN DEPAN') ||
        h.includes('KELAS TAHUN HADAPAN')
    ),
    kehadiran: headers.findIndex((h) => h.startsWith('KEHADIRAN')),
    jumlahHariTidakHadir: headers.findIndex(
      (h) => h === 'JUMLAH HARI TIDAK HADIR' || h === 'HARI TIDAK HADIR' || h === 'TIDAK HADIR'
    ),
    kedudukanKelas: headers.findIndex((h) => h === 'KEDUDUKAN DALAM KELAS'),
    jumlahMurid: headers.findIndex((h) => h === 'JUMLAH MURID'),
    kedudukanTingkatan: headers.findIndex((h) => h === 'KEDUDUKAN DALAM TINGKATAN'),
    guruKelas: headers.findIndex((h) => h === 'GURU KELAS'),
    ulasan: headers.findIndex((h) => h === 'ULASAN GURU KELAS' || h === 'ULASAN'),
  };

  if (colIdx.nama === -1 || colIdx.ic === -1) {
    throw new Error(
      'Lajur wajib NAMA PELAJAR/NAMA MURID dan IC MURID/NO IC tidak ditemui dalam fail CSV.'
    );
  }

  const subjectCols: Array<{ markCol: number; gradeCol: number; kod: string; nama: string }> = [];
  for (const [headerName, meta] of Object.entries(CSV_SUBJECT_HEADER_MAP)) {
    const markCol = headers.findIndex((h) => h === headerName);
    if (markCol !== -1) {
      let gradeCol = headers.findIndex(
        (h) => h === `${headerName}GRED` || h === `${headerName} GRED`
      );
      if (gradeCol === -1 && headers[markCol + 1]?.includes('GRED')) {
        gradeCol = markCol + 1;
      }
      subjectCols.push({ markCol, gradeCol, kod: meta.kod, nama: meta.nama });
    }
  }

  const normalizeIcLocal = (raw: string) => {
    const digits = raw.replace(/^'+/, '').replace(/[\s-]/g, '').trim();
    if (/^\d{11}$/.test(digits)) {
      return `0${digits}`;
    }
    return digits;
  };
  let importedStudents = 0;
  let updatedStudents = 0;
  let importedResults = 0;
  let skippedRows = 0;
  const syncedStudentIdSet = new Set<string>();

  const cleanTahun = String(tahun).trim();
  const cleanExam = String(jenisPeperiksaan).trim().toUpperCase();
  const examKey = getExamKey(cleanTahun, cleanExam);

  for (let r = 1; r < parsedRows.length; r++) {
    const row = parsedRows[r];
    const rawName = (row[colIdx.nama] || '').trim();
    const rawIc = normalizeIcLocal(row[colIdx.ic] || '');
    if (!rawName || !/^\d{12}$/.test(rawIc)) {
      skippedRows++;
      continue;
    }

    const kelas = colIdx.kelas !== -1 ? (row[colIdx.kelas] || '').trim().toUpperCase() : 'UMUM';
    const kelasTahunDepan =
      colIdx.kelasTahunDepan !== -1 ? (row[colIdx.kelasTahunDepan] || '').trim().toUpperCase() : '';
    const tingkatan = inferTingkatanFromKelas(kelas);
    const pakej = inferPakejFromKelas(kelas);
    const emelDelima = colIdx.emel !== -1 ? (row[colIdx.emel] || '').trim() : '';
    const guruKelas = colIdx.guruKelas !== -1 ? (row[colIdx.guruKelas] || '').trim() : '';
    const rowIdMurid =
      colIdx.idMurid !== -1 && row[colIdx.idMurid] ? row[colIdx.idMurid].trim() : `CSV-${r}`;
    const upperName = rawName.toUpperCase();

    const ulasanGuru = colIdx.ulasan !== -1 ? row[colIdx.ulasan] || '' : '';
    const kehadiran = colIdx.kehadiran !== -1 ? row[colIdx.kehadiran] || '' : '';
    let jumlahHariTidakHadir =
      colIdx.jumlahHariTidakHadir !== -1 ? (row[colIdx.jumlahHariTidakHadir] || '').trim() : '';
    if (!jumlahHariTidakHadir && kehadiran.includes('/')) {
      const parts = kehadiran.split('/').map((p) => Number(p.trim()));
      if (parts.length === 2 && !Number.isNaN(parts[0]) && !Number.isNaN(parts[1])) {
        jumlahHariTidakHadir = String(Math.max(0, parts[1] - parts[0]));
      }
    }
    const rawKedudukanKelas = colIdx.kedudukanKelas !== -1 ? (row[colIdx.kedudukanKelas] || '').trim() : '';
    const rawJumlahMurid = colIdx.jumlahMurid !== -1 ? (row[colIdx.jumlahMurid] || '').trim() : '';
    const kedudukanKelas =
      rawKedudukanKelas && rawJumlahMurid && !rawKedudukanKelas.includes('/')
        ? `${rawKedudukanKelas} / ${rawJumlahMurid}`
        : rawKedudukanKelas;
    const kedudukanTingkatan =
      colIdx.kedudukanTingkatan !== -1 ? (row[colIdx.kedudukanTingkatan] || '').trim() : '';

    let student: StudentRecord | undefined = db.MURID.find(
      (m) => normalizeIcLocal(m.noIc) === rawIc
    );

    const existingExamProfile = student?.examProfiles?.[examKey];
    const nextExamProfile: StudentExamProfile = {
      tahun: cleanTahun,
      jenisPeperiksaan: cleanExam,
      idMurid: rowIdMurid || existingExamProfile?.idMurid,
      nama: upperName,
      tingkatan,
      kelas: kelas || existingExamProfile?.kelas || 'UMUM',
      pakej,
      emelDelima: emelDelima || existingExamProfile?.emelDelima || '',
      guruKelas: guruKelas || existingExamProfile?.guruKelas || '',
      kelasTahunDepan: kelasTahunDepan || existingExamProfile?.kelasTahunDepan || '',
      kedudukanKelas: kedudukanKelas || existingExamProfile?.kedudukanKelas || '',
      kedudukanTingkatan: kedudukanTingkatan || existingExamProfile?.kedudukanTingkatan || '',
      kehadiran: kehadiran || existingExamProfile?.kehadiran || '',
      jumlahHariTidakHadir:
        jumlahHariTidakHadir !== ''
          ? jumlahHariTidakHadir
          : existingExamProfile?.jumlahHariTidakHadir || '',
      ulasanGuru: ulasanGuru || existingExamProfile?.ulasanGuru || '',
      updatedAt: now,
    };

    if (!student) {
      student = {
        id: `stu-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        idMurid: rowIdMurid,
        nama: upperName,
        noIc: rawIc,
        tingkatan,
        kelas,
        pakej,
        emelDelima,
        guruKelas,
        kelasTahunDepan,
        examProfiles: {
          [examKey]: nextExamProfile,
        },
        isDummy: Boolean(markAsDummy),
      };
      db.MURID.push(student);
      importedStudents++;
    } else {
      student.nama = upperName;
      student.kelas = kelas || student.kelas;
      student.tingkatan = tingkatan;
      student.pakej = pakej;
      if (colIdx.idMurid !== -1 && row[colIdx.idMurid]) {
        student.idMurid = rowIdMurid;
      }
      if (emelDelima) {
        student.emelDelima = emelDelima;
      }
      if (guruKelas) {
        student.guruKelas = guruKelas;
      }
      if (kelasTahunDepan) {
        student.kelasTahunDepan = kelasTahunDepan;
      }
      student.examProfiles = {
        ...(student.examProfiles || {}),
        [examKey]: nextExamProfile,
      };
      if (markAsDummy !== undefined) {
        student.isDummy = Boolean(markAsDummy);
      }
      updatedStudents++;
    }

    syncedStudentIdSet.add(student.id);

    for (const sc of subjectCols) {
      const rawMark = (row[sc.markCol] || '').trim();
      if (rawMark === '') continue;

      let markah: number | 'TH' = 'TH';
      if (rawMark.toUpperCase() !== 'TH') {
        const num = Number(rawMark);
        if (Number.isNaN(num)) continue;
        markah = Math.max(0, Math.min(100, Math.round(num)));
      }

      const rawGrade = sc.gradeCol !== -1 ? (row[sc.gradeCol] || '').trim().toUpperCase() : '';
      const activeScale = getGradeScaleForStudent(tingkatan, db.TETAPAN);
      const gred = rawGrade || computeGradeFromScale(markah, activeScale);

      const existingIdx = db.KEPUTUSAN.findIndex(
        (k) =>
          k.muridId === student!.id &&
          k.tahun === cleanTahun &&
          k.jenisPeperiksaan.toUpperCase() === cleanExam &&
          k.subjekKod === sc.kod
      );

      if (existingIdx !== -1) {
        db.KEPUTUSAN[existingIdx] = {
          ...db.KEPUTUSAN[existingIdx],
          markah,
          gred,
          idMurid: nextExamProfile.idMurid,
          namaMurid: nextExamProfile.nama,
          tingkatan: nextExamProfile.tingkatan,
          kelas: nextExamProfile.kelas,
          pakej: nextExamProfile.pakej,
          emelDelima: nextExamProfile.emelDelima,
          guruKelas: nextExamProfile.guruKelas,
          ulasanGuru,
          kehadiran,
          jumlahHariTidakHadir,
          kedudukanKelas,
          kedudukanTingkatan,
          kelasTahunDepan: kelasTahunDepan || db.KEPUTUSAN[existingIdx].kelasTahunDepan,
          updatedAt: now,
        };
      } else {
        db.KEPUTUSAN.push({
          id: `res-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
          muridId: student.id,
          tahun: cleanTahun,
          jenisPeperiksaan: cleanExam,
          subjekKod: sc.kod,
          subjekNama: sc.nama,
          markah,
          gred,
          idMurid: nextExamProfile.idMurid,
          namaMurid: nextExamProfile.nama,
          tingkatan: nextExamProfile.tingkatan,
          kelas: nextExamProfile.kelas,
          pakej: nextExamProfile.pakej,
          emelDelima: nextExamProfile.emelDelima,
          guruKelas: nextExamProfile.guruKelas,
          ulasanGuru,
          kehadiran,
          jumlahHariTidakHadir,
          kedudukanKelas,
          kedudukanTingkatan,
          kelasTahunDepan,
          updatedAt: now,
        });
      }
      importedResults++;
    }
  }

  return {
    importedStudents,
    updatedStudents,
    importedResults,
    skippedRows,
    totalValidStudents: syncedStudentIdSet.size,
    syncedStudentIds: Array.from(syncedStudentIdSet),
  };
}
