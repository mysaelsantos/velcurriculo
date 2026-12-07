import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import jsQR from 'jsqr';
import sharp from 'sharp';
import { buildCanvasDocument, type CanvasNode, type CanvasQrGroupNode } from '../services/canvaDocument.js';
import { createCanvasQrContract, getCanvasQrItems } from '../services/canvaQrContract.js';
import { getResumeQrEntries, qrPngDataUrl } from '../shared/qrContract.js';
import { buildCanvaModel } from '../server/canva/canvaFiles.js';
import { pageSvg } from '../server/canva/svgRender.js';
import {
  MAX_QR_TOTAL, QR_LINK_MAX_URL, QR_PLATFORMS, buildQrLinkUrl, getQrPlatform, normalizeQrUrl, qrPlatformIconFile, searchQrPlatforms,
  type QrPlatform,
} from '../shared/qrPlatforms.js';
import { QR_GLYPHS } from '../shared/qrPlatformGlyphs.js';
import { resumeSnapshotKey } from '../services/resumeSnapshot.js';
import { exigirVivacidade } from './audit-liveness.js';
import type { QrLink, ResumeData } from '../types.js';

/**
 * QR Codes extras (GitHub, Instagram, Behance...): catalogo, busca, URL, lista unica dos dois
 * motores, cartao com ate 4 QRs e — o que mais importa — o codigo CONTINUA LENDO com o selo
 * da plataforma logo acima dele (folga de 4 px no cartao).
 *
 * O esperado vem escrito aqui (URLs, ordem, icones), nao calculado pelo proprio codigo testado.
 * No fim, mutacoes: um verificador que nao acusa nada nao prova nada.
 */

type Falhar = (mensagem: string) => void;

const falhas: string[] = [];
const registrarFalha: Falhar = mensagem => { falhas.push(mensagem); };
let verificacoes = 0;
const igual = (falhar: Falhar, nome: string, obtido: unknown, esperado: unknown) => {
  verificacoes += 1;
  if (JSON.stringify(obtido) !== JSON.stringify(esperado)) falhar(`${nome}: esperado ${JSON.stringify(esperado)}, veio ${JSON.stringify(obtido)}`);
};
const verdade = (falhar: Falhar, nome: string, condicao: boolean) => {
  verificacoes += 1;
  if (!condicao) falhar(nome);
};

/* ---------- catalogo ---------- */

function verificarCatalogo(falhar: Falhar, plataformas: readonly QrPlatform[], glifos: Record<string, string>, arquivoExiste: (arquivo: string) => boolean) {
  const ids = new Set<string>();
  const nomes = new Set<string>();
  for (const p of plataformas) {
    verdade(falhar, `id duplicado: ${p.id}`, !ids.has(p.id));
    verdade(falhar, `nome duplicado: ${p.name}`, !nomes.has(p.name));
    ids.add(p.id);
    nomes.add(p.name);
    verdade(falhar, `${p.id}: id so com letras/numeros (vira nome de arquivo)`, /^[a-z0-9]+$/.test(p.id));
    verdade(falhar, `${p.id}: cor da marca invalida (${p.hex})`, /^#[0-9A-Fa-f]{6}$/.test(p.hex));
    verdade(falhar, `${p.id}: cor do desenho invalida (${p.fg})`, p.fg === '#ffffff' || p.fg === '#111827');
    verdade(falhar, `${p.id}: sem PNG em public/${qrPlatformIconFile(p.id)}`, arquivoExiste(qrPlatformIconFile(p.id)));
    if (p.slug) verdade(falhar, `${p.id}: sem desenho (QR_GLYPHS)`, Boolean(glifos[p.id]) && /^[Mm]/.test(glifos[p.id]));
    else verdade(falhar, `${p.id}: sem slug so o globo proprio ("site") dispensa desenho`, p.id === 'site' && !glifos[p.id]);
    if (p.kind === 'handle') verdade(falhar, `${p.id}: plataforma de usuario precisa de base https`, Boolean(p.base) && p.base!.startsWith('https://'));
    else verdade(falhar, `${p.id}: plataforma de link nao tem base`, !p.base);
    verdade(falhar, `${p.id}: sem texto de exemplo (placeholder)`, p.placeholder.trim().length > 3);
  }
  for (const id of Object.keys(glifos)) verdade(falhar, `desenho orfao em QR_GLYPHS: ${id}`, ids.has(id));
}

console.log('Catalogo');
const publicDir = path.resolve(process.cwd(), 'public');
verificarCatalogo(registrarFalha, QR_PLATFORMS, QR_GLYPHS, arquivo => existsSync(path.join(publicDir, arquivo)));
exigirVivacidade(registrarFalha, 'plataformas no catalogo', QR_PLATFORMS.length, 18);
for (const { id } of QR_PLATFORMS) {
  const meta = await sharp(path.join(publicDir, qrPlatformIconFile(id))).metadata();
  igual(registrarFalha, `${id}: PNG do selo 128x128`, [meta.width, meta.height], [128, 128]);
  const bytes = readFileSync(path.join(publicDir, qrPlatformIconFile(id))).length;
  verdade(registrarFalha, `${id}: PNG pesado demais (${bytes} bytes; vai inteiro em base64 no Word/PDF)`, bytes < 12_000);
}
// As cinco que o dono pediu de cara.
for (const id of ['github', 'instagram', 'behance', 'youtube']) verdade(registrarFalha, `catalogo sem ${id}`, Boolean(getQrPlatform(id)));
verdade(registrarFalha, 'vercel.json precisa levar public/qr/ para as funcoes (senao o servidor gera Word/PNG sem logo)', readFileSync('vercel.json', 'utf8').includes('public/qr/'));

/* ---------- busca ---------- */

console.log('Busca');
const buscar = (q: string) => searchQrPlatforms(q).map(p => p.id);
igual(registrarFalha, 'busca vazia = catalogo inteiro, na ordem', buscar(''), QR_PLATFORMS.map(p => p.id));
igual(registrarFalha, 'so espacos = catalogo inteiro', buscar('   '), QR_PLATFORMS.map(p => p.id));
igual(registrarFalha, 'git', buscar('git'), ['github', 'gitlab']);
igual(registrarFalha, 'GITHUB (caixa)', buscar('GITHUB'), ['github']);
igual(registrarFalha, 'apelido insta', buscar('insta'), ['instagram']);
igual(registrarFalha, 'apelido twitter -> X', buscar('twitter'), ['x']);
igual(registrarFalha, 'apelido fb', buscar('fb'), ['facebook']);
igual(registrarFalha, 'sem acento: portfólio', buscar('portfólio').sort(), ['behance', 'googledrive', 'notion', 'site'].sort());
igual(registrarFalha, 'sem acento: musica', buscar('música'), ['spotify']);
igual(registrarFalha, 'dois nomes: google drive', buscar('google drive'), ['googledrive']);
igual(registrarFalha, 'nada encontrado', buscar('zzzzzz'), []);
verdade(registrarFalha, 'igual ao nome vem antes de "contem"', buscar('x')[0] === 'x');
verdade(registrarFalha, 'prefixo vem antes de contem ("tik" acha TikTok primeiro)', buscar('tik')[0] === 'tiktok');

/* ---------- URL ---------- */

console.log('URL do QR');
const montar = (plataforma: string, entrada: string) => { const r = buildQrLinkUrl(plataforma, entrada); return r.url ?? `ERRO: ${r.error}`; };
const tabela: Array<[string, string, string]> = [
  ['github', 'octocat', 'https://github.com/octocat'],
  ['github', '@octocat', 'https://github.com/octocat'],
  ['github', 'github.com/octocat', 'https://github.com/octocat'],
  ['github', 'https://github.com/octocat/', 'https://github.com/octocat'],
  ['github', 'https://www.github.com/octocat?utm_source=x&tab=repositories', 'https://github.com/octocat?tab=repositories'],
  ['instagram', 'maria.silva', 'https://instagram.com/maria.silva'], // ponto faz parte do usuario, nao e dominio
  ['instagram', '@maria_silva', 'https://instagram.com/maria_silva'],
  ['instagram', 'https://instagram.com/maria?igshid=abc123', 'https://instagram.com/maria'],
  ['tiktok', '@fulano', 'https://tiktok.com/@fulano'],
  ['youtube', '@meucanal', 'https://youtube.com/@meucanal'],
  ['behance', 'mariasilva', 'https://behance.net/mariasilva'],
  ['site', 'seusite.com.br', 'https://seusite.com.br'],
  ['site', 'https://meusite.com/portfolio/', 'https://meusite.com/portfolio'],
  ['site', '//evil.com', 'https://evil.com'],
  ['googledrive', 'https://drive.google.com/file/d/1aBcDeFgHiJkLmNoPqRsTuVwXyZ012345/view?usp=sharing', 'https://drive.google.com/file/d/1aBcDeFgHiJkLmNoPqRsTuVwXyZ012345/view'],
];
for (const [plataforma, entrada, esperado] of tabela) igual(registrarFalha, `${plataforma}: "${entrada}"`, montar(plataforma, entrada), esperado);
// Entradas que NUNCA podem virar QR (nem link clicavel num site publico).
for (const [plataforma, entrada] of [
  ['site', 'javascript:alert(1)'], ['github', 'javascript:alert(1)'], ['site', 'data:text/html,<script>alert(1)</script>'],
  ['site', 'file:///etc/passwd'], ['site', 'ftp://exemplo.com/a'], ['site', 'mailto:a@b.com'], ['site', 'https://'], ['site', 'palavra'],
  ['github', ''], ['github', '   '], ['github', 'a'.repeat(61)], ['github', 'oi!oi'], ['naoexiste', 'x'],
] as Array<[string, string]>) {
  verdade(registrarFalha, `${plataforma}: "${entrada}" deveria ser recusada`, montar(plataforma, entrada).startsWith('ERRO: '));
}
// Limite de legibilidade: 84 passa, 85 nao.
{
  const base = 'https://a.co/';
  const com84 = base + 'x'.repeat(QR_LINK_MAX_URL - base.length);
  const com85 = com84 + 'x';
  igual(registrarFalha, 'URL de 84 caracteres passa', normalizeQrUrl(com84).url, com84);
  verdade(registrarFalha, 'URL de 85 caracteres e recusada', Boolean(normalizeQrUrl(com85).error));
  verdade(registrarFalha, 'a mensagem de erro diz o limite', (normalizeQrUrl(com85).error ?? '').includes(String(QR_LINK_MAX_URL)));
}
// Normalizar duas vezes da o mesmo resultado (o que esta salvo no curriculo e reavaliado a cada render).
for (const [, , esperado] of tabela) igual(registrarFalha, `idempotente: ${esperado}`, normalizeQrUrl(esperado).url, esperado);

/* ---------- lista unica de QRs ---------- */

console.log('Lista de QRs (WhatsApp, LinkedIn e extras)');
const curriculo = (ajustes: Partial<ResumeData> = {}, estilo: Partial<ResumeData['style']> = {}, pessoa: Partial<ResumeData['personalInfo']> = {}): ResumeData => ({
  personalInfo: {
    name: 'Mariana Souza', jobTitle: 'Analista', email: 'mariana@exemplo.com', phone: '(31) 98871-4402', whatsappPhone: '',
    address: 'Belo Horizonte, MG', age: '31', maritalStatus: 'Casada', cnh: 'B', linkedin: 'linkedin.com/in/mariana', profilePicture: '', ...pessoa,
  },
  summary: 'Resumo curto.', experiences: [], education: [], courses: [], languages: [], skills: [],
  style: { template: 'template-modern', color: '#002e9e', showQRCode: true, showLinkedinQr: true, ...estilo },
  ...ajustes,
});
const link = (id: string, platform: string, url: string): QrLink => ({ id, platform, url });
const LI = { id: 'linkedin', label: 'LinkedIn', value: 'https://linkedin.com/in/mariana', color: '#0a66c2', icon: 'linkedin.png' };
const WA = { id: 'whatsapp', label: 'WhatsApp', value: 'https://wa.me/5531988714402', color: '#22c55e', icon: 'whatsapp.png' };

// Curriculo ANTIGO (sem `qrLinks`): exatamente o que os dois motores faziam antes.
igual(registrarFalha, 'antigo: LinkedIn e WhatsApp', getResumeQrEntries(curriculo()), [LI, WA]);
igual(registrarFalha, 'antigo: so LinkedIn', getResumeQrEntries(curriculo({}, { showQRCode: false })), [LI]);
igual(registrarFalha, 'antigo: so WhatsApp', getResumeQrEntries(curriculo({}, { showLinkedinQr: false })), [WA]);
igual(registrarFalha, 'antigo: nenhum', getResumeQrEntries(curriculo({}, { showQRCode: false, showLinkedinQr: false })), []);
igual(registrarFalha, 'antigo: telefone invalido nao gera WhatsApp', getResumeQrEntries(curriculo({}, {}, { phone: '123' })), [LI]);
igual(registrarFalha, 'antigo: sem LinkedIn preenchido', getResumeQrEntries(curriculo({}, {}, { linkedin: '' })), [WA]);
igual(registrarFalha, 'qrLinks vazio = sem extras', getResumeQrEntries(curriculo({ qrLinks: [] })), [LI, WA]);

const gh = link('q1', 'github', 'https://github.com/octocat');
const ig = link('q2', 'instagram', 'https://instagram.com/maria.silva');
const be = link('q3', 'behance', 'https://behance.net/maria');
const yt = link('q4', 'youtube', 'https://youtube.com/@maria');
igual(registrarFalha, 'extra vem depois dos fixos, com o icone da plataforma', getResumeQrEntries(curriculo({ qrLinks: [gh] }, { showQRCode: false })), [
  LI, { id: 'q1', label: 'GitHub', value: 'https://github.com/octocat', color: '#181717', icon: 'qr/github.png' },
]);
igual(registrarFalha, 'ordem da pessoa preservada', getResumeQrEntries(curriculo({ qrLinks: [ig, gh] }, { showQRCode: false, showLinkedinQr: false })).map(e => e.id), ['q2', 'q1']);
// Teto: o excedente (sempre o fim da lista) sai; os fixos nao.
igual(registrarFalha, `teto de ${MAX_QR_TOTAL}: fixos + 3 extras`, getResumeQrEntries(curriculo({ qrLinks: [gh, ig, be] })).map(e => e.id), ['linkedin', 'whatsapp', 'q1', 'q2']);
igual(registrarFalha, `teto de ${MAX_QR_TOTAL}: 4 extras sem fixos`, getResumeQrEntries(curriculo({ qrLinks: [gh, ig, be, yt, link('q5', 'x', 'https://x.com/maria')] }, { showQRCode: false, showLinkedinQr: false })).map(e => e.id), ['q1', 'q2', 'q3', 'q4']);
// Extras invalidos ficam de fora (melhor sem o QR do que um QR ilegivel ou perigoso num arquivo pago).
const ruins: QrLink[] = [
  link('r1', 'naoexiste', 'https://exemplo.com/a'),
  link('r2', 'github', 'javascript:alert(1)'),
  link('r3', 'github', `https://github.com/${'x'.repeat(80)}`),
  link('r4', 'github', ''),
  link('r5', 'site', 'ftp://exemplo.com'),
];
igual(registrarFalha, 'extras invalidos nao entram', getResumeQrEntries(curriculo({ qrLinks: [...ruins, gh] }, { showQRCode: false, showLinkedinQr: false })).map(e => e.id), ['q1']);
igual(registrarFalha, 'id repetido ganha id novo (chave do React)', new Set(getResumeQrEntries(curriculo({ qrLinks: [gh, { ...ig, id: 'q1' }] }, { showQRCode: false, showLinkedinQr: false })).map(e => e.id)).size, 2);
// O mesmo conteudo nos dois motores.
const comExtras = curriculo({ qrLinks: [gh, ig] });
const ocultos=curriculo({qrLinks:[{...gh,enabled:false},{...ig,enabled:false}]},{showQRCode:false,showLinkedinQr:false});
igual(registrarFalha,'QRs ocultos preservam links sem aparecer na lista de renderização',getResumeQrEntries(ocultos),[]);
igual(registrarFalha,'prévia não monta QRs ocultos',getCanvasQrItems(ocultos),[]);
igual(registrarFalha,'contrato de QR oculto não cria o card',createCanvasQrContract(ocultos),null);
igual(registrarFalha,'ocultar não altera as URLs armazenadas',ocultos.qrLinks?.map(link=>link.url),[gh.url,ig.url]);
igual(registrarFalha,'reativar exibe novamente o mesmo link',getResumeQrEntries({...ocultos,qrLinks:[{...gh,enabled:true},{...ig,enabled:false}]}).map(entry=>entry.id),['q1']);
igual(registrarFalha, 'Canva usa a mesma lista', getCanvasQrItems(comExtras).map(i => [i.id, i.value, i.iconSrc]), getResumeQrEntries(comExtras).map(e => [e.id, e.value, `/${e.icon}`]));
// Premissa do desenho: [] e ausente NAO tem o mesmo hash — por isso a chave e apagada, nunca zerada.
verdade(registrarFalha, 'premissa: qrLinks [] muda o hash de "mesma versao" (por isso a chave e apagada)', resumeSnapshotKey(curriculo({ qrLinks: [] })) !== resumeSnapshotKey(curriculo()));
verdade(registrarFalha, 'curriculo antigo nao ganha chave nenhuma ao passar pelos QRs', !('qrLinks' in curriculo()) && resumeSnapshotKey(curriculo()) === resumeSnapshotKey(curriculo()));

/* ---------- cartao no documento ---------- */

console.log('Cartao com 1 a 4 QRs, nos 3 templates');
const TEMPLATES: Array<ResumeData['style']['template']> = ['template-modern', 'template-classic', 'template-minimalist'];
const percorrer = (nodes: CanvasNode[], visitar: (node: CanvasNode) => void) => { for (const n of nodes) { visitar(n); if (n.type === 'group') percorrer(n.children, visitar); } };
const texto = (n: number) => Array.from({ length: n }, (_, i) => `Responsável pela atividade ${i + 1} do setor administrativo e financeiro da empresa`).join('\n');

for (const template of TEMPLATES) {
  for (const extras of [[gh], [gh, ig], [gh, ig, be], [gh, ig, be, yt]]) {
    const resume = curriculo({
      qrLinks: extras,
      summary: 'Profissional com experiência em rotinas administrativas, atendimento ao cliente e organização de documentos, com boa comunicação e vontade de aprender. '.repeat(3),
      experiences: [1, 2, 3].map(i => ({ id: `e${i}`, jobTitle: `Cargo ${i}`, company: `Empresa ${i}`, location: 'BH', startDate: '2020', endDate: 'Atual', description: texto(5) })),
      skills: ['Excel', 'Atendimento', 'Organização', 'Comunicação'],
    }, { template, showQRCode: false, showLinkedinQr: false });
    const rotulo = `${template.replace('template-', '')} com ${extras.length} QR(s)`;
    const contrato = createCanvasQrContract(resume);
    verdade(registrarFalha, `${rotulo}: sem contrato`, Boolean(contrato));
    if (!contrato) continue;
    igual(registrarFalha, `${rotulo}: largura do cartao = 87N+5`, contrato.width, 87 * extras.length + 5);
    igual(registrarFalha, `${rotulo}: altura do cartao igual a de sempre`, contrato.height, 116);
    verdade(registrarFalha, `${rotulo}: cartao dentro da folha (x >= 40)`, contrato.x >= 40);

    const doc = buildCanvasDocument(resume);
    const cartao = doc.pages[0].nodes.find((n): n is CanvasQrGroupNode => n.type === 'qrGroup');
    verdade(registrarFalha, `${rotulo}: nao achou o cartao no documento`, Boolean(cartao));
    if (!cartao) continue;
    igual(registrarFalha, `${rotulo}: itens do cartao`, cartao.items.map(i => i.iconSrc), extras.map(e => `/qr/${e.platform}.png`));
    // Nenhum texto/linha invade a zona de seguranca do cartao (o que as suites antigas medem para 1 e 2).
    const zona = cartao.metrics.safeZone;
    percorrer(doc.pages[0].nodes, node => {
      if (node.type === 'qrGroup' || node.id === 'header-bg') return;
      if (node.type === 'group' && node.children.length) return; // os filhos sao testados
      const l = node.x, r = node.x + node.width, t = node.y, b = node.y + Math.max(node.height, node.type === 'line' ? 1 : 0);
      const invade = l < zona.right && r > zona.left && t < zona.bottom && b > zona.top;
      verdade(registrarFalha, `${rotulo}: "${node.id}" invade a zona do cartao`, !invade);
    });
  }
}

/* ---------- servidor: o SVG que vira Word/PNG/PDF no bot e nas rotas leva o selo e o QR de cada um ---------- */

console.log('Servidor (SVG da pagina)');
{
  const imagens = (svg: string) => (svg.match(/<image [^>]*href="data:image\/png;base64,/g) || []).length;
  const svgDe = async (resume: ResumeData, ajustar?: (card: CanvasQrGroupNode) => void) => {
    const modelo = await buildCanvaModel(resume);
    const card = modelo.pages[0].nodes.find((n): n is CanvasQrGroupNode => n.type === 'qrGroup');
    if (card && ajustar) ajustar(card);
    return { svg: pageSvg(modelo, 0, new Map()), itens: card?.items.length ?? 0 };
  };
  const quatro = curriculo({ qrLinks: [gh, ig] }, { template: 'template-modern' });
  const antigo = await svgDe(curriculo());
  const novo = await svgDe(quatro);
  const semQr=await svgDe(ocultos);
  igual(registrarFalha,'arquivo do servidor não desenha QRs ocultos',[semQr.itens,imagens(semQr.svg)],[0,0]);
  igual(registrarFalha, 'antigo: 2 QRs = 2 selos + 2 codigos', [antigo.itens, imagens(antigo.svg)], [2, 4]);
  igual(registrarFalha, 'com 2 extras: 4 QRs = 4 selos + 4 codigos', [novo.itens, imagens(novo.svg)], [4, 8]);
  // Mutacao: selo que nao existe em public/ some em silencio do arquivo pago — o teste tem de acusar.
  const semSelo = await svgDe(quatro, card => { card.items[2].iconSrc = '/qr/nao-existe.png'; });
  igual(registrarFalha, 'mutacao pega: um selo ausente derruba uma imagem', imagens(semSelo.svg), 7);
}

/* ---------- escaneabilidade: o selo logo acima do QR nao pode atrapalhar a leitura ---------- */

console.log('Escaneabilidade (selo 20 px a 4 px do QR, como no cartao)');
{
  // Medidas do cartao (canvaTemplateSpecs: padding 10, selo 20, folga 4, QR 72) e o export em pixelRatio 2.
  const ESCALA = 2;
  const PADDING = 10, SELO = 20, FOLGA = 4, QR = 72;
  const largura = (PADDING * 2 + QR) * ESCALA;
  const altura = (PADDING * 2 + SELO + FOLGA + QR) * ESCALA;

  /** `danoPx`: faixa preta sobre o topo do QR, so para provar que a leitura sabe falhar. */
  async function decodificar(plataforma: QrPlatform, valor: string, folga = FOLGA, danoPx = 0): Promise<string | null> {
    const dataUrl = await qrPngDataUrl(valor);
    if (!dataUrl) return null;
    const qrPng = Buffer.from(dataUrl.split(',')[1], 'base64');
    let qr = await sharp(qrPng).resize(QR * ESCALA, QR * ESCALA, { kernel: 'nearest' }).png().toBuffer();
    if (danoPx > 0) {
      const faixa = await sharp({ create: { width: QR * ESCALA, height: danoPx * ESCALA, channels: 4, background: '#000000' } }).png().toBuffer();
      qr = await sharp(qr).composite([{ input: faixa, left: 0, top: 0 }]).png().toBuffer();
    }
    const selo = await sharp(path.join(publicDir, qrPlatformIconFile(plataforma.id))).resize(SELO * ESCALA, SELO * ESCALA).png().toBuffer();
    const cartao = await sharp({ create: { width: largura, height: altura, channels: 4, background: '#ffffff' } })
      .composite([
        { input: selo, left: PADDING * ESCALA + ((QR - SELO) / 2) * ESCALA, top: PADDING * ESCALA },
        { input: qr, left: PADDING * ESCALA, top: (PADDING + SELO + folga) * ESCALA },
      ])
      .raw().toBuffer({ resolveWithObject: true });
    const lido = jsQR(new Uint8ClampedArray(cartao.data), cartao.info.width, cartao.info.height);
    return lido?.data ?? null;
  }

  let lidos = 0;
  for (const plataforma of QR_PLATFORMS) {
    const entrada = plataforma.kind === 'handle' ? 'usuario.exemplo' : 'https://exemplo.com.br/meu-perfil/abc123';
    const valor = buildQrLinkUrl(plataforma.id, entrada).url as string;
    const lido = await decodificar(plataforma, valor);
    igual(registrarFalha, `${plataforma.id}: o QR com o selo em cima le o link certo`, lido, valor);
    if (lido === valor) lidos += 1;
  }
  exigirVivacidade(registrarFalha, 'selos decodificados', lidos, QR_PLATFORMS.length);
  // Controle: a comparacao e de TEXTO, nao de "leu alguma coisa" — um link diferente tem de dar diferente.
  const github = getQrPlatform('github')!;
  verdade(registrarFalha, 'controle: o decodificador devolve o texto do QR (nao um valor fixo)', (await decodificar(github, 'https://github.com/octocat')) !== (await decodificar(github, 'https://github.com/outra-pessoa')));
  // Mutacao: um QR com o topo coberto (30 px de 72) NAO pode ler. Se lesse, este teste nao provaria nada.
  const intacto = await decodificar(github, 'https://github.com/octocat');
  const danificado = await decodificar(github, 'https://github.com/octocat', FOLGA, 30);
  igual(registrarFalha, 'controle: o QR intacto le', intacto, 'https://github.com/octocat');
  verdade(registrarFalha, 'mutacao pega: QR com o topo coberto deveria deixar de ler', danificado !== 'https://github.com/octocat');
  console.log(`  pega: QR danificado nao le (${danificado === null ? 'nenhum QR achado' : 'leu outro texto'})`);
}

/* ---------- mutacoes: os verificadores sabem falhar? ---------- */

console.log('Mutacoes (cada uma PRECISA ser pega)');
{
  const exigirPego = (nome: string, executar: (falhar: Falhar) => void) => {
    const pegas: string[] = [];
    executar(m => pegas.push(m));
    verificacoes += 1;
    if (!pegas.length) registrarFalha(`mutacao NAO pega: ${nome} — o verificador nao acusou nada, entao o verde nao prova isso.`);
    else console.log(`  pega: ${nome} (${pegas.length} falha(s) acusadas)`);
  };
  const existe = (arquivo: string) => existsSync(path.join(publicDir, arquivo));

  const controle: string[] = [];
  verificarCatalogo(m => controle.push(m), QR_PLATFORMS, QR_GLYPHS, existe);
  igual(registrarFalha, 'controle: o catalogo real nao acusa nada', controle, []);

  exigirPego('id repetido no catalogo', falhar => verificarCatalogo(falhar, [...QR_PLATFORMS, { ...QR_PLATFORMS[0] }], QR_GLYPHS, existe));
  exigirPego('PNG do selo ausente', falhar => verificarCatalogo(falhar, QR_PLATFORMS, QR_GLYPHS, arquivo => arquivo !== qrPlatformIconFile('github') && existe(arquivo)));
  exigirPego('desenho da plataforma ausente', falhar => { const { github: _g, ...semGithub } = QR_GLYPHS; verificarCatalogo(falhar, QR_PLATFORMS, semGithub, existe); });
  exigirPego('desenho orfao (plataforma que nao esta no catalogo)', falhar => verificarCatalogo(falhar, QR_PLATFORMS, { ...QR_GLYPHS, fantasma: 'M0 0h1v1z' }, existe));
  exigirPego('cor da marca invalida', falhar => verificarCatalogo(falhar, QR_PLATFORMS.map((p, i) => (i === 0 ? { ...p, hex: 'vermelho' } : p)), QR_GLYPHS, existe));
  exigirPego('plataforma de usuario sem base', falhar => verificarCatalogo(falhar, QR_PLATFORMS.map(p => (p.id === 'github' ? { ...p, base: undefined } : p)), QR_GLYPHS, existe));
}

exigirVivacidade(registrarFalha, 'verificacoes executadas', verificacoes, 250);

if (falhas.length) {
  console.log(`qr-platforms: ${falhas.length} FALHA(S)`);
  for (const f of falhas) console.log(`  FAIL ${f}`);
  process.exit(1);
}
console.log(`qr-platforms: ${verificacoes} verificações PASS`);
