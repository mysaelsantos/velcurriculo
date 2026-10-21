import type { ResumeData } from '../types.js';
import { displayPhone } from './brazilPhone.js';

const ACRONYMS=new Set(['sql','html','css','api','rh','ti','bi','mba','aws','gcp','crm','erp','ux','ui','lgpd','seo']);
/** Presentation only: keep inner spelling, brands, contact addresses and source evidence. */
function initialText(value:string,acronyms:boolean):string {
  value=String(value??'');
  return value.replace(/^([^\p{L}\p{N}\r\n]*)([\p{L}\p{M}][^\s]*)/gmu,(_match,prefix:string,token:string)=>{
    if(/@|^(?:https?:|www\.)/iu.test(token))return prefix+token;
    const word=token.match(/^[\p{L}\p{M}]+/u)?.[0]||'';
    if(acronyms&&ACRONYMS.has(word))return prefix+word.toLocaleUpperCase('pt-BR')+token.slice(word.length);
    // iFood, eSocial, iOS and other deliberate mixed casing stay intact.
    if(/\p{Lu}/u.test(word.slice(1)))return prefix+token;
    return prefix+token[0].toLocaleUpperCase('pt-BR')+token.slice(1);
  });
}
export const resumeText=(value:string)=>initialText(value,true);
function fields<T extends object>(value:T,keys:Array<keyof T>):T {
  const result={...value};
  for(const key of keys)if(typeof value[key]==='string')result[key]=resumeText(value[key] as string) as T[keyof T];
  return result;
}
/** A view copy. Never pass it to persistence, payment identity or undo. */
export function presentResume<T extends Partial<ResumeData>>(source:T):T {
  return {...source,
    ...(source.personalInfo?{personalInfo:{...fields(source.personalInfo,['jobTitle','address']),name:initialText(source.personalInfo.name,false),phone:displayPhone(source.personalInfo.phone||''),...(source.personalInfo.whatsappPhone!==undefined?{whatsappPhone:displayPhone(source.personalInfo.whatsappPhone)}:{})}}:{}),
    ...(source.summary!==undefined?{summary:resumeText(source.summary)}:{}),
    ...(source.experiences?{experiences:source.experiences.map(item=>fields(item,['jobTitle','company','location','description']))}:{}),
    ...(source.education?{education:source.education.map(item=>fields(item,['degree','institution']))}:{}),
    ...(source.courses?{courses:source.courses.map(item=>fields(item,['name','institution']))}:{}),
    ...(source.languages?{languages:source.languages.map(item=>fields(item,['language']))}:{}),
    ...(source.skills?{skills:source.skills.map(resumeText)}:{}),
  };
}
