/**
 * Regras de texto da conversa da Vel.
 *
 * - `noDashes`: travessão e hífen solto como pontuação deixam o texto com cara de IA. Viram
 *   vírgula; marcador de lista ("- item") vira "• item". Hífen dentro de palavra (e-mail,
 *   bem-estar, Nova Serrana-MG) fica.
 * - `nameFromAnswer` / `looksLikeRole`: decidem se a resposta da pessoa é mesmo um nome ou um
 *   cargo. "Tudo bem?" não pode virar o nome impresso no currículo.
 */

export function noDashes(value: string): string {
  return String(value ?? '')
    .split('\n')
    .map(line => line
      .replace(/^(\s*)[-–—]\s+/, '$1• ')
      .replace(/(\d)\s*[–—]\s*(\d)|(\d)\s+-\s+(\d)/g, (_m, a, b, c, d) => `${a ?? c} a ${b ?? d}`)
      .replace(/\s*[—–]\s*/g, ', ')
      .replace(/\s+-\s+/g, ', ')
      .replace(/,\s*,/g, ',')
      .replace(/,\s*([.!?;:])/g, '$1')
      .replace(/^(\s*(?:•\s+)?),\s*/, '$1')
      .replace(/,\s*$/, ''))
    .join('\n');
}

const norm = (s: string) => s.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Palavras que não aparecem em nome de gente: cumprimentos, perguntas, verbos comuns. */
const NOT_NAME = new Set([
  'tudo', 'bem', 'oi', 'ola', 'opa', 'eai', 'bom', 'boa', 'dia', 'tarde', 'noite', 'obrigado', 'obrigada', 'valeu',
  'sim', 'nao', 'ok', 'certo', 'beleza', 'blz', 'tranquilo', 'legal', 'show', 'claro',
  'como', 'qual', 'quais', 'quem', 'quanto', 'quando', 'onde', 'porque', 'por', 'que', 'oque', 'pq',
  'voce', 'vc', 'eu', 'meu', 'minha', 'nome', 'sou', 'chamo', 'quero', 'queria', 'preciso', 'pode', 'posso',
  'ajuda', 'ajudar', 'curriculo', 'cv', 'vaga', 'emprego', 'trabalho', 'cargo', 'fazer', 'sei', 'nada', 'isso',
  'esta', 'estou', 'ta', 'to', 'tem', 'ter', 'ser', 'vai', 'vou', 'com', 'para', 'pra', 'um', 'uma', 'o', 'a', 'os', 'as',
  'teste', 'testando', 'aqui', 'ai', 'la', 'agora', 'depois', 'ainda', 'mais', 'muito', 'pouco',
]);
const CONNECTORS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'di', 'du', 'del', 'van', 'von']);

/**
 * Nome completo contido na resposta, ou `null` se ela não parece um nome.
 * Aceita "Ana Silva", "meu nome é Ana Silva", "sou a Ana Silva", "me chamo Ana Silva".
 */
export function nameFromAnswer(text: string, allowSingle = false): string | null {
  let t = String(text ?? '').trim().replace(/[.!]+$/, '').trim();
  if (!t || /[?\d@#/:;()[\]{}<>=+*_|\\"]/.test(t) || t.length > 70) return null;
  if (/^(?:mude|mudar|troque|trocar|altere|alterar|adicione|adicionar|inclua|incluir|remova|remover|exclua|excluir|coloque|colocar|escreva|escrever|melhore|melhorar|revise|revisar|sugira|sugerir|abra|abrir|editar|preencher)\b/.test(norm(t))) return null;
  t = t.replace(/^(?:(?:oi|ol[aá]|opa|bom dia|boa tarde|boa noite)[,!.]?\s+)?(?:(?:o\s+)?meu nome (?:é|e|eh)|me chamo|eu sou(?:\s+[oa])?|sou(?:\s+[oa])?)\s+/i, '');
  t = t.replace(/,/g, ' ').replace(/\s{2,}/g, ' ').trim();
  const words = t.split(' ');
  if (words.length < (allowSingle ? 1 : 2) || words.length > 7) return null;
  for (const w of words) {
    if (!/^[\p{L}][\p{L}'’.-]*$/u.test(w)) return null;
    const n = norm(w);
    if (CONNECTORS.has(n)) continue;
    if (NOT_NAME.has(n) || n.replace(/[^a-z]/g, '').length < 2) return null;
  }
  if (CONNECTORS.has(norm(words[0])) || CONNECTORS.has(norm(words[words.length - 1]))) return null;
  return t;
}

const NOT_ROLE_START = /^(?:tudo|oi|ol[aá]|opa|bom dia|boa tarde|boa noite|obrigad|valeu|sim\b|n[aã]o\b|ok\b|como\b|qual\b|quais\b|quem\b|quanto\b|quando\b|onde\b|por ?qu|o que|oque|voc[eê]|vc\b|pode|posso|me ajud|ajud|preciso\b|quero\b|queria\b|gostaria\b|meu\b|minha\b|mude\b|mudar\b|troque\b|trocar\b|altere\b|alterar\b|adicione\b|adicionar\b|remova\b|remover\b|coloque\b|colocar\b|escreva\b|melhore\b|revise\b|sugira\b|abra\b|abrir\b|editar\b|preencher\b|n[aã]o sei|teste)/i;

/** Reject conversation inside a role, without shortening explicit job titles. */
export function isLiteralRole(text: string): boolean {
  const t = String(text ?? '').trim();
  if (t.length < 3 || /[?=\n]/.test(t)) return false;
  if (!/\p{L}{2,}/u.test(t)) return false;
  if (/\b(?:eu|meu|minha|procurando|buscando|procuro|busco|estou|trabalhar|trabalhei|atuei|n[aã]o|talvez|porque|certeza|ou|mas)\b/iu.test(t)) return false;
  if (/^(?:o cargo|a vaga|a fun[cç][aã]o|tchau|at[eé] logo)\b/iu.test(t)) return false;
  return !NOT_ROLE_START.test(norm(t));
}

/** A resposta parece um cargo ("Auxiliar administrativo"), e não uma pergunta ou conversa. */
export function looksLikeRole(text: string): boolean {
  const t = String(text ?? '').trim();
  return t.length <= 60 && t.split(/\s+/).length <= 7 && isLiteralRole(t);
}
