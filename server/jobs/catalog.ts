import {getJoobleCatalog} from './jooble.js';
import {getJobicyCatalog} from './jobicy.js';
import {getWwrCatalog} from './wwr.js';
import {getEmpregandoCatalog} from './empregando.js';
import {getFreeRemoteCatalog,FREE_REMOTE_SOURCES} from './freeRemote.js';
import {RequestSecurityError} from '../http/requestSecurity.js';
import type {JobPost} from '../../types.js';
import {getEmployerCatalog} from './employers.js';
import {freezeCatalog,isFrozenCatalog} from './catalogJson.js';
type CatalogSource={name:string;count:number;updatedAt:string;complete:boolean;scope:string;googleRedistributionAllowed?:boolean;matchingCount?:number|null;nextPage?:number|null};
type CombinedCatalog={fetchedAt:string;jobs:JobPost[];provider:string;sources:CatalogSource[];unavailableSources:string[]};
let combined:{values:unknown[];catalog:CombinedCatalog}|undefined;

export async function getJobsCatalog(){
  const names=['Jooble','Jobicy','We Work Remotely','Empregando Brasil','Fontes remotas gratuitas','Empregadores (ATS)'];
  const results=await Promise.allSettled([getJoobleCatalog(),getJobicyCatalog(),getWwrCatalog(),getEmpregandoCatalog(),getFreeRemoteCatalog(),getEmployerCatalog()]);
  const catalogs=results.flatMap(result=>result.status==='fulfilled'?[result.value]:[]);
  if(!catalogs.length)throw new RequestSecurityError(503,'Não foi possível carregar as vagas agora.');
  const values=results.map(result=>result.status==='fulfilled'?result.value:null);
  const reusable=values.every(value=>value===null||isFrozenCatalog(value));
  if(reusable&&combined&&values.every((value,index)=>value===combined!.values[index]))return combined.catalog;
  const jobs=new Map<string,JobPost>();for(const catalog of catalogs)for(const job of catalog.jobs)jobs.set(job.id,isFrozenCatalog(job)?job:structuredClone(job));
  const catalog={fetchedAt:new Date(Math.max(...catalogs.map(catalog=>Date.parse(catalog.fetchedAt)))).toISOString(),jobs:[...jobs.values()],
    provider:catalogs.map(catalog=>catalog.provider).join(' e '),sources:catalogs.flatMap<CatalogSource>(catalog=>catalog.provider==='Fontes remotas gratuitas'?FREE_REMOTE_SOURCES.map(name=>({name,count:catalog.jobs.filter(job=>job.sourceName===name).length,updatedAt:catalog.fetchedAt,complete:false,googleRedistributionAllowed:false,scope:'Remotas elegíveis no Brasil · seleção da API gratuita'})):[{name:catalog.provider,count:catalog.jobs.length,updatedAt:catalog.fetchedAt,
      complete:catalog.provider==='Jooble'?false:catalog.complete,
      ...(catalog.provider==='Jooble'?{matchingCount:catalog.queries?.find(query=>!query.keywords&&(!query.location||query.location==='Brasil'))?.totalCount??null,nextPage:catalog.nextPage||null}:{}),
      scope:catalog.provider==='Jooble'?'Seleção paginada no Brasil':catalog.provider==='Jobicy'?'Remotas elegíveis no Brasil · feed dos últimos sete dias':catalog.provider==='Empregando Brasil'?'Várias áreas no Brasil · recorte do feed público':catalog.provider==='Empregadores (ATS)'?'Publicações originais dos empregadores · várias áreas no Brasil':'Remotas elegíveis no Brasil · RSS público'}]),
    unavailableSources:results.flatMap((result,index)=>result.status==='rejected'?[names[index]]:[])};
  freezeCatalog(catalog);combined=reusable?{values,catalog}:undefined;return catalog;
}
