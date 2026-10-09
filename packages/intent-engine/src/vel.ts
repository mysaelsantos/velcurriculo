import catalog from '../catalog.json';
import type { ResumeData } from '../../../types.js';
import { sanitizeVelEdits, type VelEdit, type VelOpenStep } from '../../../shared/velChatEdits.js';
import { parseVelAge } from '../../../shared/velAge.js';
import { validateOperationValues, validateEditGroup } from './execution.js';
import { readAssignment, semanticQuery, blockedSemanticMessage, pendingField } from './semantic.js';
import { clearCollectionTargets } from './collections.js';
import { normalize, rank, type Descriptor, type Embed, type InterpretRequest, type InterpretResult, type Segment, type SemanticBank } from './index.js';

export const VEL_CATALOG_VERSION = catalog.version;
/** Transport-only copy. Never save this snapshot back into ResumeData. */
export function contextForIntentApi(resume: ResumeData): ResumeData { return {...resume,personalInfo:{...resume.personalInfo,profilePicture:''}}; }
export const velCatalog = catalog.fields as Descriptor[];
export const velEditableFields: Descriptor[] = [...velCatalog, ...Object.entries(catalog.subfields).map(([id,field]) => {
  const parent = velCatalog.find(d => d.id === id.split('.')[0])!;
  return { ...parent,id,aliases:field.aliases,limit:field.limit,extractor:'referencedField',validator:'existingTarget',examples:[`Atualize ${field.aliases[0]} do item indicado`],negatives:[`Como preencher ${field.aliases[0]}?`] };
})];
const action = '(?:coloque|colocar|altere|alterar|mude|muda|mudar|troque|troca|trocar|atualize|atualiza|atualizar|defina|definir|preencha|preencher|ajuste|ajustar|registre|registrar|adicione|adicionar|inclua|incluir|corrija|corrigir|bote|bota)';
const remove = '(?:remova|remove|remover|retire|retirar|tire|tira|tirar|exclua|exclui|excluir|apague|apaga|apagar|limpe|limpa|limpar)';
export const velColors: Record<string,string> = { azul:'#0078e8','azul escuro':'#002e9e',verde:'#065f46','verde claro':'#22c55e',roxo:'#7c3aed',rosa:'#db2777',cinza:'#374151',vermelho:'#dc2626',laranja:'#f97316',preto:'#0f1729' };
const trimRequest = (s: string) => s.trim().replace(/^(?:por favor[, ]*|(?:eu )?(?:quero|queria|preciso|gostaria de) |(?:(?:voce|você) )?pode )/i, '').replace(/(?:[, ]+por favor)?[.!?…]*$/u, '').trim();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Normalization is used only for matching; values are sliced from the original message. */
function folded(raw: string) {
  let text = ''; const offsets: number[] = []; let offset = 0;
  for (const char of raw) {
    const part = char.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    for (const c of part) { text += c; offsets.push(offset); }
    offset += char.length;
  }
  offsets.push(raw.length);
  return { text, value: (start: number, end: number) => raw.slice(offsets[start], offsets[end]).trim() };
}
function capture(raw: string, re: RegExp): string | null {
  const f = folded(raw), m = f.text.match(re);
  if (!m) return null;
  const start = m[0].lastIndexOf(m[1]) + (m.index || 0);
  return f.value(start, start + m[1].length);
}
function fieldFromText(text: string): Descriptor | undefined {
  const n = normalize(text);
  // Subfield aliases belong to their parent descriptor for extraction and card routing.
  // Ignoring them leaves explicit fields such as "template" open to unrelated semantic candidates.
  return velEditableFields.flatMap(field => {
    const d = velCatalog.find(parent => parent.id === field.id.split('.')[0])!;
    return field.aliases.map(a => ({ d, a: normalize(a) }));
  })
    .sort((a, b) => b.a.length - a.a.length).find(({ a }) => new RegExp(`(?:^|\\W)${escape(a)}(?:$|\\W)`).test(n))?.d;
}
function segment(text: string, kind: Segment<VelEdit>['kind'], target?: string, operations: VelEdit[] = [], reason?: string): Segment<VelEdit> {
  return { text, kind, target, operations, evidence: 'rule', ...(reason ? { reason } : {}) };
}
const clarify = (text: string, target?: string, reason = 'Informe um valor válido ou use o card correspondente.') => segment(text, 'clarify', target, [], reason);
const edit = (text: string, target: string, operations: VelEdit[]) => {
  const invalid = operations.map(validateOperationValues).find(Boolean);
  if (invalid) return clarify(text, target, invalid);
  const clean = sanitizeVelEdits(operations);
  return clean.length === operations.length ? segment(text, 'edit', target, clean) : clarify(text, target);
};
function textValue(d: Descriptor, raw: string, value: string): Segment<VelEdit> {
  value = value.trim().replace(/^(["“])(.*)["”]$/s, '$2');
  if (d.id === 'age') {
    const age = parseVelAge(value);
    return age ? edit(raw, d.id, [{ op: 'set', field: 'age', value: age }]) : clarify(raw, d.id, 'Informe uma idade inteira entre 14 e 99 anos.');
  }
  if (d.id === 'cnh') { const category = normalize(value).replace(/^categoria /, ''); value = /^a\s*(?:e|\+)\s*b$/.test(category) ? 'A+B' : category.toUpperCase(); }
  if (!value || value.length > d.limit) return clarify(raw, d.id, `Informe um valor com até ${d.limit} caracteres.`);
  if (d.validator === 'phone' && (!/^[\d\s()+.-]+$/.test(value) || !/^(?:\d{10,11}|55\d{10,11})$/.test(value.replace(/\D/g, '')))) return clarify(raw, d.id, 'Informe o telefone completo com DDD.');
  if (d.id === 'linkedin') { try { const u = new URL(value); if (u.protocol !== 'https:' || !/^(?:www\.)?linkedin\.com$/.test(u.hostname) || !u.pathname.startsWith('/in/')) return clarify(raw, d.id); } catch { return clarify(raw, d.id); } }
  if (d.id === 'maritalStatus') {
    const key = normalize(value);
    const options: Record<string, string> = { solteiro: 'Solteiro(a)', solteira: 'Solteiro(a)', casado: 'Casado(a)', casada: 'Casado(a)', divorciado: 'Divorciado(a)', divorciada: 'Divorciado(a)', viuvo: 'Viúvo(a)', viuva: 'Viúvo(a)' };
    value = options[key] || value;
  }
  return edit(raw, d.id, [{ op: 'set', field: d.id as 'name', value }]);
}
const LANGUAGE_NAMES: Record<string, string> = { ingles: 'Inglês', espanhol: 'Espanhol', portugues: 'Português', frances: 'Francês', alemao: 'Alemão', italiano: 'Italiano', japones: 'Japonês', mandarim: 'Mandarim', libras: 'Libras', arabe: 'Árabe' };
function languageSpec(value: string) {
  const n = normalize(value).replace(/^(?:o |a |idioma )/, '');
  const m = n.match(/^(ingles|espanhol|portugues|frances|alemao|italiano|japones|mandarim|libras|arabe)(?: (?:nivel )?(basico|avancado|fluente|intermediario))?$/);
  if (!m || m[2] === 'intermediario') return null;
  const levels = { basico: 'Básico', avancado: 'Avançado', fluente: 'Fluente' } as const;
  return { language: LANGUAGE_NAMES[m[1]], ...(m[2] ? { level: levels[m[2] as keyof typeof levels] } : {}) };
}
function descriptorValue(d:Descriptor,raw:string,value:string,field:string,resume:ResumeData):Segment<VelEdit> {
  if(['text','email','phone','age','enum','url'].includes(d.extractor))return textValue(d,raw,value);
  const n=normalize(value);
  if(d.id==='style') {
    const color=n.replace(/^(?:a )?cor /,'');
    if(velColors[color] || /^#[0-9a-f]{6}$/.test(color))return edit(raw,'style',[{op:'style',color:velColors[color] || color}]);
    const template=n.replace(/^(?:o )?modelo /,'');
    const templates:Record<string,'classic'|'modern'|'minimalist'>={classico:'classic',moderno:'modern',minimalista:'minimalist'};
    if(templates[template])return edit(raw,'style',[{op:'style',template:templates[template]}]);
  }
  if(d.id==='languages') { const spec=languageSpec(value);return spec?edit(raw,d.id,[{op:'language',...spec}]):clarify(raw,d.id,'Informe idioma e nível Básico, Avançado ou Fluente.'); }
  if(d.id==='skills')return edit(raw,d.id,[{op:'skills',add:value.split(/[,;]/).map(v=>v.trim()).filter(Boolean),remove:[]}]);
  if(d.id==='courses')return edit(raw,d.id,[{op:'course_add',name:value,institution:'',year:''}]);
  if(d.id==='photo' && /^(?:sem (?:foto|imagem)|remova|remover|retire|retirar)$/.test(n))return edit(raw,d.id,[{op:'photo_remove'}]);
  if(d.id==='qr') {
    const platform=normalize(field).match(/\b(github|instagram|behance|facebook|youtube|tiktok)\b/)?.[1];
    if(platform) {
      const matches=resume.qrLinks?.filter(link=>link.platform===platform)||[];
      if(matches.length>1)return clarify(raw,d.id,'Escolha um único QR no card.');
      return edit(raw,d.id,[{op:'qr_link',platform,url:value,...(matches[0]?{id:matches[0].id}:{})}]);
    }
  }
  return segment(raw,'open',d.id,[],'Complete os dados no card correspondente.');
}
function findTarget(items: Array<{ id: string }>, reference: string, names: (item: any) => string[]) {
  const n = normalize(reference).replace(/^(?:a |o |da |do )/, '');
  if (/^(?:primeira|primeiro)$/.test(n)) return items[0]?.id;
  if (/^(?:ultima|ultimo)$/.test(n)) return items.at(-1)?.id;
  const ordinal = n.match(/^(segunda|segundo|terceira|terceiro|\d+)$/);
  if (ordinal) return items[ordinal[1].startsWith('seg') ? 1 : ordinal[1].startsWith('ter') ? 2 : Number(ordinal[1]) - 1]?.id;
  const matches = items.filter(i => i.id === reference || names(i).some(name => normalize(name) === n));
  return matches.length === 1 ? matches[0].id : undefined;
}
export function resolveDescriptionTarget(text: string, resume: ResumeData, currentIndex: number): string | undefined {
  const t=normalize(text);
  const ordinal=t.match(/\b(primeira|segunda|terceira|ultima) experiencia\b/) || t.match(/\bexperiencia (primeira|segunda|terceira|ultima)\b/);
  if(ordinal) return findTarget(resume.experiences,ordinal[1],item=>[item.company,item.jobTitle]);
  const company=text.match(/\b(?:da empresa|na empresa|experiência (?:na|da)) (.+?)[.!?]*$/iu);
  if(company) return findTarget(resume.experiences,company[1],item=>[item.company]);
  return resume.experiences[currentIndex]?.id;
}
export function interpretVelSegment(raw: string, resume: ResumeData): Segment<VelEdit> {
  const source = trimRequest(raw), t = normalize(source);
  // Questions, third parties and negated commands are not assertions about the owner.
  if (new RegExp(`^(?:nao (?:${action}|${remove})\\b|nunca |se |caso )`).test(t)) return segment(raw, 'ignore', fieldFromText(t)?.id);
  if (/^(?:como|qual|quais|quanto|quando|onde|por que|sera|devo|preciso informar|e obrigatorio|a foto e|\d+ e uma)\b/.test(t)) return segment(raw, 'conversation');
  if (/^(?:meu irmao|minha irma|meu pai|minha mae|meu amigo|minha amiga|a empresa)\b/.test(t)) return segment(raw, 'conversation');
  const generate = t.match(/^(?:escreva|escrever|gere|gerar|melhore|melhorar|reescreva|reescrever|revise|revisar|adapte|adaptar)(?: o| meu| a| minha)? (resumo|descricao)(?:\b.*)$/);
  if (generate) return segment(raw, 'generate', generate[1] === 'resumo' ? 'summary' : 'experiences');
  if (/^(?:sugira|sugerir) habilidades/.test(t)) return segment(raw, 'conversation');
  const color = t.match(new RegExp(`^${action} (?:a )?cor(?: do (?:meu )?curriculo)? (?:para |pra |como |em |de )?(#[0-9a-f]{6}|azul escuro|verde claro|azul|verde|roxo|rosa|cinza|vermelho|laranja|preto)$`));
  if (color) return edit(raw,'style',[{op:'style',color:velColors[color[1]] || color[1]}]);
  const template=t.match(/^(?:(?:mude|troque|use|coloque) (?:o )?)?modelo(?: do (?:meu )?curriculo)? (?:para |pra |como |em )?(classico|moderno|minimalista)$/);
  if(template) return edit(raw,'style',[{op:'style',template:({classico:'classic',moderno:'modern',minimalista:'minimalist'} as const)[template[1] as 'classico']}]);
  if (/^(?:eu )?nao (?:tenho|possuo) (?:cnh|habilitacao|carteira de motorista)$/.test(t)) return edit(raw, 'cnh', [{ op: 'set', field: 'cnh', value: 'Não possuo' }]);
  let v = capture(source, /^(?:eu )?tenho (.+)$/);
  if (v && / anos?$/.test(normalize(v))) return textValue(velCatalog.find(d => d.id === 'age')!, raw, v);
  v = capture(source, /^(?:eu )?tenho (?:cnh|habilitacao)(?: categoria)? (.+)$/);
  if (v) return textValue(velCatalog.find(d => d.id === 'cnh')!, raw, v);
  v = capture(source, /^(?:me chamo|meu nome e) (.+)$/);
  if (v) return textValue(velCatalog.find(d => d.id === 'name')!, raw, v);
  for (const d of velCatalog.filter(d => ['text', 'email', 'phone', 'age', 'enum', 'url'].includes(d.extractor))) {
    const aliases = d.aliases.map(a => escape(normalize(a))).sort((a,b) => b.length-a.length).join('|');
    const value = capture(source, new RegExp(`^(?:${action} (?:(?:o|a|meu|minha|o meu|a minha) )?|(?:meu|minha|o|a) )?(?:${aliases})(?: (?:para|pra|como|em|e|eh|sera|agora e)|:| =)(?: )?(.+)$`));
    if (value !== null) return textValue(d, raw, value);
    if (new RegExp(`^${remove} (?:(?:o|a|meu|minha|o meu|a minha) )?(?:${aliases})(?: do curriculo)?$`).test(t)) {
      return d.id === 'name' ? clarify(raw, d.id, 'O nome não pode ficar vazio.') : edit(raw, d.id, [{ op: 'set', field: d.id as 'name', value: '' }]);
    }
  }
  const removal = t.match(new RegExp(`^${remove} (.+)$`));
  const clearing = removal && clearCollectionTargets(removal[1]);
  if (clearing) return edit(raw, clearing[0], clearing.map(collection => ({ op: 'collection_clear', collection })));
  const replacement = t.match(/^(?:substitua|substituir|troque|trocar) (.+) por (.+)$/);
  if (replacement) {
    const old = languageSpec(replacement[1]), next = languageSpec(replacement[2]);
    if (old && next) {
      if (!resume.languages.some(l => normalize(l.language) === normalize(old.language))) return clarify(raw, 'languages', 'O idioma indicado não foi encontrado.');
      return edit(raw, 'languages', [{ op: 'language', language: old.language, remove: true }, { op: 'language', ...next }]);
    }
  }
  const lang = t.match(new RegExp(`^(${action}|${remove}) (.+?)(?: (?:aos|nos|dos) (?:meus )?idiomas)?$`));
  if (lang) {
    const spec = languageSpec(lang[2]);
    if (spec) return edit(raw, 'languages', [{ op: 'language', ...spec, ...(new RegExp(`^${remove}$`).test(lang[1]) ? { remove: true } : {}) }]);
    if (/^(?:ingles|espanhol|frances|alemao|portugues)\b/.test(lang[2])) return clarify(raw, 'languages', 'Os níveis disponíveis são Básico, Avançado e Fluente.');
  }
  const skill = capture(source, new RegExp(`^(?:${action}|${remove}) (.+?)(?: (?:as|nas|das|minhas|as minhas) habilidades)$`));
  if (skill) {
    const values = skill.split(/[,;]/).map(s => s.trim()).filter(Boolean);
    if (!values.length || values.length > 15 || values.some(s => s.length > 60)) return clarify(raw, 'skills');
    const removing = new RegExp(`^${remove}`).test(t);
    return edit(raw, 'skills', [{ op: 'skills', add: removing ? [] : values, remove: removing ? values : [] }]);
  }
  const course = capture(source, /^(?:adicione|adicionar|inclua|incluir|registre|registrar|coloque|colocar) (?:o |um )?curso(?: de)? (.+)$/);
  if (course) {
    const parts = course.match(/^(.+?)(?: na instituição (.+?))?(?: concluído em (\d{4}))?$/i)!;
    if (parts[1].length > 100 || (parts[2]?.length || 0) > 70) return clarify(raw, 'courses');
    return edit(raw, 'courses', [{ op: 'course_add', name: parts[1], institution: parts[2] || '', year: parts[3] || '' }]);
  }
  const collectionRemove = capture(source, new RegExp(`^${remove} (?:a |o )?(?:experiencia|formacao|curso)(?: de| da| do)? (.+)$`));
  const invertedRemove = t.match(new RegExp(`^${remove} (?:a |o )?(primeira|primeiro|segunda|segundo|terceira|terceiro|ultima|ultimo) (experiencia|formacao|curso)$`));
  if (collectionRemove || invertedRemove) {
    const kind = invertedRemove?.[2] || t.match(/\b(experiencia|formacao|curso)\b/)![1];
    const collection = kind === 'experiencia' ? 'experiences' : kind === 'formacao' ? 'education' : 'courses';
    const reference = collectionRemove || invertedRemove![1];
    const id = findTarget(resume[collection], reference, i => collection === 'experiences' ? [i.company, i.jobTitle] : collection === 'education' ? [i.degree, i.institution] : [i.name]);
    return id ? edit(raw, collection, [{ op: 'remove', collection, id }]) : clarify(raw, collection, 'Não consegui identificar um único item. Abra o card para escolher.');
  }
  const add = source.match(/^(?:adicione|inclua|registre) (?:uma |a )?(experiência|formação):\s*(.+)$/isu);
  if (add) {
    const collection=normalize(add[1])==='experiencia' ? 'experiences' : 'education';
    const names: Record<string,string> = collection==='experiences' ? {cargo:'jobTitle',empresa:'company',local:'location',inicio:'startDate',fim:'endDate',descricao:'description'} : {grau:'degree',curso:'degree',instituicao:'institution',inicio:'startDate',fim:'endDate'};
    const fields:Record<string,string>={};
    for(const item of add[2].split(';')) {const pair=item.match(/^\s*([^=]+)=\s*(.+?)\s*$/s);if(!pair || !names[normalize(pair[1])] || names[normalize(pair[1])] in fields) return clarify(raw,collection,'Use campos únicos com nome=valor separados por ponto e vírgula.');fields[names[normalize(pair[1])]]=pair[2];}
    return collection==='experiences' ? fields.jobTitle && fields.company ? edit(raw,collection,[{op:'experience_add',fields}]) : clarify(raw,collection,'Informe cargo e empresa.') : fields.degree ? edit(raw,collection,[{op:'education_add',fields}]) : clarify(raw,collection,'Informe a formação.');
  }
  const update = source.match(/^(?:altere|mude|troque|atualize) (?:a |o )?(empresa|cargo|local|descrição|instituição|curso|início|fim) (?:da|do) (.+?) (?:para|pra|como) (.+)$/iu);
  if (update) {
    const ref = normalize(update[2]), collection = /formacao/.test(ref) ? 'education' : /curso/.test(ref) && !/experiencia/.test(ref) ? 'courses' : 'experiences';
    const reference = update[2].replace(/\b(?:experiência|formação|curso)\b/iu, '').trim();
    const id = findTarget(resume[collection], reference, i => collection === 'experiences' ? [i.company, i.jobTitle] : collection === 'education' ? [i.degree, i.institution] : [i.name]);
    const fields: Record<string,string> = { empresa: 'company', cargo: 'jobTitle', local: 'location', descricao: 'description', instituicao: 'institution', curso: collection === 'courses' ? 'name' : 'degree', inicio: 'startDate', fim: collection === 'courses' ? 'completionDate' : 'endDate' };
    if (!id) return clarify(raw, collection, 'Indique um único item existente.');
    return edit(raw, collection, [{ op: collection === 'experiences' ? 'experience_update' : collection === 'education' ? 'education_update' : 'course_update', id, changes: { [fields[normalize(update[1])]]: update[3] } } as VelEdit]);
  }
  const photo = new RegExp(`^${remove} (?:(?:a|minha|a minha) )?(?:foto|fotografia|imagem de perfil)(?: do curriculo)?$`).test(t);
  if (photo) return edit(raw, 'photo', [{ op: 'photo_remove' }]);
  const qr = source.match(/^(?:adicione|inclua|coloque|atualize) (?:o )?qr(?: code)? (?:do|de) (\w+) (https?:\/\/\S+)$/iu);
  if (qr) return edit(raw, 'qr', [{ op: 'qr_link', platform: qr[1].toLowerCase(), url: qr[2] }]);
  const qrRemove = t.match(new RegExp(`^${remove} (?:o )?qr(?: code)? (?:do|de) (\\w+)$`));
  if (qrRemove) {
    const links = resume.qrLinks?.filter(l => l.platform === qrRemove[1]) || [];
    return links.length === 1 ? edit(raw, 'qr', [{ op: 'qr_link', platform: links[0].platform, id: links[0].id, remove: true }]) : clarify(raw, 'qr', 'Escolha um único QR no card.');
  }
  const assignment=readAssignment(source);
  if(assignment && !blockedSemanticMessage(source)) {
    const descriptor=fieldFromText(assignment.field);
    if(descriptor) return descriptorValue(descriptor,raw,assignment.value,assignment.field,resume);
    return clarify(raw,undefined,'Estou identificando o campo solicitado.');
  }
  const pending=pendingField(source);
  if(pending && !blockedSemanticMessage(source))return segment(raw,'open',fieldFromText(pending)?.id,[],'Complete os dados no card correspondente.');
  const target = fieldFromText(t);
  const editing = new RegExp(`^(?:${action}|${remove}|substitua|substituir)\\b`).test(t);
  if (target && editing) return segment(raw, 'open', target.id, [], 'Complete os dados no card correspondente.');
  if (editing) return clarify(raw, undefined, 'Não reconheci um campo editável. Informe o campo e o valor.');
  return segment(raw, 'conversation');
}

/** Split only at a new action; never on the conjunction inside a name/address/value. */
export function splitVelMessage(message: string) {
  const boundaries=new RegExp(`(?:;\\s*|\\n+|\\s+e\\s+|,\\s*)(?=(?:(?:por favor[, ]*|quero |pode )?(?:nao |não )?(?:${action}|${remove}|escreva|gere|melhore|reescreva|revise|quanto|qual|como))\\b)`,'giu');
  const parts:string[]=[];let start=0,cursor=0,quote='';
  for(const match of message.matchAll(boundaries)) {
    const at=match.index!;
    for(let i=cursor;i<at;i++) {
      const c=message[i];
      if(quote && c===quote && message[i-1]!=='\\') quote='';
      else if(!quote && (c==='"'||c==='“'||c==='‘'||(c==="'" && (i===0 || /[\s:=]/.test(message[i-1]))))) quote=c==='“'?'”':c==='‘'?'’':c;
    }
    cursor=at+match[0].length;
    if(quote) continue;
    if(/^por favor$/iu.test(message.slice(start,at).trim()))continue;
    parts.push(message.slice(start,at).trim());start=cursor;
  }
  parts.push(message.slice(start).trim());return parts.filter(Boolean);
}
export async function interpret(request: InterpretRequest<ResumeData>, options: { embed?: Embed; bank?: SemanticBank; signal?: AbortSignal } = {}): Promise<InterpretResult<VelEdit>> {
  if (request.domain !== 'vel.resume' || request.catalogVersion !== VEL_CATALOG_VERSION) throw new Error('Catálogo ou domínio incompatível.');
  if (!request.message.trim() || request.message.length > 4000) throw new Error('Mensagem vazia ou acima de 4000 caracteres.');
  const segments = splitVelMessage(request.message).map(text => interpretVelSegment(text, request.context));
  for (const current of segments) {
    if (!options.embed || !options.bank || options.bank.version !== VEL_CATALOG_VERSION || !['clarify','open'].includes(current.kind)) continue;
    if (options.signal?.aborted) break;
    try {
      if(blockedSemanticMessage(current.text))continue;
      const [vector] = await options.embed([semanticQuery(current.text,options.bank.queryVersion ?? 1)], options.signal);
      const ranks = rank(vector, options.bank), best = ranks[0];
      if (!best || best.score < best.threshold || best.score <= best.negative || best.score - (ranks[1]?.score ?? -1) < best.margin) continue;
      const descriptor = velCatalog.find(d => d.id === best.id);
      if (!descriptor) continue;
      // A semantic target still needs a literal value with an explicit delimiter.
      const assignment = readAssignment(current.text);
      const candidate = assignment ? descriptorValue(descriptor,current.text,assignment.value,assignment.field,request.context) : segment(current.text, 'open', descriptor.id);
      if (current.target && current.target !== descriptor.id) continue;
      Object.assign(current, candidate, { evidence: 'semantic', similarity: best.score });
    } catch { /* Rules/cards survive unavailable or incompatible models. */ }
  }
  for (const current of segments) {
    if (current.kind !== 'edit') continue;
    const reason = validateEditGroup(request.context,current.operations);
    if (reason) Object.assign(current,clarify(current.text,current.target,reason));
  }
  return { version: VEL_CATALOG_VERSION, segments };
}
export function cardFor(target?: string): VelOpenStep | undefined { return velCatalog.find(d => d.id === target)?.card as VelOpenStep | undefined; }
