import { pdfFontSupports } from './pdfFonts.js';

/**
 * Caracteres que a fonte ativa nao desenha saem como lixo (WinAnsi) ou como `.notdef`
 * (retangulo vazio, no caso das TTF embutidas). Aqui cada um vira o equivalente legivel mais
 * proximo; o que nao tem equivalente e removido.
 *
 * A tabela e consultada **somente quando a fonte nao cobre o caractere**. Isso importa: aspas
 * curvas, `·`, `×`, `–` e `—` estao no WinAnsi e precisam chegar ao PDF como o usuario
 * escreveu — trocar por `"` ou `-` mudaria a aparencia do curriculo sem motivo.
 */
const FALLBACKS: Array<[string, string]> = [
  ['→⇒⇨➡➔➜➞⟶⮕', '->'],
  ['←⇐⟵⬅', '<-'],
  ['↔⇔', '<->'],
  ['✓✔☑✅', '•'],
  ['✗✘☒❌✖', 'x'],
  ['★☆⭐✭✹', '*'],
  ['▪▫◦‣⁃●○■□∙', '•'],
  ['‐‑‒―−', '-'],
  ['‘’‛′', "'"],
  ['“”‟″', '"'],
  ['…', '...'],
  ['        ', ' '],
  ['⁄', '/'],
  ['×', 'x'],
  ['≤', '<='],
  ['≥', '>='],
  ['≠', '!='],
  ['≈', '~'],
  ['™', '(TM)'],
  ['℠', '(SM)']
];

const FALLBACK_BY_CHAR = new Map<string, string>();
for (const [chars, replacement] of FALLBACKS) {
  for (const char of chars) FALLBACK_BY_CHAR.set(char, replacement);
}

/**
 * Remove caracteres de controle ilegais e resolve o que a fonte ativa nao desenha.
 * Preserva `\n`, `\r` e `\t`, que o chamador normaliza depois.
 */
export function sanitizePdfText(value: string): string {
  let output = '';

  for (const char of value) {
    if (char === '\n' || char === '\r' || char === '\t') {
      output += char;
      continue;
    }

    const codePoint = char.codePointAt(0);
    if (codePoint === undefined) continue;
    // Controles C0/C1 nunca sao imprimiveis.
    if (codePoint < 0x20 || (codePoint >= 0x7f && codePoint <= 0x9f)) continue;

    // A fonte desenha: passa intacto, mesmo sendo um caractere "exotico".
    if (pdfFontSupports(codePoint)) {
      output += char;
      continue;
    }

    const fallback = FALLBACK_BY_CHAR.get(char);
    if (fallback === undefined) continue;
    // O substituto tambem precisa ser desenhavel (`•` cai fora se a fonte for limitada).
    output += [...fallback].every(replacement => pdfFontSupports(replacement.codePointAt(0)!))
      ? fallback
      : '';
  }

  return output;
}
