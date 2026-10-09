/**
 * A2f — o QR do motor CANVAS decodifica no PDF que o usuario baixa.
 *
 * Este e o motor que vai ao ar: `resolveMainRenderEngine` devolve 'canva' para o editor
 * principal. O `pdf-qr-e2e` mede o motor pdfmake do servidor, que esta atras de
 * `VITE_PDF_ENGINE=new` e nao esta ligado — util para quando for promovido, inutil como
 * garantia de hoje.
 *
 * O caminho reproduzido aqui e o de `canvaPdfDownload.ts`, passo a passo:
 *
 *   buildCanvasDocument -> hydrateCanvasDocumentAssets   (modelo + PNG do QR)
 *   -> pagina em pixelRatio 2                            (exportCanvaResumeDocument)
 *   -> JPEG qualidade 0.92                               (idem)
 *   -> jsPDF addImage A4 em mm                           (savePdfFromCanvaExport)
 *   -> pdftoppm -> jsQR                                  (o que a camera enxerga)
 *
 * A unica etapa que fica de fora e o desenho do Konva, que precisa de DOM. E um
 * `Konva.Image` com x/y/width/height inteiros vindos de `metrics` — aqui a imagem e
 * colocada nas MESMAS coordenadas, lidas do proprio modelo, entao o que sobra por testar
 * e o `drawImage` do navegador.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import jsQR from 'jsqr';
import sharp from 'sharp';
import QRCode from 'qrcode';
import { buildCanvasDocument, hydrateCanvasDocumentAssets, type CanvasQrGroupNode, type CanvasNode } from '../services/canvaDocument';
import { A4_HEIGHT_MM, A4_HEIGHT_PX, A4_WIDTH_MM, A4_WIDTH_PX } from '../shared/a4';
import { QR_ERROR_CORRECTION, QR_MIN_MM_PER_MODULE } from '../shared/qrContract';
import { exigirVivacidade } from './audit-liveness';
import type { ResumeData } from '../types';

/** Os mesmos numeros de `canvaPdfDownload.exportCanvaResumeDocument`. */
const PIXEL_RATIO = 2;
const JPEG_QUALITY = 0.92;

/** Resolucoes de leitura, como no pdf-qr-e2e. */
const DPIS = [110, 150, 300];
const SAIDA = path.resolve('artifacts/canva-qr-e2e');

const falhas: string[] = [];
const fail = (m: string) => { falhas.push(m); console.log(`  FALHA: ${m}`); };

// ---------------------------------------------------------------------------
// Curriculos realistas (os mesmos perfis do pdf-qr-e2e, para comparar motores)
// ---------------------------------------------------------------------------

const base: ResumeData = {
  personalInfo: {
    name: 'Mariana Ferreira de Souza', jobTitle: 'Analista de Departamento Pessoal',
    email: 'mariana.ferreira@gmail.com', phone: '(31) 98871-4402', whatsappPhone: '(31) 98871-4402',
    address: 'Belo Horizonte, MG', age: '31', maritalStatus: 'Casada', cnh: 'B',
    linkedin: 'linkedin.com/in/mariana-ferreira-souza', profilePicture: '',
  },
  summary: 'Profissional de Departamento Pessoal com oito anos de experiência em folha de pagamento, admissões, rescisões e eSocial. Atuação em empresas de médio porte do setor industrial, com responsabilidade sobre o fechamento mensal de aproximadamente 400 colaboradores.',
  experiences: [{
    id: 'exp-1', jobTitle: 'Analista de DP Pleno', company: 'Metalúrgica Vale Verde Ltda.',
    location: 'Contagem, MG', startDate: '03/2020', endDate: 'Atual',
    description: 'Responsável pelo processamento da folha de pagamento de 400 colaboradores, envio de eventos periódicos e não periódicos do eSocial, conferência de encargos (INSS, FGTS e IRRF), controle de banco de horas e apoio às auditorias trabalhistas.',
  }],
  education: [{ id: 'edu-1', degree: 'Gestão de Recursos Humanos', institution: 'Centro Universitário Newton Paiva', startDate: '2014', endDate: '2017' }],
  courses: [{ id: 'cur-1', name: 'eSocial na Prática', institution: 'SENAI', completionDate: '2023' }],
  languages: [{ id: 'lng-1', language: 'Inglês', proficiency: 'Intermediário' }],
  skills: ['Folha de Pagamento', 'eSocial', 'Excel Avançado', 'Legislação Trabalhista'],
  style: { template: 'template-modern', color: '#002e9e', showQRCode: true, showLinkedinQr: true },
};

const fixtures: Array<{ nome: string; resume: ResumeData; qrsEsperados: number }> = [
  { nome: '01-modern-2qr', resume: base, qrsEsperados: 2 },
  {
    nome: '02-classic-slug-longo',
    resume: {
      ...base,
      personalInfo: { ...base.personalInfo, name: 'Carlos Eduardo Nogueira da Silveira', linkedin: 'linkedin.com/in/carlos-eduardo-nogueira-da-silveira-7b21', whatsappPhone: '(11) 99612-3388' },
      style: { ...base.style, template: 'template-classic' },
    },
    qrsEsperados: 2,
  },
  {
    nome: '03-minimalist-so-whatsapp',
    resume: {
      ...base,
      personalInfo: { ...base.personalInfo, name: 'Ana Beatriz Rocha', linkedin: '', whatsappPhone: '(85) 98422-1177' },
      style: { ...base.style, template: 'template-minimalist', showLinkedinQr: false },
    },
    qrsEsperados: 1,
  },
  {
    nome: '04-modern-so-linkedin',
    resume: {
      ...base,
      personalInfo: { ...base.personalInfo, name: 'Roberto Tanaka', linkedin: 'https://www.linkedin.com/in/roberto-tanaka-dev/', whatsappPhone: '' },
      style: { ...base.style, showQRCode: false },
    },
    qrsEsperados: 1,
  },
  {
    nome: '05-modern-transborda',
    resume: {
      ...base,
      personalInfo: { ...base.personalInfo, name: 'Juliana Aparecida dos Santos Prado', linkedin: 'linkedin.com/in/juliana-aparecida-santos-prado', whatsappPhone: '(62) 98301-4455' },
      experiences: Array.from({ length: 7 }, (_, i) => ({
        ...base.experiences[0], id: `exp-${i}`, jobTitle: `Coordenadora Comercial ${i + 1}`,
        description: 'Gestão de carteira de clientes do interior do estado, definição de metas mensais por representante, negociação de contratos de fornecimento, acompanhamento de indicadores de conversão e elaboração de relatórios gerenciais para a diretoria.',
      })),
      skills: Array.from({ length: 24 }, (_, i) => `Competência Comercial ${i + 1}`),
    },
    qrsEsperados: 2,
  },
];

// ---------------------------------------------------------------------------

const acharQrGroup = (nodes: CanvasNode[]): CanvasQrGroupNode | null => {
  for (const node of nodes) {
    if (node.type === 'qrGroup') return node;
    if (node.type === 'group') {
      const achado = acharQrGroup(node.children);
      if (achado) return achado;
    }
  }
  return null;
};

mkdirSync(SAIDA, { recursive: true });
for (const arquivo of readdirSync(SAIDA)) rmSync(path.join(SAIDA, arquivo), { force: true });

let leituras = 0;
let paginasVerificadas = 0;

for (const fixture of fixtures) {
  console.log(`\n${fixture.nome}`);
  const documento = await hydrateCanvasDocumentAssets(buildCanvasDocument(fixture.resume));

  const paginaComQr = documento.pages.findIndex(p => acharQrGroup(p.nodes));
  if (paginaComQr < 0) { fail(`${fixture.nome}: nenhuma pagina tem cartao de QR.`); continue; }
  const qrNode = acharQrGroup(documento.pages[paginaComQr].nodes)!;
  console.log(`  ${documento.pages.length} pagina(s); cartao na pagina ${paginaComQr + 1}, ${qrNode.items.length} QR(s)`);

  if (qrNode.items.length !== fixture.qrsEsperados) {
    fail(`${fixture.nome}: cartao com ${qrNode.items.length} QR(s), esperava ${fixture.qrsEsperados}.`);
    continue;
  }

  const m = qrNode.metrics;

  // O icone da rede tem de estar declarado — e o que diferencia este cartao do do servidor.
  for (const item of qrNode.items) {
    if (!item.iconSrc) fail(`${fixture.nome}/${item.id}: item sem iconSrc; o cartao perde a marca da rede.`);
  }

  // Monta a pagina como o export monta: pixelRatio 2, fundo branco, QR nas coordenadas do modelo.
  const escala = PIXEL_RATIO;
  const composicoes: import('sharp').OverlayOptions[] = [];
  for (const [indice, item] of qrNode.items.entries()) {
    const dataUrl = item.qrDataUrl || item.dataUrl;
    if (!dataUrl?.startsWith('data:image/')) { fail(`${fixture.nome}/${item.id}: QR nao foi hidratado.`); continue; }
    const png = Buffer.from(dataUrl.split(',')[1], 'base64');
    const lado = Math.round(m.qrSize * escala);
    composicoes.push({
      input: await sharp(png).resize(lado, lado, { kernel: 'lanczos3' }).toBuffer(),
      left: Math.round((qrNode.x + m.padding + indice * (m.qrSize + m.gap)) * escala),
      top: Math.round((qrNode.y + m.padding + m.itemIconSize + m.iconToQrGap) * escala),
    });
  }
  if (composicoes.length !== qrNode.items.length) continue;

  const paginaPng = await sharp({
    create: { width: A4_WIDTH_PX * escala, height: A4_HEIGHT_PX * escala, channels: 3, background: '#ffffff' },
  }).composite(composicoes).png().toBuffer();

  // Etapa JPEG do export, e so entao o jsPDF.
  const jpeg = await sharp(paginaPng).jpeg({ quality: Math.round(JPEG_QUALITY * 100) }).toBuffer();
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  pdf.addImage(`data:image/jpeg;base64,${jpeg.toString('base64')}`, 'JPEG', 0, 0, A4_WIDTH_MM, A4_HEIGHT_MM, undefined, 'FAST');
  const arquivoPdf = path.join(SAIDA, `${fixture.nome}.pdf`);
  writeFileSync(arquivoPdf, Buffer.from(pdf.output('arraybuffer')));

  for (const dpi of DPIS) {
    const prefixo = path.join(SAIDA, `.r-${fixture.nome}-${dpi}`);
    execFileSync('pdftoppm', ['-r', String(dpi), '-f', '1', '-l', '1', '-png', arquivoPdf, prefixo], { stdio: 'pipe' });
    const raster = `${prefixo}-1.png`;
    const { data, info } = await sharp(raster).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    rmSync(raster, { force: true });
    paginasVerificadas += 1;

    const pxPorPx = (dpi / 72) * (72 / 96); // px do canvas -> px do raster (canvas em 96dpi CSS)
    for (const [indice, item] of qrNode.items.entries()) {
      const modulos = QRCode.create(item.value, { errorCorrectionLevel: QR_ERROR_CORRECTION }).modules.size;
      const x0 = (qrNode.x + m.padding + indice * (m.qrSize + m.gap)) * pxPorPx;
      const y0 = (qrNode.y + m.padding + m.itemIconSize + m.iconToQrGap) * pxPorPx;
      const lado = m.qrSize * pxPorPx;
      const folga = Math.round(lado * 0.12);

      const recorte = await sharp(Buffer.from(data), { raw: { width: info.width, height: info.height, channels: 4 } })
        .extract({
          left: Math.max(0, Math.round(x0 - folga)), top: Math.max(0, Math.round(y0 - folga)),
          width: Math.round(lado + folga * 2), height: Math.round(lado + folga * 2),
        })
        .ensureAlpha().raw().toBuffer({ resolveWithObject: true });

      const lido = jsQR(new Uint8ClampedArray(recorte.data), recorte.info.width, recorte.info.height)?.data ?? null;
      leituras += 1;

      const mmImpresso = (m.qrSize / A4_WIDTH_PX) * A4_WIDTH_MM;
      const mmPorModulo = mmImpresso / modulos;
      console.log(`  ${String(dpi).padStart(3)}dpi QR${indice + 1} (${modulos} mod, ${mmImpresso.toFixed(1)}mm): ${lido === item.value ? 'OK' : 'FALHOU'} | ${mmPorModulo.toFixed(3)} mm/mod`);

      if (lido !== item.value) {
        fail(`${fixture.nome} @${dpi}dpi QR${indice + 1}: leu ${lido === null ? 'NADA' : `"${lido}"`}, esperava "${item.value}".`);
      }
      if (mmPorModulo < QR_MIN_MM_PER_MODULE) {
        fail(`${fixture.nome} QR${indice + 1}: ${mmPorModulo.toFixed(3)} mm/modulo abaixo do piso de ${QR_MIN_MM_PER_MODULE}.`);
      }
    }
  }
}

console.log('');
exigirVivacidade(fail, 'paginas do canvas rasterizadas', paginasVerificadas, fixtures.length * DPIS.length);
exigirVivacidade(fail, 'QRs lidos do PDF do canvas', leituras, 20);

if (falhas.length) {
  console.error(`\ncanva-qr-e2e: ${falhas.length} falha(s).`);
  falhas.forEach(m => console.error(`  - ${m}`));
  process.exit(1);
}
console.log(`canva-qr-e2e: ${leituras} leituras, todas corretas. PDFs em ${SAIDA}`);
