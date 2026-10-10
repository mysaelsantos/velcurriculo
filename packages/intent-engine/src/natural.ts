import type { ResumeData } from '../../../types.js';
import type { VelEdit, VelClearCollection } from '../../../shared/velChatEdits.js';
import { normalize, type DialogueContext, type Segment } from './index.js';
import { mostRecentId, relativeMonth } from './dates.js';

export type NaturalOptions={dialogue?:DialogueContext;requestedAt?:number;intake?:string};
const result=(text:string,target:string,operations:VelEdit[]):Segment<VelEdit>=>({text,target,kind:'edit',operations,evidence:'rule'});
const pending=(text:string,target:string,reason:string):Segment<VelEdit>=>({text,target,kind:'clarify',operations:[],reason,evidence:'rule'});
const names=(item:any):string[]=>[item.name,item.company,item.jobTitle,item.degree,item.institution,item.language].filter(Boolean);
export function referencedId(items:Array<{id:string}>,reference:string,selected?:string):string|undefined {
  const literal=normalize(reference).replace(/^[“"]|[”"]$/g,'');
  const exact=items.filter(item=>item.id===reference||names(item).some(value=>normalize(value)===literal));
  if(exact.length)return exact.length===1?exact[0].id:undefined;
  let ref=normalize(reference).replace(/^[“"]|[”"]$/g,'').replace(/\b(?:experiencia|formacao|curso|idioma)\b/g,'').trim().replace(/^(?:(?:a|o|da|do|de)\s+)+/,'');
  if(ref==='mais recente')return mostRecentId(items as Array<{id:string;startDate:string}>);
  if(/^(?:primeira|primeiro|1)$/.test(ref))return items[0]?.id;
  if(/^(?:ultima|ultimo)$/.test(ref))return items.at(-1)?.id;
  if(/^(?:segunda|segundo|2)$/.test(ref))return items[1]?.id;
  if(/^(?:terceira|terceiro|3)$/.test(ref))return items[2]?.id;
  if(!ref||/^(?:esse|essa|este|esta|selecionado|selecionada)$/.test(ref))return selected&&items.some(x=>x.id===selected)?selected:items.length===1?items[0].id:undefined;
  const found=items.filter(item=>item.id===reference||names(item).some(value=>normalize(value)===ref));
  return found.length===1?found[0].id:undefined;
}
function choose(text:string,collection:'experiences'|'education'|'courses',resume:ResumeData,reference:string):Segment<VelEdit> {
  const s=pending(text,collection,'Escolha um único item para essa alteração.');
  s.choices=resume[collection].map(item=>({id:item.id,label:names(item).join(' · '),message:item.id}));
  s.pending={message:text,target:collection,operations:[],slot:'target',targetIds:resume[collection].map(x=>x.id),options:[reference]};
  return s;
}
/** Explicit collection/subfield rules. They never infer metadata for a new item. */
export function interpretNatural(text:string,resume:ResumeData,options:NaturalOptions={}):Segment<VelEdit>|undefined {
  const n=normalize(text);
  const narrativeOperations=(fields:Partial<Record<'company'|'jobTitle'|'startDate'|'endDate',string>>):VelEdit[]=>{
    const selected=resume.experiences.find(item=>item.id===options.dialogue?.selected?.experiences);
    if(options.intake==='experiences'&&selected&&!selected.company&&!selected.jobTitle&&!selected.description)return [{op:'experience_update',id:selected.id,changes:fields}];
    return [{op:'experience_add',fields}];
  };
  const negativeException=text.match(/^n[aã]o\s+(?:apague|remova|exclua)\s+(?:meus |os )?cursos,\s*(?:só|somente)\s+(?:o )?(?:de )?(.+)$/iu);
  if(negativeException){const id=referencedId(resume.courses,negativeException[1]);return id?result(text,'courses',[{op:'remove',collection:'courses',id}]):choose(text,'courses',resume,negativeException[1]);}
  const language=text.match(/^(?:meu |minha )?(ingl[eê]s|espanhol|franc[eê]s|alem[aã]o|portugu[eê]s)\s+[eé]\s+(b[aá]sico|intermedi[aá]rio|avan[cç]ado|fluente)$/iu);
  if(language){const names:Record<string,string>={ingles:'Inglês',espanhol:'Espanhol',frances:'Francês',alemao:'Alemão',portugues:'Português'},levels:Record<string,'Básico'|'Intermediário'|'Avançado'|'Fluente'>={basico:'Básico',intermediario:'Intermediário',avancado:'Avançado',fluente:'Fluente'};return result(text,'languages',[{op:'language',language:names[normalize(language[1])],level:levels[normalize(language[2])]}]);}
  const copy=n.match(/^(?:copie|copiar|use|coloque) (?:o )?(?:mesmo )?(telefone|whatsapp|zap)(?: (?:para|no|como)| (?:do|de)) (?:o )?(telefone|whatsapp|zap)$/);
  const same=n.match(/^(?:meu )?(whatsapp|zap|telefone) (?:e|deve ser|fica) (?:o )?mesmo (?:do|que o) (telefone|whatsapp|zap)$/);
  if(copy||same){const from=copy?.[1]||same![2],to=copy?.[2]||same![1],source=from==='telefone'?'phone':'whatsappPhone',target=to==='telefone'?'phone':'whatsappPhone',value=resume.personalInfo[source];return value?result(text,target,[{op:'set',field:target,value}]):pending(text,target,'O número de origem está vazio. Informe o telefone completo com DDD.');}
  const filtering=text.match(/^(?:apague|remova|retire|exclua)\s+(?:todos?\s+)?(?:os?\s+|as?\s+)?(cursos(?: complementares)?|experiências|formações|idiomas|habilidades)(?:,)?\s+(?:exceto|menos|salvo|mas mantenha)\s+(.+)$/iu)
    ||text.match(/^(?:mantenha|manter|deixe)\s+(?:apenas|somente|só)\s+(?:os?\s+|as?\s+)?(cursos?(?: complementares)?|experiências?|formações|formação|idiomas?|habilidades?)\s+(.+)$/iu);
  if(filtering){
    const key:Record<string,VelClearCollection>={curso:'courses',cursos:'courses','cursos complementares':'courses',experiencia:'experiences',experiencias:'experiences',formacao:'education',formacoes:'education',idioma:'languages',idiomas:'languages',habilidade:'skills',habilidades:'skills'},collection=key[normalize(filtering[1])];
    const full=filtering[2].replace(/^[“"]|[”"]$/g,''),exact=collection==='skills'?resume.skills.some(s=>normalize(s)===normalize(full)):!!referencedId(resume[collection],full);
    const refs=exact?[full]:filtering[2].split(/\s*,\s*|\s+e\s+/).map(x=>x.trim()).filter(Boolean),keep:string[]=[];
    for(const ref of refs){if(collection==='skills'){const matches=resume.skills.filter(s=>normalize(s)===normalize(ref));if(matches.length!==1)return pending(text,collection,'Uma habilidade não foi encontrada ou é ambígua.');keep.push(normalize(matches[0]));}
      else{const id=referencedId(resume[collection],ref);if(!id)return pending(text,collection,'Um item não foi encontrado ou é ambíguo. Nenhum item foi apagado.');keep.push(id);}}
    return result(text,collection,[{op:'collection_filter',collection,keep}]);
  }
  const replacing=text.match(/^(?:substitua|substituir|troque)\s+(?:o |a )?(curso|experiência|formação)\s*(.*?)\s+(?:por|pelo|pela)\s+(?:o |a )?(?:curso de |curso |experiência |formação )?(.+)$/iu);
  if(replacing){
    const collection=normalize(replacing[1])==='curso'?'courses':normalize(replacing[1])==='experiencia'?'experiences':'education';
    const id=referencedId(resume[collection],replacing[2],options.dialogue?.selected?.[collection]);
    if(!id)return choose(text,collection,resume,replacing[2]);
    const remove:VelEdit={op:'remove',collection,id};
    if(collection==='courses')return result(text,collection,[remove,{op:'course_add',name:replacing[3].replace(/^[“"]|[”"]$/g,''),institution:'',year:''}]);
    if(collection==='education')return result(text,collection,[remove,{op:'education_add',fields:{degree:replacing[3]}}]);
    const fields=replacing[3].match(/^(.+?)\s+(?:como|no cargo de)\s+(.+)$/iu);
    if(fields)return result(text,collection,[remove,{op:'experience_add',fields:{company:fields[1],jobTitle:fields[2]}}]);
    const s=pending(text,collection,'Qual é o cargo da nova experiência? A anterior será preservada até completar os dados.');
    s.pending={message:text,target:collection,slot:'jobTitle',operations:[remove,{op:'experience_add',fields:{company:replacing[3]}}],targetIds:[id],fingerprint:JSON.stringify(resume.experiences.find(x=>x.id===id))};return s;
  }
  const sub=text.match(/^(?:mude|altere|troque|atualize|coloque|corrija)\s+(?:o |a |meu |minha )?(nome|título|curso|ano|data|conclusão|instituição|empresa|cargo|local|descrição|início|fim|grau)\s+(?:do|da)\s+(.+?)\s+(?:para|pra|como|em)\s+(.+)$/iu);
  if(sub){
    const ref=normalize(sub[2]),collection=/\bformacao\b/.test(ref)?'education':/\bcurso\b/.test(ref)?'courses':/\bexperiencia\b/.test(ref)?'experiences':undefined;
    if(!collection)return;
    const mapping:Record<string,string>=collection==='courses'?{nome:'name',titulo:'name',curso:'name',ano:'completionDate',data:'completionDate',conclusao:'completionDate',instituicao:'institution',fim:'completionDate'}:collection==='education'?{nome:'degree',titulo:'degree',grau:'degree',curso:'degree',instituicao:'institution',inicio:'startDate',fim:'endDate',conclusao:'endDate'}:{empresa:'company',cargo:'jobTitle',local:'location',descricao:'description',inicio:'startDate',fim:'endDate'};
    const field=mapping[normalize(sub[1])];if(!field)return pending(text,collection,'Esse subcampo não existe na seção indicada.');
    const id=referencedId(resume[collection],sub[2],options.dialogue?.selected?.[collection]);if(!id)return choose(text,collection,resume,sub[2]);
    const value=field.endsWith('Date')?(relativeMonth(sub[3],options.requestedAt??Date.now())||sub[3]):sub[3];
    return {...result(text,collection,[{op:collection==='courses'?'course_update':collection==='education'?'education_update':'experience_update',id,changes:{[field]:value}} as VelEdit]),subfield:`${collection}.${field}`};
  }
  const recent=text.match(/^(?:apague|remova|retire|exclua)\s+(?:a )?(?:experiência mais recente|mais recente experiência)$/iu);
  if(recent){const id=mostRecentId(resume.experiences);return id?result(text,'experiences',[{op:'remove',collection:'experiences',id}]):choose(text,'experiences',resume,'mais recente');}
  const implicit=text.match(/^(?:apague|remova|retire|exclua)\s+(esse|essa|este|esta)\s+(curso|experiência|formação)$/iu);
  if(implicit){const collection=normalize(implicit[2])==='curso'?'courses':normalize(implicit[2])==='experiencia'?'experiences':'education',id=referencedId(resume[collection],implicit[1],options.dialogue?.selected?.[collection]);return id?result(text,collection,[{op:'remove',collection,id}]):choose(text,collection,resume,implicit[1]+' '+implicit[2]);}
  const datedNarrative=text.match(/^(?:eu )?(?:trabalhei|atuei)\s+(?:na|no|em)\s+(.+?)\s+de\s+([a-zçãé]+\s+(?:de\s+)?\d{4})\s+at[eé]\s+([a-zçãé]+\s+(?:de\s+)?\d{4})\s+como\s+(.+)$/iu);
  if(datedNarrative){const operations:VelEdit[]=[{op:'experience_add',fields:{company:datedNarrative[1],jobTitle:datedNarrative[4],startDate:datedNarrative[2].replace(/\s+de\s+/iu,' '),endDate:datedNarrative[3].replace(/\s+de\s+/iu,' ')}}];if(options.intake==='experiences')return result(text,'experiences',narrativeOperations((operations[0] as Extract<VelEdit,{op:'experience_add'}>).fields));const s=pending(text,'experiences','Quer adicionar esse relato como uma experiência profissional?');s.choices=[{id:'yes',label:'Adicionar experiência',message:'sim'},{id:'no',label:'Cancelar',message:'esquece'}];s.pending={message:text,target:'experiences',slot:'confirm',operations};return s;}
  const narrative=text.match(/^(?:eu )?(?:trabalhei|atuei)\s+(?:na|no|em)\s+(.+?)\s+(?:como|no cargo de)\s+(.+?)(?:\s+de\s+(\d{4})\s+a\s+(\d{4}))?$/iu);
  if(narrative){const operations:VelEdit[]=[{op:'experience_add',fields:{company:narrative[1],jobTitle:narrative[2],...(narrative[3]?{startDate:narrative[3],endDate:narrative[4]}:{})}}];
    if(options.intake==='experiences')return result(text,'experiences',narrativeOperations((operations[0] as Extract<VelEdit,{op:'experience_add'}>).fields));
    const s=pending(text,'experiences','Quer adicionar esse relato como uma experiência profissional?');s.choices=[{id:'yes',label:'Adicionar experiência',message:'sim'},{id:'no',label:'Cancelar',message:'esquece'}];s.pending={message:text,target:'experiences',slot:'confirm',operations};return s;}
}
