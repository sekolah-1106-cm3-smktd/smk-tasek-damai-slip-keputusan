import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Users,
  FileSpreadsheet,
  FileText,
  BarChart3,
  Settings,
  LogOut,
  Loader2,
  Printer,
  Download,
  RotateCcw,
  ShieldAlert,
  CheckCircle2,
  X,
} from 'lucide-react';
import type {
  ActivityLogRecord,
  AdminStats,
  AdminUserRecord,
  ExamDatasetSummary,
  PortalSettings,
  StudentExamRef,
  StudentRecord,
  StudentSlipResponse,
  SubjectRecord,
} from '../../types';
import { AdminAuthGate, LoggedInAdmin } from './AdminAuthGate';
import { AdminStudentsTab } from './AdminStudentsTab';
import { AdminResultsTab } from './AdminResultsTab';
import { AdminReportsTab } from './AdminReportsTab';
import { AdminSettingsTab } from './AdminSettingsTab';
import { SlipView } from '../SlipView';
import { generateClassBulkSlipPdf } from '../../utils/pdfSlipGenerator';
import {
  BrowserSnapshotRecord,
  downloadJsonBackup,
  loadAdminSnapshot,
  saveAdminSnapshot,
} from '../../utils/localSnapshotDb';

interface AdminPanelProps {
  onConfigUpdated: () => void;
}

type AdminTab = 'murid' | 'keputusan' | 'slip' | 'laporan' | 'tetapan';

interface DashboardPayload {
  stats: AdminStats;
  students: StudentRecord[];
  studentExams?: Record<string, StudentExamRef[]>;
  examDatasetSummaries?: ExamDatasetSummary[];
  subjects: SubjectRecord[];
  settings: PortalSettings;
  admins: Array<Omit<AdminUserRecord, 'passwordHash' | 'passwordSalt'>>;
  logs: ActivityLogRecord[];
  backups: Array<{ filename: string; createdAt: string; sizeBytes: number }>;
  persistenceStatus?: {
    hasCustomData: boolean;
    isFreshSeedReset?: boolean;
    hasGasConnected: boolean;
    gasConfiguredFromEnv: boolean;
  };
}

export const AdminPanel: React.FC<AdminPanelProps> = ({ onConfigUpdated }) => {
  // Keep admin token exclusively in React memory (never localStorage/sessionStorage)
  const [token, setToken] = useState<string | null>(null);
  const [adminUser, setAdminUser] = useState<LoggedInAdmin | null>(null);
  const [tab, setTab] = useState<AdminTab>('murid');
  const [loading, setLoading] = useState(false);
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [authError, setAuthError] = useState('');

  // Slip generator state
  const [slipStudentId, setSlipStudentId] = useState('');
  const [slipTahun, setSlipTahun] = useState('2026');
  const [slipExam, setSlipExam] = useState('PERCUBAAN SPM');
  const [generatedSlip, setGeneratedSlip] = useState<StudentSlipResponse | null>(null);
  const [slipError, setSlipError] = useState('');
  const [slipLoading, setSlipLoading] = useState(false);
  const [classSummaries, setClassSummaries] = useState<Array<{ kelas: string; tingkatan: string; count: number }>>([]);
  const [loadingClassSummaries, setLoadingClassSummaries] = useState(false);
  const [downloadingBulkClass, setDownloadingBulkClass] = useState<string | null>(null);
  const [bulkSlipError, setBulkSlipError] = useState('');
  const [browserSnapshot, setBrowserSnapshot] = useState<BrowserSnapshotRecord | null>(null);
  const [restoringSnapshot, setRestoringSnapshot] = useState(false);
  const [recoveryNotice, setRecoveryNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [dismissGasTip, setDismissGasTip] = useState(false);
  const slipStudentIdRef = useRef(slipStudentId);
  slipStudentIdRef.current = slipStudentId;
  const lastSnapshotTimestampRef = useRef<string | null>(null);
  const autoRestoreAttemptedRef = useRef<string | null>(null);

  const syncBrowserSnapshotFromServer = useCallback(async (authToken: string, updatedMarker?: string) => {
    try {
      const res = await fetch('/api/admin/backups/export-current', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (!res.ok) return;
      const exportData = await res.json();
      if (!exportData?.isFreshSeedReset && exportData?.payload) {
        const muridArr = Array.isArray(exportData.payload.MURID) ? exportData.payload.MURID : [];
        const keputArr = Array.isArray(exportData.payload.KEPUTUSAN)
          ? exportData.payload.KEPUTUSAN
          : [];
        const serverLastUpdated =
          exportData.lastUpdated || exportData.payload?.TETAPAN?.lastUpdated || updatedMarker || '';
        const snapshotData: Omit<BrowserSnapshotRecord, 'id'> = {
          savedAt: exportData.exportedAt || new Date().toISOString(),
          serverLastUpdated: serverLastUpdated || undefined,
          hasCustomData: Boolean(exportData.hasCustomData),
          studentCount: muridArr.length,
          resultCount: keputArr.length,
          examDatasetCount: 0,
          payload: exportData.payload,
        };
        await saveAdminSnapshot(snapshotData);
        setBrowserSnapshot({ id: 'latest', ...snapshotData });
        if (updatedMarker) {
          lastSnapshotTimestampRef.current = updatedMarker;
        }
      }
    } catch {
      // Non-fatal
    }
  }, []);

  const handleSessionExpired = useCallback(() => {
    setToken(null);
    setAdminUser(null);
    setAuthError('Sesi pentadbir telah tamat. Sila log masuk semula.');
  }, []);

  const loadDashboard = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch('/api/admin/dashboard', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        handleSessionExpired();
        return;
      }
      const data = (await res.json()) as DashboardPayload;
      const currentMarker = data.stats?.tarikhKemasKiniTerakhir || '';
      const isFreshReset =
        data.persistenceStatus?.isFreshSeedReset ?? !data.persistenceStatus?.hasCustomData;
      const saved = await loadAdminSnapshot();

      const serverMs = Date.parse(currentMarker);
      const browserServerMs = saved?.serverLastUpdated ? Date.parse(saved.serverLastUpdated) : NaN;
      const browserIsNewerThanServer =
        Boolean(saved?.payload) &&
        Number.isFinite(serverMs) &&
        Number.isFinite(browserServerMs) &&
        browserServerMs > serverMs + 2000;

      const shouldAutoRestore =
        Boolean(saved?.payload) &&
        ((isFreshReset && saved?.hasCustomData !== false && (saved?.studentCount ?? 0) > 0) ||
          browserIsNewerThanServer);

      const attemptKey = shouldAutoRestore
        ? `${currentMarker}|${saved?.serverLastUpdated || saved?.savedAt}`
        : null;

      if (shouldAutoRestore && attemptKey && autoRestoreAttemptedRef.current !== attemptKey) {
        autoRestoreAttemptedRef.current = attemptKey;
        setRestoringSnapshot(true);
        try {
          const restoreRes = await fetch('/api/admin/backups/restore', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              payload: saved!.payload,
              sourceLabel: 'Auto-Pulih Simpanan Pelayar',
            }),
          });
          if (restoreRes.ok) {
            const restored = await restoreRes.json();
            setRecoveryNotice({
              type: 'ok',
              text: `Data tersimpan (${restored.studentCount} murid dan ${restored.resultCount} rekod markah) dipulihkan secara automatik selepas pelayan dimulakan semula.`,
            });
            const refreshedRes = await fetch('/api/admin/dashboard', {
              headers: { Authorization: `Bearer ${token}` },
            });
            if (refreshedRes.ok) {
              const refreshedData = (await refreshedRes.json()) as DashboardPayload;
              setDashboard(refreshedData);
              if (!slipStudentIdRef.current && refreshedData.students.length > 0) {
                setSlipStudentId(refreshedData.students[0].id);
              }
              const refreshedMarker = refreshedData.stats?.tarikhKemasKiniTerakhir || '';
              await syncBrowserSnapshotFromServer(token, refreshedMarker);
              onConfigUpdated();
              return;
            }
          }
        } catch {
          // Fallback to manual banner if auto-restore fails
        } finally {
          setRestoringSnapshot(false);
        }
      }

      setDashboard(data);
      if (!slipStudentIdRef.current && data.students.length > 0) {
        setSlipStudentId(data.students[0].id);
      }
      if (!isFreshReset) {
        if (lastSnapshotTimestampRef.current !== currentMarker) {
          await syncBrowserSnapshotFromServer(token, currentMarker);
        }
      } else {
        lastSnapshotTimestampRef.current = null;
        setBrowserSnapshot(saved);
      }
      onConfigUpdated();
    } finally {
      setLoading(false);
    }
  }, [token, onConfigUpdated, syncBrowserSnapshotFromServer, handleSessionExpired]);

  const handleRestoreBrowserSnapshot = async () => {
    if (!token || !browserSnapshot?.payload) return;
    setRestoringSnapshot(true);
    setRecoveryNotice(null);
    try {
      const res = await fetch('/api/admin/backups/restore', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          payload: browserSnapshot.payload,
          sourceLabel: 'Simpanan Pelayar Automatik',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRecoveryNotice({
          type: 'err',
          text: data.error || 'Gagal memulihkan data daripada simpanan pelayar.',
        });
        return;
      }
      lastSnapshotTimestampRef.current = null;
      setRecoveryNotice({
        type: 'ok',
        text: `Pemulihan berjaya: ${data.studentCount} murid dan ${data.resultCount} rekod keputusan telah dipulihkan ke pelayan.`,
      });
      await loadDashboard();
    } catch {
      setRecoveryNotice({
        type: 'err',
        text: 'Ralat rangkaian semasa memulihkan simpanan pelayar.',
      });
    } finally {
      setRestoringSnapshot(false);
    }
  };

  const handlePullFromGasBanner = async () => {
    if (!token) return;
    setRestoringSnapshot(true);
    setRecoveryNotice(null);
    try {
      const res = await fetch('/api/admin/gas/pull', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setRecoveryNotice({
          type: 'err',
          text: data.error || 'Gagal menarik data daripada Google Sheets.',
        });
        return;
      }
      setRecoveryNotice({
        type: 'ok',
        text: `Data berjaya ditarik daripada Google Sheets: ${data.studentCount} murid dan ${data.resultCount} rekod keputusan.`,
      });
      await loadDashboard();
    } catch {
      setRecoveryNotice({
        type: 'err',
        text: 'Ralat rangkaian semasa menghubungi Google Sheets.',
      });
    } finally {
      setRestoringSnapshot(false);
    }
  };

  const handleQuickDownloadBackup = async () => {
    if (!token) return;
    if (browserSnapshot?.payload && dashboard?.persistenceStatus?.hasCustomData === false) {
      downloadJsonBackup(browserSnapshot.payload);
      return;
    }
    const res = await fetch('/api/admin/backups/export-current', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return;
    const data = await res.json();
    if (data?.payload) {
      downloadJsonBackup(data.payload);
    }
  };

  useEffect(() => {
    if (token) {
      loadDashboard();
    }
  }, [token, loadDashboard]);

  useEffect(() => {
    if (!token || tab !== 'slip') return;
    setLoadingClassSummaries(true);
    setBulkSlipError('');
    fetch(
      `/api/admin/slips/by-exam?tahun=${encodeURIComponent(slipTahun)}&jenisPeperiksaan=${encodeURIComponent(
        slipExam
      )}`,
      { headers: { Authorization: `Bearer ${token}` } }
    )
      .then((r) => r.json())
      .then((data) => {
        setClassSummaries(data.classSummaries || []);
      })
      .catch(() => {
        setClassSummaries([]);
      })
      .finally(() => setLoadingClassSummaries(false));
  }, [token, tab, slipTahun, slipExam]);

  const handleBulkClassDownloadPdf = async (kelas: string) => {
    if (!token) return;
    setDownloadingBulkClass(kelas);
    setBulkSlipError('');
    try {
      const res = await fetch(
        `/api/admin/slips/bulk-by-class?tahun=${encodeURIComponent(
          slipTahun
        )}&jenisPeperiksaan=${encodeURIComponent(slipExam)}&kelas=${encodeURIComponent(kelas)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const data = await res.json();
      if (!res.ok) {
        setBulkSlipError(data.error || `Gagal menjana PDF pukal bagi kelas ${kelas}.`);
        return;
      }
      await generateClassBulkSlipPdf(
        data.slips as StudentSlipResponse[],
        kelas,
        slipTahun,
        slipExam
      );
    } catch {
      setBulkSlipError(`Ralat rangkaian semasa menjana PDF pukal kelas ${kelas}.`);
    } finally {
      setDownloadingBulkClass(null);
    }
  };

  const handleGenerateIndividualSlip = async (
    stuId: string,
    t: string,
    ex: string,
    autoFallback = false
  ) => {
    if (!token || !stuId) return;
    setSlipLoading(true);
    setSlipError('');
    setGeneratedSlip(null);
    try {
      const res = await fetch(
        `/api/admin/students/${encodeURIComponent(stuId)}/slip?tahun=${encodeURIComponent(
          t
        )}&jenisPeperiksaan=${encodeURIComponent(ex)}${autoFallback ? '&autoFallback=1' : ''}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const data = await res.json();
      if (!res.ok) {
        setSlipError(data.error || 'Tiada rekod slip bagi pilihan tersebut.');
        return;
      }
      const slipData = data as StudentSlipResponse;
      setSlipTahun(slipData.maklumatMurid.tahunPeperiksaan);
      setSlipExam(slipData.maklumatMurid.kodPeperiksaan);
      setGeneratedSlip(slipData);
    } finally {
      setSlipLoading(false);
    }
  };

  if (!token || !adminUser) {
    return (
      <div>
        {authError && (
          <div className="mx-auto mt-6 max-w-md rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            {authError}
          </div>
        )}
        <AdminAuthGate
          onAuthenticated={(tok, adm) => {
            setAuthError('');
            setToken(tok);
            setAdminUser(adm);
          }}
        />
      </div>
    );
  }

  if (loading && !dashboard) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-7 w-7 animate-spin text-blue-700" />
      </div>
    );
  }

  if (!dashboard) return null;

  const { stats } = dashboard;
  const formattedUpdated = new Date(stats.tarikhKemasKiniTerakhir).toLocaleString('ms-MY', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 print:max-w-none print:p-0">
      {/* Header Panel Pentadbir */}
      <div className="no-print flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-center">
        <div>
          <p className="text-xs font-bold tracking-wider text-blue-700">PANEL PENTADBIR SISTEM</p>
          <h1 className="mt-0.5 text-2xl font-bold text-[#0F2957]">
            Pengurusan Portal Slip Keputusan
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Log masuk sebagai <strong className="text-slate-800">{adminUser.nama}</strong> ·{' '}
            {adminUser.peranan}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setToken(null);
            setAdminUser(null);
            setDashboard(null);
          }}
          className="inline-flex items-center gap-2 self-start rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
        >
          <LogOut className="h-4 w-4" />
          Log Keluar
        </button>
      </div>

      {/* 5 Metrik Utama Dashboard */}
      <section className="no-print mt-6 grid grid-cols-2 gap-4 lg:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <span className="text-xs font-medium text-slate-500">Jumlah Keseluruhan Murid</span>
          <p className="font-mono-tabular mt-1.5 text-2xl font-bold text-[#0F2957]">
            {stats.jumlahMurid}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <span className="text-xs font-medium text-slate-500">Murid Ada Keputusan</span>
          <p className="font-mono-tabular mt-1.5 text-2xl font-bold text-blue-700">
            {stats.jumlahMuridAdaKeputusan}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <span className="text-xs font-medium text-slate-500">Jumlah Rekod Keputusan</span>
          <p className="font-mono-tabular mt-1.5 text-2xl font-bold text-slate-900">
            {stats.jumlahRekodKeputusan}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <span className="text-xs font-medium text-slate-500">Jumlah Mata Pelajaran</span>
          <p className="font-mono-tabular mt-1.5 text-2xl font-bold text-slate-900">
            {stats.jumlahSubjekAktif}
          </p>
        </div>
        <div className="col-span-2 rounded-xl border border-slate-200 bg-white p-4 lg:col-span-1">
          <span className="text-xs font-medium text-slate-500">Kemas Kini Terakhir</span>
          <p className="font-mono-tabular mt-1.5 text-sm font-semibold text-slate-800">
            {formattedUpdated}
          </p>
        </div>
      </section>

      {recoveryNotice && (
        <div
          className={`no-print mt-4 flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
            recoveryNotice.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{recoveryNotice.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setRecoveryNotice(null)}
            className="text-slate-500 hover:text-slate-800"
            aria-label="Tutup notis"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Notis Pemulihan Automatik jika pelayan dimulakan semula dan sandaran pelayar ditemui */}
      {!dashboard.persistenceStatus?.hasCustomData &&
        browserSnapshot &&
        browserSnapshot.hasCustomData !== false &&
        browserSnapshot.studentCount > 0 && (
        <div className="no-print mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
            <div className="flex items-start gap-3">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
              <div>
                <p className="font-bold text-amber-950">
                  Salinan Sandaran Data Pelayar Ditemui — Sedia Untuk Dipulihkan
                </p>
                <p className="mt-0.5 text-xs text-amber-900">
                  Pelayan kini hanya mengandungi 12 rekod ujian awal (mungkin selepas pelayan dimulakan semula).
                  Sistem menemui salinan automatik data muat naik anda sebelum ini (
                  <strong className="font-mono-tabular">{browserSnapshot.studentCount} murid</strong> ·{' '}
                  <strong className="font-mono-tabular">{browserSnapshot.resultCount} rekod markah</strong> · disimpan pada{' '}
                  {new Date(browserSnapshot.savedAt).toLocaleString('ms-MY')}).
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={restoringSnapshot}
                onClick={handleRestoreBrowserSnapshot}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2957] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-900 disabled:opacity-60 whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {restoringSnapshot ? 'Memulihkan...' : 'Pulihkan Data Dari Pelayar'}
              </button>
              {dashboard.persistenceStatus?.hasGasConnected && (
                <button
                  type="button"
                  disabled={restoringSnapshot}
                  onClick={handlePullFromGasBanner}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-white px-3.5 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-50 disabled:opacity-60 whitespace-nowrap"
                >
                  Tarik Dari Google Sheets
                </button>
              )}
              <button
                type="button"
                onClick={handleQuickDownloadBackup}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Muat Turun (.json)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Peringatan simpanan kekal ke Google Sheets jika data wujud tetapi GAS belum disambungkan */}
      {dashboard.persistenceStatus?.hasCustomData &&
        !dashboard.persistenceStatus?.hasGasConnected &&
        !dismissGasTip && (
          <div className="no-print mt-4 rounded-xl border border-blue-200 bg-blue-50/80 px-4 py-3 text-xs text-slate-800">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <p>
                <strong className="text-[#0F2957]">Salinan Pelayar Aktif:</strong> Data muat naik anda disimpan di pelayan dan disalin secara automatik ke pelayar ini.
                Untuk simpanan awan kekal ke <strong>Google Sheets / Google Drive sekolah</strong> merentasi mula semula pelayan, sambungkan URL Web App GAS atau simpan fail sandaran <code className="font-mono-tabular">.json</code>.
              </p>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleQuickDownloadBackup}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  Muat Turun (.json)
                </button>
                <button
                  type="button"
                  onClick={() => setTab('tetapan')}
                  className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
                >
                  Sambung Google Sheets
                </button>
                <button
                  type="button"
                  onClick={() => setDismissGasTip(true)}
                  className="p-1 text-slate-500 hover:text-slate-800"
                  aria-label="Tutup peringatan"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        )}

      {/* Navigasi Modul Pentadbir */}
      <nav className="no-print mt-6 flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {(
          [
            ['murid', 'Pengurusan Murid', Users],
            ['keputusan', 'Pengurusan Keputusan', FileSpreadsheet],
            ['slip', 'Pengurusan Slip', FileText],
            ['laporan', 'Laporan & Analisis', BarChart3],
            ['tetapan', 'Tetapan & Google Drive', Settings],
          ] as Array<[AdminTab, string, React.ElementType]>
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setTab(id);
              if (id !== 'slip') setGeneratedSlip(null);
            }}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors whitespace-nowrap ${
              tab === id
                ? 'bg-[#0F2957] text-white'
                : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50'
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </nav>

      {/* Kandungan Modul Aktif */}
      <div className="mt-6 print:mt-0">
        {tab === 'murid' && (
          <AdminStudentsTab
            students={dashboard.students}
            studentExams={dashboard.studentExams || {}}
            examList={dashboard.examDatasetSummaries || []}
            token={token}
            onRefresh={loadDashboard}
            onViewSlip={(stu, targetTahun, targetExam) => {
              const useTahun = targetTahun || slipTahun;
              const useExam = targetExam || slipExam;
              setSlipStudentId(stu.id);
              setSlipTahun(useTahun);
              setSlipExam(useExam);
              setTab('slip');
              handleGenerateIndividualSlip(stu.id, useTahun, useExam, !(targetTahun && targetExam));
            }}
          />
        )}

        {tab === 'keputusan' && (
          <AdminResultsTab
            students={dashboard.students}
            subjects={dashboard.subjects}
            settings={dashboard.settings}
            examDatasetSummaries={dashboard.examDatasetSummaries || []}
            token={token}
            onRefresh={loadDashboard}
            onAuthExpired={handleSessionExpired}
            onOpenSlip={(studentId, targetTahun, targetExam) => {
              setSlipStudentId(studentId);
              setSlipTahun(targetTahun);
              setSlipExam(targetExam);
              setTab('slip');
              handleGenerateIndividualSlip(studentId, targetTahun, targetExam, false);
            }}
          />
        )}

        {tab === 'slip' && (
          <div className="space-y-6">
            <div className="no-print rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-lg font-bold text-[#0F2957]">Penjanaan Slip Keputusan Individu</h2>
              <p className="text-sm text-slate-500">
                Pilih murid, tahun dan peperiksaan untuk memaparkan, mencetak atau memuat turun slip PDF.
              </p>

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4">
                <select
                  value={slipStudentId}
                  onChange={(e) => setSlipStudentId(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm sm:col-span-2"
                >
                  {dashboard.students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.nama} ({s.kelas})
                    </option>
                  ))}
                </select>
                <select
                  value={slipTahun}
                  onChange={(e) => setSlipTahun(e.target.value)}
                  className="font-mono-tabular rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {dashboard.settings.senaraiTahun.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
                <select
                  value={slipExam}
                  onChange={(e) => setSlipExam(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {dashboard.settings.senaraiPeperiksaan.map((ex) => (
                    <option key={ex.kod} value={ex.kod}>
                      {ex.kod}
                    </option>
                  ))}
                </select>
              </div>

              <div className="mt-4 flex justify-end">
                <button
                  type="button"
                  disabled={slipLoading}
                  onClick={() => handleGenerateIndividualSlip(slipStudentId, slipTahun, slipExam)}
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  <Printer className="h-4 w-4" />
                  {slipLoading ? 'Menjana Slip...' : 'Jana & Papar Slip'}
                </button>
              </div>

              {slipError && (
                <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                  {slipError}
                </div>
              )}
            </div>

            {generatedSlip && (
              <SlipView
                slip={generatedSlip}
                onBack={() => setGeneratedSlip(null)}
                backLabel="TUTUP PAPARAN SLIP"
              />
            )}

            {/* Muat Turun Slip PDF Pukal Mengikut Kelas */}
            <div className="no-print rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex flex-col justify-between gap-2 border-b border-slate-200 pb-4 sm:flex-row sm:items-center">
                <div>
                  <h2 className="text-base font-bold text-[#0F2957]">
                    Muat Turun Slip Secara Pukal (PDF) Mengikut Kelas
                  </h2>
                  <p className="text-xs text-slate-500">
                    Pilih Tahun dan Peperiksaan di atas, kemudian klik butang Muat Turun PDF Pukal pada mana-mana kelas untuk menggabungkan semua slip murid kelas tersebut ke dalam satu fail PDF A4.
                  </p>
                </div>
                <span className="font-mono-tabular text-xs font-semibold text-slate-600 whitespace-nowrap shrink-0">
                  {slipExam} · {slipTahun}
                </span>
              </div>

              {bulkSlipError && (
                <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                  {bulkSlipError}
                </div>
              )}

              {loadingClassSummaries ? (
                <div className="flex items-center justify-center py-10">
                  <Loader2 className="h-5 w-5 animate-spin text-blue-700" />
                </div>
              ) : classSummaries.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">
                  Tiada kelas mempunyai rekod slip keputusan untuk {slipExam} ({slipTahun}).
                </p>
              ) : (
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {classSummaries.map((cls) => (
                    <div
                      key={cls.kelas}
                      className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-sm text-[#0F2957] truncate">{cls.kelas}</p>
                        <p className="font-mono-tabular text-xs text-slate-600">
                          {cls.tingkatan} · {cls.count} murid
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={downloadingBulkClass !== null}
                        onClick={() => handleBulkClassDownloadPdf(cls.kelas)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap shrink-0"
                      >
                        <Download className="h-3.5 w-3.5" />
                        {downloadingBulkClass === cls.kelas ? 'Menjana...' : 'PDF Pukal'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'laporan' && <AdminReportsTab settings={dashboard.settings} token={token} />}

        {tab === 'tetapan' && (
          <AdminSettingsTab
            settings={dashboard.settings}
            admins={dashboard.admins}
            logs={dashboard.logs}
            backups={dashboard.backups}
            token={token}
            onRefresh={loadDashboard}
          />
        )}
      </div>
    </div>
  );
};
