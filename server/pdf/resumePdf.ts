import fs from 'node:fs';
import path from 'node:path';
import PdfPrinter from 'pdfmake';
import sharp from 'sharp';
import type {
  PdfLayoutBlockDiagnostic,
  PdfRenderDiagnostics,
  PdfRenderRequest,
  PdfRenderResult,
  ResumeData,
  Style
} from '../../types.js';
import { MAX_PROFESSIONAL_EXPERIENCES } from '../../shared/resumeLimits.js';
import { resumeFileName } from '../../shared/resumeFileName.js';
import { buildLinkedinQrUrl, buildWhatsappQrUrl, QR_ERROR_CORRECTION, qrPngDataUrl } from '../../shared/qrContract.js';
import { MAX_JSON_BODY_BYTES } from '../http/guards.js';
import { extractPdfTextItems } from './pdfTextPositions.js';
import { pdfFontDescriptors, pdfFontFamilyFor } from './pdfFonts.js';
import { sanitizePdfText } from './pdfTextSanitizer.js';

type Content = any;
type DynamicContent = any;
type TDocumentDefinitions = any;

/**
 * `page-1-only` mantem a margem inferior do template e empurra so o conteudo da pagina 1
 * para fora do cartao de QR. `reserve-all-pages` infla `pageMargins.bottom` — sempre seguro,
 * porem gasta a mesma altura em todas as paginas.
 */
type QrReserveStrategy = 'page-1-only' | 'reserve-all-pages';

const A4 = {
  width: 595.28,
  height: 841.89
};

type TemplateName = Style['template'];

interface TemplateSpec {
  margins: [number, number, number, number];
  baseFontSize: number;
  header: 'band' | 'plain' | 'minimal';
  sectionColor: 'theme' | 'dark';
}

const TEMPLATE_SPECS: Record<TemplateName, TemplateSpec> = {
  'template-modern': {
    margins: [42, 38, 42, 46],
    baseFontSize: 9.8,
    header: 'band',
    sectionColor: 'theme'
  },
  'template-classic': {
    margins: [54, 46, 54, 50],
    baseFontSize: 9.8,
    header: 'plain',
    sectionColor: 'theme'
  },
  'template-minimalist': {
    margins: [56, 48, 56, 50],
    baseFontSize: 9.4,
    header: 'minimal',
    sectionColor: 'dark'
  }
};

/**
 * Exportado para as auditorias medirem o tamanho REAL do QR do servidor. O
 * qr-density-audit tinha o 50 hardcodado e continuaria medindo o valor antigo depois de
 * qualquer mudanca aqui — constante duplicada e constante que diverge em silencio.
 */
export const QR_BOX = {
  size: 54,
  labelSize: 6.5,
  /**
   * Espaco reservado acima do QR, onde vai o icone da rede.
   *
   * E `iconSize + iconToQrGap`. O motor Canva sempre desenhou o icone da marca ali; este
   * desenhava um rotulo de texto, e os dois arquivos saiam diferentes para o mesmo curriculo.
   */
  labelHeight: 21,
  iconSize: 12,
  /**
   * Respiro entre o icone e o QR — e a zona de silencio de cima do codigo.
   *
   * A ISO/IEC 18004 pede 4 modulos livres em volta do simbolo. O pior caso e o QR de
   * WhatsApp, com 25 modulos em 54pt: 54/25 = 2,16pt por modulo, logo 4 modulos = 8,64pt.
   * Com os 3pt de antes a folga media 2,0 modulos — abaixo da norma, e o `pdf-qr-e2e`
   * acusava isso em todos os fixtures.
   */
  iconToQrGap: 9,
  /**
   * Padding da celula do QR — e tambem o vao entre dois QRs vizinhos.
   *
   * O pdfmake aplica metade de cada lado, entao o branco entre um codigo e o seguinte vale
   * exatamente `padding`. Com 7,5pt a folga media 3,5 modulos no QR de WhatsApp; 9pt passa
   * dos 8,64pt que a norma pede para 25 modulos em 54pt.
   */
  padding: 9,
  singleSpacerWidth: 84,
  doubleSpacerWidth: 133.5,
  spacerHeight: 84,
  horizontalSafetyPadding: 10.5,
  verticalSafetyPadding: 10.5,
  positions: {
    'template-modern': { bottom: 30, right: 30 },
    'template-classic': { bottom: 37.5, right: 45 },
    'template-minimalist': { bottom: 37.5, right: 45 }
  } satisfies Record<TemplateName, { bottom: number; right: number }>
};

/**
 * O limite de imagem precisa caber no limite de corpo da requisicao.
 *
 * Com os dois iguais a 1,5 MB o guarda era inalcancavel: base64 infla ~33%, entao uma foto no
 * limite aceito pelo renderizador nunca chegava ao endpoint — o usuario levava 413 em vez do
 * aviso `image_too_large`. Aqui a foto pode ocupar ate 70% do corpo **ja em base64**, deixando
 * 30% para o texto do curriculo.
 */
const IMAGE_BODY_SHARE = 0.7;
const BASE64_INFLATION = 4 / 3;
const MAX_IMAGE_BYTES = Math.floor((MAX_JSON_BODY_BYTES * IMAGE_BODY_SHARE) / BASE64_INFLATION);
const PROFILE_IMAGE_SIZE = 320;
/**
 * O recorte do cliente entrega 512x512, mas foto vinda de importacao, do perfil do ERP ou de
 * snapshot antigo chega no tamanho original. 8 MP barrava qualquer celular moderno; 50 MP
 * cobre esse caso sem abrir espaco para bomba de descompressao (o guarda de bytes continua).
 */
const MAX_IMAGE_PIXELS = 50_000_000;
const SUPPORTED_IMAGE_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);
const SUPPORTED_LOCAL_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const ALLOWED_ROOT_IMAGE_ASSETS = new Set(['perfil.png']);

function text(value: unknown): string {
  if (value === null || value === undefined) return '';
  return sanitizePdfText(String(value)).replace(/\s+/g, ' ').trim();
}

function multiline(value: unknown): string {
  if (value === null || value === undefined) return '';
  return sanitizePdfText(String(value)).replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function fileNameFor(resume: ResumeData): string {
  return resumeFileName(resume.personalInfo?.name, 'pdf');
}

function themeColor(resume: ResumeData): string {
  const color = text(resume.style?.color);
  return /^#[0-9a-f]{6}$/i.test(color) ? color : '#002e9e';
}

function normalizeTemplate(value: unknown): TemplateName {
  if (value === 'template-classic' || value === 'template-minimalist' || value === 'template-modern') {
    return value;
  }
  return 'template-modern';
}

function whatsappLink(phone: string): string | null {
  return buildWhatsappQrUrl(phone) || null;
}

function linkedinLink(linkedin?: string): string | null {
  return buildLinkedinQrUrl(text(linkedin)) || null;
}

function getQrItems(resume: ResumeData) {
  const phone = text(resume.personalInfo?.whatsappPhone || resume.personalInfo?.phone);
  const items: Array<{ label: string; value: string; icon: string }> = [];
  const whatsapp = resume.style?.showQRCode ? whatsappLink(phone) : null;
  const linkedin = resume.style?.showLinkedinQr !== false ? linkedinLink(resume.personalInfo?.linkedin) : null;
  if (linkedin) items.push({ label: 'LinkedIn', value: linkedin, icon: 'linkedin.png' });
  if (whatsapp) items.push({ label: 'WhatsApp', value: whatsapp, icon: 'whatsapp.png' });
  return items;
}

/**
 * Icones das redes para o cartao de QR, lidos de `public/`.
 *
 * Sao os mesmos arquivos que o motor Canva usa (`iconSrc` em `canvaQrContract`), para os dois
 * motores entregarem o mesmo cartao. Nao passam pelo `imageToDataUrl`: aquilo normaliza foto
 * de perfil para 320px e responde a caminho vindo do usuario; aqui o nome e fixo, escrito
 * neste arquivo, e o unico tratamento e reduzir a resolucao.
 *
 * O cache e de processo: sao dois PNGs pequenos e `buildDocDefinition` roda duas vezes por
 * render. `null` fica cacheado tambem, para um arquivo ausente nao virar leitura por pagina.
 */
const qrIconCache = new Map<string, string | null>();

/**
 * Lado do icone em pixels dentro do PDF.
 *
 * O arquivo de origem tem centenas de pixels de lado e ia inteiro para dentro do documento:
 * o PDF de um curriculo curto passou de 13 KB para 268 KB por causa de dois selos de 12pt.
 * 96px para 12pt da ~576 dpi, muito acima de qualquer impressora, e devolve o arquivo ao
 * tamanho de antes.
 */
const QR_ICON_PIXELS = 96;

async function loadQrIcons(items: Array<{ icon: string }>): Promise<void> {
  for (const { icon } of items) {
    if (qrIconCache.has(icon)) continue;
    let resultado: string | null = null;
    try {
      const file = path.resolve(process.cwd(), 'public', icon);
      if (fs.existsSync(file)) {
        const png = await sharp(fs.readFileSync(file))
          .resize(QR_ICON_PIXELS, QR_ICON_PIXELS, { fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 0 } })
          .png({ compressionLevel: 9 })
          .toBuffer();
        resultado = `data:image/png;base64,${png.toString('base64')}`;
      }
    } catch {
      resultado = null;
    }
    qrIconCache.set(icon, resultado);
  }
}

function qrIconDataUrl(fileName: string): string | null {
  return qrIconCache.get(fileName) ?? null;
}

type QrSafeZone = PdfRenderDiagnostics['qr']['safeZone'];

function qrSafeZone(qrCount: number, template: TemplateName): QrSafeZone {
  if (qrCount === 0) {
    return { width: 0, height: 0, bottom: 0, right: 0 };
  }

  const position = QR_BOX.positions[template];
  const spacerWidth = qrCount === 1 ? QR_BOX.singleSpacerWidth : QR_BOX.doubleSpacerWidth;
  /**
   * Tamanho do cartao, derivado do que o pdfmake DESENHA.
   *
   * A tabela do rodape aplica `padding/2` em cada lado de cada celula. Logo cada QR ocupa
   * `size + padding` de largura, e a caixa toda `padding + labelHeight + size` de altura.
   *
   * A formula anterior usava `padding * 2` e somava um `gap` entre os QRs que nao existe no
   * desenho — nao ha elemento separador ali, o vao entre dois codigos e o proprio padding
   * das celulas. O resultado: declarava 137x93 para um cartao pintado de 126x84. Medido na
   * pagina rasterizada, isso custava 19pt de faixa reservada a mais e ainda deslocava o
   * cartao — ele saia 9pt acima do `bottom` e 11pt a esquerda do `right` que o template pede.
   */
  const cardWidth = qrCount * (QR_BOX.size + QR_BOX.padding);
  const cardHeight = QR_BOX.padding + QR_BOX.labelHeight + QR_BOX.size;
  return {
    width: Math.max(cardWidth + QR_BOX.horizontalSafetyPadding, spacerWidth + QR_BOX.horizontalSafetyPadding),
    height: Math.max(cardHeight + QR_BOX.verticalSafetyPadding, QR_BOX.spacerHeight + QR_BOX.verticalSafetyPadding * 2),
    bottom: position.bottom,
    right: position.right,
    cardWidth,
    cardHeight,
    horizontalPadding: QR_BOX.horizontalSafetyPadding,
    verticalPadding: QR_BOX.verticalSafetyPadding
  };
}

function imageMimeFromExtension(file: string) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  return null;
}

function addWarning(diagnostics: PdfRenderDiagnostics, code: string, message: string) {
  diagnostics.warnings.push({ code, message });
}

function circularMask(size: number): Buffer {
  return Buffer.from(
    `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#fff"/></svg>`
  );
}

async function normalizeProfileImageBuffer(buffer: Buffer, diagnostics: PdfRenderDiagnostics, source: 'data-url' | 'local-asset'): Promise<string | null> {
  if (buffer.byteLength > MAX_IMAGE_BYTES) {
    addWarning(diagnostics, 'image_too_large', `Imagem ignorada por exceder ${MAX_IMAGE_BYTES} bytes.`);
    return null;
  }

  try {
    // `failOn: 'error'` aceita os avisos que fotos de celular costumam gerar (JPEG com marcador
    // fora do padrao, por exemplo) e ainda recusa arquivo de fato corrompido.
    const png = await sharp(buffer, { limitInputPixels: MAX_IMAGE_PIXELS, failOn: 'error' })
      .rotate()
      .resize(PROFILE_IMAGE_SIZE, PROFILE_IMAGE_SIZE, {
        fit: 'cover',
        position: 'centre'
      })
      .composite([{ input: circularMask(PROFILE_IMAGE_SIZE), blend: 'dest-in' }])
      .png()
      .toBuffer();

    diagnostics.image = {
      included: true,
      source,
      byteLength: png.byteLength
    };

    return `data:image/png;base64,${png.toString('base64')}`;
  } catch {
    addWarning(diagnostics, 'image_normalize_failed', 'Imagem ignorada por falha ao normalizar no servidor.');
    return null;
  }
}

async function parseDataImage(src: string, diagnostics: PdfRenderDiagnostics): Promise<string | null> {
  const match = src.match(/^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=\s]+)$/i);
  if (!match) {
    addWarning(diagnostics, 'invalid_data_image', 'Imagem data URL inválida foi ignorada.');
    return null;
  }

  const mime = match[1].toLowerCase();
  if (!SUPPORTED_IMAGE_MIME_TYPES.has(mime)) {
    addWarning(diagnostics, 'unsupported_image_type', `Tipo de imagem não suportado no PDF: ${mime}.`);
    return null;
  }

  return normalizeProfileImageBuffer(Buffer.from(match[2].replace(/\s+/g, ''), 'base64'), diagnostics, 'data-url');
}

/**
 * A MESMA politica de imagem do PDF (URL externa bloqueada contra SSRF, so arquivos de public/,
 * limite de tamanho, normalizacao pelo sharp) para outros motores - hoje o Canva no servidor,
 * usado pelo bot do WhatsApp. Uma politica so, para nao divergir.
 */
export async function loadSafeProfileImage(src: string): Promise<{ dataUrl: string | null; warnings: string[] }> {
  const diagnostics = { warnings: [] } as unknown as PdfRenderDiagnostics;
  const dataUrl = await imageToDataUrl(src, diagnostics);
  return { dataUrl, warnings: diagnostics.warnings.map(warning => warning.code) };
}

async function imageToDataUrl(src: string, diagnostics: PdfRenderDiagnostics): Promise<string | null> {
  const value = text(src);
  if (!value) return null;
  if (value.startsWith('data:image/')) return parseDataImage(value, diagnostics);

  if (/^https?:\/\//i.test(value)) {
    addWarning(diagnostics, 'external_image_blocked', 'Imagem externa bloqueada para evitar SSRF.');
    return null;
  }

  try {
    if (value.startsWith('/')) {
      const normalized = path.normalize(value.slice(1)).replace(/^(\.\.(\/|\\|$))+/, '');
      const ext = path.extname(normalized).toLowerCase();
      if (!SUPPORTED_LOCAL_EXTENSIONS.has(ext)) {
        addWarning(diagnostics, 'unsupported_local_image_type', `Extensão de imagem não suportada: ${ext || 'sem extensão'}.`);
        return null;
      }

      const workspaceRoot = path.resolve(process.cwd());
      const publicRoot = path.resolve(workspaceRoot, 'public');
      const candidates = [
        path.resolve(publicRoot, normalized)
      ];

      if (ALLOWED_ROOT_IMAGE_ASSETS.has(normalized.replace(/\\/g, '/'))) {
        candidates.push(path.resolve(workspaceRoot, normalized));
      }

      const file = candidates.find(candidate => (
        fs.existsSync(candidate)
        && (
          candidate === path.resolve(workspaceRoot, normalized)
            ? ALLOWED_ROOT_IMAGE_ASSETS.has(normalized.replace(/\\/g, '/'))
            : candidate.startsWith(`${publicRoot}${path.sep}`)
        )
      ));
      if (!file) return null;
      const stat = fs.statSync(file);
      if (stat.size > MAX_IMAGE_BYTES) {
        addWarning(diagnostics, 'image_too_large', `Imagem local ignorada por exceder ${MAX_IMAGE_BYTES} bytes.`);
        return null;
      }
      const mime = imageMimeFromExtension(file);
      if (!mime) return null;
      return normalizeProfileImageBuffer(fs.readFileSync(file), diagnostics, 'local-asset');
    }
  } catch {
    addWarning(diagnostics, 'image_load_failed', 'Imagem ignorada por falha ao carregar.');
    return null;
  }

  return null;
}

function contactLine(resume: ResumeData): string[] {
  const info = resume.personalInfo;
  return [
    text(info.email),
    text(info.phone),
    text(info.whatsappPhone),
    text(info.address),
    info.age ? `${text(info.age)} anos` : '',
    text(info.maritalStatus),
    info.cnh && info.cnh !== 'Não possuo' ? `CNH: ${text(info.cnh)}` : '',
    text(info.linkedin)
  ].filter(Boolean);
}

function contactRows(resume: ResumeData): string[][] {
  const items = contactLine(resume);
  const rows: string[][] = [];
  for (let index = 0; index < items.length; index += 2) {
    rows.push([items[index] || '', items[index + 1] || '']);
  }
  return rows;
}

function sectionTitle(title: string, template: TemplateName): Content {
  return {
    text: title.toUpperCase(),
    style: 'sectionTitle',
    headlineLevel: 1,
    margin: [0, template === 'template-modern' ? 11 : 10, 0, 5]
  } as Content;
}

function bulletSeparator(index: number, total: number) {
  return index < total - 1 ? ' • ' : '';
}

function sectionBlock(
  id: string,
  type: string,
  title: string,
  body: Content[],
  blocks: PdfLayoutBlockDiagnostic[],
  template: TemplateName
): Content[] {
  if (body.length === 0) return [];
  blocks.push({ id: `${id}-title`, type, breakBefore: false });
  body.forEach((_, index) => blocks.push({ id: `${id}-${index}`, type }));
  return [
    sectionTitle(title, template),
    ...body
  ];
}

/**
 * Exportada para a auditoria poder exercitar o `pageBreakBefore` REAL.
 *
 * O A12 do pdf-engine-audit definia uma `probe` local que imitava a assinatura e nunca era
 * invocada: o `fail` dela era inalcancavel, e o unico teste era `probe.length >= 2` — uma
 * tautologia sobre a aridade da propria funcao de teste. A regra de quebra de pagina mora
 * neste closure (depende de contentBottomLimit, qrBandTop, qrStrategy...), entao a forma
 * honesta de testa-la e construir um docDefinition de verdade e chamar o metodo dele.
 */
export function buildDocDefinition(
  resume: ResumeData,
  diagnostics: PdfRenderDiagnostics,
  watermarked: boolean,
  qrStrategy: QrReserveStrategy,
  profileImage: string | null,
  includeQrFooter: boolean,
  qrPngs: Map<string, string> = new Map()
): TDocumentDefinitions {
  const template = normalizeTemplate(resume.style?.template);
  const spec = TEMPLATE_SPECS[template];
  const color = themeColor(resume);
  const qrItems = getQrItems(resume);
  const margins: [number, number, number, number] = [...spec.margins];
  const safeZone = qrSafeZone(qrItems.length, template);

  // Altura que o cartao de QR realmente ocupa a partir do rodape. `qrSafeZone().height`
  // conta o padding vertical duas vezes e serve so para diagnostico.
  const qrReservedHeight = qrItems.length > 0
    ? safeZone.bottom + (safeZone.cardHeight || 0) + QR_BOX.verticalSafetyPadding
    : 0;

  // O cartao so e desenhado na pagina 1, mas `pageMargins` e global. Reservar a faixa nele
  // protege a pagina 1 e desperdicia a mesma altura em todas as outras — o que chega a somar
  // uma pagina inteira. A estrategia `page-1-only` mantem a margem padrao e empurra so o
  // conteudo da pagina 1, e o resultado e conferido no PDF gerado antes de ser aceito.
  if (qrItems.length > 0 && qrStrategy === 'reserve-all-pages') {
    margins[3] = Math.max(margins[3], qrReservedHeight);
  }

  const qrBandTop = A4.height - qrReservedHeight;
  // Limite inferior do conteudo, contado a partir do topo da pagina.
  const contentBottomLimit = A4.height - margins[3];

  diagnostics.qr = {
    enabled: qrItems.length > 0,
    count: qrItems.length,
    safeZone
  };

  const content: Content[] = [];
  const headerName = text(resume.personalInfo?.name);
  const headerJobTitle = text(resume.personalInfo?.jobTitle);
  const headerContactLine = contactLine(resume).join('  •  ');
  const plainHeaderStack: Content[] = [
    ...(headerName ? [{ text: headerName, style: spec.header === 'minimal' ? 'minimalName' : 'classicName' }] : []),
    ...(headerJobTitle ? [{ text: headerJobTitle, style: 'jobTitle' }] : []),
    // pdfmake so normaliza margens de 1, 2 ou 4 posicoes: com 3 o margin[3] fica undefined
    // e corrompe o cursor vertical da pagina inteira.
    ...(headerContactLine ? [{ text: headerContactLine, style: 'contact', margin: [0, headerName || headerJobTitle ? 8 : 0, 0, 0] }] : [])
  ];

  if (spec.header === 'band') {
    const modernContactRows = contactRows(resume);
    const modernHeaderStack: Content[] = [
      ...(headerName ? [{ text: headerName, style: 'modernName' }] : []),
      ...(headerJobTitle ? [{ text: headerJobTitle, style: 'modernJob' }] : []),
      ...(modernContactRows.length > 0
        ? [{
            table: {
              widths: ['*', '*'],
              body: modernContactRows.map(row => [
                { text: row[0], style: 'modernContact', border: [false, false, false, false] },
                { text: row[1], style: 'modernContact', border: [false, false, false, false] }
              ])
            },
            layout: {
              hLineWidth: () => 0,
              vLineWidth: () => 0,
              paddingLeft: () => 0,
              paddingRight: () => 8,
              paddingTop: () => 1.5,
              paddingBottom: () => 1.5
            },
            margin: [0, headerName || headerJobTitle ? 10 : 0, profileImage ? 8 : 0, 0]
          } as Content]
        : [])
    ];
    content.push({
      table: {
        widths: ['*', profileImage ? 86 : 0],
        body: [[
          {
            stack: modernHeaderStack.length ? modernHeaderStack : [{ text: '' }],
            border: [false, false, false, false],
            fillColor: color,
            margin: [margins[0], 22, 0, 15]
          },
          profileImage
            ? {
                image: profileImage,
                width: 68,
                height: 68,
                fit: [68, 68],
                border: [false, false, false, false],
                fillColor: color,
                alignment: 'right',
                margin: [0, 22, margins[2], 0]
              }
            : {
                text: '',
                width: 0,
                border: [false, false, false, false],
                fillColor: color
              }
        ]]
      },
      layout: 'noBorders',
      margin: [-margins[0], -margins[1], -margins[2], 18]
    } as Content);
  } else {
    content.push({
      columns: [
        {
          width: '*',
          stack: plainHeaderStack.length ? plainHeaderStack : [{ text: '' }]
        },
        profileImage
          ? { image: profileImage, width: 68, height: 68, fit: [68, 68], alignment: 'right' }
          : { text: '', width: 0 }
      ],
      columnGap: 16,
      margin: [0, 0, 0, 14]
    } as Content);
    content.push({ canvas: [{ type: 'line', x1: 0, y1: 0, x2: A4.width - margins[0] - margins[2], y2: 0, lineWidth: spec.header === 'minimal' ? 1.6 : 0.8, lineColor: spec.header === 'minimal' ? '#111827' : '#e5e7eb' }], margin: [0, 0, 0, 8] } as Content);
  }

  content.push(...sectionBlock('summary', 'summary', 'Resumo Profissional', text(resume.summary) ? [
    { text: multiline(resume.summary), style: 'paragraph' } as Content
  ] : [], diagnostics.blocks, template));

  content.push(...sectionBlock('experience', 'experiences', 'Experiência Profissional',
    (resume.experiences || [])
      .filter(exp => text(exp.jobTitle) || text(exp.company) || text(exp.description))
      .slice(0, MAX_PROFESSIONAL_EXPERIENCES)
      .map(exp => {
      const title = text(exp.jobTitle) || text(exp.company);
      const meta = text(exp.jobTitle)
        ? [text(exp.company), text(exp.location)].filter(Boolean).join(' • ')
        : text(exp.location);
      const date = [text(exp.startDate), text(exp.endDate)].filter(Boolean).join(' - ');
      const description = multiline(exp.description);
      const stack: Content[] = [
        {
          columns: [
            { text: title, style: 'itemTitle', width: '*' },
            ...(date ? [{ text: date, style: 'date', width: 'auto' }] : [])
          ],
          columnGap: 12
        }
      ];

      if (meta) stack.push({ text: meta, style: 'muted' });
      if (description) stack.push({ text: description, style: 'paragraph', margin: [0, 2, 0, 0] });

      return {
        stack,
        margin: [0, 0, 0, description ? 7 : 4],
        unbreakable: description.length < 650
      } as Content;
    }),
    diagnostics.blocks,
    template
  ));

  content.push(...sectionBlock('education', 'education', 'Formação Acadêmica',
    (resume.education || []).filter(edu => text(edu.degree) || text(edu.institution)).map(edu => {
      const primary = text(edu.degree) || text(edu.institution);
      const secondary = text(edu.degree) ? text(edu.institution) : '';
      const date = [text(edu.startDate), text(edu.endDate)].filter(Boolean).join(' - ');
      const stack: Content[] = [
        {
          columns: [
            { text: primary, style: 'itemTitle', width: '*' },
            ...(date ? [{ text: date, style: 'date', width: 'auto' }] : [])
          ],
          columnGap: 12
        }
      ];

      if (secondary) stack.push({ text: secondary, style: 'muted' });

      return {
        stack,
        margin: [0, 0, 0, 5],
        unbreakable: true
      } as Content;
    }),
    diagnostics.blocks,
    template
  ));

  content.push(...sectionBlock('courses', 'courses', 'Cursos Complementares',
    (resume.courses || []).filter(course => text(course.name) || text(course.institution)).map(course => {
      const primary = text(course.name) || text(course.institution);
      const secondary = text(course.name) ? text(course.institution) : '';
      const date = text(course.completionDate);
      const stack: Content[] = [{ text: primary, style: 'itemTitle' }];
      if (secondary) stack.push({ text: secondary, style: 'muted' });

      return {
        columns: [
          { stack, width: '*' },
          ...(date ? [{ text: date, style: 'date', width: 'auto' }] : [])
        ],
        margin: [0, 0, 0, 5],
        unbreakable: true
      } as Content;
    }),
    diagnostics.blocks,
    template
  ));

  const languages = (resume.languages || [])
    .filter(lang => text(lang.language))
    .map(lang => text(lang.proficiency) ? `${text(lang.language)}: ${text(lang.proficiency)}` : text(lang.language));

  content.push(...sectionBlock('languages', 'languages', 'Idiomas',
    languages.length > 0 ? [{
      text: languages
        .join('   •   '),
      style: 'paragraph'
    } as Content] : [],
    diagnostics.blocks,
    template
  ));

  const skills = (resume.skills || []).map(skill => text(skill)).filter(Boolean);
  content.push(...sectionBlock('skills', 'skills', 'Habilidades e Competências',
    skills.length > 0 ? [{
      text: skills.map((skill, index) => `${skill}${bulletSeparator(index, skills.length)}`).join(''),
      style: 'paragraph'
    } as Content] : [],
    diagnostics.blocks,
    template
  ));

  const footer: DynamicContent = (currentPage: number) => {
    if (currentPage !== 1 || qrItems.length === 0 || !includeQrFooter) return { text: '' };
    // A faixa do rodape comeca em `A4.height - margins[3]`; o cartao precisa subir ate
    // `A4.height - safeZone.bottom - cardHeight`. Com a margem padrao o deslocamento e
    // negativo, e o pdfmake aceita margem negativa (o cabecalho `band` ja depende disso).
    const footerTopOffset = margins[3] - safeZone.bottom - (safeZone.cardHeight || 0);
    return {
      margin: [margins[0], footerTopOffset, safeZone.right, 0],
      columns: [
        { text: '', width: '*' },
        {
          width: safeZone.cardWidth || safeZone.width,
          table: {
            widths: qrItems.map(() => QR_BOX.size),
            body: [[
              ...qrItems.map(item => ({
                stack: [
                  // Icone da rede, igual ao do motor Canva. Sem o arquivo, cai no rotulo de
                  // texto de antes — o cartao continua identificavel, so perde a marca.
                  qrIconDataUrl(item.icon)
                    ? {
                        image: qrIconDataUrl(item.icon),
                        width: QR_BOX.iconSize,
                        height: QR_BOX.iconSize,
                        alignment: 'center',
                        margin: [0, 0, 0, QR_BOX.iconToQrGap]
                      }
                    : { text: item.label, fontSize: QR_BOX.labelSize, bold: true, alignment: 'center', margin: [0, 0, 0, QR_BOX.iconToQrGap] },
                  // Imagem PNG, e nao o `qr` vetorial do pdfmake.
                  //
                  // O vetor posiciona cada modulo em coordenada fracionaria (QR_BOX.size /
                  // modulos nao da inteiro) e todo rasterizador arredonda cada borda para um
                  // pixel diferente: no zoom de tela o codigo sai com colunas de larguras
                  // desiguais e modulos fundidos. O PNG e gerado com pixels por modulo
                  // INTEIRO, entao o desenho ja nasce uniforme — e e o mesmo caminho que o
                  // motor Canva sempre usou.
                  //
                  // ECC 'M' continua: 'H' inflava o QR para 57 modulos (0,31 mm/modulo
                  // impresso), abaixo do que uma camera de celular le.
                  qrPngs.get(item.value)
                    ? { image: qrPngs.get(item.value), width: QR_BOX.size, height: QR_BOX.size, margin: [0, 0, 0, 0] }
                    : { qr: item.value, fit: QR_BOX.size, eccLevel: QR_ERROR_CORRECTION, margin: [0, 0, 0, 0] }
                ],
                margin: [0, 0, 0, 0],
                border: [false, false, false, false]
              }))
            ]]
          },
          layout: {
            hLineWidth: () => 0,
            vLineWidth: () => 0,
            paddingLeft: () => QR_BOX.padding / 2,
            paddingRight: () => QR_BOX.padding / 2,
            paddingTop: () => QR_BOX.padding / 2,
            paddingBottom: () => QR_BOX.padding / 2
          },
          fillColor: '#ffffff'
        } as Content
      ]
    };
  };

  // `pageBreakBefore` recebe nos de todos os niveis (containers e folhas). Marcar os blocos
  // de topo com um id da uma ancora confiavel: o inicio do proximo `blk-` limita onde o
  // bloco atual termina, que e o dado que o pdfmake nao expoe (`nodeInfo.height` vem vazio).
  const TOP_LEVEL_BLOCK_ID = /^blk-\d+$/;
  content.forEach((node, index) => {
    node.id = `blk-${index}`;
  });

  // Espaco minimo que um titulo de secao precisa deixar abaixo de si: ele proprio mais duas
  // linhas do primeiro item. Abaixo disso o titulo fica orfao no rodape.
  const MIN_SPACE_AFTER_SECTION_TITLE = spec.baseFontSize * 1.6 * 3;

  /**
   * Altura do bloco de titulo de secao: margem de cima + a linha + margem de baixo.
   *
   * Espelha `sectionTitle()` e o estilo `sectionTitle` daqui de baixo. E o quanto o proximo
   * bloco comeca abaixo do titulo — o dado que decide se o conteudo da secao cai na faixa
   * do QR enquanto o titulo fica.
   */
  const SECTION_TITLE_HEIGHT = (template === 'template-modern' ? 11 : 10)
    + (template === 'template-minimalist' ? 9 : 10) * 1.18
    + 5;

  return {
    pageSize: 'A4',
    pageMargins: margins,
    watermark: watermarked
      ? {
          text: 'PREVIEW',
          color: '#6b7280',
          opacity: 0.07,
          bold: true,
          italics: false,
          fontSize: 96
        }
      : undefined,
    defaultStyle: {
      font: pdfFontFamilyFor(template),
      fontSize: spec.baseFontSize,
      color: '#1f2937',
      lineHeight: 1.18
    },
    styles: {
      modernName: { fontSize: 21, bold: true, color: '#ffffff' },
      modernJob: { fontSize: 12, color: '#dbeafe', margin: [0, 2, 0, 0] },
      modernContact: { fontSize: 7.6, color: '#eff6ff', lineHeight: 1.18 },
      classicName: { fontSize: 24, bold: true, color },
      minimalName: { fontSize: 18, bold: true, color: '#111827', characterSpacing: 1.2 },
      jobTitle: { fontSize: 11, color: '#4b5563', margin: [0, 2, 0, 0] },
      contact: { fontSize: 8.4, color: '#374151', lineHeight: 1.25 },
      sectionTitle: {
        fontSize: template === 'template-minimalist' ? 9 : 10,
        bold: true,
        color: spec.sectionColor === 'theme' ? color : '#111827',
        characterSpacing: 0.8,
        decoration: template === 'template-minimalist' ? undefined : 'underline',
        decorationColor: '#d1d5db'
      },
      itemTitle: { bold: true, fontSize: spec.baseFontSize + 0.6, color: '#111827' },
      paragraph: { color: '#374151', lineHeight: 1.22 },
      muted: { color: '#4b5563', margin: [0, 1, 0, 0] },
      date: { color: '#6b7280', fontSize: 7.8, alignment: 'right' }
    },
    content,
    footer,
    // O pdfmake entrega os vizinhos como Arrays de `nodeInfo`
    // (layoutBuilder.js: `pageBreakBeforeFct(node.nodeInfo, following, next, previous)`)
    // e so calcula `previous` se a funcao declarar 4 parametros.
    pageBreakBefore(currentNode: any, following: any[], nextPage: any[], previous: any[]) {
      // So blocos de topo: quebrar dentro de um `columns`/`stack` desmontaria o bloco.
      if (!TOP_LEVEL_BLOCK_ID.test(currentNode.id || '')) return false;
      // Quebrar antes do primeiro no da pagina so produz uma pagina em branco.
      if (previous.length === 0) return false;

      const proximoBloco = following.find(node => TOP_LEVEL_BLOCK_ID.test(node.id || ''));
      const top = currentNode.startPosition?.top;
      if (typeof top !== 'number') return false;

      // Titulo de secao sozinho no rodape desce junto com o conteudo dele.
      //
      // A checagem usa so a posicao do proprio titulo. O `startPosition` do bloco seguinte
      // nao serve: um bloco `unbreakable` que nao coube guarda a posicao da tentativa na
      // pagina anterior, entao ele se apresenta como se ainda estivesse nela.
      if (currentNode.headlineLevel === 1) {
        if (!proximoBloco) return true;
        /**
         * O limite util nao e a margem inferior quando o cartao de QR esta na pagina.
         *
         * Este teste usava `contentBottomLimit` enquanto a regra do cartao, logo abaixo, usa
         * `qrBandTop` — e `qrBandTop` fica bem mais alto. Um titulo que passava entre os dois
         * limites era aprovado aqui, desenhado, e so entao o primeiro item da secao batia na
         * faixa e descia para a pagina seguinte: titulo orfao no rodape, conteudo na outra
         * folha. Foi assim que "FORMAÇÃO ACADÊMICA" ficou sozinha, a 4,4pt da faixa.
         */
        if (top + MIN_SPACE_AFTER_SECTION_TITLE > contentBottomLimit) return true;

        /**
         * Contra a faixa do QR a exigencia e outra, e menor.
         *
         * Aqui nao se pede espaco para o titulo mais duas linhas: pede-se exatamente o que
         * decide se o conteudo desce. O bloco seguinte quebra quando o topo DELE alcanca a
         * faixa, e o topo dele e o do titulo mais a altura do titulo. Entao a condicao e
         * essa, e nada mais — usar `MIN_SPACE_AFTER_SECTION_TITLE` aqui reservava 43pt onde
         * 28 bastam e fazia a pagina 1 parar cedo demais (o A3-fuzz mediu 42,7pt de folga
         * mediana desperdicada, contra o limite de 25).
         */
        const cartaoNestaPagina = qrItems.length > 0
          && qrStrategy === 'page-1-only'
          && currentNode.pageNumbers?.[0] === 1;
        if (cartaoNestaPagina && top + SECTION_TITLE_HEIGHT >= qrBandTop) return true;
      }

      if (qrItems.length === 0 || qrStrategy !== 'page-1-only') return false;
      // O cartao de QR so e desenhado na pagina 1.
      if (currentNode.pageNumbers?.[0] !== 1) return false;

      // O bloco comeca dentro da faixa do cartao.
      if (top >= qrBandTop) return true;

      // Ultimo bloco de uma pagina 1 que transbordou: ele desceu ate a margem inferior,
      // logo cruzou a faixa. Quando nada sobra para a pagina 2 o documento acabou aqui e
      // nao da para inferir a altura do bloco — nesse caso a conferencia do PDF gerado
      // decide se a estrategia vale.
      return !proximoBloco && nextPage.length > 0 && contentBottomLimit > qrBandTop;
    },
    info: {
      title: fileNameFor(resume).replace(/\.pdf$/, ''),
      author: 'VelCurrículo',
      subject: 'Currículo profissional',
      keywords: 'currículo, resume, ATS',
      creator: 'VelCurrículo PDF Engine',
      producer: 'pdfmake'
    },
    compress: true
  };
}

/**
 * Conta as paginas pelo proprio documento, via `bufferedPageRange()` do pdfkit.
 *
 * A versao anterior procurava `/Type /Page` no binario. Funciona enquanto o pdfkit nao
 * comprimir os dicionarios de objeto — no dia em que comprimir, devolve `1` em silencio, e
 * esse numero vai para o cliente e para a tabela `pdf_renders`.
 *
 * Escutar `pageAdded` tambem nao serve: o `createPdfKitDocument` do pdfmake ja monta o
 * documento inteiro antes de retornar, entao nao sobra evento para ouvir.
 */
function renderBuffer(docDefinition: TDocumentDefinitions): Promise<{ buffer: Buffer; pageCount: number }> {
  return new Promise((resolve, reject) => {
    const printer = new PdfPrinter(pdfFontDescriptors());
    const pdfDoc = printer.createPdfKitDocument(docDefinition, { bufferPages: true });
    const pageCount = Math.max(1, pdfDoc.bufferedPageRange().count);
    const chunks: Buffer[] = [];
    pdfDoc.on('data', chunk => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    pdfDoc.on('end', () => resolve({ buffer: Buffer.concat(chunks), pageCount }));
    pdfDoc.on('error', reject);
    pdfDoc.end();
  });
}

/**
 * Confere, no PDF gerado, se o conteudo da pagina 1 respeitou a faixa do cartao de QR.
 *
 * A conferencia e puramente posicional. Com as fontes embutidas o PDF usa Identity-H e as
 * strings do content stream carregam glyph ids, nao Unicode — qualquer regra baseada no
 * texto (por exemplo ignorar as etiquetas "LinkedIn"/"WhatsApp") sairia errada. Por isso o
 * render usado aqui vem sem o rodape: assim tudo que aparece na faixa e conteudo de fato.
 */
function page1ContentClearsQrBand(buffer: Buffer, safeZone: QrSafeZone): boolean {
  const page1 = extractPdfTextItems(buffer).filter(item => item.page === 1 && item.text.trim());
  // Sem nenhum item legivel a leitura falhou; nesse caso nao se aprova o atalho.
  if (page1.length === 0) return false;

  const bandTop = safeZone.bottom + (safeZone.cardHeight || 0) + (safeZone.verticalPadding || 0);
  return !page1.some(item => item.y < bandTop);
}

export async function renderResumePdf(request: PdfRenderRequest): Promise<PdfRenderResult> {
  const resume = request.resume;
  const template = normalizeTemplate(resume.style?.template);
  const watermarked = request.options?.watermark === true || request.options?.source === 'preview';
  const diagnostics: PdfRenderDiagnostics = {
    engine: 'pdfmake',
    template,
    pages: 1,
    source: request.options?.source,
    watermarked,
    image: {
      included: false,
      source: 'none'
    },
    qr: {
      enabled: false,
      count: 0,
      safeZone: { width: 0, height: 0, bottom: 0, right: 0 }
    },
    blocks: [],
    warnings: [],
    generatedAt: new Date().toISOString()
  };

  // A foto e normalizada uma unica vez: e a etapa cara e cada passada de `buildDocDefinition`
  // reemitiria os mesmos avisos.
  const profileImage = await imageToDataUrl(resume.personalInfo?.profilePicture || '', diagnostics);

  const qrItems = getQrItems(resume);
  const safeZone = qrSafeZone(qrItems.length, template);

  // PNGs gerados uma unica vez: `buildDocDefinition` roda duas vezes (uma por estrategia de
  // reserva) e codificar o QR de novo a cada passada seria desperdicio puro.
  // Icones lidos e reduzidos antes das passadas de layout, que sao sincronas.
  await loadQrIcons(qrItems);

  const qrPngs = new Map<string, string>();
  for (const item of qrItems) {
    const png = await qrPngDataUrl(item.value);
    if (png) qrPngs.set(item.value, png);
    else addWarning(diagnostics, 'qr_png_failed', `Nao foi possivel gerar o PNG do QR de ${item.label}; o codigo cai no desenho vetorial.`);
  }

  const renderWith = async (strategy: QrReserveStrategy, includeQrFooter: boolean) => {
    // `buildDocDefinition` acumula em `blocks`; sem zerar, a segunda passada duplicaria tudo.
    diagnostics.blocks = [];
    return renderBuffer(buildDocDefinition(resume, diagnostics, watermarked, strategy, profileImage, includeQrFooter, qrPngs));
  };

  let qrStrategy: QrReserveStrategy = 'page-1-only';

  if (qrItems.length > 0) {
    // A estrategia enxuta depende de estimar onde cada bloco termina, coisa que o pdfmake nao
    // informa. Entao o layout e conferido antes: renderiza sem o rodape (o cartao nao muda o
    // fluxo do conteudo, so ocupa a margem) e mede se algo desceu ate a faixa do cartao.
    const semRodape = await renderWith(qrStrategy, false);
    if (!page1ContentClearsQrBand(semRodape.buffer, safeZone)) qrStrategy = 'reserve-all-pages';
  }

  const { buffer, pageCount } = await renderWith(qrStrategy, true);

  diagnostics.pages = pageCount;

  if (diagnostics.qr.enabled) {
    diagnostics.qrStrategy = qrStrategy;
    diagnostics.blocks.push({
      id: 'qr-safe-zone',
      type: 'qr',
      page: 1,
      protectedFromQr: true
    });
  }

  return {
    pdfBase64: buffer.toString('base64'),
    fileName: fileNameFor(resume),
    pageCount: diagnostics.pages,
    byteLength: buffer.byteLength,
    diagnostics,
    watermarked
  };
}
