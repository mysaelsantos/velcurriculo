import type {JobPost} from '../../types.js';
import {safeWebLink} from '../../shared/webLinks.js';
import {GOOGLE_RESTRICTED_JOB_SOURCES} from '../../shared/jobSources.js';
import {baseSalarySchema} from './structuredMetadata.js';

export const JOBS_ORIGIN='https://velcurriculo.com.br';
export const JOB_ID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export const escapeHtml=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!));
const validDate=(value:unknown)=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}(?:T.+)?$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value.slice(0,10)).toISOString().slice(0,10)===value.slice(0,10);
export function jobPath(job:Pick<JobPost,'id'|'title'>):string {
  const slug=job.title.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,90)||'oportunidade';
  return `/vagas/${job.id}/${slug}`;
}
export function jobUrl(job:Pick<JobPost,'id'|'title'>){return JOBS_ORIGIN+jobPath(job);}
export type JobAvailability='open'|'closed'|'unverified';
export function availability(job:JobPost,lastSeenAt:string,now=new Date(),sourceUnavailable=false):JobAvailability {
  if(job.status==='archived'||sourceUnavailable||(validDate(job.validThrough)&&Date.parse(job.validThrough!)<=now.getTime()))return 'closed';
  if(job.status!=='published')return 'unverified';
  const age=now.getTime()-Date.parse(lastSeenAt);
  return Number.isFinite(age)&&age>=0&&age<48*3_600_000?'open':'unverified';
}
export function indexingIssues(job:JobPost,state:JobAvailability,now=new Date()):string[]{
  const issues:string[]=[];
  if(GOOGLE_RESTRICTED_JOB_SOURCES.has(job.sourceName||''))issues.push('A fonte não autoriza distribuição ao Google Jobs');
  if(job.googleJobsAllowed===false)issues.push('O anúncio original não habilita distribuição ao Google Jobs');
  if(state!=='open'||job.status!=='published')issues.push('Vaga sem disponibilidade confirmada');
  if(!job.title.trim())issues.push('Título ausente');
  if(!job.company?.trim())issues.push('Empregador ausente');
  if(job.descriptionIsSnippet!==false||!job.description?.trim())issues.push('Descrição completa não confirmada');
  if(!validDate(job.publishedAt)||Date.parse(job.publishedAt!)>now.getTime())issues.push('Data original de publicação ausente ou inválida');
  if(job.publicationDateIsOriginal===false)issues.push('Data original de publicação não confirmada');
  if(job.validThrough!==undefined&&(!validDate(job.validThrough)||Date.parse(job.validThrough)<=now.getTime()))issues.push('Data de encerramento inválida ou vencida');
  if(!safeWebLink(job.applyUrl))issues.push('Candidatura indisponível');
  const remote=job.workMode==='Remoto';
  if(remote?!(job.applicantCountries?.length&&job.applicantCountries.every(country=>/^[A-Z]{2}$/.test(country))):!(job.locationDetails?.addressLocality?.trim()&&/^[A-Z]{2}$/.test(job.locationDetails.addressCountry)))issues.push('Localização ou elegibilidade remota não confirmada');
  return issues;
}
/** Ordinary web search does not require JobPosting or an employer publication date. */
export function webIndexingIssues(job:JobPost,state:JobAvailability,now=new Date()):string[]{
  const issues:string[]=[];
  if(state!=='open'||job.status!=='published')issues.push('Disponibilidade não confirmada');
  if(validDate(job.validThrough)&&Date.parse(job.validThrough!)<=now.getTime())issues.push('Vaga vencida');
  if(!job.title.trim())issues.push('Título ausente');
  const storedDescription=job.descriptionNeedsLoading===true&&job.descriptionIsSnippet===false&&/^[a-f0-9]{64}$/.test(job.sourceSnapshot||'');
  if(!job.description?.trim()&&!storedDescription)issues.push('Descrição ou resumo ausente');
  if(!safeWebLink(job.applyUrl))issues.push('Candidatura indisponível');
  return issues;
}
/** Google defines identifier as the employer's vacancy ID, not our page UUID.
 * Only publish it when the native ATS ID agrees with the original detail URL. */
export function employerJobIdentifier(job:JobPost){
  const external=job.externalId,company=job.company?.trim();if(!external||!company||!job.sourceUrl)return null;
  let original:URL;try{original=new URL(job.sourceUrl);}catch{return null;}
  if(original.protocol!=='https:'||original.username||original.password)return null;
  const parts=external.split(':');if(parts.length!==2)return null;const [board,id]=parts;
  let matches=false;
  if(job.sourceName==='Greenhouse'&&/^[a-z0-9-]+$/i.test(board)&&/^[1-9]\d{0,15}$/.test(id))matches=['job-boards.greenhouse.io','boards.greenhouse.io'].includes(original.hostname)&&original.pathname===`/${board}/jobs/${id}`;
  if(job.sourceName==='Sólides'&&/^solides-[a-z0-9-]+$/i.test(board)&&/^[1-9]\d{0,15}$/.test(id))matches=original.hostname===`${board.slice(8)}.vagas.solides.com.br`&&original.pathname===`/vaga/${id}`;
  if(job.sourceName==='Pandapé'&&/^pandape-[a-z0-9-]+$/i.test(board)&&/^[1-9]\d{0,9}$/.test(id))matches=original.hostname===`${board.slice(8)}.pandape.infojobs.com.br`&&original.pathname===`/Detail/${id}`;
  if(job.sourceName==='Lever'&&/^lever-[a-z0-9-]+$/i.test(board)&&JOB_ID.test(id))matches=['jobs.lever.co','jobs.eu.lever.co'].includes(original.hostname)&&[`/${board.slice(6)}/${id}`,`/${board.slice(6)}/${id}/apply`].includes(original.pathname);
  if(job.sourceName==='Recrut.ai'&&/^recrutai-[a-z0-9-]+$/i.test(board)&&/^[A-Za-z0-9_-]{1,80}$/.test(id))matches=original.hostname===`${board.slice(9)}.jobs.recrut.ai`&&original.pathname===`/job/${id}`;
  return matches?{'@type':'PropertyValue',name:company,value:id}:null;
}
export function jobPosting(job:JobPost,state:JobAvailability,now=new Date()):Record<string,unknown>|null {
  if(indexingIssues(job,state,now).length)return null;
  const data:Record<string,unknown>={
    '@context':'https://schema.org','@type':'JobPosting',title:job.title,
    description:job.description!.split(/\n\s*\n/).map(part=>`<p>${escapeHtml(part).replace(/\n/g,'<br>')}</p>`).join(''),
    datePosted:job.publishedAt,hiringOrganization:{'@type':'Organization',name:job.company},
    url:jobUrl(job),directApply:false,
  };
  const identifier=employerJobIdentifier(job);if(identifier)data.identifier=identifier;
  if(job.validThrough)data.validThrough=job.validThrough;
  const salary=baseSalarySchema(job.baseSalary);if(salary)data.baseSalary=salary;
  if(job.workMode==='Remoto'){
    data.jobLocationType='TELECOMMUTE';
    data.applicantLocationRequirements=job.applicantCountries!.map(name=>({'@type':'Country',name}));
  }else data.jobLocation={'@type':'Place',address:{'@type':'PostalAddress',...job.locationDetails}};
  if(['FULL_TIME','PART_TIME','CONTRACTOR','TEMPORARY','INTERN','VOLUNTEER','PER_DIEM','OTHER'].includes(job.employmentType||''))data.employmentType=job.employmentType;
  return data;
}
export function serializeJsonLd(data:Record<string,unknown>):string {
  return JSON.stringify(data).replace(/</g,'\\u003c').replace(/>/g,'\\u003e').replace(/&/g,'\\u0026').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
}
