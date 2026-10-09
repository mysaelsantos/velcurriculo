/**
 * As funcoes da Vercel rodam como ESM no Node: importacao relativa SEM extensao
 * (`'../shared/a4'`) quebra no carregamento do modulo com ERR_MODULE_NOT_FOUND - e derruba a
 * rota INTEIRA, nao so o trecho que usa o import. O Vite e o tsx aceitam sem extensao, entao
 * nenhum teste local via isso: foi pego em 06/10/2026 so na previa da Vercel
 * (`Cannot find module '/var/task/shared/a4' imported from services/canvaDocument.js`).
 *
 * Este check percorre o grafo de importacoes a partir de cada arquivo de api/ (inclusive os
 * import() dinamicos) e falha se alcancar uma importacao relativa sem extensao.
 * Importacoes so de tipo (`import type`) sao apagadas na compilacao e nao contam.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const raiz = process.cwd();

function arquivosDeApi(dir: string): string[] {
  return readdirSync(dir).flatMap(nome => {
    const p = path.join(dir, nome);
    if (statSync(p).isDirectory()) return arquivosDeApi(p);
    return /\.ts$/.test(nome) ? [p] : [];
  });
}

function resolver(de: string, spec: string): string | null {
  const base = path.resolve(path.dirname(de), spec.replace(/\.js$/, ''));
  for (const candidato of [`${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
    if (existsSync(candidato)) return candidato;
  }
  return null;
}

const IMPORT = /(?:import|export)\s+(type\s+)?(?:[^'"]*?\s+from\s+)?['"](\.{1,2}\/[^'"]+)['"]|import\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g;

const visitados = new Set<string>();
const problemas: string[] = [];

function andar(arquivo: string) {
  if (visitados.has(arquivo)) return;
  visitados.add(arquivo);
  const fonte = readFileSync(arquivo, 'utf8');
  for (const m of fonte.matchAll(IMPORT)) {
    const soTipo = Boolean(m[1]);
    const spec = m[2] || m[3];
    if (soTipo) continue;
    if (!/\.(js|mjs|cjs|json)$/.test(spec)) {
      const linha = fonte.slice(0, m.index).split('\n').length;
      problemas.push(`${path.relative(raiz, arquivo)}:${linha}  '${spec}'`);
    }
    if(spec.endsWith('.json')&&m[2]&&!/^\s+with\s*\{\s*type\s*:\s*['"]json['"]\s*\}/.test(fonte.slice(m.index!+m[0].length))){
      const linha=fonte.slice(0,m.index).split('\n').length;
      problemas.push(`${path.relative(raiz,arquivo)}:${linha} JSON import requires with { type: 'json' } in native Node ESM`);
    }
    const alvo = resolver(arquivo, spec);
    if (alvo) andar(alvo);
  }
}

const entradas = arquivosDeApi(path.join(raiz, 'api'));
entradas.forEach(andar);

console.log(`server-imports: ${entradas.length} rotas, ${visitados.size} arquivos alcancados`);
if (entradas.length < 10 || visitados.size < 40) {
  console.error('server-imports: grafo pequeno demais - o check nao exercitou o servidor');
  process.exit(1);
}
if (problemas.length) {
  console.error(`server-imports: ${problemas.length} importacao(oes) relativa(s) sem extensao (quebram no Node da Vercel):`);
  problemas.forEach(p => console.error(`  ${p}`));
  process.exit(1);
}
console.log('server-imports: nenhuma importacao relativa sem extensao');
