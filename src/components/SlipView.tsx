import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Download,
  Printer,
  CheckCircle2,
  XCircle,
  MinusCircle,
  Info,
  X,
} from 'lucide-react';
import type { StudentSlipResponse } from '../types';
import { generateResultSlipPdf } from '../utils/pdfSlipGenerator';

interface SlipViewProps {
  slip: StudentSlipResponse;
  onBack: () => void;
  backLabel?: string;
}

export const SlipView: React.FC<SlipViewProps> = ({
  slip,
  onBack,
  backLabel = 'KEMBALI KE HALAMAN UTAMA',
}) => {
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [printingFallback, setPrintingFallback] = useState(false);
  const [printNotice, setPrintNotice] = useState('');
  const printTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (printTimerRef.current !== null) {
        window.clearTimeout(printTimerRef.current);
      }
    };
  }, []);

  const handleDownloadPdf = async () => {
    setDownloadingPdf(true);
    try {
      await generateResultSlipPdf(slip);
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handlePrint = () => {
    setPrintNotice('');
    if (printTimerRef.current !== null) {
      window.clearTimeout(printTimerRef.current);
      printTimerRef.current = null;
    }

    let printDialogOpened = false;
    const onBeforePrint = () => {
      printDialogOpened = true;
    };
    window.addEventListener('beforeprint', onBeforePrint);

    const startTime = Date.now();
    try {
      window.print();
    } catch {
      printDialogOpened = false;
    }
    const elapsed = Date.now() - startTime;

    printTimerRef.current = window.setTimeout(async () => {
      window.removeEventListener('beforeprint', onBeforePrint);
      printTimerRef.current = null;

      // Jika browser / iframe pratonton menyekat window.print(), jana PDF sedia cetak secara automatik
      if (!printDialogOpened && elapsed < 250) {
        setPrintingFallback(true);
        try {
          await generateResultSlipPdf(slip, { autoPrint: true });
          setPrintNotice(
            'Dialog cetakan terus disekat oleh mod pratonton terbenam. Fail PDF slip keputusan (1 muka surat A4 sedia cetak) telah dimuat turun secara automatik — sila buka fail PDF tersebut untuk mencetak.'
          );
        } catch {
          setPrintNotice(
            'Cetakan terus tidak disokong dalam tetingkap ini. Sila klik butang MUAT TURUN PDF untuk mencetak slip keputusan.'
          );
        } finally {
          setPrintingFallback(false);
        }
      }
    }, 300);
  };

  const { maklumatMurid: m, keputusan, rumusan, tetapanSekolah } = slip;
  const formattedDate = new Date(slip.tarikhJana).toLocaleDateString('ms-MY', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className="mx-auto max-w-4xl print:max-w-none">
      {/* Bar Tindakan Atas untuk skrin mudah alih / desktop */}
      <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="h-4 w-4" />
          {backLabel}
        </button>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handlePrint}
            disabled={printingFallback}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 whitespace-nowrap shrink-0"
          >
            <Printer className="h-4 w-4 text-slate-700" />
            {printingFallback ? 'MENYEDIAKAN CETAKAN...' : 'CETAK SLIP KEPUTUSAN'}
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={downloadingPdf}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            {downloadingPdf ? 'MENJANA PDF...' : 'MUAT TURUN PDF'}
          </button>
        </div>
      </div>

      {printNotice && (
        <div
          role="status"
          className="no-print mb-4 flex items-start justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-900"
        >
          <div className="flex items-start gap-2.5">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
            <span>{printNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setPrintNotice('')}
            aria-label="Tutup makluman cetakan"
            className="rounded p-0.5 text-blue-700 hover:bg-blue-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Dokumen Slip Keputusan A4 */}
      <article className="print-slip-container rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10">
        {/* Kepala Surat Rasmi Sekolah */}
        <header className="border-b-2 border-[#0F2957] pb-6 text-center print:pb-3">
          <div className="mx-auto mb-3 flex h-20 w-20 items-center justify-center print:mb-1.5 print:h-14 print:w-14">
            <img
              src={tetapanSekolah.logoUrl}
              alt={`Logo ${tetapanSekolah.namaSekolah}`}
              referrerPolicy="no-referrer"
              className="h-20 w-20 object-contain print:h-14 print:w-14"
            />
          </div>
          <p className="text-xs font-semibold tracking-wider text-blue-700 print:text-[10px]">
            PORTAL RASMI IBU BAPA &amp; PENJAGA
          </p>
          <h1 className="mt-1 text-xl font-bold tracking-tight text-[#0F2957] sm:text-2xl print:mt-0.5 print:text-lg">
            {tetapanSekolah.namaSekolah}
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 print:text-[10px]">{tetapanSekolah.alamatSekolah}</p>
          <div className="mt-4 inline-block border-t border-slate-200 pt-3 print:mt-2 print:pt-2">
            <h2 className="text-base font-bold text-slate-900 sm:text-lg print:text-sm">
              SLIP KEPUTUSAN PEPERIKSAAN / UJIAN MURID
            </h2>
          </div>
        </header>

        {/* Bahagian A: Maklumat Murid */}
        <section className="print-break-avoid mt-6 print:mt-3.5" aria-labelledby="bhg-a">
          <h3 id="bhg-a" className="mb-3 text-xs font-bold tracking-wider text-[#0F2957] print:mb-1.5 print:text-[11px]">
            BAHAGIAN A · MAKLUMAT MURID
          </h3>
          <div className="grid grid-cols-1 gap-x-8 gap-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-sm sm:grid-cols-2 print:grid-cols-2 print:gap-x-6 print:gap-y-1.5 print:p-3 print:text-xs">
            <div>
              <span className="block text-xs font-medium text-slate-500 print:text-[10px]">Nama Murid</span>
              <span className="mt-0.5 block font-semibold text-slate-900">{m.nama}</span>
            </div>
            <div>
              <span className="block text-xs font-medium text-slate-500 print:text-[10px]">No. Kad Pengenalan</span>
              <span className="font-mono-tabular mt-0.5 block font-semibold text-slate-900">
                {m.noIcBertopeng}
              </span>
            </div>
            <div>
              <span className="block text-xs font-medium text-slate-500 print:text-[10px]">Tingkatan &amp; Kelas</span>
              <span className="mt-0.5 block font-semibold text-slate-900">
                {m.tingkatan} · {m.kelas}
              </span>
            </div>
            <div>
              <span className="block text-xs font-medium text-slate-500 print:text-[10px]">Kelas Tahun Depan</span>
              <span className="mt-0.5 block font-semibold text-[#0F2957]">
                {m.kelasTahunDepan || '—'}
              </span>
            </div>
            <div>
              <span className="block text-xs font-medium text-slate-500 print:text-[10px]">Peperiksaan &amp; Tahun</span>
              <span className="mt-0.5 block font-semibold text-slate-900">
                {m.namaPeperiksaan} ({m.tahunPeperiksaan})
              </span>
            </div>
            <div>
              <span className="block text-xs font-medium text-slate-500 print:text-[10px]">E-mel DELIMa</span>
              <span className="font-mono-tabular mt-0.5 block font-medium text-slate-800">
                {m.emelDelima || '—'}
              </span>
            </div>
            <div>
              <span className="block text-xs font-medium text-slate-500 print:text-[10px]">Kedudukan Dalam Kelas</span>
              <span className="font-mono-tabular mt-0.5 block font-semibold text-[#0F2957]">
                {m.kedudukanKelas || '—'}
              </span>
            </div>
            <div>
              <span className="block text-xs font-medium text-slate-500 print:text-[10px]">
                Kedudukan Dalam Tingkatan
              </span>
              <span className="font-mono-tabular mt-0.5 block font-semibold text-[#0F2957]">
                {m.kedudukanTingkatan || '—'}
              </span>
            </div>
            <div>
              <span className="block text-xs font-medium text-slate-500 print:text-[10px]">Rekod Kehadiran</span>
              <span className="font-mono-tabular mt-0.5 block font-medium text-slate-800">
                {m.kehadiran || '—'}
              </span>
            </div>
            <div>
              <span className="block text-xs font-medium text-slate-500 print:text-[10px]">
                Jumlah Hari Tidak Hadir
              </span>
              <span className="font-mono-tabular mt-0.5 block font-semibold text-slate-900">
                {m.jumlahHariTidakHadir !== undefined && m.jumlahHariTidakHadir !== ''
                  ? /^\d+$/.test(m.jumlahHariTidakHadir.trim())
                    ? `${m.jumlahHariTidakHadir.trim()} hari`
                    : m.jumlahHariTidakHadir
                  : '—'}
              </span>
            </div>
            {m.guruKelas && (
              <div>
                <span className="block text-xs font-medium text-slate-500 print:text-[10px]">Guru Kelas</span>
                <span className="mt-0.5 block font-medium text-slate-800">{m.guruKelas}</span>
              </div>
            )}
          </div>
        </section>

        {/* Bahagian B: Keputusan Peperiksaan */}
        <section className="mt-7 print:mt-3.5" aria-labelledby="bhg-b">
          <div className="mb-3 flex items-baseline justify-between print:mb-1.5">
            <h3 id="bhg-b" className="text-xs font-bold tracking-wider text-[#0F2957] print:text-[11px]">
              BAHAGIAN B · KEPUTUSAN PEPERIKSAAN
            </h3>
            <span className="text-xs text-slate-500 print:text-[11px]">
              {rumusan.jumlahSubjek} mata pelajaran didaftarkan
            </span>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full border-collapse text-left text-sm print:text-xs">
              <thead>
                <tr className="bg-[#0F2957] text-white">
                  <th className="w-14 px-3 py-3 text-center text-xs font-semibold print:py-1.5 print:text-[11px]">Bil.</th>
                  <th className="px-4 py-3 text-xs font-semibold print:py-1.5 print:text-[11px]">Mata Pelajaran</th>
                  <th className="w-24 px-4 py-3 text-center text-xs font-semibold print:py-1.5 print:text-[11px]">Markah</th>
                  <th className="w-24 px-4 py-3 text-center text-xs font-semibold print:py-1.5 print:text-[11px]">Gred</th>
                  <th className="w-32 px-4 py-3 text-left text-xs font-semibold print:py-1.5 print:text-[11px]">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {keputusan.map((row) => (
                  <tr key={row.kod} className="hover:bg-slate-50/70">
                    <td className="font-mono-tabular px-3 py-3 text-center text-slate-500 print:py-1.5">
                      {row.bil}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900 print:py-1.5">{row.mataPelajaran}</td>
                    <td className="font-mono-tabular px-4 py-3 text-center font-semibold text-slate-900 print:py-1.5">
                      {row.markah}
                    </td>
                    <td className="font-mono-tabular px-4 py-3 text-center font-bold text-[#0F2957] print:py-1.5">
                      {row.gred}
                    </td>
                    <td className="px-4 py-3 text-xs font-medium print:py-1.5">
                      {row.markah === 'TH' ? (
                        <span className="inline-flex items-center gap-1.5 text-amber-700">
                          <MinusCircle className="h-3.5 w-3.5" />
                          Tidak Hadir
                        </span>
                      ) : row.lulus ? (
                        <span className="inline-flex items-center gap-1.5 text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Lulus
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-rose-700">
                          <XCircle className="h-3.5 w-3.5" />
                          Gagal
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Bahagian C: Rumusan Keputusan */}
        <section className="print-break-avoid mt-7 print:mt-3.5" aria-labelledby="bhg-c">
          <h3 id="bhg-c" className="mb-3 text-xs font-bold tracking-wider text-[#0F2957] print:mb-1.5 print:text-[11px]">
            BAHAGIAN C · RUMUSAN KEPUTUSAN
          </h3>
          <div className="grid grid-cols-2 gap-4 rounded-lg border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-4 print:grid-cols-4 print:gap-3 print:p-2.5">
            <div>
              <span className="block text-xs text-slate-500 print:text-[10px]">Jumlah Mata Pelajaran</span>
              <span className="font-mono-tabular mt-1 block text-xl font-bold text-slate-900 print:mt-0.5 print:text-base">
                {rumusan.jumlahSubjek}
              </span>
            </div>
            <div>
              <span className="block text-xs text-slate-500 print:text-[10px]">Bilangan Lulus</span>
              <span className="font-mono-tabular mt-1 block text-xl font-bold text-emerald-700 print:mt-0.5 print:text-base">
                {rumusan.bilanganLulus}
              </span>
            </div>
            <div>
              <span className="block text-xs text-slate-500 print:text-[10px]">Bilangan Gagal</span>
              <span className="font-mono-tabular mt-1 block text-xl font-bold text-rose-700 print:mt-0.5 print:text-base">
                {rumusan.bilanganGagal}
              </span>
            </div>
            <div>
              <span className="block text-xs text-slate-500 print:text-[10px]">Purata Markah</span>
              <span className="font-mono-tabular mt-1 block text-xl font-bold text-[#0F2957] print:mt-0.5 print:text-base">
                {rumusan.purataMarkah.toFixed(2)}%
              </span>
            </div>
          </div>

          <div className="mt-4 space-y-2 border-t border-slate-200 pt-4 text-sm print:mt-2.5 print:space-y-1 print:pt-2.5 print:text-xs">
            <div className="flex flex-wrap gap-x-6 gap-y-1 text-slate-700">
              <span>
                <strong className="font-semibold text-slate-900">Gred Purata:</strong>{' '}
                <span className="font-mono-tabular">{rumusan.gredPurata.toFixed(2)}</span>
              </span>
              <span>
                <strong className="font-semibold text-slate-900">Pecahan Gred:</strong>{' '}
                <span className="font-mono-tabular">{rumusan.ringkasanGred}</span>
              </span>
            </div>
            <p className="text-slate-800">
              <strong className="font-semibold text-slate-900">Ringkasan Pencapaian:</strong>{' '}
              {rumusan.ringkasanPencapaian}
            </p>
            {m.ulasanGuru && (
              <p className="text-slate-700">
                <strong className="font-semibold text-slate-900">Ulasan Guru Kelas:</strong>{' '}
                {m.ulasanGuru}
              </p>
            )}
          </div>
        </section>

        {/* Bahagian D: Butang Tindakan (bawah slip) */}
        <section className="no-print mt-8 flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 pt-6">
          <button
            type="button"
            onClick={onBack}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            {backLabel}
          </button>
          <button
            type="button"
            onClick={handlePrint}
            disabled={printingFallback}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Printer className="h-4 w-4" />
            {printingFallback ? 'MENYEDIAKAN CETAKAN...' : 'CETAK SLIP KEPUTUSAN'}
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={downloadingPdf}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            {downloadingPdf ? 'MENJANA PDF...' : 'MUAT TURUN PDF'}
          </button>
        </section>

        {/* Pengesahan Cetakan */}
        <footer className="mt-8 border-t border-slate-200 pt-4 text-xs text-slate-500 print:mt-4 print:pt-2.5 print:text-[10px]">
          <div className="flex flex-col justify-between gap-2 sm:flex-row print:flex-row">
            <span>Tarikh semakan: {formattedDate}</span>
            <span>Cetakan komputer · Sah untuk rujukan rasmi ibu bapa dan penjaga</span>
          </div>
        </footer>
      </article>
    </div>
  );
};
