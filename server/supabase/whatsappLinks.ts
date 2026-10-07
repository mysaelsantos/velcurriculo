import { createHash } from 'node:crypto';
import { getSupabaseServerClient } from './serverClient.js';

/**
 * "Continuar pelo site": o bot do WhatsApp grava o curriculo em `wa_links_site` e manda ao
 * cliente um link com um CODIGO aleatorio (`?continuar=CODIGO`). Aqui o site troca o codigo
 * pelo curriculo. O banco guarda so o SHA-256 do codigo (nem quem le a tabela abre o link) e
 * o link vence em 7 dias. A tabela e so do service_role (RLS, sem acesso anon).
 */

/** Codigo do bot: 32 caracteres base64url (24 bytes aleatorios). Qualquer outra coisa nem consulta. */
const FORMATO_CODIGO = /^[A-Za-z0-9_-]{32}$/;

export function codigoValido(codigo: unknown): codigo is string {
  return typeof codigo === 'string' && FORMATO_CODIGO.test(codigo);
}

export const hashDoCodigo = (codigo: string) => createHash('sha256').update(codigo).digest('hex');

/** O que o cliente ja resolveu no WhatsApp (pulou opcionais, primeiro emprego...): ver o bot, linkDoSite.ts. */
export type EtapasDoWhatsapp = { feitas?: string[]; bin?: 'yes' | 'no' | null };

export async function curriculoDoWhatsapp(codigo: unknown): Promise<{ resume: Record<string, unknown>; etapas: EtapasDoWhatsapp } | null> {
  if (!codigoValido(codigo)) return null;
  const db = getSupabaseServerClient();
  const tokenHash = hashDoCodigo(codigo);
  const { data, error } = await db
    .from('wa_links_site')
    .select('resume, etapas, expires_at, aberturas')
    .eq('token_hash', tokenHash)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle();
  if (error) throw new Error(`Supabase (link do WhatsApp): ${error.message}`);
  if (!data?.resume || typeof data.resume !== 'object') return null;

  // Conta as aberturas (suporte: "o cliente abriu o link?"). Falhar aqui nao impede abrir.
  await db
    .from('wa_links_site')
    .update({ aberto_em: new Date().toISOString(), aberturas: Number(data.aberturas ?? 0) + 1 })
    .eq('token_hash', tokenHash)
    .then(undefined, () => undefined);

  return { resume: data.resume as Record<string, unknown>, etapas: (data.etapas ?? {}) as EtapasDoWhatsapp };
}
