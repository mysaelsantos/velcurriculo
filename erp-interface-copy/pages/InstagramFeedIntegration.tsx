import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock3,
  Copy,
  ExternalLink,
  Image as ImageIcon,
  Instagram,
  Loader2,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { Button } from "../components/ui/Button";
import { Input } from "../components/ui/Input";
import { useToast } from "../components/Toast";
import { supabase } from "../lib/supabase";
import { apiUrl } from "../lib/apiUrl";

type IntegrationCheckStatus = "pass" | "warning" | "fail" | "idle";

interface IntegrationCheck {
  key: string;
  label: string;
  status: IntegrationCheckStatus;
  detail?: string;
}

interface InstagramStatus {
  ok: boolean;
  configured: boolean;
  connected: boolean;
  canManageAppConfig?: boolean;
  validate?: boolean;
  missingEnv?: string[];
  expectedRedirectUri?: string | null;
  appConfig?: InstagramAppConfig;
  requiredScope?: string;
  scopes?: string[];
  redirectUri?: string | null;
  tokenDaysLeft?: number | null;
  tokenCheckedAt?: string | null;
  connection?: {
    id?: string;
    username?: string | null;
    accountType?: string | null;
    status?: string;
    tokenExpiresAt?: string | null;
    lastSyncAt?: string | null;
    lastError?: string | null;
    updatedAt?: string | null;
  } | null;
  profile?: {
    id?: string;
    username?: string;
    account_type?: string;
    media_count?: number;
  } | null;
  mediaPreview?: Array<{
    id: string;
    mediaType?: string;
    mediaUrl?: string | null;
    thumbnailUrl?: string | null;
    permalink?: string | null;
    timestamp?: string | null;
  }>;
  checks?: IntegrationCheck[];
}

interface InstagramAppConfig {
  source?: string;
  configured: boolean;
  missingFields?: string[];
  appId?: string;
  hasAppSecret?: boolean;
  secretStorage?: "encrypted" | "legacy" | "environment" | "missing";
  redirectUri?: string;
  expectedRedirectUri?: string;
  scope?: string;
  scopes?: string[];
}

interface InstagramConfigForm {
  appId: string;
  appSecret: string;
  redirectUri: string;
  scope: string;
}

interface InstagramConfigSaveResponse {
  ok?: boolean;
  requiresReconnect?: boolean;
  changedFields?: string[];
  config?: InstagramAppConfig;
}

const CHECK_TONE: Record<IntegrationCheckStatus, { icon: React.ElementType; className: string; label: string }> = {
  pass: { icon: CheckCircle2, className: "border-emerald-500/25 bg-emerald-500/10 text-emerald-300", label: "OK" },
  warning: { icon: AlertTriangle, className: "border-amber-500/25 bg-amber-500/10 text-amber-300", label: "Atenção" },
  fail: { icon: XCircle, className: "border-red-500/25 bg-red-500/10 text-red-300", label: "Falha" },
  idle: { icon: Clock3, className: "border-white/10 bg-white/[0.03] text-muted-foreground", label: "Pendente" },
};

const META_HELP_LINKS = [
  { label: "Abrir Meta Developers", href: "https://developers.facebook.com/apps/" },
  { label: "Docs Instagram Login", href: "https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login" },
  { label: "App Review", href: "https://developers.facebook.com/docs/app-review" },
  { label: "Business Manager", href: "https://business.facebook.com/settings/" },
];

function formatDate(value?: string | null) {
  if (!value) return "Sem registro";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Sem registro";
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

function compactError(value?: string | null) {
  if (!value) return "";
  return String(value).replace(/\s+/g, " ").slice(0, 240);
}

function formatChangedFields(fields?: string[]) {
  const labels: Record<string, string> = {
    appId: "App ID",
    appSecret: "App Secret",
    redirectUri: "URL de retorno",
    scope: "permissão",
  };
  const translated = (fields || []).map((field) => labels[field] || field).filter(Boolean);
  if (!translated.length) return "credenciais";
  return translated.join(", ");
}

export function InstagramFeedIntegration(_props: { currentUser?: any; [key: string]: unknown }) {
  const navigate = useNavigate();
  const location = useLocation();
  const configSectionRef = useRef<HTMLElement | null>(null);
  const { success: toastSuccess, error: toastError, warning: toastWarning } = useToast();
  const [status, setStatus] = useState<InstagramStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [validating, setValidating] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [configForm, setConfigForm] = useState<InstagramConfigForm>({
    appId: "",
    appSecret: "",
    redirectUri: "",
    scope: "instagram_business_basic",
  });
  const [error, setError] = useState("");
  const [reconnectNotice, setReconnectNotice] = useState("");

  const instagramResult = useMemo(() => new URLSearchParams(location.search), [location.search]);

  const getAuthHeaders = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ? { Authorization: `Bearer ${data.session.access_token}` } : {};
  }, []);

  const loadStatus = useCallback(async (validate = false) => {
    if (validate) setValidating(true);
    else setLoading(true);
    setError("");
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(apiUrl(`/api/feed?action=instagram-status${validate ? "&validate=1" : ""}`), { headers });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Não foi possível carregar a integração.");
      setStatus(body);
      if (body.appConfig) {
        setConfigForm({
          appId: body.appConfig.appId || "",
          appSecret: "",
          redirectUri: body.appConfig.redirectUri || body.appConfig.expectedRedirectUri || "",
          scope: body.appConfig.scope || "instagram_business_basic",
        });
      }
    } catch (err: any) {
      setError(err.message || "Não foi possível carregar a integração.");
    } finally {
      setLoading(false);
      if (validate) setValidating(false);
    }
  }, [getAuthHeaders]);

  useEffect(() => {
    const shouldValidate = instagramResult.get("instagram") === "connected";
    loadStatus(shouldValidate);
    if (instagramResult.get("instagram") === "connected") {
      toastSuccess("Instagram conectado", "Agora vamos validar a leitura do feed.");
    }
    if (instagramResult.get("instagram") === "error") {
      toastError("Instagram", instagramResult.get("reason") || "Autorização não concluída.");
    }
  }, [instagramResult, loadStatus, toastError, toastSuccess]);

  const connectInstagram = async () => {
    setConnecting(true);
    setError("");
    setReconnectNotice("");
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(apiUrl("/api/feed?action=instagram-auth-url"), { headers });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Não foi possível iniciar a autorização.");
      if (!body.url || typeof body.url !== "string") throw new Error("A URL oficial de autorização não foi retornada.");
      window.location.assign(body.url);
    } catch (err: any) {
      setConnecting(false);
      setError(err.message || "Não foi possível iniciar a autorização.");
      toastError("Instagram", err.message || "Não foi possível iniciar a autorização.");
    }
  };

  const scrollToConfig = () => {
    configSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const copyToClipboard = async (value?: string | null, label = "Valor") => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      toastSuccess(label, "Copiado.");
    } catch {
      toastError(label, "Não foi possível copiar.");
    }
  };

  const syncInstagram = async () => {
    setSyncing(true);
    setError("");
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(apiUrl("/api/feed?action=instagram-sync"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Falha ao sincronizar Instagram.");
      toastSuccess("Instagram", `${body.synced || 0} post(s) sincronizados.`);
      await loadStatus(true);
    } catch (err: any) {
      setError(err.message || "Falha ao sincronizar Instagram.");
      toastError("Instagram", err.message || "Falha ao sincronizar Instagram.");
    } finally {
      setSyncing(false);
    }
  };

  const disconnectInstagram = async () => {
    if (!window.confirm("Desconectar a conta do Instagram deste ambiente?")) return;
    setDisconnecting(true);
    setError("");
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(apiUrl("/api/feed?action=instagram-disconnect"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Não foi possível desconectar o Instagram.");
      toastSuccess("Instagram", "Conta desconectada.");
      await loadStatus(false);
    } catch (err: any) {
      setError(err.message || "Não foi possível desconectar o Instagram.");
      toastError("Instagram", err.message || "Não foi possível desconectar o Instagram.");
    } finally {
      setDisconnecting(false);
    }
  };

  const saveInstagramConfig = async (connectAfterSave = false) => {
    setSavingConfig(true);
    setError("");
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(apiUrl("/api/feed?action=instagram-config"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(configForm),
      });
      const body: InstagramConfigSaveResponse & { error?: string } = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Não foi possível salvar as credenciais.");
      if (body.requiresReconnect) {
        const message = `Campos alterados: ${formatChangedFields(body.changedFields)}. Conecte novamente a conta do Instagram para usar a nova configuração.`;
        setReconnectNotice(message);
        toastWarning("Instagram", message, true);
      } else {
        setReconnectNotice("");
        toastSuccess("Instagram", "Credenciais Meta salvas.");
      }
      await loadStatus(false);
      if (connectAfterSave) await connectInstagram();
    } catch (err: any) {
      setError(err.message || "Não foi possível salvar as credenciais.");
      toastError("Instagram", err.message || "Não foi possível salvar as credenciais.");
    } finally {
      setSavingConfig(false);
    }
  };

  const checks = status?.checks || [];
  const connection = status?.connection || null;
  const isConnected = connection?.status === "connected";
  const canSync = isConnected && !syncing && !validating;
  const canDisconnect = Boolean(connection) && !disconnecting && !validating && !syncing;
  const configBlocked = status ? !status.configured : false;
  const appConfig = status?.appConfig;
  const canManageAppConfig = Boolean(status?.canManageAppConfig);
  const connectLabel = isConnected ? "Trocar conta do Instagram" : "Conectar Instagram";
  const profileName = status?.profile?.username || connection?.username;
  const statusTone = status?.ok ? CHECK_TONE.pass : isConnected || configBlocked ? CHECK_TONE.warning : CHECK_TONE.fail;
  const StatusIcon = statusTone.icon;
  const expectedRedirect = appConfig?.expectedRedirectUri || status?.expectedRedirectUri || "";
  const configFormComplete = Boolean(
    configForm.appId.trim()
    && (configForm.appSecret.trim() || appConfig?.hasAppSecret)
    && configForm.redirectUri.trim()
    && configForm.scope.trim()
  );
  const redirectMatches = Boolean(expectedRedirect && configForm.redirectUri && configForm.redirectUri === expectedRedirect);
  const authCopy = configBlocked
    ? canManageAppConfig
      ? "A autorização do Instagram fica disponível assim que o app Meta da Artefact estiver ativado neste ambiente."
      : "A integração ainda precisa ser ativada pela equipe técnica antes da autorização oficial do Instagram ficar disponível."
    : isConnected
      ? "Esta conta já autorizou a leitura do feed. Você pode trocar a conta quando precisar."
      : "Ao clicar, você será levado ao Instagram para permitir que a Artefact leia seu perfil e sincronize as mídias públicas.";

  return (
    <div className="animate-in fade-in duration-500 pb-16 md:pb-0">
      <div className="mb-5">
        <div>
          <button
            type="button"
            onClick={() => navigate("/personalizar")}
            className="mb-3 inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" />
            App do Cliente
          </button>
          <h1 className="text-2xl font-bold text-foreground">Instagram Feed</h1>
          <p className="text-sm text-muted-foreground">Conecte o perfil pelo Instagram e publique o feed no app do cliente.</p>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-500/25 bg-red-500/10 p-4 text-sm text-red-200">
          {error}
        </div>
      )}

      {reconnectNotice && (
        <div className="mb-4 rounded-lg border border-amber-500/25 bg-amber-500/10 p-4 text-sm text-amber-100">
          <p className="font-bold">Reconexão necessária</p>
          <p className="mt-1 text-xs leading-5 text-amber-100/80">{reconnectNotice}</p>
        </div>
      )}

      {loading ? (
        <div className="flex min-h-64 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" />
          Carregando integração
        </div>
      ) : (
        <div className="space-y-4">
          <section className="rounded-lg border border-border bg-card p-5 md:p-6">
            <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex gap-4">
                <span className={`inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border ${statusTone.className}`}>
                  <StatusIcon className="h-6 w-6" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold uppercase text-muted-foreground">{isConnected ? "Conta conectada" : "Primeiro passo"}</p>
                  <h2 className="mt-1 text-xl font-bold text-foreground">
                    {isConnected ? (profileName ? `@${profileName}` : "Instagram conectado") : "Conectar perfil do Instagram"}
                  </h2>
                  <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">{authCopy}</p>
                </div>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row lg:flex-col xl:flex-row">
                {configBlocked ? (
                  <Button type="button" variant="secondary" onClick={scrollToConfig} className="gap-2">
                    <AlertTriangle className="h-4 w-4" />
                    Ver ativação técnica
                  </Button>
                ) : (
                  <Button type="button" onClick={connectInstagram} disabled={connecting} className="gap-2">
                    {connecting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Instagram className="h-4 w-4" />}
                    {connectLabel}
                  </Button>
                )}
                {isConnected && (
                  <Button type="button" variant="secondary" onClick={() => loadStatus(true)} disabled={validating || loading} className="gap-2">
                    {validating ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                    Validar leitura
                  </Button>
                )}
              </div>
            </div>
            {configBlocked && (
              <div className="mt-5 rounded-lg border border-amber-500/25 bg-amber-500/10 p-4 text-sm text-amber-100">
                <p className="font-bold">Integração ainda não ativada</p>
                <p className="mt-1 text-xs leading-5 text-amber-100/80">
                  {canManageAppConfig
                    ? "Este ambiente ainda não tem o app Meta da Artefact configurado. Essa é uma etapa técnica feita uma vez; depois, o cliente só autoriza pelo Instagram."
                    : "Avise a equipe técnica para ativar o app Meta da Artefact neste ambiente. Depois disso, a conexão será feita pelo botão do Instagram."}
                </p>
              </div>
            )}
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-lg border border-border bg-card p-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase text-muted-foreground">Perfil autorizado</p>
                  <h2 className="mt-1 text-base font-bold text-foreground">{profileName ? `@${profileName}` : "Nenhuma conta conectada"}</h2>
                </div>
                <span className={`inline-flex h-8 items-center rounded-full border px-3 text-xs font-bold ${statusTone.className}`}>
                  {isConnected ? "Conectado" : "Pendente"}
                </span>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <Metric label="Tipo" value={status?.profile?.account_type || connection?.accountType || "-"} />
                <Metric label="Validade token" value={status?.tokenDaysLeft == null ? "Não informada" : `${status.tokenDaysLeft} dia(s)`} />
              </div>
              {connection?.lastError && (
                <div className="mt-4 rounded-lg border border-amber-500/25 bg-amber-500/10 p-3">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                    <div>
                      <p className="text-xs font-bold text-amber-100">Último retorno do Instagram</p>
                      <p className="mt-1 text-xs leading-5 text-amber-100/80">{compactError(connection.lastError)}</p>
                    </div>
                  </div>
                </div>
              )}
              {connection && (
                <Button type="button" variant="secondary" onClick={disconnectInstagram} disabled={!canDisconnect} className="mt-4 w-full gap-2">
                  {disconnecting ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
                  Desconectar conta
                </Button>
              )}
            </section>

            <section className="rounded-lg border border-border bg-card p-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase text-muted-foreground">Feed do app</p>
                  <h2 className="mt-1 text-base font-bold text-foreground">{connection?.lastSyncAt ? "Pronto para exibir" : "Aguardando sincronização"}</h2>
                </div>
                <span className="inline-flex h-8 items-center rounded-full border border-white/10 bg-white/[0.03] px-3 text-xs font-bold text-muted-foreground">
                  {status?.mediaPreview?.length || 0} itens
                </span>
              </div>
              <p className="mt-3 text-sm leading-6 text-muted-foreground">
                Depois de conectar, sincronize as mídias para atualizar o feed público usado no app do cliente.
              </p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <Metric label="Mídias no perfil" value={status?.profile?.media_count != null ? String(status.profile.media_count) : "-"} />
                <Metric label="Última sync" value={formatDate(connection?.lastSyncAt)} />
              </div>
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                <Button type="button" onClick={syncInstagram} disabled={!canSync} className="w-full gap-2">
                  {syncing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                  Sincronizar feed
                </Button>
                <Button type="button" variant="secondary" onClick={() => loadStatus(true)} disabled={validating || loading || !isConnected} className="w-full gap-2">
                  {validating ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                  Testar leitura
                </Button>
              </div>
            </section>
          </div>

          <section className="rounded-lg border border-border bg-card p-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-bold text-foreground">Prévia da leitura</h2>
              <span className="text-xs text-muted-foreground">{status?.mediaPreview?.length || 0} itens</span>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
              {(status?.mediaPreview || []).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => item.permalink && window.open(item.permalink, "_blank")}
                  className="group relative aspect-square overflow-hidden rounded-lg border border-border bg-muted/30"
                  title={item.mediaType || "Mídia"}
                >
                  {item.thumbnailUrl || item.mediaUrl ? (
                    <img src={item.thumbnailUrl || item.mediaUrl || ""} alt="" className="h-full w-full object-cover transition-transform group-hover:scale-105" />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center text-muted-foreground">
                      <ImageIcon className="h-5 w-5" />
                    </span>
                  )}
                  {item.permalink && <ExternalLink className="absolute right-1.5 top-1.5 h-3.5 w-3.5 text-white drop-shadow" />}
                </button>
              ))}
              {!status?.mediaPreview?.length && (
                <div className="col-span-3 rounded-lg border border-dashed border-border p-5 text-center text-sm text-muted-foreground sm:col-span-6">
                  Conecte o Instagram e teste a leitura para ver uma prévia das mídias.
                </div>
              )}
            </div>
          </section>

          <details className="rounded-lg border border-border bg-card p-4">
            <summary className="cursor-pointer text-sm font-bold text-foreground">Diagnóstico técnico</summary>
            <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(280px,0.8fr)]">
              <div className="grid gap-3 sm:grid-cols-2">
                {checks.map((item) => {
                  const tone = CHECK_TONE[item.status] || CHECK_TONE.idle;
                  const Icon = tone.icon;
                  return (
                    <div key={item.key} className={`rounded-lg border p-3 ${tone.className}`}>
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-sm font-bold">{item.label}</p>
                        <Icon className="h-4 w-4 shrink-0" />
                      </div>
                      <p className="mt-2 text-xs leading-5 opacity-85">{compactError(item.detail) || tone.label}</p>
                    </div>
                  );
                })}
                {!checks.length && (
                  <div className="rounded-lg border border-border bg-muted/20 p-3 text-sm text-muted-foreground">
                    Execute um teste de leitura para gerar o diagnóstico.
                  </div>
                )}
              </div>
              <div className="space-y-3 text-sm">
                <ConfigRow label="Ambiente" value={status?.configured ? "Completo" : `Faltando ${status?.missingEnv?.length || 0}`} />
                <ConfigRow label="Permissão" value={status?.requiredScope || "instagram_business_basic"} />
                <ConfigRow label="Escopos" value={status?.scopes?.join(", ") || "-"} />
                <ConfigRow label="Retorno OAuth" value={status?.redirectUri || "-"} />
                <ConfigRow label="Retorno esperado" value={status?.expectedRedirectUri || "-"} />
                <ConfigRow label="Validação token" value={status?.tokenCheckedAt ? formatDate(status.tokenCheckedAt) : "Pendente"} />
              </div>
            </div>
          </details>

          <section ref={configSectionRef} className="rounded-lg border border-border bg-card p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase text-muted-foreground">Administrador</p>
                <h2 className="mt-1 text-sm font-bold text-foreground">Configuração técnica do app Meta</h2>
              </div>
              <span className={`rounded-full border px-2 py-1 text-[10px] font-bold uppercase ${appConfig?.configured ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-300" : "border-amber-500/25 bg-amber-500/10 text-amber-300"}`}>
                {appConfig?.configured ? "Configurado" : "Pendente"}
              </span>
            </div>
            <p className="mt-3 text-xs leading-5 text-muted-foreground">
              O cliente não precisa preencher esses campos para conectar o perfil. Eles pertencem ao app Meta da Artefact e devem ser configurados uma única vez pela equipe técnica.
            </p>
            <MetaSetupGuide expectedRedirect={expectedRedirect} onCopy={copyToClipboard} />
            {canManageAppConfig ? (
              <details className="mt-3">
                <summary className="cursor-pointer text-xs font-semibold text-muted-foreground">Configuração avançada</summary>
                <div className="mt-3 space-y-3">
                  <ConfigInput label="App ID" value={configForm.appId} onChange={(value) => setConfigForm((prev) => ({ ...prev, appId: value }))} placeholder="ID do app Meta" />
                  <ConfigInput
                    label="App Secret"
                    value={configForm.appSecret}
                    onChange={(value) => setConfigForm((prev) => ({ ...prev, appSecret: value }))}
                    placeholder={appConfig?.hasAppSecret ? "Já salvo - preencha apenas para trocar" : "Secret do app Meta"}
                    type="password"
                  />
                  <ConfigInput label="URL de retorno" value={configForm.redirectUri} onChange={(value) => setConfigForm((prev) => ({ ...prev, redirectUri: value }))} placeholder={status?.expectedRedirectUri || "https://.../api/feed?action=instagram-callback"} />
                  <ConfigInput label="Permissão" value={configForm.scope} onChange={(value) => setConfigForm((prev) => ({ ...prev, scope: value }))} placeholder="instagram_business_basic" />
                  {expectedRedirect && (
                    <div className={`rounded-lg border p-3 ${redirectMatches ? "border-emerald-500/25 bg-emerald-500/10" : "border-amber-500/25 bg-amber-500/10"}`}>
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setConfigForm((prev) => ({ ...prev, redirectUri: expectedRedirect }))}
                          className="min-w-0 text-left text-xs font-semibold text-primary hover:text-primary/80"
                        >
                          <span className="block text-[10px] uppercase text-muted-foreground">URL esperada</span>
                          <span className="break-all font-mono">{expectedRedirect}</span>
                        </button>
                        <Button type="button" size="icon" variant="ghost" onClick={() => copyToClipboard(expectedRedirect, "URL de retorno")} title="Copiar URL de retorno" className="h-8 w-8 shrink-0">
                          <Copy className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  )}
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Button type="button" variant="secondary" onClick={() => saveInstagramConfig(false)} disabled={savingConfig || !configFormComplete} className="w-full gap-2">
                      {savingConfig ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                      Salvar
                    </Button>
                    <Button type="button" onClick={() => saveInstagramConfig(true)} disabled={savingConfig || !configFormComplete} className="w-full gap-2">
                      {savingConfig ? <Loader2 className="h-4 w-4 animate-spin" /> : <Instagram className="h-4 w-4" />}
                      Salvar e conectar Instagram
                    </Button>
                  </div>
                  <ConfigRow label="Proteção do secret" value={appConfig?.secretStorage === "encrypted" ? "Criptografado" : appConfig?.secretStorage === "legacy" ? "Legado" : appConfig?.secretStorage === "environment" ? "Ambiente" : "Pendente"} />
                </div>
              </details>
            ) : (
              <div className="mt-3 space-y-3 text-sm">
                <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-3 text-amber-100">
                  <div className="flex gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <p className="text-xs leading-5">Somente administradores podem alterar App ID, App Secret, URL de retorno e permissões Meta.</p>
                  </div>
                </div>
                <ConfigRow label="Origem" value={appConfig?.source === "database" ? "Painel admin" : appConfig?.source === "environment" ? "Ambiente/Vercel" : "-"} />
                <ConfigRow label="App ID" value={appConfig?.appId || "-"} />
                <ConfigRow label="App Secret" value={appConfig?.hasAppSecret ? "Configurado" : "Pendente"} />
                <ConfigRow label="Retorno OAuth" value={appConfig?.redirectUri || "-"} />
                <ConfigRow label="Permissão" value={appConfig?.scope || "instagram_business_basic"} />
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function ConfigInput({ label, value, onChange, placeholder, type = "text" }: { label: string; value: string; onChange: (value: string) => void; placeholder?: string; type?: string }) {
  return (
    <label className="block">
      <span className="text-[11px] font-bold uppercase text-muted-foreground">{label}</span>
      <Input
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="mt-1 h-9 text-xs"
      />
    </label>
  );
}

function MetaSetupGuide({ expectedRedirect, onCopy }: { expectedRedirect?: string; onCopy: (value?: string | null, label?: string) => void }) {
  const requirements = [
    "Conta Meta com acesso ao negócio da Artefact.",
    "Instagram profissional, Business ou Creator, para testar a autorização.",
    "Domínio admin.artefactink.com liberado no app Meta.",
  ];
  const steps = [
    "Abra Meta Developers e crie ou selecione o app da Artefact. Esse app é único para o sistema, não um app por cliente.",
    "Em App settings > Basic, copie App ID e App Secret para os campos da configuração avançada.",
    "No produto Instagram, abra API setup with Instagram Login e cole a URL de retorno em Valid OAuth Redirect URIs.",
    "Mantenha o escopo instagram_business_basic. Ele libera leitura básica do perfil e das mídias públicas.",
    "Se o app ainda estiver em desenvolvimento, adicione a conta de teste em App roles e aceite o convite no Instagram.",
    "Depois de salvar no painel, use Salvar e conectar Instagram para validar a tela de permissão oficial.",
  ];

  return (
    <div className="mt-4 border-t border-border pt-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase text-muted-foreground">Helper de ativação</p>
          <h3 className="mt-1 text-sm font-bold text-foreground">Onde pegar App ID, App Secret e URL de retorno</h3>
          <div className="mt-3 rounded-md border border-amber-500/25 bg-amber-500/10 p-3 text-xs leading-5 text-amber-100">
            <p className="font-bold">Antes de começar</p>
            <ul className="mt-2 space-y-1 text-amber-100/85">
              {requirements.map((item) => (
                <li key={item} className="flex gap-2">
                  <span className="text-amber-300">•</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          <ol className="mt-3 space-y-2 text-xs leading-5 text-muted-foreground">
            {steps.map((step, index) => (
              <li key={step} className="flex gap-2">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-border bg-muted/20 text-[10px] font-bold text-foreground">
                  {index + 1}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </div>
        <div className="grid shrink-0 gap-2 sm:grid-cols-2 lg:w-80 lg:grid-cols-1">
          {META_HELP_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-9 items-center justify-between gap-2 rounded-md border border-border bg-muted/20 px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted/35"
            >
              <span>{link.label}</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            </a>
          ))}
        </div>
      </div>
      {expectedRedirect && (
        <div className="mt-4 flex flex-col gap-2 border-l border-emerald-500/40 pl-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase text-muted-foreground">URL para colar na Meta</p>
            <p className="mt-1 break-all font-mono text-xs font-semibold text-emerald-300">{expectedRedirect}</p>
          </div>
          <Button type="button" size="sm" variant="secondary" onClick={() => onCopy(expectedRedirect, "URL de retorno")} className="shrink-0 gap-2">
            <Copy className="h-4 w-4" />
            Copiar URL
          </Button>
        </div>
      )}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border bg-muted/20 p-3">
      <p className="text-[11px] font-bold uppercase text-muted-foreground">{label}</p>
      <p className="mt-1 truncate text-sm font-semibold text-foreground">{value}</p>
    </div>
  );
}

function ConfigRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-b border-border pb-2 last:border-0 last:pb-0">
      <p className="text-[11px] font-bold uppercase text-muted-foreground">{label}</p>
      <p className="mt-1 break-words text-xs font-semibold text-foreground">{value}</p>
    </div>
  );
}

export default InstagramFeedIntegration;
