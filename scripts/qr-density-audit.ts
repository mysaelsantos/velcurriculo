import QRCode from 'qrcode';
import { normalizeWhatsappUrl, normalizeLinkedinUrl, generateCanvasQrDataUrl } from '../services/canvaQrContract.js';
import { getCanvasTemplateSpec } from '../services/canvaTemplateSpecs.js';
import { A4_WIDTH_PX } from '../shared/a4.js';
import { buildLinkedinQrUrl, buildWhatsappQrUrl, QR_ERROR_CORRECTION } from '../shared/qrContract.js';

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
const spec = getCanvasTemplateSpec('template-modern').qr;
const linkedin = normalizeLinkedinUrl('linkedin.com/in/mariana-silva');
const whatsapp = normalizeWhatsappUrl('(11) 98888-7777');

const casos: Array<{ nome: string; valor: string }> = [
  { nome: 'LinkedIn', valor: linkedin },
  { nome: 'WhatsApp', valor: whatsapp }
];

console.log(`  qrSize=${spec.qrSize}px  (${(spec.qrSize * PX_TO_MM).toFixed(1)}mm impresso)`);

for (const caso of casos) {
  const modulos = contarModulos(caso.valor, QR_ERROR_CORRECTION);
  const mmPorModulo = (spec.qrSize * PX_TO_MM) / modulos;
  console.log(`  ${caso.nome.padEnd(10)} ${caso.valor.length} chars -> ${modulos} modulos -> ${mmPorModulo.toFixed(3)} mm/modulo`);
  if (mmPorModulo < MIN_MM_PER_MODULE) {
    fail(`${caso.nome}: ${mmPorModulo.toFixed(3)} mm/modulo fica abaixo do piso de ${MIN_MM_PER_MODULE} mm.`);
  }
}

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

  const mmServidor = (50 * 25.4) / 72;
  const modsServidor = contarModulos(doServidor, QR_ERROR_CORRECTION);
  const densidade = mmServidor / modsServidor;
  console.log(`  servidor: QR de ${mmServidor.toFixed(1)}mm, ECC ${QR_ERROR_CORRECTION} -> ${modsServidor} modulos -> ${densidade.toFixed(3)} mm/modulo`);
  if (densidade < MIN_MM_PER_MODULE) fail(`motor servidor: ${densidade.toFixed(3)} mm/modulo abaixo do piso.`);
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

console.log('');
if (failures.length) {
  console.error(`qr-density-audit: ${failures.length} falha(s).`);
  failures.forEach(message => console.error(`  - ${message}`));
  process.exit(1);
}
console.log('qr-density-audit: todas as assercoes passaram.');
