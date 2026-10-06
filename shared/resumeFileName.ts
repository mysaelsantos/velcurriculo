/**
 * Nome de arquivo do curriculo, unico para os tres pontos de download (PDF do motor Canva,
 * DOCX e PDF do motor servidor).
 *
 * O que a versao antiga do cliente fazia — `name.replace(/\s+/g,'-').toLowerCase()` — deixava
 * passar acento (`curriculo-joão-ávila.pdf`) e caracteres que o Windows recusa em nome de
 * arquivo (`Ana / Maria: Souza` virava `curriculo-ana-/-maria:-souza.pdf`). O fallback
 * `|| 'profissional'` tambem nunca disparava: um nome so com espacos vira `"-"`, que e truthy.
 */
/**
 * Letras latinas que o NFD nao decompoe — sem isso elas somem do nome do arquivo e
 * `Strauß` vira `strau`.
 */
const NON_DECOMPOSABLE: Array<[RegExp, string]> = [
  [/ß/g, 'ss'],
  [/æ/gi, 'ae'],
  [/œ/gi, 'oe'],
  [/ø/gi, 'o'],
  [/đ|ð/gi, 'd'],
  [/ł/gi, 'l'],
  [/þ/gi, 'th'],
  [/ħ/gi, 'h'],
  [/ı/g, 'i']
];

export function resumeFileSlug(name: unknown): string {
  let raw = String(name ?? '');
  for (const [pattern, replacement] of NON_DECOMPOSABLE) raw = raw.replace(pattern, replacement);

  const slug = raw
    .normalize('NFD')
    // Marcas combinantes que o NFD separou do caractere base (U+0300-U+036F).
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  return slug || 'profissional';
}

export function resumeFileName(name: unknown, extension: 'pdf' | 'docx' | 'png'): string {
  return `curriculo-${resumeFileSlug(name)}.${extension}`;
}
