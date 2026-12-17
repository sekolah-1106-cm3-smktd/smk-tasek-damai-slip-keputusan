export interface ExamTypeConfig {
  kod: string;
  nama: string;
  aktif: boolean;
}

export interface GradeRule {
  gred: string;
  minMarkah: number;
  maxMarkah: number;
  lulus: boolean;
  nilaiGred: number;
  keterangan: string;
}

export interface SubjectRecord {
  kod: string;
  nama: string;
  kategori: 'TERAS' | 'ELEKTIF STEM' | 'ELEKTIF KEMANUSIAAN & SASTERA' | 'ALIRAN KEMAHIRAN';
  aktif: boolean;
}

export interface StudentExamProfile {
  tahun: string;
  jenisPeperiksaan: string;
  idMurid?: string;
  nama?: string;
  tingkatan: string;
  kelas: string;
  pakej: string;
  emelDelima?: string;
  guruKelas?: string;
  kelasTahunDepan?: string;
  kedudukanKelas?: string;
  kedudukanTingkatan?: string;
  kehadiran?: string;
  jumlahHariTidakHadir?: string;
  ulasanGuru?: string;
  updatedAt: string;
}

export interface StudentExamRef {
  tahun: string;
  jenisPeperiksaan: string;
  tingkatan: string;
  kelas: string;
  kelasTahunDepan?: string;
  subjectCount: number;
}

export interface ExamDatasetSummary {
  tahun: string;
  jenisPeperiksaan: string;
  studentCount: number;
  resultCount: number;
  formCounts?: Array<{ tingkatan: string; count: number }>;
}

export interface StudentRecord {
  id: string;
  idMurid: string;
  nama: string;
  noIc: string;
  tingkatan: string;
  kelas: string;
  pakej: string;
  emelDelima?: string;
  guruKelas?: string;
  kelasTahunDepan?: string;
  examProfiles?: Record<string, StudentExamProfile>;
  isDummy?: boolean;
}

export interface ResultRecord {
  id: string;
  muridId: string;
  tahun: string;
  jenisPeperiksaan: string;
  subjekKod: string;
  subjekNama: string;
  markah: number | 'TH';
  gred: string;
  idMurid?: string;
  namaMurid?: string;
  tingkatan?: string;
  kelas?: string;
  pakej?: string;
  emelDelima?: string;
  guruKelas?: string;
  ulasanGuru?: string;
  kehadiran?: string;
  jumlahHariTidakHadir?: string;
  kedudukanKelas?: string;
  kedudukanTingkatan?: string;
  kelasTahunDepan?: string;
  updatedAt: string;
}

export interface AdminUserRecord {
  id: string;
  username: string;
  nama: string;
  emel: string;
  peranan: 'SUPER_ADMIN' | 'PENTADBIR';
  passwordHash: string;
  passwordSalt: string;
  createdAt: string;
}

export interface ActivityLogRecord {
  id: string;
  timestamp: string;
  adminNama: string;
  tindakan: string;
  butiran: string;
}

export interface CsvDriveLinkConfig {
  id: string;
  tahun: string;
  jenisPeperiksaan: string;
  label: string;
  driveUrl: string;
  fileId?: string;
  autoSyncOnCheck: boolean;
  lastSyncedAt?: string;
  lastStatus?: string;
  lastError?: string;
  studentCount?: number;
}

export interface PortalSettings {
  namaSekolah: string;
  alamatSekolah: string;
  logoUrl: string;
  senaraiTahun: string[];
  senaraiPeperiksaan: ExamTypeConfig[];
  skalaGred: GradeRule[];
  skalaGredMenengahRendah?: GradeRule[];
  gasWebAppUrl: string;
  csvDriveLinks?: CsvDriveLinkConfig[];
  lastUpdated: string;
}

export interface DatabaseSchema {
  MURID: StudentRecord[];
  KEPUTUSAN: ResultRecord[];
  SUBJEK: SubjectRecord[];
  TETAPAN: PortalSettings;
  PENTADBIR: AdminUserRecord[];
  LOG_AKTIVITI: ActivityLogRecord[];
}

export interface SampleTestRecord {
  ic: string;
  tahun: string;
  exam: string;
  label: string;
}

export interface PublicPortalConfig {
  namaSekolah: string;
  alamatSekolah: string;
  logoUrl: string;
  senaraiTahun: string[];
  senaraiPeperiksaan: ExamTypeConfig[];
  sampleTestRecords?: SampleTestRecord[];
}

export interface SlipSubjectRow {
  bil: number;
  kod: string;
  mataPelajaran: string;
  markah: number | 'TH';
  gred: string;
  lulus: boolean;
}

export interface SlipSummary {
  jumlahSubjek: number;
  bilanganLulus: number;
  bilanganGagal: number;
  bilanganTidakHadir: number;
  purataMarkah: number;
  gredPurata: number;
  ringkasanGred: string;
  ringkasanPencapaian: string;
}

export interface StudentSlipResponse {
  maklumatMurid: {
    nama: string;
    noIcBertopeng: string;
    tingkatan: string;
    kelas: string;
    pakej: string;
    emelDelima?: string;
    namaPeperiksaan: string;
    kodPeperiksaan: string;
    tahunPeperiksaan: string;
    guruKelas?: string;
    kehadiran?: string;
    jumlahHariTidakHadir?: string;
    kedudukanKelas?: string;
    kedudukanTingkatan?: string;
    kelasTahunDepan?: string;
    ulasanGuru?: string;
  };
  keputusan: SlipSubjectRow[];
  rumusan: SlipSummary;
  tetapanSekolah: {
    namaSekolah: string;
    alamatSekolah: string;
    logoUrl: string;
  };
  tarikhJana: string;
}

export interface AdminStats {
  jumlahMurid: number;
  jumlahMuridAdaKeputusan: number;
  jumlahRekodKeputusan: number;
  jumlahSubjekAktif: number;
  tarikhKemasKiniTerakhir: string;
  hasGasConnection: boolean;
}

export type SchoolTier = 'MENENGAH_ATAS' | 'MENENGAH_RENDAH';

export interface TierGradeSummary {
  tier: SchoolTier;
  label: string;
  sublabel: string;
  gradeKeys: string[];
  muridCount: number;
  totalRekod: number;
  lulusCount: number;
  gagalCount: number;
  peratusLulus: number;
  purataMarkah: number;
  gredPurata: number;
  counts: Record<string, number>;
}

export interface FormGradeAnalysisRow {
  tingkatan: string;
  tier: SchoolTier;
  gradeKeys: string[];
  muridCount: number;
  totalRekod: number;
  lulusCount: number;
  gagalCount: number;
  peratusLulus: number;
  purataMarkah: number;
  gredPurata: number;
  counts: Record<string, number>;
}

export interface SubjectGradeAnalysisRow {
  kod: string;
  nama: string;
  tier: SchoolTier;
  gradeKeys: string[];
  calon: number;
  hadir: number;
  lulus: number;
  gagal: number;
  peratusLulus: number;
  purataMarkah: number;
  gredPurata: number;
  counts: Record<string, number>;
}

export interface FormSubjectGradeGroup {
  tingkatan: string;
  tier: SchoolTier;
  gradeKeys: string[];
  subjects: SubjectGradeAnalysisRow[];
}

