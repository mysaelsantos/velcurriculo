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

type Flags = {
  trabalhou?: boolean; semExperiencia?: boolean; opcionaisFila?: string[];
  fotoDecidida?: boolean; resumoDecidido?: boolean; templateEscolhido?: boolean;
};
const OPCIONAL_NO_SITE: Record<string, string> = {
  cursos: 'courses', idiomas: 'langs', endereco: 'address', idade: 'age', estadoCivil: 'marital', cnh: 'cnh',
};

/**
 * O que o cliente ja resolveu no WhatsApp, a partir do estado ATUAL da conversa (mesma regra do
 * bot em automacao-whatsapp/.../linkDoSite.ts etapasDoSite: manter as duas iguais).
 */
export function etapasDasFlags(resume: Record<string, any>, flags: Flags): EtapasDoWhatsapp {
  const feitas = new Set<string>();
  const exps = Array.isArray(resume.experiences) ? resume.experiences : [];
  const bin = exps.length > 0 || flags.trabalhou === true ? 'yes' : flags.trabalhou === false || flags.semExperiencia ? 'no' : null;
  if (bin) feitas.add('bin');
  if (Array.isArray(resume.education) && resume.education.length) feitas.add('edu');
  if (resume.personalInfo?.email) feitas.add('contact');
  if (Array.isArray(flags.opcionaisFila)) {
    const pendentes = new Set(flags.opcionaisFila);
    for (const [passo, etapa] of Object.entries(OPCIONAL_NO_SITE)) if (!pendentes.has(passo)) feitas.add(etapa);
  }
  if (flags.fotoDecidida || resume.personalInfo?.profilePicture) feitas.add('photo');
  if (flags.resumoDecidido || String(resume.summary ?? '').trim()) feitas.add('summary');
  if (flags.templateEscolhido) feitas.add('style');
  return { feitas: [...feitas], bin };
}

export async function curriculoDoWhatsapp(codigo: unknown): Promise<{ resume: Record<string, unknown>; etapas: EtapasDoWhatsapp } | null> {
  if (!codigoValido(codigo)) return null;
  const db = getSupabaseServerClient();
  const tokenHash = hashDoCodigo(codigo);
  const { data, error } = await db
    .from('wa_links_site')
    .select('resume, etapas, conversation_id, expires_at, aberturas')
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

  // Link VIVO: o curriculo ATUAL da conversa (o cliente pode ter continuado no WhatsApp depois
  // de receber o link). A copia gravada com o link so vale se a conversa nao for achada.
  if (data.conversation_id) {
    const { data: sessao } = await db
      .from('wa_curriculos')
      .select('dados, flags')
      .eq('conversation_id', data.conversation_id)
      .maybeSingle();
    const atual = sessao?.dados as Record<string, any> | undefined;
    if (atual?.personalInfo?.name) {
      return { resume: atual, etapas: etapasDasFlags(atual, (sessao?.flags ?? {}) as Flags) };
    }
  }
  return { resume: data.resume as Record<string, unknown>, etapas: (data.etapas ?? {}) as EtapasDoWhatsapp };
}
