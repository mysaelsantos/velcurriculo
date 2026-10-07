import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Loader2, LogOut, QrCode, RefreshCw, RotateCcw, Smartphone, WifiOff } from 'lucide-react';

/**
 * Conector do WhatsApp do bot (automacao-whatsapp). Fala com o /api/qr do BOT usando o
 * mesmo login do admin (Bearer do Supabase): o bot confere o papel em admin_users.
 * viewer so ve o estado; owner/admin geram QR, reiniciam e desconectam.
 */

const BOT_URL = String(import.meta.env.VITE_WHATSAPP_BOT_URL || 'https://whatsapp-automation-gamma-eight.vercel.app').replace(/\/$/, '');

type Status = { estado: string; numero: string | null; instancia?: string; papel?: string; podeOperar?: boolean };
type Qr = { imagem: string; pairingCode: string | null; expiraEm: number };

const ROTULO: Record<string, { texto: string; cor: string }> = {
  open: { texto: 'Conectado', cor: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  connecting: { texto: 'Aguardando leitura do QR', cor: 'bg-amber-50 text-amber-700 border-amber-200' },
  close: { texto: 'Desconectado', cor: 'bg-red-50 text-red-700 border-red-200' },
};

export function WhatsAppPanel({ authHeader }: { authHeader: () => Promise<Record<string, string>> }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [qr, setQr] = useState<Qr | null>(null);
  const [ocupado, setOcupado] = useState<string>('');
  const [erro, setErro] = useState('');
  const [agora, setAgora] = useState(Date.now());

  const chamar = useCallback(async (init?: RequestInit) => {
    const response = await fetch(`${BOT_URL}/api/qr`, {
      ...init,
      headers: { ...(await authHeader()), ...(init?.body ? { 'Content-Type': 'application/json' } : {}) },
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok === false) throw new Error(data.error || `O bot respondeu ${response.status}.`);
    return data;
  }, [authHeader]);

  const atualizar = useCallback(async () => {
    setOcupado('status');
    setErro('');
    try {
      const data = await chamar();
      setStatus(data);
      if (data.estado === 'open') setQr(null);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setOcupado('');
    }
  }, [chamar]);

  useEffect(() => { void atualizar(); }, [atualizar]);

  // Contagem do QR e, enquanto ele estiver na tela, confere se o celular ja leu.
  useEffect(() => {
    if (!qr) return;
    const relogio = setInterval(() => setAgora(Date.now()), 1000);
    const conferir = setInterval(() => { void chamar().then((data) => { setStatus(data); if (data.estado === 'open') setQr(null); }).catch(() => undefined); }, 5000);
    return () => { clearInterval(relogio); clearInterval(conferir); };
  }, [qr, chamar]);

  const agir = async (acao: 'qr' | 'reiniciar' | 'desconectar') => {
    if (acao === 'desconectar' && !window.confirm('Desconectar o número do bot? Ele para de responder até você ler um QR novo.')) return;
    if (acao === 'reiniciar' && !window.confirm('Reiniciar a conexão do WhatsApp agora?')) return;
    setOcupado(acao);
    setErro('');
    try {
      const data = await chamar({ method: 'POST', body: JSON.stringify({ acao }) });
      if (acao === 'qr') {
        if (data.qr) setQr({ imagem: data.qr, pairingCode: data.pairingCode ?? null, expiraEm: Date.now() + Number(data.validadeMs || 35_000) });
        else setQr(null);
      } else {
        setQr(null);
      }
      setStatus(prev => ({ ...(prev ?? { numero: null }), estado: data.estado } as Status));
      if (acao !== 'qr') void atualizar();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setOcupado('');
    }
  };

  const rotulo = ROTULO[status?.estado ?? ''] ?? { texto: status?.estado || 'Consultando…', cor: 'bg-zinc-50 text-zinc-600 border-zinc-200' };
  const restante = qr ? Math.max(0, Math.ceil((qr.expiraEm - agora) / 1000)) : 0;
  const podeOperar = Boolean(status?.podeOperar);
  const conectado = status?.estado === 'open';

  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-zinc-100"><Smartphone className="h-5 w-5 text-zinc-700" /></div>
          <div>
            <h2 className="text-base font-semibold text-zinc-950">WhatsApp do bot</h2>
            <p className="text-xs text-zinc-500">Se o número cair, gere um QR aqui e leia no celular (WhatsApp › Aparelhos conectados).</p>
          </div>
        </div>
        <button onClick={() => void atualizar()} disabled={Boolean(ocupado)} className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50">
          {ocupado === 'status' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Atualizar
        </button>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${rotulo.cor}`}>
          {conectado ? <CheckCircle2 className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />} {rotulo.texto}
        </span>
        {status?.numero && <span className="text-xs text-zinc-600">Número: <strong>{status.numero}</strong></span>}
        {status?.instancia && <span className="text-xs text-zinc-400">Instância {status.instancia}</span>}
      </div>

      {erro && <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{erro}</p>}
      {status && !podeOperar && <p className="mt-4 text-xs text-zinc-500">Seu acesso é só de leitura: peça a um administrador para reconectar.</p>}

      {podeOperar && (
        <div className="mt-5 flex flex-wrap gap-2">
          {!conectado && (
            <button onClick={() => void agir('qr')} disabled={Boolean(ocupado)} className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-950 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-50">
              {ocupado === 'qr' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <QrCode className="h-3.5 w-3.5" />} {qr ? 'Gerar outro QR' : 'Gerar QR'}
            </button>
          )}
          <button onClick={() => void agir('reiniciar')} disabled={Boolean(ocupado)} className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50">
            {ocupado === 'reiniciar' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />} Reiniciar conexão
          </button>
          {conectado && (
            <button onClick={() => void agir('desconectar')} disabled={Boolean(ocupado)} className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50">
              {ocupado === 'desconectar' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LogOut className="h-3.5 w-3.5" />} Desconectar
            </button>
          )}
        </div>
      )}

      {qr && !conectado && (
        <div className="mt-6 flex flex-col items-center gap-3 rounded-lg border border-zinc-200 bg-zinc-50 p-4">
          {restante > 0 ? (
            <img src={qr.imagem} alt="QR para conectar o WhatsApp" className="h-64 w-64 rounded bg-white p-2" />
          ) : (
            <p className="py-10 text-sm text-zinc-600">O QR expirou. Clique em <strong>Gerar outro QR</strong>.</p>
          )}
          {restante > 0 && <p className="text-xs text-zinc-600">Válido por mais <strong>{restante}s</strong>. A tela atualiza sozinha quando o celular ler.</p>}
          {qr.pairingCode && restante > 0 && <p className="text-xs text-zinc-600">Ou use o código de pareamento: <strong className="font-mono">{qr.pairingCode}</strong></p>}
        </div>
      )}
    </div>
  );
}
