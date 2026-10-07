/**
 * Regras de texto do ditado por voz — puras (sem DOM, sem rede), usadas pelo navegador, pelo
 * servidor e pelos testes (`npm run test:voice`).
 *
 * Cada função aqui existe por causa de um defeito OBSERVADO nas medições do whisper-lab
 * (whisper-lab/VERIFICACAO-2026-10-07.md), não por capricho:
 *  - `holdPartial`   — o texto parcial encolhia para "Olá," a cada passada do modelo e piscava;
 *  - `fixDomainWords`— whisper-tiny/base escrevem "corrículo"/"corrícolo" em vez de "currículo";
 *  - `looksLikeSubtitleJunk` — o Whisper inventa créditos de legenda quando só ouve ruído;
 *  - `composeDictation` — o texto ditado precisa entrar na barra respeitando o que a pessoa já
 *    digitou antes e depois do cursor.
 */

/** Texto que o usuário vê enquanto a passada do modelo ainda está rodando: nunca encolhe. */
export function holdPartial(current: string, incoming: string, final = false): string {
  if (final) return incoming; // a passada terminou: o resultado dela vale, mesmo que seja menor
  if (!incoming) return current; // delta vazio não apaga o que já apareceu
  return incoming.length >= current.length ? incoming : current;
}

const stripAccents = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Distância de edição (Levenshtein) entre duas palavras curtas. */
export function editDistance(a: string, b: string): number {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j += 1) rows[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + cost);
    }
  }
  return rows[a.length][b.length];
}

/** Nomes próprios do produto que o modelo costuma escrever em minúsculas. */
const BRAND_WORDS: Record<string, string> = {
  excel: 'Excel',
  linkedin: 'LinkedIn',
  whatsapp: 'WhatsApp',
  powerpoint: 'PowerPoint',
  cnh: 'CNH',
  pdf: 'PDF',
};

const matchCase = (original: string, fixed: string) => {
  if (original.length > 1 && original === original.toUpperCase()) return fixed.toUpperCase();
  if (original[0] && original[0] !== original[0].toLowerCase()) return fixed[0].toUpperCase() + fixed.slice(1);
  return fixed;
};

/**
 * Corrige a palavra central do produto e grafias de marcas. "corrículo", "corrícolo", "curriculo" e
 * "curriculum" (o `whisper-base` escreve assim) viram "currículo" (até 2 letras de diferença, plural
 * preservado). Ficam como estão: "curriculum vitae" (é outra expressão) e "círculo" (distância maior).
 */
export function fixDomainWords(text: string): string {
  return text.replace(/\p{L}+/gu, (word, offset: number, whole: string) => {
    const key = stripAccents(word.toLowerCase());
    if (BRAND_WORDS[key]) return BRAND_WORDS[key];

    const plural = key.endsWith('s') && key.length > 7 ? 's' : '';
    const base = plural ? key.slice(0, -1) : key;
    // Termina em "o"/"um" (não pega "curricular", palavra legítima) e aceita 3 trocas só com "rr"
    // ("corrícolgo", visto no whisper-base); sem "rr" a tolerância é 2.
    const endsLikeCurriculo = base.endsWith('o') || base.endsWith('um');
    const tolerance = base.includes('rr') ? 3 : 2;
    if (base.length >= 7 && base.length <= 10 && base[0] === 'c' && endsLikeCurriculo && editDistance(base, 'curriculo') <= tolerance) {
      if (/^\s+vitae\b/i.test(whole.slice(offset + word.length))) return word;
      return matchCase(word, `currículo${plural}`);
    }
    return word;
  });
}

/**
 * Os créditos de legenda vêm como o texto INTEIRO do trecho, então os que começam com palavra comum
 * ("Legendas ...") só valem no início: "trabalhei com legendas de filmes" é fala legítima.
 */
const SUBTITLE_JUNK = [
  /^\s*legendas?\s+(pela\s+comunidade|por\s+\S+)/i,
  /amara\.org/i,
  /subtitles?\s+by/i,
  /^\s*tradu[cç][aã]o\s+e\s+legendas?/i,
  /inscreva-?se\s+(no|em)\s+(o\s+)?canal/i,
  /curta\s+e\s+compartilhe/i,
];

/** Créditos de legenda que o Whisper "ouve" no ruído. Só frases inequívocas — nunca palavras comuns. */
export const looksLikeSubtitleJunk = (text: string) => SUBTITLE_JUNK.some((re) => re.test(text));

/** Anotações que o Whisper põe no lugar de fala: "[Música]", "(risos)", "[BLANK_AUDIO]", "♪". */
const ANNOTATIONS = /\[(?:m[uú]sica|aplausos|risos|ru[ií]do|sil[eê]ncio|blank_audio|inaud[ií]vel)[^\]]*\]|\((?:m[uú]sica|aplausos|risos|ru[ií]do|sil[eê]ncio)\)|[♪♫]+/gi;

/** Tira anotações do modelo, corrige o vocabulário do produto e descarta crédito de legenda inventado. */
export function cleanTranscript(raw: string): string {
  const text = fixDomainWords(raw.replace(ANNOTATIONS, ' ').replace(/\s+/g, ' ').trim());
  return looksLikeSubtitleJunk(text) ? '' : text;
}

const cleanPiece = (value: string) => value.replace(/\s+/g, ' ').trim();
const upperFirst = (value: string) => (value ? value[0].toUpperCase() + value.slice(1) : value);

export type DictationAnchor = {
  /** Texto da barra antes do cursor quando o ditado começou. */
  before: string;
  /** Texto da barra depois do cursor (ou da seleção) quando o ditado começou. */
  after: string;
};

/**
 * Monta o valor da barra: o que havia antes + frases fechadas + cauda instável + o que havia depois.
 * Devolve também onde o cursor deve ficar (logo depois do texto ditado).
 */
export function composeDictation(anchor: DictationAnchor, phrases: string[], tentative = ''): { value: string; caret: number } {
  const dictated = [...phrases, tentative].map(cleanPiece).filter(Boolean).join(' ');
  if (!dictated) return { value: anchor.before + anchor.after, caret: anchor.before.length };

  const { before, after } = anchor;
  const startsSentence = !before.trim() || /[.!?]\s*$/.test(before) || /\n\s*$/.test(before);
  const gapBefore = before && !/\s$/.test(before) ? ' ' : '';
  const head = before + gapBefore + (startsSentence ? upperFirst(dictated) : dictated);
  const gapAfter = after && !/^[\s,.;:!?)]/.test(after) ? ' ' : '';
  return { value: head + gapAfter + after, caret: head.length };
}
