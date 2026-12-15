import React, { useEffect, useState } from 'react';
import {
  Save,
  Upload,
  Plus,
  Trash2,
  Database,
  Download,
  Copy,
  Check,
  RefreshCw,
  FolderTree,
  RotateCcw,
} from 'lucide-react';
import type { ActivityLogRecord, AdminUserRecord, GradeRule, PortalSettings } from '../../types';
import { downloadJsonBackup } from '../../utils/localSnapshotDb';

const DEFAULT_LOWER_A_TO_F: GradeRule[] = [
  { gred: 'A', minMarkah: 82, maxMarkah: 100, lulus: true, nilaiGred: 1, keterangan: 'Cemerlang' },
  { gred: 'B', minMarkah: 66, maxMarkah: 81, lulus: true, nilaiGred: 2, keterangan: 'Kepujian' },
  { gred: 'C', minMarkah: 50, maxMarkah: 65, lulus: true, nilaiGred: 3, keterangan: 'Baik' },
  { gred: 'D', minMarkah: 35, maxMarkah: 49, lulus: true, nilaiGred: 4, keterangan: 'Memuaskan' },
  { gred: 'E', minMarkah: 20, maxMarkah: 34, lulus: true, nilaiGred: 5, keterangan: 'Mencapai Tahap Minimum' },
  { gred: 'F', minMarkah: 0, maxMarkah: 19, lulus: false, nilaiGred: 6, keterangan: 'Belum Mencapai Tahap Minimum / Gagal' },
];

interface AdminSettingsTabProps {
  settings: PortalSettings;
  admins: Array<Omit<AdminUserRecord, 'passwordHash' | 'passwordSalt'>>;
  logs: ActivityLogRecord[];
  backups: Array<{ filename: string; createdAt: string; sizeBytes: number }>;
  token: string;
  onRefresh: () => Promise<void>;
}

type SettingsSubTab = 'sekolah' | 'peperiksaan' | 'gred' | 'pentadbir' | 'sandaran' | 'gas';

export const AdminSettingsTab: React.FC<AdminSettingsTabProps> = ({
  settings,
  admins,
  logs,
  backups,
  token,
  onRefresh,
}) => {
  const [subTab, setSubTab] = useState<SettingsSubTab>('sekolah');
  const [namaSekolah, setNamaSekolah] = useState(settings.namaSekolah);
  const [alamatSekolah, setAlamatSekolah] = useState(settings.alamatSekolah);
  const [yearsText, setYearsText] = useState(settings.senaraiTahun.join(', '));
  const [exams, setExams] = useState(settings.senaraiPeperiksaan);
  const [gradeScale, setGradeScale] = useState(settings.skalaGred);
  const [lowerGradeScale, setLowerGradeScale] = useState<GradeRule[]>(
    settings.skalaGredMenengahRendah && settings.skalaGredMenengahRendah.length > 0
      ? settings.skalaGredMenengahRendah
      : DEFAULT_LOWER_A_TO_F
  );
  const [gasUrl, setGasUrl] = useState(settings.gasWebAppUrl || '');

  const [newExamKod, setNewExamKod] = useState('');
  const [newExamNama, setNewExamNama] = useState('');

  const [newAdmin, setNewAdmin] = useState({
    username: '',
    nama: '',
    emel: '',
    password: '',
    peranan: 'PENTADBIR' as 'PENTADBIR' | 'SUPER_ADMIN',
  });

  const [gasBundle, setGasBundle] = useState<Record<string, string>>({});
  const [selectedGasFile, setSelectedGasFile] = useState('Code.gs');
  const [copiedFile, setCopiedFile] = useState('');

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setNamaSekolah(settings.namaSekolah);
    setAlamatSekolah(settings.alamatSekolah);
    setYearsText(settings.senaraiTahun.join(', '));
    setExams(settings.senaraiPeperiksaan);
    setGradeScale(settings.skalaGred);
    setLowerGradeScale(
      settings.skalaGredMenengahRendah && settings.skalaGredMenengahRendah.length > 0
        ? settings.skalaGredMenengahRendah
        : DEFAULT_LOWER_A_TO_F
    );
    setGasUrl(settings.gasWebAppUrl || '');
  }, [settings]);

  useEffect(() => {
    if (subTab === 'gas' && Object.keys(gasBundle).length === 0) {
      fetch('/api/admin/gas/bundle', {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((r) => r.json())
        .then((data) => {
          if (data.files) setGasBundle(data.files);
        })
        .catch(() => {});
    }
  }, [subTab, gasBundle, token]);

  const saveGeneralSettings = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const senaraiTahun = yearsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          namaSekolah,
          alamatSekolah,
          senaraiTahun,
          senaraiPeperiksaan: exams,
          skalaGred: gradeScale,
          skalaGredMenengahRendah: lowerGradeScale,
          gasWebAppUrl: gasUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Gagal menyimpan tetapan.' });
        return;
      }
      setFeedback({ type: 'ok', text: 'Tetapan sistem berjaya disimpan.' });
      await onRefresh();
    } finally {
      setSaving(false);
    }
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setFeedback({ type: 'err', text: 'Saiz fail logo melebihi had 2MB.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      setSaving(true);
      setFeedback(null);
      try {
        const res = await fetch('/api/admin/settings/logo', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ dataUrl: String(reader.result || '') }),
        });
        const data = await res.json();
        if (!res.ok) {
          setFeedback({ type: 'err', text: data.error || 'Gagal memuat naik logo.' });
          return;
        }
        setFeedback({ type: 'ok', text: 'Logo sekolah baharu berjaya dikemas kini.' });
        await onRefresh();
      } finally {
        setSaving(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/admins', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(newAdmin),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Gagal menambah pentadbir.' });
        return;
      }
      setNewAdmin({ username: '', nama: '', emel: '', password: '', peranan: 'PENTADBIR' });
      setFeedback({ type: 'ok', text: 'Akaun pentadbir baharu berjaya didaftarkan.' });
      await onRefresh();
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAdmin = async (id: string) => {
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/admins/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Gagal memadam pentadbir.' });
      } else {
        setFeedback({ type: 'ok', text: 'Akaun pentadbir berjaya dipadam.' });
        await onRefresh();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleCreateBackup = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/backups', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Gagal mencipta sandaran.' });
        return;
      }
      setFeedback({ type: 'ok', text: `Fail sandaran ${data.backup.filename} berjaya dicipta.` });
      await onRefresh();
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadBackup = async (filename: string) => {
    const res = await fetch(`/api/admin/backups/${encodeURIComponent(filename)}/download`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCurrentJson = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/backups/export-current', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok || !data?.payload) {
        setFeedback({ type: 'err', text: data.error || 'Gagal mengeksport data semasa.' });
        return;
      }
      downloadJsonBackup(data.payload);
      setFeedback({ type: 'ok', text: 'Fail sandaran pangkalan data (.json) berjaya dimuat turun.' });
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreJsonUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      setSaving(true);
      setFeedback(null);
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        const payload = parsed?.payload && typeof parsed.payload === 'object' ? parsed.payload : parsed;
        const res = await fetch('/api/admin/backups/restore', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            payload,
            sourceLabel: file.name,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setFeedback({ type: 'err', text: data.error || 'Gagal memulihkan fail sandaran.' });
          return;
        }
        setFeedback({
          type: 'ok',
          text: `Pemulihan berjaya daripada ${file.name}: ${data.studentCount} murid dan ${data.resultCount} rekod markah dipulihkan.${
            data.gasSync?.ok ? ' Data turut disegerakkan ke Google Sheets.' : ''
          }`,
        });
        await onRefresh();
      } catch {
        setFeedback({
          type: 'err',
          text: 'Fail JSON sandaran tidak sah atau rosak. Pastikan anda memilih fail sandaran .json yang betul.',
        });
      } finally {
        setSaving(false);
      }
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleSyncGas = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/gas/sync', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Penyegerakan Google Sheets gagal.' });
        return;
      }
      setFeedback({ type: 'ok', text: 'Data berjaya disegerakkan ke Google Sheets & Google Drive!' });
      await onRefresh();
    } finally {
      setSaving(false);
    }
  };

  const handlePullGas = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/gas/pull', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({
          type: 'err',
          text: data.error || 'Gagal menarik data daripada Google Sheets.',
        });
        return;
      }
      setFeedback({
        type: 'ok',
        text: `Pemulihan daripada Google Sheets berjaya: ${data.studentCount} murid dan ${data.resultCount} rekod markah dimuatkan.`,
      });
      await onRefresh();
    } finally {
      setSaving(false);
    }
  };

  const copyGasCode = async (filename: string) => {
    const content = gasBundle[filename] || '';
    await navigator.clipboard.writeText(content);
    setCopiedFile(filename);
    setTimeout(() => setCopiedFile(''), 2000);
  };

  const downloadGasFile = (filename: string) => {
    const content = gasBundle[filename] || '';
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-bold text-[#0F2957]">Tetapan Sistem &amp; Integrasi Google Workspace</h2>
        <p className="text-sm text-slate-500">
          Urus maklumat sekolah, logo, senarai peperiksaan, skala gred, pentadbir, sandaran serta sambungan Google Drive &amp; Sheets.
        </p>
      </div>

      {/* Sub-tab Tetapan */}
      <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
        {(
          [
            ['sekolah', 'Sekolah & Logo'],
            ['peperiksaan', 'Tahun & Peperiksaan'],
            ['gred', 'Tetapan Gred'],
            ['pentadbir', 'Pengurusan Pentadbir'],
            ['sandaran', 'Sandaran & Log Aktiviti'],
            ['gas', 'Google Drive & Sheets (GAS)'],
          ] as Array<[SettingsSubTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setSubTab(id);
              setFeedback(null);
            }}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              subTab === id ? 'bg-white text-[#0F2957] shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {label}
          </button>
        ))}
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

      {/* 1. SEKOLAH & LOGO */}
      {subTab === 'sekolah' && (
        <div className="grid grid-cols-1 gap-6 rounded-lg border border-slate-200 bg-white p-6 lg:grid-cols-2">
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700">NAMA SEKOLAH</label>
              <input
                type="text"
                value={namaSekolah}
                onChange={(e) => setNamaSekolah(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">ALAMAT SEKOLAH</label>
              <input
                type="text"
                value={alamatSekolah}
                onChange={(e) => setAlamatSekolah(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm"
              />
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={saveGeneralSettings}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              Simpan Maklumat Sekolah
            </button>
          </div>

          <div className="border-t border-slate-200 pt-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6">
            <label className="block text-xs font-bold text-slate-700">LOGO RASMI SEKOLAH</label>
            <div className="mt-3 flex items-center gap-5">
              <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-2">
                <img
                  src={settings.logoUrl}
                  alt="Logo Sekolah"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-contain"
                />
              </div>
              <div>
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50">
                  <Upload className="h-4 w-4" />
                  Muat Naik Logo Baharu
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleLogoUpload}
                    className="hidden"
                  />
                </label>
                <p className="mt-2 text-xs text-slate-500">
                  Format disokong: PNG, JPG atau WEBP (maksimum 2MB). Logo dipaparkan pada halaman utama dan slip PDF.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. TAHUN & PEPERIKSAAN */}
      {subTab === 'peperiksaan' && (
        <div className="space-y-5 rounded-lg border border-slate-200 bg-white p-6">
          <div>
            <label className="block text-xs font-bold text-slate-700">
              SENARAI TAHUN PEPERIKSAAN (ASINGKAN DENGAN KOMA)
            </label>
            <input
              type="text"
              value={yearsText}
              onChange={(e) => setYearsText(e.target.value)}
              placeholder="2026, 2027, 2028"
              className="font-mono-tabular mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="border-t border-slate-200 pt-4">
            <h3 className="text-xs font-bold text-slate-700">SENARAI JENIS PEPERIKSAAN / UJIAN</h3>
            <div className="mt-3 space-y-2">
              {exams.map((ex, i) => (
                <div
                  key={ex.kod}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm"
                >
                  <div>
                    <span className="font-mono-tabular font-bold text-[#0F2957]">{ex.kod}</span>
                    <span className="mx-2 text-slate-300">·</span>
                    <span className="text-slate-700">{ex.nama}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-1.5 text-xs text-slate-600">
                      <input
                        type="checkbox"
                        checked={ex.aktif}
                        onChange={(e) => {
                          const next = [...exams];
                          next[i] = { ...next[i], aktif: e.target.checked };
                          setExams(next);
                        }}
                      />
                      Aktif
                    </label>
                    <button
                      type="button"
                      onClick={() => setExams(exams.filter((_, idx) => idx !== i))}
                      className="text-rose-600 hover:text-rose-800"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <input
                type="text"
                value={newExamKod}
                onChange={(e) => setNewExamKod(e.target.value.toUpperCase())}
                placeholder="Kod (cth: UJIAN 1)"
                className="w-40 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="text"
                value={newExamNama}
                onChange={(e) => setNewExamNama(e.target.value)}
                placeholder="Nama penuh peperiksaan"
                className="min-w-56 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newExamKod.trim() || !newExamNama.trim()) return;
                  setExams([
                    ...exams,
                    { kod: newExamKod.trim(), nama: newExamNama.trim(), aktif: true },
                  ]);
                  setNewExamKod('');
                  setNewExamNama('');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Plus className="h-4 w-4" />
                Tambah
              </button>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={saving}
              onClick={saveGeneralSettings}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              Simpan Tahun &amp; Peperiksaan
            </button>
          </div>
        </div>
      )}

      {/* 3. TETAPAN GRED */}
      {subTab === 'gred' && (
        <div className="space-y-6">
          {/* Skala Gred Menengah Rendah: Tingkatan Peralihan, 1, 2 & 3 (A - F) */}
          <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-6">
            <div className="flex flex-col justify-between gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center">
              <div>
                <h3 className="text-sm font-bold text-[#0F2957]">
                  Skala Gred Menengah Rendah — Tingkatan Peralihan, 1, 2 &amp; 3 (Gred A–F)
                </h3>
                <p className="mt-0.5 text-xs text-slate-600">
                  Digunakan secara automatik untuk murid kelas Peralihan, Tingkatan 1, Tingkatan 2 dan Tingkatan 3 semasa semakan slip, import CSV dan pengiraan gred purata.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLowerGradeScale(DEFAULT_LOWER_A_TO_F.map((r) => ({ ...r })))}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Set Semula Lalai (A–F)
              </button>
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-600">
                    <th className="px-3 py-2.5">Gred</th>
                    <th className="px-3 py-2.5">Min Markah</th>
                    <th className="px-3 py-2.5">Max Markah</th>
                    <th className="px-3 py-2.5">Status Lulus</th>
                    <th className="px-3 py-2.5">Nilai Gred (GP)</th>
                    <th className="px-3 py-2.5">Keterangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {lowerGradeScale.map((g, idx) => (
                    <tr key={g.gred} className="hover:bg-slate-50/70">
                      <td className="font-mono-tabular px-3 py-2 font-bold text-[#0F2957]">{g.gred}</td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={g.minMarkah}
                          onChange={(e) => {
                            const next = [...lowerGradeScale];
                            next[idx] = { ...next[idx], minMarkah: Number(e.target.value) };
                            setLowerGradeScale(next);
                          }}
                          className="font-mono-tabular w-20 rounded border border-slate-300 px-2 py-1 text-sm"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={g.maxMarkah}
                          onChange={(e) => {
                            const next = [...lowerGradeScale];
                            next[idx] = { ...next[idx], maxMarkah: Number(e.target.value) };
                            setLowerGradeScale(next);
                          }}
                          className="font-mono-tabular w-20 rounded border border-slate-300 px-2 py-1 text-sm"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                          <input
                            type="checkbox"
                            checked={g.lulus}
                            onChange={(e) => {
                              const next = [...lowerGradeScale];
                              next[idx] = { ...next[idx], lulus: e.target.checked };
                              setLowerGradeScale(next);
                            }}
                          />
                          {g.lulus ? 'Lulus' : 'Gagal'}
                        </label>
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          min={0}
                          max={20}
                          value={g.nilaiGred}
                          onChange={(e) => {
                            const next = [...lowerGradeScale];
                            next[idx] = { ...next[idx], nilaiGred: Number(e.target.value) };
                            setLowerGradeScale(next);
                          }}
                          className="font-mono-tabular w-16 rounded border border-slate-300 px-2 py-1 text-sm"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="text"
                          value={g.keterangan}
                          onChange={(e) => {
                            const next = [...lowerGradeScale];
                            next[idx] = { ...next[idx], keterangan: e.target.value };
                            setLowerGradeScale(next);
                          }}
                          className="w-full min-w-48 rounded border border-slate-300 px-2 py-1 text-sm text-slate-700"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Skala Gred Menengah Atas: Tingkatan 4 & 5 (SPM A+ hingga G) */}
          <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-6">
            <div className="border-b border-slate-200 pb-4">
              <h3 className="text-sm font-bold text-[#0F2957]">
                Skala Gred Menengah Atas — Tingkatan 4 &amp; 5 (Gred SPM A+ hingga G)
              </h3>
              <p className="mt-0.5 text-xs text-slate-600">
                Digunakan secara automatik untuk murid Tingkatan 4 dan Tingkatan 5 bagi peperiksaan SPM, PPTSA, UPSA, UASA dan PATSA.
              </p>
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-600">
                    <th className="px-3 py-2.5">Gred</th>
                    <th className="px-3 py-2.5">Min Markah</th>
                    <th className="px-3 py-2.5">Max Markah</th>
                    <th className="px-3 py-2.5">Status Lulus</th>
                    <th className="px-3 py-2.5">Nilai Gred (GP)</th>
                    <th className="px-3 py-2.5">Keterangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {gradeScale.map((g, idx) => (
                    <tr key={g.gred} className="hover:bg-slate-50/70">
                      <td className="font-mono-tabular px-3 py-2 font-bold text-[#0F2957]">{g.gred}</td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={g.minMarkah}
                          onChange={(e) => {
                            const next = [...gradeScale];
                            next[idx] = { ...next[idx], minMarkah: Number(e.target.value) };
                            setGradeScale(next);
                          }}
                          className="font-mono-tabular w-20 rounded border border-slate-300 px-2 py-1 text-sm"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={g.maxMarkah}
                          onChange={(e) => {
                            const next = [...gradeScale];
                            next[idx] = { ...next[idx], maxMarkah: Number(e.target.value) };
                            setGradeScale(next);
                          }}
                          className="font-mono-tabular w-20 rounded border border-slate-300 px-2 py-1 text-sm"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                          <input
                            type="checkbox"
                            checked={g.lulus}
                            onChange={(e) => {
                              const next = [...gradeScale];
                              next[idx] = { ...next[idx], lulus: e.target.checked };
                              setGradeScale(next);
                            }}
                          />
                          {g.lulus ? 'Lulus' : 'Gagal'}
                        </label>
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          min={0}
                          max={20}
                          value={g.nilaiGred}
                          onChange={(e) => {
                            const next = [...gradeScale];
                            next[idx] = { ...next[idx], nilaiGred: Number(e.target.value) };
                            setGradeScale(next);
                          }}
                          className="font-mono-tabular w-16 rounded border border-slate-300 px-2 py-1 text-sm"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="text"
                          value={g.keterangan}
                          onChange={(e) => {
                            const next = [...gradeScale];
                            next[idx] = { ...next[idx], keterangan: e.target.value };
                            setGradeScale(next);
                          }}
                          className="w-full min-w-48 rounded border border-slate-300 px-2 py-1 text-sm text-slate-700"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                disabled={saving}
                onClick={saveGeneralSettings}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <Save className="h-4 w-4" />
                Simpan Semua Skala Gred
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4. PENGURUSAN PENTADBIR */}
      {subTab === 'pentadbir' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-bold text-[#0F2957]">Senarai Pentadbir Berdaftar</h3>
            <div className="mt-3 divide-y divide-slate-200 text-sm">
              {admins.length === 0 ? (
                <p className="py-4 text-slate-500">
                  Pentadbir sedang menggunakan pengesahan persekitaran (<code className="font-mono-tabular">ADMIN_PASSWORD</code>).
                </p>
              ) : (
                admins.map((adm) => (
                  <div key={adm.id} className="flex items-center justify-between py-3">
                    <div>
                      <p className="font-semibold text-slate-900">{adm.nama}</p>
                      <p className="text-xs text-slate-500">
                        {adm.username} · {adm.peranan}
                        {adm.emel ? ` · ${adm.emel}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteAdmin(adm.id)}
                      className="rounded p-1.5 text-rose-600 hover:bg-rose-50"
                      title="Padam pentadbir"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          <form onSubmit={handleCreateAdmin} className="space-y-3.5 rounded-lg border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-bold text-[#0F2957]">Tambah Akaun Pentadbir Baharu</h3>
            <div>
              <label className="block text-xs font-bold text-slate-700">NAMA PENGGUNA *</label>
              <input
                type="text"
                required
                value={newAdmin.username}
                onChange={(e) => setNewAdmin({ ...newAdmin, username: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">NAMA PENUH *</label>
              <input
                type="text"
                required
                value={newAdmin.nama}
                onChange={(e) => setNewAdmin({ ...newAdmin, nama: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">E-MEL</label>
              <input
                type="email"
                value={newAdmin.emel}
                onChange={(e) => setNewAdmin({ ...newAdmin, emel: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">KATA LALUAN (MIN 8 AKSARA) *</label>
              <input
                type="password"
                required
                minLength={8}
                value={newAdmin.password}
                onChange={(e) => setNewAdmin({ ...newAdmin, password: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
            >
              <Plus className="h-4 w-4" />
              Tambah Pentadbir
            </button>
          </form>
        </div>
      )}

      {/* 5. SANDARAN & LOG AKTIVITI */}
      {subTab === 'sandaran' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-[#0F2957]">Sandaran &amp; Pemulihan Data</h3>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleExportCurrentJson}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  Muat Turun (.json)
                </button>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100 whitespace-nowrap">
                  <Upload className="h-3.5 w-3.5" />
                  Pulihkan (.json)
                  <input
                    type="file"
                    accept=".json,application/json"
                    onChange={handleRestoreJsonUpload}
                    disabled={saving}
                    className="hidden"
                  />
                </label>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleCreateBackup}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap"
                >
                  <Database className="h-3.5 w-3.5" />
                  Cipta Sandaran Pelayan
                </button>
              </div>
            </div>
            <p className="mt-2.5 text-xs text-slate-500">
              Muat turun fail <code className="font-mono-tabular">.json</code> untuk simpanan luar atau muat naik semula fail sandaran tersebut pada bila-bila masa bagi memulihkan semua murid, markah &amp; tetapan.
            </p>
            <div className="mt-3 divide-y divide-slate-200 text-sm">
              {backups.length === 0 ? (
                <p className="py-6 text-center text-slate-500">Belum ada fail sandaran dijana.</p>
              ) : (
                backups.map((b) => (
                  <div key={b.filename} className="flex items-center justify-between py-2.5">
                    <div className="min-w-0 pr-3">
                      <p className="font-mono-tabular truncate text-xs font-semibold text-slate-800">
                        {b.filename}
                      </p>
                      <p className="text-xs text-slate-500">
                        {new Date(b.createdAt).toLocaleString('ms-MY')} ·{' '}
                        {(b.sizeBytes / 1024).toFixed(1)} KB
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDownloadBackup(b.filename)}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 shrink-0"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Muat Turun
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <h3 className="border-b border-slate-200 pb-3 text-sm font-bold text-[#0F2957]">
              Log Aktiviti Pentadbir
            </h3>
            <div className="mt-3 max-h-96 divide-y divide-slate-100 overflow-y-auto text-xs">
              {logs.map((l) => (
                <div key={l.id} className="py-2.5">
                  <div className="flex items-center justify-between font-semibold text-slate-800">
                    <span>{l.tindakan}</span>
                    <span className="font-mono-tabular text-slate-400">
                      {new Date(l.timestamp).toLocaleString('ms-MY')}
                    </span>
                  </div>
                  <p className="mt-0.5 text-slate-600">{l.butiran}</p>
                  <p className="mt-0.5 text-slate-400">Oleh: {l.adminNama}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 6. INTEGRASI GOOGLE DRIVE & SHEETS (GOOGLE APPS SCRIPT) */}
      {subTab === 'gas' && (
        <div className="space-y-6">
          <div className="rounded-lg border border-slate-200 bg-white p-6">
            <div className="flex items-start gap-3">
              <FolderTree className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" />
              <div className="flex-1">
                <h3 className="text-sm font-bold text-[#0F2957]">
                  Sambungan Langsung Google Apps Script Web App (Google Drive &amp; Google Sheets)
                </h3>
                <p className="mt-1 text-sm text-slate-600">
                  Untuk akaun Google Workspace sekolah (MOE Delima) yang menyekat penciptaan klien OAuth luar,
                  gunakan jambatan Web App Google Apps Script di bawah. Skrip <code className="font-mono-tabular">Code.gs</code> akan
                  mencipta folder <strong>PORTAL SEMAKAN KEPUTUSAN MURID SMK TASEK DAMAI</strong> dan fail{' '}
                  <strong>DATABASE SEMAKAN SPM 2026</strong> secara automatik di dalam Google Drive anda.
                </p>

                <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
                  <input
                    type="url"
                    value={gasUrl}
                    onChange={(e) => setGasUrl(e.target.value)}
                    placeholder="https://script.google.com/macros/s/.../exec"
                    className="font-mono-tabular min-w-64 flex-1 rounded-lg border border-slate-300 px-3.5 py-2 text-sm"
                  />
                  <button
                    type="button"
                    disabled={saving}
                    onClick={saveGeneralSettings}
                    className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Save className="h-4 w-4" />
                    Simpan URL
                  </button>
                  <button
                    type="button"
                    disabled={saving || !gasUrl}
                    onClick={handleSyncGas}
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap"
                  >
                    <RefreshCw className="h-4 w-4" />
                    Segerak ke Google Sheets
                  </button>
                  <button
                    type="button"
                    disabled={saving || !gasUrl}
                    onClick={handlePullGas}
                    className="inline-flex items-center justify-center gap-2 rounded-lg border border-blue-300 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-900 hover:bg-blue-100 disabled:opacity-50 whitespace-nowrap"
                  >
                    <RotateCcw className="h-4 w-4" />
                    Tarik Dari Google Sheets
                  </button>
                </div>
                <p className="mt-2.5 text-xs text-slate-500">
                  Tip simpanan kekal: Apabila URL Web App ini disimpan (atau ditetapkan dalam pemboleh ubah persekitaran{' '}
                  <code className="font-mono-tabular">GAS_WEB_APP_URL</code>), setiap muat naik CSV dan suntingan data akan disegerakkan ke Google Sheets secara automatik serta dipulihkan semula sekiranya pelayan dimulakan semula.
                </p>
              </div>
            </div>
          </div>

          {/* 4 Fail Lengkap Projek Google Apps Script */}
          <div className="rounded-lg border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
              <div>
                <h3 className="text-sm font-bold text-[#0F2957]">
                  Kod Sumber Lengkap Google Apps Script (4 Fail)
                </h3>
                <p className="text-xs text-slate-500">
                  Salin atau muat turun keempat-empat fail berikut ke dalam projek baharu di script.google.com.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {['Code.gs', 'Index.html', 'CSS.html', 'JavaScript.html'].map((fname) => (
                  <button
                    key={fname}
                    type="button"
                    onClick={() => setSelectedGasFile(fname)}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                      selectedGasFile === fname
                        ? 'bg-[#0F2957] text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {fname}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => copyGasCode(selectedGasFile)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {copiedFile === selectedGasFile ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    Disalin
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Salin {selectedGasFile}
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => downloadGasFile(selectedGasFile)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" />
                Muat Turun {selectedGasFile}
              </button>
            </div>

            <pre className="font-mono-tabular mt-3 max-h-96 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-4 text-xs text-slate-100">
              {gasBundle[selectedGasFile] || 'Memuatkan kod sumber...'}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
