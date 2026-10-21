import {googleToken,tokenLabel,googleMetadata} from './helpers/googleAuthFixture';
/**
 * Quem entra no painel admin (`verifySupabaseAdmin`).
 *
 * BUG (revisao de 06/10/2026): o fallback por e-mail usava `.ilike('email', email)` com o
 * e-mail CRU. No ILIKE, `_` casa qualquer caractere e `%` casa qualquer sequencia: uma conta
 * `d_no@vel.test` virava o admin `dono@vel.test`. O "banco" daqui aplica o ILIKE de verdade
 * (com curingas e escape), senao o teste concordaria com o defeito.
 */
export {};

process.env.SUPABASE_URL = 'https://fake.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'fake-service-role';
process.env.ADMIN_EMAILS = '';

const { verifySupabaseAdmin } = await import('../server/supabase/admin.js');

const USUARIOS: Record<string, { id: string; email: string }> = {
  'tok-dono': { id: 'u-dono', email: 'dono@vel.test' },
  'tok-maiusculo': { id: 'u-sem-id', email: 'Dono@Vel.test' },
  'tok-curinga': { id: 'u-curinga', email: 'd_no@vel.test' },
  'tok-porcento': { id: 'u-porcento', email: '%@vel.test' },
  // admin LEGITIMO com `_` no e-mail: o escape tem de preservar o `_` literal, nao apaga-lo
  'tok-sublinhado': { id: 'u-sem-id-2', email: 'Ana_Lima@vel.test' },
  'tok-bound-other': { id: 'u-bound-other', email: 'bound@vel.test' },
  'tok-unconfirmed': { id: 'u-unconfirmed', email: 'unconfirmed@vel.test' },
  'tok-inactive': { id: 'u-inactive', email: 'inactive@vel.test' },
};
const POR_ID: Record<string, { role: string; is_active: boolean }> = { 'u-dono': { role: 'owner', is_active: true },'u-inactive':{role:'owner',is_active:false} };
const POR_EMAIL = [
  { email: 'dono@vel.test', role: 'owner', is_active: true },
  { email: 'ana_lima@vel.test', role: 'admin', is_active: true },
  { email: 'bound@vel.test', role: 'owner', is_active: true, user_id:'u-already-bound' },
  { email: 'unconfirmed@vel.test', role: 'owner', is_active: true },
  { email: 'inactive@vel.test', role: 'owner', is_active: true },
];

function ilike(valor: string, padrao: string) {
  let re = '';
  for (let i = 0; i < padrao.length; i++) {
    const ch = padrao[i];
    if (ch === '\\' && i + 1 < padrao.length) re += padrao[++i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    else if (ch === '%') re += '.*';
    else if (ch === '_') re += '.';
    else re += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`, 'i').test(valor);
}

let consultasPorEmail = 0;
globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
  const u = new URL(typeof input === 'string' ? input : input.toString());
  const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json' } });
  if (u.pathname.endsWith('/auth/v1/user')) {
    const rawToken = (new Headers(init.headers).get('authorization') || '').replace(/^Bearer\s+/i, '');
    const tok=tokenLabel(rawToken);
    return USUARIOS[tok] ? json({ ...USUARIOS[tok], app_metadata:googleMetadata, aud: 'authenticated', email_confirmed_at: tok==='tok-unconfirmed'?null:'2026-10-01T00:00:00Z' }) : json({ msg: 'invalid JWT' }, 401);
  }
  if (u.pathname.endsWith('/rest/v1/admin_users')) {
    const id = u.searchParams.get('user_id')?.replace(/^eq\./, '');
    if (id) return json(POR_ID[id] ? [POR_ID[id]] : []);
    const filtro = u.searchParams.get('email') || '';
    consultasPorEmail++;
    const achados = POR_EMAIL.filter(linha => filtro.startsWith('ilike.') && ilike(linha.email, filtro.slice('ilike.'.length)));
    // como o PostgREST: respeita o limit (sem isso, 2 linhas quebrariam o maybeSingle)
    const limite = Number(u.searchParams.get('limit') || achados.length);
    return json(achados.slice(0, limite));
  }
  throw new Error(`fetch nao mapeado: ${u.pathname}`);
}) as typeof fetch;

let falhas = 0;
const conferir = (ok: boolean, nome: string) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${nome}`);
  if (!ok) falhas++;
};

conferir((await verifySupabaseAdmin(googleToken('tok-dono')))?.role === 'owner', 'admin pelo user_id entra');
conferir((await verifySupabaseAdmin(googleToken('tok-maiusculo')))?.role === 'owner', 'admin so por e-mail entra, sem diferenciar maiusculas');
conferir((await verifySupabaseAdmin(googleToken('tok-curinga'))) === null, '"d_no@" NAO vira o admin "dono@" (curinga _)');
conferir((await verifySupabaseAdmin(googleToken('tok-porcento'))) === null, '"%@" NAO vira admin (curinga %)');
conferir((await verifySupabaseAdmin(googleToken('tok-sublinhado')))?.role === 'admin', 'admin com "_" no e-mail entra (o "_" e literal, nao some)');
conferir((await verifySupabaseAdmin(googleToken('tok-inventado'))) === null, 'token invalido nao entra');
conferir((await verifySupabaseAdmin(googleToken('tok-bound-other'))) === null, 'email nao substitui identidade administrativa vinculada');
conferir((await verifySupabaseAdmin(googleToken('tok-unconfirmed'))) === null, 'email nao confirmado nao entra');
conferir((await verifySupabaseAdmin(googleToken('tok-inactive'))) === null, 'identidade desativada nao usa outro grant por email');
// vivacidade: o caminho do e-mail precisa ter sido exercitado, senao o teste nao prova nada
conferir(consultasPorEmail >= 3, `fallback por e-mail exercitado (${consultasPorEmail} consultas)`);

if (falhas) {
  console.error(`admin-auth: ${falhas} FALHA(S)`);
  process.exit(1);
}
console.log('admin-auth: todas as verificacoes PASS');
