import React, { useEffect, useMemo, useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import type {
  FormGradeAnalysisRow,
  FormSubjectGradeGroup,
  PortalSettings,
  SubjectGradeAnalysisRow,
  TierGradeSummary,
} from '../../types';

interface AdminReportsTabProps {
  settings: PortalSettings;
  token: string;
}

interface ReportResponse {
  tahun: string;
  jenisPeperiksaan: string;
  tingkatanList?: string[];
  classes: string[];
  studentSummaries: Array<{
    id: string;
    idMurid: string;
    nama: string;
    kelas: string;
    tingkatan: string;
    emelDelima?: string;
    kehadiran?: string;
    jumlahHariTidakHadir?: string;
    kedudukanKelas?: string;
    kedudukanTingkatan?: string;
    kelasTahunDepan?: string;
    adaKeputusan: boolean;
    jumlahSubjek: number;
    bilanganLulus: number;
    bilanganGagal: number;
    purataMarkah: number;
    gredPurata: number;
    ringkasanGred: string;
  }>;
  subjectPerformance: Array<{
    kod: string;
    nama: string;
    calon: number;
    hadir: number;
    lulus: number;
    gagal: number;
    purataMarkah: number;
    peratusLulus: number;
    gredPurata: number;
  }>;
  gradeAnalysis: Record<string, number>;
  gradeAnalysisByTier?: {
    menengahAtas: TierGradeSummary;
    menengahRendah: TierGradeSummary;
  };
  gradeAnalysisByForm?: FormGradeAnalysisRow[];
  gradeAnalysisBySubject?: {
    menengahAtas: SubjectGradeAnalysisRow[];
    menengahRendah: SubjectGradeAnalysisRow[];
  };
  subjectGradeByForm?: FormSubjectGradeGroup[];
}

type ReportSubTab = 'keseluruhan' | 'subjek' | 'gred' | 'kelas';
type GradeViewSection = 'semua' | 'tahap' | 'tingkatan' | 'subjek';

function getGradeBarColor(gred: string): string {
  const g = gred.toUpperCase();
  if (g === 'A+' || g === 'A' || g === 'A-') return 'bg-emerald-600';
  if (g === 'B+' || g === 'B' || g === 'C+' || g === 'C') return 'bg-blue-700';
  if (g === 'D' || g === 'E') return 'bg-amber-600';
  if (g === 'F' || g === 'G') return 'bg-rose-600';
  return 'bg-slate-400';
}

const TierGradeCard: React.FC<{ summary: TierGradeSummary }> = ({ summary }) => {
  const counts = summary.counts;
  const maxCount = Math.max(1, ...summary.gradeKeys.map((g) => counts[g] || 0));

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-5">
      <div className="border-b border-slate-200 pb-3">
        <h3 className="text-base font-bold text-[#0F2957]">{summary.label}</h3>
        <p className="mt-0.5 text-xs text-slate-500">{summary.sublabel}</p>
      </div>

      {summary.totalRekod === 0 ? (
        <p className="py-10 text-center text-sm text-slate-500">
          Tiada rekod keputusan bagi kategori {summary.label} untuk pilihan penapis semasa.
        </p>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-4">
            <div>
              <span className="block text-[11px] font-medium text-slate-500">Bil. Murid</span>
              <span className="font-mono-tabular mt-0.5 block text-lg font-bold text-[#0F2957]">
                {summary.muridCount}
              </span>
            </div>
            <div>
              <span className="block text-[11px] font-medium text-slate-500">Jumlah Gred</span>
              <span className="font-mono-tabular mt-0.5 block text-lg font-bold text-slate-900">
                {summary.totalRekod}
              </span>
            </div>
            <div>
              <span className="block text-[11px] font-medium text-slate-500">Peratus Lulus</span>
              <span className="font-mono-tabular mt-0.5 block text-lg font-bold text-emerald-700">
                {summary.peratusLulus.toFixed(1)}%
              </span>
            </div>
            <div>
              <span className="block text-[11px] font-medium text-slate-500">Gred Purata</span>
              <span className="font-mono-tabular mt-0.5 block text-lg font-bold text-blue-700">
                {summary.gredPurata.toFixed(2)}
              </span>
            </div>
          </div>

          <div className="mt-4 space-y-2.5">
            {summary.gradeKeys.map((gred) => {
              const count = counts[gred] || 0;
              const pct = summary.totalRekod > 0 ? (count / summary.totalRekod) * 100 : 0;
              return (
                <div key={gred} className="flex items-center gap-3">
                  <span className="font-mono-tabular w-9 text-xs font-bold text-[#0F2957]">
                    {gred}
                  </span>
                  <div className="h-5 flex-1 overflow-hidden rounded bg-slate-100">
                    <div
                      className={`h-full rounded transition-all ${getGradeBarColor(gred)}`}
                      style={{ width: `${count > 0 ? Math.max(2, (count / maxCount) * 100) : 0}%` }}
                    />
                  </div>
                  <span className="font-mono-tabular w-24 text-right text-xs font-semibold text-slate-700">
                    {count} ({pct.toFixed(1)}%)
                  </span>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};

const FormGradeTable: React.FC<{
  title: string;
  subtitle: string;
  rows: FormGradeAnalysisRow[];
  onSelectFormSubject?: (tingkatan: string) => void;
}> = ({ title, subtitle, rows, onSelectFormSubject }) => {
  if (rows.length === 0) return null;
  const gradeKeys = rows[0].gradeKeys;

  const totals = rows.reduce(
    (acc, r) => {
      acc.murid += r.muridCount;
      acc.rekod += r.totalRekod;
      acc.lulus += r.lulusCount;
      for (const g of gradeKeys) {
        acc.counts[g] = (acc.counts[g] || 0) + (r.counts[g] || 0);
      }
      acc.weightedMarkah += r.purataMarkah * r.totalRekod;
      acc.weightedGp += r.gredPurata * r.totalRekod;
      return acc;
    },
    {
      murid: 0,
      rekod: 0,
      lulus: 0,
      weightedMarkah: 0,
      weightedGp: 0,
      counts: {} as Record<string, number>,
    }
  );

  return (
    <div className="rounded-lg border border-slate-200 bg-white">
      <div className="border-b border-slate-200 px-5 py-3.5">
        <h4 className="text-sm font-bold text-[#0F2957]">{title}</h4>
        <p className="text-xs text-slate-500">{subtitle}</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 font-bold text-slate-600">
              <th className="px-4 py-2.5 whitespace-nowrap">Tingkatan</th>
              <th className="px-3 py-2.5 text-center whitespace-nowrap">Murid</th>
              <th className="px-3 py-2.5 text-center whitespace-nowrap">Rekod</th>
              {gradeKeys.map((g) => (
                <th key={g} className="font-mono-tabular px-2.5 py-2.5 text-center whitespace-nowrap">
                  {g}
                </th>
              ))}
              <th className="px-3 py-2.5 text-right whitespace-nowrap">Purata %</th>
              <th className="px-3 py-2.5 text-right whitespace-nowrap">% Lulus</th>
              <th className="px-3 py-2.5 text-right whitespace-nowrap">GP</th>
              {onSelectFormSubject && <th className="px-3 py-2.5 text-right whitespace-nowrap">Subjek</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {rows.map((row) => (
              <tr key={row.tingkatan} className="hover:bg-slate-50/70">
                <td className="px-4 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                  {row.tingkatan}
                </td>
                <td className="font-mono-tabular px-3 py-2.5 text-center text-slate-700">
                  {row.muridCount}
                </td>
                <td className="font-mono-tabular px-3 py-2.5 text-center text-slate-700">
                  {row.totalRekod}
                </td>
                {gradeKeys.map((g) => {
                  const val = row.counts[g] || 0;
                  const isFail = g === 'F' || g === 'G';
                  const isTop = g === 'A+' || g === 'A' || g === 'A-';
                  return (
                    <td
                      key={g}
                      className={`font-mono-tabular px-2.5 py-2.5 text-center ${
                        val === 0
                          ? 'text-slate-300'
                          : isFail
                            ? 'font-bold text-rose-700'
                            : isTop
                              ? 'font-semibold text-emerald-700'
                              : 'font-medium text-slate-800'
                      }`}
                    >
                      {val}
                    </td>
                  );
                })}
                <td className="font-mono-tabular px-3 py-2.5 text-right text-slate-700">
                  {row.purataMarkah.toFixed(1)}%
                </td>
                <td className="font-mono-tabular px-3 py-2.5 text-right font-semibold text-emerald-700">
                  {row.peratusLulus.toFixed(1)}%
                </td>
                <td className="font-mono-tabular px-3 py-2.5 text-right font-bold text-[#0F2957]">
                  {row.gredPurata.toFixed(2)}
                </td>
                {onSelectFormSubject && (
                  <td className="px-3 py-2.5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onSelectFormSubject(row.tingkatan)}
                      className="rounded border border-slate-200 px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-50"
                    >
                      Pecahan Subjek
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
          {rows.length > 1 && (
            <tfoot>
              <tr className="border-t border-slate-300 bg-slate-50 font-bold text-slate-900">
                <td className="px-4 py-2.5">Jumlah / Keseluruhan</td>
                <td className="font-mono-tabular px-3 py-2.5 text-center">{totals.murid}</td>
                <td className="font-mono-tabular px-3 py-2.5 text-center">{totals.rekod}</td>
                {gradeKeys.map((g) => (
                  <td key={g} className="font-mono-tabular px-2.5 py-2.5 text-center">
                    {totals.counts[g] || 0}
                  </td>
                ))}
                <td className="font-mono-tabular px-3 py-2.5 text-right">
                  {totals.rekod > 0 ? (totals.weightedMarkah / totals.rekod).toFixed(1) : '0.0'}%
                </td>
                <td className="font-mono-tabular px-3 py-2.5 text-right text-emerald-700">
                  {totals.rekod > 0 ? ((totals.lulus / totals.rekod) * 100).toFixed(1) : '0.0'}%
                </td>
                <td className="font-mono-tabular px-3 py-2.5 text-right text-[#0F2957]">
                  {totals.rekod > 0 ? (totals.weightedGp / totals.rekod).toFixed(2) : '0.00'}
                </td>
                {onSelectFormSubject && <td />}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
};

const SubjectGradeMatrixTable: React.FC<{
  title: string;
  subtitle: string;
  rows: SubjectGradeAnalysisRow[];
  gradeKeysOverride?: string[];
}> = ({ title, subtitle, rows, gradeKeysOverride }) => {
  if (rows.length === 0) return null;
  const gradeKeys = gradeKeysOverride || rows[0].gradeKeys;

  return (
    <div className="rounded-lg border border-slate-200 bg-white">
      <div className="border-b border-slate-200 px-5 py-3.5">
        <h4 className="text-sm font-bold text-[#0F2957]">{title}</h4>
        <p className="text-xs text-slate-500">{subtitle}</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 font-bold text-slate-600">
              <th className="px-4 py-2.5 whitespace-nowrap">Kod</th>
              <th className="px-4 py-2.5 min-w-[180px]">Mata Pelajaran</th>
              <th className="px-3 py-2.5 text-center whitespace-nowrap">Calon</th>
              {gradeKeys.map((g) => (
                <th key={g} className="font-mono-tabular px-2 py-2.5 text-center whitespace-nowrap">
                  {g}
                </th>
              ))}
              <th className="px-3 py-2.5 text-right whitespace-nowrap">Purata %</th>
              <th className="px-3 py-2.5 text-right whitespace-nowrap">% Lulus</th>
              <th className="px-3 py-2.5 text-right whitespace-nowrap">GPMP</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {rows.map((sp) => (
              <tr key={`${sp.tier}-${sp.kod}`} className="hover:bg-slate-50/70">
                <td className="font-mono-tabular px-4 py-2.5 font-semibold text-slate-500 whitespace-nowrap">
                  {sp.kod}
                </td>
                <td className="px-4 py-2.5 font-medium text-slate-900">{sp.nama}</td>
                <td className="font-mono-tabular px-3 py-2.5 text-center font-semibold text-slate-800">
                  {sp.calon}
                </td>
                {gradeKeys.map((g) => {
                  const val = sp.counts[g] || 0;
                  const isFail = g === 'F' || g === 'G';
                  const isTop = g === 'A+' || g === 'A' || g === 'A-';
                  return (
                    <td
                      key={g}
                      className={`font-mono-tabular px-2 py-2.5 text-center ${
                        val === 0
                          ? 'text-slate-300'
                          : isFail
                            ? 'font-bold text-rose-700'
                            : isTop
                              ? 'font-semibold text-emerald-700'
                              : 'font-medium text-slate-800'
                      }`}
                    >
                      {val}
                    </td>
                  );
                })}
                <td className="font-mono-tabular px-3 py-2.5 text-right text-slate-700">
                  {sp.purataMarkah.toFixed(1)}%
                </td>
                <td className="font-mono-tabular px-3 py-2.5 text-right font-semibold text-emerald-700">
                  {sp.peratusLulus.toFixed(1)}%
                </td>
                <td className="font-mono-tabular px-3 py-2.5 text-right font-bold text-[#0F2957]">
                  {sp.gredPurata.toFixed(2)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const AdminReportsTab: React.FC<AdminReportsTabProps> = ({ settings, token }) => {
  const [tahun, setTahun] = useState(settings.senaraiTahun[0] || '2026');
  const [exam, setExam] = useState('PERCUBAAN SPM');
  const [tingkatan, setTingkatan] = useState('');
  const [kelas, setKelas] = useState('');
  const [subTab, setSubTab] = useState<ReportSubTab>('keseluruhan');
  const [gradeSection, setGradeSection] = useState<GradeViewSection>('semua');
  const [subjectScope, setSubjectScope] = useState<string>('ALL_TIERS');
  const [loading, setLoading] = useState(true);
  const [report, setReport] = useState<ReportResponse | null>(null);

  useEffect(() => {
    setLoading(true);
    fetch(
      `/api/admin/reports?tahun=${encodeURIComponent(tahun)}&jenisPeperiksaan=${encodeURIComponent(
        exam
      )}&tingkatan=${encodeURIComponent(tingkatan)}&kelas=${encodeURIComponent(kelas)}`,
      { headers: { Authorization: `Bearer ${token}` } }
    )
      .then((r) => r.json())
      .then((data: ReportResponse) => {
        setReport(data);
        if (kelas && data.classes && !data.classes.includes(kelas)) {
          setKelas('');
        }
      })
      .finally(() => setLoading(false));
  }, [tahun, exam, tingkatan, kelas, token]);

  useEffect(() => {
    if (
      subjectScope !== 'ALL_TIERS' &&
      subjectScope !== 'MENENGAH_ATAS' &&
      subjectScope !== 'MENENGAH_RENDAH' &&
      report?.subjectGradeByForm &&
      !report.subjectGradeByForm.some((g) => g.tingkatan === subjectScope)
    ) {
      setSubjectScope('ALL_TIERS');
    }
  }, [report, subjectScope]);

  const exportCsv = () => {
    if (!report) return;
    const headers = [
      'ID Murid',
      'Nama',
      'E-mel DELIMa',
      'Tingkatan',
      'Kelas',
      'Kelas Tahun Depan',
      'Kedudukan Dalam Kelas',
      'Kedudukan Dalam Tingkatan',
      'Kehadiran',
      'Jumlah Hari Tidak Hadir',
      'Bil Subjek',
      'Lulus',
      'Gagal',
      'Purata %',
      'Gred Purata',
      'Pecahan Gred',
    ];
    const lines = [
      headers.join(','),
      ...report.studentSummaries.map((s) =>
        [
          `"${s.idMurid}"`,
          `"${s.nama.replace(/"/g, '""')}"`,
          `"${s.emelDelima || ''}"`,
          `"${s.tingkatan}"`,
          `"${s.kelas}"`,
          `"${s.kelasTahunDepan || ''}"`,
          `"${s.kedudukanKelas || ''}"`,
          `"${s.kedudukanTingkatan || ''}"`,
          `"${s.kehadiran || ''}"`,
          `"${s.jumlahHariTidakHadir || ''}"`,
          s.jumlahSubjek,
          s.bilanganLulus,
          s.bilanganGagal,
          s.purataMarkah,
          s.gredPurata,
          `"${s.ringkasanGred}"`,
        ].join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `LAPORAN_${exam.replace(/\s+/g, '_')}_${tahun}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportGradeAnalysisCsv = () => {
    if (!report) return;
    const lines: string[] = [];

    const appendSection = (
      sectionName: string,
      gradeKeys: string[],
      rows: Array<{
        label: string;
        code?: string;
        calon: number;
        counts: Record<string, number>;
        purataMarkah: number;
        peratusLulus: number;
        gredPurata: number;
      }>
    ) => {
      if (rows.length === 0) return;
      lines.push(`"${sectionName}"`);
      lines.push(
        ['Kod', 'Kategori / Subjek', 'Calon', ...gradeKeys, 'Purata %', '% Lulus', 'GP / GPMP'].join(',')
      );
      for (const r of rows) {
        lines.push(
          [
            `"${r.code || '-'}"`,
            `"${r.label.replace(/"/g, '""')}"`,
            r.calon,
            ...gradeKeys.map((g) => r.counts[g] || 0),
            r.purataMarkah.toFixed(1),
            r.peratusLulus.toFixed(1),
            r.gredPurata.toFixed(2),
          ].join(',')
        );
      }
      lines.push('');
    };

    const formUpper = (report.gradeAnalysisByForm || []).filter((r) => r.tier === 'MENENGAH_ATAS');
    const formLower = (report.gradeAnalysisByForm || []).filter((r) => r.tier === 'MENENGAH_RENDAH');
    if (formUpper.length > 0) {
      appendSection(
        'ANALISIS GRED MENGIKUT TINGKATAN — MENENGAH ATAS',
        formUpper[0].gradeKeys,
        formUpper.map((r) => ({
          label: r.tingkatan,
          calon: r.totalRekod,
          counts: r.counts,
          purataMarkah: r.purataMarkah,
          peratusLulus: r.peratusLulus,
          gredPurata: r.gredPurata,
        }))
      );
    }
    if (formLower.length > 0) {
      appendSection(
        'ANALISIS GRED MENGIKUT TINGKATAN — MENENGAH RENDAH',
        formLower[0].gradeKeys,
        formLower.map((r) => ({
          label: r.tingkatan,
          calon: r.totalRekod,
          counts: r.counts,
          purataMarkah: r.purataMarkah,
          peratusLulus: r.peratusLulus,
          gredPurata: r.gredPurata,
        }))
      );
    }

    const subUpper = report.gradeAnalysisBySubject?.menengahAtas || [];
    const subLower = report.gradeAnalysisBySubject?.menengahRendah || [];
    if (subUpper.length > 0) {
      appendSection(
        'ANALISIS GRED MENGIKUT MATA PELAJARAN — MENENGAH ATAS',
        subUpper[0].gradeKeys,
        subUpper.map((s) => ({
          code: s.kod,
          label: s.nama,
          calon: s.calon,
          counts: s.counts,
          purataMarkah: s.purataMarkah,
          peratusLulus: s.peratusLulus,
          gredPurata: s.gredPurata,
        }))
      );
    }
    if (subLower.length > 0) {
      appendSection(
        'ANALISIS GRED MENGIKUT MATA PELAJARAN — MENENGAH RENDAH',
        subLower[0].gradeKeys,
        subLower.map((s) => ({
          code: s.kod,
          label: s.nama,
          calon: s.calon,
          counts: s.counts,
          purataMarkah: s.purataMarkah,
          peratusLulus: s.peratusLulus,
          gredPurata: s.gredPurata,
        }))
      );
    }

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ANALISIS_GRED_${exam.replace(/\s+/g, '_')}_${tahun}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportSubjectCsv = () => {
    if (!report) return;
    const headers = [
      'Kod',
      'Mata Pelajaran',
      'Calon',
      'Lulus',
      'Gagal',
      'Peratus Lulus %',
      'Purata Markah %',
      'Gred Purata (GPMP)',
    ];
    const lines = [
      headers.join(','),
      ...report.subjectPerformance.map((sp) =>
        [
          `"${sp.kod}"`,
          `"${sp.nama.replace(/"/g, '""')}"`,
          sp.calon,
          sp.lulus,
          sp.gagal,
          sp.peratusLulus.toFixed(1),
          sp.purataMarkah.toFixed(2),
          sp.gredPurata.toFixed(2),
        ].join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `PENCAPAIAN_SUBJEK_${exam.replace(/\s+/g, '_')}_${tahun}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const formsUpper = useMemo(
    () => (report?.gradeAnalysisByForm || []).filter((f) => f.tier === 'MENENGAH_ATAS'),
    [report]
  );
  const formsLower = useMemo(
    () => (report?.gradeAnalysisByForm || []).filter((f) => f.tier === 'MENENGAH_RENDAH'),
    [report]
  );

  const selectedFormSubjectGroup = useMemo(() => {
    if (!report?.subjectGradeByForm) return null;
    if (
      subjectScope === 'ALL_TIERS' ||
      subjectScope === 'MENENGAH_ATAS' ||
      subjectScope === 'MENENGAH_RENDAH'
    ) {
      return null;
    }
    return report.subjectGradeByForm.find((g) => g.tingkatan === subjectScope) || null;
  }, [report, subjectScope]);

  const showUpperTierCard =
    Boolean(report?.gradeAnalysisByTier?.menengahAtas) &&
    (tingkatan === '' ||
      tingkatan === 'MENENGAH_ATAS' ||
      (report?.gradeAnalysisByTier?.menengahAtas.totalRekod ?? 0) > 0);
  const showLowerTierCard =
    Boolean(report?.gradeAnalysisByTier?.menengahRendah) &&
    (tingkatan === '' ||
      tingkatan === 'MENENGAH_RENDAH' ||
      (report?.gradeAnalysisByTier?.menengahRendah.totalRekod ?? 0) > 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-lg font-bold text-[#0F2957]">Laporan &amp; Analisis Pencapaian</h2>
          <p className="text-sm text-slate-500">
            Laporan keseluruhan murid, pencapaian mengikut mata pelajaran, analisis gred terasing mengikut tahap, tingkatan dan subjek.
          </p>
        </div>
        <button
          type="button"
          onClick={
            subTab === 'gred'
              ? exportGradeAnalysisCsv
              : subTab === 'subjek'
                ? exportSubjectCsv
                : exportCsv
          }
          disabled={!report}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Download className="h-4 w-4" />
          {subTab === 'gred'
            ? 'Eksport CSV Analisis Gred'
            : subTab === 'subjek'
              ? 'Eksport CSV Subjek'
              : 'Eksport CSV Laporan'}
        </button>
      </div>

      {/* Penapis Laporan (4 Lajur) */}
      <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label className="block text-xs font-bold text-slate-700">TAHUN</label>
          <select
            value={tahun}
            onChange={(e) => setTahun(e.target.value)}
            className="font-mono-tabular mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          >
            {settings.senaraiTahun.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-bold text-slate-700">PEPERIKSAAN</label>
          <select
            value={exam}
            onChange={(e) => setExam(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          >
            {settings.senaraiPeperiksaan.map((e) => (
              <option key={e.kod} value={e.kod}>
                {e.nama}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-bold text-slate-700">TINGKATAN / TAHAP</label>
          <select
            value={tingkatan}
            onChange={(e) => {
              setTingkatan(e.target.value);
              setKelas('');
            }}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="">Semua Tingkatan</option>
            <option value="MENENGAH_ATAS">Menengah Atas (Tingkatan 4 &amp; 5)</option>
            <option value="MENENGAH_RENDAH">Menengah Rendah (Peralihan, T1–T3)</option>
            {(report?.tingkatanList || []).map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-bold text-slate-700">KELAS</label>
          <select
            value={kelas}
            onChange={(e) => setKelas(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="">Semua Kelas</option>
            {(report?.classes || []).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Sub-Navigasi Laporan */}
      <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
        {(
          [
            ['keseluruhan', 'Laporan Keseluruhan Murid'],
            ['subjek', 'Pencapaian Mata Pelajaran'],
            ['gred', 'Analisis Gred'],
            ['kelas', 'Senarai Mengikut Kelas'],
          ] as Array<[ReportSubTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              subTab === id ? 'bg-white text-[#0F2957] shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex items-center justify-center rounded-lg border border-slate-200 bg-white py-14">
          <Loader2 className="h-6 w-6 animate-spin text-blue-700" />
        </div>
      ) : (
        report && (
          <>
            {subTab === 'keseluruhan' && (
              <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-600">
                      <th className="px-4 py-3">Nama Murid</th>
                      <th className="px-4 py-3">E-mel DELIMa</th>
                      <th className="px-4 py-3">Kelas</th>
                      <th className="px-4 py-3 text-center">Ked. Kelas</th>
                      <th className="px-4 py-3 text-center">Ked. Tingkatan</th>
                      <th className="px-4 py-3 text-center">Hari Tidak Hadir</th>
                      <th className="px-4 py-3 text-center">Lulus</th>
                      <th className="px-4 py-3 text-center">Gagal</th>
                      <th className="px-4 py-3 text-right">Purata %</th>
                      <th className="px-4 py-3 text-right">GP</th>
                      <th className="px-4 py-3">Pecahan Gred</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {report.studentSummaries.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-medium text-slate-900">{s.nama}</td>
                        <td className="font-mono-tabular px-4 py-3 text-xs text-slate-600">
                          {s.emelDelima || '—'}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {s.kelas}
                          {s.kelasTahunDepan && (
                            <span className="block text-[11px] font-medium text-blue-700">
                              Tahun Depan: {s.kelasTahunDepan}
                            </span>
                          )}
                        </td>
                        <td className="font-mono-tabular px-4 py-3 text-center font-semibold text-[#0F2957]">
                          {s.kedudukanKelas || '—'}
                        </td>
                        <td className="font-mono-tabular px-4 py-3 text-center font-semibold text-[#0F2957]">
                          {s.kedudukanTingkatan || '—'}
                        </td>
                        <td className="font-mono-tabular px-4 py-3 text-center text-slate-700">
                          {s.jumlahHariTidakHadir ?? '—'}
                        </td>
                        <td className="font-mono-tabular px-4 py-3 text-center font-semibold text-emerald-700">
                          {s.bilanganLulus}
                        </td>
                        <td className="font-mono-tabular px-4 py-3 text-center font-semibold text-rose-700">
                          {s.bilanganGagal}
                        </td>
                        <td className="font-mono-tabular px-4 py-3 text-right font-semibold">
                          {s.adaKeputusan ? `${s.purataMarkah.toFixed(2)}%` : '—'}
                        </td>
                        <td className="font-mono-tabular px-4 py-3 text-right">
                          {s.adaKeputusan ? s.gredPurata.toFixed(2) : '—'}
                        </td>
                        <td className="font-mono-tabular px-4 py-3 text-xs text-slate-600">
                          {s.ringkasanGred}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {subTab === 'subjek' && (
              <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-600">
                      <th className="px-4 py-3">Kod</th>
                      <th className="px-4 py-3">Mata Pelajaran</th>
                      <th className="px-4 py-3 text-center">Calon</th>
                      <th className="px-4 py-3 text-center">Lulus</th>
                      <th className="px-4 py-3 text-center">Gagal</th>
                      <th className="px-4 py-3 text-right">Peratus Lulus</th>
                      <th className="px-4 py-3 text-right">Purata Markah</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap">Gred Purata (GPMP)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {report.subjectPerformance.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                          Tiada data mata pelajaran bagi pilihan peperiksaan ini.
                        </td>
                      </tr>
                    ) : (
                      report.subjectPerformance.map((sp) => (
                        <tr key={sp.kod} className="hover:bg-slate-50/70">
                          <td className="font-mono-tabular px-4 py-3 text-xs font-semibold text-slate-500">
                            {sp.kod}
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-900">{sp.nama}</td>
                          <td className="font-mono-tabular px-4 py-3 text-center">{sp.calon}</td>
                          <td className="font-mono-tabular px-4 py-3 text-center text-emerald-700 font-semibold">
                            {sp.lulus}
                          </td>
                          <td className="font-mono-tabular px-4 py-3 text-center text-rose-700 font-semibold">
                            {sp.gagal}
                          </td>
                          <td className="font-mono-tabular px-4 py-3 text-right font-semibold">
                            {sp.peratusLulus.toFixed(1)}%
                          </td>
                          <td className="font-mono-tabular px-4 py-3 text-right">
                            {sp.purataMarkah.toFixed(2)}%
                          </td>
                          <td className="font-mono-tabular px-4 py-3 text-right font-bold text-[#0F2957]">
                            {(sp.gredPurata ?? 0).toFixed(2)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {subTab === 'gred' && (
              <div className="space-y-5">
                {/* Bar Pilihan Paparan Analisis Gred */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3">
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ['semua', 'Semua Paparan Analisis'],
                        ['tahap', 'Menengah Atas & Rendah'],
                        ['tingkatan', 'Mengikut Tingkatan'],
                        ['subjek', 'Mengikut Mata Pelajaran'],
                      ] as Array<[GradeViewSection, string]>
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setGradeSection(id)}
                        className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                          gradeSection === id
                            ? 'bg-[#0F2957] text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <span className="font-mono-tabular text-xs font-semibold text-slate-500 whitespace-nowrap">
                    {exam} · {tahun}
                  </span>
                </div>

                {/* 1. Paparan Terasing Menengah Atas & Menengah Rendah */}
                {(gradeSection === 'semua' || gradeSection === 'tahap') &&
                  report.gradeAnalysisByTier && (
                    <section className="space-y-3">
                      <div>
                        <h3 className="text-sm font-bold text-[#0F2957]">
                          Analisis Gred Mengikut Tahap (Menengah Atas &amp; Menengah Rendah)
                        </h3>
                        <p className="text-xs text-slate-500">
                          Skala gred Menengah Atas (A+ hingga G) dan Menengah Rendah (A hingga F) dipaparkan secara berasingan.
                        </p>
                      </div>
                      <div
                        className={`grid grid-cols-1 gap-5 ${
                          showUpperTierCard && showLowerTierCard ? 'lg:grid-cols-2' : ''
                        }`}
                      >
                        {showUpperTierCard && (
                          <TierGradeCard summary={report.gradeAnalysisByTier.menengahAtas} />
                        )}
                        {showLowerTierCard && (
                          <TierGradeCard summary={report.gradeAnalysisByTier.menengahRendah} />
                        )}
                      </div>
                    </section>
                  )}

                {/* 2. Analisis Gred Mengikut Tingkatan */}
                {(gradeSection === 'semua' || gradeSection === 'tingkatan') && (
                  <section className="space-y-4">
                    <div>
                      <h3 className="text-sm font-bold text-[#0F2957]">
                        Analisis Gred Mengikut Tingkatan
                      </h3>
                      <p className="text-xs text-slate-500">
                        Pecahan bilangan gred, peratus lulus dan gred purata bagi setiap tingkatan mengikut skala gred masing-masing.
                      </p>
                    </div>

                    {formsUpper.length === 0 && formsLower.length === 0 ? (
                      <div className="rounded-lg border border-slate-200 bg-white px-4 py-10 text-center text-sm text-slate-500">
                        Tiada rekod keputusan ditemui mengikut tingkatan bagi pilihan ini.
                      </div>
                    ) : (
                      <div className="space-y-4">
                        <FormGradeTable
                          title="Tingkatan Menengah Atas (Tingkatan 4 & 5)"
                          subtitle="Menggunakan skala gred SPM (A+ hingga G)"
                          rows={formsUpper}
                          onSelectFormSubject={(formName) => {
                            setSubjectScope(formName);
                            setGradeSection('subjek');
                          }}
                        />
                        <FormGradeTable
                          title="Tingkatan Menengah Rendah (Peralihan, Tingkatan 1, 2 & 3)"
                          subtitle="Menggunakan skala gred Menengah Rendah (A hingga F)"
                          rows={formsLower}
                          onSelectFormSubject={(formName) => {
                            setSubjectScope(formName);
                            setGradeSection('subjek');
                          }}
                        />
                      </div>
                    )}
                  </section>
                )}

                {/* 3. Analisis Gred Mengikut Mata Pelajaran (Subjek) */}
                {(gradeSection === 'semua' || gradeSection === 'subjek') && (
                  <section className="space-y-4">
                    <div className="flex flex-col justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:flex-row sm:items-center">
                      <div>
                        <h3 className="text-sm font-bold text-[#0F2957]">
                          Analisis Gred Mengikut Mata Pelajaran (Subjek)
                        </h3>
                        <p className="text-xs text-slate-500">
                          Bilangan calon memperoleh setiap gred, peratus lulus dan GPMP bagi setiap mata pelajaran.
                        </p>
                      </div>
                      <div className="sm:w-64 shrink-0">
                        <select
                          aria-label="Tapis analisis gred subjek mengikut tahap atau tingkatan"
                          value={subjectScope}
                          onChange={(e) => setSubjectScope(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
                        >
                          <option value="ALL_TIERS">Semua Tahap (Asing Atas &amp; Rendah)</option>
                          <option value="MENENGAH_ATAS">Menengah Atas Sahaja (T4 &amp; T5)</option>
                          <option value="MENENGAH_RENDAH">Menengah Rendah Sahaja (P, T1–T3)</option>
                          {(report.subjectGradeByForm || []).map((fg) => (
                            <option key={fg.tingkatan} value={fg.tingkatan}>
                              {fg.tingkatan} Sahaja
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {selectedFormSubjectGroup ? (
                      <SubjectGradeMatrixTable
                        title={`Analisis Gred Subjek — ${selectedFormSubjectGroup.tingkatan}`}
                        subtitle={
                          selectedFormSubjectGroup.tier === 'MENENGAH_RENDAH'
                            ? 'Skala Gred Menengah Rendah (A hingga F)'
                            : 'Skala Gred Menengah Atas (A+ hingga G)'
                        }
                        rows={selectedFormSubjectGroup.subjects}
                        gradeKeysOverride={selectedFormSubjectGroup.gradeKeys}
                      />
                    ) : (
                      <div className="space-y-4">
                        {(subjectScope === 'ALL_TIERS' || subjectScope === 'MENENGAH_ATAS') && (
                          <SubjectGradeMatrixTable
                            title="Analisis Gred Subjek — Menengah Atas (Tingkatan 4 & 5)"
                            subtitle="Skala Gred A+ hingga G serta Gred Purata Mata Pelajaran (GPMP)"
                            rows={report.gradeAnalysisBySubject?.menengahAtas || []}
                          />
                        )}
                        {(subjectScope === 'ALL_TIERS' || subjectScope === 'MENENGAH_RENDAH') && (
                          <SubjectGradeMatrixTable
                            title="Analisis Gred Subjek — Menengah Rendah (Peralihan, Tingkatan 1, 2 & 3)"
                            subtitle="Skala Gred A hingga F serta Gred Purata Mata Pelajaran (GPMP)"
                            rows={report.gradeAnalysisBySubject?.menengahRendah || []}
                          />
                        )}
                        {(report.gradeAnalysisBySubject?.menengahAtas.length || 0) === 0 &&
                          (report.gradeAnalysisBySubject?.menengahRendah.length || 0) === 0 && (
                            <div className="rounded-lg border border-slate-200 bg-white px-4 py-10 text-center text-sm text-slate-500">
                              Tiada data gred mata pelajaran bagi pilihan tahun, peperiksaan dan penapis semasa.
                            </div>
                          )}
                      </div>
                    )}
                  </section>
                )}
              </div>
            )}

            {subTab === 'kelas' && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {report.classes.map((cls) => {
                  const classMembers = report.studentSummaries.filter((s) => s.kelas === cls);
                  if (classMembers.length === 0) return null;
                  return (
                    <div key={cls} className="rounded-lg border border-slate-200 bg-white p-4">
                      <div className="flex items-baseline justify-between border-b border-slate-200 pb-2.5">
                        <h3 className="text-sm font-bold text-[#0F2957]">{cls}</h3>
                        <span className="font-mono-tabular text-xs text-slate-500">
                          {classMembers.length} murid
                        </span>
                      </div>
                      <ul className="mt-3 divide-y divide-slate-100 text-sm">
                        {classMembers.map((m) => (
                          <li key={m.id} className="flex items-center justify-between py-2">
                            <span className="truncate pr-3 font-medium text-slate-800">{m.nama}</span>
                            <span className="font-mono-tabular shrink-0 text-xs font-semibold text-slate-600">
                              {m.adaKeputusan ? `${m.purataMarkah.toFixed(1)}%` : 'Tiada rekod'}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )
      )}
    </div>
  );
};
