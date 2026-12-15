/**
 * ============================================================================
 * PORTAL RASMI IBU BAPA & PENJAGA
 * SEMAKAN SLIP KEPUTUSAN UJIAN / PEPERIKSAAN MURID
 * SMK TASEK DAMAI, IPOH, PERAK
 *
 * Fail: Code.gs (Pelayan Belakang Google Apps Script)
 * Pangkalan Data: Google Sheets (DATABASE SEMAKAN SPM 2026)
 * Penyimpanan Fail: Google Drive (PORTAL SEMAKAN KEPUTUSAN MURID SMK TASEK DAMAI)
 * ============================================================================
 */

var ROOT_FOLDER_NAME = 'PORTAL SEMAKAN KEPUTUSAN MURID SMK TASEK DAMAI';
var SUBFOLDER_NAMES = [
  'DATABASE',
  'SLIP KEPUTUSAN PDF',
  'LOGO SEKOLAH',
  'IMPORT DATA',
  'SANDARAN DATABASE'
];
var SPREADSHEET_NAME = 'DATABASE SEMAKAN SPM 2026';

var SHEET_NAMES = {
  MURID: 'MURID',
  KEPUTUSAN: 'KEPUTUSAN',
  SUBJEK: 'SUBJEK',
  TETAPAN: 'TETAPAN',
  PENTADBIR: 'PENTADBIR',
  LOG: 'LOG AKTIVITI'
};

/**
 * Titik masuk Web App (GET)
 */
function doGet(e) {
  ensurePortalReady_();
  var template = HtmlService.createTemplateFromFile('Index');
  return template.evaluate()
    .setTitle('Portal Semakan Slip Keputusan — SMK Tasek Damai, Ipoh, Perak')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0');
}

/**
 * Titik masuk API JSON (POST) untuk penyegerakan luar jika diperlukan
 */
function doPost(e) {
  try {
    var body = JSON.parse(e.postData.contents || '{}');
    if (body.action === 'syncFromPortal' && body.payload) {
      var result = syncExternalPayload_(body.payload);
      return ContentService.createTextOutput(JSON.stringify(result))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (body.action === 'pullToPortal') {
      var exported = exportPayloadToPortal_();
      return ContentService.createTextOutput(JSON.stringify(exported))
        .setMimeType(ContentService.MimeType.JSON);
    }
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Tindakan tidak sah' }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: err.message }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

/**
 * Sertakan fail CSS.html dan JavaScript.html dalam Index.html
 */
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/**
 * Cipta atau guna semula struktur folder Google Drive & Google Sheets tanpa pendua
 */
function setupPortalDatabase() {
  var structure = ensurePortalReady_();
  return {
    success: true,
    rootFolderId: structure.rootFolder.getId(),
    rootFolderUrl: structure.rootFolder.getUrl(),
    spreadsheetId: structure.spreadsheet.getId(),
    spreadsheetUrl: structure.spreadsheet.getUrl()
  };
}

function ensurePortalReady_() {
  var props = PropertiesService.getScriptProperties();
  var rootFolder = getOrCreateFolder_(DriveApp.getRootFolder(), ROOT_FOLDER_NAME);
  var folders = {};
  SUBFOLDER_NAMES.forEach(function(name) {
    folders[name] = getOrCreateFolder_(rootFolder, name);
  });

  var ssId = props.getProperty('SPREADSHEET_ID');
  var spreadsheet = null;
  if (ssId) {
    try {
      spreadsheet = SpreadsheetApp.openById(ssId);
    } catch (e) {
      spreadsheet = null;
    }
  }

  if (!spreadsheet) {
    var dbFolder = folders['DATABASE'];
    var existingFiles = dbFolder.getFilesByName(SPREADSHEET_NAME);
    if (existingFiles.hasNext()) {
      spreadsheet = SpreadsheetApp.openById(existingFiles.next().getId());
    } else {
      spreadsheet = SpreadsheetApp.create(SPREADSHEET_NAME);
      var file = DriveApp.getFileById(spreadsheet.getId());
      file.moveTo(dbFolder);
    }
    props.setProperty('SPREADSHEET_ID', spreadsheet.getId());
  }

  ensureSheetsAndSeed_(spreadsheet);
  return { rootFolder: rootFolder, folders: folders, spreadsheet: spreadsheet };
}

function getOrCreateFolder_(parentFolder, name) {
  var iter = parentFolder.getFoldersByName(name);
  if (iter.hasNext()) {
    return iter.next();
  }
  return parentFolder.createFolder(name);
}

function ensureSheetsAndSeed_(ss) {
  var schemas = {};
  schemas[SHEET_NAMES.MURID] = ['ID', 'ID_MURID', 'NAMA', 'NO_IC', 'TINGKATAN', 'KELAS', 'PAKEJ', 'GURU_KELAS', 'DATA_UJIAN', 'EMEL_DELIMA', 'KELAS_TAHUN_DEPAN'];
  schemas[SHEET_NAMES.KEPUTUSAN] = ['ID', 'MURID_ID', 'TAHUN', 'JENIS_PEPERIKSAAN', 'KOD_SUBJEK', 'NAMA_SUBJEK', 'MARKAH', 'GRED', 'ULASAN_GURU', 'KEHADIRAN', 'DIKEMAS_KINI', 'KEDUDUKAN_KELAS', 'KEDUDUKAN_TINGKATAN', 'JUMLAH_HARI_TIDAK_HADIR', 'KELAS_TAHUN_DEPAN', 'TINGKATAN_PEPERIKSAAN', 'KELAS_PEPERIKSAAN', 'NAMA_PEPERIKSAAN', 'PAKEJ_PEPERIKSAAN', 'EMEL_DELIMA_PEPERIKSAAN', 'GURU_KELAS_PEPERIKSAAN'];
  schemas[SHEET_NAMES.SUBJEK] = ['KOD', 'NAMA_SUBJEK', 'KATEGORI', 'AKTIF'];
  schemas[SHEET_NAMES.TETAPAN] = ['KUNCI', 'NILAI'];
  schemas[SHEET_NAMES.PENTADBIR] = ['ID', 'USERNAME', 'NAMA', 'EMEL', 'PERANAN', 'HASH_KATA_LALUAN', 'SALT', 'TARIKH_CIPTA'];
  schemas[SHEET_NAMES.LOG] = ['ID', 'MASA', 'PENTADBIR', 'TINDAKAN', 'BUTIRAN'];

  Object.keys(schemas).forEach(function(sheetName) {
    var sheet = ss.getSheetByName(sheetName);
    if (!sheet) {
      sheet = ss.insertSheet(sheetName);
      sheet.appendRow(schemas[sheetName]);
      sheet.getRange(1, 1, 1, schemas[sheetName].length).setFontWeight('bold');
    } else if (sheet.getLastRow() === 0) {
      sheet.appendRow(schemas[sheetName]);
      sheet.getRange(1, 1, 1, schemas[sheetName].length).setFontWeight('bold');
    } else {
      var existingLastCol = Math.max(1, sheet.getLastColumn());
      var existingHeaders = sheet.getRange(1, 1, 1, existingLastCol).getValues()[0].map(function(h) {
        return String(h || '').trim();
      });
      var missingHeaders = schemas[sheetName].filter(function(col) {
        return existingHeaders.indexOf(col) === -1;
      });
      if (missingHeaders.length > 0) {
        sheet.getRange(1, existingLastCol + 1, 1, missingHeaders.length).setValues([missingHeaders]).setFontWeight('bold');
      }
    }
  });

  // Buang helaian lalai Sheet1 jika wujud dan kosong
  var defaultSheet = ss.getSheetByName('Sheet1');
  if (defaultSheet && ss.getSheets().length > 1) {
    ss.deleteSheet(defaultSheet);
  }

  // Isi data awal subjek & tetapan & 10+ rekod dummy jika helaian MURID masih kosong
  var muridSheet = ss.getSheetByName(SHEET_NAMES.MURID);
  if (muridSheet.getLastRow() <= 1) {
    seedDummyData_(ss);
  }
}

function seedDummyData_(ss) {
  var subjekSheet = ss.getSheetByName(SHEET_NAMES.SUBJEK);
  if (subjekSheet.getLastRow() <= 1) {
    var subjekList = [
      ['BM', 'Bahasa Melayu', 'TERAS', 'YA'],
      ['BI', 'Bahasa Inggeris', 'TERAS', 'YA'],
      ['MAT', 'Matematik', 'TERAS', 'YA'],
      ['SEJ', 'Sejarah', 'TERAS', 'YA'],
      ['PI', 'Pendidikan Islam', 'TERAS', 'YA'],
      ['PM', 'Pendidikan Moral', 'TERAS', 'YA'],
      ['FIZ', 'Fizik', 'ELEKTIF STEM', 'YA'],
      ['KIM', 'Kimia', 'ELEKTIF STEM', 'YA'],
      ['BIO', 'Biologi', 'ELEKTIF STEM', 'YA'],
      ['MT', 'Matematik Tambahan', 'ELEKTIF STEM', 'YA'],
      ['PN', 'Perniagaan', 'ELEKTIF KEMANUSIAAN & SASTERA', 'YA'],
      ['PA', 'Prinsip Perakaunan', 'ELEKTIF KEMANUSIAAN & SASTERA', 'YA'],
      ['RBT', 'Reka Bentuk Teknologi', 'ELEKTIF STEM', 'YA'],
      ['GEO', 'Geografi', 'ELEKTIF KEMANUSIAAN & SASTERA', 'YA'],
      ['KMK', 'Kesusasteraan Melayu Komunikatif', 'ELEKTIF KEMANUSIAAN & SASTERA', 'YA'],
      ['BT', 'Bahasa Tamil', 'ELEKTIF KEMANUSIAAN & SASTERA', 'YA'],
      ['ABM', 'Amalan Bahasa Melayu', 'TERAS', 'YA'],
      ['KT', 'Kesusasteraan Tamil', 'ELEKTIF KEMANUSIAAN & SASTERA', 'YA'],
      ['MAK', 'Matematik Aliran Kemahiran', 'ALIRAN KEMAHIRAN', 'YA'],
      ['PIAK', 'Pendidikan Islam Aliran Kemahiran', 'ALIRAN KEMAHIRAN', 'YA'],
      ['PMAK', 'Pendidikan Moral Aliran Kemahiran', 'ALIRAN KEMAHIRAN', 'YA'],
      ['SNS', 'Sains', 'TERAS', 'YA'],
      ['PSV', 'Pendidikan Seni Visual', 'ELEKTIF KEMANUSIAAN & SASTERA', 'YA'],
      ['PJPK', 'Pendidikan Jasmani dan Pendidikan Kesihatan', 'TERAS', 'YA']
    ];
    subjekSheet.getRange(2, 1, subjekList.length, 4).setValues(subjekList);
  }

  var tetapanSheet = ss.getSheetByName(SHEET_NAMES.TETAPAN);
  if (tetapanSheet.getLastRow() <= 1) {
    var nowStr = new Date().toISOString();
    tetapanSheet.getRange(2, 1, 6, 2).setValues([
      ['NAMA_SEKOLAH', 'SMK TASEK DAMAI, IPOH, PERAK'],
      ['ALAMAT_SEKOLAH', '30010 Ipoh, Perak Darul Ridzuan'],
      ['SENARAI_TAHUN', '2026,2027,2028'],
      ['SENARAI_PEPERIKSAAN', 'UPSA,PPTSA,PERCUBAAN SPM,UASA,PATSA'],
      ['SKALA_GRED_MENENGAH_RENDAH', JSON.stringify(DEFAULT_SKALA_MENENGAH_RENDAH_)],
      ['KEMAS_KINI_TERAKHIR', nowStr]
    ]);
  }

  var muridList = [
    ['stu-01', 'UJI-001', 'NURUL AISYAH SOFEA BINTI RAZALI [DATA UJIAN]', '090722080754', 'Tingkatan 5', '5 STEM', 'Aliran STEM', 'Cikgu Mohd Hafizi (Ujian)', 'YA', 'm-uji001@moe-dl.edu.my', ''],
    ['stu-02', 'UJI-002', 'AHMAD DANIAL HAKIM BIN ZULKIFLI [DATA UJIAN]', '099901080101', 'Tingkatan 5', '5 STEM', 'Aliran STEM', 'Cikgu Mohd Hafizi (Ujian)', 'YA', 'm-uji002@moe-dl.edu.my', ''],
    ['stu-03', 'UJI-003', 'KAVITHA A/P SUBRAMANIAM [DATA UJIAN]', '099902080202', 'Tingkatan 5', '5 AK 1', 'Aliran Perakaunan', 'Cikgu Anisah Samihah (Ujian)', 'YA', 'm-uji003@moe-dl.edu.my', ''],
    ['stu-04', 'UJI-004', 'MUHAMMAD FARIS IRFAN BIN KAMARUDDIN [DATA UJIAN]', '099903080303', 'Tingkatan 5', '5 AK 2', 'Aliran Perakaunan', 'Cikgu Azimiah (Ujian)', 'YA', 'm-uji004@moe-dl.edu.my', ''],
    ['stu-05', 'UJI-005', 'SITI NURUL HUDA BINTI MANSOR [DATA UJIAN]', '099904080404', 'Tingkatan 5', '5 SM', 'Aliran Sastera', 'Cikgu Sharifah Shadhatul (Ujian)', 'YA', 'm-uji005@moe-dl.edu.my', ''],
    ['stu-06', 'UJI-006', 'THIRUMURUGAN A/L BALAKRISHNAN [DATA UJIAN]', '099905080505', 'Tingkatan 5', '5 BS1', 'Aliran Bahasa Tamil', 'Cikgu Noor Hayati (Ujian)', 'YA', 'm-uji006@moe-dl.edu.my', ''],
    ['stu-07', 'UJI-007', 'DANISH HAIQAL BIN SHAHRUL NIZAM [DATA UJIAN]', '099906080606', 'Tingkatan 5', '5 PVMA', 'Aliran Kemahiran (PVMA)', 'Cikgu Mohd Azizan (Ujian)', 'YA', 'm-uji007@moe-dl.edu.my', ''],
    ['stu-08', 'UJI-008', 'PRISCILLA ANAK JOHN [DATA UJIAN]', '099907080707', 'Tingkatan 5', '5 PVMA', 'Aliran Kemahiran (Moral)', 'Cikgu Mohd Azizan (Ujian)', 'YA', 'm-uji008@moe-dl.edu.my', ''],
    ['stu-09', 'UJI-009', 'NUR ALIA NATASHA BINTI HISHAM [DATA UJIAN]', '099908080808', 'Tingkatan 5', '5 SV1', 'Aliran Seni Visual', 'Cikgu Pathmanathan (Ujian)', 'YA', 'm-uji009@moe-dl.edu.my', ''],
    ['stu-10', 'UJI-010', 'ADAM HARITH BIN ROSLAN [DATA UJIAN]', '119909080909', 'Tingkatan 3', '3 BESTARI', 'Menengah Rendah', 'Cikgu Nur Syahfika (Ujian)', 'YA', 'm-uji010@moe-dl.edu.my', ''],
    ['stu-11', 'UJI-011', 'TAN MEI LING [DATA UJIAN]', '129910081010', 'Tingkatan 2', '2 AMANAH', 'Menengah Rendah', 'Cikgu Nik Hafizuddin (Ujian)', 'YA', 'm-uji011@moe-dl.edu.my', ''],
    ['stu-12', 'UJI-012', 'IZZATUL SYAHIRA BINTI AZMAN [DATA UJIAN]', '139911081111', 'Peralihan', 'PERALIHAN 1', 'Kelas Peralihan', 'Cikgu Sathiaseelan (Ujian)', 'YA', 'm-uji012@moe-dl.edu.my', '']
  ];
  var muridSheet = ss.getSheetByName(SHEET_NAMES.MURID);
  muridSheet.getRange(2, 1, muridList.length, 11).setValues(muridList);

  var nowIso = new Date().toISOString();
  var sampleScores = [
    ['stu-01', '2026', 'PERCUBAAN SPM', [['BM', 'Bahasa Melayu', 85], ['BI', 'Bahasa Inggeris', 82], ['MAT', 'Matematik', 91], ['SEJ', 'Sejarah', 79], ['PI', 'Pendidikan Islam', 88], ['FIZ', 'Fizik', 76], ['KIM', 'Kimia', 84], ['BIO', 'Biologi', 81], ['MT', 'Matematik Tambahan', 74], ['PJPK', 'Pendidikan Jasmani dan Pendidikan Kesihatan', 90]], '1 / 29', '1 / 295', '2'],
    ['stu-02', '2026', 'PERCUBAAN SPM', [['BM', 'Bahasa Melayu', 73], ['BI', 'Bahasa Inggeris', 68], ['MAT', 'Matematik', 64], ['SEJ', 'Sejarah', 58], ['PI', 'Pendidikan Islam', 74], ['FIZ', 'Fizik', 52], ['KIM', 'Kimia', 48], ['BIO', 'Biologi', 61], ['MT', 'Matematik Tambahan', 34]], '14 / 29', '42 / 295', '6'],
    ['stu-03', '2026', 'PERCUBAAN SPM', [['BM', 'Bahasa Melayu', 76], ['BI', 'Bahasa Inggeris', 84], ['MAT', 'Matematik', 71], ['SEJ', 'Sejarah', 63], ['PM', 'Pendidikan Moral', 79], ['SNS', 'Sains', 67], ['PA', 'Prinsip Perakaunan', 82], ['PN', 'Perniagaan', 75]], '2 / 32', '18 / 295', '3'],
    ['stu-04', '2026', 'PATSA', [['BM', 'Bahasa Melayu', 69], ['BI', 'Bahasa Inggeris', 62], ['MAT', 'Matematik', 44], ['SEJ', 'Sejarah', 55], ['PI', 'Pendidikan Islam', 72], ['SNS', 'Sains', 58], ['PA', 'Prinsip Perakaunan', 47], ['PN', 'Perniagaan', 64]], '11 / 34', '68 / 295', '8'],
    ['stu-05', '2026', 'PATSA', [['BM', 'Bahasa Melayu', 81], ['BI', 'Bahasa Inggeris', 66], ['MAT', 'Matematik', 48], ['SEJ', 'Sejarah', 71], ['PI', 'Pendidikan Islam', 76], ['SNS', 'Sains', 59], ['KMK', 'Kesusasteraan Melayu Komunikatif', 78], ['GEO', 'Geografi', 69], ['PSV', 'Pendidikan Seni Visual', 84]], '3 / 32', '31 / 295', '5'],
    ['stu-06', '2026', 'PERCUBAAN SPM', [['BM', 'Bahasa Melayu', 64], ['BI', 'Bahasa Inggeris', 70], ['MAT', 'Matematik', 52], ['SEJ', 'Sejarah', 56], ['PM', 'Pendidikan Moral', 74], ['SNS', 'Sains', 61], ['BT', 'Bahasa Tamil', 85], ['KT', 'Kesusasteraan Tamil', 80], ['PN', 'Perniagaan', 68]], '2 / 32', '47 / 295', '1'],
    ['stu-07', '2026', 'PATSA', [['BM', 'Bahasa Melayu', 61], ['BI', 'Bahasa Inggeris', 49], ['SEJ', 'Sejarah', 52], ['MAK', 'Matematik Aliran Kemahiran', 74], ['PIAK', 'Pendidikan Islam Aliran Kemahiran', 78], ['PJPK', 'Pendidikan Jasmani dan Pendidikan Kesihatan', 83]], '4 / 24', '19 / 295', '4'],
    ['stu-08', '2026', 'PATSA', [['BM', 'Bahasa Melayu', 58], ['BI', 'Bahasa Inggeris', 63], ['SEJ', 'Sejarah', 46], ['MAK', 'Matematik Aliran Kemahiran', 67], ['PMAK', 'Pendidikan Moral Aliran Kemahiran', 72], ['PJPK', 'Pendidikan Jasmani dan Pendidikan Kesihatan', 80]], '7 / 24', '34 / 295', '7'],
    ['stu-09', '2026', 'PERCUBAAN SPM', [['BM', 'Bahasa Melayu', 56], ['BI', 'Bahasa Inggeris', 51], ['MAT', 'Matematik', 33], ['SEJ', 'Sejarah', 45], ['PI', 'Pendidikan Islam', 60], ['SNS', 'Sains', 48], ['PSV', 'Pendidikan Seni Visual', 79], ['PN', 'Perniagaan', 54]], '5 / 28', '112 / 295', '12'],
    ['stu-10', '2026', 'UASA', [['BM', 'Bahasa Melayu', 74], ['BI', 'Bahasa Inggeris', 79], ['MAT', 'Matematik', 68], ['SEJ', 'Sejarah', 65], ['PI', 'Pendidikan Islam', 81], ['SNS', 'Sains', 71], ['RBT', 'Reka Bentuk Teknologi', 84], ['GEO', 'Geografi', 73]], '1 / 31', '8 / 280', '2'],
    ['stu-11', '2026', 'UASA', [['BM', 'Bahasa Melayu', 67], ['BI', 'Bahasa Inggeris', 85], ['MAT', 'Matematik', 88], ['SEJ', 'Sejarah', 62], ['PM', 'Pendidikan Moral', 80], ['SNS', 'Sains', 77], ['RBT', 'Reka Bentuk Teknologi', 75], ['GEO', 'Geografi', 70]], '2 / 30', '12 / 275', '0'],
    ['stu-12', '2026', 'UPSA', [['BM', 'Bahasa Melayu', 64], ['BI', 'Bahasa Inggeris', 59], ['MAT', 'Matematik', 66], ['ABM', 'Amalan Bahasa Melayu', 78], ['PI', 'Pendidikan Islam', 75], ['PSV', 'Pendidikan Seni Visual', 81]], '1 / 22', '1 / 22', '1']
  ];

  var muridMetaMap = {};
  muridList.forEach(function(m) {
    muridMetaMap[m[0]] = { nama: m[2], tingkatan: m[4], kelas: m[5], pakej: m[6], guruKelas: m[7], emelDelima: m[9] };
  });

  var keputRows = [];
  var counter = 1;
  sampleScores.forEach(function(item) {
    var mId = item[0], thn = item[1], exm = item[2], subs = item[3], kedKelas = item[4], kedTing = item[5], tidakHadir = item[6];
    var mMeta = muridMetaMap[mId] || { nama: '', tingkatan: 'Tingkatan 5', kelas: '', pakej: '', guruKelas: '', emelDelima: '' };
    var mTingkatan = mMeta.tingkatan || 'Tingkatan 5';
    subs.forEach(function(s) {
      keputRows.push([
        'res-' + counter++, mId, thn, exm, s[0], s[1], s[2],
        kiraGredMengikutTingkatan_(s[2], mTingkatan, ss),
        'Teruskan usaha dengan lebih gigih.', '134/136', nowIso,
        kedKelas, kedTing, tidakHadir, '',
        mMeta.tingkatan, mMeta.kelas, mMeta.nama, mMeta.pakej, mMeta.emelDelima, mMeta.guruKelas
      ]);
    });
  });

  var keputSheet = ss.getSheetByName(SHEET_NAMES.KEPUTUSAN);
  keputSheet.getRange(2, 1, keputRows.length, 21).setValues(keputRows);

  logAktiviti_(ss, 'Sistem Awal', 'INISIALISASI', 'Struktur folder Drive & helaian Google Sheets dijana bersama 12 rekod murid ujian.');
}

var DEFAULT_SKALA_MENENGAH_RENDAH_ = [
  { gred: 'A', minMarkah: 82, maxMarkah: 100, lulus: true, nilaiGred: 1, keterangan: 'Cemerlang' },
  { gred: 'B', minMarkah: 66, maxMarkah: 81, lulus: true, nilaiGred: 2, keterangan: 'Kepujian' },
  { gred: 'C', minMarkah: 50, maxMarkah: 65, lulus: true, nilaiGred: 3, keterangan: 'Baik' },
  { gred: 'D', minMarkah: 35, maxMarkah: 49, lulus: true, nilaiGred: 4, keterangan: 'Memuaskan' },
  { gred: 'E', minMarkah: 20, maxMarkah: 34, lulus: true, nilaiGred: 5, keterangan: 'Mencapai Tahap Minimum' },
  { gred: 'F', minMarkah: 0, maxMarkah: 19, lulus: false, nilaiGred: 6, keterangan: 'Belum Mencapai Tahap Minimum / Gagal' }
];

function isLowerSecondaryGas_(tingkatan) {
  var t = String(tingkatan || '').trim().toUpperCase();
  return (
    t === 'PERALIHAN' ||
    t === 'TINGKATAN 1' ||
    t === 'TINGKATAN 2' ||
    t === 'TINGKATAN 3' ||
    /^(P|1|2|3)(\s|$)/.test(t)
  );
}

function getLowerScaleFromSheet_(ss) {
  try {
    var sheet = ss.getSheetByName(SHEET_NAMES.TETAPAN);
    var rows = sheet.getDataRange().getValues();
    for (var i = 1; i < rows.length; i++) {
      if (rows[i][0] === 'SKALA_GRED_MENENGAH_RENDAH' && rows[i][1]) {
        var parsed = JSON.parse(rows[i][1]);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    }
  } catch (e) {}
  return DEFAULT_SKALA_MENENGAH_RENDAH_;
}

function saveLowerScaleToSheet_(ss, scaleArr) {
  if (!Array.isArray(scaleArr) || scaleArr.length === 0) return;
  var sheet = ss.getSheetByName(SHEET_NAMES.TETAPAN);
  var rows = sheet.getDataRange().getValues();
  var serialized = JSON.stringify(scaleArr);
  for (var i = 1; i < rows.length; i++) {
    if (rows[i][0] === 'SKALA_GRED_MENENGAH_RENDAH') {
      sheet.getRange(i + 1, 2).setValue(serialized);
      return;
    }
  }
  sheet.appendRow(['SKALA_GRED_MENENGAH_RENDAH', serialized]);
}

function kiraGredMengikutTingkatan_(markah, tingkatan, ss) {
  if (markah === 'TH' || String(markah).toUpperCase() === 'TH') return 'TH';
  var m = Number(markah);
  if (isLowerSecondaryGas_(tingkatan)) {
    var scale = ss ? getLowerScaleFromSheet_(ss) : DEFAULT_SKALA_MENENGAH_RENDAH_;
    var sorted = scale.slice().sort(function(a, b) { return b.minMarkah - a.minMarkah; });
    for (var i = 0; i < sorted.length; i++) {
      if (m >= Number(sorted[i].minMarkah) && m <= Number(sorted[i].maxMarkah)) {
        return String(sorted[i].gred).toUpperCase();
      }
    }
    return m >= 40 ? 'E' : 'F';
  }
  return kiraGred_(markah);
}

function kiraGred_(markah) {
  if (markah === 'TH' || String(markah).toUpperCase() === 'TH') return 'TH';
  var m = Number(markah);
  if (m >= 90) return 'A+';
  if (m >= 80) return 'A';
  if (m >= 70) return 'A-';
  if (m >= 65) return 'B+';
  if (m >= 60) return 'B';
  if (m >= 55) return 'C+';
  if (m >= 50) return 'C';
  if (m >= 45) return 'D';
  if (m >= 40) return 'E';
  return 'G';
}

/**
 * Fungsi Awam: Tetapan Selamat untuk Halaman Utama
 */
function getPublicConfig() {
  var env = ensurePortalReady_();
  var sheet = env.spreadsheet.getSheetByName(SHEET_NAMES.TETAPAN);
  var rows = sheet.getDataRange().getValues();
  var map = {};
  for (var i = 1; i < rows.length; i++) {
    map[rows[i][0]] = rows[i][1];
  }
  return {
    namaSekolah: map['NAMA_SEKOLAH'] || 'SMK TASEK DAMAI, IPOH, PERAK',
    alamatSekolah: map['ALAMAT_SEKOLAH'] || '30010 Ipoh, Perak Darul Ridzuan',
    senaraiTahun: String(map['SENARAI_TAHUN'] || '2026,2027').split(','),
    senaraiPeperiksaan: String(map['SENARAI_PEPERIKSAAN'] || 'UPSA,PPTSA,PERCUBAAN SPM,UASA,PATSA').split(','),
    logoBase64: map['LOGO_DATA_URL'] || ''
  };
}

/**
 * Fungsi Awam: Semakan Keputusan Murid mengikut Tahun, Peperiksaan & No. IC (Bertopeng)
 */
function semakKeputusanMurid(tahun, jenisPeperiksaan, noIc) {
  var cleanIc = String(noIc || '').replace(/[\s-]/g, '').trim();
  if (!/^\d{12}$/.test(cleanIc)) {
    throw new Error('Format nombor kad pengenalan tidak sah. Sila masukkan 12 digit tanpa sengkang.');
  }
  if (!tahun || !jenisPeperiksaan) {
    throw new Error('Sila pilih tahun dan jenis peperiksaan.');
  }

  var env = ensurePortalReady_();
  var ss = env.spreadsheet;

  // Auto-segerak fail CSV Drive yang dipautkan untuk Tahun & Peperiksaan ini jika perlu
  autoSyncLinkedCsvIfNeeded_(env, String(tahun).trim(), String(jenisPeperiksaan).trim(), cleanIc);

  var muridRows = ss.getSheetByName(SHEET_NAMES.MURID).getDataRange().getValues();
  var muridHeaders = muridRows.length > 0 ? muridRows[0] : [];
  var idxEmel = muridHeaders.indexOf('EMEL_DELIMA');
  if (idxEmel === -1) idxEmel = 9;
  var idxMuridNextClass = muridHeaders.indexOf('KELAS_TAHUN_DEPAN');

  var student = null;
  for (var i = 1; i < muridRows.length; i++) {
    var rowIc = String(muridRows[i][3] || '').replace(/[\s-]/g, '').trim();
    if (rowIc === cleanIc) {
      student = {
        id: muridRows[i][0],
        nama: muridRows[i][2],
        noIcBertopeng: '******-**-' + cleanIc.slice(-4),
        tingkatan: muridRows[i][4],
        kelas: muridRows[i][5],
        pakej: muridRows[i][6],
        guruKelas: muridRows[i][7],
        emelDelima: muridRows[i][idxEmel] || '',
        kelasTahunDepan: idxMuridNextClass !== -1 ? String(muridRows[i][idxMuridNextClass] || '').trim() : ''
      };
      break;
    }
  }

  if (!student) {
    throw new Error('Rekod keputusan bagi kombinasi Tahun, Jenis Peperiksaan dan No. Kad Pengenalan tersebut tidak dijumpai.');
  }

  var keputRows = ss.getSheetByName(SHEET_NAMES.KEPUTUSAN).getDataRange().getValues();
  var keputHeaders = keputRows.length > 0 ? keputRows[0] : [];
  var idxKedKelas = keputHeaders.indexOf('KEDUDUKAN_KELAS');
  if (idxKedKelas === -1) idxKedKelas = 11;
  var idxKedTing = keputHeaders.indexOf('KEDUDUKAN_TINGKATAN');
  if (idxKedTing === -1) idxKedTing = 12;
  var idxTidakHadir = keputHeaders.indexOf('JUMLAH_HARI_TIDAK_HADIR');
  if (idxTidakHadir === -1) idxTidakHadir = 13;
  var idxKeputNextClass = keputHeaders.indexOf('KELAS_TAHUN_DEPAN');
  var idxKeputTing = keputHeaders.indexOf('TINGKATAN_PEPERIKSAAN');
  var idxKeputKelas = keputHeaders.indexOf('KELAS_PEPERIKSAAN');
  var idxKeputNama = keputHeaders.indexOf('NAMA_PEPERIKSAAN');
  var idxKeputEmel = keputHeaders.indexOf('EMEL_DELIMA_PEPERIKSAAN');
  var idxKeputGuru = keputHeaders.indexOf('GURU_KELAS_PEPERIKSAAN');

  var matchingKeputRows = [];
  for (var j = 1; j < keputRows.length; j++) {
    if (
      String(keputRows[j][1]) === String(student.id) &&
      String(keputRows[j][2]) === String(tahun) &&
      String(keputRows[j][3]).toUpperCase() === String(jenisPeperiksaan).toUpperCase()
    ) {
      matchingKeputRows.push(keputRows[j]);
    }
  }

  if (matchingKeputRows.length === 0) {
    throw new Error('Rekod keputusan bagi kombinasi Tahun, Jenis Peperiksaan dan No. Kad Pengenalan tersebut tidak dijumpai.');
  }

  var examNama = student.nama;
  var examTingkatan = student.tingkatan;
  var examKelas = student.kelas;
  var examEmel = student.emelDelima;
  var examGuru = student.guruKelas;
  for (var er = 0; er < matchingKeputRows.length; er++) {
    var rowSnap = matchingKeputRows[er];
    if (idxKeputNama !== -1 && rowSnap[idxKeputNama]) examNama = String(rowSnap[idxKeputNama]).trim();
    if (idxKeputTing !== -1 && rowSnap[idxKeputTing]) examTingkatan = String(rowSnap[idxKeputTing]).trim();
    if (idxKeputKelas !== -1 && rowSnap[idxKeputKelas]) examKelas = String(rowSnap[idxKeputKelas]).trim();
    if (idxKeputEmel !== -1 && rowSnap[idxKeputEmel]) examEmel = String(rowSnap[idxKeputEmel]).trim();
    if (idxKeputGuru !== -1 && rowSnap[idxKeputGuru]) examGuru = String(rowSnap[idxKeputGuru]).trim();
    if (examTingkatan !== student.tingkatan || examKelas !== student.kelas) break;
  }

  var keputusan = [];
  var jumlahMarkah = 0;
  var kiraMarkah = 0;
  var lulus = 0;
  var gagal = 0;
  var ulasan = '';
  var kehadiran = '';
  var kedudukanKelas = '';
  var kedudukanTingkatan = '';
  var jumlahHariTidakHadir = '';
  var kelasTahunDepan = '';

  var activeLowerScale = isLowerSecondaryGas_(examTingkatan) ? getLowerScaleFromSheet_(ss) : null;

  for (var mIdx = 0; mIdx < matchingKeputRows.length; mIdx++) {
    var kRow = matchingKeputRows[mIdx];
    var markah = kRow[6];
    var gred = String(kRow[7] || kiraGredMengikutTingkatan_(markah, examTingkatan, ss)).toUpperCase();
    var isLulus = markah !== 'TH' && gred !== 'F' && gred !== 'G' && gred !== 'TH';
    if (activeLowerScale && markah !== 'TH' && gred !== 'TH') {
      for (var rIdx = 0; rIdx < activeLowerScale.length; rIdx++) {
        if (String(activeLowerScale[rIdx].gred).toUpperCase() === gred) {
          isLulus = Boolean(activeLowerScale[rIdx].lulus);
          break;
        }
      }
    }
    if (isLulus) lulus++; else gagal++;
    if (markah !== 'TH' && !isNaN(Number(markah))) {
      jumlahMarkah += Number(markah);
      kiraMarkah++;
    }
    if (!ulasan && kRow[8]) ulasan = kRow[8];
    if (!kehadiran && kRow[9]) kehadiran = kRow[9];
    if (!kedudukanKelas && kRow[idxKedKelas]) kedudukanKelas = String(kRow[idxKedKelas]);
    if (!kedudukanTingkatan && kRow[idxKedTing]) kedudukanTingkatan = String(kRow[idxKedTing]);
    if (jumlahHariTidakHadir === '' && kRow[idxTidakHadir] !== '' && kRow[idxTidakHadir] !== undefined) {
      jumlahHariTidakHadir = String(kRow[idxTidakHadir]);
    }
    if (!kelasTahunDepan && idxKeputNextClass !== -1 && kRow[idxKeputNextClass]) {
      kelasTahunDepan = String(kRow[idxKeputNextClass]).trim();
    }

    keputusan.push({
      bil: keputusan.length + 1,
      kod: kRow[4],
      mataPelajaran: kRow[5],
      markah: markah,
      gred: gred,
      lulus: isLulus
    });
  }

  var purata = kiraMarkah > 0 ? Number((jumlahMarkah / kiraMarkah).toFixed(2)) : 0;
  return {
    maklumatMurid: {
      nama: examNama,
      noIcBertopeng: student.noIcBertopeng,
      tingkatan: examTingkatan,
      kelas: examKelas,
      kelasTahunDepan: kelasTahunDepan || student.kelasTahunDepan || '',
      namaPeperiksaan: jenisPeperiksaan,
      tahunPeperiksaan: tahun,
      emelDelima: examEmel,
      guruKelas: examGuru,
      kehadiran: kehadiran,
      jumlahHariTidakHadir: jumlahHariTidakHadir,
      kedudukanKelas: kedudukanKelas,
      kedudukanTingkatan: kedudukanTingkatan,
      ulasanGuru: ulasan
    },
    keputusan: keputusan,
    rumusan: {
      jumlahSubjek: keputusan.length,
      bilanganLulus: lulus,
      bilanganGagal: gagal,
      purataMarkah: purata,
      ringkasanPencapaian: 'Lulus ' + lulus + ' daripada ' + keputusan.length + ' mata pelajaran yang diambil.'
    }
  };
}

/**
 * Penjanaan Fail PDF Sebenar & Simpanan ke Folder Google Drive (SLIP KEPUTUSAN PDF)
 */
function janaDanSimpanPdf(tahun, jenisPeperiksaan, noIc) {
  var slip = semakKeputusanMurid(tahun, jenisPeperiksaan, noIc);
  var config = getPublicConfig();

  var rowsHtml = slip.keputusan.map(function(k) {
    return '<tr>' +
      '<td style="text-align:center;">' + k.bil + '</td>' +
      '<td>' + escapeHtml_(k.mataPelajaran) + '</td>' +
      '<td style="text-align:center;">' + escapeHtml_(String(k.markah)) + '</td>' +
      '<td style="text-align:center;font-weight:bold;">' + escapeHtml_(k.gred) + '</td>' +
    '</tr>';
  }).join('');

  var html = '<html><head><style>' +
    'body{font-family:Arial,sans-serif;font-size:12px;color:#0f172a;padding:24px;}' +
    'h1,h2,h3{margin:2px 0;text-align:center;}' +
    'table{width:100%;border-collapse:collapse;margin-top:14px;}' +
    'th,td{border:1px solid #cbd5e1;padding:7px 10px;}' +
    'th{background:#1e3a8a;color:#fff;text-align:left;}' +
    '.box{border:1px solid #cbd5e1;padding:10px;margin-top:12px;background:#f8fafc;}' +
    '</style></head><body>' +
    '<h2>' + escapeHtml_(config.namaSekolah) + '</h2>' +
    '<h3>SLIP KEPUTUSAN PEPERIKSAAN MURID</h3>' +
    '<div class="box">' +
    '<b>Nama Murid:</b> ' + escapeHtml_(slip.maklumatMurid.nama) + '<br/>' +
    '<b>No. Kad Pengenalan:</b> ' + escapeHtml_(slip.maklumatMurid.noIcBertopeng) + '<br/>' +
    '<b>E-mel DELIMa:</b> ' + escapeHtml_(slip.maklumatMurid.emelDelima || '—') + '<br/>' +
    '<b>Tingkatan / Kelas:</b> ' + escapeHtml_(slip.maklumatMurid.tingkatan + ' · ' + slip.maklumatMurid.kelas) +
    ' &nbsp;|&nbsp; <b>Kelas Tahun Depan:</b> ' + escapeHtml_(slip.maklumatMurid.kelasTahunDepan || '—') + '<br/>' +
    '<b>Peperiksaan / Tahun:</b> ' + escapeHtml_(slip.maklumatMurid.namaPeperiksaan + ' (' + slip.maklumatMurid.tahunPeperiksaan + ')') + '<br/>' +
    '<b>Kedudukan Dalam Kelas:</b> ' + escapeHtml_(slip.maklumatMurid.kedudukanKelas || '—') +
    ' &nbsp;|&nbsp; <b>Kedudukan Dalam Tingkatan:</b> ' + escapeHtml_(slip.maklumatMurid.kedudukanTingkatan || '—') + '<br/>' +
    '<b>Rekod Kehadiran:</b> ' + escapeHtml_(slip.maklumatMurid.kehadiran || '—') +
    ' &nbsp;|&nbsp; <b>Jumlah Hari Tidak Hadir:</b> ' + escapeHtml_(slip.maklumatMurid.jumlahHariTidakHadir ? slip.maklumatMurid.jumlahHariTidakHadir + ' hari' : '—') +
    '</div>' +
    '<table><thead><tr><th style="width:40px;text-align:center;">Bil.</th><th>Mata Pelajaran</th><th style="width:80px;text-align:center;">Markah</th><th style="width:80px;text-align:center;">Gred</th></tr></thead>' +
    '<tbody>' + rowsHtml + '</tbody></table>' +
    '<div class="box">' +
    '<b>Rumusan:</b> Jumlah Mata Pelajaran: ' + slip.rumusan.jumlahSubjek +
    ' | Bilangan Lulus: ' + slip.rumusan.bilanganLulus +
    ' | Bilangan Gagal: ' + slip.rumusan.bilanganGagal +
    ' | Purata Markah: ' + slip.rumusan.purataMarkah + '%<br/>' +
    '<b>Ringkasan Pencapaian:</b> ' + escapeHtml_(slip.rumusan.ringkasanPencapaian) +
    '</div></body></html>';

  var pdfBlob = Utilities.newBlob(html, 'text/html', 'slip.html').getAs('application/pdf');
  var fileName = 'SLIP_' + slip.maklumatMurid.kelas.replace(/\s+/g, '_') + '_' + slip.maklumatMurid.tahunPeperiksaan + '.pdf';
  pdfBlob.setName(fileName);

  var env = ensurePortalReady_();
  var pdfFile = env.folders['SLIP KEPUTUSAN PDF'].createFile(pdfBlob);

  return {
    fileName: fileName,
    base64: Utilities.base64Encode(pdfBlob.getBytes()),
    driveUrl: pdfFile.getUrl()
  };
}

/**
 * Pengesahan Pentadbir di Pelayan
 */
function adminAuthStatus() {
  var env = ensurePortalReady_();
  var sheet = env.spreadsheet.getSheetByName(SHEET_NAMES.PENTADBIR);
  return { needsSetup: sheet.getLastRow() <= 1 };
}

function adminSetupFirstAccount(username, nama, password) {
  if (!username || !nama || !password || password.length < 8) {
    throw new Error('Nama pengguna, nama dan kata laluan minimum 8 aksara diperlukan.');
  }
  var env = ensurePortalReady_();
  var sheet = env.spreadsheet.getSheetByName(SHEET_NAMES.PENTADBIR);
  if (sheet.getLastRow() > 1) {
    throw new Error('Pentadbir utama telah didaftarkan.');
  }
  var salt = Utilities.getUuid();
  var hash = hashSha256_(password + ':' + salt);
  sheet.appendRow(['adm-1', username.toLowerCase(), nama, Session.getActiveUser().getEmail(), 'SUPER_ADMIN', hash, salt, new Date().toISOString()]);
  logAktiviti_(env.spreadsheet, nama, 'TUNTUT PENTADBIR', 'Akaun pentadbir utama didaftarkan.');
  return issueGasToken_(username.toLowerCase(), nama);
}

function adminLogin(username, password) {
  var env = ensurePortalReady_();
  var sheet = env.spreadsheet.getSheetByName(SHEET_NAMES.PENTADBIR);
  var rows = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][1]).toLowerCase() === String(username || '').trim().toLowerCase()) {
      var storedHash = rows[i][5];
      var salt = rows[i][6];
      if (hashSha256_(password + ':' + salt) === storedHash) {
        logAktiviti_(env.spreadsheet, rows[i][2], 'LOG MASUK', 'Log masuk pentadbir berjaya.');
        return issueGasToken_(rows[i][1], rows[i][2]);
      }
    }
  }
  throw new Error('Nama pengguna atau kata laluan tidak sah.');
}

function issueGasToken_(username, nama) {
  var token = Utilities.getUuid() + '-' + new Date().getTime();
  CacheService.getScriptCache().put('ADM_' + token, JSON.stringify({ username: username, nama: nama }), 14400);
  return { token: token, nama: nama, username: username };
}

function verifyGasToken_(token) {
  if (!token) throw new Error('Sesi pentadbir tidak sah.');
  var raw = CacheService.getScriptCache().get('ADM_' + token);
  if (!raw) throw new Error('Sesi tamat. Sila log masuk semula.');
  return JSON.parse(raw);
}

function adminGetDashboard(token) {
  verifyGasToken_(token);
  var env = ensurePortalReady_();
  var ss = env.spreadsheet;
  var cfg = getPublicConfig();
  var muridAll = ss.getSheetByName(SHEET_NAMES.MURID).getDataRange().getValues();
  var muridHeaders = muridAll.length > 0 ? muridAll[0] : [];
  var idxEmel = muridHeaders.indexOf('EMEL_DELIMA');
  if (idxEmel === -1) idxEmel = 9;
  var idxNextClass = muridHeaders.indexOf('KELAS_TAHUN_DEPAN');
  var murid = muridAll.slice(1);
  var keput = ss.getSheetByName(SHEET_NAMES.KEPUTUSAN).getDataRange().getValues().slice(1);
  var subjek = ss.getSheetByName(SHEET_NAMES.SUBJEK).getDataRange().getValues().slice(1);
  var logs = ss.getSheetByName(SHEET_NAMES.LOG).getDataRange().getValues().slice(1, 30);

  var stuSet = {};
  keput.forEach(function(r) { stuSet[r[1]] = true; });

  return {
    stats: {
      jumlahMurid: murid.length,
      jumlahMuridAdaKeputusan: Object.keys(stuSet).length,
      jumlahRekodKeputusan: keput.length,
      jumlahSubjek: subjek.length,
      tarikhKemasKiniTerakhir: new Date().toISOString()
    },
    senaraiTahun: cfg.senaraiTahun,
    senaraiPeperiksaan: cfg.senaraiPeperiksaan,
    csvLinks: getCsvDriveLinks_(ss),
    murid: murid.map(function(r) {
      return { id: r[0], idMurid: r[1], nama: r[2], noIc: r[3], tingkatan: r[4], kelas: r[5], pakej: r[6], guruKelas: r[7], emelDelima: r[idxEmel] || '', kelasTahunDepan: idxNextClass !== -1 ? (r[idxNextClass] || '') : '' };
    }),
    logs: logs.map(function(l) {
      return { masa: l[1], pentadbir: l[2], tindakan: l[3], butiran: l[4] };
    })
  };
}

/**
 * ============================================================================
 * PAUTAN & PENYEGERAKAN FAIL CSV GOOGLE DRIVE (TERMASUK FOLDER IMPORT DATA)
 * ============================================================================
 */
function parseDriveFileId_(urlOrId) {
  var raw = String(urlOrId || '').trim();
  if (!raw) return null;
  if (/^[a-zA-Z0-9_-]{15,}$/.test(raw)) return raw;
  var mFile = raw.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (mFile) return mFile[1];
  var mSheet = raw.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (mSheet) return mSheet[1];
  var mParam = raw.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (mParam) return mParam[1];
  return null;
}

function getCsvDriveLinks_(ss) {
  var sheet = ss.getSheetByName(SHEET_NAMES.TETAPAN);
  var rows = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (rows[i][0] === 'CSV_DRIVE_LINKS') {
      try {
        var parsed = JSON.parse(rows[i][1] || '[]');
        return Array.isArray(parsed) ? parsed : [];
      } catch (e) {
        return [];
      }
    }
  }
  return [];
}

function saveCsvDriveLinks_(ss, links) {
  var sheet = ss.getSheetByName(SHEET_NAMES.TETAPAN);
  var rows = sheet.getDataRange().getValues();
  var serialized = JSON.stringify(links || []);
  for (var i = 1; i < rows.length; i++) {
    if (rows[i][0] === 'CSV_DRIVE_LINKS') {
      sheet.getRange(i + 1, 2).setValue(serialized);
      return;
    }
  }
  sheet.appendRow(['CSV_DRIVE_LINKS', serialized]);
}

function readDriveFileAsCsvText_(fileId) {
  var file = DriveApp.getFileById(fileId);
  var mime = file.getMimeType();
  var name = file.getName();
  if (mime === MimeType.GOOGLE_SHEETS) {
    var extSs = SpreadsheetApp.openById(fileId);
    var values = extSs.getActiveSheet().getDataRange().getValues();
    var csvLines = values.map(function(row) {
      return row.map(function(cell) {
        var s = String(cell === null || cell === undefined ? '' : cell);
        if (s.indexOf(',') !== -1 || s.indexOf('"') !== -1 || s.indexOf('\n') !== -1) {
          return '"' + s.replace(/"/g, '""') + '"';
        }
        return s;
      }).join(',');
    });
    return { name: name, csvText: csvLines.join('\n') };
  }
  return { name: name, csvText: file.getBlob().getDataAsString('UTF-8') };
}

function adminLinkAndSyncDriveCsv(token, tahun, jenisPeperiksaan, driveUrlOrId, autoSyncOnCheck) {
  var user = verifyGasToken_(token);
  var fileId = parseDriveFileId_(driveUrlOrId);
  if (!fileId) {
    throw new Error('Pautan atau ID fail CSV Google Drive tidak sah.');
  }
  if (!tahun || !jenisPeperiksaan) {
    throw new Error('Sila pilih Tahun dan Jenis Peperiksaan.');
  }

  var env = ensurePortalReady_();
  var ss = env.spreadsheet;
  var fileObj = readDriveFileAsCsvText_(fileId);
  var summary = importCsvTextIntoSheets_(ss, fileObj.csvText, String(tahun).trim(), String(jenisPeperiksaan).trim().toUpperCase(), user.nama);

  var links = getCsvDriveLinks_(ss);
  var nowIso = new Date().toISOString();
  var found = null;
  for (var i = 0; i < links.length; i++) {
    if (links[i].fileId === fileId && links[i].tahun === String(tahun) && String(links[i].jenisPeperiksaan).toUpperCase() === String(jenisPeperiksaan).toUpperCase()) {
      found = links[i];
      break;
    }
  }
  if (found) {
    found.label = fileObj.name;
    found.driveUrl = String(driveUrlOrId).trim();
    found.autoSyncOnCheck = Boolean(autoSyncOnCheck);
    found.lastSyncedAt = nowIso;
    found.studentCount = summary.totalValidStudents;
  } else {
    links.unshift({
      id: 'csvlnk-' + new Date().getTime(),
      fileId: fileId,
      label: fileObj.name,
      driveUrl: String(driveUrlOrId).trim(),
      tahun: String(tahun).trim(),
      jenisPeperiksaan: String(jenisPeperiksaan).trim().toUpperCase(),
      autoSyncOnCheck: Boolean(autoSyncOnCheck),
      lastSyncedAt: nowIso,
      studentCount: summary.totalValidStudents
    });
  }
  saveCsvDriveLinks_(ss, links);

  return {
    success: true,
    fileName: fileObj.name,
    importedStudents: summary.importedStudents,
    importedResults: summary.importedResults,
    totalValidStudents: summary.totalValidStudents,
    skippedRows: summary.skippedRows,
    links: links
  };
}

function adminSyncImportDataFolder(token, tahun, jenisPeperiksaan) {
  var user = verifyGasToken_(token);
  var env = ensurePortalReady_();
  var folder = env.folders['IMPORT DATA'];
  var files = folder.getFiles();
  var totalFiles = 0;
  var totalStudents = 0;
  var totalResults = 0;

  while (files.hasNext()) {
    var f = files.next();
    var mime = f.getMimeType();
    var name = f.getName();
    if (name.toLowerCase().slice(-4) === '.csv' || mime === MimeType.CSV || mime === MimeType.GOOGLE_SHEETS) {
      var data = readDriveFileAsCsvText_(f.getId());
      var res = importCsvTextIntoSheets_(env.spreadsheet, data.csvText, String(tahun).trim(), String(jenisPeperiksaan).trim().toUpperCase(), user.nama);
      totalFiles++;
      totalStudents += res.totalValidStudents;
      totalResults += res.importedResults;
    }
  }

  if (totalFiles === 0) {
    throw new Error('Tiada fail CSV ditemui dalam folder Google Drive IMPORT DATA.');
  }

  return {
    success: true,
    totalFiles: totalFiles,
    totalStudents: totalStudents,
    totalResults: totalResults
  };
}

function autoSyncLinkedCsvIfNeeded_(env, tahun, jenisPeperiksaan, cleanIc) {
  var ss = env.spreadsheet;
  var links = getCsvDriveLinks_(ss);
  var matching = links.filter(function(l) {
    return l.autoSyncOnCheck && l.fileId && String(l.tahun) === tahun && String(l.jenisPeperiksaan).toUpperCase() === jenisPeperiksaan.toUpperCase();
  });
  if (matching.length === 0) return;

  // Semak jika murid & rekod sudah wujud dalam Sheets
  var hasData = false;
  var muridRows = ss.getSheetByName(SHEET_NAMES.MURID).getDataRange().getValues();
  var stuId = null;
  for (var i = 1; i < muridRows.length; i++) {
    if (String(muridRows[i][3] || '').replace(/[\s-]/g, '').trim() === cleanIc) {
      stuId = muridRows[i][0];
      break;
    }
  }
  if (stuId) {
    var keputRows = ss.getSheetByName(SHEET_NAMES.KEPUTUSAN).getDataRange().getValues();
    for (var j = 1; j < keputRows.length; j++) {
      if (String(keputRows[j][1]) === String(stuId) && String(keputRows[j][2]) === tahun && String(keputRows[j][3]).toUpperCase() === jenisPeperiksaan.toUpperCase()) {
        hasData = true;
        break;
      }
    }
  }

  var fiveMinsMs = 5 * 60 * 1000;
  var nowMs = new Date().getTime();
  var changed = false;

  matching.forEach(function(lnk) {
    var lastMs = lnk.lastSyncedAt ? new Date(lnk.lastSyncedAt).getTime() : 0;
    if (!hasData || !lastMs || nowMs - lastMs > fiveMinsMs) {
      try {
        var fileObj = readDriveFileAsCsvText_(lnk.fileId);
        var res = importCsvTextIntoSheets_(ss, fileObj.csvText, lnk.tahun, lnk.jenisPeperiksaan, 'Auto-Segerak Drive');
        lnk.lastSyncedAt = new Date().toISOString();
        lnk.studentCount = res.totalValidStudents;
        changed = true;
      } catch (e) {
        // Kekalkan data sedia ada jika fail sementara tidak dapat dicapai
      }
    }
  });

  if (changed) {
    saveCsvDriveLinks_(ss, links);
  }
}

function parseCsvRowsGas_(csvText) {
  var rows = [];
  var currentRow = [];
  var currentCell = '';
  var inQuotes = false;
  var cleanText = String(csvText || '').replace(/^\uFEFF/, '');

  for (var i = 0; i < cleanText.length; i++) {
    var ch = cleanText[i];
    var nextCh = cleanText[i + 1];
    if (inQuotes) {
      if (ch === '"' && nextCh === '"') {
        currentCell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        currentRow.push(currentCell.trim());
        currentCell = '';
      } else if (ch === '\r' && nextCh === '\n') {
        currentRow.push(currentCell.trim());
        rows.push(currentRow);
        currentRow = [];
        currentCell = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        currentRow.push(currentCell.trim());
        rows.push(currentRow);
        currentRow = [];
        currentCell = '';
      } else {
        currentCell += ch;
      }
    }
  }
  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    rows.push(currentRow);
  }
  return rows.filter(function(r) {
    return r.some(function(c) { return c !== ''; });
  });
}

function importCsvTextIntoSheets_(ss, csvText, tahun, jenisPeperiksaan, adminNama) {
  var parsedRows = parseCsvRowsGas_(csvText);
  if (parsedRows.length < 2) {
    throw new Error('Fail CSV kosong atau tiada baris data.');
  }

  var headers = parsedRows[0].map(function(h) { return h.trim().toUpperCase(); });
  var idx = {
    idMurid: headers.indexOf('ID MURID') !== -1 ? headers.indexOf('ID MURID') : headers.indexOf('ID_MURID'),
    nama: -1,
    ic: -1,
    emel: -1,
    kelas: headers.indexOf('KELAS'),
    kelasTahunDepan: -1,
    kehadiran: -1,
    tidakHadir: -1,
    kedKelas: headers.indexOf('KEDUDUKAN DALAM KELAS'),
    jumMurid: headers.indexOf('JUMLAH MURID'),
    kedTing: headers.indexOf('KEDUDUKAN DALAM TINGKATAN'),
    guruKelas: headers.indexOf('GURU KELAS'),
    ulasan: -1
  };

  for (var h = 0; h < headers.length; h++) {
    var hdr = headers[h];
    if (idx.nama === -1 && (hdr === 'NAMA PELAJAR' || hdr === 'NAMA MURID' || hdr === 'NAMA')) idx.nama = h;
    if (idx.ic === -1 && (hdr === 'IC MURID' || hdr === 'NO IC' || hdr === 'NO. KP' || hdr === 'IC')) idx.ic = h;
    if (idx.emel === -1 && (hdr.indexOf('E-MEL') !== -1 || hdr.indexOf('EMEL DELIMA') !== -1 || hdr.indexOf('EMAIL') !== -1)) idx.emel = h;
    if (idx.kelasTahunDepan === -1 && (hdr === 'KELAS TAHUN DEPAN' || hdr === 'KELAS TAHUN HADAPAN' || hdr === 'KELAS BAHARU' || hdr === 'KELAS PENEMPATAN' || hdr.indexOf('KELAS TAHUN DEPAN') !== -1 || hdr.indexOf('KELAS TAHUN HADAPAN') !== -1)) idx.kelasTahunDepan = h;
    if (idx.kehadiran === -1 && hdr.indexOf('KEHADIRAN') === 0) idx.kehadiran = h;
    if (idx.tidakHadir === -1 && (hdr === 'JUMLAH HARI TIDAK HADIR' || hdr === 'HARI TIDAK HADIR' || hdr === 'TIDAK HADIR')) idx.tidakHadir = h;
    if (idx.ulasan === -1 && (hdr === 'ULASAN GURU KELAS' || hdr === 'ULASAN')) idx.ulasan = h;
  }

  if (idx.nama === -1 || idx.ic === -1) {
    throw new Error('Lajur wajib NAMA PELAJAR dan IC MURID tidak ditemui dalam CSV.');
  }

  var subjectMap = {
    'BAHASA MELAYU': ['BM', 'Bahasa Melayu'],
    'BAHASA INGGERIS': ['BI', 'Bahasa Inggeris'],
    'MATEMATIK': ['MAT', 'Matematik'],
    'SEJARAH': ['SEJ', 'Sejarah'],
    'PENDIDIKAN ISLAM': ['PI', 'Pendidikan Islam'],
    'PENDIDIKAN MORAL': ['PM', 'Pendidikan Moral'],
    'FIZIK': ['FIZ', 'Fizik'],
    'KIMIA': ['KIM', 'Kimia'],
    'BIOLOGI': ['BIO', 'Biologi'],
    'MATEMATIK TAMBAHAN': ['MT', 'Matematik Tambahan'],
    'PERNIAGAAN': ['PN', 'Perniagaan'],
    'PRINSIP PERAKAUNAN': ['PA', 'Prinsip Perakaunan'],
    'REKA BENTUK TEKNOLOGI': ['RBT', 'Reka Bentuk Teknologi'],
    'REKA BENTUK DAN TEKNOLOGI': ['RBT', 'Reka Bentuk Teknologi'],
    'GEOGRAFI': ['GEO', 'Geografi'],
    'KESUSASTERAAN MELAYU KOMUNIKATIF': ['KMK', 'Kesusasteraan Melayu Komunikatif'],
    'BAHASA TAMIL': ['BT', 'Bahasa Tamil'],
    'AMALAN BAHASA MELAYU': ['ABM', 'Amalan Bahasa Melayu'],
    'KESUSASTERAAN TAMIL': ['KT', 'Kesusasteraan Tamil'],
    'MATEMATIK ALIRAN KEMAHIRAN': ['MAK', 'Matematik Aliran Kemahiran'],
    'PENDIDIKAN ISLAM ALIRAN KEMAHIRAN': ['PIAK', 'Pendidikan Islam Aliran Kemahiran'],
    'PENDIDIKAN MORAL ALIRAN KEMAHIRAN': ['PMAK', 'Pendidikan Moral Aliran Kemahiran'],
    'SAINS': ['SNS', 'Sains'],
    'PENDIDIKAN SENI VISUAL': ['PSV', 'Pendidikan Seni Visual'],
    'PENDIDIKAN JASMANI DAN PENDIDIKAN KESIHATAN': ['PJPK', 'Pendidikan Jasmani dan Pendidikan Kesihatan']
  };

  var subjectCols = [];
  Object.keys(subjectMap).forEach(function(hName) {
    var mCol = headers.indexOf(hName);
    if (mCol !== -1) {
      var gCol = headers.indexOf(hName + 'GRED');
      if (gCol === -1) gCol = headers.indexOf(hName + ' GRED');
      if (gCol === -1 && headers[mCol + 1] && headers[mCol + 1].indexOf('GRED') !== -1) gCol = mCol + 1;
      subjectCols.push({ markCol: mCol, gradeCol: gCol, kod: subjectMap[hName][0], nama: subjectMap[hName][1] });
    }
  });

  var muridSheet = ss.getSheetByName(SHEET_NAMES.MURID);
  var keputSheet = ss.getSheetByName(SHEET_NAMES.KEPUTUSAN);
  var muridVals = muridSheet.getDataRange().getValues();
  var keputVals = keputSheet.getDataRange().getValues();

  var icToIndex = {};
  for (var m = 1; m < muridVals.length; m++) {
    var mIc = String(muridVals[m][3] || '').replace(/[\s-]/g, '').trim();
    if (mIc) icToIndex[mIc] = m;
  }

  var resKeyToIndex = {};
  for (var k = 1; k < keputVals.length; k++) {
    var key = String(keputVals[k][1]) + '|' + String(keputVals[k][2]) + '|' + String(keputVals[k][3]).toUpperCase() + '|' + String(keputVals[k][4]);
    resKeyToIndex[key] = k;
  }

  var nowIso = new Date().toISOString();
  var importedStudents = 0;
  var importedResults = 0;
  var skippedRows = 0;
  var validIcSet = {};

  for (var r = 1; r < parsedRows.length; r++) {
    var row = parsedRows[r];
    var rawName = (row[idx.nama] || '').trim();
    var rawIc = String(row[idx.ic] || '').replace(/^'+/, '').replace(/[\s-]/g, '').trim();
    if (/^\d{11}$/.test(rawIc)) rawIc = '0' + rawIc;
    if (!rawName || !/^\d{12}$/.test(rawIc)) {
      skippedRows++;
      continue;
    }
    validIcSet[rawIc] = true;

    var kelas = idx.kelas !== -1 ? (row[idx.kelas] || '').trim().toUpperCase() : 'UMUM';
    var kelasTahunDepan = idx.kelasTahunDepan !== -1 ? (row[idx.kelasTahunDepan] || '').trim().toUpperCase() : '';
    var tingMatch = kelas.match(/^([1-5]|P)/i);
    var tingkatan = !tingMatch ? 'Tingkatan 5' : (tingMatch[1].toUpperCase() === 'P' ? 'Peralihan' : 'Tingkatan ' + tingMatch[1]);
    var pakej = kelas.indexOf('STEM') !== -1 ? 'Aliran STEM' : (kelas.indexOf('AK') !== -1 ? 'Aliran Perakaunan & Perniagaan' : (kelas.indexOf('PVMA') !== -1 ? 'Aliran Kemahiran (PVMA)' : 'Aliran Umum'));
    var emelDelima = idx.emel !== -1 ? (row[idx.emel] || '').trim() : '';
    var guruKelas = idx.guruKelas !== -1 ? (row[idx.guruKelas] || '').trim() : '';
    var idMurid = idx.idMurid !== -1 && row[idx.idMurid] ? row[idx.idMurid].trim() : 'CSV-' + r;

    var stuId;
    if (icToIndex[rawIc] !== undefined) {
      var existIdx = icToIndex[rawIc];
      stuId = muridVals[existIdx][0];
      muridVals[existIdx][2] = rawName.toUpperCase();
      muridVals[existIdx][4] = tingkatan;
      muridVals[existIdx][5] = kelas;
      muridVals[existIdx][6] = pakej;
      if (guruKelas) muridVals[existIdx][7] = guruKelas;
      if (emelDelima) muridVals[existIdx][9] = emelDelima;
      if (kelasTahunDepan) muridVals[existIdx][10] = kelasTahunDepan;
    } else {
      stuId = 'stu-csv-' + new Date().getTime() + '-' + r;
      muridVals.push([stuId, idMurid, rawName.toUpperCase(), rawIc, tingkatan, kelas, pakej, guruKelas, 'TIDAK', emelDelima, kelasTahunDepan]);
      icToIndex[rawIc] = muridVals.length - 1;
      importedStudents++;
    }

    var ulasan = idx.ulasan !== -1 ? (row[idx.ulasan] || '') : '';
    var kehadiran = idx.kehadiran !== -1 ? (row[idx.kehadiran] || '') : '';
    var tidakHadir = idx.tidakHadir !== -1 ? (row[idx.tidakHadir] || '').trim() : '';
    if (!tidakHadir && kehadiran.indexOf('/') !== -1) {
      var parts = kehadiran.split('/');
      var p0 = Number(parts[0]), p1 = Number(parts[1]);
      if (!isNaN(p0) && !isNaN(p1)) tidakHadir = String(Math.max(0, p1 - p0));
    }
    var rawKedKelas = idx.kedKelas !== -1 ? (row[idx.kedKelas] || '').trim() : '';
    var rawJumMurid = idx.jumMurid !== -1 ? (row[idx.jumMurid] || '').trim() : '';
    var kedKelas = (rawKedKelas && rawJumMurid && rawKedKelas.indexOf('/') === -1) ? rawKedKelas + ' / ' + rawJumMurid : rawKedKelas;
    var kedTing = idx.kedTing !== -1 ? (row[idx.kedTing] || '').trim() : '';

    for (var s = 0; s < subjectCols.length; s++) {
      var sc = subjectCols[s];
      var rawMark = (row[sc.markCol] || '').trim();
      if (rawMark === '') continue;

      var markahVal = 'TH';
      if (rawMark.toUpperCase() !== 'TH') {
        var num = Number(rawMark);
        if (isNaN(num)) continue;
        markahVal = Math.max(0, Math.min(100, Math.round(num)));
      }
      var rawGrade = sc.gradeCol !== -1 ? (row[sc.gradeCol] || '').trim().toUpperCase() : '';
      var gredVal = rawGrade || kiraGredMengikutTingkatan_(markahVal, tingkatan, ss);

      var rKey = stuId + '|' + tahun + '|' + jenisPeperiksaan.toUpperCase() + '|' + sc.kod;
      if (resKeyToIndex[rKey] !== undefined) {
        var rIdx = resKeyToIndex[rKey];
        keputVals[rIdx][6] = markahVal;
        keputVals[rIdx][7] = gredVal;
        keputVals[rIdx][8] = ulasan;
        keputVals[rIdx][9] = kehadiran;
        keputVals[rIdx][10] = nowIso;
        keputVals[rIdx][11] = kedKelas;
        keputVals[rIdx][12] = kedTing;
        keputVals[rIdx][13] = tidakHadir;
        if (kelasTahunDepan) keputVals[rIdx][14] = kelasTahunDepan;
        keputVals[rIdx][15] = tingkatan;
        keputVals[rIdx][16] = kelas;
        keputVals[rIdx][17] = rawName.toUpperCase();
        keputVals[rIdx][18] = pakej;
        if (emelDelima) keputVals[rIdx][19] = emelDelima;
        if (guruKelas) keputVals[rIdx][20] = guruKelas;
      } else {
        keputVals.push([
          'res-csv-' + new Date().getTime() + '-' + keputVals.length,
          stuId, tahun, jenisPeperiksaan.toUpperCase(), sc.kod, sc.nama, markahVal, gredVal,
          ulasan, kehadiran, nowIso, kedKelas, kedTing, tidakHadir, kelasTahunDepan,
          tingkatan, kelas, rawName.toUpperCase(), pakej, emelDelima, guruKelas
        ]);
        resKeyToIndex[rKey] = keputVals.length - 1;
      }
      importedResults++;
    }
  }

  for (var mr = 0; mr < muridVals.length; mr++) {
    while (muridVals[mr].length < 11) muridVals[mr].push('');
  }
  for (var kr = 0; kr < keputVals.length; kr++) {
    while (keputVals[kr].length < 21) keputVals[kr].push('');
  }

  if (muridVals.length > 1) {
    muridSheet.getRange(1, 1, muridVals.length, 11).setValues(muridVals);
  }
  if (keputVals.length > 1) {
    keputSheet.getRange(1, 1, keputVals.length, 21).setValues(keputVals);
  }

  var totalValid = Object.keys(validIcSet).length;
  logAktiviti_(ss, adminNama, 'SEGERAK CSV DRIVE', 'Menyegerak ' + totalValid + ' murid dan ' + importedResults + ' markah (' + jenisPeperiksaan + ' ' + tahun + ').');

  return {
    importedStudents: importedStudents,
    importedResults: importedResults,
    skippedRows: skippedRows,
    totalValidStudents: totalValid
  };
}

function adminCreateBackup(token) {
  var user = verifyGasToken_(token);
  var env = ensurePortalReady_();
  var ssFile = DriveApp.getFileById(env.spreadsheet.getId());
  var backupName = 'SANDARAN_' + SPREADSHEET_NAME + '_' + Utilities.formatDate(new Date(), 'Asia/Kuala_Lumpur', 'yyyyMMdd_HHmmss');
  var copy = ssFile.makeCopy(backupName, env.folders['SANDARAN DATABASE']);
  logAktiviti_(env.spreadsheet, user.nama, 'SANDARAN DRIVE', 'Salinan sandaran ' + backupName + ' dicipta.');
  return { name: backupName, url: copy.getUrl() };
}

function upsertSettingRow_(ss, key, value) {
  var sheet = ss.getSheetByName(SHEET_NAMES.TETAPAN);
  var rows = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === String(key)) {
      sheet.getRange(i + 1, 2).setValue(value);
      return;
    }
  }
  sheet.appendRow([key, value]);
}

function normalizeIcPad_(raw) {
  var digits = String(raw || '').replace(/^'+/, '').replace(/[\s-]/g, '').trim();
  if (/^\d{11}$/.test(digits)) return '0' + digits;
  return digits;
}

function syncExternalPayload_(payload) {
  var env = ensurePortalReady_();
  var ss = env.spreadsheet;
  if (Array.isArray(payload.MURID)) {
    var mSheet = ss.getSheetByName(SHEET_NAMES.MURID);
    mSheet.getRange(2, 1, Math.max(1, mSheet.getLastRow()), 11).clearContent();
    var mRows = payload.MURID.map(function(m) {
      return [
        m.id,
        m.idMurid,
        m.nama,
        normalizeIcPad_(m.noIc),
        m.tingkatan,
        m.kelas,
        m.pakej,
        m.guruKelas || '',
        m.isDummy ? 'YA' : 'TIDAK',
        m.emelDelima || '',
        m.kelasTahunDepan || ''
      ];
    });
    if (mRows.length > 0) {
      mSheet.getRange(2, 4, mRows.length, 1).setNumberFormat('@');
      mSheet.getRange(2, 1, mRows.length, 11).setValues(mRows);
    }
  }
  if (Array.isArray(payload.KEPUTUSAN)) {
    var kSheet = ss.getSheetByName(SHEET_NAMES.KEPUTUSAN);
    kSheet.getRange(2, 1, Math.max(1, kSheet.getLastRow()), 21).clearContent();
    var kRows = payload.KEPUTUSAN.map(function(k) {
      return [
        k.id, k.muridId, k.tahun, k.jenisPeperiksaan, k.subjekKod, k.subjekNama, k.markah, k.gred,
        k.ulasanGuru || '', k.kehadiran || '', k.updatedAt, k.kedudukanKelas || '',
        k.kedudukanTingkatan || '', k.jumlahHariTidakHadir || '', k.kelasTahunDepan || '',
        k.tingkatan || '', k.kelas || '', k.namaMurid || '', k.pakej || '', k.emelDelima || '', k.guruKelas || ''
      ];
    });
    if (kRows.length > 0) kSheet.getRange(2, 1, kRows.length, 21).setValues(kRows);
  }
  if (Array.isArray(payload.SUBJEK) && payload.SUBJEK.length > 0) {
    var sSheet = ss.getSheetByName(SHEET_NAMES.SUBJEK);
    sSheet.getRange(2, 1, Math.max(1, sSheet.getLastRow()), 4).clearContent();
    var sRows = payload.SUBJEK.map(function(s) {
      return [s.kod, s.nama, s.kategori, s.aktif ? 'YA' : 'TIDAK'];
    });
    sSheet.getRange(2, 1, sRows.length, 4).setValues(sRows);
  }
  if (payload.TETAPAN) {
    var t = payload.TETAPAN;
    if (t.namaSekolah) upsertSettingRow_(ss, 'NAMA_SEKOLAH', t.namaSekolah);
    if (t.alamatSekolah) upsertSettingRow_(ss, 'ALAMAT_SEKOLAH', t.alamatSekolah);
    if (Array.isArray(t.senaraiTahun)) upsertSettingRow_(ss, 'SENARAI_TAHUN', t.senaraiTahun.join(','));
    if (Array.isArray(t.senaraiPeperiksaan)) {
      upsertSettingRow_(ss, 'SENARAI_PEPERIKSAAN', t.senaraiPeperiksaan.map(function(e) { return e.kod; }).join(','));
      upsertSettingRow_(ss, 'SENARAI_PEPERIKSAAN_JSON', JSON.stringify(t.senaraiPeperiksaan));
    }
    if (Array.isArray(t.skalaGred)) {
      upsertSettingRow_(ss, 'SKALA_GRED_JSON', JSON.stringify(t.skalaGred));
    }
    if (Array.isArray(t.skalaGredMenengahRendah)) {
      saveLowerScaleToSheet_(ss, t.skalaGredMenengahRendah);
    }
    if (Array.isArray(t.csvDriveLinks)) {
      saveCsvDriveLinks_(ss, t.csvDriveLinks);
    }
    upsertSettingRow_(ss, 'KEMAS_KINI_TERAKHIR', new Date().toISOString());
  }
  logAktiviti_(ss, 'Portal Web', 'SEGERAK DATA', 'Penyegerakan penuh pangkalan data ke Google Sheets selesai.');
  return { ok: true, spreadsheetUrl: ss.getUrl() };
}

function exportPayloadToPortal_() {
  var env = ensurePortalReady_();
  var ss = env.spreadsheet;

  var muridRows = ss.getSheetByName(SHEET_NAMES.MURID).getDataRange().getValues();
  var keputRows = ss.getSheetByName(SHEET_NAMES.KEPUTUSAN).getDataRange().getValues();
  var subjekRows = ss.getSheetByName(SHEET_NAMES.SUBJEK).getDataRange().getValues();
  var tetapanRows = ss.getSheetByName(SHEET_NAMES.TETAPAN).getDataRange().getValues();
  var logRows = ss.getSheetByName(SHEET_NAMES.LOG).getDataRange().getValues();

  var settingsMap = {};
  for (var ti = 1; ti < tetapanRows.length; ti++) {
    settingsMap[String(tetapanRows[ti][0])] = tetapanRows[ti][1];
  }

  var keputList = [];
  var profilesByStudent = {};
  for (var ki = 1; ki < keputRows.length; ki++) {
    var kr = keputRows[ki];
    if (!kr[0] || !kr[1]) continue;
    var rawMark = kr[6];
    var markVal = String(rawMark).toUpperCase() === 'TH' ? 'TH' : Number(rawMark);
    if (markVal !== 'TH' && isNaN(markVal)) markVal = 0;

    var rec = {
      id: String(kr[0]),
      muridId: String(kr[1]),
      tahun: String(kr[2] || '2026').trim(),
      jenisPeperiksaan: String(kr[3] || '').trim().toUpperCase(),
      subjekKod: String(kr[4] || '').trim().toUpperCase(),
      subjekNama: String(kr[5] || '').trim(),
      markah: markVal,
      gred: String(kr[7] || '').trim().toUpperCase(),
      ulasanGuru: kr[8] ? String(kr[8]) : '',
      kehadiran: kr[9] ? String(kr[9]) : '',
      updatedAt: kr[10] ? String(kr[10]) : new Date().toISOString(),
      kedudukanKelas: kr[11] ? String(kr[11]) : '',
      kedudukanTingkatan: kr[12] ? String(kr[12]) : '',
      jumlahHariTidakHadir: kr[13] !== undefined && kr[13] !== '' ? String(kr[13]) : '',
      kelasTahunDepan: kr[14] ? String(kr[14]).trim().toUpperCase() : '',
      tingkatan: kr[15] ? String(kr[15]).trim() : '',
      kelas: kr[16] ? String(kr[16]).trim().toUpperCase() : '',
      namaMurid: kr[17] ? String(kr[17]).trim().toUpperCase() : '',
      pakej: kr[18] ? String(kr[18]).trim() : '',
      emelDelima: kr[19] ? String(kr[19]).trim() : '',
      guruKelas: kr[20] ? String(kr[20]).trim() : ''
    };
    keputList.push(rec);

    var eKey = rec.tahun + '|' + rec.jenisPeperiksaan;
    if (!profilesByStudent[rec.muridId]) profilesByStudent[rec.muridId] = {};
    if (!profilesByStudent[rec.muridId][eKey]) {
      profilesByStudent[rec.muridId][eKey] = {
        tahun: rec.tahun,
        jenisPeperiksaan: rec.jenisPeperiksaan,
        nama: rec.namaMurid || '',
        tingkatan: rec.tingkatan || 'Tingkatan 5',
        kelas: rec.kelas || 'UMUM',
        pakej: rec.pakej || 'Aliran Umum',
        emelDelima: rec.emelDelima || '',
        guruKelas: rec.guruKelas || '',
        kelasTahunDepan: rec.kelasTahunDepan || '',
        kedudukanKelas: rec.kedudukanKelas || '',
        kedudukanTingkatan: rec.kedudukanTingkatan || '',
        kehadiran: rec.kehadiran || '',
        jumlahHariTidakHadir: rec.jumlahHariTidakHadir || '',
        ulasanGuru: rec.ulasanGuru || '',
        updatedAt: rec.updatedAt
      };
    }
  }

  var muridList = [];
  for (var mi = 1; mi < muridRows.length; mi++) {
    var mr = muridRows[mi];
    if (!mr[0] || !mr[2]) continue;
    var sId = String(mr[0]);
    muridList.push({
      id: sId,
      idMurid: String(mr[1] || ''),
      nama: String(mr[2]).trim().toUpperCase(),
      noIc: normalizeIcPad_(mr[3]),
      tingkatan: String(mr[4] || 'Tingkatan 5').trim(),
      kelas: String(mr[5] || 'UMUM').trim().toUpperCase(),
      pakej: String(mr[6] || 'Aliran Umum').trim(),
      guruKelas: mr[7] ? String(mr[7]).trim() : '',
      isDummy: String(mr[8] || '').toUpperCase() === 'YA',
      emelDelima: mr[9] ? String(mr[9]).trim() : '',
      kelasTahunDepan: mr[10] ? String(mr[10]).trim().toUpperCase() : '',
      examProfiles: profilesByStudent[sId] || undefined
    });
  }

  var subjekList = [];
  for (var si = 1; si < subjekRows.length; si++) {
    var sr = subjekRows[si];
    if (!sr[0]) continue;
    subjekList.push({
      kod: String(sr[0]).trim().toUpperCase(),
      nama: String(sr[1] || sr[0]).trim(),
      kategori: String(sr[2] || 'TERAS').trim(),
      aktif: String(sr[3] || 'YA').toUpperCase() !== 'TIDAK'
    });
  }

  var senaraiPeperiksaan = null;
  if (settingsMap['SENARAI_PEPERIKSAAN_JSON']) {
    try { senaraiPeperiksaan = JSON.parse(settingsMap['SENARAI_PEPERIKSAAN_JSON']); } catch (e) {}
  }
  if (!Array.isArray(senaraiPeperiksaan) && settingsMap['SENARAI_PEPERIKSAAN']) {
    senaraiPeperiksaan = String(settingsMap['SENARAI_PEPERIKSAAN']).split(',').map(function(c) {
      var clean = c.trim();
      return { kod: clean, nama: clean, aktif: true };
    }).filter(function(item) { return item.kod !== ''; });
  }

  var skalaGred = null;
  if (settingsMap['SKALA_GRED_JSON']) {
    try { skalaGred = JSON.parse(settingsMap['SKALA_GRED_JSON']); } catch (e) {}
  }

  var logsList = [];
  for (var li = 1; li < logRows.length && li <= 100; li++) {
    var lr = logRows[li];
    if (!lr[0]) continue;
    logsList.push({
      id: String(lr[0]),
      timestamp: String(lr[1] || new Date().toISOString()),
      adminNama: String(lr[2] || 'Sistem'),
      tindakan: String(lr[3] || ''),
      butiran: String(lr[4] || '')
    });
  }

  return {
    ok: true,
    payload: {
      MURID: muridList,
      KEPUTUSAN: keputList,
      SUBJEK: subjekList,
      TETAPAN: {
        namaSekolah: settingsMap['NAMA_SEKOLAH'] || undefined,
        alamatSekolah: settingsMap['ALAMAT_SEKOLAH'] || undefined,
        senaraiTahun: settingsMap['SENARAI_TAHUN']
          ? String(settingsMap['SENARAI_TAHUN']).split(',').map(function(y) { return y.trim(); }).filter(Boolean)
          : undefined,
        senaraiPeperiksaan: senaraiPeperiksaan || undefined,
        skalaGred: Array.isArray(skalaGred) ? skalaGred : undefined,
        skalaGredMenengahRendah: getLowerScaleFromSheet_(ss),
        csvDriveLinks: getCsvDriveLinks_(ss),
        lastUpdated: settingsMap['KEMAS_KINI_TERAKHIR'] || new Date().toISOString()
      },
      LOG_AKTIVITI: logsList
    }
  };
}

function logAktiviti_(ss, pentadbir, tindakan, butiran) {
  var sheet = ss.getSheetByName(SHEET_NAMES.LOG);
  sheet.appendRow(['log-' + new Date().getTime(), new Date().toISOString(), pentadbir, tindakan, butiran]);
}

function hashSha256_(str) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, str, Utilities.Charset.UTF_8);
  return bytes.map(function(b) {
    var v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');
}

function escapeHtml_(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
