import type { ResumeData } from '../../../types.js';
import { presentResume, resumeText } from '../../../shared/resumePresentation.js';
import { applyVelEdits, sanitizeVelEdits, type VelEdit } from '../../../shared/velChatEdits.js';
import { MAX_PROFESSIONAL_EXPERIENCES } from '../../../shared/resumeLimits.js';
import { getResumeQrEntries } from '../../../shared/qrContract.js';
import { MAX_QR_TOTAL } from '../../../shared/qrPlatforms.js';
import { getQrPlatform, normalizeQrUrl } from '../../../shared/qrPlatforms.js';
import { parseVelAge } from '../../../shared/velAge.js';
import { dateInterval } from './dates.js';
import { normalize } from './index.js';

const limits: Record<string, number> = { name:70,jobTitle:70,email:100,phone:20,whatsappPhone:20,address:100,age:2,maritalStatus:20,cnh:12,linkedin:200,summary:1000,company:50,location:50,description:1500,institution:70,degree:100,startDate:20,endDate:20,completionDate:20 };
/** Validate original values before the legacy sanitizer can shorten them. */
export function validateOperationValues(e: VelEdit): string | null {
  const fields = e.op === 'set' ? { [e.field]: e.value } : 'changes' in e ? e.changes : 'fields' in e ? e.fields : {};
  for (const [key,value] of Object.entries(fields)) {
    const max = e.op === 'course_update' && key === 'name' ? 100 : limits[key] ?? 0;
    if (typeof value !== 'string' || value.length > max) return 'Um valor excede o limite do campo ou tem formato inválido.';
  }
  if (e.op === 'skills' && (e.add.length > 15 || e.remove.length > 15 || [...e.add,...e.remove].some(s => !s.trim() || s.length > 60))) return 'Limite de habilidades excedido.';
  if (e.op === 'language' && (!e.language.trim() || e.language.length > 30)) return 'Idioma inválido.';
  if (e.op === 'course_add' && (!e.name.trim() || e.name.length > 100 || e.institution.length > 70 || (e.year && !/^\d{4}$/.test(e.year)))) return 'Dados do curso inválidos.';
  if (e.op === 'qr_link' && e.url && e.url.length > 2000) return 'URL acima do limite permitido.';
  return null;
}
function validDates(fields: Record<string, unknown>) {
  const parse = (v: unknown): number | null => {
    if (v == null || v === '' || /^(?:atual|presente)$/i.test(String(v))) return null;
    const s = String(v), m = s.match(/^(Jan|Fev|Mar|Abr|Mai|Jun|Jul|Ago|Set|Out|Nov|Dez) (\d{4})$/i);
    if (m) return Number(m[2]) * 12 + ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'].indexOf(m[1].toLowerCase());
    if (/^\d{4}$/.test(s)) return Number(s) * 12;
    if (/^\d{4}-\d{2}$/.test(s) && Number(s.slice(-2)) >= 1 && Number(s.slice(-2)) <= 12) return Number(s.slice(0,4))*12+Number(s.slice(-2))-1;
    return dateInterval(s)?.[0] ?? NaN;
  };
  const start = parse(fields.startDate), end = parse(fields.endDate ?? fields.completionDate);
  const intervalEnd=dateInterval(String(fields.endDate??fields.completionDate??''))?.[1]??end;
  return !(Number.isNaN(start) || Number.isNaN(end) || (start !== null && intervalEnd !== null && start > intervalEnd));
}
export function validateEditGroup(resume: ResumeData, operations: VelEdit[]): string | null {
  if (!operations.length || operations.length > 12 || sanitizeVelEdits(operations).length !== operations.length) return 'Operações inválidas ou limite de 12 operações excedido.';
  let projected = resume;
  for (const e of operations) {
    const valueError = validateOperationValues(e);
    if (valueError) return valueError;
    if (e.op === 'set' && (e.field === 'phone' || e.field === 'whatsappPhone') && e.value && (!/^[\d\s()+.-]+$/.test(e.value) || !/^(?:\d{10,11}|55\d{10,11})$/.test(e.value.replace(/\D/g,'')))) return 'Informe o telefone completo com DDD.';
    if (e.op === 'remove' && !projected[e.collection].some(x => x.id === e.id)) return 'O item indicado não foi encontrado.';
    if (e.op === 'experience_update' || e.op === 'education_update' || e.op === 'course_update') {
      const list = e.op === 'experience_update' ? projected.experiences : e.op === 'education_update' ? projected.education : projected.courses;
      const item = list.find(x => x.id === e.id);
      if (!item) return 'O item indicado não foi encontrado.';
      if (Object.keys(e.changes).some(field=>['startDate','endDate','completionDate'].includes(field)) && !validDates({ ...item, ...e.changes })) return 'As datas informadas são inválidas ou estão invertidas.';
    }
    if (e.op === 'experience_add' && (!e.fields.jobTitle?.trim() || !e.fields.company?.trim() || projected.experiences.length >= MAX_PROFESSIONAL_EXPERIENCES)) return 'Informe cargo e empresa; confira o limite de experiências.';
    if ('fields' in e && !validDates(e.fields)) return 'As datas informadas são inválidas ou estão invertidas.';
    if (e.op === 'course_add' && (e.name.length > 100 || e.institution.length > 70 || (e.year && !/^\d{4}$/.test(e.year)))) return 'Dados do curso inválidos.';
    if(e.op==='course_add'&&operations.some(x=>x.op==='remove'&&x.collection==='courses')&&projected.courses.some(c=>normalize(c.name)===normalize(e.name)))return 'Já existe outro curso com esse nome. Escolha como deseja tratar a duplicata antes de substituir.';
    if (e.op === 'skills') {
      const remaining = projected.skills.filter(s => !e.remove.some(v => v.toLowerCase() === s.toLowerCase()));
      if (e.add.length > 15 || e.remove.length > 15 || [...e.add,...e.remove].some(s => !s.trim() || s.length > 60) || new Set([...remaining,...e.add].map(s => s.toLowerCase())).size > 30) return 'Limite de habilidades excedido.';
    }
    if (e.op === 'language' && (!e.language.trim() || e.language.length > 30 || (e.remove && !projected.languages.some(l => l.language.toLowerCase() === e.language.toLowerCase())))) return 'Idioma inválido ou não encontrado.';
    if(e.op==='language'&&projected.languages.filter(l=>normalize(l.language)===normalize(e.language)).length>1)return 'Há idiomas repetidos. Escolha um único item pelo card.';
    if(e.op==='language'&&!e.remove&&operations.some(x=>x.op==='language'&&x.remove)&&projected.languages.some(l=>normalize(l.language)===normalize(e.language)))return 'O idioma de destino já existe. Nenhum idioma foi removido.';
    if (e.op === 'language' && !e.remove && !e.level && !projected.languages.some(l=>normalize(l.language)===normalize(e.language))) return 'Qual é seu nível nesse idioma: Básico, Intermediário, Avançado ou Fluente?';
    if (e.op === 'collection_filter') {
      const existing=e.collection==='skills'?projected.skills.map(normalize):projected[e.collection].map(item=>item.id);
      if(e.keep.some(key=>!existing.includes(key)))return 'Um item indicado não foi encontrado; nenhum item desse grupo foi removido.';
    }
    if (e.op === 'qr_link') {
      const links = projected.qrLinks || [];
      if (e.id && !links.some(l => l.id === e.id && l.platform === e.platform)) return 'QR não encontrado.';
      if (!e.id && !e.remove && getResumeQrEntries(projected).length >= MAX_QR_TOTAL && !links.some(l => l.url === e.url && l.platform === e.platform)) return 'Limite de QR Codes excedido.';
    }
    projected = applyVelEdits(projected, [e]).resume;
  }
  if(qrCount(projected)>MAX_QR_TOTAL&&qrCount(projected)>qrCount(resume))return 'Esse pedido ultrapassaria o limite de QR Codes. Desative ou remova um QR antes de ativar outro.';
  return null;
}
/** Each group is atomic; independent groups can succeed without hiding rejections. */
export function executeVelGroups(resume: ResumeData, groups: VelEdit[][]) {
  let next = resume, count = 0; const changed: string[] = [], rejected: Array<{ group: number; reason: string }> = [];
  const receipts: Array<{group:number;operations:VelEdit[];before:ResumeData;after:ResumeData;changed:string[];createdIds:string[]}> = [];
  groups.forEach((operations, group) => {
    const reason = count + operations.length > 12 ? 'Limite de 12 operações por pedido excedido.' : validateEditGroup(next, operations);
    if (reason) { rejected.push({group,reason}); return; }
    const before=next,result = applyVelEdits(next, operations); next = result.resume; changed.push(...result.changed); count += operations.length;
    receipts.push({group,operations,before,after:next,changed:result.changed,createdIds:['experiences','education','courses','languages'].flatMap(key=>{const k=key as 'courses';return next[k].filter(item=>!before[k].some(old=>old.id===item.id)).map(item=>item.id);})});
  });
  return { resume: next, changed: [...new Set(changed)], rejected, receipts };
}
export function executionReply(result:ReturnType<typeof executeVelGroups>):string {
  const labels:Record<string,string>={name:'nome',jobTitle:'cargo',phone:'telefone',whatsappPhone:'WhatsApp',email:'e-mail',address:'endereço',age:'idade',maritalStatus:'estado civil',cnh:'CNH',linkedin:'LinkedIn',summary:'resumo'};
  const countLabel=(key:string,count:number)=>`${['experiences','education','skills'].includes(key)&&count<=2?(count===1?'uma':'duas'):({1:'um',2:'dois',3:'três',4:'quatro',5:'cinco'} as Record<number,string>)[count]||count} ${count===1?({courses:'curso',experiences:'experiência',education:'formação',languages:'idioma',skills:'habilidade'} as Record<string,string>)[key]:({courses:'cursos',experiences:'experiências',education:'formações',languages:'idiomas',skills:'habilidades'} as Record<string,string>)[key]}`;
  const itemName=(item:any)=>resumeText(item?.name||item?.company||item?.degree||item?.language||'');
  const replies:string[]=[];
  for(const receipt of result.receipts){if(!receipt.changed.length)continue;
    const display=presentResume(receipt.after);
    for(const e of receipt.operations){
      if(e.op==='set'){const before=e.field==='summary'?receipt.before.summary:receipt.before.personalInfo[e.field],after=e.field==='summary'?receipt.after.summary:receipt.after.personalInfo[e.field],shown=e.field==='summary'?display.summary:display.personalInfo[e.field];if(before===after)continue;replies.push(after?`Atualizei ${labels[e.field]}${e.field==='summary'?'.':` para ${shown}${e.field==='age'?' anos':''}.`}`:`Removi ${labels[e.field]}.`);}
      else if(e.op==='collection_clear'||e.op==='collection_filter'){const count=e.collection==='skills'?receipt.before.skills.filter(v=>!receipt.after.skills.includes(v)).length:receipt.before[e.collection].filter(v=>!((receipt.after[e.collection] as Array<{id:string}>).some(after=>after.id===v.id))).length;const kept=e.op==='collection_filter'?(e.collection==='skills'?receipt.after.skills:receipt.after[e.collection].map(itemName)).filter(Boolean):[];if(count)replies.push(`Removi ${countLabel(e.collection,count)}${kept.length?` e mantive ${kept.join(', ')}`:''}.`);}
      else {
        if(e.op==='language')replies.push(e.remove?`Removi ${resumeText(e.language)}.`:`Atualizei ${resumeText(e.language)}${e.level?` para o nível ${e.level}`:''}.`);
        else if(e.op==='course_update'){const previous=receipt.before.courses.find(x=>x.id===e.id),fields:Record<string,string>={name:'nome',institution:'instituição',completionDate:'conclusão'};for(const [field,value]of Object.entries(e.changes))if((previous as any)?.[field]!==value)replies.push(`Atualizei ${fields[field]} de ${itemName(previous)||'seu curso'}${value?` para ${field==='completionDate'?value:resumeText(value)}`:': campo removido'}.`);}
        else if(e.op==='course_add')replies.push(`Adicionei o curso ${resumeText(e.name)}.`);
        else if(e.op==='remove'){const item=receipt.before[e.collection].find(x=>x.id===e.id);replies.push(`Removi ${e.collection==='courses'?'o curso':e.collection==='education'?'a formação':'a experiência'} ${itemName(item)||'selecionada'}.`);}
        else if(e.op==='style'){
          for(const [field,label] of [['showQRCode','WhatsApp'],['showLinkedinQr','LinkedIn']] as const)if(e[field]!==undefined&&receipt.before.style[field]!==receipt.after.style[field])replies.push(`${receipt.after.style[field]?'Ativei':'Desativei'} o QR Code do ${label}.`);
          if(receipt.before.style.template!==receipt.after.style.template||receipt.before.style.color!==receipt.after.style.color)replies.push('Atualizei o visual do seu currículo.');
        }
        else if(e.op==='experience_add')replies.push(`Adicionei sua experiência${e.fields.company?` em ${resumeText(e.fields.company)}`:''}${e.fields.jobTitle?` como ${resumeText(e.fields.jobTitle)}`:''}.`);
        else if(e.op==='education_add')replies.push(`Adicionei a formação ${resumeText(e.fields.degree||'')}.`);
        else if(e.op==='experience_update'||e.op==='education_update'){const previous=(e.op==='experience_update'?receipt.before.experiences:receipt.before.education).find(item=>item.id===e.id);const fields:Record<string,string>={company:'empresa',jobTitle:'cargo',location:'local',description:'descrição',startDate:'início',endDate:'fim',degree:'formação',institution:'instituição'};for(const [field,value]of Object.entries(e.changes))if((previous as any)?.[field]!==value)replies.push(`Atualizei ${fields[field]}${itemName(previous)?` de ${itemName(previous)}`:''}${value&&field!=='description'?` para ${field.endsWith('Date')?value:resumeText(value)}`:value?'':': campo removido'}.`);}
        else if(e.op==='skills'){const added=receipt.after.skills.filter(v=>!receipt.before.skills.includes(v)),removed=receipt.before.skills.filter(v=>!receipt.after.skills.includes(v));if(removed.length)replies.push(`Removi ${removed.map(resumeText).join(', ')} das habilidades.`);if(added.length)replies.push(`Adicionei ${added.map(resumeText).join(', ')} às habilidades.`);}
        else if(e.op==='photo_remove')replies.push('Removi a foto do currículo.');
        else if(e.op==='qr_link'&&e.enabled!==undefined){const before=receipt.before.qrLinks?.find(link=>link.id===e.id),after=receipt.after.qrLinks?.find(link=>link.id===e.id);if(before&&after&&(before.enabled!==false)!==(after.enabled!==false))replies.push(`${e.enabled?'Ativei':'Desativei'} o QR Code do ${getQrPlatform(e.platform)?.name||e.platform}.`);}
        else replies.push(`Atualizei ${receipt.changed.join(', ')} do currículo.`);
      }
    }
  }
  return [...(replies.length?replies:result.receipts.length?['O currículo já está assim.']:[]),...result.rejected.map(x=>x.reason)].join(' ');
}
/** Used before undo/import; does not rewrite old snapshots or normalize optional keys. */
function qrCount(resume:ResumeData):number {return getResumeQrEntries({...resume,qrLinks:[]}).length+(resume.qrLinks?.filter(link=>link.enabled!==false).length||0);}
function validateResumeStructure(resume:ResumeData):string|null {
  if(resume.experiences.length>MAX_PROFESSIONAL_EXPERIENCES)return 'Não há espaço para restaurar a experiência sem ultrapassar o limite de 10.';
  if(resume.skills.length>30)return 'A restauração ultrapassaria o limite de habilidades.';
  if(qrCount(resume)>MAX_QR_TOTAL)return 'A restauração ultrapassaria o limite de QR Codes.';
  if(resume.qrLinks?.some(link=>!getQrPlatform(link.platform)||!normalizeQrUrl(link.url).url))return 'A restauração contém um QR inválido.';
  if(resume.personalInfo.age&&parseVelAge(resume.personalInfo.age)===null)return 'A restauração contém uma idade inválida.';
  for(const key of ['experiences','education','courses','languages','qrLinks'] as const){const list=resume[key]||[];if(new Set(list.map(x=>x.id)).size!==list.length||list.some(x=>!x.id))return 'Há IDs repetidos ou ausentes na restauração.';}
  return null;
}

/** Extraction preserves the document's dates; they are values to review, not edit commands. */
export function validateResumeImport(resume:ResumeData):string|null {return validateResumeStructure(resume);}
export function resumeImportDateWarnings(resume:ResumeData):string[] {
  return [...resume.experiences,...resume.education,...resume.courses].some(item=>!validDates(item as unknown as Record<string,unknown>))
    ? ['Mantive as datas como foram lidas do arquivo. Há datas incompletas, não reconhecidas ou fora de ordem; confira os períodos no currículo.'] : [];
}
export function validateResumeRestoration(resume:ResumeData,baseline?:ResumeData):string|null {
  const structureError=validateResumeStructure(resume);if(structureError)return structureError;
  for(const key of ['experiences','education','courses'] as const)for(const item of resume[key]){
    if(validDates(item as unknown as Record<string,unknown>))continue;
    const previous=baseline?.[key].find(old=>old.id===item.id);
    const dates=['startDate','endDate','completionDate'] as const;
    // Unrelated undo must preserve dates already imported, never introduce or
    // restore invalid dates. New/reverted date values still fail validation.
    if(previous&&dates.every(field=>(previous as any)[field]===(item as any)[field]))continue;
    return 'A restauração produziria datas inválidas ou invertidas.';
  }
  return null;
}
