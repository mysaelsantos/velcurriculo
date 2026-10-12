/** A command value, never a birth year or a duration. Empty means explicit removal. */
export function parseVelAge(raw: unknown): string | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const value = String(raw).trim().toLocaleLowerCase('pt-BR').replace(/\s+anos?(?:\s+de\s+idade)?$/, '').trim();
  if (!value) return '';
  let n: number;
  if (/^\d{1,2}$/.test(value)) n = Number(value);
  else {
    const units: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, três: 3, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9 };
    const teens: Record<string, number> = { dez: 10, onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezasseis: 16, dezessete: 17, dezoito: 18, dezenove: 19 };
    const tens: Record<string, number> = { vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90 };
    const parts = value.split(' e ');
    n = teens[value] ?? (parts.length === 1 ? tens[value] : parts.length === 2 && tens[parts[0]] && units[parts[1]] ? tens[parts[0]] + units[parts[1]] : NaN);
  }
  return Number.isInteger(n) && n >= 14 && n <= 99 ? String(n) : null;
}

/** Import-only normalization: keep the complete age value, never truncate or
 * infer it from a birth year, duration or unrelated numbers in the document. */
export function normalizeImportedAge(raw: unknown): string {
  if(typeof raw!=='string'&&typeof raw!=='number')return '';
  let value=String(raw).replace(/\s+/g,' ').trim().replace(/^idade\s*[:=]\s*/i,'')
    .replace(/\s*(?:anos?\s*)+(?:de\s+idade)?$/i,'').trim();
  if(/^\d+$/.test(value))value=String(Number(value));
  return parseVelAge(value)??'';
}
