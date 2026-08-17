import { buildCanvasDocument, type CanvasNode, type CanvasTextNode } from '../services/canvaDocument.js';
import { exigirVivacidade } from './audit-liveness.js';
import type { ResumeData } from '../types.js';

const failures: string[] = [];
const fail = (message: string) => {
  failures.push(message);
  console.log(`  FALHA: ${message}`);
};

const coletarTexto = (nodes: CanvasNode[]): CanvasTextNode[] => nodes.flatMap(node => {
  if (node.type === 'text') return [node];
  if (node.type === 'group') return coletarTexto(node.children);
  return [];
});

const baseResume = (descricao: string, experiencias = 3): ResumeData => ({
  personalInfo: {
    name: 'Mariana Silva', jobTitle: 'Analista', email: 'm@e.com', phone: '(11) 98888-7777',
    whatsappPhone: '(11) 97777-6666', address: 'São Paulo, SP', age: '29', maritalStatus: 'Solteira',
    cnh: 'B', linkedin: 'linkedin.com/in/mariana', profilePicture: ''
  },
  summary: 'Resumo curto.',
  experiences: Array.from({ length: experiencias }, (_, index) => ({
    id: `exp-${index}`, jobTitle: `Cargo ${index + 1}`, company: 'Empresa', location: 'SP',
    startDate: '2021', endDate: 'Atual', description: descricao
  })),
  education: [{ id: 'e1', degree: 'Administração', institution: 'Universidade', startDate: '2017', endDate: '2020' }],
  courses: [], languages: [], skills: [],
  style: { template: 'template-modern', color: '#002e9e', showQRCode: true, showLinkedinQr: true }
});

// A4 — bullets separados por \n atravessando a quebra de pagina.
console.log('A4: quebras de linha atraves da virada de pagina');
{
  const bullets = Array.from({ length: 16 }, (_, index) => `• Responsavel pela atividade ${index + 1} do setor administrativo`);
  const descricao = bullets.join('\n');
  const doc = buildCanvasDocument(baseResume(descricao, 3));

  const fragmentos = doc.pages.flatMap((page, indice) => coletarTexto(page.nodes)
    .filter(node => node.id.startsWith('exp-desc-'))
    .map(node => ({ pagina: indice + 1, node })));

  console.log(`  paginas: ${doc.pages.length} | nos de descricao: ${fragmentos.length}`);

  const divididos = fragmentos.filter(item => item.node.id.includes('-cont-'));
  console.log(`  fragmentos de continuacao: ${divididos.length}`);
  if (divididos.length === 0) fail('o cenario nao dividiu nenhum bloco; o teste perdeu o proposito.');

  for (const item of fragmentos) {
    const quebras = (String(item.node.rawText || '').match(/\n/g) || []).length;
    const linhas = item.node.layout?.lines?.length ?? 0;
    console.log(`    p${item.pagina} ${item.node.id.padEnd(28)} rawBreaks=${String(quebras).padStart(2)} linhas=${linhas}`);
    // Cada bullet e um paragrafo: um fragmento com N linhas renderizadas de bullets distintos
    // precisa carregar N-1 quebras no rawText.
    if (linhas > 1 && quebras === 0) {
      fail(`${item.node.id}: ${linhas} linhas e nenhuma quebra no rawText — os bullets viraram texto corrido.`);
    }
  }

  // Nenhum bullet pode ter sumido ou se fundido com o vizinho. Sao 3 experiencias, cada uma
  // com a lista inteira.
  const experiencias = 3;
  const esperados = bullets.length * experiencias;
  const textoTotal = fragmentos.map(item => item.node.rawText || '').join('\n');
  for (let index = 0; index < bullets.length; index += 1) {
    if (!textoTotal.includes(`atividade ${index + 1} do setor`)) fail(`o bullet ${index + 1} sumiu na divisao.`);
  }
  const bulletsNoTexto = (textoTotal.match(/•/g) || []).length;
  console.log(`  bullets preservados: ${bulletsNoTexto}/${esperados} (${bullets.length} por experiencia x ${experiencias})`);
  if (bulletsNoTexto !== esperados) fail(`esperava ${esperados} bullets, contei ${bulletsNoTexto}.`);
}

// Caso extremo do plano: descricao com 400 linhas.
console.log('\nA4b: descricao com 400 quebras');
{
  const descricao = Array.from({ length: 400 }, (_, index) => `Linha ${index + 1}`).join('\n');
  const doc = buildCanvasDocument(baseResume(descricao, 1));
  const nos = doc.pages.flatMap(page => coletarTexto(page.nodes).filter(node => node.id.startsWith('exp-desc-')));
  const linhasRenderizadas = nos.reduce((total, node) => total + (node.layout?.lines?.length ?? 0), 0);
  const textoTotal = nos.map(node => node.rawText || '').join('\n');
  const preservadas = (textoTotal.match(/Linha \d+/g) || []).length;

  console.log(`  paginas: ${doc.pages.length} | nos: ${nos.length} | linhas renderizadas: ${linhasRenderizadas} | "Linha N" encontradas: ${preservadas}`);
  if (preservadas !== 400) fail(`esperava as 400 linhas preservadas, encontrei ${preservadas}.`);
  if (linhasRenderizadas < 300) fail(`so ${linhasRenderizadas} linhas foram renderizadas; o texto foi comprimido em paragrafo corrido.`);
}

// A largura estreitada para desviar do cartao de QR nao pode viajar para uma pagina que nem
// tem cartao — era o que deixava uma faixa vazia a direita na continuacao do bloco.
console.log('\nA4c: continuacao recupera a largura cheia fora da pagina do QR');
{
  const bullets = Array.from({ length: 10 }, (_, index) => `• Responsavel pela atividade ${index + 1} do setor, com acompanhamento de indicadores`).join('\n');
  const doc = buildCanvasDocument(baseResume(bullets, 3));

  doc.pages.forEach((page, indice) => {
    const temCartao = page.nodes.some(node => node.type === 'qrGroup');
    const estreitados = coletarTexto(page.nodes).filter(node => node.qrUnrestricted);
    console.log(`  pagina ${indice + 1}: cartao de QR=${temCartao ? 'sim' : 'nao'} | nos ainda estreitados: ${estreitados.length}`);
    if (!temCartao && estreitados.length) {
      fail(`pagina ${indice + 1} nao tem cartao de QR mas ${estreitados.length} no(s) seguem com a largura reduzida (ex.: ${estreitados[0].id} com ${estreitados[0].width.toFixed(0)}px em vez de ${estreitados[0].qrUnrestricted!.width.toFixed(0)}px).`);
    }
  });

  // O caso concreto: a continuacao precisa ter a mesma largura do bloco original.
  //
  // A referencia NAO pode ser a largura do `exp-desc-0` como ele esta na pagina 1: essa e
  // justamente a pagina do cartao de QR, onde o no pode estar legitimamente estreitado.
  // Comparar contra um valor ja reduzido aprovaria uma continuacao igualmente reduzida —
  // que e exatamente o defeito. Quando o no foi estreitado, `qrUnrestricted` guarda a
  // largura natural, e e ela que vale como referencia de largura cheia.
  const original = coletarTexto(doc.pages[0].nodes).find(node => node.id === 'exp-desc-0');
  if (!original) {
    // Sem portao de veracidade: antes um `larguraOriginal &&` fazia a checagem inteira
    // sumir em silencio se o no nao fosse encontrado.
    fail('exp-desc-0 nao existe na pagina 1; a referencia de largura cheia sumiu e a comparacao abaixo nao mede nada.');
  }
  const larguraOriginal = original ? (original.qrUnrestricted?.width ?? original.width) : 0;
  if (original) {
    console.log(`  referencia de largura cheia: ${larguraOriginal.toFixed(0)}px${original.qrUnrestricted ? ' (largura natural; o no esta estreitado pelo QR)' : ''}`);
  }

  const continuacoes = doc.pages.flatMap(page => coletarTexto(page.nodes)).filter(node => node.id.includes('-cont-'));
  exigirVivacidade(fail, 'A4c precisa de bloco de continuacao para comparar largura', continuacoes.length);
  for (const node of continuacoes) {
    console.log(`  ${node.id.padEnd(28)} width=${node.width.toFixed(0)} (bloco inteiro: ${larguraOriginal.toFixed(0)})`);
    if (original && node.width < larguraOriginal - 1) {
      fail(`${node.id} ficou com ${node.width.toFixed(0)}px contra ${larguraOriginal.toFixed(0)}px do bloco inteiro.`);
    }
  }
}

console.log('');
if (failures.length) {
  console.error(`canva-split-audit: ${failures.length} falha(s).`);
  failures.forEach(message => console.error(`  - ${message}`));
  process.exit(1);
}
console.log('canva-split-audit: todas as assercoes passaram.');
