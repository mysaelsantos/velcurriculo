import React, { useEffect, useMemo, useState } from 'react';
import {usePortalSession} from './portal/usePortalSession';
import {supabaseBrowser} from '../services/supabaseClient';
import {GoogleSignInButton} from './GoogleSignInButton';
import {
  ArrowLeft,
  CheckCircle2,
  Clock3,
  Copy,
  Gift,
  Loader2,
  LogOut,
  Share2,
  Wallet,
  AlertCircle
} from 'lucide-react';

type CouponData = {
  code: string;
  usageCount: number;
  maxUses: number;
  commissionPerUse: number;
  totalWithdrawn: number;
  isActive: boolean;
};

type WithdrawRequest = {
  id: string;
  requestedAt: string;
  amount: number;
  pixKey: string;
  status: 'pending' | 'paid' | 'rejected' | string;
};

type AffiliateDashboard = {
  coupon: CouponData;
  totals: {
    totalEarned: number;
    totalWithdrawn: number;
    pendingAmount: number;
    availableBalance: number;
  };
  withdrawRequests: WithdrawRequest[];
};

const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

async function postJson<T>(route: string, body: Record<string, unknown>): Promise<T> {
  const token=(await supabaseBrowser?.auth.getSession())?.data.session?.access_token;
  if(!token)throw new Error('Entre com Google para acessar seus cupons.');
  const response = await fetch(`/api/profile?route=${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization:`Bearer ${token}` },
    body: JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'Nao foi possivel concluir a operacao.');
  return data;
}

function statusLabel(status: string) {
  const labels: Record<string, string> = {
    pending: 'Pendente',
    paid: 'Pago',
    rejected: 'Rejeitado'
  };
  return labels[status] || status;
}

function statusClass(status: string) {
  if (status === 'paid') return 'bg-emerald-500/15 text-emerald-600 border-emerald-500/25';
  if (status === 'rejected') return 'bg-red-500/15 text-red-600 border-red-500/25';
  return 'bg-amber-500/15 text-amber-600 border-amber-500/25';
}

const MyCouponsPage: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const session=usePortalSession();
  const [couponCode, setCouponCode] = useState('');
  const [pin, setPin] = useState('');
  const [pixKey, setPixKey] = useState('');
  const [dashboard, setDashboard] = useState<AffiliateDashboard | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isWithdrawing, setIsWithdrawing] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(()=>{setDashboard(null);setPin('');setPixKey('');},[session.identity?.userId]);

  const shareUrl = useMemo(() => {
    const code = dashboard?.coupon.code || couponCode.toUpperCase().trim();
    return code ? `https://velcurriculo.com.br/#/?cupom=${encodeURIComponent(code)}` : 'https://velcurriculo.com.br';
  }, [couponCode, dashboard?.coupon.code]);

  const login = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setMessage('');
    setIsLoading(true);
    try {
      const data = await postJson<AffiliateDashboard>('affiliate-login', {
        code: couponCode.toUpperCase().trim(),
        pin
      });
      setDashboard(data);
    } catch (err: any) {
      setError(err.message || 'Cupom ou PIN invalido.');
    } finally {
      setIsLoading(false);
    }
  };

  const refresh = async () => {
    if (!dashboard) return;
    const data = await postJson<AffiliateDashboard>('affiliate-login', {
      code: dashboard.coupon.code,
      pin
    });
    setDashboard(data);
  };

  const requestWithdraw = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!dashboard) return;
    setError('');
    setMessage('');
    setIsWithdrawing(true);
    try {
      await postJson('affiliate-withdraw', {
        code: dashboard.coupon.code,
        pin,
        pixKey
      });
      setPixKey('');
      setMessage('Saque solicitado com sucesso.');
      await refresh();
    } catch (err: any) {
      setError(err.message || 'Nao foi possivel solicitar saque.');
    } finally {
      setIsWithdrawing(false);
    }
  };

  const logout = () => {
    session.logout();
    setDashboard(null);
    setCouponCode('');
    setPin('');
    setPixKey('');
    setError('');
    setMessage('');
  };

  const copyLink = async () => {
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  if (!session.identity) return <main className="min-h-screen flex items-center justify-center bg-background p-5 text-foreground"><div className="w-full max-w-sm space-y-5"><h1 className="text-xl font-bold">Meus cupons</h1><p>Entre com Google para acessar seus cupons.</p><GoogleSignInButton onClick={()=>void session.login('affiliate')} busy={session.loading}/>{session.error&&<p role="alert">{session.error}</p>}</div></main>;

  if (!dashboard) {
    return (
      <main className={`${embedded ? '' : 'min-h-screen'} bg-background px-4 py-8 font-poppins text-foreground`}>
        <div className={`mx-auto flex ${embedded ? '' : 'min-h-[calc(100vh-4rem)]'} w-full max-w-md flex-col justify-center`}>
          {!embedded && <a href="/#/" className="mb-6 inline-flex w-fit items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-sm font-semibold text-muted-foreground">
            <ArrowLeft className="h-4 w-4" />
            Voltar
          </a>}

          <form onSubmit={login} className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
            <div className="h-1.5 bg-gradient-to-r from-primary via-blue-500 to-sky-400" />
            <div className="p-6">
              <div className="mb-6 inline-flex rounded-full bg-primary/10 p-3 text-primary">
                <Gift className="h-6 w-6" />
              </div>
              <h1 className="text-2xl font-bold">Meus Cupons</h1>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Acompanhe seus usos, saldo e solicitações de saque pelo painel de afiliado.
              </p>

              {error && (
                <div className="mt-5 flex items-center gap-2 rounded-xl border border-red-500/20 bg-red-500/10 px-3 py-2 text-sm text-red-600">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {error}
                </div>
              )}

              <div className="mt-6 space-y-4">
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-muted-foreground">Cupom</span>
                  <input
                    value={couponCode}
                    onChange={(event) => setCouponCode(event.target.value.toUpperCase())}
                    className="h-12 w-full rounded-full border border-input bg-background px-4 text-center font-mono text-lg font-bold uppercase tracking-widest outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
                    placeholder="SEUCUPOM"
                    required
                  />
                </label>

                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-muted-foreground">PIN de autorização do cupom</span>
                  <input
                    value={pin}
                    onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 8))}
                    className="h-12 w-full rounded-full border border-input bg-background px-4 text-center font-mono text-xl font-bold tracking-[0.5em] outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
                    placeholder="0000"
                    inputMode="numeric"
                    type="password"
                    required
                  />
                </label>

                <button disabled={isLoading} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-bold text-white shadow-sm transition hover:bg-primary/90 disabled:opacity-60">
                  {isLoading && <Loader2 className="h-4 w-4 animate-spin" />}
                  Acessar painel
                </button>
              </div>
            </div>
          </form>
        </div>
      </main>
    );
  }

  const coupon = dashboard.coupon;
  const canWithdraw = dashboard.totals.availableBalance >= 5 && dashboard.totals.pendingAmount <= 0;

  return (
    <main className={`${embedded ? '' : 'min-h-screen'} bg-background pb-10 font-poppins text-foreground`}>
      <header className="sticky top-0 z-20 border-b border-border bg-background/90 px-4 py-4 backdrop-blur">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Afiliado</p>
            <h1 className="text-xl font-bold">{coupon.code}</h1>
          </div>
          <button onClick={logout} className="inline-flex h-10 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-semibold text-muted-foreground">
            <LogOut className="h-4 w-4" />
            Sair
          </button>
        </div>
      </header>

      <section className="mx-auto max-w-4xl space-y-5 px-4 py-6">
        {(error || message) && (
          <div className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm ${error ? 'border-red-500/20 bg-red-500/10 text-red-600' : 'border-emerald-500/20 bg-emerald-500/10 text-emerald-600'}`}>
            {error ? <AlertCircle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
            {error || message}
          </div>
        )}

        <div className="grid gap-4 md:grid-cols-3">
          <div className="rounded-2xl border border-border bg-card p-5 shadow-sm md:col-span-2">
            <div className="flex items-center gap-3 text-primary">
              <Wallet className="h-5 w-5" />
              <span className="text-sm font-semibold">Saldo disponível</span>
            </div>
            <p className="mt-4 text-4xl font-bold">{money.format(dashboard.totals.availableBalance)}</p>
            <p className="mt-2 text-sm text-muted-foreground">
              Total ganho: {money.format(dashboard.totals.totalEarned)}. Pendente: {money.format(dashboard.totals.pendingAmount)}.
            </p>
          </div>

          <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <p className="text-sm font-semibold text-muted-foreground">Usos do cupom</p>
            <p className="mt-4 text-4xl font-bold">{coupon.usageCount}</p>
            <p className="mt-2 text-sm text-muted-foreground">Limite: {coupon.maxUses}</p>
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
          <div className="flex items-center gap-2 font-semibold">
            <Share2 className="h-5 w-5 text-primary" />
            Link de indicação
          </div>
          <div className="mt-4 flex gap-2">
            <input readOnly value={shareUrl} className="h-11 min-w-0 flex-1 rounded-full border border-input bg-muted/30 px-4 text-sm text-muted-foreground" />
            <button onClick={copyLink} className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-semibold">
              {copied ? <CheckCircle2 className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
              {copied ? 'Copiado' : 'Copiar'}
            </button>
          </div>
        </div>

        <form onSubmit={requestWithdraw} className="rounded-2xl border border-border bg-card p-5 shadow-sm">
          <h2 className="text-lg font-bold">Solicitar saque</h2>
          <p className="mt-1 text-sm text-muted-foreground">Saques são liberados às sextas-feiras, com mínimo de R$ 5,00.</p>
          <div className="mt-4 flex flex-col gap-3 sm:flex-row">
            <input
              value={pixKey}
              onChange={(event) => setPixKey(event.target.value)}
              placeholder="Chave PIX"
              className="h-11 min-w-0 flex-1 rounded-full border border-input bg-background px-4 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              disabled={!canWithdraw || isWithdrawing}
            />
            <button disabled={!canWithdraw || isWithdrawing} className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-bold text-white transition hover:bg-primary/90 disabled:opacity-50">
              {isWithdrawing && <Loader2 className="h-4 w-4 animate-spin" />}
              Solicitar {money.format(dashboard.totals.availableBalance)}
            </button>
          </div>
        </form>

        <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
          <h2 className="text-lg font-bold">Histórico de saques</h2>
          <div className="mt-4 space-y-3">
            {dashboard.withdrawRequests.length === 0 && (
              <p className="rounded-xl bg-muted/30 p-4 text-sm text-muted-foreground">Nenhum saque solicitado ainda.</p>
            )}
            {dashboard.withdrawRequests.map((request) => (
              <div key={request.id} className="flex items-center justify-between gap-3 rounded-xl border border-border p-4">
                <div>
                  <p className="font-bold">{money.format(request.amount)}</p>
                  <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                    <Clock3 className="h-3.5 w-3.5" />
                    {new Date(request.requestedAt).toLocaleDateString('pt-BR')}
                  </p>
                </div>
                <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${statusClass(request.status)}`}>
                  {statusLabel(request.status)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
};

export default MyCouponsPage;
