import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Save,
  Upload,
  Plus,
  Trash2,
  Users,
  Link2,
  RefreshCw,
  FileText,
  Download,
  Search,
  FolderSync,
} from 'lucide-react';
import type {
  CsvDriveLinkConfig,
  ExamDatasetSummary,
  GradeRule,
  PortalSettings,
  ResultRecord,
  StudentRecord,
  StudentSlipResponse,
  SubjectRecord,
} from '../../types';
import { generateClassBulkSlipPdf, generateResultSlipPdf } from '../../utils/pdfSlipGenerator';
import { downloadJsonBackup } from '../../utils/localSnapshotDb';

interface AdminResultsTabProps {
  students: StudentRecord[];
  subjects: SubjectRecord[];
  settings: PortalSettings;
  examDatasetSummaries?: ExamDatasetSummary[];
  token: string;
  onRefresh: () => Promise<void>;
  onAuthExpired?: () => void;
  onOpenSlip?: (studentId: string, tahun: string, exam: string) => void;
}

type SubMode = 'individu' | 'berkumpulan' | 'csv';

interface EditableEntry {
  subjekKod: string;
  markah: string;
  gred: string;
}

interface ExamSlipRow {
  id: string;
  idMurid: string;
  nama: string;
  noIc: string;
  kelas: string;
  tingkatan: string;
  emelDelima: string;
  jumlahSubjek: number;
  bilanganLulus: number;
  purataMarkah: number;
  kedudukanKelas: string;
  kedudukanTingkatan: string;
  jumlahHariTidakHadir: string;
}

const DEFAULT_LOWER_SCALE: GradeRule[] = [
  { gred: 'A', minMarkah: 82, maxMarkah: 100, lulus: true, nilaiGred: 1, keterangan: 'Cemerlang' },
  { gred: 'B', minMarkah: 66, maxMarkah: 81, lulus: true, nilaiGred: 2, keterangan: 'Kepujian' },
  { gred: 'C', minMarkah: 50, maxMarkah: 65, lulus: true, nilaiGred: 3, keterangan: 'Baik' },
  { gred: 'D', minMarkah: 35, maxMarkah: 49, lulus: true, nilaiGred: 4, keterangan: 'Memuaskan' },
  { gred: 'E', minMarkah: 20, maxMarkah: 34, lulus: true, nilaiGred: 5, keterangan: 'Mencapai Tahap Minimum' },
  { gred: 'F', minMarkah: 0, maxMarkah: 19, lulus: false, nilaiGred: 6, keterangan: 'Belum Mencapai Tahap Minimum / Gagal' },
];

function isLowerSecondaryFormClient(tingkatan?: string, kelas?: string): boolean {
  const t = String(tingkatan || '').trim().toUpperCase();
  const k = String(kelas || '').trim().toUpperCase();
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
  if (
    k &&
    (k.includes('PERALIHAN') ||
      /^PER(?:\s|-|\d|$)/.test(k) ||
      /^P\.?\s*A\.?(?:\s|-|\d|$)/.test(k) ||
      /^P(?:\s|-|\d|$)/.test(k))
  ) {
    return true;
  }
  return false;
}

export const AdminResultsTab: React.FC<AdminResultsTabProps> = ({
  students,
  subjects,
  settings,
  examDatasetSummaries = [],
  token,
  onRefresh,
  onAuthExpired,
  onOpenSlip,
}) => {
  const [mode, setMode] = useState<SubMode>('csv');
  const [tahun, setTahun] = useState(settings.senaraiTahun[0] || '2026');
  const [exam, setExam] = useState(
    settings.senaraiPeperiksaan.find((e) => e.kod === 'UASA')?.kod ||
      settings.senaraiPeperiksaan[0]?.kod ||
      'PERCUBAAN SPM'
  );
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const parseApiResponse = useCallback(
    async (res: Response): Promise<any> => {
      if (res.status === 401) {
        onAuthExpired?.();
        throw new Error('Sesi pentadbir telah tamat. Sila log masuk semula.');
      }
      const text = await res.text();
      if (!text) return {};
      try {
        return JSON.parse(text);
      } catch {
        throw new Error(
          `Pelayan memulangkan respons tidak sah (Kod HTTP ${res.status}). Sila cuba sebentar lagi.`
        );
      }
    },
    [onAuthExpired]
  );

  // Individual editing state
  const [selectedStudentId, setSelectedStudentId] = useState(students[0]?.id || '');
  const [entries, setEntries] = useState<EditableEntry[]>([]);
  const [ulasanGuru, setUlasanGuru] = useState('');
  const [kehadiran, setKehadiran] = useState('');
  const [jumlahHariTidakHadir, setJumlahHariTidakHadir] = useState('');
  const [kedudukanKelas, setKedudukanKelas] = useState('');
  const [kedudukanTingkatan, setKedudukanTingkatan] = useState('');
  const [kelasTahunDepan, setKelasTahunDepan] = useState('');
  const [addSubjectCode, setAddSubjectCode] = useState(subjects[0]?.kod || 'BM');

  const activeExamKey = `${tahun.trim()}|${exam.trim().toUpperCase()}`;

  const getStudentClassForExam = useCallback(
    (stu: StudentRecord) => stu.examProfiles?.[activeExamKey]?.kelas || stu.kelas,
    [activeExamKey]
  );

  const getStudentFormForExam = useCallback(
    (stu: StudentRecord) => stu.examProfiles?.[activeExamKey]?.tingkatan || stu.tingkatan,
    [activeExamKey]
  );

  // Bulk editing state
  const classes = useMemo(
    () => Array.from(new Set(students.map((s) => getStudentClassForExam(s)))).sort(),
    [students, getStudentClassForExam]
  );
  const [bulkClass, setBulkClass] = useState(classes[0] || '');
  const [bulkSubject, setBulkSubject] = useState(subjects[0]?.kod || 'BM');
  const [bulkMarks, setBulkMarks] = useState<Record<string, string>>({});

  // CSV Drive Link & Direct Slip state
  const [driveUrlInput, setDriveUrlInput] = useState('');
  const [driveLabelInput, setDriveLabelInput] = useState('');
  const [autoSyncOnCheck, setAutoSyncOnCheck] = useState(true);
  const [csvLinks, setCsvLinks] = useState<CsvDriveLinkConfig[]>(settings.csvDriveLinks || []);
  const [csvText, setCsvText] = useState('');
  const [csvFileName, setCsvFileName] = useState('');
  const [csvPreviewInfo, setCsvPreviewInfo] = useState<{
    rowsCount: number;
    firstHeaders: string[];
  } | null>(null);
  const [csvMarkDummy, setCsvMarkDummy] = useState(false);

  // Instant slip generation table state
  const [slipRows, setSlipRows] = useState<ExamSlipRow[]>([]);
  const [slipClasses, setSlipClasses] = useState<string[]>([]);
  const [slipClassSummaries, setSlipClassSummaries] = useState<
    Array<{ kelas: string; tingkatan: string; count: number }>
  >([]);
  const [slipFilterTingkatan, setSlipFilterTingkatan] = useState('');
  const [slipFilterKelas, setSlipFilterKelas] = useState('');
  const [slipSearchQuery, setSlipSearchQuery] = useState('');
  const [loadingSlips, setLoadingSlips] = useState(false);
  const [downloadingPdfId, setDownloadingPdfId] = useState<string | null>(null);
  const [downloadingBulkClass, setDownloadingBulkClass] = useState<string | null>(null);

  useEffect(() => {
    setCsvLinks(settings.csvDriveLinks || []);
  }, [settings.csvDriveLinks]);

  useEffect(() => {
    setSlipFilterTingkatan('');
    setSlipFilterKelas('');
  }, [tahun, exam]);

  useEffect(() => {
    if (classes.length > 0 && !classes.includes(bulkClass)) {
      setBulkClass(classes[0]);
    }
  }, [classes, bulkClass]);

  const loadExamSlipList = useCallback(async () => {
    if (mode !== 'csv') return;
    setLoadingSlips(true);
    try {
      const params = new URLSearchParams({
        tahun,
        jenisPeperiksaan: exam,
      });
      if (slipFilterKelas) params.set('kelas', slipFilterKelas);
      if (slipSearchQuery.trim()) params.set('q', slipSearchQuery.trim());

      const res = await fetch(`/api/admin/slips/by-exam?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        const nextClasses: string[] = data.classes || [];
        setSlipRows(data.items || []);
        setSlipClasses(nextClasses);
        setSlipClassSummaries(data.classSummaries || []);
        if (slipFilterKelas && !nextClasses.includes(slipFilterKelas)) {
          setSlipFilterKelas('');
        }
      }
    } catch {
      // keep silent
    } finally {
      setLoadingSlips(false);
    }
  }, [mode, tahun, exam, slipFilterKelas, slipSearchQuery, token]);

  useEffect(() => {
    loadExamSlipList();
  }, [loadExamSlipList]);

  const selectedStudent = useMemo(
    () => students.find((s) => s.id === selectedStudentId),
    [students, selectedStudentId]
  );
  const selectedStudentForm = selectedStudent ? getStudentFormForExam(selectedStudent) : undefined;
  const selectedStudentClass = selectedStudent ? getStudentClassForExam(selectedStudent) : undefined;

  const calcAutoGrade = (val: string, tingkatan?: string, kelas?: string) => {
    const clean = val.trim().toUpperCase();
    if (clean === 'TH') return 'TH';
    const num = Number(clean);
    if (clean === '' || Number.isNaN(num)) return '';
    const isLower = isLowerSecondaryFormClient(tingkatan, kelas);
    const activeScale = isLower
      ? settings.skalaGredMenengahRendah && settings.skalaGredMenengahRendah.length > 0
        ? settings.skalaGredMenengahRendah
        : DEFAULT_LOWER_SCALE
      : settings.skalaGred;
    const sorted = [...activeScale].sort((a, b) => b.minMarkah - a.minMarkah);
    for (const rule of sorted) {
      if (num >= rule.minMarkah && num <= rule.maxMarkah) return rule.gred;
    }
    return num >= 40 ? 'E' : isLower ? 'F' : 'G';
  };

  // Load individual student results
  useEffect(() => {
    if (!selectedStudentId || mode !== 'individu') return;
    fetch(
      `/api/admin/results?muridId=${encodeURIComponent(selectedStudentId)}&tahun=${encodeURIComponent(
        tahun
      )}&jenisPeperiksaan=${encodeURIComponent(exam)}`,
      { headers: { Authorization: `Bearer ${token}` } }
    )
      .then((r) => r.json())
      .then((data) => {
        const list = (data.results || []) as ResultRecord[];
        setEntries(
          list.map((r) => ({
            subjekKod: r.subjekKod,
            markah: String(r.markah),
            gred: r.gred,
          }))
        );
        const selectedStu = students.find((s) => s.id === selectedStudentId);
        const examProfile = selectedStu?.examProfiles?.[activeExamKey];
        setUlasanGuru(list.find((r) => r.ulasanGuru)?.ulasanGuru || examProfile?.ulasanGuru || '');
        setKehadiran(list.find((r) => r.kehadiran)?.kehadiran || examProfile?.kehadiran || '');
        setJumlahHariTidakHadir(
          list.find((r) => r.jumlahHariTidakHadir !== undefined && r.jumlahHariTidakHadir !== '')
            ?.jumlahHariTidakHadir ||
            examProfile?.jumlahHariTidakHadir ||
            ''
        );
        setKedudukanKelas(
          list.find((r) => r.kedudukanKelas)?.kedudukanKelas || examProfile?.kedudukanKelas || ''
        );
        setKedudukanTingkatan(
          list.find((r) => r.kedudukanTingkatan)?.kedudukanTingkatan ||
            examProfile?.kedudukanTingkatan ||
            ''
        );
        const profileNextClass = examProfile?.kelasTahunDepan ?? selectedStu?.kelasTahunDepan ?? '';
        setKelasTahunDepan(
          list.find((r) => r.kelasTahunDepan && r.kelasTahunDepan.trim() !== '')?.kelasTahunDepan ||
            profileNextClass
        );
      })
      .catch(() => {});
  }, [selectedStudentId, tahun, exam, activeExamKey, mode, token, students]);

  // Load bulk class results
  useEffect(() => {
    if (!bulkClass || mode !== 'berkumpulan') return;
    fetch(
      `/api/admin/results?kelas=${encodeURIComponent(bulkClass)}&tahun=${encodeURIComponent(
        tahun
      )}&jenisPeperiksaan=${encodeURIComponent(exam)}`,
      { headers: { Authorization: `Bearer ${token}` } }
    )
      .then((r) => r.json())
      .then((data) => {
        const list = (data.results || []) as ResultRecord[];
        const map: Record<string, string> = {};
        for (const r of list) {
          if (r.subjekKod === bulkSubject) {
            map[r.muridId] = String(r.markah);
          }
        }
        setBulkMarks(map);
      })
      .catch(() => {});
  }, [bulkClass, bulkSubject, tahun, exam, mode, token]);

  const handleAddSubjectRow = () => {
    if (entries.some((e) => e.subjekKod === addSubjectCode)) return;
    const defaultFailGrade = isLowerSecondaryFormClient(selectedStudentForm, selectedStudentClass)
      ? 'F'
      : 'G';
    setEntries([
      ...entries,
      {
        subjekKod: addSubjectCode,
        markah: '0',
        gred: calcAutoGrade('0', selectedStudentForm, selectedStudentClass) || defaultFailGrade,
      },
    ]);
  };

  const handleSaveIndividual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudentId) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/results/upsert', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          muridId: selectedStudentId,
          tahun,
          jenisPeperiksaan: exam,
          entries,
          ulasanGuru,
          kehadiran,
          jumlahHariTidakHadir,
          kedudukanKelas,
          kedudukanTingkatan,
          kelasTahunDepan,
          replaceMode: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Gagal menyimpan keputusan.' });
        return;
      }
      setFeedback({
        type: 'ok',
        text: `${data.updatedCount} rekod keputusan berjaya disimpan ke pangkalan data.`,
      });
      await onRefresh();
    } catch {
      setFeedback({ type: 'err', text: 'Ralat rangkaian semasa menyimpan keputusan.' });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBulk = async () => {
    const classStudents = students.filter((s) => getStudentClassForExam(s) === bulkClass);
    const rows = classStudents.map((stu) => ({
      muridId: stu.id,
      markah: bulkMarks[stu.id] ?? '',
    }));
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/results/bulk', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          tahun,
          jenisPeperiksaan: exam,
          subjekKod: bulkSubject,
          rows,
        }),
      });
      const data = await parseApiResponse(res);
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Gagal menyimpan kemas kini berkumpulan.' });
        return;
      }
      setFeedback({
        type: 'ok',
        text: `Kemas kini berkumpulan selesai: ${data.count} rekod markah disimpan.`,
      });
      await onRefresh();
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || 'Ralat rangkaian semasa menyimpan markah berkumpulan.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleLinkAndSyncDrive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!driveUrlInput.trim()) {
      setFeedback({ type: 'err', text: 'Sila masukkan pautan atau ID fail CSV Google Drive.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/csv-links/sync-url', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          driveUrl: driveUrlInput.trim(),
          label: driveLabelInput.trim() || `CSV ${exam} ${tahun}`,
          tahun,
          jenisPeperiksaan: exam,
          autoSyncOnCheck,
          saveLink: true,
        }),
      });
      const data = await parseApiResponse(res);
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Gagal menyegerakkan pautan CSV Google Drive.' });
        return;
      }
      if (Array.isArray(data.links)) setCsvLinks(data.links);
      setDriveUrlInput('');
      setDriveLabelInput('');
      setFeedback({
        type: 'ok',
        text: `Pautan CSV Drive berjaya disegerakkan: ${data.totalValidStudents} murid diproses (${data.importedStudents} baharu, ${data.importedResults} markah). Slip keputusan sedia dijana di bawah.`,
      });
      await onRefresh();
      await loadExamSlipList();
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || 'Ralat rangkaian semasa menghubungi Google Drive.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleResyncSavedLink = async (linkId: string) => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/csv-links/sync-url', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ linkId }),
      });
      const data = await parseApiResponse(res);
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Gagal menyegerakkan semula pautan CSV.' });
        if (Array.isArray(data.links)) setCsvLinks(data.links);
        return;
      }
      if (Array.isArray(data.links)) setCsvLinks(data.links);
      setFeedback({
        type: 'ok',
        text: `Segerak semula berjaya: ${data.totalValidStudents} murid dan ${data.importedResults} rekod markah dikemas kini.`,
      });
      await onRefresh();
      await loadExamSlipList();
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || 'Ralat rangkaian semasa menyegerakkan semula pautan CSV.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCsvLink = async (linkId: string) => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/csv-links/${encodeURIComponent(linkId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await parseApiResponse(res);
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Gagal memadam pautan CSV.' });
        return;
      }
      setCsvLinks(data.links || []);
      setFeedback({ type: 'ok', text: 'Pautan CSV Google Drive telah dipadam.' });
      await onRefresh();
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || 'Ralat rangkaian semasa memadam pautan CSV.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSyncAttachedSchoolCsv = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/csv-links/sync-url', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          source: 'attached_sample',
          tahun,
          jenisPeperiksaan: exam,
        }),
      });
      const data = await parseApiResponse(res);
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Gagal memuatkan fail CSV rasmi sekolah.' });
        return;
      }
      setFeedback({
        type: 'ok',
        text: `Fail CSV rasmi sekolah (${exam} ${tahun}) berjaya dimuatkan: ${data.totalValidStudents} murid dan ${data.importedResults} rekod markah. Anda boleh terus jana slip atau muat turun PDF di bawah.`,
      });
      await onRefresh();
      await loadExamSlipList();
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || 'Ralat rangkaian semasa memuatkan fail CSV rasmi sekolah.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCsvFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFeedback(null);
    setCsvFileName(file.name);
    const reader = new FileReader();
    reader.onerror = () => {
      setCsvText('');
      setCsvPreviewInfo(null);
      setFeedback({
        type: 'err',
        text: `Gagal membaca fail "${file.name}". Pastikan fail tidak rosak dan disimpan sebagai CSV.`,
      });
    };
    reader.onload = () => {
      const content = String(reader.result || '');
      setCsvText(content);
      const nonEmptyLines = content
        .replace(/^\uFEFF/, '')
        .split(/\r\n|\n|\r/)
        .filter((l) => l.trim() !== '');
      const headerLine = nonEmptyLines[0] || '';
      const delim = headerLine.includes(';') && !headerLine.includes(',') ? ';' : ',';
      const firstHeaders = headerLine
        .split(delim)
        .map((h) => h.replace(/^"|"$/g, '').trim())
        .filter(Boolean)
        .slice(0, 6);
      setCsvPreviewInfo({
        rowsCount: Math.max(0, nonEmptyLines.length - 1),
        firstHeaders,
      });
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleImportCsv = async () => {
    if (!csvText.trim()) {
      setFeedback({ type: 'err', text: 'Sila muat naik fail CSV terlebih dahulu.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/import-csv', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          csvText,
          tahun,
          jenisPeperiksaan: exam,
          markAsDummy: csvMarkDummy,
        }),
      });
      const data = await parseApiResponse(res);
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Gagal mengimport fail CSV.' });
        return;
      }
      const gasNote = data.gasSync?.ok
        ? ' Data turut disegerakkan secara automatik ke Google Sheets.'
        : ' Salinan sandaran kecemasan turut disimpan dalam pelayar ini.';
      setFeedback({
        type: 'ok',
        text: `Import berjaya (${exam} ${tahun}): ${data.importedStudents} murid baharu, ${data.updatedStudents} murid dikemas kini dan ${data.importedResults} rekod markah disimpan (${data.skippedRows} baris diabaikan).${gasNote}`,
      });
      setCsvText('');
      setCsvFileName('');
      setCsvPreviewInfo(null);
      await onRefresh();
      await loadExamSlipList();
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text:
          err?.message ||
          'Ralat semasa menyimpan data CSV ke pelayan. Data CSV masih dikekalkan dalam borang — sila cuba semula.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadBackupNow = async () => {
    try {
      const res = await fetch('/api/admin/backups/export-current', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await parseApiResponse(res);
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Gagal mengeksport sandaran.' });
        return;
      }
      if (data?.payload) {
        downloadJsonBackup(data.payload);
      }
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Ralat rangkaian semasa memuat turun sandaran.' });
    }
  };

  const handleDirectDownloadPdf = async (studentId: string) => {
    setDownloadingPdfId(studentId);
    try {
      const res = await fetch(
        `/api/admin/students/${encodeURIComponent(studentId)}/slip?tahun=${encodeURIComponent(
          tahun
        )}&jenisPeperiksaan=${encodeURIComponent(exam)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const data = await parseApiResponse(res);
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Gagal menjana PDF slip murid.' });
        return;
      }
      await generateResultSlipPdf(data as StudentSlipResponse);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Ralat rangkaian semasa menjana PDF slip murid.' });
    } finally {
      setDownloadingPdfId(null);
    }
  };

  const handleBulkClassDownloadPdf = async (kelas: string) => {
    setDownloadingBulkClass(kelas);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/admin/slips/bulk-by-class?tahun=${encodeURIComponent(
          tahun
        )}&jenisPeperiksaan=${encodeURIComponent(exam)}&kelas=${encodeURIComponent(kelas)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || `Gagal menjana PDF pukal bagi kelas ${kelas}.` });
        return;
      }
      await generateClassBulkSlipPdf(
        data.slips as StudentSlipResponse[],
        kelas,
        tahun,
        exam
      );
      setFeedback({
        type: 'ok',
        text: `PDF slip pukal kelas ${kelas} (${data.total} murid) berjaya dijana dan dimuat turun.`,
      });
    } catch {
      setFeedback({ type: 'err', text: `Ralat rangkaian semasa menjana PDF pukal kelas ${kelas}.` });
    } finally {
      setDownloadingBulkClass(null);
    }
  };

  const subjectMap = new Map<string, SubjectRecord>(subjects.map((s) => [s.kod, s]));

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-lg font-bold text-[#0F2957]">Pengurusan Keputusan &amp; Pautan CSV Drive</h2>
          <p className="text-sm text-slate-500">
            Pautkan fail CSV dari Google Drive untuk segerak keputusan dan jana slip PDF terus, atau sunting markah secara individu dan berkumpulan.
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setMode('csv')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              mode === 'csv' ? 'bg-white text-[#0F2957] shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Pautan CSV Drive
          </button>
          <button
            type="button"
            onClick={() => setMode('individu')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              mode === 'individu' ? 'bg-white text-[#0F2957] shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Individu
          </button>
          <button
            type="button"
            onClick={() => setMode('berkumpulan')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              mode === 'berkumpulan' ? 'bg-white text-[#0F2957] shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Berkumpulan
          </button>
        </div>
      </div>

      {/* Penapis Umum Tahun & Jenis Peperiksaan */}
      <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-bold text-slate-700">TAHUN PEPERIKSAAN</label>
            <select
              value={tahun}
              onChange={(e) => setTahun(e.target.value)}
              className="font-mono-tabular mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {settings.senaraiTahun.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700">JENIS PEPERIKSAAN</label>
            <select
              value={exam}
              onChange={(e) => setExam(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {settings.senaraiPeperiksaan.map((e) => (
                <option key={e.kod} value={e.kod}>
                  {e.nama}
                </option>
              ))}
            </select>
          </div>
        </div>

        {examDatasetSummaries.length > 0 && (
          <div className="border-t border-slate-200 pt-3">
            <p className="text-xs font-bold text-[#0F2957]">
              Rekod Data Tersimpan Mengikut Jenis Peperiksaan (Klik untuk Papar)
            </p>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {examDatasetSummaries.map((ds) => {
                const isActive =
                  ds.tahun === tahun && ds.jenisPeperiksaan.toUpperCase() === exam.toUpperCase();
                return (
                  <button
                    key={`${ds.tahun}|${ds.jenisPeperiksaan}`}
                    type="button"
                    onClick={() => {
                      setTahun(ds.tahun);
                      setExam(ds.jenisPeperiksaan);
                    }}
                    className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                      isActive
                        ? 'border-blue-700 bg-blue-50 text-[#0F2957]'
                        : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold truncate">{ds.jenisPeperiksaan}</span>
                      <span className="font-mono-tabular text-xs font-semibold text-blue-700">
                        {ds.tahun}
                      </span>
                    </div>
                    <div className="font-mono-tabular mt-0.5 text-[11px] text-slate-600">
                      {ds.studentCount} murid · {ds.resultCount} rekod markah
                    </div>
                    {ds.formCounts && ds.formCounts.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {ds.formCounts.map((fc) => (
                          <span
                            key={fc.tingkatan}
                            className="font-mono-tabular rounded bg-white/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-700 ring-1 ring-slate-200"
                          >
                            {fc.tingkatan.replace('Tingkatan ', 'T')}: {fc.count}
                          </span>
                        ))}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {feedback && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            feedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* MOD PAUTAN CSV GOOGLE DRIVE & JANA SLIP TERUS */}
      {mode === 'csv' && (
        <div className="space-y-6">
          {/* 1. Paut Fail CSV Google Drive */}
          <form onSubmit={handleLinkAndSyncDrive} className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex flex-col justify-between gap-3 border-b border-slate-200 pb-3 sm:flex-row sm:items-center">
              <div>
                <h3 className="text-sm font-bold text-[#0F2957]">
                  Pautan Fail CSV Google Drive (Segerak &amp; Jana Slip Terus)
                </h3>
                <p className="mt-0.5 text-xs text-slate-600">
                  Tampal pautan fail CSV atau Google Sheets yang dimuat naik ke Google Drive untuk menyegerakkan semua markah secara terus.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleDownloadBackupNow}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  Sandaran (.json)
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSyncAttachedSchoolCsv}
                  className="inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-60 whitespace-nowrap"
                >
                  <FolderSync className="h-4 w-4" />
                  Muat CSV Sekolah (RESULT UASA &amp; PAT 2026)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div className="lg:col-span-2">
                <label className="block text-xs font-bold text-slate-700">
                  PAUTAN FAIL CSV GOOGLE DRIVE / ID FAIL *
                </label>
                <input
                  type="text"
                  value={driveUrlInput}
                  onChange={(e) => setDriveUrlInput(e.target.value)}
                  placeholder="https://drive.google.com/file/d/.../view?usp=sharing atau pautan Google Sheets"
                  className="font-mono-tabular mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700">LABEL FAIL (PILIHAN)</label>
                <input
                  type="text"
                  value={driveLabelInput}
                  onChange={(e) => setDriveLabelInput(e.target.value)}
                  placeholder={`Contoh: RESULT ${exam} ${tahun}`}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={autoSyncOnCheck}
                  onChange={(e) => setAutoSyncOnCheck(e.target.checked)}
                />
                Auto-segerak secara automatik apabila ibu bapa menyemak keputusan ({exam} {tahun})
              </label>

              <button
                type="submit"
                disabled={saving || !driveUrlInput.trim()}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <Link2 className="h-4 w-4" />
                {saving ? 'Menyegerakkan...' : 'Paut & Segerak Dari Google Drive'}
              </button>
            </div>

            <p className="text-xs text-slate-500">
              Nota akses: Untuk pautan web terus, pastikan fail CSV di Google Drive ditetapkan kepada perkongsian{' '}
              <strong className="text-slate-700">Sesiapa yang mempunyai pautan (Viewer)</strong>. Bagi fail dalaman Google Workspace tanpa akses awam, gunakan tab{' '}
              <strong className="text-slate-700">Google Drive &amp; Sheets (GAS)</strong> di Tetapan Sistem.
            </p>
          </form>

          {/* 2. Senarai Pautan CSV Drive Tersimpan */}
          {csvLinks.length > 0 && (
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <h3 className="text-sm font-bold text-[#0F2957]">Senarai Pautan CSV Google Drive Tersimpan</h3>
              <div className="mt-3 divide-y divide-slate-200">
                {csvLinks.map((lnk) => (
                  <div
                    key={lnk.id}
                    className="flex flex-col justify-between gap-3 py-3 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-900">{lnk.label}</p>
                      <p className="font-mono-tabular mt-0.5 text-xs text-slate-500">
                        {lnk.jenisPeperiksaan} · {lnk.tahun}
                        {lnk.studentCount !== undefined ? ` · ${lnk.studentCount} murid` : ''}
                        {lnk.lastSyncedAt
                          ? ` · Disegerak ${new Date(lnk.lastSyncedAt).toLocaleString('ms-MY')}`
                          : ''}
                        {lnk.lastStatus ? ` · Status: ${lnk.lastStatus}` : ''}
                      </p>
                      {lnk.lastError && (
                        <p className="mt-1 text-xs text-rose-700">{lnk.lastError}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleResyncSavedLink(lnk.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Segerak Semula
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleDeleteCsvLink(lnk.id)}
                        className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                        title="Padam pautan"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 3. Senarai Murid Pautan CSV & Jana Slip Keputusan Terus */}
          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex flex-col justify-between gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center">
              <div>
                <h3 className="text-sm font-bold text-[#0F2957]">
                  Senarai Murid &amp; Jana Slip Keputusan Terus ({exam} {tahun})
                </h3>
                <p className="text-xs text-slate-500">
                  Klik Papar Slip atau Muat Turun PDF untuk terus menjana slip rasmi bagi mana-mana murid daripada CSV yang disegerakkan.
                </p>
              </div>
              <span className="font-mono-tabular text-xs font-semibold text-slate-600 whitespace-nowrap">
                {slipRows.length} rekod slip sedia
              </span>
            </div>

            <div className="mt-4 flex flex-col gap-3 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={slipSearchQuery}
                  onChange={(e) => setSlipSearchQuery(e.target.value)}
                  placeholder="Cari nama murid, no. IC, kelas atau e-mel DELIMa..."
                  className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm"
                />
              </div>
              <select
                value={slipFilterTingkatan}
                onChange={(e) => {
                  setSlipFilterTingkatan(e.target.value);
                  setSlipFilterKelas('');
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm sm:w-44"
              >
                <option value="">Semua Tingkatan</option>
                {Array.from(new Set(slipClassSummaries.map((c) => c.tingkatan).filter(Boolean)))
                  .sort()
                  .map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
              </select>
              <select
                value={slipFilterKelas}
                onChange={(e) => setSlipFilterKelas(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm sm:w-48"
              >
                <option value="">Semua Kelas</option>
                {(slipFilterTingkatan
                  ? slipClassSummaries.filter((c) => c.tingkatan === slipFilterTingkatan).map((c) => c.kelas)
                  : slipClasses
                ).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            {/* Muat Turun Slip PDF Secara Pukal Mengikut Kelas */}
            {slipClassSummaries.length > 0 && (
              <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                <p className="text-xs font-bold text-[#0F2957]">
                  Muat Turun Slip PDF Secara Pukal Mengikut Kelas ({exam} {tahun})
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {slipClassSummaries
                    .filter((c) => {
                      if (slipFilterKelas && c.kelas !== slipFilterKelas) return false;
                      if (slipFilterTingkatan && c.tingkatan !== slipFilterTingkatan) return false;
                      return true;
                    })
                    .map((c) => (
                      <button
                        key={c.kelas}
                        type="button"
                        disabled={downloadingBulkClass !== null}
                        onClick={() => handleBulkClassDownloadPdf(c.kelas)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F2957] transition-colors hover:border-blue-400 hover:bg-blue-50 disabled:opacity-60 whitespace-nowrap shrink-0"
                      >
                        <Download className="h-3.5 w-3.5 text-blue-700" />
                        {downloadingBulkClass === c.kelas
                          ? `Menjana ${c.kelas}...`
                          : `${c.kelas} (${c.count} murid)`}
                      </button>
                    ))}
                </div>
              </div>
            )}

            <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-600">
                    <th className="px-4 py-2.5">Nama Murid &amp; DELIMa</th>
                    <th className="px-4 py-2.5">No. IC</th>
                    <th className="px-4 py-2.5">Kelas</th>
                    <th className="px-4 py-2.5 text-right">Lulus</th>
                    <th className="px-4 py-2.5 text-right">Purata %</th>
                    <th className="px-4 py-2.5">Kedudukan Kelas · Tingkatan</th>
                    <th className="px-4 py-2.5 text-right">Jana Slip</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {loadingSlips ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-sm text-slate-500">
                        Memuatkan senarai slip murid...
                      </td>
                    </tr>
                  ) : (slipFilterTingkatan ? slipRows.filter((r) => r.tingkatan === slipFilterTingkatan) : slipRows).length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-sm text-slate-500">
                        Tiada rekod keputusan ditemui untuk {exam} ({tahun}). Pautkan fail CSV Google Drive atau klik Muat CSV Sekolah di atas.
                      </td>
                    </tr>
                  ) : (
                    (slipFilterTingkatan ? slipRows.filter((r) => r.tingkatan === slipFilterTingkatan) : slipRows).map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-slate-900">{row.nama}</div>
                          {row.emelDelima && (
                            <div className="font-mono-tabular text-xs text-slate-500">{row.emelDelima}</div>
                          )}
                        </td>
                        <td className="font-mono-tabular px-4 py-2.5 text-xs text-slate-700">{row.noIc}</td>
                        <td className="px-4 py-2.5 font-medium text-slate-700">{row.kelas}</td>
                        <td className="font-mono-tabular px-4 py-2.5 text-right text-slate-700">
                          {row.bilanganLulus}/{row.jumlahSubjek}
                        </td>
                        <td className="font-mono-tabular px-4 py-2.5 text-right font-semibold text-[#0F2957]">
                          {row.purataMarkah.toFixed(2)}%
                        </td>
                        <td className="font-mono-tabular px-4 py-2.5 text-xs text-slate-700">
                          {row.kedudukanKelas} · {row.kedudukanTingkatan}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center justify-end gap-2">
                            {onOpenSlip && (
                              <button
                                type="button"
                                onClick={() => onOpenSlip(row.id, tahun, exam)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#0F2957] hover:bg-slate-50 whitespace-nowrap"
                              >
                                <FileText className="h-3.5 w-3.5" />
                                Papar Slip
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={downloadingPdfId === row.id}
                              onClick={() => handleDirectDownloadPdf(row.id)}
                              className="inline-flex items-center gap-1 rounded-md bg-blue-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap"
                            >
                              <Download className="h-3.5 w-3.5" />
                              {downloadingPdfId === row.id ? 'Menjana...' : 'PDF'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* 4. Muat Naik Fail CSV Manual dari Komputer */}
          <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
            <div>
              <h3 className="text-sm font-bold text-[#0F2957]">Muat Naik Fail CSV Secara Manual</h3>
              <p className="mt-1 text-xs text-slate-600">
                Pilihan alternatif jika fail CSV disimpan di komputer tempatan. Menyokong lajur{' '}
                <code className="font-mono-tabular">NAMA PELAJAR</code>,{' '}
                <code className="font-mono-tabular">IC MURID</code>,{' '}
                <code className="font-mono-tabular">E-MEL DELIMA</code>,{' '}
                <code className="font-mono-tabular">KELAS</code>,{' '}
                <code className="font-mono-tabular">KELAS TAHUN DEPAN</code>,{' '}
                <code className="font-mono-tabular">JUMLAH HARI TIDAK HADIR</code> dan lajur markah &amp; gred mata pelajaran.
              </p>
            </div>

            <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-5 text-center">
              <Upload className="mx-auto h-6 w-6 text-blue-700" />
              <label className="mt-2.5 inline-block cursor-pointer rounded-lg bg-white px-4 py-2 text-sm font-semibold text-blue-700 shadow-xs ring-1 ring-slate-300 hover:bg-slate-50">
                Pilih Fail CSV (.csv)
                <input type="file" accept=".csv,text/csv" onChange={handleCsvFile} className="hidden" />
              </label>
              {csvFileName && (
                <div className="mt-2.5 space-y-1">
                  <p className="text-xs font-medium text-slate-700">
                    Fail dipilih: <strong>{csvFileName}</strong>
                  </p>
                  {csvPreviewInfo && (
                    <p className="font-mono-tabular text-[11px] text-slate-600">
                      <strong className="text-[#0F2957]">{csvPreviewInfo.rowsCount} baris data</strong> dikesan · Sasaran:{' '}
                      <strong className="text-blue-700">{exam} ({tahun})</strong>
                      {csvPreviewInfo.firstHeaders.length > 0 && (
                        <> · Lajur: {csvPreviewInfo.firstHeaders.join(', ')}</>
                      )}
                    </p>
                  )}
                </div>
              )}
            </div>

            {feedback && (
              <div
                className={`rounded-lg border px-4 py-3 text-sm ${
                  feedback.type === 'ok'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-rose-200 bg-rose-50 text-rose-800'
                }`}
              >
                {feedback.text}
              </div>
            )}

            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={csvMarkDummy}
                  onChange={(e) => setCsvMarkDummy(e.target.checked)}
                />
                Tandakan rekod yang diimport sebagai data ujian (dummy)
              </label>

              <button
                type="button"
                disabled={saving || !csvText}
                onClick={handleImportCsv}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
              >
                <Upload className="h-4 w-4" />
                {saving ? 'Mengimport & Menyimpan...' : `Jalankan Import CSV (${exam} ${tahun})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MOD INDIVIDU */}
      {mode === 'individu' && (
        <form onSubmit={handleSaveIndividual} className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-xs font-bold text-slate-700">PILIH MURID</label>
              {selectedStudent && (
                <span className="text-xs font-medium text-slate-600">
                  Skala Gred Aktif:{' '}
                  <strong className="text-[#0F2957]">
                    {isLowerSecondaryFormClient(selectedStudentForm, selectedStudentClass)
                      ? 'Menengah Rendah (A, B, C, D, E, F)'
                      : 'Menengah Atas SPM (A+ hingga G)'}
                  </strong>
                </span>
              )}
            </div>
            <select
              value={selectedStudentId}
              onChange={(e) => setSelectedStudentId(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-medium"
            >
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nama} ({getStudentClassForExam(s)} · {s.noIc})
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-end gap-2 border-t border-slate-200 pt-4">
            <div className="min-w-56 flex-1">
              <label className="block text-xs font-bold text-slate-700">
                TAMBAH MATA PELAJARAN KE PAKEJ MURID
              </label>
              <select
                value={addSubjectCode}
                onChange={(e) => setAddSubjectCode(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {subjects.map((sub) => (
                  <option key={sub.kod} value={sub.kod}>
                    {sub.nama} ({sub.kod})
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={handleAddSubjectRow}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-100"
            >
              <Plus className="h-4 w-4" />
              Tambah Subjek
            </button>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-600">
                  <th className="px-4 py-2.5">Mata Pelajaran</th>
                  <th className="w-36 px-4 py-2.5">Markah (0–100 / TH)</th>
                  <th className="w-28 px-4 py-2.5">Gred</th>
                  <th className="w-20 px-4 py-2.5 text-right">Buang</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {entries.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-sm text-slate-500">
                      Tiada subjek didaftarkan bagi peperiksaan ini. Tambah subjek di atas untuk mula memasukkan markah.
                    </td>
                  </tr>
                ) : (
                  entries.map((entry, idx) => (
                    <tr key={entry.subjekKod}>
                      <td className="px-4 py-2.5 font-medium text-slate-900">
                        {subjectMap.get(entry.subjekKod)?.nama || entry.subjekKod}
                      </td>
                      <td className="px-4 py-2.5">
                        <input
                          type="text"
                          value={entry.markah}
                          onChange={(e) => {
                            const val = e.target.value;
                            const next = [...entries];
                            next[idx] = {
                              ...next[idx],
                              markah: val,
                              gred: calcAutoGrade(val, selectedStudentForm, selectedStudentClass) || next[idx].gred,
                            };
                            setEntries(next);
                          }}
                          className="font-mono-tabular w-24 rounded border border-slate-300 px-2.5 py-1.5 text-sm"
                        />
                      </td>
                      <td className="px-4 py-2.5">
                        <input
                          type="text"
                          value={entry.gred}
                          onChange={(e) => {
                            const next = [...entries];
                            next[idx] = { ...next[idx], gred: e.target.value.toUpperCase() };
                            setEntries(next);
                          }}
                          className="font-mono-tabular w-20 rounded border border-slate-300 px-2.5 py-1.5 text-sm font-bold uppercase"
                        />
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => setEntries(entries.filter((_, i) => i !== idx))}
                          className="rounded p-1 text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="block text-xs font-bold text-slate-700">KEDUDUKAN DALAM KELAS</label>
              <input
                type="text"
                value={kedudukanKelas}
                onChange={(e) => setKedudukanKelas(e.target.value)}
                placeholder="Contoh: 1 / 29"
                className="font-mono-tabular mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">
                KEDUDUKAN DALAM TINGKATAN
              </label>
              <input
                type="text"
                value={kedudukanTingkatan}
                onChange={(e) => setKedudukanTingkatan(e.target.value)}
                placeholder="Contoh: 1 / 295"
                className="font-mono-tabular mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">KELAS TAHUN DEPAN</label>
              <input
                type="text"
                value={kelasTahunDepan}
                onChange={(e) => setKelasTahunDepan(e.target.value.toUpperCase())}
                placeholder="Contoh: 4 STEM"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">KEHADIRAN</label>
              <input
                type="text"
                value={kehadiran}
                onChange={(e) => setKehadiran(e.target.value)}
                placeholder="Contoh: 134/136"
                className="font-mono-tabular mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">
                JUMLAH HARI TIDAK HADIR
              </label>
              <input
                type="text"
                value={jumlahHariTidakHadir}
                onChange={(e) => setJumlahHariTidakHadir(e.target.value)}
                placeholder="Contoh: 2"
                className="font-mono-tabular mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-xs font-bold text-slate-700">ULASAN GURU KELAS</label>
              <input
                type="text"
                value={ulasanGuru}
                onChange={(e) => setUlasanGuru(e.target.value)}
                placeholder="Catatan pencapaian murid"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2.5">
            {onOpenSlip && selectedStudentId && (
              <button
                type="button"
                onClick={() => onOpenSlip(selectedStudentId, tahun, exam)}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                <FileText className="h-4 w-4" />
                Jana &amp; Papar Slip
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Menyimpan...' : 'Simpan Keputusan Murid'}
            </button>
          </div>
        </form>
      )}

      {/* MOD BERKUMPULAN */}
      {mode === 'berkumpulan' && (
        <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold text-slate-700">PILIH KELAS</label>
              <select
                value={bulkClass}
                onChange={(e) => setBulkClass(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {classes.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">MATA PELAJARAN</label>
              <select
                value={bulkSubject}
                onChange={(e) => setBulkSubject(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {subjects.map((s) => (
                  <option key={s.kod} value={s.kod}>
                    {s.nama} ({s.kod})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-600">
                  <th className="px-4 py-2.5">Nama Murid</th>
                  <th className="px-4 py-2.5">Markah (0–100 / TH)</th>
                  <th className="px-4 py-2.5">Gred Automatik</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {students
                  .filter((s) => getStudentClassForExam(s) === bulkClass)
                  .map((stu) => {
                    const mVal = bulkMarks[stu.id] || '';
                    const stuForm = getStudentFormForExam(stu);
                    const stuClass = getStudentClassForExam(stu);
                    return (
                      <tr key={stu.id}>
                        <td className="px-4 py-2.5 font-medium text-slate-900">{stu.nama}</td>
                        <td className="px-4 py-2.5">
                          <input
                            type="text"
                            value={mVal}
                            onChange={(e) =>
                              setBulkMarks({ ...bulkMarks, [stu.id]: e.target.value })
                            }
                            placeholder="Kosongkan jika tidak ambil"
                            className="font-mono-tabular w-44 rounded border border-slate-300 px-2.5 py-1.5 text-sm"
                          />
                        </td>
                        <td className="font-mono-tabular px-4 py-2.5 font-bold text-[#0F2957]">
                          {calcAutoGrade(mVal, stuForm, stuClass) || '—'}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveBulk}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
            >
              <Users className="h-4 w-4" />
              {saving ? 'Menyimpan...' : 'Simpan Markah Berkumpulan'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
