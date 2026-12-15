import React, { useState } from 'react';
import { Search, AlertCircle, Loader2, ShieldCheck, FileText, Printer } from 'lucide-react';
import type { PublicPortalConfig, SampleTestRecord, StudentSlipResponse } from '../types';
import { SlipView } from './SlipView';

interface ParentPortalProps {
  config: PublicPortalConfig;
}

const FALLBACK_TEST_RECORDS: SampleTestRecord[] = [
  { ic: '090722080754', tahun: '2026', exam: 'PERCUBAAN SPM', label: '5 STEM · Percubaan SPM 2026' },
  { ic: '099902080202', tahun: '2026', exam: 'PERCUBAAN SPM', label: '5 AK 1 · Percubaan SPM 2026' },
  { ic: '099906080606', tahun: '2026', exam: 'PATSA', label: '5 PVMA · PATSA 2026' },
  { ic: '119909080909', tahun: '2026', exam: 'UASA', label: '3 BESTARI · UASA 2026' },
  { ic: '129910081010', tahun: '2026', exam: 'UASA', label: '2 AMANAH · UASA 2026' },
  { ic: '139911081111', tahun: '2026', exam: 'UPSA', label: 'PERALIHAN 1 · UPSA 2026' },
];

export const ParentPortal: React.FC<ParentPortalProps> = ({ config }) => {
  const [tahun, setTahun] = useState<string>(config.senaraiTahun[0] || '2026');
  const [jenisPeperiksaan, setJenisPeperiksaan] = useState<string>(
    config.senaraiPeperiksaan.find((e) => e.kod === 'PERCUBAAN SPM')?.kod ||
      config.senaraiPeperiksaan[0]?.kod ||
      'UPSA'
  );
  const [noIc, setNoIc] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [slip, setSlip] = useState<StudentSlipResponse | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const cleanIc = noIc.replace(/[\s-]/g, '').trim();
    if (!tahun) {
      setErrorMsg('Sila pilih tahun peperiksaan.');
      return;
    }
    if (!jenisPeperiksaan) {
      setErrorMsg('Sila pilih jenis peperiksaan atau ujian.');
      return;
    }
    if (!/^\d{12}$/.test(cleanIc)) {
      setErrorMsg(
        'Format nombor kad pengenalan tidak sah. Sila masukkan 12 digit angka tanpa sengkang (contoh: 090722080754).'
      );
      return;
    }

    setLoading(true);
    try {
      const response = await fetch('/api/public/semak', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tahun, jenisPeperiksaan, noIc: cleanIc }),
      });
      const data = await response.json();
      if (!response.ok) {
        setErrorMsg(
          data.error ||
            'Rekod keputusan tidak dijumpai. Sila pastikan tahun, jenis peperiksaan dan nombor IC adalah tepat.'
        );
        return;
      }
      setSlip(data as StudentSlipResponse);
    } catch {
      setErrorMsg('Ralat sambungan pelayan. Sila cuba sebentar lagi.');
    } finally {
      setLoading(false);
    }
  };

  const sampleRecords =
    config.sampleTestRecords !== undefined ? config.sampleTestRecords : FALLBACK_TEST_RECORDS;

  const applySample = (sample: SampleTestRecord) => {
    setTahun(sample.tahun);
    setJenisPeperiksaan(sample.exam);
    setNoIc(sample.ic);
    setErrorMsg('');
  };

  if (slip) {
    return (
      <div className="px-4 py-8 sm:px-6 lg:py-10 print:p-0">
        <SlipView slip={slip} onBack={() => setSlip(null)} />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:py-12">
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12 lg:gap-12">
        {/* Lajur Kiri: Pengenalan Rasmi & Maklumat Sekolah */}
        <section className="lg:col-span-5 lg:pt-4">
          <div className="flex items-center gap-4">
            <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white p-2 shadow-xs">
              <img
                src={config.logoUrl}
                alt={`Logo ${config.namaSekolah}`}
                referrerPolicy="no-referrer"
                className="h-full w-full object-contain"
              />
            </div>
            <div>
              <p className="text-xs font-bold tracking-wider text-blue-700">
                PORTAL RASMI IBU BAPA &amp; PENJAGA
              </p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#0F2957] sm:text-3xl text-balance">
                SEMAKAN SLIP KEPUTUSAN
              </h1>
              <p className="mt-1 text-sm font-semibold text-slate-600">{config.namaSekolah}</p>
            </div>
          </div>

          <p className="mt-6 text-base leading-relaxed text-slate-600">
            Semak dan muat turun slip keputusan ujian serta peperiksaan rasmi murid secara dalam talian
            bermula sesi akademik 2026 dan tahun seterusnya menggunakan nombor kad pengenalan murid.
          </p>

          <div className="mt-8 space-y-4 border-t border-slate-200 pt-6">
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Privasi Maklumat Murid</h2>
                <p className="mt-0.5 text-sm text-slate-600">
                  Carian hanya memaparkan rekod padanan tepat dan nombor kad pengenalan ditopengkan secara
                  automatik pada paparan slip.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <FileText className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Slip Mengikut Pakej Subjek</h2>
                <p className="mt-0.5 text-sm text-slate-600">
                  Hanya mata pelajaran yang diambil oleh murid mengikut aliran dan pakej kelas akan
                  dipaparkan.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Printer className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Cetakan A4 &amp; Fail PDF</h2>
                <p className="mt-0.5 text-sm text-slate-600">
                  Sedia untuk dicetak terus atas kertas A4 atau dimuat turun sebagai fail PDF rasmi.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Lajur Kanan: Kad Input Semakan Berwarna Putih */}
        <section className="lg:col-span-7">
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
            <div className="border-b border-slate-200 pb-4">
              <h2 className="text-lg font-bold text-[#0F2957]">Borang Semakan Keputusan Murid</h2>
              <p className="mt-1 text-sm text-slate-500">
                Lengkapkan maklumat tahun, jenis peperiksaan dan nombor kad pengenalan murid.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="mt-6 space-y-5" noValidate>
              <div>
                <label htmlFor="tahun-select" className="block text-xs font-bold tracking-wide text-slate-700">
                  TAHUN
                </label>
                <p className="mt-0.5 text-xs text-slate-500">Sila pilih tahun sesi akademik</p>
                <select
                  id="tahun-select"
                  value={tahun}
                  onChange={(e) => setTahun(e.target.value)}
                  className="font-mono-tabular mt-2 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-3 text-sm font-medium text-slate-900 transition-colors focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
                >
                  {config.senaraiTahun.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="exam-select" className="block text-xs font-bold tracking-wide text-slate-700">
                  JENIS PEPERIKSAAN / UJIAN
                </label>
                <p className="mt-0.5 text-xs text-slate-500">Sila pilih jenis peperiksaan atau ujian</p>
                <select
                  id="exam-select"
                  value={jenisPeperiksaan}
                  onChange={(e) => setJenisPeperiksaan(e.target.value)}
                  className="mt-2 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-3 text-sm font-medium text-slate-900 transition-colors focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
                >
                  {config.senaraiPeperiksaan.map((exam) => (
                    <option key={exam.kod} value={exam.kod}>
                      {exam.nama.toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="ic-input" className="block text-xs font-bold tracking-wide text-slate-700">
                  NO. KAD PENGENALAN (IC) MURID
                </label>
                <p className="mt-0.5 text-xs text-slate-500">
                  Sila masukkan nombor kad pengenalan murid tanpa sengkang (Contoh: 090722080754)
                </p>
                <input
                  id="ic-input"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={14}
                  value={noIc}
                  onChange={(e) => {
                    setNoIc(e.target.value);
                    if (errorMsg) setErrorMsg('');
                  }}
                  placeholder="Contoh: 090722080754"
                  className="font-mono-tabular mt-2 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-3 text-base font-medium text-slate-900 placeholder:font-sans placeholder:text-slate-400 transition-colors focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
                />
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="flex w-full items-center justify-center gap-2.5 rounded-lg bg-blue-700 px-6 py-3.5 text-sm font-bold tracking-wide text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    SEDANG MENYEMAK REKOD...
                  </>
                ) : (
                  <>
                    <Search className="h-4 w-4" />
                    SEMAK KEPUTUSAN
                  </>
                )}
              </button>
            </form>

            {/* Panduan Pantas Rekod Data Ujian untuk Pengujian */}
            <div id="panduan-ujian" className="mt-6 border-t border-slate-200 pt-5">
              <p className="text-xs font-semibold text-slate-700">
                Pantas Uji Sistem (Data Ujian Sahaja)
              </p>
              {sampleRecords.length === 0 ? (
                <p className="mt-1 text-xs text-slate-500">
                  Tiada rekod data ujian (dummy) aktif pada masa ini. Pentadbir boleh memulihkan rekod data ujian melalui Panel Pentadbir &rarr; Pengurusan Murid.
                </p>
              ) : (
                <>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Klik mana-mana contoh rekod ujian di bawah untuk mengisi borang secara automatik, kemudian tekan SEMAK KEPUTUSAN:
                  </p>
                  <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {sampleRecords.map((sample) => {
                      const isSelected =
                        noIc.replace(/[\s-]/g, '').trim() === sample.ic &&
                        jenisPeperiksaan.toUpperCase() === sample.exam.toUpperCase() &&
                        tahun === sample.tahun;
                      return (
                        <button
                          key={`${sample.ic}-${sample.exam}`}
                          type="button"
                          onClick={() => applySample(sample)}
                          className={`flex items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                            isSelected
                              ? 'border-blue-600 bg-blue-50 text-blue-900'
                              : 'border-slate-200 bg-slate-50 hover:border-blue-300 hover:bg-blue-50/60'
                          }`}
                        >
                          <span className="truncate font-medium text-slate-700">{sample.label}</span>
                          <span className="font-mono-tabular ml-2 shrink-0 font-semibold text-blue-700">
                            {sample.ic}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
