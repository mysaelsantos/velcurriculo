import { strToU8 } from 'fflate';
import { escapeXml } from '../shared/xmlText.js';

export type DocxFontKind = 'regular' | 'bold' | 'italic' | 'boldItalic';

export type DocxFontSource = {
  familyName: string;
  kind: DocxFontKind;
  fileName: string;
  publicPath: string;
  targetFileName: string;
  relationshipId: string;
  fontKey: string;
};

export type DocxFontAsset = DocxFontSource & {
  bytes: Uint8Array;
  fsType: number;
  internalNames: DocxFontInternalNames;
};

export type DocxFontInternalNames = {
  familyNames: string[];
  subfamilyNames: string[];
  fullNames: string[];
  postScriptNames: string[];
  typographicFamilyNames: string[];
  typographicSubfamilyNames: string[];
};

const DOCX_FONT_BASE_PATH = '/fonts/docx';

export const DOCX_FONT_SOURCES: DocxFontSource[] = [
  {
    familyName: 'Poppins',
    kind: 'regular',
    fileName: 'Poppins-Regular.ttf',
    publicPath: `${DOCX_FONT_BASE_PATH}/Poppins-Regular.ttf`,
    targetFileName: 'Poppins-Regular.odttf',
    relationshipId: 'rFontPoppinsRegular',
    fontKey: '{A16D291C-7C66-4F45-9A49-A8B7747FC041}',
  },
  {
    familyName: 'Poppins',
    kind: 'bold',
    fileName: 'Poppins-Bold.ttf',
    publicPath: `${DOCX_FONT_BASE_PATH}/Poppins-Bold.ttf`,
    targetFileName: 'Poppins-Bold.odttf',
    relationshipId: 'rFontPoppinsBold',
    fontKey: '{0D08B375-0E4D-4B6F-9EB7-12301B4A6EB0}',
  },
  {
    familyName: 'Poppins Medium',
    kind: 'regular',
    fileName: 'Poppins-Medium.ttf',
    publicPath: `${DOCX_FONT_BASE_PATH}/Poppins-Medium.ttf`,
    targetFileName: 'Poppins-Medium.odttf',
    relationshipId: 'rFontPoppinsMedium',
    fontKey: '{11A01D6F-1429-4CE8-A87F-542E81E90B64}',
  },
  {
    familyName: 'Poppins SemiBold',
    kind: 'regular',
    fileName: 'Poppins-SemiBold.ttf',
    publicPath: `${DOCX_FONT_BASE_PATH}/Poppins-SemiBold.ttf`,
    targetFileName: 'Poppins-SemiBold.odttf',
    relationshipId: 'rFontPoppinsSemiBold',
    fontKey: '{E36F68C8-B25E-4AA9-A16E-8E5D76C77D74}',
  },
  {
    familyName: 'Lato',
    kind: 'regular',
    fileName: 'Lato-Regular.ttf',
    publicPath: `${DOCX_FONT_BASE_PATH}/Lato-Regular.ttf`,
    targetFileName: 'Lato-Regular.odttf',
    relationshipId: 'rFontLatoRegular',
    fontKey: '{3BBA5575-CAB7-4D9B-86B5-6FE94F1A0C8B}',
  },
  {
    familyName: 'Lato',
    kind: 'bold',
    fileName: 'Lato-Bold.ttf',
    publicPath: `${DOCX_FONT_BASE_PATH}/Lato-Bold.ttf`,
    targetFileName: 'Lato-Bold.odttf',
    relationshipId: 'rFontLatoBold',
    fontKey: '{628D9B4B-9210-45D4-BBBA-70C2E40C84C6}',
  },
];

const readAscii = (bytes: Uint8Array, offset: number, length: number) => (
  String.fromCharCode(...bytes.slice(offset, offset + length))
);

const readUtf16Be = (bytes: Uint8Array, offset: number, length: number) => {
  let output = '';
  for (let index = offset; index + 1 < offset + length; index += 2) {
    output += String.fromCharCode((bytes[index] << 8) | bytes[index + 1]);
  }
  return output;
};

const unique = (values: string[]) => Array.from(new Set(values.filter(Boolean)));

export const readFontInternalNames = (bytes: Uint8Array): DocxFontInternalNames => {
  if (bytes.length < 12) throw new Error('Fonte TTF invalida: cabecalho ausente.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tableCount = view.getUint16(4);
  let nameTableOffset = -1;
  let nameTableLength = 0;

  for (let index = 0; index < tableCount; index++) {
    const offset = 12 + index * 16;
    if (offset + 16 > bytes.length) break;
    if (readAscii(bytes, offset, 4) !== 'name') continue;
    nameTableOffset = view.getUint32(offset + 8);
    nameTableLength = view.getUint32(offset + 12);
    break;
  }

  if (nameTableOffset < 0 || nameTableOffset + nameTableLength > bytes.length) {
    throw new Error('Fonte TTF invalida: tabela name nao encontrada.');
  }

  const count = view.getUint16(nameTableOffset + 2);
  const stringOffset = view.getUint16(nameTableOffset + 4);
  const byNameId = new Map<number, string[]>();

  for (let index = 0; index < count; index++) {
    const recordOffset = nameTableOffset + 6 + index * 12;
    if (recordOffset + 12 > bytes.length) break;
    const platformId = view.getUint16(recordOffset);
    const nameId = view.getUint16(recordOffset + 6);
    const length = view.getUint16(recordOffset + 8);
    const offset = view.getUint16(recordOffset + 10);
    const valueOffset = nameTableOffset + stringOffset + offset;
    if (valueOffset + length > bytes.length) continue;
    const value = (platformId === 0 || platformId === 3)
      ? readUtf16Be(bytes, valueOffset, length)
      : readAscii(bytes, valueOffset, length);
    const list = byNameId.get(nameId) || [];
    list.push(value.trim());
    byNameId.set(nameId, list);
  }

  return {
    familyNames: unique(byNameId.get(1) || []),
    subfamilyNames: unique(byNameId.get(2) || []),
    fullNames: unique(byNameId.get(4) || []),
    postScriptNames: unique(byNameId.get(6) || []),
    typographicFamilyNames: unique(byNameId.get(16) || []),
    typographicSubfamilyNames: unique(byNameId.get(17) || []),
  };
};

export const readFontFsType = (bytes: Uint8Array) => {
  if (bytes.length < 12) throw new Error('Fonte TTF invalida: cabecalho ausente.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tableCount = view.getUint16(4);

  for (let index = 0; index < tableCount; index++) {
    const offset = 12 + index * 16;
    if (offset + 16 > bytes.length) break;
    if (readAscii(bytes, offset, 4) !== 'OS/2') continue;
    const tableOffset = view.getUint32(offset + 8);
    const tableLength = view.getUint32(offset + 12);
    if (tableOffset + tableLength > bytes.length || tableLength < 10) {
      throw new Error('Fonte TTF invalida: tabela OS/2 corrompida.');
    }
    return view.getUint16(tableOffset + 8);
  }

  throw new Error('Fonte TTF invalida: tabela OS/2 nao encontrada.');
};

const assertEmbeddable = (source: DocxFontSource, fsType: number) => {
  if ((fsType & 0x0002) !== 0) {
    throw new Error(`Fonte ${source.fileName} bloqueia embedding pelo fsType=${fsType}.`);
  }
};

const assertInternalNamesMatchSource = (source: DocxFontSource, names: DocxFontInternalNames) => {
  const candidates = [
    ...names.familyNames,
    ...names.fullNames,
    ...names.typographicFamilyNames,
  ];
  if (!candidates.includes(source.familyName)) {
    throw new Error(`Fonte ${source.fileName} nao possui familia interna compativel com ${source.familyName}.`);
  }
};

export const createDocxFontAsset = (source: DocxFontSource, bytes: Uint8Array): DocxFontAsset => {
  const fsType = readFontFsType(bytes);
  const internalNames = readFontInternalNames(bytes);
  assertEmbeddable(source, fsType);
  assertInternalNamesMatchSource(source, internalNames);
  return { ...source, bytes, fsType, internalNames };
};

let defaultFontAssetsPromise: Promise<DocxFontAsset[]> | null = null;


const fontKeyBytes = (fontKey: string) => {
  const hex = fontKey.replace(/[{}-]/g, '');
  if (hex.length !== 32 || /[^0-9A-Fa-f]/.test(hex)) {
    throw new Error(`fontKey invalido: ${fontKey}`);
  }
  const bytes = new Uint8Array(16);
  for (let index = 0; index < 16; index++) {
    bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes.reverse();
};

export const obfuscateDocxFontBytes = (bytes: Uint8Array, fontKey: string) => {
  const output = new Uint8Array(bytes);
  const key = fontKeyBytes(fontKey);
  const limit = Math.min(32, output.length);
  for (let index = 0; index < limit; index++) {
    output[index] = output[index] ^ key[index % key.length];
  }
  return output;
};

const fetchDocxFontAssets = async (fetcher: typeof fetch, sources: DocxFontSource[]) => {
  const assets = await Promise.all(sources.map(async source => {
    const response = await fetcher(source.publicPath);
    if (!response.ok) {
      throw new Error(`Nao foi possivel carregar a fonte DOCX ${source.fileName}.`);
    }
    return createDocxFontAsset(source, new Uint8Array(await response.arrayBuffer()));
  }));
  return assets;
};

export const loadCanvaDocxFontAssets = async (
  fetcher?: typeof fetch,
  sources: DocxFontSource[] = DOCX_FONT_SOURCES,
) => {
  const activeFetcher = fetcher || fetch;
  if (!fetcher && sources === DOCX_FONT_SOURCES) {
    defaultFontAssetsPromise ||= fetchDocxFontAssets(activeFetcher, sources).catch(error => {
      defaultFontAssetsPromise = null;
      throw error;
    });
    return defaultFontAssetsPromise;
  }
  return fetchDocxFontAssets(activeFetcher, sources);
};

const embedTagForKind = (kind: DocxFontKind) => {
  switch (kind) {
    case 'bold': return 'w:embedBold';
    case 'italic': return 'w:embedItalic';
    case 'boldItalic': return 'w:embedBoldItalic';
    default: return 'w:embedRegular';
  }
};

export const fontTableXml = (fontAssets: DocxFontAsset[]) => {
  const byFamily = new Map<string, DocxFontAsset[]>();
  fontAssets.forEach(asset => {
    const list = byFamily.get(asset.familyName) || [];
    list.push(asset);
    byFamily.set(asset.familyName, list);
  });

  const fonts = Array.from(byFamily.entries()).map(([familyName, assets]) => `
    <w:font w:name="${escapeXml(familyName)}">
      <w:charset w:val="00"/>
      <w:family w:val="swiss"/>
      <w:pitch w:val="variable"/>
      ${assets.map(asset => `<${embedTagForKind(asset.kind)} r:id="${escapeXml(asset.relationshipId)}" w:fontKey="${escapeXml(asset.fontKey)}"/>`).join('')}
    </w:font>`).join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:fonts xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  ${fonts}
</w:fonts>`;
};

export const fontTableRelationshipsXml = (fontAssets: DocxFontAsset[]) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${fontAssets.map(asset => `<Relationship Id="${escapeXml(asset.relationshipId)}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/font" Target="fonts/${escapeXml(asset.targetFileName)}"/>`).join('')}
</Relationships>`;

export const settingsXml = () => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:embedTrueTypeFonts/>
  <w:saveSubsetFonts w:val="0"/>
</w:settings>`;

export const docxFontFiles = (fontAssets: DocxFontAsset[]) => (
  Object.fromEntries(fontAssets.map(asset => [
    `word/fonts/${asset.targetFileName}`,
    obfuscateDocxFontBytes(asset.bytes, asset.fontKey),
  ])) as Record<string, Uint8Array>
);

export const fontPartFiles = (fontAssets: DocxFontAsset[]) => {
  if (!fontAssets.length) return {};
  return {
    'word/fontTable.xml': strToU8(fontTableXml(fontAssets)),
    'word/_rels/fontTable.xml.rels': strToU8(fontTableRelationshipsXml(fontAssets)),
    'word/settings.xml': strToU8(settingsXml()),
    ...docxFontFiles(fontAssets),
  };
};
