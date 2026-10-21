import type {JobPost} from '../../types.js';
import {safeWebLink} from '../../shared/webLinks.js';
import {JOB_ID,indexingIssues} from './publication.js';
import {getPublicJobs,savePublicationOverride,type JobOverride} from './registry.js';
import {RequestSecurityError} from '../http/requestSecurity.js';
import {createHash} from 'node:crypto';
import {normalizeBaseSalary,salaryLabel} from './structuredMetadata.js';
import {sourceAddressDetails} from './sourceAddress.js';

export function parseJobReview(input:unknown,base:JobPost,reviewerId:string,now=new Date()):JobOverride{
  const value=input as Record<string,unknown>|null;
  if(!value||!JOB_ID.test(base.id)||typeof reviewerId!=='string'||!reviewerId)throw new RequestSecurityError(400,'Revisão inválida.');
  const evidenceUrl=safeWebLink(value.evidenceUrl);
  if(!['close','publish'].includes(String(value.action)))throw new RequestSecurityError(400,'Ação de revisão inválida.');
  if(!evidenceUrl||value.sourceConfirmed!==true)throw new RequestSecurityError(400,'Confirme a fonte e informe o endereço de evidência.');
  const closed=value.action==='close';
  const fields:Partial<JobPost>={};
  if(!closed){
    if(value.permissionConfirmed!==true)throw new RequestSecurityError(400,'Confirme a autorização de publicação dos dados completos.');
    if(typeof value.description!=='string'||!value.description.trim())throw new RequestSecurityError(400,'Informe a descrição completa confirmada na fonte.');
    for(const field of ['description','company','publishedAt','validThrough','employmentType','location','workMode'] as const){
      const item=value[field];
      if(item!==undefined){if(typeof item!=='string'||item.length>(field==='description'?40000:500)||/<[^>]*>/.test(item))throw new RequestSecurityError(400,'Use texto simples e campos de tamanho válido.');fields[field]=item;}
    }
    if(value.locationDetails!==undefined){
      const location=value.locationDetails as Record<string,unknown>;
      if(!location||typeof location.addressLocality!=='string'||typeof location.addressCountry!=='string'||location.addressLocality.length>200||!(/^[A-Z]{2}$/).test(location.addressCountry)||(location.addressRegion!==undefined&&typeof location.addressRegion!=='string'))throw new RequestSecurityError(400,'Localização inválida.');
      const optional=sourceAddressDetails({streetAddress:location.streetAddress,postalCode:location.postalCode});
      if((location.streetAddress!==undefined&&!optional.streetAddress)||(location.postalCode!==undefined&&!optional.postalCode))throw new RequestSecurityError(400,'Endereço ou CEP inválido.');
      fields.locationDetails={addressLocality:location.addressLocality,addressCountry:location.addressCountry,...(typeof location.addressRegion==='string'?{addressRegion:location.addressRegion.slice(0,200)}:{}),...optional};
    }
    if(value.baseSalary!==undefined){const salary=normalizeBaseSalary(value.baseSalary);if(!salary)throw new RequestSecurityError(400,'Informe valor, moeda e período salarial confirmados.');fields.baseSalary=salary;fields.salary=salaryLabel(salary);}
    if(value.applicantCountries!==undefined){if(!Array.isArray(value.applicantCountries)||value.applicantCountries.length>30||value.applicantCountries.some(item=>typeof item!=='string'||!/^[A-Z]{2}$/.test(item)))throw new RequestSecurityError(400,'Países elegíveis inválidos.');fields.applicantCountries=[...new Set(value.applicantCountries)] as string[];}
    fields.descriptionIsSnippet=false;
    fields.descriptionNeedsLoading=false;
    fields.descriptionHash=createHash('sha256').update(fields.description||'').digest('hex');
    if(typeof value.publishedAt==='string')fields.publicationDateIsOriginal=true;
    fields.updatedAt=now.toISOString();
    const issues=indexingIssues({...base,...fields},'open',now);
    if(issues.length)throw new RequestSecurityError(400,issues.join('. '));
  }
  return {jobId:base.id,reviewedAt:now.toISOString(),reviewerId,evidenceUrl,fields,closed};
}
export async function reviewJob(input:unknown,reviewerId:string){
  const id=(input as {jobId?:unknown}|null)?.jobId;
  if(typeof id!=='string'||!JOB_ID.test(id))throw new RequestSecurityError(400,'Vaga inválida.');
  const entry=(await getPublicJobs()).find(item=>item.job.id===id);
  if(!entry)throw new RequestSecurityError(404,'Vaga não encontrada.');
  const review=parseJobReview(input,entry.job,reviewerId);
  await savePublicationOverride(review);
  return {jobId:id,reviewedAt:review.reviewedAt,closed:review.closed};
}
