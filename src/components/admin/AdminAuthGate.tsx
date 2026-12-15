import React, { useEffect, useState } from 'react';
import { Lock, ShieldAlert, Loader2, KeyRound } from 'lucide-react';

export interface LoggedInAdmin {
  id: string;
  username: string;
  nama: string;
  peranan: 'SUPER_ADMIN' | 'PENTADBIR';
}

interface AdminAuthGateProps {
  onAuthenticated: (token: string, admin: LoggedInAdmin) => void;
}

export const AdminAuthGate: React.FC<AdminAuthGateProps> = ({ onAuthenticated }) => {
  const [checking, setChecking] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [envAdminActive, setEnvAdminActive] = useState(false);

  const [username, setUsername] = useState('admin');
  const [nama, setNama] = useState('');
  const [emel, setEmel] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/admin/auth/status')
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        setNeedsSetup(Boolean(data.needsSetup));
        setEnvAdminActive(Boolean(data.envAdminActive));
        if (data.needsSetup) {
          setUsername('pentadbir');
        }
      })
      .catch(() => {
        if (active) setErrorMsg('Gagal memeriksa status pengesahan pentadbir.');
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (needsSetup) {
      if (!username.trim() || !nama.trim() || password.length < 8) {
        setErrorMsg('Sila isi nama pengguna, nama penuh dan kata laluan minimum 8 aksara.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('Pengesahan kata laluan tidak sepadan.');
        return;
      }
    } else if (!username.trim() || !password) {
      setErrorMsg('Sila masukkan nama pengguna dan kata laluan.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = needsSetup ? '/api/admin/auth/setup' : '/api/admin/auth/login';
      const body = needsSetup
        ? { username: username.trim(), nama: nama.trim(), emel: emel.trim(), password }
        : { username: username.trim(), password };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Pengesahan gagal.');
        return;
      }
      onAuthenticated(data.token, data.admin);
    } catch {
      setErrorMsg('Ralat rangkaian semasa pengesahan.');
    } finally {
      setSubmitting(false);
    }
  };

  if (checking) {
    return (
      <div className="mx-auto flex max-w-md items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-blue-700" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex items-center gap-3 border-b border-slate-200 pb-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#0F2957] text-white">
            {needsSetup ? <KeyRound className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
          </div>
          <div>
            <h1 className="text-lg font-bold text-[#0F2957]">
              {needsSetup ? 'Pendaftaran Pentadbir Utama' : 'Log Masuk Panel Pentadbir'}
            </h1>
            <p className="text-xs text-slate-500">
              {needsSetup
                ? 'Tetapkan akaun pentadbir pertama untuk mengurus pangkalan data portal.'
                : 'Akses terhad kepada pentadbir dan penyelaras peperiksaan sekolah.'}
            </p>
          </div>
        </div>

        {envAdminActive && !needsSetup && (
          <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-blue-900">
            Pengesahan persekitaran aktif. Gunakan nama pengguna <strong>admin</strong> bersama kata
            laluan pentadbir yang ditetapkan.
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="adm-username" className="block text-xs font-bold text-slate-700">
              NAMA PENGGUNA / E-MEL
            </label>
            <input
              id="adm-username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
              placeholder="pentadbir"
              required
            />
          </div>

          {needsSetup && (
            <>
              <div>
                <label htmlFor="adm-nama" className="block text-xs font-bold text-slate-700">
                  NAMA PENUH PENTADBIR
                </label>
                <input
                  id="adm-nama"
                  type="text"
                  value={nama}
                  onChange={(e) => setNama(e.target.value)}
                  className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
                  placeholder="Contoh: Cikgu Ahmad Penyelaras"
                  required
                />
              </div>
              <div>
                <label htmlFor="adm-emel" className="block text-xs font-bold text-slate-700">
                  E-MEL RASMI (PILIHAN)
                </label>
                <input
                  id="adm-emel"
                  type="email"
                  value={emel}
                  onChange={(e) => setEmel(e.target.value)}
                  className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
                  placeholder="guru@moe-dl.edu.my"
                />
              </div>
            </>
          )}

          <div>
            <label htmlFor="adm-password" className="block text-xs font-bold text-slate-700">
              KATA LALUAN
            </label>
            <input
              id="adm-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
              placeholder={needsSetup ? 'Minimum 8 aksara' : 'Masukkan kata laluan'}
              required
            />
          </div>

          {needsSetup && (
            <div>
              <label htmlFor="adm-confirm" className="block text-xs font-bold text-slate-700">
                SAHKAN KATA LALUAN
              </label>
              <input
                id="adm-confirm"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
                placeholder="Ulang kata laluan"
                required
              />
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-3 text-sm font-bold text-white transition-colors hover:bg-blue-800 disabled:opacity-60"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {needsSetup ? 'Daftar & Masuk Panel Pentadbir' : 'Log Masuk'}
          </button>
        </form>
      </div>
    </div>
  );
};
