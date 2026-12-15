import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { PublicPortalConfig } from './types';
import { ParentPortal } from './components/ParentPortal';
import { AdminPanel } from './components/admin/AdminPanel';

type PortalView = 'semakan' | 'pentadbir';

const DEFAULT_CONFIG: PublicPortalConfig = {
  namaSekolah: 'SMK TASEK DAMAI, IPOH, PERAK',
  alamatSekolah: '30010 Ipoh, Perak Darul Ridzuan',
  logoUrl: '/assets/aistudio/indeSMKTD_without_background_469b5a8a.png',
  senaraiTahun: ['2026', '2027', '2028'],
  senaraiPeperiksaan: [
    { kod: 'UPSA', nama: 'Ujian Pertengahan Tahun Sesi Akademik (UPSA)', aktif: true },
    { kod: 'PPTSA', nama: 'Peperiksaan Pertengahan Tahun Sesi Akademik (PPTSA)', aktif: true },
    { kod: 'PERCUBAAN SPM', nama: 'Peperiksaan Percubaan SPM', aktif: true },
    { kod: 'UASA', nama: 'Ujian Akhir Sesi Akademik (UASA)', aktif: true },
    { kod: 'PATSA', nama: 'Peperiksaan Akhir Tahun Sesi Akademik (PATSA)', aktif: true },
  ],
};

export default function App() {
  const [view, setView] = useState<PortalView>('semakan');
  const [config, setConfig] = useState<PublicPortalConfig>(DEFAULT_CONFIG);
  const [loadingConfig, setLoadingConfig] = useState(true);

  const loadConfig = useCallback(() => {
    fetch('/api/public/config')
      .then((res) => (res.ok ? res.json() : DEFAULT_CONFIG))
      .then((data: PublicPortalConfig) => {
        if (data && data.namaSekolah) {
          setConfig(data);
        }
      })
      .catch(() => {})
      .finally(() => setLoadingConfig(false));
  }, []);

  useEffect(() => {
    if (view === 'semakan') {
      loadConfig();
    }
  }, [view, loadConfig]);

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      {/* Bar Navigasi Rasmi (3 Zon, Satu Baris) */}
      <header className="no-print sticky top-0 z-30 border-b border-blue-900/20 bg-[#0F2957] text-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-4 py-3.5 sm:px-6">
          {/* Zon 1: Jenama Sekolah */}
          <button
            type="button"
            onClick={() => setView('semakan')}
            className="text-left text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            SMK Tasek Damai
          </button>

          {/* Zon 2: Pautan Navigasi */}
          <nav className="hidden items-center gap-6 text-sm font-medium text-blue-100 md:flex">
            <button
              type="button"
              onClick={() => setView('semakan')}
              className={`transition-colors hover:text-white hover:underline whitespace-nowrap shrink-0 ${
                view === 'semakan' ? 'text-white underline underline-offset-4' : ''
              }`}
            >
              Semakan Slip
            </button>
          </nav>

          {/* Zon 3: Satu Tindakan Utama */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setView(view === 'pentadbir' ? 'semakan' : 'pentadbir')}
              className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-600 whitespace-nowrap shrink-0"
            >
              {view === 'pentadbir' ? 'Halaman Utama' : 'Panel Pentadbir'}
            </button>
          </div>
        </div>
      </header>

      {/* Kandungan Utama */}
      <main className="flex-1">
        {loadingConfig ? (
          <div className="flex items-center justify-center py-24">
            <Loader2 className="h-7 w-7 animate-spin text-blue-700" />
          </div>
        ) : view === 'semakan' ? (
          <ParentPortal config={config} />
        ) : (
          <AdminPanel onConfigUpdated={loadConfig} />
        )}
      </main>

      {/* Footer Bersih */}
      <footer className="no-print border-t border-slate-200 bg-white py-5 text-center text-xs text-slate-500">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <span>
            Portal Rasmi Ibu Bapa &amp; Penjaga · {config.namaSekolah} · Sesi Akademik 2026+
          </span>
        </div>
      </footer>
    </div>
  );
}
