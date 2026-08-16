import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { strFromU8 } from 'fflate';
import {
  createDocxFontAsset,
  DOCX_FONT_SOURCES,
  obfuscateDocxFontBytes,
  type DocxFontAsset,
} from '../services/canvaDocxFonts';

export const loadDocxTestFontAssets = (): DocxFontAsset[] => (
  DOCX_FONT_SOURCES.map(source => createDocxFontAsset(
    source,
    new Uint8Array(readFileSync(resolve('public', 'fonts', 'docx', source.fileName))),
  ))
);

export const deobfuscateDocxFontBytes = obfuscateDocxFontBytes;

export const isTrueTypeSignature = (bytes: Uint8Array) => (
  bytes[0] === 0x00 && bytes[1] === 0x01 && bytes[2] === 0x00 && bytes[3] === 0x00
);

type AssertFn = (condition: unknown, message: string) => void;
type DocxZip = Record<string, Uint8Array>;

const normalizePackageTarget = (base: string, target: string) => {
  if (/^[a-z]+:/i.test(target)) return null;
  const raw = target.startsWith('/') ? target.slice(1) : `${base}${target}`;
  const parts: string[] = [];
  raw.replace(/\\/g, '/').split('/').forEach(part => {
    if (!part || part === '.') return;
    if (part === '..') {
      parts.pop();
      return;
    }
    parts.push(part);
  });
  return parts.join('/');
};

const xmlAttr = (tag: string, attr: string) => {
  const match = new RegExp(`\\b${attr}="([^"]*)"`).exec(tag);
  return match?.[1] || '';
};

const relationshipMatches = (xml: string) => (
  Array.from(xml.matchAll(/<Relationship\b[^>]*>/g)).map(match => ({
    id: xmlAttr(match[0], 'Id'),
    target: xmlAttr(match[0], 'Target'),
    type: xmlAttr(match[0], 'Type'),
  }))
);

const relationshipMap = (zip: DocxZip, path: string) => (
  Object.fromEntries(relationshipMatches(strFromU8(zip[path] || new Uint8Array())).map(item => [item.id, item]))
);

const xmlRelationshipIds = (xml: string) => (
  Array.from(xml.matchAll(/\br:id="([^"]+)"/g)).map(([, id]) => id)
);

export const assertDocxPackageGraph = (zip: DocxZip, label: string, assert: AssertFn) => {
  const contentTypesXml = strFromU8(zip['[Content_Types].xml']);
  for (const match of contentTypesXml.matchAll(/<Override\b[^>]*\bPartName="\/([^"]+)"[^>]*>/g)) {
    const [, partName] = match;
    assert(Boolean(zip[partName]), `${label}: content type aponta para parte ausente: ${partName}.`);
  }

  const relationshipFiles = [
    { path: '_rels/.rels', base: '' },
    { path: 'word/_rels/document.xml.rels', base: 'word/' },
    { path: 'word/_rels/fontTable.xml.rels', base: 'word/' },
  ];

  relationshipFiles.forEach(({ path, base }) => {
    if (!zip[path]) return;
    const xml = strFromU8(zip[path]);
    const ids = new Set<string>();
    relationshipMatches(xml).forEach(({ id, target }) => {
      assert(Boolean(id), `${label}: relationship sem Id em ${path}.`);
      assert(Boolean(target), `${label}: relationship sem Target em ${path}: ${id}.`);
      assert(!ids.has(id), `${label}: relationship duplicado em ${path}: ${id}.`);
      ids.add(id);
      const packageTarget = normalizePackageTarget(base, target);
      if (!packageTarget) return;
      assert(Boolean(zip[packageTarget]), `${label}: relationship ${id} em ${path} aponta para parte ausente: ${packageTarget}.`);
    });
  });

  const documentRelationships = relationshipMap(zip, 'word/_rels/document.xml.rels');
  xmlRelationshipIds(strFromU8(zip['word/document.xml'])).forEach(id => {
    assert(Boolean(documentRelationships[id]), `${label}: document.xml usa r:id sem relationship: ${id}.`);
  });

  if (zip['word/fontTable.xml']) {
    const fontRelationships = relationshipMap(zip, 'word/_rels/fontTable.xml.rels');
    xmlRelationshipIds(strFromU8(zip['word/fontTable.xml'])).forEach(id => {
      const relationship = fontRelationships[id];
      assert(Boolean(relationship), `${label}: fontTable.xml usa r:id sem relationship: ${id}.`);
      if (!relationship) return;
      assert(relationship.type.endsWith('/font'), `${label}: relationship de fonte precisa ter Type font: ${id}.`);
    });
  }
};

export const assertDocxFontAssets = (fontAssets: DocxFontAsset[], label: string, assert: AssertFn) => {
  const targetNames = new Set<string>();
  const relationshipIds = new Set<string>();
  const fontKeys = new Set<string>();

  fontAssets.forEach(asset => {
    assert(asset.fsType === 0, `${label}: fonte precisa manter fsType=0 para embedding amplo: ${asset.fileName} (${asset.fsType}).`);
    assert(
      [...asset.internalNames.familyNames, ...asset.internalNames.fullNames, ...asset.internalNames.typographicFamilyNames].includes(asset.familyName),
      `${label}: fonte ${asset.fileName} nao possui nome interno compativel com ${asset.familyName}.`,
    );
    assert(asset.internalNames.postScriptNames.length > 0, `${label}: fonte sem PostScript name: ${asset.fileName}.`);
    assert(!targetNames.has(asset.targetFileName), `${label}: target de fonte duplicado: ${asset.targetFileName}.`);
    assert(!relationshipIds.has(asset.relationshipId), `${label}: relationshipId de fonte duplicado: ${asset.relationshipId}.`);
    assert(!fontKeys.has(asset.fontKey), `${label}: fontKey duplicado: ${asset.fontKey}.`);
    targetNames.add(asset.targetFileName);
    relationshipIds.add(asset.relationshipId);
    fontKeys.add(asset.fontKey);
  });
};
