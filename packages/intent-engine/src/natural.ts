import type { ResumeData } from '../../../types.js';
import type { VelEdit, VelClearCollection } from '../../../shared/velChatEdits.js';
import { normalize, type DialogueContext, type Segment } from './index.js';
import { mostRecentId, relativeMonth } from './dates.js';
import { parseVelAge } from '../../../shared/velAge.js';
import { clearCollectionTargets } from './collections.js';

export type NaturalOptions={dialogue?:DialogueContext;requestedAt?:number;intake?:string};
const result=(text:string,target:string,operations:VelEdit[]):Segment<VelEdit>=>({text,target,kind:'edit',operations,evidence:'rule'});
const pending=(text:string,target:string,reason:string):Segment<VelEdit>=>({text,target,kind:'clarify',operations:[],reason,evidence:'rule',issue:'missing_value'});
const names=(item:any):string[]=>[item.name,item.company,item.jobTitle,item.degree,item.institution,item.language].filter(Boolean);
const collectionLabels={courses:'cursos',experiences:'experiências',education:'formações',languages:'idiomas',skills:'habilidades'} as const;
const itemLabel={courses:'curso',experiences:'experiência',education:'formação',languages:'idioma',skills:'habilidade'} as const;
const referenceText=(text:string)=>normalize(text).replace(/^[“"]|[”"]$/g,'').replace(/\b(?:experiencia|formacao|curso|idioma|habilidade)\b/g,'').trim().replace(/^(?:(?:a|o|da|do|de)\s+)+/,'');
/** Exact existing names win; separators inside quoted names remain literal. */
export function referenceList(text:string,exact:(value:string)=>boolean):string[]{
  const literal=text.trim().replace(/^[“"]|[”"]$/g,'');
  const refs:string[]=[];let start=0,quote='';
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quote){if(c===quote&&text[i-1]!=='\\')quote='';continue;}
    if(c==='"'||c==='“'){quote=c==='“'?'”':c;continue;}
    const separator=text.slice(i).match(/^(?:[,;]\s*|\s+e\s+)/iu);
    if(separator){refs.push(text.slice(start,i).trim().replace(/^[“"]|[”"]$/g,''));i+=separator[0].length-1;start=i+1;}
  }
  if(quote)return [];
  if(exact(literal))return [literal];
  refs.push(text.slice(start).trim().replace(/^[“"]|[”"]$/g,''));return refs.every(Boolean)?refs:[];
}
export function contactCopy(text:string):{source:'phone'|'whatsappPhone';target:'phone'|'whatsappPhone'}|undefined{
  const n=normalize(text);
  const copy=n.match(/^(?:copie|copiar|use|coloque) (?:o )?(?:mesmo )?(telefone|whatsapp|zap)(?: (?:para|no|como)| (?:do|de)) (?:o )?(telefone|whatsapp|zap)$/);
  const same=n.match(/^(?:meu )?(whatsapp|zap|telefone) (?:e|deve ser|fica) (?:o )?mesmo (?:do|que o) (telefone|whatsapp|zap)$/);
  if(!copy&&!same)return;
  const from=copy?.[1]||same![2],to=copy?.[2]||same![1];return {source:from==='telefone'?'phone':'whatsappPhone',target:to==='telefone'?'phone':'whatsappPhone'};
}
function matchesReference(items:Array<{id:string}>,reference:string){const literal=normalize(reference).replace(/^[“"]|[”"]$/g,''),ref=referenceText(reference);const exact=items.filter(item=>item.id===reference||names(item).some(value=>normalize(value)===literal));return exact.length?exact:items.filter(item=>names(item).some(value=>normalize(value)===ref));}
export function itemChoiceLabel(item:any,index:number){const period=[item.startDate||item.completionDate,item.endDate].filter(Boolean).join(' – ');return `${index+1}. ${[...names(item),period].filter(Boolean).join(' · ')}`;}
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
  const found=items.filter(item=>normalize(item.id)===ref||names(item).some(value=>normalize(value)===ref));
  return found.length===1?found[0].id:undefined;
}
function choose(text:string,collection:'experiences'|'education'|'courses',resume:ResumeData,reference:string):Segment<VelEdit> {
  const matched=matchesReference(resume[collection],reference),items=matched.length?matched:resume[collection];
  const s=pending(text,collection,items.length?`Encontrei ${items.length} ${collectionLabels[collection]}. Qual delas deseja alterar?`:'Não há item nessa seção. Adicione um primeiro.');s.issue='ambiguous_target';
  s.choices=items.map((item,index)=>({id:item.id,label:itemChoiceLabel(item,index),message:item.id}));
  if(items.length)s.pending={message:text,target:collection,operations:[],slot:'target',targetIds:items.map(x=>x.id),options:[reference]};
  return s;
}
/** Omitted sections require a current focus or existing literal references; ties ask. */
function implicitCollection(text:string,resume:ResumeData,options:NaturalOptions):Segment<VelEdit>|undefined{
  const filtering=text.match(/^(?:apague|remova|retire|exclua)\s+(?:todos|todas|tudo)(?:,)?\s+(?:menos|exceto|salvo|mas mantenha)\s+(.+)$/iu);
  const keeping=text.match(/^(?:mantenha|deixe)\s+(?:apenas|somente|só)\s+(.+)$/iu);
  const replacing=text.match(/^(?:substitua|substituir|troque)\s+(.+?)\s+(?:por|pelo|pela)\s+(.+)$/iu);
  const clearing=/^(?:apague|remova|retire|exclua)\s+tod[oa]s$/iu.test(text);
  if(!filtering&&!keeping&&!replacing&&!clearing)return;
  if(keeping&&/^(?:(?:o|a|os|as) )?(?:curso|cursos|experiência|experiências|formação|formações|idioma|idiomas|habilidade|habilidades)\b/iu.test(keeping[1]))return;
  if(replacing&&/^(?:o |a )?(?:curso|experiência|formação|idioma|habilidade)\b/iu.test(replacing[1]))return;
  // Named languages retain the existing explicit proficiency dialogue.
  if(replacing&&/^(?:ingl[eê]s|espanhol|franc[eê]s|alem[aã]o|portugu[eê]s|italiano|japon[eê]s|mandarim|libras|[aá]rabe)$/iu.test(replacing[1]))return;
  const reference=filtering?.[1]||keeping?.[1]||replacing?.[1];
  const keys=Object.keys(collectionLabels) as VelClearCollection[];
  const contains=(key:VelClearCollection)=>key==='skills'?resume.skills.some(value=>normalize(value)===referenceText(reference!)):matchesReference(resume[key],reference!).length>0;
  let candidates=reference?keys.filter(contains):keys.filter(key=>resume[key].length>0);
  const last=[...new Set((options.dialogue?.lastTargets||[]).map(target=>target.split('.')[0]))];
  const selected=keys.filter(key=>options.dialogue?.selected?.[key]&&key!=='skills'&&resume[key].some(item=>item.id===options.dialogue!.selected![key]));
  const focus=options.dialogue?.focus||(last.length===1&&keys.includes(last[0] as VelClearCollection)?last[0] as VelClearCollection:selected.length===1?selected[0]:undefined);
  if(focus&&(!reference||candidates.includes(focus)))candidates=[focus];
  else if(!candidates.length&&focus)candidates=[focus];
  if(!candidates.length)candidates=keys;
  const canonical=(key:VelClearCollection)=>filtering?`Apague todos os ${collectionLabels[key]} menos ${reference}`:keeping?`Mantenha só ${collectionLabels[key]} ${reference}`:replacing?`Substitua ${itemLabel[key]} ${reference} por ${replacing[2]}`:`Apague todos os ${collectionLabels[key]}`;
  if(candidates.length===1){const key=candidates[0];return clearing?result(text,key,[{op:'collection_clear',collection:key}]):interpretNatural(canonical(key),resume,options);}
  const s=pending(text,'collections','Você está falando de qual seção?');s.issue='ambiguous_target';
  s.choices=candidates.map(key=>({id:key,label:collectionLabels[key][0].toUpperCase()+collectionLabels[key].slice(1),message:collectionLabels[key]}));
  s.pending={message:text,target:'collections',slot:'collection',operations:[],targetIds:candidates,options:candidates.map(canonical)};
  return s;
}
/** Explicit collection/subfield rules. They never infer metadata for a new item. */
export function interpretNatural(text:string,resume:ResumeData,options:NaturalOptions={}):Segment<VelEdit>|undefined {
  const removing=normalize(text).match(/^(?:remova|remover|retire|retirar|tire|tirar|apague|apagar|exclua|excluir|limpe|limpar) (.+)$/);
  const clearing=removing&&clearCollectionTargets(removing[1]);
  if(clearing)return result(text,clearing[0],clearing.map(collection=>({op:'collection_clear',collection})));
  const maritalValues='(?:solteir[oa]|casad[oa]|divorciad[oa]|vi[uú]v[oa])';
  const maritalAssertion=text.match(new RegExp(`^(?:eu )?(?:sou|estou)\\s+(${maritalValues})$`,'iu'));
  const marital=text.match(new RegExp(`^(?:troque|trocar|troca|mude|mudar|muda|altere|alterar|atualize|atualizar)\\s+(?:(?:(?:o |meu |o meu |a |minha |a minha )?(?:estado civil|status(?: civil| de relacionamento)?|situa[cç][aã]o (?:conjugal|de relacionamento)))\\s+)?(?:de\\s+(${maritalValues})\\s+)?(?:para|pra|por)\\s+(${maritalValues})$`,'iu'));
  if(marital||maritalAssertion){const values:Record<string,string>={solteiro:'Solteiro(a)',solteira:'Solteiro(a)',casado:'Casado(a)',casada:'Casado(a)',divorciado:'Divorciado(a)',divorciada:'Divorciado(a)',viuvo:'Viúvo(a)',viuva:'Viúvo(a)'};return result(text,'maritalStatus',[{op:'set',field:'maritalStatus',value:values[normalize(marital?.[2]||maritalAssertion![1])]}]);}
  const ageAssertion=text.match(/^(?:eu )?estou com\s+(.+?)(?:\s+de idade)?$/iu);
  const ageChange=text.match(/^(?:mude|troque|altere|atualize)\s+(?:(?:a |minha |a minha )?idade)\s+de\s+(.+?)\s+(?:para|pra|por)\s+(.+)$/iu);
  if((ageAssertion&&/\s+anos?(?: de idade)?$/iu.test(text))||ageChange){
    const age=parseVelAge(ageChange?.[2]||ageAssertion![1]);
    if(!age||(ageChange&&!parseVelAge(ageChange[1])))return {...pending(text,'age','Informe uma idade inteira entre 14 e 99 anos.'),issue:'invalid_value'};
    return result(text,'age',[{op:'set',field:'age',value:age}]);
  }
  const removeSkill='(?:remova|remover|retire|retirar|tire|tirar|apague|apagar|exclua|excluir)';
  const skillLabel='(?:habilidades?|compet[eê]ncias?|aptid(?:ão|ao|ões|oes))(?: e compet[eê]ncias?)?';
  const skillAddition=text.match(new RegExp(`^(?:adicione|adicionar|inclua|incluir|coloque|colocar|insira|inserir)\\s+(?:(?:a|as|minha|minhas)\\s+)?${skillLabel}\\s+(.+)$`,'iu'));
  if(skillAddition&&!/^(?:para|pra|que|baseadas?|adequadas?|relacionadas?|compativeis|do cargo|de acordo|com base|com foco)\b/.test(normalize(skillAddition[1]))){const add=referenceList(skillAddition[1],()=>false);return add.length?result(text,'skills',[{op:'skills',add,remove:[]}]):pending(text,'skills','Informe as habilidades que deseja adicionar.');}
  const skillRemoval=text.match(new RegExp(`^${removeSkill}\\s+(?:(?:a |as |minha |minhas |a minha |as minhas )?${skillLabel})\\s+(.+)$`,'iu'))
    ||text.match(new RegExp(`^${removeSkill}\\s+(.+?)\\s+(?:das?|nas?|do campo|da se[cç][aã]o)\\s+(?:minhas?\\s+)?${skillLabel}$`,'iu'));
  if(skillRemoval&&!/^(?:menos|exceto|salvo|mas mantenha)\b/iu.test(skillRemoval[1])){
    const refs=referenceList(skillRemoval[1],value=>resume.skills.some(s=>normalize(s)===normalize(value)));
    const removed:string[]=[];
    for(const ref of refs){const found=resume.skills.filter(s=>normalize(s)===normalize(ref));if(found.length!==1)return pending(text,'skills','Não encontrei uma única habilidade com esse nome. Confira qual deseja remover.');removed.push(found[0]);}
    return removed.length?result(text,'skills',removed.length<=15?[{op:'skills',remove:removed,add:[]}]:[{op:'collection_filter',collection:'skills',keep:resume.skills.filter(s=>!removed.includes(s)).map(normalize)}]):pending(text,'skills','Qual habilidade deseja remover?');
  }
  // A merged transcription has insufficient evidence for automatic removal.
  if(/^(?:emovabilidade|removabilidade)\s+\S/iu.test(text)){
    const value=text.replace(/^\S+\s+/u,'').trim(),s=pending(text,'skills',`Você quer remover ${value} das habilidades?`);
    s.choices=[{id:'remove',label:'Remover habilidade',message:`Remova a habilidade ${value}`},{id:'cancel',label:'Manter como está',message:'Esquece'}];return s;
  }
  const n=normalize(text);
  const implicitSection=implicitCollection(text,resume,options);if(implicitSection)return implicitSection;
  const narrativeOperations=(fields:Partial<Record<'company'|'jobTitle'|'startDate'|'endDate',string>>):VelEdit[]=>{
    const selected=resume.experiences.find(item=>item.id===options.dialogue?.selected?.experiences);
    if(options.intake==='experiences'&&selected&&!selected.company&&!selected.jobTitle&&!selected.description)return [{op:'experience_update',id:selected.id,changes:fields}];
    return [{op:'experience_add',fields}];
  };
  const negativeException=text.match(/^n[aã]o\s+(?:apague|remova|exclua)\s+(?:meus |os )?cursos,\s*(?:só|somente)\s+(?:o )?(?:de )?(.+)$/iu);
  if(negativeException){const id=referencedId(resume.courses,negativeException[1]);return id?result(text,'courses',[{op:'remove',collection:'courses',id}]):choose(text,'courses',resume,negativeException[1]);}
  const addingExperience=text.match(/^(?:adicione|adicionar|inclua|incluir)\s+(?:uma |nova |a )?experiência\s+(?:na|no|em)\s+(.+?)(?:\s+como\s+(.+))?$/iu);
  if(addingExperience){
    const company=addingExperience[1].trim(),jobTitle=addingExperience[2]?.trim();
    if(jobTitle)return result(text,'experiences',[{op:'experience_add',fields:{company,jobTitle}}]);
    const s=pending(text,'experiences','Qual cargo você exerceu nessa empresa?');
    s.pending={message:text,target:'experiences',slot:'jobTitle',operations:[{op:'experience_add',fields:{company}}]};return s;
  }
  const language=text.match(/^(?:meu |minha )?(ingl[eê]s|espanhol|franc[eê]s|alem[aã]o|portugu[eê]s)\s+[eé]\s+(b[aá]sico|intermedi[aá]rio|avan[cç]ado|fluente)$/iu);
  if(language){const names:Record<string,string>={ingles:'Inglês',espanhol:'Espanhol',frances:'Francês',alemao:'Alemão',portugues:'Português'},levels:Record<string,'Básico'|'Intermediário'|'Avançado'|'Fluente'>={basico:'Básico',intermediario:'Intermediário',avancado:'Avançado',fluente:'Fluente'};return result(text,'languages',[{op:'language',language:names[normalize(language[1])],level:levels[normalize(language[2])]}]);}
  const sharedLevel=text.match(/^(?:mude|troque|altere|atualize|ajuste|defina)\s+(?:(?:os |meus |os meus )?(?:idiomas )?)?(.+?)\s+(?:para|pra|como)\s+(?:o )?(?:n[ií]vel )?(b[aá]sico|intermedi[aá]rio|avan[cç]ado|fluente)$/iu);
  if(sharedLevel&&/\s+e\s+|[,;]/.test(sharedLevel[1])){
    const refs=referenceList(sharedLevel[1],value=>resume.languages.some(item=>normalize(item.language)===normalize(value)));
    if(refs.length>=2&&refs.every(ref=>/^(?:ingl[eê]s|espanhol|franc[eê]s|alem[aã]o|portugu[eê]s|italiano|japon[eê]s|mandarim|libras|[aá]rabe)$/iu.test(ref))){
      const operations:VelEdit[]=[],levels:Record<string,'Básico'|'Intermediário'|'Avançado'|'Fluente'>={basico:'Básico',intermediario:'Intermediário',avancado:'Avançado',fluente:'Fluente'};
      for(const ref of refs){const matches=resume.languages.filter(item=>normalize(item.language)===normalize(ref));if(matches.length!==1)return {...pending(text,'languages','Um idioma não foi encontrado ou é ambíguo. Nenhum nível foi alterado.'),issue:'ambiguous_target'};operations.push({op:'language',language:matches[0].language,level:levels[normalize(sharedLevel[2])]});}
      return {...result(text,'languages',operations),subfield:'languages.proficiency'};
    }
  }
  const languageLevel=text.match(/^(?:mude|troque|altere|atualize|ajuste|defina)\s+(?:(?:o |a |meu |minha |o meu |a minha )?(?:(?:n[ií]vel|profici[eê]ncia) (?:do|de) (?:meu )?)?(?:idioma )?)(ingl[eê]s|espanhol|franc[eê]s|alem[aã]o|portugu[eê]s|italiano|japon[eê]s|mandarim|libras|[aá]rabe)\s+(?:para|pra|por|como|em)\s+(?:o )?(?:n[ií]vel )?(b[aá]sico|intermedi[aá]rio|avan[cç]ado|fluente)$/iu)
    ||text.match(/^(?:o |a |meu |minha |o meu |a minha )?(?:n[ií]vel|profici[eê]ncia) (?:do|de) (?:meu )?(ingl[eê]s|espanhol|franc[eê]s|alem[aã]o|portugu[eê]s|italiano|japon[eê]s|mandarim|libras|[aá]rabe)\s+[eé]\s+(?:o )?(?:n[ií]vel )?(b[aá]sico|intermedi[aá]rio|avan[cç]ado|fluente)$/iu);
  if(languageLevel){
    const matches=resume.languages.filter(item=>normalize(item.language)===normalize(languageLevel[1]));
    if(matches.length!==1)return {...pending(text,'languages',matches.length?'Encontrei mais de um item desse idioma. Escolha qual deseja alterar.':'Esse idioma não está no currículo. Informe se deseja adicioná-lo.'),issue:'ambiguous_target'};
    const levels:Record<string,'Básico'|'Intermediário'|'Avançado'|'Fluente'>={basico:'Básico',intermediario:'Intermediário',avancado:'Avançado',fluente:'Fluente'};
    return {...result(text,'languages',[{op:'language',language:matches[0].language,level:levels[normalize(languageLevel[2])]}]),subfield:'languages.proficiency'};
  }
  const copy=contactCopy(text);
  if(copy){const value=resume.personalInfo[copy.source];return value?result(text,copy.target,[{op:'set',field:copy.target,value}]):pending(text,copy.target,'O número de origem está vazio. Informe o telefone completo com DDD.');}
  const skillReplace=text.match(/^(?:substitua|troque)\s+(?:a )?habilidade\s+(.+?)\s+por\s+(.+)$/iu);
  if(skillReplace){const existing=resume.skills.filter(skill=>normalize(skill)===referenceText(skillReplace[1]));return existing.length===1?result(text,'skills',[{op:'skills',remove:existing,add:[skillReplace[2].trim()]}]):pending(text,'skills','Não encontrei uma única habilidade com esse nome. Nenhuma alteração foi feita.');}
  const filtering=text.match(/^(?:apague|remova|retire|exclua)\s+(?:tod[oa]s?\s+)?(?:(?:os?|as?|meus|minhas|os meus|as minhas)\s+)?(cursos(?: complementares)?|experiências|formações|idiomas|habilidades)(?:,)?\s+(?:exceto|menos|salvo|mas mantenha)\s+(.+)$/iu)
    ||text.match(/^(?:mantenha|manter|deixe)\s+(?:apenas|somente|só)\s+(?:os?\s+|as?\s+)?(cursos?(?: complementares)?|experiências?|formações|formação|idiomas?|habilidades?)\s+(.+)$/iu);
  if(filtering){
    const key:Record<string,VelClearCollection>={curso:'courses',cursos:'courses','cursos complementares':'courses',experiencia:'experiences',experiencias:'experiences',formacao:'education',formacoes:'education',idioma:'languages',idiomas:'languages',habilidade:'skills',habilidades:'skills'},collection=key[normalize(filtering[1])];
    const refs=referenceList(filtering[2],value=>collection==='skills'?resume.skills.some(s=>normalize(s)===normalize(value)):matchesReference(resume[collection],value).length>0),keep:string[]=[];
    if(!refs.length)return pending(text,collection,'Informe os itens que deseja manter, com aspas completas quando necessário.');
    for(const ref of refs){if(collection==='skills'){const matches=resume.skills.filter(s=>normalize(s)===normalize(ref));if(matches.length!==1)return pending(text,collection,'Uma habilidade não foi encontrada ou é ambígua.');keep.push(normalize(matches[0]));}
      else{const id=referencedId(resume[collection],ref);if(!id)return pending(text,collection,'Um item não foi encontrado ou é ambíguo. Nenhum item foi apagado.');keep.push(id);}}
    return result(text,collection,[{op:'collection_filter',collection,keep}]);
  }
  const removeItems=text.match(new RegExp(`^${removeSkill}\\s+(?:(?:o|a|os|as|meu|minha|meus|minhas|o meu|a minha|os meus|as minhas)\\s+)?(cursos(?: complementares)?|experiências|formações|idiomas?)\\s+(.+)$`,'iu'));
  if(removeItems){
    const keys:Record<string,'courses'|'experiences'|'education'|'languages'>={cursos:'courses','cursos complementares':'courses',experiencias:'experiences',formacoes:'education',idioma:'languages',idiomas:'languages'},collection=keys[normalize(removeItems[1])];
    const refs=referenceList(removeItems[2],value=>matchesReference(resume[collection],value).length>0),ids:string[]=[];
    if(!refs.length)return pending(text,collection,'Informe os itens que deseja remover, com aspas completas quando necessário.');
    for(const ref of refs){const matches=matchesReference(resume[collection],ref);if(matches.length!==1)return {...pending(text,collection,'Um item não foi encontrado ou é ambíguo. Nenhum item desse grupo foi removido.'),issue:'ambiguous_target'};ids.push(matches[0].id);}
    return result(text,collection,[{op:'collection_filter',collection,keep:resume[collection].filter(item=>!ids.includes(item.id)).map(item=>item.id)}]);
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
  const sub=text.match(/^(?:mude|mudar|altere|alterar|troque|trocar|atualize|atualizar|coloque|colocar|corrija|corrigir)\s+(?:o |a |meu |minha )?(nome|título|curso|ano|data|conclusão|instituição|empresa|cargo|local|descrição|início|fim|grau)\s+(?:do|da)\s+(.+?)\s+(?:para|pra|como|em)\s+(.+)$/iu);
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
  const directRemove=text.match(/^(?:apague|remova|retire|exclua)\s+(?:o |a |meu |minha )?(curso|experiência|formação)\s+(.+)$/iu);
  if(directRemove){const collection=normalize(directRemove[1])==='curso'?'courses':normalize(directRemove[1])==='experiencia'?'experiences':'education',id=referencedId(resume[collection],directRemove[2],options.dialogue?.selected?.[collection]);return id?result(text,collection,[{op:'remove',collection,id}]):choose(text,collection,resume,`${directRemove[1]} ${directRemove[2]}`);}
  const implicit=text.match(/^(?:apague|remova|retire|exclua)\s+(esse|essa|este|esta)\s+(curso|experiência|formação)$/iu);
  if(implicit){const collection=normalize(implicit[2])==='curso'?'courses':normalize(implicit[2])==='experiencia'?'experiences':'education',id=referencedId(resume[collection],implicit[1],options.dialogue?.selected?.[collection]);return id?result(text,collection,[{op:'remove',collection,id}]):choose(text,collection,resume,implicit[1]+' '+implicit[2]);}
  const datedNarrative=text.match(/^(?:eu )?(?:trabalhei|atuei)\s+(?:na|no|em)\s+(.+?)\s+de\s+([a-zçãé]+\s+(?:de\s+)?\d{4})\s+at[eé]\s+([a-zçãé]+\s+(?:de\s+)?\d{4})\s+como\s+(.+)$/iu);
  if(datedNarrative){const operations:VelEdit[]=[{op:'experience_add',fields:{company:datedNarrative[1],jobTitle:datedNarrative[4],startDate:datedNarrative[2].replace(/\s+de\s+/iu,' '),endDate:datedNarrative[3].replace(/\s+de\s+/iu,' ')}}];if(options.intake==='experiences')return result(text,'experiences',narrativeOperations((operations[0] as Extract<VelEdit,{op:'experience_add'}>).fields));const s=pending(text,'experiences','Quer adicionar esse relato como uma experiência profissional?');s.choices=[{id:'yes',label:'Adicionar experiência',message:'sim'},{id:'no',label:'Cancelar',message:'esquece'}];s.pending={message:text,target:'experiences',slot:'confirm',operations};return s;}
  const narrative=text.match(/^(?:eu )?(?:trabalhei|atuei)\s+(?:na|no|em)\s+(.+?)\s+(?:como|no cargo de)\s+(.+?)(?:\s+de\s+(\d{4})\s+a\s+(\d{4}))?$/iu);
  if(narrative){const operations:VelEdit[]=[{op:'experience_add',fields:{company:narrative[1],jobTitle:narrative[2],...(narrative[3]?{startDate:narrative[3],endDate:narrative[4]}:{})}}];
    if(options.intake==='experiences')return result(text,'experiences',narrativeOperations((operations[0] as Extract<VelEdit,{op:'experience_add'}>).fields));
    const s=pending(text,'experiences','Quer adicionar esse relato como uma experiência profissional?');s.choices=[{id:'yes',label:'Adicionar experiência',message:'sim'},{id:'no',label:'Cancelar',message:'esquece'}];s.pending={message:text,target:'experiences',slot:'confirm',operations};return s;}
}
