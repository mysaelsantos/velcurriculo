/**
 * Gera public/vel/municipios/<UF>.json (lista de nomes em ordem alfabética) a partir da API de
 * localidades do IBGE. A etapa "Onde você mora?" carrega só o arquivo do estado escolhido.
 * Rodar de novo só quando o IBGE mudar a lista: `npx tsx scripts/gen-municipios.ts`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const URL = 'https://servicodados.ibge.gov.br/api/v1/localidades/municipios?view=nivelado';
const OUT = join(process.cwd(), 'public', 'vel', 'municipios');

const res = await fetch(URL);
if (!res.ok) throw new Error(`IBGE respondeu ${res.status}`);
const rows = (await res.json()) as Array<{ 'municipio-nome': string; 'UF-sigla': string }>;

const byUf = new Map<string, string[]>();
for (const r of rows) {
  const list = byUf.get(r['UF-sigla']) ?? [];
  list.push(r['municipio-nome']);
  byUf.set(r['UF-sigla'], list);
}

mkdirSync(OUT, { recursive: true });
for (const [uf, list] of byUf) {
  writeFileSync(join(OUT, `${uf}.json`), JSON.stringify(list.sort((a, b) => a.localeCompare(b, 'pt-BR'))));
}
console.log(`${rows.length} municípios em ${byUf.size} estados → ${OUT}`);
