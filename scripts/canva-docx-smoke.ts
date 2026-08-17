/// <reference lib="dom" />

import { strFromU8, unzipSync } from 'fflate';
import { buildCanvasDocument, type CanvasNode, type CanvasTextNode } from '../services/canvaDocument';
import { createCanvaDocxBlob, resolveDocxTextRunFont } from '../services/canvaDocxExport';
import { DOCX_FONT_SOURCES } from '../services/canvaDocxFonts';
import {
  assertDocxFontAssets,
  assertDocxPackageGraph,
  deobfuscateDocxFontBytes,
  isTrueTypeSignature,
  loadDocxTestFontAssets,
} from './canva-docx-test-fonts';
import type { ResumeData, Style } from '../types';

const assert = (condition: unknown, message: string) => {
  if (!condition) throw new Error(message);
};

const onePixelPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=';
const onePixelJpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAH/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAEFAqf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAEDAQE/ASP/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAECAQE/ASP/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAY/An//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAE/IX//2gAMAwEAAgADAAAAEP/EABQRAQAAAAAAAAAAAAAAAAAAABD/2gAIAQMBAT8QH//EABQRAQAAAAAAAAAAAAAAAAAAABD/2gAIAQIBAT8QH//EABQQAQAAAAAAAAAAAAAAAAAAABD/2gAIAQEAAT8QH//Z';
const fontAssets = loadDocxTestFontAssets();
assertDocxFontAssets(fontAssets, 'font-assets', assert);

const collectTextNodes = (nodes: CanvasNode[]): CanvasTextNode[] => nodes.flatMap(node => {
  if (node.visible === false) return [];
  if (node.type === 'group') return collectTextNodes(node.children);
  return node.type === 'text' ? [node] : [];
});

const collectTextNodeCount = (nodes: CanvasNode[]): number => nodes.reduce((total, node) => {
  if (node.visible === false) return total;
  if (node.type === 'text') return total + 1;
  if (node.type === 'group') return total + collectTextNodeCount(node.children);
  return total;
}, 0);

const validateEmbeddedFonts = (zip: Record<string, Uint8Array>, label: string) => {
  const contentTypesXml = strFromU8(zip['[Content_Types].xml']);
  const relationshipsXml = strFromU8(zip['word/_rels/document.xml.rels']);
  const fontTableXml = strFromU8(zip['word/fontTable.xml']);
  const fontRelationshipsXml = strFromU8(zip['word/_rels/fontTable.xml.rels']);
  const settingsXml = strFromU8(zip['word/settings.xml']);

  assert(contentTypesXml.includes('Extension="odttf" ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont"'), `${label}: content type .odttf ausente.`);
  assert(contentTypesXml.includes('PartName="/word/fontTable.xml"'), `${label}: content type do fontTable ausente.`);
  assert(contentTypesXml.includes('PartName="/word/settings.xml"'), `${label}: content type do settings ausente.`);
  assert(relationshipsXml.includes('relationships/fontTable" Target="fontTable.xml"'), `${label}: relationship do fontTable ausente.`);
  assert(relationshipsXml.includes('relationships/settings" Target="settings.xml"'), `${label}: relationship do settings ausente.`);
  assert(settingsXml.includes('<w:embedTrueTypeFonts/>'), `${label}: settings precisa habilitar embedTrueTypeFonts.`);
  assert(settingsXml.includes('<w:saveSubsetFonts w:val="0"/>'), `${label}: settings precisa desativar subset para DOCX editavel.`);

  for (const source of DOCX_FONT_SOURCES) {
    const fontPath = `word/fonts/${source.targetFileName}`;
    const fontBytes = zip[fontPath];
    assert(Boolean(fontBytes), `${label}: fonte embutida ausente: ${fontPath}.`);
    assert(fontTableXml.includes(`w:name="${source.familyName}"`), `${label}: familia ausente no fontTable: ${source.familyName}.`);
    assert(fontTableXml.includes(`r:id="${source.relationshipId}"`), `${label}: r:id ausente no fontTable: ${source.relationshipId}.`);
    assert(fontTableXml.includes(`w:fontKey="${source.fontKey}"`), `${label}: fontKey ausente no fontTable: ${source.fileName}.`);
    assert(fontRelationshipsXml.includes(`Id="${source.relationshipId}"`), `${label}: relationship de fonte ausente: ${source.relationshipId}.`);
    assert(fontRelationshipsXml.includes(`Target="fonts/${source.targetFileName}"`), `${label}: relationship de fonte aponta para alvo errado: ${source.targetFileName}.`);
    assert(fontRelationshipsXml.includes('officeDocument/2006/relationships/font'), `${label}: relationship type de fonte ausente.`);
    const recovered = deobfuscateDocxFontBytes(fontBytes, source.fontKey);
    assert(isTrueTypeSignature(recovered), `${label}: fonte .odttf nao deobfusca para TTF valido: ${source.fileName}.`);
  }
};

const baseResume = (template: Style['template'], overrides: Partial<ResumeData> = {}): ResumeData => ({
  personalInfo: {
    name: 'Marina Costa',
    jobTitle: 'Analista de Produto',
    email: 'marina@example.com',
    phone: '(37) 99999-0000',
    whatsappPhone: '(37) 99999-0000',
    address: 'Nova Serrana, MG',
    age: '29',
    maritalStatus: 'Solteiro(a)',
    cnh: 'B',
    linkedin: 'linkedin.com/in/marinacosta',
    profilePicture: '',
  },
  summary: 'Profissional com experiencia em produto, atendimento, processos e melhoria continua. Texto longo o bastante para validar quebras fixas no DOCX.',
  experiences: [{
    id: 'exp-1',
    jobTitle: 'Analista de Produto',
    company: 'Vel Sites',
    location: 'Minas Gerais',
    startDate: 'Jan 2021',
    endDate: 'Atual',
    description: 'Liderou discovery, organizou requisitos e acompanhou entregas com foco em clareza, qualidade e resultado para o usuario final.',
  }],
  education: [{
    id: 'edu-1',
    degree: 'Administracao',
    institution: 'Universidade de Teste',
    startDate: '2017',
    endDate: '2020',
  }],
  courses: Array.from({ length: 8 }, (_, index) => ({
    id: `course-${index}`,
    name: `Curso complementar ${index + 1}`,
    institution: 'Instituicao',
    completionDate: '2024',
  })),
  languages: [{ id: 'lang-1', language: 'Ingles', proficiency: 'Intermediário' }],
  skills: ['Produto', 'Processos', 'Atendimento', 'Excel'],
  style: {
    template,
    color: '#002E9E',
    showQRCode: true,
    showLinkedinQr: true,
  },
  ...overrides,
});

for (const template of ['template-modern', 'template-classic', 'template-minimalist'] as Style['template'][]) {
  const documentModel = buildCanvasDocument(baseResume(template));
  const blob = createCanvaDocxBlob(documentModel, documentModel.pages.map(() => onePixelPng), { fontAssets });
  const zip = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  const documentXml = strFromU8(zip['word/document.xml']);
  const relationshipsXml = strFromU8(zip['word/_rels/document.xml.rels']);
  const contentTypesXml = strFromU8(zip['[Content_Types].xml']);
  const expectedTextboxes = documentModel.pages.reduce((total, page) => total + collectTextNodeCount(page.nodes), 0);
  const actualTextboxes = (documentXml.match(/<v:textbox/g) || []).length;
  const actualBackgrounds = (documentXml.match(/id="background-\d+"/g) || []).length;

  assert(Boolean(zip['[Content_Types].xml']), `${template}: DOCX precisa ter content types.`);
  assert(Boolean(zip['_rels/.rels']), `${template}: DOCX precisa ter relationship raiz.`);
  assert(Boolean(zip['word/document.xml']), `${template}: DOCX precisa ter document.xml.`);
  assert(Boolean(zip['word/_rels/document.xml.rels']), `${template}: DOCX precisa ter relationships do documento.`);
  assert(Boolean(zip['word/media/background-1.png']), `${template}: DOCX precisa ter fundo da primeira pagina.`);
  assert(contentTypesXml.includes('wordprocessingml.document.main+xml'), `${template}: content type principal ausente.`);
  assert(relationshipsXml.includes('officeDocument/2006/relationships/image'), `${template}: relationship de imagem ausente.`);
  assert(actualBackgrounds === documentModel.pages.length, `${template}: precisa ter um fundo VML por pagina.`);
  assert(documentXml.includes('<v:imagedata'), `${template}: fundo deve referenciar a midia renderizada.`);
  assert(actualTextboxes === expectedTextboxes, `${template}: quantidade de textboxes deve espelhar os textos (${actualTextboxes}/${expectedTextboxes}).`);
  assert(documentXml.includes('position:absolute'), `${template}: textboxes precisam usar posicionamento absoluto.`);
  assert(documentXml.includes('<w:pgMar w:top="0"'), `${template}: margens devem ser zero.`);
  assertDocxPackageGraph(zip, template, assert);
  documentModel.pages.flatMap(page => page.nodes).forEach(node => {
    if (node.type !== 'text') return;
    const font = resolveDocxTextRunFont(node);
    assert(documentXml.includes(`w:ascii="${font.familyName}"`), `${template}: fonte DOCX resolvida ausente no XML: ${font.familyName}.`);
  });
  validateEmbeddedFonts(zip, template);
}

const multiPageResume = baseResume('template-modern', {
  summary: Array.from({ length: 150 }, (_, index) => `linha ${index + 1} com conteudo suficiente para forcar varias paginas`).join(' '),
  experiences: [],
  education: [],
  courses: [],
  languages: [],
  skills: [],
});
const multiPageDocument = buildCanvasDocument(multiPageResume);
assert(multiPageDocument.pages.length > 1, 'Cenario multipagina precisa gerar mais de uma pagina.');
const multiPageBlob = createCanvaDocxBlob(multiPageDocument, multiPageDocument.pages.map(() => onePixelPng), { fontAssets });
const multiPageZip = unzipSync(new Uint8Array(await multiPageBlob.arrayBuffer()));
const multiPageXml = strFromU8(multiPageZip['word/document.xml']);
assert((multiPageXml.match(/id="background-\d+"/g) || []).length === multiPageDocument.pages.length, 'DOCX multipagina deve ter um fundo por pagina.');
assert((multiPageXml.match(/w:type="page"/g) || []).length === multiPageDocument.pages.length - 1, 'DOCX multipagina deve separar paginas com page breaks.');

// O cartao de QR so existe na pagina 1, mas o bloco partido levava a largura estreitada junto
// para a continuacao. No Word isso vira um textbox curto com faixa morta a direita — este
// cenario cobre ate o fragmento de fragmento (`-cont-...-cont-...`), que passa duas vezes pela
// restauracao. A conferencia e no XML porque o defeito so importa depois de virar textbox.
const larguraDosTextboxes = [...multiPageXml.matchAll(/id="textbox-p(\d+)-([^"]+)"[^>]*style="([^"]*)"/g)].map(match => ({
  pagina: Number(match[1]),
  id: match[2],
  larguraPt: Number(/width:([\d.]+)pt/.exec(match[3])?.[1] ?? NaN),
}));
assert(larguraDosTextboxes.length > 0 && larguraDosTextboxes.every(caixa => Number.isFinite(caixa.larguraPt)), 'DOCX multipagina: todo textbox precisa declarar largura em pt.');

const paginasComQr = multiPageDocument.pages
  .map((page, index) => (page.nodes.some(node => node.type === 'qrGroup') ? index + 1 : 0))
  .filter(Boolean);
assert(paginasComQr.length === 1 && paginasComQr[0] === 1, 'Cenario multipagina precisa ter o cartao de QR so na pagina 1.');

const estreitadosNaPagina1 = collectTextNodes(multiPageDocument.pages[0].nodes).filter(node => node.qrUnrestricted);
assert(estreitadosNaPagina1.length > 0, 'Cenario multipagina parou de desviar do QR na pagina 1 — a assercao abaixo viraria letra morta.');

const paginasSemQr = [...new Set(larguraDosTextboxes.map(caixa => caixa.pagina))].filter(numero => !paginasComQr.includes(numero));
assert(paginasSemQr.length > 0, 'Cenario multipagina precisa ter ao menos uma pagina sem cartao de QR.');
// Sem esta contagem, o laco abaixo pode nao iterar nenhuma vez — nenhuma continuacao caiu
// em pagina sem QR — e a assercao de largura, que e o ponto do cenario, nunca roda.
const continuacoesForaDoQr = larguraDosTextboxes.filter(caixa => (
  caixa.id.includes('-cont-') && paginasSemQr.includes(caixa.pagina)
));
assert(
  continuacoesForaDoQr.length > 0,
  'Cenario multipagina precisa colocar ao menos uma continuacao (-cont-) numa pagina sem cartao de QR; sem isso a comparacao de largura abaixo e letra morta.',
);
for (const pagina of paginasSemQr) {
  const daPagina = larguraDosTextboxes.filter(caixa => caixa.pagina === pagina);
  const referencia = daPagina.find(caixa => caixa.id.startsWith('summary-title'));
  assert(Boolean(referencia), `DOCX multipagina: pagina ${pagina} deveria repetir o titulo da secao como referencia de largura cheia.`);
  for (const continuacao of daPagina.filter(caixa => caixa.id.includes('-cont-'))) {
    assert(
      Math.abs(continuacao.larguraPt - referencia!.larguraPt) < 0.5,
      `DOCX multipagina: ${continuacao.id} saiu com ${continuacao.larguraPt.toFixed(1)}pt numa pagina sem cartao de QR, enquanto o titulo ao lado tem ${referencia!.larguraPt.toFixed(1)}pt — a coluna estreita do QR viajou para o Word.`,
    );
  }
}

const jpegDocument = buildCanvasDocument(baseResume('template-modern', {
  summary: 'Caso curto para validar extensao JPEG no pacote DOCX.',
  experiences: [],
  education: [],
  courses: [],
  languages: [],
  skills: [],
}));
const jpegBlob = createCanvaDocxBlob(jpegDocument, jpegDocument.pages.map(() => onePixelJpeg), { fontAssets });
const jpegZip = unzipSync(new Uint8Array(await jpegBlob.arrayBuffer()));
const jpegDocumentXml = strFromU8(jpegZip['word/document.xml']);
const jpegRelationshipsXml = strFromU8(jpegZip['word/_rels/document.xml.rels']);
const jpegContentTypesXml = strFromU8(jpegZip['[Content_Types].xml']);
assert(Boolean(jpegZip['word/media/background-1.jpg']), 'DOCX com JPEG precisa usar extensao .jpg.');
assert(!jpegZip['word/media/background-1.png'], 'DOCX com JPEG nao deve salvar midia com extensao .png.');
assert(jpegDocumentXml.includes('o:title="background-1.jpg"'), 'Document XML do JPEG deve nomear a midia como .jpg.');
assert(!jpegDocumentXml.includes('o:title="background-1.png"'), 'Document XML do JPEG nao deve manter metadado .png.');
assert(jpegRelationshipsXml.includes('media/background-1.jpg'), 'Relationship JPEG precisa apontar para .jpg.');
assert(jpegContentTypesXml.includes('Extension="jpg" ContentType="image/jpeg"'), 'Content types deve declarar JPG.');

const visualBlob = createCanvaDocxBlob(jpegDocument, jpegDocument.pages.map(() => onePixelPng), { textLayer: false });
const visualZip = unzipSync(new Uint8Array(await visualBlob.arrayBuffer()));
const visualDocumentXml = strFromU8(visualZip['word/document.xml']);
const visualRelationshipsXml = strFromU8(visualZip['word/_rels/document.xml.rels']);
const visualContentTypesXml = strFromU8(visualZip['[Content_Types].xml']);
assert(!visualDocumentXml.includes('<v:textbox'), 'DOCX fallback sem camada editavel nao deve renderizar textboxes por cima da pagina.');
assert(!visualZip['word/fontTable.xml'], 'DOCX fallback sem camada editavel nao deve carregar fontTable inutil.');
assert(!visualZip['word/settings.xml'], 'DOCX fallback sem camada editavel nao deve depender de settings de fonte.');
assert(!visualContentTypesXml.includes('obfuscatedFont'), 'DOCX fallback sem camada editavel nao deve embutir fontes porque o texto ja esta rasterizado.');
assert(visualDocumentXml.includes('<v:imagedata'), 'DOCX fallback sem camada editavel deve conter imagem A4 da pagina.');
assert(visualRelationshipsXml.includes('officeDocument/2006/relationships/image'), 'DOCX fallback sem camada editavel deve apontar para a imagem da pagina.');

const visualWithFontsBlob = createCanvaDocxBlob(jpegDocument, jpegDocument.pages.map(() => onePixelPng), { textLayer: false, fontAssets });
const visualWithFontsZip = unzipSync(new Uint8Array(await visualWithFontsBlob.arrayBuffer()));
const visualWithFontsContentTypesXml = strFromU8(visualWithFontsZip['[Content_Types].xml']);
const visualWithFontsDocumentXml = strFromU8(visualWithFontsZip['word/document.xml']);
assert(!visualWithFontsDocumentXml.includes('<v:textbox'), 'DOCX fallback sem camada editavel deve ignorar camada editavel mesmo se receber fontAssets.');
assert(!visualWithFontsZip['word/fontTable.xml'], 'DOCX fallback sem camada editavel deve ignorar fontAssets quando textLayer=false.');
assert(!visualWithFontsZip['word/settings.xml'], 'DOCX fallback sem camada editavel com textLayer=false nao deve criar settings de fonte.');
assert(!Object.keys(visualWithFontsZip).some(path => path.startsWith('word/fonts/')), 'DOCX fallback sem camada editavel com textLayer=false nao deve incluir arquivos de fonte.');
assert(!visualWithFontsContentTypesXml.includes('obfuscatedFont'), 'DOCX fallback sem camada editavel com textLayer=false nao deve declarar .odttf.');
assertDocxPackageGraph(visualWithFontsZip, 'visual-with-fonts', assert);

console.log(`Canva DOCX smoke ok: 3 templates + ${multiPageDocument.pages.length} paginas no cenario longo.`);
