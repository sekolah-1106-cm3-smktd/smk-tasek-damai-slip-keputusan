import type { DatabaseSchema, ExamTypeConfig, GradeRule, ResultRecord, StudentRecord, SubjectRecord } from '../src/types';

export const DEFAULT_EXAMS: ExamTypeConfig[] = [
  { kod: 'UPSA', nama: 'Ujian Pertengahan Tahun Sesi Akademik (UPSA)', aktif: true },
  { kod: 'PPTSA', nama: 'Peperiksaan Pertengahan Tahun Sesi Akademik (PPTSA)', aktif: true },
  { kod: 'PERCUBAAN SPM', nama: 'Peperiksaan Percubaan SPM', aktif: true },
  { kod: 'UASA', nama: 'Ujian Akhir Sesi Akademik (UASA)', aktif: true },
  { kod: 'PATSA', nama: 'Peperiksaan Akhir Tahun Sesi Akademik (PATSA)', aktif: true },
];

export const DEFAULT_GRADE_SCALE: GradeRule[] = [
  { gred: 'A+', minMarkah: 90, maxMarkah: 100, lulus: true, nilaiGred: 0, keterangan: 'Cemerlang Tertinggi' },
  { gred: 'A', minMarkah: 80, maxMarkah: 89, lulus: true, nilaiGred: 1, keterangan: 'Cemerlang Tinggi' },
  { gred: 'A-', minMarkah: 70, maxMarkah: 79, lulus: true, nilaiGred: 2, keterangan: 'Cemerlang' },
  { gred: 'B+', minMarkah: 65, maxMarkah: 69, lulus: true, nilaiGred: 3, keterangan: 'Kepujian Tertinggi' },
  { gred: 'B', minMarkah: 60, maxMarkah: 64, lulus: true, nilaiGred: 4, keterangan: 'Kepujian Tinggi' },
  { gred: 'C+', minMarkah: 55, maxMarkah: 59, lulus: true, nilaiGred: 5, keterangan: 'Kepujian Atas' },
  { gred: 'C', minMarkah: 50, maxMarkah: 54, lulus: true, nilaiGred: 6, keterangan: 'Kepujian' },
  { gred: 'D', minMarkah: 45, maxMarkah: 49, lulus: true, nilaiGred: 7, keterangan: 'Lulus Atas' },
  { gred: 'E', minMarkah: 40, maxMarkah: 44, lulus: true, nilaiGred: 8, keterangan: 'Lulus' },
  { gred: 'G', minMarkah: 0, maxMarkah: 39, lulus: false, nilaiGred: 9, keterangan: 'Gagal' },
];

export const DEFAULT_LOWER_SECONDARY_GRADE_SCALE: GradeRule[] = [
  { gred: 'A', minMarkah: 82, maxMarkah: 100, lulus: true, nilaiGred: 1, keterangan: 'Cemerlang' },
  { gred: 'B', minMarkah: 66, maxMarkah: 81, lulus: true, nilaiGred: 2, keterangan: 'Kepujian' },
  { gred: 'C', minMarkah: 50, maxMarkah: 65, lulus: true, nilaiGred: 3, keterangan: 'Baik' },
  { gred: 'D', minMarkah: 35, maxMarkah: 49, lulus: true, nilaiGred: 4, keterangan: 'Memuaskan' },
  { gred: 'E', minMarkah: 20, maxMarkah: 34, lulus: true, nilaiGred: 5, keterangan: 'Mencapai Tahap Minimum' },
  { gred: 'F', minMarkah: 0, maxMarkah: 19, lulus: false, nilaiGred: 6, keterangan: 'Belum Mencapai Tahap Minimum / Gagal' },
];

export function isPeralihanClass(value?: string): boolean {
  const v = String(value || '').replace(/\s+/g, ' ').trim().toUpperCase();
  if (!v) return false;
  return (
    v.includes('PERALIHAN') ||
    /^PER(?:\s|-|\d|$)/.test(v) ||
    /^P\.?\s*A\.?(?:\s|-|\d|$)/.test(v) ||
    /^P(?:\s|-|\d|$)/.test(v)
  );
}

export function isLowerSecondaryForm(tingkatan?: string, kelas?: string): boolean {
  const t = String(tingkatan || '').trim().toUpperCase();
  if (
    t === 'PERALIHAN' ||
    t.includes('PERALIHAN') ||
    t === 'TINGKATAN 1' ||
    t === 'TINGKATAN 2' ||
    t === 'TINGKATAN 3' ||
    /^(P|PA|PER|1|2|3)(\s|-|\d|$)/.test(t)
  ) {
    return true;
  }
  if (kelas && isPeralihanClass(kelas)) {
    return true;
  }
  return false;
}

export function getGradeScaleForStudent(
  tingkatan: string | undefined,
  settings?: { skalaGred?: GradeRule[]; skalaGredMenengahRendah?: GradeRule[] },
  kelas?: string
): GradeRule[] {
  if (isLowerSecondaryForm(tingkatan, kelas)) {
    return settings?.skalaGredMenengahRendah && settings.skalaGredMenengahRendah.length > 0
      ? settings.skalaGredMenengahRendah
      : DEFAULT_LOWER_SECONDARY_GRADE_SCALE;
  }
  return settings?.skalaGred && settings.skalaGred.length > 0
    ? settings.skalaGred
    : DEFAULT_GRADE_SCALE;
}

export const DEFAULT_SUBJECTS: SubjectRecord[] = [
  { kod: 'BM', nama: 'Bahasa Melayu', kategori: 'TERAS', aktif: true },
  { kod: 'BI', nama: 'Bahasa Inggeris', kategori: 'TERAS', aktif: true },
  { kod: 'MAT', nama: 'Matematik', kategori: 'TERAS', aktif: true },
  { kod: 'SEJ', nama: 'Sejarah', kategori: 'TERAS', aktif: true },
  { kod: 'PI', nama: 'Pendidikan Islam', kategori: 'TERAS', aktif: true },
  { kod: 'PM', nama: 'Pendidikan Moral', kategori: 'TERAS', aktif: true },
  { kod: 'FIZ', nama: 'Fizik', kategori: 'ELEKTIF STEM', aktif: true },
  { kod: 'KIM', nama: 'Kimia', kategori: 'ELEKTIF STEM', aktif: true },
  { kod: 'BIO', nama: 'Biologi', kategori: 'ELEKTIF STEM', aktif: true },
  { kod: 'MT', nama: 'Matematik Tambahan', kategori: 'ELEKTIF STEM', aktif: true },
  { kod: 'PN', nama: 'Perniagaan', kategori: 'ELEKTIF KEMANUSIAAN & SASTERA', aktif: true },
  { kod: 'PA', nama: 'Prinsip Perakaunan', kategori: 'ELEKTIF KEMANUSIAAN & SASTERA', aktif: true },
  { kod: 'RBT', nama: 'Reka Bentuk Teknologi', kategori: 'ELEKTIF STEM', aktif: true },
  { kod: 'GEO', nama: 'Geografi', kategori: 'ELEKTIF KEMANUSIAAN & SASTERA', aktif: true },
  { kod: 'KMK', nama: 'Kesusasteraan Melayu Komunikatif', kategori: 'ELEKTIF KEMANUSIAAN & SASTERA', aktif: true },
  { kod: 'BT', nama: 'Bahasa Tamil', kategori: 'ELEKTIF KEMANUSIAAN & SASTERA', aktif: true },
  { kod: 'ABM', nama: 'Amalan Bahasa Melayu', kategori: 'TERAS', aktif: true },
  { kod: 'KT', nama: 'Kesusasteraan Tamil', kategori: 'ELEKTIF KEMANUSIAAN & SASTERA', aktif: true },
  { kod: 'MAK', nama: 'Matematik Aliran Kemahiran', kategori: 'ALIRAN KEMAHIRAN', aktif: true },
  { kod: 'PIAK', nama: 'Pendidikan Islam Aliran Kemahiran', kategori: 'ALIRAN KEMAHIRAN', aktif: true },
  { kod: 'PMAK', nama: 'Pendidikan Moral Aliran Kemahiran', kategori: 'ALIRAN KEMAHIRAN', aktif: true },
  { kod: 'SNS', nama: 'Sains', kategori: 'TERAS', aktif: true },
  { kod: 'PSV', nama: 'Pendidikan Seni Visual', kategori: 'ELEKTIF KEMANUSIAAN & SASTERA', aktif: true },
  { kod: 'PJPK', nama: 'Pendidikan Jasmani dan Pendidikan Kesihatan', kategori: 'TERAS', aktif: true },
];

export function computeGradeFromScale(markah: number | 'TH', scale: GradeRule[] = DEFAULT_GRADE_SCALE): string {
  if (markah === 'TH') return 'TH';
  const sorted = [...scale].sort((a, b) => b.minMarkah - a.minMarkah);
  for (const rule of sorted) {
    if (markah >= rule.minMarkah && markah <= rule.maxMarkah) {
      return rule.gred;
    }
  }
  const hasF = sorted.some((r) => r.gred.toUpperCase() === 'F');
  return markah >= 40 ? 'E' : hasF ? 'F' : 'G';
}

export function createInitialSeedDatabase(): DatabaseSchema {
  const now = new Date().toISOString();

  // 12 Rekod Murid Dummy (Jelas ditandakan sebagai DATA UJIAN, bukan data sebenar)
  const dummyStudents: StudentRecord[] = [
    {
      id: 'stu-01',
      idMurid: 'UJI-2026-001',
      nama: 'NURUL AISYAH SOFEA BINTI RAZALI [DATA UJIAN]',
      noIc: '090722080754',
      tingkatan: 'Tingkatan 5',
      kelas: '5 STEM',
      pakej: 'Aliran STEM (Sains Tulen)',
      emelDelima: 'm-uji001@moe-dl.edu.my',
      guruKelas: 'Cikgu Mohd Hafizi (Ujian)',
      isDummy: true,
    },
    {
      id: 'stu-02',
      idMurid: 'UJI-2026-002',
      nama: 'AHMAD DANIAL HAKIM BIN ZULKIFLI [DATA UJIAN]',
      noIc: '099901080101',
      tingkatan: 'Tingkatan 5',
      kelas: '5 STEM',
      pakej: 'Aliran STEM (Sains Tulen)',
      emelDelima: 'm-uji002@moe-dl.edu.my',
      guruKelas: 'Cikgu Mohd Hafizi (Ujian)',
      isDummy: true,
    },
    {
      id: 'stu-03',
      idMurid: 'UJI-2026-003',
      nama: 'KAVITHA A/P SUBRAMANIAM [DATA UJIAN]',
      noIc: '099902080202',
      tingkatan: 'Tingkatan 5',
      kelas: '5 AK 1',
      pakej: 'Aliran Perakaunan & Perniagaan',
      emelDelima: 'm-uji003@moe-dl.edu.my',
      guruKelas: 'Cikgu Anisah Samihah (Ujian)',
      isDummy: true,
    },
    {
      id: 'stu-04',
      idMurid: 'UJI-2026-004',
      nama: 'MUHAMMAD FARIS IRFAN BIN KAMARUDDIN [DATA UJIAN]',
      noIc: '099903080303',
      tingkatan: 'Tingkatan 5',
      kelas: '5 AK 2',
      pakej: 'Aliran Perakaunan & Perniagaan',
      emelDelima: 'm-uji004@moe-dl.edu.my',
      guruKelas: 'Cikgu Azimiah (Ujian)',
      isDummy: true,
    },
    {
      id: 'stu-05',
      idMurid: 'UJI-2026-005',
      nama: 'SITI NURUL HUDA BINTI MANSOR [DATA UJIAN]',
      noIc: '099904080404',
      tingkatan: 'Tingkatan 5',
      kelas: '5 SM',
      pakej: 'Aliran Sastera & Kemanusiaan',
      emelDelima: 'm-uji005@moe-dl.edu.my',
      guruKelas: 'Cikgu Sharifah Shadhatul (Ujian)',
      isDummy: true,
    },
    {
      id: 'stu-06',
      idMurid: 'UJI-2026-006',
      nama: 'THIRUMURUGAN A/L BALAKRISHNAN [DATA UJIAN]',
      noIc: '099905080505',
      tingkatan: 'Tingkatan 5',
      kelas: '5 BS1',
      pakej: 'Aliran Bahasa & Kesusasteraan Tamil',
      emelDelima: 'm-uji006@moe-dl.edu.my',
      guruKelas: 'Cikgu Noor Hayati (Ujian)',
      isDummy: true,
    },
    {
      id: 'stu-07',
      idMurid: 'UJI-2026-007',
      nama: 'DANISH HAIQAL BIN SHAHRUL NIZAM [DATA UJIAN]',
      noIc: '099906080606',
      tingkatan: 'Tingkatan 5',
      kelas: '5 PVMA',
      pakej: 'Aliran Kemahiran (PVMA)',
      emelDelima: 'm-uji007@moe-dl.edu.my',
      guruKelas: 'Cikgu Mohd Azizan (Ujian)',
      isDummy: true,
    },
    {
      id: 'stu-08',
      idMurid: 'UJI-2026-008',
      nama: 'PRISCILLA ANAK JOHN [DATA UJIAN]',
      noIc: '099907080707',
      tingkatan: 'Tingkatan 5',
      kelas: '5 PVMA',
      pakej: 'Aliran Kemahiran (Moral)',
      emelDelima: 'm-uji008@moe-dl.edu.my',
      guruKelas: 'Cikgu Mohd Azizan (Ujian)',
      isDummy: true,
    },
    {
      id: 'stu-09',
      idMurid: 'UJI-2026-009',
      nama: 'NUR ALIA NATASHA BINTI HISHAM [DATA UJIAN]',
      noIc: '099908080808',
      tingkatan: 'Tingkatan 5',
      kelas: '5 SV1',
      pakej: 'Aliran Seni Visual',
      emelDelima: 'm-uji009@moe-dl.edu.my',
      guruKelas: 'Cikgu Pathmanathan (Ujian)',
      isDummy: true,
    },
    {
      id: 'stu-10',
      idMurid: 'UJI-2026-010',
      nama: 'ADAM HARITH BIN ROSLAN [DATA UJIAN]',
      noIc: '119909080909',
      tingkatan: 'Tingkatan 3',
      kelas: '3 BESTARI',
      pakej: 'Menengah Rendah (RBT & Geografi)',
      emelDelima: 'm-uji010@moe-dl.edu.my',
      guruKelas: 'Cikgu Nur Syahfika (Ujian)',
      isDummy: true,
    },
    {
      id: 'stu-11',
      idMurid: 'UJI-2026-011',
      nama: 'TAN MEI LING [DATA UJIAN]',
      noIc: '129910081010',
      tingkatan: 'Tingkatan 2',
      kelas: '2 AMANAH',
      pakej: 'Menengah Rendah (RBT & Geografi)',
      emelDelima: 'm-uji011@moe-dl.edu.my',
      guruKelas: 'Cikgu Nik Hafizuddin (Ujian)',
      isDummy: true,
    },
    {
      id: 'stu-12',
      idMurid: 'UJI-2026-012',
      nama: 'IZZATUL SYAHIRA BINTI AZMAN [DATA UJIAN]',
      noIc: '139911081111',
      tingkatan: 'Peralihan',
      kelas: 'PERALIHAN 1',
      pakej: 'Kelas Peralihan (Amalan Bahasa Melayu)',
      emelDelima: 'm-uji012@moe-dl.edu.my',
      guruKelas: 'Cikgu Sathiaseelan (Ujian)',
      isDummy: true,
    },
  ];

  const subjectLookup = new Map(DEFAULT_SUBJECTS.map((s) => [s.kod, s.nama]));
  const studentTingkatanMap = new Map(dummyStudents.map((s) => [s.id, s.tingkatan]));
  const results: ResultRecord[] = [];
  let resCounter = 1;

  const addBatch = (
    muridId: string,
    tahun: string,
    jenisPeperiksaan: string,
    scores: Array<[string, number | 'TH']>,
    ulasanGuru: string,
    kehadiran: string,
    jumlahHariTidakHadir: string,
    kedudukanKelas: string,
    kedudukanTingkatan: string
  ) => {
    const tingkatan = studentTingkatanMap.get(muridId);
    const activeScale = getGradeScaleForStudent(tingkatan);
    for (const [kod, markah] of scores) {
      results.push({
        id: `res-${String(resCounter++).padStart(4, '0')}`,
        muridId,
        tahun,
        jenisPeperiksaan,
        subjekKod: kod,
        subjekNama: subjectLookup.get(kod) || kod,
        markah,
        gred: computeGradeFromScale(markah, activeScale),
        ulasanGuru,
        kehadiran,
        jumlahHariTidakHadir,
        kedudukanKelas,
        kedudukanTingkatan,
        updatedAt: now,
      });
    }
  };

  // stu-01 (090722080754) - 5 STEM across multiple exam types & years for thorough testing
  addBatch(
    'stu-01',
    '2026',
    'PERCUBAAN SPM',
    [
      ['BM', 85],
      ['BI', 82],
      ['MAT', 91],
      ['SEJ', 79],
      ['PI', 88],
      ['FIZ', 76],
      ['KIM', 84],
      ['BIO', 81],
      ['MT', 74],
      ['PJPK', 90],
    ],
    'Tahniah diucapkan atas pencapaian yang cemerlang. Teruskan usaha gigih menghadapi peperiksaan SPM sebenar.',
    '134/136',
    '2',
    '1 / 29',
    '1 / 295'
  );
  addBatch(
    'stu-01',
    '2026',
    'PPTSA',
    [
      ['BM', 80],
      ['BI', 77],
      ['MAT', 86],
      ['SEJ', 72],
      ['PI', 84],
      ['FIZ', 69],
      ['KIM', 78],
      ['BIO', 75],
      ['MT', 66],
      ['PJPK', 88],
    ],
    'Prestasi yang sangat baik dan konsisten. Tingkatkan latih tubi Matematik Tambahan.',
    '96/98',
    '2',
    '2 / 29',
    '3 / 295'
  );
  addBatch(
    'stu-01',
    '2026',
    'UPSA',
    [
      ['BM', 78],
      ['BI', 75],
      ['MAT', 83],
      ['SEJ', 70],
      ['PI', 81],
      ['FIZ', 65],
      ['KIM', 72],
      ['BIO', 74],
      ['MT', 62],
    ],
    'Permulaan sesi akademik yang memberangsangkan.',
    '58/60',
    '2',
    '2 / 29',
    '5 / 295'
  );
  addBatch(
    'stu-01',
    '2027',
    'UPSA',
    [
      ['BM', 86],
      ['BI', 84],
      ['MAT', 92],
      ['SEJ', 81],
      ['PI', 90],
      ['FIZ', 78],
      ['KIM', 85],
      ['BIO', 83],
      ['MT', 76],
    ],
    'Pencapaian awal tahun 2027 amat memberangsangkan.',
    '60/60',
    '0',
    '1 / 29',
    '1 / 290'
  );

  // stu-02 - 5 STEM
  addBatch(
    'stu-02',
    '2026',
    'PERCUBAAN SPM',
    [
      ['BM', 73],
      ['BI', 68],
      ['MAT', 64],
      ['SEJ', 58],
      ['PI', 74],
      ['FIZ', 52],
      ['KIM', 48],
      ['BIO', 61],
      ['MT', 34],
      ['PJPK', 82],
    ],
    'Usaha anda menunjukkan peningkatan. Fokus lebih kepada soalan KBAT Matematik Tambahan dan Kimia.',
    '130/136',
    '6',
    '14 / 29',
    '42 / 295'
  );

  // stu-03 - 5 AK 1 (Moral + Akaun + Perniagaan)
  addBatch(
    'stu-03',
    '2026',
    'PERCUBAAN SPM',
    [
      ['BM', 76],
      ['BI', 84],
      ['MAT', 71],
      ['SEJ', 63],
      ['PM', 79],
      ['SNS', 67],
      ['PA', 82],
      ['PN', 75],
      ['PJPK', 85],
    ],
    'Prestasi cemerlang dalam aliran Perakaunan. Kekalkan momentum hingga peperiksaan akhir.',
    '133/136',
    '3',
    '2 / 32',
    '18 / 295'
  );

  // stu-04 - 5 AK 2 (Islam + Akaun + Perniagaan)
  addBatch(
    'stu-04',
    '2026',
    'PATSA',
    [
      ['BM', 69],
      ['BI', 62],
      ['MAT', 44],
      ['SEJ', 55],
      ['PI', 72],
      ['SNS', 58],
      ['PA', 47],
      ['PN', 64],
    ],
    'Pencapaian memuaskan. Perbanyakkan latihan lejar dan penyata kewangan.',
    '128/136',
    '8',
    '11 / 34',
    '68 / 295'
  );

  // stu-05 - 5 SM (Sastera & Kemanusiaan: KMK + PSV + GEO)
  addBatch(
    'stu-05',
    '2026',
    'PATSA',
    [
      ['BM', 81],
      ['BI', 66],
      ['MAT', 48],
      ['SEJ', 71],
      ['PI', 76],
      ['SNS', 59],
      ['KMK', 78],
      ['GEO', 69],
      ['PSV', 84],
    ],
    'Cemerlang dalam Kesusasteraan Melayu Komunikatif dan Pendidikan Seni Visual.',
    '131/136',
    '5',
    '3 / 32',
    '31 / 295'
  );

  // stu-06 - 5 BS1 (Bahasa Tamil + Kesusasteraan Tamil + Perniagaan)
  addBatch(
    'stu-06',
    '2026',
    'PERCUBAAN SPM',
    [
      ['BM', 64],
      ['BI', 70],
      ['MAT', 52],
      ['SEJ', 56],
      ['PM', 74],
      ['SNS', 61],
      ['BT', 85],
      ['KT', 80],
      ['PN', 68],
    ],
    'Pencapaian membanggakan dalam Bahasa Tamil dan Kesusasteraan Tamil.',
    '135/136',
    '1',
    '2 / 32',
    '47 / 295'
  );

  // stu-07 - 5 PVMA (Aliran Kemahiran Islam)
  addBatch(
    'stu-07',
    '2026',
    'PATSA',
    [
      ['BM', 61],
      ['BI', 49],
      ['SEJ', 52],
      ['MAK', 74],
      ['PIAK', 78],
      ['PJPK', 83],
    ],
    'Menunjukkan kemahiran praktikal dan pengiraan kemahiran yang baik.',
    '132/136',
    '4',
    '4 / 24',
    '19 / 295'
  );

  // stu-08 - 5 PVMA (Aliran Kemahiran Moral)
  addBatch(
    'stu-08',
    '2026',
    'PATSA',
    [
      ['BM', 58],
      ['BI', 63],
      ['SEJ', 46],
      ['MAK', 67],
      ['PMAK', 72],
      ['PJPK', 80],
    ],
    'Sikap positif dan tekun dalam latihan amali.',
    '129/136',
    '7',
    '7 / 24',
    '34 / 295'
  );

  // stu-09 - 5 SV1 (Seni Visual & Perniagaan, with 1 failed subject for realistic summary)
  addBatch(
    'stu-09',
    '2026',
    'PERCUBAAN SPM',
    [
      ['BM', 56],
      ['BI', 51],
      ['MAT', 33],
      ['SEJ', 45],
      ['PI', 60],
      ['SNS', 48],
      ['PSV', 79],
      ['PN', 54],
    ],
    'Perlu beri perhatian tambahan kepada mata pelajaran Matematik melalui kelas bimbingan.',
    '124/136',
    '12',
    '5 / 28',
    '112 / 295'
  );

  // stu-10 - Tingkatan 3 UASA (RBT + Geografi)
  addBatch(
    'stu-10',
    '2026',
    'UASA',
    [
      ['BM', 74],
      ['BI', 79],
      ['MAT', 68],
      ['SEJ', 65],
      ['PI', 81],
      ['SNS', 71],
      ['RBT', 84],
      ['GEO', 73],
      ['PJPK', 86],
    ],
    'Tahniah atas keputusan UASA yang cemerlang. Berpotensi tinggi ke aliran STEM.',
    '134/136',
    '2',
    '1 / 31',
    '8 / 280'
  );

  // stu-11 - Tingkatan 2 UASA (RBT + Geografi + Moral)
  addBatch(
    'stu-11',
    '2026',
    'UASA',
    [
      ['BM', 67],
      ['BI', 85],
      ['MAT', 88],
      ['SEJ', 62],
      ['PM', 80],
      ['SNS', 77],
      ['RBT', 75],
      ['GEO', 70],
      ['PSV', 72],
    ],
    'Prestasi sangat baik terutamanya dalam Bahasa Inggeris dan Matematik.',
    '136/136',
    '0',
    '2 / 30',
    '12 / 275'
  );

  // stu-12 - Peralihan UPSA (Amalan Bahasa Melayu)
  addBatch(
    'stu-12',
    '2026',
    'UPSA',
    [
      ['BM', 64],
      ['BI', 59],
      ['MAT', 66],
      ['ABM', 78],
      ['PI', 75],
      ['PSV', 81],
      ['PJPK', 84],
    ],
    'Penguasaan Amalan Bahasa Melayu amat memuaskan.',
    '59/60',
    '1',
    '1 / 22',
    '1 / 22'
  );

  return {
    MURID: dummyStudents,
    KEPUTUSAN: results,
    SUBJEK: DEFAULT_SUBJECTS,
    TETAPAN: {
      namaSekolah: 'SMK TASEK DAMAI, IPOH, PERAK',
      alamatSekolah: '30010 Ipoh, Perak Darul Ridzuan',
      logoUrl: '/assets/aistudio/indeSMKTD_without_background_469b5a8a.png',
      senaraiTahun: ['2026', '2027', '2028'],
      senaraiPeperiksaan: DEFAULT_EXAMS,
      skalaGred: DEFAULT_GRADE_SCALE,
      skalaGredMenengahRendah: DEFAULT_LOWER_SECONDARY_GRADE_SCALE,
      gasWebAppUrl: '',
      csvDriveLinks: [],
      lastUpdated: now,
    },
    PENTADBIR: [],
    LOG_AKTIVITI: [
      {
        id: 'log-0001',
        timestamp: now,
        adminNama: 'Sistem Awal',
        tindakan: 'INISIALISASI PANGKALAN DATA',
        butiran: '12 rekod murid ujian dan 24 mata pelajaran KSSM dimuatkan.',
      },
    ],
  };
}
