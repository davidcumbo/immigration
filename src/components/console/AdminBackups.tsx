import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { platformUrl } from '../../lib/platform';
import { HardDrive, RefreshCw, ShieldCheck, Download } from 'lucide-react';

interface BackupRun {
  id: string;
  type: string;
  started_at: string;
  finished_at: string | null;
  status: string;
  file_path: string | null;
  size_bytes: number | null;
  checksum: string | null;
  tables_count: number | null;
  error_message: string | null;
  triggered_by: string;
  restore_test: boolean;
  reason: string | null;
}

async function authHeaders(): Promise<HeadersInit> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sessão em falta');
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

function formatBytes(n: number | null | undefined): string {
  if (n == null) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MiB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GiB`;
}

export default function AdminBackups() {
  const [runs, setRuns] = useState<BackupRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers = await authHeaders();
      const res = await fetch(platformUrl('/api/backup/runs'), { headers });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
      setRuns(Array.isArray(body.runs) ? body.runs : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha a carregar');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const runBackup = async (kind: 'manual' | 'weekly') => {
    setBusy(kind);
    setNotice(null);
    setError(null);
    try {
      const headers = await authHeaders();
      const res = await fetch(platformUrl(`/api/backup/run?reason=console&kind=${kind}`), { method: 'POST', headers });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || body.ok === false) throw new Error(body.error || `HTTP ${res.status}`);
      setNotice(kind === 'weekly' ? 'Backup semanal pedido.' : 'Backup manual pedido.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha no backup');
    } finally {
      setBusy(null);
    }
  };

  const runRestoreTest = async () => {
    setBusy('restore');
    setNotice(null);
    setError(null);
    try {
      const headers = await authHeaders();
      const res = await fetch(platformUrl('/api/backup/restore-test'), { method: 'POST', headers });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || body.ok === false) throw new Error(body.error || 'Restore test falhou');
      setNotice('Restore test OK.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Restore test falhou');
    } finally {
      setBusy(null);
    }
  };

  const downloadFirstFile = async (run: BackupRun) => {
    const key = (run.file_path || '').split('\n').map((s) => s.trim()).find(Boolean);
    if (!key) {
      setError('Sem ficheiro neste run');
      return;
    }
    setBusy(`dl-${run.id}`);
    setError(null);
    try {
      const headers = await authHeaders();
      const signRes = await fetch(platformUrl('/api/backup/sign'), {
        method: 'POST',
        headers,
        body: JSON.stringify({ key }),
      });
      const signed = await signRes.json().catch(() => ({}));
      if (!signRes.ok) throw new Error(signed.error || 'Sign failed');
      // Absolute HMAC download URL minted by himmih-backup (not a site-relative path).
      const dl = await fetch(signed.url as string, { headers });
      if (!dl.ok) throw new Error(`Download HTTP ${dl.status}`);
      const blob = await dl.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = key.split('/').pop() || 'backup.bin';
      a.click();
      URL.revokeObjectURL(a.href);
      setNotice(`Download iniciado (${key.split('/').pop()}). URL assinada ~10 min.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Download falhou');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-foreground flex items-center gap-2">
            <HardDrive className="h-5 w-5 text-accent" />
            Backups
          </h2>
          <p className="text-sm text-muted-foreground mt-1 max-w-2xl">
            Cópias encriptadas no R2 privado (schema + tabelas críticas diárias; full semanal).
            Restore test valida o último daily. Só administradores.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm font-semibold text-foreground hover:bg-muted"
          >
            <RefreshCw className="h-4 w-4" />
            Atualizar
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void runBackup('manual')}
            className="inline-flex items-center gap-2 rounded-lg bg-accent px-3 py-2 text-sm font-bold text-accent-text hover:opacity-90 disabled:opacity-50"
          >
            Correr backup
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void runRestoreTest()}
            className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-50"
          >
            <ShieldCheck className="h-4 w-4" />
            Restore test
          </button>
        </div>
      </div>

      {error && <p className="text-sm text-error border border-error rounded-lg px-3 py-2">{error}</p>}
      {notice && <p className="text-sm text-muted-foreground border border-border rounded-lg px-3 py-2">{notice}</p>}

      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="bg-surface-2 text-left text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-semibold">Início</th>
              <th className="px-3 py-2 font-semibold">Tipo</th>
              <th className="px-3 py-2 font-semibold">Estado</th>
              <th className="px-3 py-2 font-semibold">Tabelas</th>
              <th className="px-3 py-2 font-semibold">Tamanho</th>
              <th className="px-3 py-2 font-semibold">Por</th>
              <th className="px-3 py-2 font-semibold" />
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-muted-foreground">
                  A carregar…
                </td>
              </tr>
            )}
            {!loading && runs.length === 0 && (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-muted-foreground">
                  Ainda sem runs. O cron diário corre às 02:00 UTC, ou use «Correr backup».
                </td>
              </tr>
            )}
            {runs.map((run) => (
              <tr key={run.id} className="border-t border-border">
                <td className="px-3 py-2 whitespace-nowrap text-foreground">
                  {new Date(run.started_at).toLocaleString('pt-PT', { timeZone: 'Europe/Lisbon' })}
                </td>
                <td className="px-3 py-2 text-foreground">
                  {run.type}
                  {run.restore_test ? ' · restore' : ''}
                </td>
                <td className="px-3 py-2">
                  <span className={run.status === 'failed' || run.status === 'untrusted' ? 'text-error font-semibold' : 'text-foreground'}>
                    {run.status}
                  </span>
                  {run.error_message && (
                    <div className="text-xs text-error max-w-xs truncate" title={run.error_message}>
                      {run.error_message}
                    </div>
                  )}
                </td>
                <td className="px-3 py-2 text-muted-foreground">{run.tables_count ?? '—'}</td>
                <td className="px-3 py-2 text-muted-foreground">{formatBytes(run.size_bytes)}</td>
                <td className="px-3 py-2 text-muted-foreground">{run.triggered_by}</td>
                <td className="px-3 py-2">
                  {run.file_path && (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void downloadFirstFile(run)}
                      className="inline-flex items-center gap-1 text-accent font-semibold hover:underline disabled:opacity-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
