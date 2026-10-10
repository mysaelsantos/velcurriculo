import { strToU8, zipSync } from 'fflate';
import type { ResumeData } from '../types.js';
import { escapeXml } from '../shared/xmlText.js';
import { hexWithoutHash } from '../shared/hexColor.js';
import { resumeFileName } from '../shared/resumeFileName.js';
import type { CanvasDocument, CanvasNode, CanvasTextNode } from './canvaDocument.js';
import { buildCanvaResumeDocument } from './canvaPdfDownload.js';
import {
  fontPartFiles,
  loadCanvaDocxFontAssets,
  type DocxFontAsset,
} from './canvaDocxFonts.js';
import {
  fontPxToHalfPoints,
  getDocxRenderProfile,
  letterSpacingPxToTwips,
  lineHeightToTwips,
  pxHeightToPt,
  pxToPtX,
  pxToPtY,
  pxWidthToPt,
  textboxHeightPx,
  textboxNodeYOffsetPx,
  type DocxRenderProfile,
} from './canvaDocxRenderProfile.js';

type DocxMedia = {
  fileName: string;
  contentType: 'image/png' | 'image/jpeg';
  bytes: Uint8Array;
  relationshipId: string;
};

type CanvaDocxBlobOptions = {
  fontAssets?: DocxFontAsset[];
  textLayer?: boolean;
  renderProfile?: DocxRenderProfile;
};

export type CanvaDocxDownloadResult = {
  documentModel: CanvasDocument;
  blob: Blob;
  fileName: string;
  pageCount: number;
};

type PositionedTextNode = CanvasTextNode & {
  absoluteX: number;
  absoluteY: number;
};

export const getCanvaDocxFileName = (resume: ResumeData) => resumeFileName(resume.personalInfo?.name, 'docx');

const escapeAttr = escapeXml;

const stripHash = hexWithoutHash;

const sanitizeId = (value: string) => value.replace(/[^A-Za-z0-9_-]/g, '_');

const dataUrlToMedia = (dataUrl: string, index: number, relationshipId: string): DocxMedia => {
  const match = /^data:(image\/png|image\/jpeg);base64,(.+)$/i.exec(dataUrl);
  if (!match) throw new Error('Imagem do DOCX precisa estar em PNG ou JPEG base64.');
  const contentType = match[1].toLowerCase() as DocxMedia['contentType'];
  return {
    fileName: `background-${index + 1}.${contentType === 'image/jpeg' ? 'jpg' : 'png'}`,
    contentType,
    bytes: Uint8Array.from(atob(match[2]), char => char.charCodeAt(0)),
    relationshipId,
  };
};

const collectTextNodes = (nodes: CanvasNode[], offsetX = 0, offsetY = 0): PositionedTextNode[] => (
  nodes.flatMap(node => {
    if (node.visible === false) return [];
    const absoluteX = offsetX + node.x;
    const absoluteY = offsetY + node.y;
    if (node.type === 'text') return [{ ...node, absoluteX, absoluteY }];
    if (node.type === 'group') return collectTextNodes(node.children, absoluteX, absoluteY);
    return [];
  })
);

const textboxShapeType = () => (
  '<v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe">'
  + '<v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/>'
  + '</v:shapetype>'
);

/**
 * O `v:shape` da imagem de fundo referencia `#_x0000_t75`, o shapetype de imagem do VML.
 * O Word tem esse tipo embutido e nem repara na falta, mas consumidores estritos
 * (LibreOffice, Google Docs, Pages, parsers de docx) podem descartar o shape — e e nele que
 * estao a faixa colorida, a foto, os QRs e os chips. Sem ele sobra so o texto solto.
 */
const imageShapeType = () => (
  '<v:shapetype id="_x0000_t75" coordsize="21600,21600" o:spt="75" o:preferrelative="t" path="m@4@5l@4@11@9@11@9@5xe" filled="f" stroked="f">'
  + '<v:stroke joinstyle="miter"/>'
  + '<v:formulas>'
  + '<v:f eqn="if lineDrawn pixelLineWidth 0"/><v:f eqn="sum @0 1 0"/><v:f eqn="sum 0 0 @1"/>'
  + '<v:f eqn="prod @2 1 2"/><v:f eqn="prod @3 21600 pixelWidth"/><v:f eqn="prod @3 21600 pixelHeight"/>'
  + '<v:f eqn="sum @0 0 1"/><v:f eqn="prod @6 1 2"/><v:f eqn="prod @7 21600 pixelWidth"/>'
  + '<v:f eqn="sum @8 21600 0"/><v:f eqn="prod @7 21600 pixelHeight"/><v:f eqn="sum @10 21600 0"/>'
  + '</v:formulas>'
  + '<v:path o:extrusionok="f" gradientshapeok="t" o:connecttype="rect"/>'
  + '<o:lock v:ext="edit" aspectratio="t"/>'
  + '</v:shapetype>'
);

export const resolveDocxTextRunFont = (node: Pick<CanvasTextNode, 'fontFamily' | 'fontWeight'>) => {
  if (node.fontFamily === 'Poppins') {
    if (node.fontWeight === '500') return { familyName: 'Poppins Medium', bold: false };
    if (node.fontWeight === '600') return { familyName: 'Poppins SemiBold', bold: false };
    return { familyName: 'Poppins', bold: node.fontWeight === '700' };
  }

  if (node.fontFamily === 'Lato') {
    return { familyName: 'Lato', bold: node.fontWeight === '700' };
  }

  return { familyName: node.fontFamily, bold: node.fontWeight === '600' || node.fontWeight === '700' };
};

const textRuns = (node: CanvasTextNode, profile: DocxRenderProfile) => {
  const lines = node.layout?.lines?.length ? node.layout.lines : node.text.split('\n');
  const letterSpacing = letterSpacingPxToTwips(node.letterSpacing || 0, profile);
  const font = resolveDocxTextRunFont(node);
  const runProps = [
    `<w:rFonts w:ascii="${escapeAttr(font.familyName)}" w:hAnsi="${escapeAttr(font.familyName)}" w:eastAsia="${escapeAttr(font.familyName)}" w:cs="${escapeAttr(font.familyName)}"/>`,
    `<w:b${font.bold ? '' : ' w:val="0"'}/>`,
    `<w:color w:val="${stripHash(node.fill)}"/>`,
    `<w:sz w:val="${fontPxToHalfPoints(node.fontSize, profile)}"/>`,
    `<w:szCs w:val="${fontPxToHalfPoints(node.fontSize, profile)}"/>`,
    letterSpacing ? `<w:spacing w:val="${letterSpacing}"/>` : '',
  ].join('');

  return lines.map((line, index) => (
    `<w:r><w:rPr>${runProps}</w:rPr><w:t xml:space="preserve">${escapeXml(line)}</w:t>${index < lines.length - 1 ? '<w:br/>' : ''}</w:r>`
  )).join('');
};

const textBoxXml = (node: PositionedTextNode, index: number, includeShapeType: boolean, pageWidth: number, pageHeight: number, pageIndex: number, profile: DocxRenderProfile) => {
  const lines = node.layout?.lines?.length ? node.layout.lines : node.text.split('\n');
  const contentHeight = lines.length * node.fontSize * node.lineHeight;
  const containerHeight = textboxHeightPx(node, profile);
  // LibreOffice ignores the VML middle anchor used by Word. Position the block
  // explicitly and use top anchoring in both readers, retaining Word calibration.
  const alignY = node.verticalAlign === 'middle' ? (containerHeight - contentHeight) / 2
    : node.verticalAlign === 'bottom' ? containerHeight - contentHeight : 0;
  const x = pxToPtX(node.absoluteX, pageWidth, profile);
  const y = pxToPtY(node.absoluteY + textboxNodeYOffsetPx(node, profile) + alignY, pageHeight, profile);
  const width = pxWidthToPt(node.width, pageWidth, profile);
  const height = pxHeightToPt(containerHeight - alignY, pageHeight, profile);
  // `justify` NAO vira `both`. O motor entrega o texto ja quebrado linha a linha, e o
  // textRuns abaixo emite um <w:r> por linha separado por <w:br/> dentro de um unico <w:p>.
  // Com w:jc="both" o Word estica toda linha terminada em quebra manual — ou seja, todas
  // menos a ultima — abrindo buracos entre as palavras. Nenhum outro render faz isso: o
  // Konva recebe o mesmo texto pre-quebrado e marca cada linha como lastInParagraph (o que
  // torna o justify dele um no-op), e o PDF do servidor (pdfmake) nunca pede justificado.
  // Mapear para `left` deixa o DOCX igual ao PDF/PNG que o usuario baixa no mesmo clique.
  const paragraphAlign = node.align === 'justify' ? 'left' : node.align;
  const zIndex = 1000 + index;
  const shapeStyle = [
    'position:absolute',
    `margin-left:${x.toFixed(3)}pt`,
    `margin-top:${y.toFixed(3)}pt`,
    `width:${width.toFixed(3)}pt`,
    `height:${height.toFixed(3)}pt`,
    `z-index:${zIndex}`,
    'mso-position-horizontal:absolute',
    'mso-position-horizontal-relative:page',
    'mso-position-vertical:absolute',
    'mso-position-vertical-relative:page',
    'v-text-anchor:top',
  ].join(';');

  return `
    <w:r>
      <w:pict>
        ${includeShapeType ? textboxShapeType() : ''}
        <v:shape id="textbox-p${pageIndex + 1}-${sanitizeId(node.id)}" type="#_x0000_t202" style="${escapeAttr(shapeStyle)}" filled="f" stroked="f" o:allowincell="f">
          <v:textbox inset="0,0,0,0" style="mso-fit-shape-to-text:false">
            <w:txbxContent>
              <w:p>
                <w:pPr>
                  <w:spacing w:before="0" w:after="0" w:line="${lineHeightToTwips(node, profile)}" w:lineRule="exact"/>
                  <w:jc w:val="${paragraphAlign}"/>
                </w:pPr>
                ${textRuns(node, profile)}
              </w:p>
            </w:txbxContent>
          </v:textbox>
        </v:shape>
      </w:pict>
    </w:r>`;
};

const backgroundImageVmlXml = (media: DocxMedia, pageIndex: number, profile: DocxRenderProfile, includeShapeType: boolean) => {
  const mediaName = escapeAttr(media.fileName);
  const shapeStyle = [
    'position:absolute',
    'margin-left:0.000pt',
    'margin-top:0.000pt',
    `width:${profile.pageWidthPt.toFixed(3)}pt`,
    `height:${profile.pageHeightPt.toFixed(3)}pt`,
    `z-index:${pageIndex + 1}`,
    'mso-position-horizontal:absolute',
    'mso-position-horizontal-relative:page',
    'mso-position-vertical:absolute',
    'mso-position-vertical-relative:page',
  ].join(';');

  return `
    <w:r>
      <w:pict>
        ${includeShapeType ? imageShapeType() : ''}
        <v:shape id="background-${pageIndex + 1}" type="#_x0000_t75" style="${escapeAttr(shapeStyle)}" filled="t" stroked="f" o:allowincell="f">
          <v:imagedata r:id="${media.relationshipId}" o:title="${mediaName}"/>
        </v:shape>
      </w:pict>
    </w:r>`;
};

const pageBreakParagraphXml = () => `
    <w:p>
      <w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr>
      <w:r><w:br w:type="page"/></w:r>
    </w:p>`;

/**
 * Cada `v:shapetype` e declarado uma unica vez, na primeira vez que um shape daquele tipo e
 * emitido. Amarrar a declaracao a `pageIndex === 0 && index === 0` fazia o `_x0000_t202` sumir
 * quando a pagina 1 nao tinha texto — a condicao agora depende so da emissao.
 */
type ShapeTypeEmission = { imagem: boolean; textbox: boolean };

const pageParagraphXml = (
  documentModel: CanvasDocument,
  pageIndex: number,
  media: DocxMedia,
  includeTextLayer: boolean,
  profile: DocxRenderProfile,
  emitidos: ShapeTypeEmission,
) => {
  const page = documentModel.pages[pageIndex];
  const textNodes = includeTextLayer ? collectTextNodes(page.nodes) : [];

  const declararImagem = !emitidos.imagem;
  emitidos.imagem = true;

  const caixas = textNodes.map((node, index) => {
    const declararTextbox = !emitidos.textbox;
    emitidos.textbox = true;
    return textBoxXml(node, index, declararTextbox, page.width, page.height, pageIndex, profile);
  }).join('');

  return `
    <w:p>
      <w:pPr><w:spacing w:before="0" w:after="0"/><w:framePr w:wrap="notBeside"/></w:pPr>
      ${backgroundImageVmlXml(media, pageIndex, profile, declararImagem)}
      ${caixas}
    </w:p>`;
};

const documentXml = (documentModel: CanvasDocument, media: DocxMedia[], includeTextLayer: boolean, profile: DocxRenderProfile) => {
  const emitidos: ShapeTypeEmission = { imagem: false, textbox: false };
  const pages = documentModel.pages.map((_, index) => pageParagraphXml(
    documentModel,
    index,
    media[index],
    includeTextLayer,
    profile,
    emitidos,
  ) + (index < documentModel.pages.length - 1 ? pageBreakParagraphXml() : '')).join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document
  xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
  xmlns:v="urn:schemas-microsoft-com:vml"
  xmlns:o="urn:schemas-microsoft-com:office:office">
  <w:body>
    ${pages}
    <w:sectPr>
      <w:pgSz w:w="${profile.pageWidthTwips}" w:h="${profile.pageHeightTwips}"/>
      <w:pgMar w:top="0" w:right="0" w:bottom="0" w:left="0" w:header="0" w:footer="0" w:gutter="0"/>
      <w:cols w:space="0"/>
      <w:docGrid w:linePitch="360"/>
    </w:sectPr>
  </w:body>
</w:document>`;
};

const relationshipsXml = (media: DocxMedia[], hasFontAssets: boolean) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${media.map(item => `<Relationship Id="${item.relationshipId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${item.fileName}"/>`).join('')}
  ${hasFontAssets ? '<Relationship Id="rFontTable" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/fontTable" Target="fontTable.xml"/>' : ''}
  ${hasFontAssets ? '<Relationship Id="rSettings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>' : ''}
</Relationships>`;

const rootRelationshipsXml = () => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`;

const contentTypesXml = (media: DocxMedia[], hasFontAssets: boolean) => {
  const hasPng = media.some(item => item.contentType === 'image/png');
  const hasJpeg = media.some(item => item.contentType === 'image/jpeg');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  ${hasPng ? '<Default Extension="png" ContentType="image/png"/>' : ''}
  ${hasJpeg ? '<Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="jpeg" ContentType="image/jpeg"/>' : ''}
  ${hasFontAssets ? '<Default Extension="odttf" ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont"/>' : ''}
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  ${hasFontAssets ? '<Override PartName="/word/fontTable.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.fontTable+xml"/>' : ''}
  ${hasFontAssets ? '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>' : ''}
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`;
};

const coreXml = (title: string) => {
  const now = new Date().toISOString();
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:title>${escapeXml(title)}</dc:title>
  <dc:creator>VelCurriculo</dc:creator>
  <cp:lastModifiedBy>VelCurriculo</cp:lastModifiedBy>
  <dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created>
  <dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified>
</cp:coreProperties>`;
};

const appXml = (pageCount: number) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">
  <Application>VelCurriculo</Application>
  <Pages>${pageCount}</Pages>
</Properties>`;

const validateTextLayerFontAssets = (documentModel: CanvasDocument, fontAssets: DocxFontAsset[]) => {
  const textNodes = documentModel.pages.flatMap(page => collectTextNodes(page.nodes));
  if (!textNodes.length) return;
  if (!fontAssets.length) {
    throw new Error('DOCX editavel precisa receber fontes embutidas.');
  }

  const embeddedFamilies = new Set(fontAssets.map(asset => asset.familyName));
  const missingFamilies = Array.from(new Set(textNodes
    .map(node => resolveDocxTextRunFont(node).familyName)
    .filter(familyName => !embeddedFamilies.has(familyName))));

  if (missingFamilies.length) {
    throw new Error(`DOCX editavel usa fonte sem embedding: ${missingFamilies.join(', ')}.`);
  }
};

export function createCanvaDocxBlob(
  documentModel: CanvasDocument,
  pageBackgroundDataUrls: string[],
  options: CanvaDocxBlobOptions = {},
): Blob {
  if (pageBackgroundDataUrls.length !== documentModel.pages.length) {
    throw new Error('Quantidade de fundos do DOCX diferente da quantidade de paginas.');
  }

  const fontAssets = options.fontAssets || [];
  const includeTextLayer = options.textLayer !== false;
  const hasFontAssets = includeTextLayer && fontAssets.length > 0;
  const activeFontAssets = hasFontAssets ? fontAssets : [];
  const renderProfile = options.renderProfile || getDocxRenderProfile(documentModel.theme.template);
  if (includeTextLayer) validateTextLayerFontAssets(documentModel, activeFontAssets);
  const media = pageBackgroundDataUrls.map((dataUrl, index) => dataUrlToMedia(dataUrl, index, `rId${index + 1}`));
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(contentTypesXml(media, hasFontAssets)),
    '_rels/.rels': strToU8(rootRelationshipsXml()),
    'docProps/core.xml': strToU8(coreXml(documentModel.title || 'Curriculo')),
    'docProps/app.xml': strToU8(appXml(documentModel.pages.length)),
    'word/document.xml': strToU8(documentXml(documentModel, media, includeTextLayer, renderProfile)),
    'word/_rels/document.xml.rels': strToU8(relationshipsXml(media, hasFontAssets)),
    ...fontPartFiles(activeFontAssets),
  };

  media.forEach(item => {
    files[`word/media/${item.fileName}`] = item.bytes;
  });

  return new Blob([zipSync(files)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

export async function exportCanvaResumeDocx(documentModel: CanvasDocument): Promise<Blob> {
  const { exportCanvasDocument } = await import('./canvaExport.js');
  const [backgrounds, fontAssets] = await Promise.all([
    exportCanvasDocument(documentModel, {
      pixelRatio: 2,
      mimeType: 'image/png',
      hiddenNodeTypes: ['text'],
    }),
    loadCanvaDocxFontAssets(),
  ]);
  return createCanvaDocxBlob(documentModel, backgrounds.pages.map(page => page.dataUrl), { fontAssets });
}

export async function downloadCanvaResumeDocx(resume: ResumeData, fileName = getCanvaDocxFileName(resume)): Promise<CanvaDocxDownloadResult> {
  const { documentModel } = await buildCanvaResumeDocument(resume);
  const blob = await exportCanvaResumeDocx(documentModel);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Revogar no mesmo tick do clique cancela o download em Safari/Firefox, que ainda nao leram
  // o blob. O projeto ja trata Safari no caminho legado (`resumeLayout.isSafariLikeBrowser`),
  // o que indica publico sensivel a isso.
  setTimeout(() => URL.revokeObjectURL(url), 0);
  return {
    documentModel,
    blob,
    fileName,
    pageCount: documentModel.pages.length,
  };
}
