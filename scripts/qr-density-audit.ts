import QRCode from 'qrcode';
import sharp from 'sharp';
import jsQR from 'jsqr';
import { normalizeWhatsappUrl, normalizeLinkedinUrl, generateCanvasQrDataUrl } from '../services/canvaQrContract.js';
import { getCanvasTemplateSpec } from '../services/canvaTemplateSpecs.js';
import { A4_WIDTH_PX } from '../shared/a4.js';
import { buildLinkedinQrUrl, buildWhatsappQrUrl, QR_ERROR_CORRECTION, qrPngDataUrl } from '../shared/qrContract.js';
import { QR_BOX, renderResumePdf } from '../server/pdf/resumePdf.js';

/**
 * O QR e desenhado em pixels de uma pagina A4 rasterizada. Convertendo para milimetros da
 * folha impressa da para medir o tamanho de cada modulo, que e o que decide se a camera de
 * um celular consegue ler.
 */
const A4_WIDTH_MM = 210;
const PX_TO_MM = A4_WIDTH_MM / A4_WIDTH_PX;
/** Piso pratico para leitura com camera de celular. */
const MIN_MM_PER_MODULE = 0.5;

const failures: string[] = [];
const fail = (message: string) => {
  failures.push(message);
  console.log(`  FALHA: ${message}`);
};

const contarModulos = (valor: string, ecc: 'L' | 'M' | 'Q' | 'H') => {
  const qr = QRCode.create(valor, { errorCorrectionLevel: ecc });
  return qr.modules.size;
};

console.log('A2: densidade do QR impresso');
const linkedin = normalizeLinkedinUrl('linkedin.com/in/mariana-silva');
const whatsapp = normalizeWhatsappUrl('(11) 98888-7777');
/**
 * Slug mais longo que ainda respeita o piso de legibilidade, MEDIDO (nao arbitrado).
 *
 * Acima disso o QR ganha modulos no mesmo espaco fisico e cai abaixo do piso de 0,5.
 * Todos os templates usam o mesmo qrSize, entao o limite e o mesmo nos tres.
 *
 * A assercao la embaixo e `limite >= SLUG_LIMITE_MEDIDO`: regressao (o limite encolher)
 * falha, e melhoria (aumentar o QR impresso) passa sem precisar editar este numero.
 *
 * Historico: com qrSize=65px o limite era 38 chars, e nome composto brasileiro passava
 * disso com facilidade (maria-eduarda-goncalves-de-oliveira-8a7b6c5d tem 44). O QR impresso
 * foi para 72px (19,04mm) no motor do canvas e 54pt (19,05mm) no do servidor — mesmo
 * tamanho fisico nos dois — mantendo ECC M, que e o que da robustez a foto e fotocopia.
 */
const SLUG_LIMITE_MEDIDO = 60;

const casos: Array<{ nome: string; valor: string }> = [
  { nome: 'LinkedIn', valor: linkedin },
  { nome: 'WhatsApp', valor: whatsapp },
  { nome: 'LinkedIn+', valor: normalizeLinkedinUrl(`linkedin.com/in/${'a'.repeat(SLUG_LIMITE_MEDIDO)}`) }
];

// Os tres templates, nao so o modern: cada um tem seu proprio `qr.qrSize`, e o piso de
// mm/modulo depende dele. Medir so um deixava dois sem verificacao nenhuma.
const templatesDoQr = ['template-modern', 'template-classic', 'template-minimalist'] as const;
let medicoesDeDensidade = 0;

for (const template of templatesDoQr) {
  const specDoTemplate = getCanvasTemplateSpec(template).qr;
  console.log(`  ${template}: qrSize=${specDoTemplate.qrSize}px (${(specDoTemplate.qrSize * PX_TO_MM).toFixed(1)}mm impresso)`);
  for (const caso of casos) {
    const modulos = contarModulos(caso.valor, QR_ERROR_CORRECTION);
    const mmPorModulo = (specDoTemplate.qrSize * PX_TO_MM) / modulos;
    medicoesDeDensidade += 1;
    console.log(`    ${caso.nome.padEnd(10)} ${String(caso.valor.length).padStart(3)} chars -> ${modulos} modulos -> ${mmPorModulo.toFixed(3)} mm/modulo`);
    if (mmPorModulo < MIN_MM_PER_MODULE) {
      fail(`${template}/${caso.nome}: ${mmPorModulo.toFixed(3)} mm/modulo fica abaixo do piso de ${MIN_MM_PER_MODULE} mm.`);
    }
  }
}

if (medicoesDeDensidade !== templatesDoQr.length * casos.length) {
  fail(`esperava ${templatesDoQr.length * casos.length} medicoes de densidade, fiz ${medicoesDeDensidade}.`);
}

// Onde exatamente esta a fronteira hoje. Varrer e melhor que confiar no caso fixo acima:
// se o motor de QR ou o qrSize mudar, o numero se move e a assercao acusa.
for (const template of templatesDoQr) {
  const specDoTemplate = getCanvasTemplateSpec(template).qr;
  const mm = specDoTemplate.qrSize * PX_TO_MM;
  let limite = 0;
  for (let slug = 4; slug <= 90; slug += 1) {
    const url = normalizeLinkedinUrl(`linkedin.com/in/${'a'.repeat(slug)}`);
    if (mm / contarModulos(url, QR_ERROR_CORRECTION) >= MIN_MM_PER_MODULE) limite = slug;
  }
  console.log(`  ${template}: maior slug de LinkedIn legivel = ${limite} chars`);
  if (limite < SLUG_LIMITE_MEDIDO) {
    fail(`${template}: o slug legivel encolheu para ${limite} chars (era ${SLUG_LIMITE_MEDIDO}); o QR impresso perdeu legibilidade.`);
  }
}

const spec = getCanvasTemplateSpec('template-modern').qr;

// A URL do WhatsApp nao pode voltar a carregar a mensagem longa.
if (whatsapp.includes('text=')) {
  const mensagem = decodeURIComponent(whatsapp.split('text=')[1] || '');
  console.log(`  mensagem embutida: "${mensagem}" (${mensagem.length} chars)`);
  if (mensagem.length > 24) fail(`a mensagem do wa.me tem ${mensagem.length} chars e infla o QR; use algo curto ou nenhum.`);
} else {
  console.log('  mensagem embutida: nenhuma');
}

// O motor servidor precisa gerar exatamente a mesma URL e usar o mesmo nivel de correcao.
console.log('\nA2c: os dois motores concordam');
{
  const doServidor = buildWhatsappQrUrl('(11) 98888-7777');
  console.log(`  cliente : ${whatsapp}`);
  console.log(`  servidor: ${doServidor}`);
  if (doServidor !== whatsapp) fail('os motores montam URLs diferentes para o mesmo telefone.');
  if (buildLinkedinQrUrl('linkedin.com/in/mariana-silva') !== linkedin) fail('os motores montam LinkedIn diferente.');

  // Lido da producao, nao copiado: o 50 hardcodado aqui sobreviveu a mudanca do tamanho
  // do QR e mediria o valor errado sem ninguem notar.
  const mmServidor = (QR_BOX.size * 25.4) / 72;
  const modsServidor = contarModulos(doServidor, QR_ERROR_CORRECTION);
  const densidade = mmServidor / modsServidor;
  console.log(`  servidor: QR de ${mmServidor.toFixed(1)}mm, ECC ${QR_ERROR_CORRECTION} -> ${modsServidor} modulos -> ${densidade.toFixed(3)} mm/modulo`);
  if (densidade < MIN_MM_PER_MODULE) fail(`motor servidor: ${densidade.toFixed(3)} mm/modulo abaixo do piso.`);

  // O servidor tambem precisa aguentar o slug longo, senao o PDF do servidor volta a ter o
  // defeito que o do canvas deixou de ter — os dois entregam arquivo ao usuario.
  const linkedinLongoServidor = buildLinkedinQrUrl(`linkedin.com/in/${"a".repeat(SLUG_LIMITE_MEDIDO)}`);
  const modsLongo = contarModulos(linkedinLongoServidor, QR_ERROR_CORRECTION);
  const densidadeLonga = mmServidor / modsLongo;
  console.log(`  servidor com slug de ${SLUG_LIMITE_MEDIDO} chars -> ${modsLongo} modulos -> ${densidadeLonga.toFixed(3)} mm/modulo`);
  if (densidadeLonga < MIN_MM_PER_MODULE) fail(`motor servidor com slug longo: ${densidadeLonga.toFixed(3)} mm/modulo abaixo do piso.`);
}

// O PNG precisa sair em multiplo inteiro dos modulos, senao a reamostragem borra a borda.
console.log('\nA2b: reamostragem do PNG do QR');
for (const caso of casos) {
  const modulos = contarModulos(caso.valor, QR_ERROR_CORRECTION);
  const dataUrl = await generateCanvasQrDataUrl(caso.valor);
  if (!dataUrl) {
    fail(`${caso.nome}: nao foi possivel gerar o PNG.`);
    continue;
  }
  // Largura real do PNG lida do cabecalho IHDR.
  const bytes = Buffer.from(dataUrl.split(',')[1], 'base64');
  const largura = bytes.readUInt32BE(16);
  const pxPorModulo = largura / modulos;
  console.log(`  ${caso.nome.padEnd(10)} PNG ${largura}px / ${modulos} modulos = ${pxPorModulo.toFixed(2)} px/modulo`);
  if (!Number.isInteger(pxPorModulo)) {
    fail(`${caso.nome}: ${pxPorModulo.toFixed(2)} px/modulo nao e inteiro, a borda do QR sai reamostrada.`);
  }
}

/*
 * A2d — o QR precisa DECODIFICAR, nao so ter densidade suficiente.
 *
 * Ate aqui a suite media mm/modulo e px/modulo, que sao proxies: dizem que o codigo
 * "deveria" ser legivel. Isto le de verdade, com um decodificador, na resolucao em que o
 * papel chega a uma camera.
 *
 * Calibrado medindo o menor lado em que cada caso ainda decodifica: 40px para 25 e 29
 * modulos, 48px para 37 (o slug no limite) — ou seja 53 a 64 dpi no tamanho impresso. Uma
 * foto de A4 por celular entrega ~135px para este QR, entao a folga real e grande.
 */
console.log('\nA2d: o QR decodifica de verdade');
{
  const DPI_DE_LEITURA = 150;
  /** Maior "menor lado decodificavel" tolerado. Medido: 48px no pior caso; 72 da 1,5x. */
  const LADO_MINIMO_MAXIMO = 72;
  const specA2d = getCanvasTemplateSpec('template-modern').qr;
  const mmImpresso = specA2d.qrSize * PX_TO_MM;
  const ladoDeLeitura = Math.round((mmImpresso / 25.4) * DPI_DE_LEITURA);

  const decodificar = async (dataUrl: string, lado: number) => {
    const png = Buffer.from(dataUrl.split(',')[1], 'base64');
    const { data, info } = await sharp(png).resize(lado, lado, { kernel: 'lanczos3' })
      .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data ?? null;
  };

  let decodificados = 0;
  for (const caso of casos) {
    const png = await qrPngDataUrl(caso.valor);
    if (!png) { fail(`${caso.nome}: nao gerou PNG para decodificar.`); continue; }

    const lido = await decodificar(png, ladoDeLeitura);
    decodificados += 1;
    console.log(`  ${caso.nome.padEnd(10)} a ${DPI_DE_LEITURA}dpi (${ladoDeLeitura}px): ${lido === caso.valor ? 'decodificou certo' : `LEU "${lido ?? 'nada'}"`}`);
    if (lido !== caso.valor) {
      fail(`${caso.nome}: o QR impresso nao decodifica para a propria URL a ${DPI_DE_LEITURA}dpi.`);
    }

    // Ate onde da para degradar antes de parar de ler. Se este numero subir, o codigo
    // perdeu robustez mesmo que ainda leia na resolucao nominal.
    let menorLado = 0;
    for (let lado = 32; lado <= ladoDeLeitura; lado += 2) {
      if (await decodificar(png, lado) === caso.valor) { menorLado = lado; break; }
    }
    console.log(`  ${caso.nome.padEnd(10)} menor lado legivel: ${menorLado || '>' + ladoDeLeitura}px (limite ${LADO_MINIMO_MAXIMO}px)`);
    if (!menorLado || menorLado > LADO_MINIMO_MAXIMO) {
      fail(`${caso.nome}: so decodifica a partir de ${menorLado || ladoDeLeitura}px, acima do limite de ${LADO_MINIMO_MAXIMO}px.`);
    }
  }
  if (decodificados === 0) fail('vivacidade: nenhum QR foi decodificado; a assercao nao mediu nada.');

  // O motor servidor tem de embutir o QR como IMAGEM. Se voltar ao desenho vetorial do
  // pdfmake, os modulos caem em coordenada fracionaria e o codigo sai irregular no zoom.
  const semFoto = {
    personalInfo: { name: 'Mariana Silva', phone: '(11) 98888-7777', whatsappPhone: '(11) 98888-7777', linkedin: 'linkedin.com/in/mariana-silva', profilePicture: '' },
    summary: 'Resumo curto.', experiences: [], education: [], courses: [], languages: [], skills: [],
    style: { template: 'template-modern', color: '#002e9e', showQRCode: true, showLinkedinQr: true },
  } as any;
  const pdf = await renderResumePdf({ resume: semFoto, options: { source: 'fixture', includeDiagnostics: true } });
  const conteudo = Buffer.from(pdf.pdfBase64, 'base64').toString('latin1');
  const imagens = (conteudo.match(/\/Subtype\s*\/Image/g) || []).length;
  console.log(`  PDF do servidor sem foto: ${imagens} imagem(ns) embutida(s) (esperado >= 2, um por QR)`);
  if (imagens < 2) {
    fail(`o PDF do servidor embutiu ${imagens} imagem(ns); os QRs voltaram ao desenho vetorial do pdfmake.`);
  }
}

console.log('');
if (failures.length) {
  console.error(`qr-density-audit: ${failures.length} falha(s).`);
  failures.forEach(message => console.error(`  - ${message}`));
  process.exit(1);
}
console.log('qr-density-audit: todas as assercoes passaram.');
