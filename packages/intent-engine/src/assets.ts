import type { SemanticBank } from './index.js';
export function localAssetPath(value:unknown):value is string {
  return typeof value==='string'&&value.length<=240&&!value.includes('..')&&!value.includes('\\')&&/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_.-]+)+$/.test(value)&&!value.includes('//');
}
export function catalogAsset(manifest:any,version:string) {
  if(!/^[a-z0-9-]+$/.test(manifest?.model||''))throw new Error('Identidade do modelo inválida.');
  const entry=manifest.catalogs?.[version]||(manifest.catalogVersion===version?{path:`${manifest.model}/bank.json`,sha256:manifest.files?.['bank.json'],queryVersion:manifest.queryVersion??1}:undefined);
  if(!entry||!localAssetPath(entry.path)||!/^([a-f0-9]{64})$/.test(entry.sha256)||!Number.isInteger(entry.queryVersion)||entry.queryVersion<1||entry.queryVersion>4)throw new Error('Catálogo semântico incompatível.');
  if(version==='vel-resume-2'&&entry.queryVersion!==4)throw new Error('Versão da consulta incompatível.');
  return entry as {path:string;sha256:string;queryVersion:number};
}
export function validateBank(bank:SemanticBank,manifest:any,version:string,ids:string[]) {
  const entry=catalogAsset(manifest,version);
  if(bank.version!==version||bank.model!==manifest.model||bank.dimension!==384||(bank.queryVersion??1)!==entry.queryVersion||!Array.isArray(bank.entries)||!bank.entries.length||bank.entries.length>100||new Set(bank.entries.map(e=>e.id)).size!==bank.entries.length)throw new Error('Versões do banco incompatíveis.');
  const vector=(v:number[])=>Array.isArray(v)&&v.length===bank.dimension&&v.every(Number.isFinite);
  for(const e of bank.entries)if(!ids.includes(e.id)||!Array.isArray(e.vectors)||!e.vectors.length||e.vectors.length>512||!Array.isArray(e.negatives)||e.negatives.length>512||![...e.vectors,...e.negatives].every(vector)||!Number.isFinite(e.threshold)||e.threshold<0||e.threshold>1||!Number.isFinite(e.margin)||e.margin<0||e.margin>2)throw new Error('Entradas do banco inválidas.');
  return bank;
}
