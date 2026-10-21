import type {PublicJob} from './registry.js';
import {indexingIssues,jobUrl} from './publication.js';
import {optionalMetadataIssues} from './structuredMetadata.js';
export function optionalMetadataReport(entries:PublicJob[],now=new Date()){
 const missing:Record<string,number>={baseSalary:0,employmentType:0,streetAddress:0,postalCode:0,validThrough:0},samples:Record<string,{url:string;source:string}[]>={},sources:Record<string,Record<string,number>>={};let eligible=0;
 for(const entry of entries){if(indexingIssues(entry.job,entry.state,now).length)continue;eligible++;const source=entry.job.sourceName||'VelCurrículo',row=sources[source]??={eligible:0};row.eligible++;
  for(const field of optionalMetadataIssues(entry.job)){missing[field]++;row[field]=(row[field]||0)+1;const list=samples[field]??=[];if(list.length<3)list.push({url:jobUrl(entry.job),source});}}
 return {scope:'Eligible JobPosting pages; source-dependent recommendations, not blocking errors',eligible,missing,sources,samples};
}
/** Diagnose metadata without falsely calling a stored complete description missing. */
export function qualificationIssues(entry:PublicJob,now=new Date()){
  const stored=entry.job.descriptionNeedsLoading===true&&entry.job.descriptionIsSnippet===false&&/^[a-f0-9]{64}$/.test(entry.job.sourceSnapshot||'');
  return indexingIssues(entry.job,entry.state,now).filter(issue=>!(stored&&issue==='Descrição completa não confirmada'));
}
export function qualificationReport(entries:PublicJob[],page=1,source='',now=new Date()){
  page=Math.max(1,Math.min(1000,Math.floor(page)||1));
  const reasons:Record<string,number>={},sources:Record<string,{active:number;eligible:number;pending:number}>={};
  const pending:PublicJob[]=[];
  for(const entry of entries){if(entry.state!=='open')continue;const row=sources[entry.job.sourceName||'VelCurrículo']??={active:0,eligible:0,pending:0};row.active++;
    const issues=qualificationIssues(entry,now);if(!indexingIssues(entry.job,entry.state,now).length){row.eligible++;continue;}row.pending++;for(const issue of issues)reasons[issue]=(reasons[issue]||0)+1;
    if(!source||entry.job.sourceName===source)pending.push(entry);
  }
  const selected=pending.slice((page-1)*30,page*30).map(entry=>({jobId:entry.job.id,title:entry.job.title,company:entry.job.company,source:entry.job.sourceName,publicUrl:jobUrl(entry.job),sourceUrl:entry.job.sourceUrl||entry.job.applyUrl,
    fullDescriptionStored:entry.job.descriptionIsSnippet===false,issues:qualificationIssues(entry,now),
    nextAction:['Greenhouse','Lever'].includes(entry.job.sourceName||'')?'Confirmar localização ou modalidade na página original do empregador.':entry.job.publicationDateIsOriginal===false?'Obter data original e evidência do empregador; conferir autorização da fonte antes de publicar JobPosting.':'Obter descrição completa, data original e localização a partir do empregador.',
    reviewEndpoint:'/api/admin/job-publication'}));
  return {checkedAt:now.toISOString(),sources,reasons,recommendations:optionalMetadataReport(entries,now),totalPending:Object.values(sources).reduce((sum,row)=>sum+row.pending,0),selection:pending.length,page,pageSize:30,hasMore:page*30<pending.length,jobs:selected};
}
