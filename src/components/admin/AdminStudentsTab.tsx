import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Search, Pencil, Trash2, FileText, X, RotateCcw } from 'lucide-react';
import type { ExamDatasetSummary, StudentExamRef, StudentRecord } from '../../types';

interface AdminStudentsTabProps {
  students: StudentRecord[];
  studentExams?: Record<string, StudentExamRef[]>;
  examList?: ExamDatasetSummary[];
  token: string;
  onRefresh: () => Promise<void>;
  onViewSlip: (student: StudentRecord, tahun?: string, jenisPeperiksaan?: string) => void;
}

const EMPTY_FORM = {
  idMurid: '',
  nama: '',
  noIc: '',
  tingkatan: 'Tingkatan 5',
  kelas: '5 STEM',
  pakej: 'Aliran STEM (Sains Tulen)',
  guruKelas: '',
  kelasTahunDepan: '',
  emelDelima: '',
  isDummy: false,
};

export const AdminStudentsTab: React.FC<AdminStudentsTabProps> = ({
  students,
  studentExams = {},
  examList = [],
  token,
  onRefresh,
  onViewSlip,
}) => {
  const [query, setQuery] = useState('');
  const [filterTingkatan, setFilterTingkatan] = useState('');
  const [filterKelas, setFilterKelas] = useState('');
  const [filterExam, setFilterExam] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editingStudent, setEditingStudent] = useState<StudentRecord | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<StudentRecord | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const existing = new Set(students.map((s) => s.id));
      const next = new Set(Array.from(prev).filter((id) => existing.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [students]);

  const availableExams = useMemo(() => {
    if (examList.length > 0) return examList;
    const map = new Map<string, ExamDatasetSummary>();
    for (const refs of Object.values(studentExams)) {
      for (const ref of refs) {
        const key = `${ref.tahun}|${ref.jenisPeperiksaan.toUpperCase()}`;
        const existing = map.get(key);
        if (existing) {
          existing.studentCount++;
          existing.resultCount += ref.subjectCount;
        } else {
          map.set(key, {
            tahun: ref.tahun,
            jenisPeperiksaan: ref.jenisPeperiksaan.toUpperCase(),
            studentCount: 1,
            resultCount: ref.subjectCount,
          });
        }
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => b.tahun.localeCompare(a.tahun) || a.jenisPeperiksaan.localeCompare(b.jenisPeperiksaan)
    );
  }, [examList, studentExams]);

  const getExamViewForStudent = (stu: StudentRecord): {
    tingkatan: string;
    kelas: string;
    kelasTahunDepan: string;
    matchedExam?: StudentExamRef;
  } => {
    const refs = studentExams[stu.id] || [];
    if (filterExam) {
      const [fTahun, fExam] = filterExam.split('|');
      const found = refs.find(
        (r) => r.tahun === fTahun && r.jenisPeperiksaan.toUpperCase() === fExam.toUpperCase()
      );
      if (found) {
        return {
          tingkatan: found.tingkatan || stu.tingkatan,
          kelas: found.kelas || stu.kelas,
          kelasTahunDepan: found.kelasTahunDepan ?? stu.kelasTahunDepan ?? '',
          matchedExam: found,
        };
      }
    }
    return {
      tingkatan: stu.tingkatan,
      kelas: stu.kelas,
      kelasTahunDepan: stu.kelasTahunDepan || '',
    };
  };

  const tingkatanOptions = useMemo(() => {
    const FORM_ORDER = ['Peralihan', 'Tingkatan 1', 'Tingkatan 2', 'Tingkatan 3', 'Tingkatan 4', 'Tingkatan 5'];
    const tally = new Map<string, number>();
    for (const s of students) {
      const view = getExamViewForStudent(s);
      if (filterExam && !view.matchedExam) continue;
      if (view.tingkatan) {
        tally.set(view.tingkatan, (tally.get(view.tingkatan) || 0) + 1);
      }
    }
    return Array.from(tally.entries())
      .map(([tingkatan, count]) => ({ tingkatan, count }))
      .sort((a, b) => {
        const ia = FORM_ORDER.indexOf(a.tingkatan);
        const ib = FORM_ORDER.indexOf(b.tingkatan);
        return (ia >= 0 ? ia : 99) - (ib >= 0 ? ib : 99) || a.tingkatan.localeCompare(b.tingkatan);
      });
  }, [students, filterExam, studentExams]);

  const classes = useMemo(() => {
    const set = new Set<string>();
    for (const s of students) {
      const view = getExamViewForStudent(s);
      if (filterExam && !view.matchedExam) continue;
      if (filterTingkatan && view.tingkatan !== filterTingkatan) continue;
      if (view.kelas) set.add(view.kelas);
    }
    return Array.from(set).sort();
  }, [students, filterExam, filterTingkatan, studentExams]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return students.filter((s) => {
      const view = getExamViewForStudent(s);
      if (filterExam && !view.matchedExam) return false;
      if (filterTingkatan && view.tingkatan !== filterTingkatan) return false;
      if (filterKelas === '__DUMMY__' && !s.isDummy) return false;
      if (filterKelas === '__REAL__' && s.isDummy) return false;
      if (filterKelas && filterKelas !== '__DUMMY__' && filterKelas !== '__REAL__' && view.kelas !== filterKelas) {
        return false;
      }
      if (!q) return true;
      return (
        s.nama.toLowerCase().includes(q) ||
        s.noIc.includes(q) ||
        view.kelas.toLowerCase().includes(q) ||
        s.idMurid.toLowerCase().includes(q)
      );
    });
  }, [students, query, filterTingkatan, filterKelas, filterExam, studentExams]);

  const openAdd = () => {
    setEditingStudent(null);
    setForm(EMPTY_FORM);
    setFeedback(null);
    setShowModal(true);
  };

  const openEdit = (stu: StudentRecord) => {
    setEditingStudent(stu);
    setForm({
      idMurid: stu.idMurid,
      nama: stu.nama,
      noIc: stu.noIc,
      tingkatan: stu.tingkatan,
      kelas: stu.kelas,
      pakej: stu.pakej,
      guruKelas: stu.guruKelas || '',
      kelasTahunDepan: stu.kelasTahunDepan || '',
      emelDelima: stu.emelDelima || '',
      isDummy: Boolean(stu.isDummy),
    });
    setFeedback(null);
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const url = editingStudent
        ? `/api/admin/students/${editingStudent.id}`
        : '/api/admin/students';
      const method = editingStudent ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Gagal menyimpan rekod murid.' });
        return;
      }
      setShowModal(false);
      setFeedback({
        type: 'ok',
        text: editingStudent
          ? `Maklumat ${form.nama} berjaya dikemas kini.`
          : `Murid baharu ${form.nama} berjaya ditambah.`,
      });
      await onRefresh();
    } catch {
      setFeedback({ type: 'err', text: 'Ralat rangkaian semasa menyimpan murid.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (stu: StudentRecord) => {
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/students/${stu.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Gagal memadam rekod murid.' });
      } else {
        setFeedback({
          type: 'ok',
          text: `Rekod ${stu.nama} dan ${data.removedResults} rekod keputusan telah dipadam.`,
        });
        await onRefresh();
      }
    } finally {
      setSaving(false);
      setConfirmDelete(null);
    }
  };

  const allVisibleSelected =
    filtered.length > 0 && filtered.every((s) => selectedIds.has(s.id));

  const toggleSelectAllVisible = () => {
    const next = new Set(selectedIds);
    if (allVisibleSelected) {
      for (const s of filtered) next.delete(s.id);
    } else {
      for (const s of filtered) next.add(s.id);
    }
    setSelectedIds(next);
  };

  const toggleSelectOne = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setSelectedIds(next);
  };

  const handleBulkDelete = async () => {
    if (selectedIds.size === 0) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/students/bulk-delete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ studentIds: Array.from(selectedIds) }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Gagal memadam rekod murid secara pukal.' });
        return;
      }
      setSelectedIds(new Set());
      setFeedback({
        type: 'ok',
        text: `${data.removedStudents} rekod murid dan ${data.removedResults} rekod keputusan berkaitan berjaya dipadam.`,
      });
      await onRefresh();
    } catch {
      setFeedback({ type: 'err', text: 'Ralat rangkaian semasa memadam rekod murid secara pukal.' });
    } finally {
      setSaving(false);
      setConfirmBulkDelete(false);
    }
  };

  const handleRestoreDummy = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/students/restore-dummy', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Gagal memulihkan data ujian.' });
        return;
      }
      setFeedback({
        type: 'ok',
        text: `Data ujian dipulihkan: ${data.restoredStudents} murid ujian dan ${data.restoredResults} rekod keputusan ujian ditambah tanpa menjejaskan data murid sebenar.`,
      });
      await onRefresh();
    } catch {
      setFeedback({ type: 'err', text: 'Ralat rangkaian semasa memulihkan data ujian.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-lg font-bold text-[#0F2957]">Pengurusan Rekod Murid</h2>
          <p className="text-sm text-slate-500">
            Tambah, sunting, cari atau padam profil murid yang berdaftar dalam pangkalan data.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={saving}
            onClick={handleRestoreDummy}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-4 w-4" />
            Pulihkan Data Ujian
          </button>
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            Tambah Murid
          </button>
        </div>
      </div>

      {feedback && !showModal && (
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

      {/* Bar Carian, Penapis Peperiksaan, Tingkatan & Kelas */}
      <div className="flex flex-col gap-3 lg:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari nama murid, nombor IC atau kelas..."
            className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
          />
        </div>
        <select
          value={filterExam}
          onChange={(e) => {
            setFilterExam(e.target.value);
            setFilterTingkatan('');
            setFilterKelas('');
          }}
          className="rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none lg:w-60"
        >
          <option value="">Semua Peperiksaan</option>
          {availableExams.map((ex) => (
            <option key={`${ex.tahun}|${ex.jenisPeperiksaan}`} value={`${ex.tahun}|${ex.jenisPeperiksaan}`}>
              {ex.jenisPeperiksaan} · {ex.tahun} ({ex.studentCount} murid)
            </option>
          ))}
        </select>
        <select
          value={filterTingkatan}
          onChange={(e) => {
            setFilterTingkatan(e.target.value);
            setFilterKelas('');
          }}
          className="rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none lg:w-48"
        >
          <option value="">Semua Tingkatan</option>
          {tingkatanOptions.map((opt) => (
            <option key={opt.tingkatan} value={opt.tingkatan}>
              {opt.tingkatan} ({opt.count})
            </option>
          ))}
        </select>
        <select
          value={filterKelas}
          onChange={(e) => setFilterKelas(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none lg:w-48"
        >
          <option value="">Semua Kelas ({filtered.length})</option>
          <option value="__DUMMY__">Data Ujian Sahaja (Dummy)</option>
          <option value="__REAL__">Murid Sebenar Sahaja</option>
          {classes.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      {/* Bar Tindakan Padam Pukal Murid Bertanda */}
      {selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3">
          <span className="text-sm font-semibold text-rose-900">
            <span className="font-mono-tabular">{selectedIds.size}</span> murid ditandakan untuk tindakan pukal
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              Kosongkan Pilihan
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => setConfirmBulkDelete(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60 whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Padam Murid Bertanda ({selectedIds.size})
            </button>
          </div>
        </div>
      )}

      {/* Jadual Senarai Murid */}
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-600">
              <th className="w-10 px-3 py-3 text-center">
                <input
                  type="checkbox"
                  aria-label="Pilih semua murid dipaparkan"
                  checked={allVisibleSelected}
                  onChange={toggleSelectAllVisible}
                  className="h-4 w-4 rounded border-slate-300 accent-blue-700 cursor-pointer"
                />
              </th>
              <th className="px-4 py-3">ID Murid</th>
              <th className="px-4 py-3">Nama Penuh</th>
              <th className="px-4 py-3">No. IC</th>
              <th className="px-4 py-3">E-mel DELIMa</th>
              <th className="px-4 py-3">Tingkatan · Kelas</th>
              <th className="px-4 py-3">Rekod Peperiksaan</th>
              <th className="px-4 py-3 text-right">Tindakan</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-sm text-slate-500">
                  Tiada rekod murid yang sepadan dengan carian anda.
                </td>
              </tr>
            ) : (
              filtered.map((stu) => {
                const isChecked = selectedIds.has(stu.id);
                const examView = getExamViewForStudent(stu);
                const refs = studentExams[stu.id] || [];
                const slipTarget = examView.matchedExam || refs[0];
                return (
                <tr key={stu.id} className={isChecked ? 'bg-blue-50/50 hover:bg-blue-50/70' : 'hover:bg-slate-50/70'}>
                  <td className="px-3 py-3 text-center">
                    <input
                      type="checkbox"
                      aria-label={`Tandakan ${stu.nama}`}
                      checked={isChecked}
                      onChange={() => toggleSelectOne(stu.id)}
                      className="h-4 w-4 rounded border-slate-300 accent-blue-700 cursor-pointer"
                    />
                  </td>
                  <td className="font-mono-tabular px-4 py-3 text-xs text-slate-500">
                    {stu.idMurid}
                  </td>
                  <td className="px-4 py-3 font-semibold text-slate-900">
                    {stu.nama}
                    {stu.isDummy && (
                      <span className="block text-[11px] font-normal text-amber-700">
                        Data Ujian (Dummy)
                      </span>
                    )}
                  </td>
                  <td className="font-mono-tabular px-4 py-3 text-slate-700">{stu.noIc}</td>
                  <td className="font-mono-tabular px-4 py-3 text-xs text-slate-600">
                    {stu.emelDelima || '—'}
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    {examView.tingkatan} · {examView.kelas}
                    {examView.kelasTahunDepan && (
                      <span className="block text-[11px] font-medium text-blue-700">
                        Tahun Depan: {examView.kelasTahunDepan}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {refs.length === 0 ? (
                      <span className="text-slate-400">Belum ada rekod ujian</span>
                    ) : (
                      <div className="flex flex-col gap-1">
                        {refs.map((ref) => (
                          <button
                            key={`${ref.tahun}|${ref.jenisPeperiksaan}`}
                            type="button"
                            onClick={() => onViewSlip(stu, ref.tahun, ref.jenisPeperiksaan)}
                            className="inline-flex items-center justify-between gap-2 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-left text-[11px] font-medium text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800"
                          >
                            <span className="truncate font-semibold">
                              {ref.jenisPeperiksaan} ({ref.tahun})
                            </span>
                            <span className="font-mono-tabular text-slate-500 shrink-0">
                              {ref.kelas} · {ref.subjectCount} subj
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          onViewSlip(stu, slipTarget?.tahun, slipTarget?.jenisPeperiksaan)
                        }
                        title="Lihat Slip Murid"
                        className="rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 whitespace-nowrap"
                      >
                        <span className="inline-flex items-center gap-1">
                          <FileText className="h-3.5 w-3.5" />
                          Slip
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(stu)}
                        title="Sunting Maklumat Murid"
                        className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(stu)}
                        title="Padam Murid"
                        className="rounded-md border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Modal Tambah / Edit Murid */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-bold text-[#0F2957]">
                {editingStudent ? 'Sunting Maklumat Murid' : 'Tambah Rekod Murid Baharu'}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="mt-4 space-y-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-slate-700">ID MURID</label>
                  <input
                    type="text"
                    value={form.idMurid}
                    onChange={(e) => setForm({ ...form, idMurid: e.target.value })}
                    placeholder="Contoh: 220801001234"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700">NO. KAD PENGENALAN *</label>
                  <input
                    type="text"
                    value={form.noIc}
                    onChange={(e) => setForm({ ...form, noIc: e.target.value })}
                    placeholder="12 digit tanpa sengkang"
                    required
                    className="font-mono-tabular mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700">NAMA PENUH MURID *</label>
                <input
                  type="text"
                  value={form.nama}
                  onChange={(e) => setForm({ ...form, nama: e.target.value })}
                  required
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-slate-700">TINGKATAN *</label>
                  <select
                    value={form.tingkatan}
                    onChange={(e) => setForm({ ...form, tingkatan: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="Peralihan">Peralihan</option>
                    <option value="Tingkatan 1">Tingkatan 1</option>
                    <option value="Tingkatan 2">Tingkatan 2</option>
                    <option value="Tingkatan 3">Tingkatan 3</option>
                    <option value="Tingkatan 4">Tingkatan 4</option>
                    <option value="Tingkatan 5">Tingkatan 5</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700">KELAS *</label>
                  <input
                    type="text"
                    value={form.kelas}
                    onChange={(e) => {
                      const nextKelas = e.target.value;
                      const upperK = nextKelas.trim().toUpperCase();
                      const isPer =
                        upperK.includes('PERALIHAN') ||
                        /^PER(?:\s|-|\d|$)/.test(upperK) ||
                        /^P\.?\s*A\.?(?:\s|-|\d|$)/.test(upperK) ||
                        /^P(?:\s|-|\d|$)/.test(upperK);
                      setForm({
                        ...form,
                        kelas: nextKelas,
                        ...(isPer ? { tingkatan: 'Peralihan' } : {}),
                      });
                    }}
                    placeholder="Contoh: 5 STEM atau PA1"
                    required
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-slate-700">PAKEJ ALIRAN</label>
                  <input
                    type="text"
                    value={form.pakej}
                    onChange={(e) => setForm({ ...form, pakej: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700">KELAS TAHUN DEPAN</label>
                  <input
                    type="text"
                    value={form.kelasTahunDepan}
                    onChange={(e) => setForm({ ...form, kelasTahunDepan: e.target.value.toUpperCase() })}
                    placeholder="Contoh: 4 STEM"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-slate-700">GURU KELAS</label>
                  <input
                    type="text"
                    value={form.guruKelas}
                    onChange={(e) => setForm({ ...form, guruKelas: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700">E-MEL DELIMA MURID</label>
                  <input
                    type="email"
                    value={form.emelDelima}
                    onChange={(e) => setForm({ ...form, emelDelima: e.target.value })}
                    placeholder="Contoh: m-10691563@moe-dl.edu.my"
                    className="font-mono-tabular mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={form.isDummy}
                  onChange={(e) => setForm({ ...form, isDummy: e.target.checked })}
                />
                Tandakan sebagai rekod data ujian (dummy)
              </label>

              {feedback && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {feedback.text}
                </div>
              )}

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-blue-700 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Rekod'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Dialog Pengesahan Padam */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">Sahkan Pemadaman Rekod Murid</h3>
            <p className="mt-2 text-sm text-slate-600">
              Adakah anda pasti mahu memadam rekod <strong>{confirmDelete.nama}</strong> ({confirmDelete.kelas})?
              Semua rekod keputusan peperiksaan bagi murid ini juga akan dipadam secara kekal.
            </p>
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleDelete(confirmDelete)}
                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {saving ? 'Memadam...' : 'Ya, Padam Rekod'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dialog Pengesahan Padam Pukal */}
      {confirmBulkDelete && selectedIds.size > 0 && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">
              Sahkan Pemadaman {selectedIds.size} Rekod Murid
            </h3>
            <p className="mt-2 text-sm text-slate-600">
              Adakah anda pasti mahu memadam kesemua <strong>{selectedIds.size} murid</strong> yang telah ditandakan? Semua rekod keputusan peperiksaan bagi murid-murid tersebut juga akan dipadam secara kekal.
            </p>
            <div className="mt-3 max-h-32 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-700">
              {students
                .filter((s) => selectedIds.has(s.id))
                .slice(0, 6)
                .map((s) => (
                  <div key={s.id} className="truncate py-0.5">
                    · {s.nama} ({s.kelas})
                  </div>
                ))}
              {selectedIds.size > 6 && (
                <div className="pt-1 font-semibold text-slate-500">
                  ...dan {selectedIds.size - 6} murid lagi
                </div>
              )}
            </div>
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmBulkDelete(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleBulkDelete}
                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {saving ? 'Memadam...' : `Ya, Padam ${selectedIds.size} Murid`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
