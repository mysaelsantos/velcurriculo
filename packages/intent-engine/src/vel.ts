import catalog from '../catalog.json';
import type { ResumeData } from '../../../types.js';
import { sanitizeVelEdits, type VelEdit, type VelOpenStep } from '../../../shared/velChatEdits.js';
import { parseVelAge } from '../../../shared/velAge.js';
import { buildWhatsappQrUrl, buildLinkedinQrUrl } from '../../../shared/qrContract.js';
import { getQrPlatform } from '../../../shared/qrPlatforms.js';
import { nameFromAnswer, looksLikeRole, isLiteralRole } from '../../../shared/velText.js';
import { roleFromDeclaration } from '../../../shared/velRole.js';
import { resolveVelGreetingReply } from '../../../shared/velConversation.js';
import { resolveVelDiscountReply, splitVelDiscountMessage } from '../../../shared/velServiceInfo.js';
import { validateOperationValues, validateEditGroup } from './execution.js';
import { readAssignment, semanticQuery, blockedSemanticMessage, pendingField } from './semantic.js';
import { clearCollectionTargets } from './collections.js';
import { analyzeMessage, isFreeIntakeAnswer, trimIntentRequest, stripCommandGreeting, requestPrefixPattern, spokenActionPattern } from './analysis.js';
import { interpretNatural, referencedId, itemChoiceLabel, contactCopy, type NaturalOptions } from './natural.js';
import { normalize, rank, type Descriptor, type Embed, type InterpretRequest, type InterpretResult, type Segment, type SemanticBank, type DialogueContext, type PendingIntent } from './index.js';
import { extractLocalValues, validateExtractionPlan, canUseLiteralAnswer, hasThirdParty, hasUnresolvedStructure, referenceIn, fieldInHeader, requiresLocalExtraction, type ExtractedValue } from './extraction.js';
import { relativeMonth } from './dates.js';

export const VEL_CATALOG_VERSION = catalog.version;
/** Shared by interpretation and local social/service replies; never revives expired references. */
export function touchIntentDialogue<O=VelEdit>(context:DialogueContext<O>,now=Date.now()):DialogueContext<O> {
  const dialogue=structuredClone(context);
  if(now-dialogue.touchedAt>300000){delete dialogue.pending;delete dialogue.queued;delete dialogue.lastTargets;delete dialogue.selected;delete dialogue.focus;}
  dialogue.touchedAt=now;
  return dialogue;
}
/** Transport-only copy. Never save this snapshot back into ResumeData. */
export function contextForIntentApi(resume: ResumeData): ResumeData { return {...resume,personalInfo:{...resume.personalInfo,profilePicture:''}}; }
export const velCatalog = catalog.fields as Descriptor[];
export const velEditableFields: Descriptor[] = [...velCatalog, ...Object.entries(catalog.subfields).map(([id,field]) => {
  const parent = velCatalog.find(d => d.id === id.split('.')[0])!;
  return { ...parent,id,aliases:field.aliases,limit:field.limit,extractor:'referencedField',validator:'existingTarget',examples:[`Atualize ${field.aliases[0]} do item indicado`],negatives:[`Como preencher ${field.aliases[0]}?`] };
})];
const action = '(?:coloque|colocar|altere|alterar|mude|muda|mudar|troque|troca|trocar|atualize|atualiza|atualizar|defina|definir|preencha|preencher|ajuste|ajustar|registre|registrar|adicione|adicionar|inclua|incluir|corrija|corrigir|bote|bota|ponha|insira|use|usar|salve|deixe)';
const remove = '(?:remova|remove|remover|retire|retirar|tire|tira|tirar|exclua|exclui|excluir|apague|apaga|apagar|limpe|limpa|limpar)';
const resumeFieldQualifier = '(?:(?:do|no) (?:meu )?curriculo|(?:neste|nesse) curriculo|que (?:aparece|esta) no (?:meu )?curriculo|(?:dos|nos) (?:meus )?dados pessoais)';
const qrAction = '(?:ative|ativa|ativar|ligue|liga|ligar|mostre|mostra|mostrar|exiba|exibe|exibir|habilite|habilita|habilitar|desative|desativa|desativar|desligue|desliga|desligar|oculte|oculta|ocultar|esconda|esconde|esconder|desabilite|desabilita|desabilitar|remova|remove|remover|apague|apaga|apagar|tire|tira|tirar)';
const qrNoun='(?:qrs?(?:[ -]?codes?)?|codigos? qr)';
/** Visibility requests do not erase the contact or the stored social URL. */
function visibilityRequest(raw:string,resume:ResumeData):Segment<VelEdit>|undefined {
  const text=normalize(raw).replace(/ (?:do|no) (?:meu )?curriculo$/,'');
  const photo='(?:(?:a minha|minha|a) )?(?:foto(?: de perfil)?|fotografia|imagem de perfil)';
  const absent=(noun:string)=>new RegExp(`^(?:(?:deixe|deixar|fique|ficar) (?:(?:o meu|o|meu) curriculo )?sem ${noun}|(?:eu )?nao quero (?:mais )?${noun}|sem ${noun})$`).test(text);
  if(new RegExp(`^${remove} ${photo}$`).test(text)||absent(photo))return edit(raw,'photo',[{op:'photo_remove'}]);
  const match=text.match(new RegExp(`^(${qrAction}) (?:(?:todos os meus|todos os|os meus|o meu|meus|meu|os|o) )?${qrNoun}(?: (?:(?:do|de|para o|para) )?(.+))?$`));
  if(!match&&!absent(qrNoun))return;
  const enabled=!!match&&/^(?:ativ|lig|mostr|exib|habilit)/.test(match[1]);
  const platform=match?.[2];
  if(platform){
    if(/^(?:whats ?app|zap|linked ?in)$/.test(platform)){
      const whatsapp=/^(?:whats ?app|zap)$/.test(platform),field=whatsapp?'showQRCode':'showLinkedinQr';
      const value=whatsapp?buildWhatsappQrUrl(resume.personalInfo.whatsappPhone||resume.personalInfo.phone):buildLinkedinQrUrl(resume.personalInfo.linkedin);
      if(enabled&&!value)return segment(raw,'open',whatsapp?'whatsappPhone':'linkedin',[],whatsapp?'Informe o número do WhatsApp com DDD para ativar seu QR Code.':'Informe seu perfil do LinkedIn para ativar seu QR Code.');
      return {...edit(raw,'style',[{op:'style',[field]:enabled}]),subfield:`style.${field}`};
    }
    const descriptor=getQrPlatform(platform),links=resume.qrLinks?.filter(link=>link.platform===descriptor?.id)||[];
    if(links.length!==1)return clarify(raw,'qr',links.length?'Há mais de um QR dessa plataforma. Escolha o link no card.':'Adicione o link dessa plataforma no card de QR Codes.','ambiguous_target');
    // Explicit deletion retains its existing meaning for an extra social link.
    return edit(raw,'qr',[{op:'qr_link',platform:links[0].platform,id:links[0].id,...(new RegExp(`^${remove}$`).test(match![1])?{remove:true}:{enabled})}]);
  }
  const flags:Extract<VelEdit,{op:'style'}>={op:'style'};
  if(buildWhatsappQrUrl(resume.personalInfo.whatsappPhone||resume.personalInfo.phone)||!enabled&&resume.style.showQRCode)flags.showQRCode=enabled;
  if(buildLinkedinQrUrl(resume.personalInfo.linkedin))flags.showLinkedinQr=enabled;
  const operations:VelEdit[]=[...(Object.keys(flags).length>1?[flags]:[]),...(resume.qrLinks||[]).map(link=>({op:'qr_link' as const,platform:link.platform,id:link.id,enabled}))];
  if(!operations.length)return enabled?segment(raw,'open','qr',[],'Adicione um telefone ou link para ativar o QR Code.'):edit(raw,'style',[{op:'style',showQRCode:false}]);
  return edit(raw,'qr',operations);
}
export const velColors: Record<string,string> = { azul:'#0078e8','azul escuro':'#002e9e',verde:'#065f46','verde claro':'#22c55e',roxo:'#7c3aed',rosa:'#db2777',cinza:'#374151',vermelho:'#dc2626',laranja:'#f97316',preto:'#0f1729' };
// Grammatical gender describes the same closed template, not a new value.
const velTemplates:Record<string,'classic'|'modern'|'minimalist'>={classico:'classic',classica:'classic',moderno:'modern',moderna:'modern',minimalista:'minimalist'};
const trimRequest = trimIntentRequest;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function generationTarget(text: string): 'summary' | 'experiences' | undefined {
  const match = normalize(trimRequest(text)).match(/^(?:escreva|escrever|gere|gerar|melhore|melhorar|reescreva|reescrever|revise|revisar|adapte|adaptar|aprimore|reformule|corrija|corrigir|corrige) (?:(?:o meu|a minha|meu|minha|o|a|um|uma) )?(resumo|descricao)\b/);
  if(match&&/^(?:corrija|corrigir|corrige)\b/.test(normalize(trimRequest(text)))&&readAssignment(text))return;
  return match ? match[1] === 'resumo' ? 'summary' : 'experiences' : undefined;
}
function generationContinuation(text: string): boolean {
  return /^(?:corrija|corrigir) (?:(?:os|todos os|meus) )?(?:erros(?: de (?:portugues|ortografia|gramatica|pontuacao|concordancia|digitacao))?|(?:a )?(?:ortografia|gramatica|pontuacao|concordancia))$/.test(normalize(trimRequest(text)));
}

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
function unquoted(raw:string){let quote='';return raw.split('').map((char,index)=>{if(quote){if(char===quote&&raw[index-1]!=='\\')quote='';return ' ';}if(char==='"'||char==='“'||char==='‘'||char==="'"&&(index===0||/[\s:=]/.test(raw[index-1]))){quote=char==='“'?'”':char==='‘'?'’':char;return ' ';}return char;}).join('');}
function fieldFromText(text: string): Descriptor | undefined {
  const n = normalize(text);
  // Subfield aliases belong to their parent descriptor for extraction and card routing.
  // Ignoring them leaves explicit fields such as "template" open to unrelated semantic candidates.
  return velEditableFields.flatMap(field => {
    const d = field;
    return field.aliases.map(a => ({ d, a: normalize(a) }));
  })
    .sort((a, b) => b.a.length - a.a.length).find(({ a }) => new RegExp(`(?:^|\\W)${escape(a)}(?:$|\\W)`).test(n))?.d;
}
/** Normalize complete undo requests before intake can consume them as values. */
function undoCommand(raw:string):{message:string;leave?:boolean}|undefined {
  const text=trimRequest(raw),source=folded(text);
  if(/^(?:deixa|deixe|volte|volta|voltar|retorne|retornar) (?:para )?(?:como|ao que) estava(?: antes)?$/.test(source.text))return {message:'Desfazer',leave:true};
  if(/^(?:volte|volta|voltar) atras$/.test(source.text))return {message:'Desfazer'};
  const restore=text.match(/^(?:volte|volta|voltar|retorne|retornar) (.+?) (?:para )?(?:como|ao que) estava(?: antes)?$/iu);
  if(restore)return {message:`Desfaça ${restore[1]}`};
  const match=source.text.match(/^(?:desfaca|desfazer|desfaz|reverta|reverter|reverte)(?: (.+))?$/u);
  if(!match)return;
  const tail=match[1]||'';
  if(!tail||/^(?:isso|isto|essa alteracao|esta alteracao|(?:a )?(?:ultima )?(?:alteracao|mudanca|edicao|acao)|(?:o )?ultimo pedido|o que (?:voce )?(?:acabou de (?:fazer|alterar)|fez agora))$/.test(tail))return {message:'Desfazer'};
  return {message:`Desfaça ${source.value(source.text.length-tail.length,source.text.length)}`};
}
/** Undo has no assignment value: any trailing text is a reference, never disposable. */
function undoRequest(raw:string,resume:ResumeData,dialogue:DialogueContext<VelEdit>,now:number):InterpretResult<VelEdit> {
  const aliases=velEditableFields.flatMap(d=>d.aliases.map(alias=>({target:d.id,alias:normalize(alias)})));
  aliases.push(...['cargo da experiencia','funcao do emprego','posicao no trabalho'].map(alias=>({target:'experiences.jobTitle',alias})));
  const source=folded(trimRequest(raw)),prefix='^(?:desfaca|desfazer) (?:(?:so|apenas|somente) )?(?:(?:a|o) )?(?:ultima )?(?:(?:mudanca|alteracao|edicao) (?:(?:do|da|de|no|na) )?)?(?:(?:o|a|meu|minha) )?';
  for(const {target,alias}of aliases.sort((a,b)=>b.alias.length-a.alias.length)){
    const match=source.text.match(new RegExp(prefix+escape(alias)+'(?: (.+))?$'));if(!match)continue;
    const reference=match[1]?source.value(source.text.length-match[1].length,source.text.length):'';
    const parent=target.split('.')[0];let itemId:string|undefined;
    if(reference){
      const collection=['courses','experiences','education','languages'].includes(parent);
      if(collection)itemId=referencedId(resume[parent as 'courses'],reference,dialogue.selected?.[parent]);
      if(!itemId&&(collection||normalize(reference)!=='do curriculo'))return {version:VEL_CATALOG_VERSION,segments:[clarify(raw,parent,'Não identifiquei um único item desse pedido. Use o botão Desfazer da alteração correspondente.','ambiguous_target')],dialogue:{...dialogue,touchedAt:now}};
    }
    return {version:VEL_CATALOG_VERSION,segments:[],dialogue:{...dialogue,touchedAt:now},control:'undo',controlTarget:target,...(itemId?{controlItemId:itemId}:{})};
  }
  return {version:VEL_CATALOG_VERSION,segments:[clarify(raw,undefined,'Informe qual campo deseja desfazer ou use o botão da alteração correspondente.')],dialogue:{...dialogue,touchedAt:now}};
}
function segment(text: string, kind: Segment<VelEdit>['kind'], target?: string, operations: VelEdit[] = [], reason?: string): Segment<VelEdit> {
  return { text, kind, target, operations, evidence: 'rule', ...(reason ? { reason } : {}) };
}
const clarify = (text: string, target?: string, reason = 'Informe um valor válido ou use o card correspondente.',issue:Segment['issue']=target?'missing_value':'unsupported'):Segment<VelEdit> => ({...segment(text, 'clarify', target, [], reason),issue});
const edit = (text: string, target: string, operations: VelEdit[]) => {
  const invalid = operations.map(validateOperationValues).find(Boolean);
  if (invalid) return clarify(text, target, invalid,'invalid_value');
  const clean = sanitizeVelEdits(operations);
  return clean.length === operations.length ? segment(text, 'edit', target, clean) : clarify(text, target);
};
function literalValue(value:string):string {
  const trimmed=value.trim();
  return /^(?:"[^\"]*"|“[^“”]*”|'[^']*'|‘[^‘’]*’)$/.test(trimmed)?trimmed.slice(1,-1):trimmed;
}
/** Spelling directions do not specify where letters belong. Ask for the literal name. */
function nameSpellingHint(value:string):boolean {
  if(literalValue(value)!==value.trim())return false;
  const n=normalize(value).replace(/["“”'‘’]/g,'');
  return /\b(?:se escreve|escreve se|escrit[oa]|soletrad[oa]|grafia|soletracao|letras (?:maiusculas|minusculas))\b/.test(n)
    || /(?:^|\s)(?:[a-z]-){2,}[a-z](?=$|[\s,.])/.test(n)
    || /\b(?:com|sem) (?:(?:a |as )?letras? )?(?:(?:um|uma|dois|duas|tres|2|3) )?(?:[a-z]|ipsilon|esse|erre|ele|ene|efe|aga|ce|ze|xis|dabliu)(?=$|[\s,.])/.test(n)
    || /\b(?:com|sem) (?:(?:o |um )?(?:acento|til|hifen)|(?:a |uma )?cedilha)\b/.test(n)
    || /\b(?:com|sem) ([a-z])\1{1,2}(?=$|[\s,.])/.test(n);
}
function textValue(d: Descriptor, raw: string, value: string): Segment<VelEdit> {
  if(['name','jobTitle','address'].includes(d.id)&&!canUseLiteralAnswer(value,d.id,true))return {...clarify(raw,d.id,'Não consegui separar o valor do pedido. Informe o campo e o valor desejados.','unsupported'),requiresExtraction:true};
  if(d.id==='name'&&nameSpellingHint(value))return clarify(raw,d.id,'Como devo escrever o nome completo? Digite a grafia exata, sem as instruções sobre letras.','invalid_value');
  if(d.id==='jobTitle'&&literalValue(value)===value.trim()&&!isLiteralRole(value))return clarify(raw,d.id,'Qual cargo deseja procurar? Informe somente o cargo, por exemplo, Analista de Dados.','invalid_value');
  value = literalValue(value);
  // Grammar around closed numeric values is not part of the value. Never use
  // these transformations for names, addresses, free text or URLs.
  if(d.id==='age')value=value.replace(/^(?:de|com)\s+/iu,'');
  if(d.validator==='phone')value=value.replace(/^(?:o\s+(?:n[uú]mero\s+)?|n[uú]mero\s+)(?=[\d(+])/iu,'');
  if (d.id === 'age') {
    const age = parseVelAge(value);
    return age ? edit(raw, d.id, [{ op: 'set', field: 'age', value: age }]) : clarify(raw, d.id, 'Informe uma idade inteira entre 14 e 99 anos.','invalid_value');
  }
  if (d.id === 'cnh') { const category = normalize(value).replace(/^categoria /, ''); value = category==='nao possuo'?'Não possuo':/^a\s*(?:e|\+)?\s*b$/.test(category) ? 'A+B' : category.toUpperCase(); }
  if (!value || value.length > d.limit) return clarify(raw, d.id, `Informe um valor com até ${d.limit} caracteres.`,'invalid_value');
  if (d.validator === 'phone' && (!/^[\d\s()+.-]+$/.test(value) || !/^(?:\d{10,11}|55\d{10,11})$/.test(value.replace(/\D/g, '')))) return clarify(raw, d.id, 'Informe o telefone completo com DDD.','invalid_value');
  if (d.id === 'linkedin') { try { const u = new URL(value); if (u.protocol !== 'https:' || !/^(?:www\.)?linkedin\.com$/.test(u.hostname) || !u.pathname.startsWith('/in/')) return clarify(raw, d.id,undefined,'invalid_value'); } catch { return clarify(raw, d.id,undefined,'invalid_value'); } }
  if (d.id === 'maritalStatus') {
    const key = normalize(value);
    const options: Record<string, string> = { solteiro: 'Solteiro(a)', solteira: 'Solteiro(a)', casado: 'Casado(a)', casada: 'Casado(a)', divorciado: 'Divorciado(a)', divorciada: 'Divorciado(a)', viuvo: 'Viúvo(a)', viuva: 'Viúvo(a)' };
    value = options[key] || value;
  }
  return edit(raw, d.id, [{ op: 'set', field: d.id as 'name', value }]);
}
function styleValue(raw:string,field:string,value:string):Segment<VelEdit> {
  const header=normalize(field).replace(/^(?:o|a|meu|minha|o meu|a minha) /,'').replace(/^campo /,'')
    .replace(/ (?:do|no) (?:meu )?curriculo$/,'');
  const colorField=/^(?:cor|cor principal|tonalidade)$/.test(header);
  const templateField=/^(?:modelo|template|layout)$/.test(header);
  const visualField=/^(?:visual|estilo|curriculo)$/.test(header);
  if(!colorField&&!templateField&&!visualField)return clarify(raw,'style','Não identifiquei qual parte do visual deseja alterar. Informe a cor ou o modelo do currículo.','ambiguous_target');
  const n=normalize(literalValue(value));
  const color=n.replace(/^(?:a |o )?(?:cor |tom )?/,'');
  const template=n.replace(/^(?:o |a )?(?:(?:modelo|template|layout) )?/,'');
  if(!templateField&&(velColors[color]||/^#[0-9a-f]{6}$/.test(color)))return {...edit(raw,'style',[{op:'style',color:velColors[color]||color}]),subfield:'style.color'};
  if(!colorField&&velTemplates[template])return {...edit(raw,'style',[{op:'style',template:velTemplates[template]}]),subfield:'style.template'};
  return clarify(raw,'style',colorField?'Informe uma cor disponível ou um código hexadecimal como #0078e8.':templateField?'Os modelos disponíveis são Clássico, Moderno e Minimalista.':'Informe a cor ou um dos modelos Clássico, Moderno e Minimalista.','invalid_value');
}
/** Explicit visual fields retain their identity, even when another value fits. */
function styleRequest(raw:string):Segment<VelEdit>|undefined {
  const source=trimRequest(raw),assignment=readAssignment(source);
  if(pendingField(source))return;
  if(/ (?:as|nas|das|minhas|as minhas) (?:habilidades|competencias|aptidoes)$/.test(normalize(source)))return;
  const t=normalize(source),fields='(?:cor principal|cor|tonalidade|modelo|template|layout|visual|estilo)';
  const punctuated=t.match(new RegExp(`^(?:${action} )?(?:(?:o meu|a minha|o|a|meu|minha) )?(${fields})(?: do (?:meu )?curriculo)?(?:\\s*[:,=]\\s*|\\s+[-–—]\\s+)(.+)$`));
  if(punctuated)return styleValue(raw,punctuated[1],punctuated[2]);
  const replacement=t.match(new RegExp(`^${action} (?:(?:o|a|meu|minha|o meu|a minha) )?(${fields})(?: do (?:meu )?curriculo)? de (.+?) (?:para|pra|por) (.+)$`));
  if(replacement){
    const previous=styleValue(raw,replacement[1],replacement[2]),next=styleValue(raw,replacement[1],replacement[3]);
    if(previous.kind!=='edit')return previous;
    if(next.kind==='edit'&&previous.subfield!==next.subfield)return clarify(raw,'style','Informe se deseja alterar a cor ou o modelo.','ambiguous_target');
    return next;
  }
  if(assignment&&/^(?:o |a |meu |minha |o meu |a minha )?(?:campo )?(?:cor|tonalidade|modelo|template|layout|visual|estilo)\b/.test(normalize(assignment.field)))return styleValue(raw,assignment.field,assignment.value);
  if(new RegExp(`^(?:${action} )?(?:(?:o meu|a minha|o|a|meu|minha) )?${fields}(?: do (?:meu )?curriculo)?$`).test(t))return;
  const compact=t.match(new RegExp(`^(?:${action} )?(?:(?:o meu|a minha|o|a|meu|minha) )?(${fields})(?: do (?:meu )?curriculo)? (.+)$`));
  if(compact)return styleValue(raw,compact[1],compact[2].replace(/^(?:para|pra|como|em|de|por) /,''));
  const resumeStyle=t.match(new RegExp(`^${action} (?:(?:o|meu|o meu) )?curriculo (?:(na cor|no modelo|com a cor|com o modelo) |(?:para|pra|em) )?(.+)$`));
  if(resumeStyle)return styleValue(raw,resumeStyle[1]?.includes('cor')?'cor':resumeStyle[1]?.includes('modelo')?'modelo':'visual',resumeStyle[2]);
}
function coordinatedContacts(raw:string):Segment<VelEdit>|undefined{
  const paired=raw.match(new RegExp(`^${action} (.+?) (?:para|pra|como|em) (.+)$`,'iu'));
  const assignment=readAssignment(raw)||(paired?{field:paired[1],value:paired[2]}:undefined);if(!assignment)return;
  const fields=normalize(assignment.field).split(/\s+e\s+/).map(field=>field.replace(/^(?:o meu|a minha|o|a|meu|minha) /,''));
  if(fields.length!==2)return;
  const descriptors=fields.map(field=>velCatalog.find(d=>['phone','whatsappPhone'].includes(d.id)&&d.aliases.some(alias=>normalize(alias)===field)));
  if(descriptors.some(d=>!d))return;
  const values=descriptors.map(d=>textValue(d!,raw,assignment.value));
  const invalid=values.find(s=>s.kind!=='edit');if(invalid)return invalid;
  return edit(raw,'phone',values.flatMap(s=>s.operations));
}
function scalarAssignment(raw:string,boundary:'general'|'qualified'|'replacement'|'punctuation'='general'):Segment<VelEdit>|undefined {
  const source=trimRequest(raw),qualifier=boundary==='qualified'?` ${resumeFieldQualifier}`:`(?: ${resumeFieldQualifier})?`;
  const punctuation='(?:\\s*[:,=]\\s*|\\s+[-–—]\\s+)';
  const delimiter=boundary==='punctuation'?punctuation:boundary==='replacement'?' por ':`(?: (?:para|pra|por|como|em|e|eh|sera|agora e) |${punctuation})`;
  for(const d of velCatalog.filter(d=>['text','email','phone','age','enum','url'].includes(d.extractor))){
    const aliases=d.aliases.map(a=>escape(normalize(a))).sort((a,b)=>b.length-a.length).join('|');
    const value=capture(source,new RegExp(`^(?:${action} (?:(?:o|a|meu|minha|o meu|a minha) )?|(?:meu|minha|o|a) )?(?:${aliases})${qualifier}${delimiter}(.+)$`));
    if(value!==null)return textValue(d,raw,value);
  }
}
/** A closed numeric value can precede its explicitly named field. */
function postposedAge(raw:string):Segment<VelEdit>|undefined {
  const value=capture(trimRequest(raw),new RegExp(`^${action} (.+) (?:na|no) (?:campo )?(?:idade|anos de idade)(?: ${resumeFieldQualifier})?$`));
  return value===null?undefined:textValue(velCatalog.find(d=>d.id==='age')!,raw,value);
}
const LANGUAGE_NAMES: Record<string, string> = { ingles: 'Inglês', espanhol: 'Espanhol', portugues: 'Português', frances: 'Francês', alemao: 'Alemão', italiano: 'Italiano', japones: 'Japonês', mandarim: 'Mandarim', libras: 'Libras', arabe: 'Árabe' };
/** Compact values must be extracted before command aliases can change any text. */
function compactAssignment(raw:string):Segment<VelEdit>|undefined {
  const fields=velCatalog.filter(d=>['text','email','phone','age','enum','url'].includes(d.extractor));
  const entries=fields.flatMap(d=>[...d.aliases,...(d.id==='age'?['idadde']:[])].map(alias=>({d,alias:normalize(alias)}))).sort((a,b)=>b.alias.length-a.alias.length);
  const source=trimRequest(raw);
  // An unquoted assignment delimiter belongs to the full field/value parser.
  // Do not capture its field description as a compact literal value.
  if(readAssignment(unquoted(source)))return;
  for(const {d,alias}of entries){
    const command=`(?:${action}|coloka) (?:(?:o|a|meu|minha|o meu|a minha) )?`;
    const prefix=['age','maritalStatus','cnh'].includes(d.id)?`(?:${command}|(?:(?:meu|minha|o|a) )?)`:command;
    if(new RegExp(`^${command}${escape(alias)}(?: ${resumeFieldQualifier})?$`).test(normalize(source)))return clarify(raw,d.id,'Qual valor deseja usar nesse campo?');
    const value=capture(source,new RegExp(`^${prefix}${escape(alias)}(?: ${resumeFieldQualifier})? (.+)$`));
    if(value!==null){
      // Once a complete alias matches, never retry its shorter prefix as a
      // field. Assignment syntax and references belong to the scoped parser.
      if(d.id==='age'&&/^(?:de|com)\b/.test(normalize(value)))return textValue(d,raw,value);
      if(/^(?:para|pra|por|como|em|e|eh|sera|agora e|do|da|dos|das|no|na|nos|nas|de)\b/.test(normalize(value)))return;
      return textValue(d,raw,value);
    }
  }
}
function languageSpec(value: string) {
  const n = normalize(value).replace(/^(?:o |a |idioma )/, '');
  const m = n.match(/^(ingles|espanhol|portugues|frances|alemao|italiano|japones|mandarim|libras|arabe)(?: (?:nivel )?(basico|avancado|fluente|intermediario))?$/);
  if (!m) return null;
  const levels = { basico: 'Básico', intermediario:'Intermediário', avancado: 'Avançado', fluente: 'Fluente' } as const;
  return { language: LANGUAGE_NAMES[m[1]], ...(m[2] ? { level: levels[m[2] as keyof typeof levels] } : {}) };
}
function coordinatedLanguages(raw:string,resume:ResumeData):Segment<VelEdit>[]|undefined {
  const analysis=analyzeMessage(raw,velEditableFields);if(analysis.negated||analysis.condition||analysis.reason)return;
  const match=analysis.literalText.match(/^(?:adicione|adicionar|inclua|incluir)\s+(?:os?\s+)?(?:idiomas?\s+)?(.+)$/iu);if(!match)return;
  const specs=match[1].split(/\s+e\s+|,\s*/iu).map(languageSpec);if(specs.length<2||specs.some(s=>!s))return;
  const unique=specs.filter((spec,i)=>specs.findIndex(other=>JSON.stringify(other)===JSON.stringify(spec))===i);
  const resolved=unique.filter(spec=>spec!.level||!unique.some(other=>other!.language===spec!.language&&other!.level));
  return resolved.map(spec=>needLanguageLevel(edit(raw,'languages',[{op:'language',...spec!}]),resume));
}
function assignments(op:VelEdit):Array<[string,string]> {
  if(op.op==='set')return [[op.field,op.value]];
  if('changes' in op)return Object.entries(op.changes).map(([field,value])=>[op.id+':'+field,value]);
  if(op.op==='language'&&!op.remove&&op.level)return [[`language:${normalize(op.language)}:level`,op.level]];
  if(op.op==='style')return Object.entries(op).filter(([field,value])=>field!=='op'&&value!==undefined).map(([field,value])=>['style:'+field,String(value)]);
  return [];
}
function descriptorValue(d:Descriptor,raw:string,value:string,field:string,resume:ResumeData):Segment<VelEdit> {
  if(d.id.includes('.')) {
    const [parent,key]=d.id.split('.');
    if(parent==='style')return descriptorValue(velCatalog.find(x=>x.id===parent)!,raw,value,field,resume);
    if(parent==='courses'||parent==='experiences'||parent==='education') {
      const id=referencedId(resume[parent],'');if(!id)return clarify(raw,parent,'Escolha um único item para essa alteração.');
      return {...edit(raw,parent,[{op:parent==='courses'?'course_update':parent==='experiences'?'experience_update':'education_update',id,changes:{[key]:value}} as VelEdit]),subfield:d.id};
    }
    return descriptorValue(velCatalog.find(x=>x.id===parent)!,raw,value,field,resume);
  }
  if(['text','email','phone','age','enum','url'].includes(d.extractor)){
    const header=normalize(field).replace(new RegExp(` ${resumeFieldQualifier}$`),'').trim();
    if(!d.aliases.some(alias=>normalize(alias)===header)&&(/\b(?:do|da|dos|das|no|na|nos|nas|de)\b/.test(header)||d.aliases.some(alias=>header.startsWith(normalize(alias)+' '))))return clarify(raw,d.id,'Essa referência não identifica um campo dos seus dados pessoais. Informe o campo e o valor desejados.','ambiguous_target');
    return textValue(d,raw,value);
  }
  const n=normalize(value);
  if(d.id==='style')return styleValue(raw,field,value);
  if(d.id==='languages') { const spec=languageSpec(value);return spec?edit(raw,d.id,[{op:'language',...spec}]):clarify(raw,d.id,'Informe idioma e nível Básico, Intermediário, Avançado ou Fluente.'); }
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
function interpretLegacySegment(raw: string, resume: ResumeData): Segment<VelEdit> {
  const source = trimRequest(raw), t = normalize(source);
  // Questions, third parties and negated commands are not assertions about the owner.
  if (new RegExp(`^(?:nao (?:${action}|${remove})\\b|nunca |se |caso )`).test(t)) return segment(raw, 'ignore', fieldFromText(t)?.id);
  if (/^(?:como|qual|quais|quanto|quando|onde|por que|sera|devo|preciso informar|e obrigatorio|a foto e|\d+ e uma)\b/.test(t)) return segment(raw, 'conversation');
  if (/^(?:meu irmao|minha irma|meu pai|minha mae|meu amigo|minha amiga|a empresa)\b/.test(t)) return segment(raw, 'conversation');
  const generate = generationTarget(source);
  if (generate) return segment(raw, 'generate', generate);
  if (/^(?:sugira|sugerir) habilidades/.test(t)) return segment(raw, 'conversation');
  if (/^(?:eu )?nao (?:tenho|possuo) (?:cnh|habilitacao|carteira de motorista)$/.test(t)) return edit(raw, 'cnh', [{ op: 'set', field: 'cnh', value: 'Não possuo' }]);
  let v = capture(source, /^(?:eu )?tenho (.+)$/);
  if (v && / anos?(?: de idade)?$/.test(normalize(v))) return textValue(velCatalog.find(d => d.id === 'age')!, raw, v);
  v = capture(source, /^(?:eu )?tenho (?:cnh|habilitacao)(?: categoria)? (.+)$/);
  if (v) return textValue(velCatalog.find(d => d.id === 'cnh')!, raw, v);
  v = capture(source, /^(?:me chamo|meu nome e) (.+)$/);
  if (v) return textValue(velCatalog.find(d => d.id === 'name')!, raw, v);
  const scalar=scalarAssignment(source);
  if(scalar)return scalar;
  for (const d of velCatalog.filter(d => ['text', 'email', 'phone', 'age', 'enum', 'url'].includes(d.extractor))) {
    const aliases = d.aliases.map(a => escape(normalize(a))).sort((a,b) => b.length-a.length).join('|');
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
    if (/^(?:ingles|espanhol|frances|alemao|portugues)\b/.test(lang[2])) return clarify(raw, 'languages', 'Os níveis disponíveis são Básico, Intermediário, Avançado e Fluente.');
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
    if(collection==='experiences'){
      if(fields.jobTitle&&fields.company)return edit(raw,collection,[{op:'experience_add',fields}]);
      const s=clarify(raw,collection,fields.company?'Qual cargo você exerceu nessa empresa?':'Qual é a empresa dessa experiência?');
      if(fields.jobTitle||fields.company)s.pending={message:raw,target:collection,operations:[{op:'experience_add',fields}],slot:fields.company?'jobTitle':'company'};
      return s;
    }
    return fields.degree ? edit(raw,collection,[{op:'education_add',fields}]) : clarify(raw,collection,'Informe a formação.');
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
  if(pending && !blockedSemanticMessage(source))return segment(raw,'open',fieldFromText(pending)?.id.split('.')[0],[],'Complete os dados no card correspondente.');
  const target = fieldFromText(t);
  const editing = new RegExp(`^(?:${action}|${remove}|substitua|substituir)\\b`).test(t);
  if (target && editing) return segment(raw, 'open', target.id.split('.')[0], [], 'Complete os dados no card correspondente.');
  if (editing) return clarify(raw, undefined, 'Não reconheci um campo editável. Informe o campo e o valor.');
  return segment(raw, 'conversation');
}

const levelChoices=['Básico','Intermediário','Avançado','Fluente'];
function fingerprint(resume:ResumeData,p:PendingIntent<VelEdit>):string|undefined {
  if(p.slot==='collection')return undefined;
  if(p.slot==='value')return JSON.stringify(p.target==='summary'?resume.summary:resume.personalInfo[p.target as keyof ResumeData['personalInfo']]);
  if(p.slot==='level'){
    const names=p.operations.flatMap(op=>op.op==='language'?[normalize(op.language)]:[]);
    return JSON.stringify(resume.languages.filter(item=>names.includes(normalize(item.language))||p.targetIds?.includes(item.id)));
  }
  const ids=p.targetIds;if(!ids?.length)return undefined;
  return ['experiences','education','courses','languages'].includes(p.target)?JSON.stringify(resume[p.target as 'courses'].filter(x=>ids.includes(x.id))):undefined;
}
/** Reaffirming a value manually also takes precedence over an older pending request. */
export function markManualIntentTouches(dialogue:DialogueContext<VelEdit>,resume:ResumeData,touched:string[][]):void {
  for(const p of [dialogue.pending,...dialogue.queued||[]]){
    if(!p||p.slot==='collection')continue;
    const affected=touched.some(path=>{
      if(p.slot==='value')return p.target==='summary'?path[0]==='summary':path[0]==='personalInfo'&&(path.length===1||path[1]===p.target);
      if(path[0]!==p.target)return false;
      if(path.length===1)return true;
      const id=path[1]?.startsWith('@')?path[1].slice(1):undefined;
      if(id&&p.targetIds?.includes(id))return true;
      const item=p.slot==='level'?resume.languages.find(l=>l.id===id):undefined;
      return !!item&&p.operations.some(op=>op.op==='language'&&normalize(op.language)===normalize(item.language));
    });
    if(affected)p.fingerprint='manual-change';
  }
}
function needLanguageLevel(s:Segment<VelEdit>,resume:ResumeData):Segment<VelEdit> {
  const adding=s.operations.find(e=>e.op==='language'&&!e.remove&&!e.level&&(!resume.languages.some(l=>normalize(l.language)===normalize(e.language))||s.operations.some(old=>old.op==='language'&&old.remove&&normalize(old.language)===normalize(e.language))));
  if(!adding||adding.op!=='language')return s;
  const answer=clarify(s.text,'languages',`Qual é seu nível em ${adding.language}?`);
  answer.choices=levelChoices.map(level=>({id:level,label:level,message:level}));
  const targetIds=resume.languages.filter(item=>s.operations.some(e=>e.op==='language'&&e.remove&&normalize(e.language)===normalize(item.language))).map(x=>x.id);
  answer.pending={message:s.text,target:'languages',operations:s.operations,slot:'level',targetIds};
  answer.pending.fingerprint=fingerprint(resume,answer.pending);return answer;
}
/** Common gate used by shortcuts, async ranking and intake. */
export function compileExtractedValue(raw:string,c:ExtractedValue,resume:ResumeData,options:NaturalOptions={}):Segment<VelEdit> {
  const parent=c.field.split('.')[0];
  if(c.subject!=='self')return segment(raw,'ignore',undefined,[],'Nenhuma alteração nos seus dados.');
  if(c.assertion!=='affirmed')return c.assertion==='question'?segment(raw,'conversation'):clarify(raw,parent,c.field==='jobTitle'?'Qual cargo deseja procurar? Informe somente o cargo, por exemplo, Analista de Dados.':'Qual valor devo usar? Informe uma única opção confirmada.','condition');
  if(hasThirdParty(c.qualifier||'')||hasThirdParty(c.reference||''))return segment(raw,'ignore',undefined,[],'Nenhuma alteração nos seus dados.');
  if(/^(?:o valor|o dado|a informa[cç][aã]o)\s+(?:[eé]|eh)\s+/iu.test(c.value))return {...clarify(raw,c.field,'Não consegui separar o valor do pedido. Informe o campo e o valor desejados.','unsupported'),requiresExtraction:true};
  if(c.field==='name'&&!nameFromAnswer(literalValue(c.value),true)&&!nameSpellingHint(c.value))return clarify(raw,'name','Informe o nome correto por extenso.','invalid_value');
  let result:Segment<VelEdit>;
  if(c.field==='style.color'||c.field==='style.template')result=styleValue(raw,c.field.endsWith('color')?'cor':'modelo',c.value);
  else if(c.field==='skills')result=edit(raw,'skills',[{op:'skills',add:c.value.split(/[,;]/).map(x=>x.trim()).filter(Boolean),remove:[]}]);
  else if(parent==='languages'){
    const named=normalize((c.qualifier||'')+' '+(c.reference||'')).match(/\b(ingles|espanhol|frances|alemao|portugues|italiano|japones|mandarim|libras|arabe)\b/);
    const language=languageSpec(named?.[1]||'');
    const spec=languageSpec(c.value)||languageSpec(`${language?.language||''} ${c.value}`);
    result=spec?needLanguageLevel(edit(raw,'languages',[{op:'language',...spec}]),resume):clarify(raw,'languages','Informe o idioma e seu nível.');
  }else if(c.field==='qr.url'){
    result=descriptorValue(velCatalog.find(d=>d.id==='qr')!,raw,c.value,c.qualifier||c.reference||'',resume);
  }else if(['courses','experiences','education'].includes(parent)&&c.field.includes('.')){
    const key=c.field.split('.')[1],labels:Record<string,string>={name:'nome',institution:'instituição',completionDate:'conclusão',company:'empresa',jobTitle:'cargo',location:'local',description:'descrição',startDate:'início',endDate:'fim',degree:'grau'};
    const collection=parent as 'courses'|'experiences'|'education',rows=resume[collection];
    const ref=c.reference||'';
    const named=ref.replace(/^(?:experi[eê]ncia|forma[cç][aã]o|curso)\s+(?:(?:na|no|da|do|em)\s+)?/iu,'');
    const id=referencedId(rows,ref,options.dialogue?.selected?.[parent])||ref&&referencedId(rows,named);
    if(id){
      const value=key.endsWith('Date')?relativeMonth(c.value,options.requestedAt??Date.now())||c.value:c.value;
      result={...edit(raw,parent,[{op:parent==='courses'?'course_update':parent==='education'?'education_update':'experience_update',id,changes:{[key]:value}} as VelEdit]),subfield:c.field};
    }else{
      result=clarify(raw,parent,'Qual item deseja alterar? Escolha uma das opções.','ambiguous_target');
      // A choice supplies an explicit existing ID. The model never supplies IDs.
      result.choices=rows.map((row,index)=>({id:row.id,label:itemChoiceLabel(row,index),message:`Altere ${labels[key]} ${parent==='courses'?'do curso':parent==='education'?'da formação':'da experiência'} ${row.id} para ${c.value}`}));
    }
  }else{
    const descriptor=velCatalog.find(d=>d.id===c.field&&['text','email','phone','age','enum','url'].includes(d.extractor));
    result=descriptor?textValue(descriptor,raw,c.value):clarify(raw,parent,'Informe qual campo deseja preencher.','unsupported');
  }
  return {...result,text:raw,extraction:{field:c.field,value:c.value,start:c.start,end:c.end,...(c.reference?{reference:c.reference}:{})}};
}
export function interpretVelSegment(raw:string,resume:ResumeData,options:NaturalOptions={}):Segment<VelEdit> {
  if(resolveVelGreetingReply(raw)||resolveVelDiscountReply(raw))return segment(raw,'conversation');
  if(/\?\s*$/.test(raw)&&(roleFromDeclaration(raw)!==undefined||roleFromDeclaration(trimRequest(raw))!==undefined))return segment(raw,'conversation');
  const analysis=analyzeMessage(raw,velEditableFields);
  if(/^(?:eu )?(?:sou|estou)\b/iu.test(trimRequest(raw))&&/\?\s*$/.test(raw))return segment(raw,'conversation');
  if(analysis.condition||analysis.reason)return clarify(raw,analysis.field,analysis.reason,'condition');
  // A role/context asks for suggestions, not a literal skill named after the
  // assignment delimiter ("para o cargo de vendedor"). Gate before extraction.
  if(/^(?:adicione|adicionar|inclua|incluir|coloque|colocar|insira|inserir) (?:(?:a|as|minha|minhas) )?(?:habilidades?|competencias?|aptidoes) (?:para|pra|que|baseadas?|adequadas?|relacionadas?|compativeis|do cargo|de acordo|com base|com foco)\b/.test(normalize(analysis.literalText)))return segment(raw,'conversation');
  const generation=analysis.negated?undefined:generationTarget(analysis.literalText);
  if(generation)return segment(raw,'generate',generation);
  const clauses=unquoted(raw).split(';');
  if(clauses.length>1&&clauses.slice(1).some(clause=>{const head=clause.match(/^(.+?)(?:[:=]|\s+(?:é|eh|para)\s+)/iu)?.[1];return !!head&&!!fieldInHeader(head);}))return {...clarify(raw,undefined,'Não consegui separar todos os campos desse pedido. Informe os campos e os valores desejados.','unsupported'),requiresExtraction:true};
  // "Coloque o mesmo telefone no WhatsApp" tem a forma "coloque X no campo": a extração
  // genérica abaixo leria "o mesmo telefone" como o número e pediria DDD. Cópia vem antes.
  if(!analysis.negated&&contactCopy(analysis.literalText)){
    const copied=interpretNatural(analysis.literalText,resume,options);
    if(copied)return copied.kind==='edit'?{...copied,...edit(raw,copied.target!,copied.operations)}:copied;
  }
  const extracted=extractLocalValues(raw);
  if(extracted.length===1)return compileExtractedValue(raw,extracted[0],resume,options);
  const header=unquoted(analysis.text).split(/\s+(?:para|pra|por|como|em|é|eh)\s+|[:,=]|\s+[-–—]\s+/iu)[0];
  if(/\b(?:do|da) (?:meu|minha) (?:irmao|irma|pai|mae|amigo|amiga|filho|filha|colega|marido|esposa|chefe)\b|^(?:meu|minha) (?:irmao|irma|pai|mae|amigo|amiga|filho|filha|colega|marido|esposa|chefe)\b/.test(normalize(header)))return segment(raw,'conversation');
  if(analysis.correction&&/(?:,\s*(?:mas\s+)?é\s+|\s+mas\s+[eé]\s+)/iu.test(unquoted(readAssignment(analysis.text)?.value||'')))return clarify(raw,analysis.field,'Há mais de um valor afirmado. Qual devo usar?','condition');
  const denied=analysis.text.match(/^(.*?)\s+n[aã]o\s+[eé]\s+(.+)$/iu);
  if(denied){
    const header=normalize(denied[1]).replace(new RegExp(`^${action} `),'').replace(/^(?:meu|minha|o|a) /,'');
    const descriptor=velCatalog.find(d=>['text','email','phone','age','enum','url'].includes(d.extractor)&&d.aliases.some(alias=>normalize(alias)===header));
    if(descriptor){
      // A plain conjunction can be part of the denied name. Require affirmation.
      const affirmed=unquoted(denied[2]).match(/^.+?(?:,\s*(?:mas\s+)?[eé]\s+|\s+(?:mas\s+)?é\s+|\s+mas\s+e\s+)/iu);
      return affirmed?textValue(descriptor,raw,denied[2].slice(affirmed[0].length)):clarify(raw,descriptor.id,`Qual valor devo usar para ${descriptor.aliases[0]}?`,'condition');
    }
  }
  const contacts=analysis.negated?undefined:coordinatedContacts(analysis.text);if(contacts)return contacts;
  const renaming=analysis.negated?undefined:analysis.literalText.match(new RegExp(`^${action} (?:(?:o meu|o|meu) )?nome(?: completo)? de (.+?) (?:para|pra|por) (.+)$`,'iu'));
  if(renaming){
    if(normalize(literalValue(renaming[1]))!==normalize(resume.personalInfo.name))return clarify(raw,'name','O nome de origem não corresponde ao nome atual. Informe se deseja alterar o nome dos seus dados pessoais.','ambiguous_target');
    return textValue(velCatalog.find(d=>d.id==='name')!,raw,renaming[2]);
  }
  const qualified=analysis.negated?undefined:scalarAssignment(analysis.literalText,'qualified')||scalarAssignment(analysis.literalText,'replacement')||scalarAssignment(analysis.literalText,'punctuation')||postposedAge(analysis.literalText);
  if(qualified){qualified.text=raw;return qualified;}
  const visibility=analysis.negated?undefined:visibilityRequest(analysis.text,resume);if(visibility){visibility.text=raw;return visibility;}
  const visual=analysis.negated?undefined:styleRequest(analysis.text);
  if(visual){visual.text=raw;return visual;}
  const natural=interpretNatural(analysis.literalText,resume,options);
  if(natural){if(natural.pending?.targetIds)natural.pending.fingerprint=fingerprint(resume,natural.pending);return natural.kind==='edit'?{...natural,...edit(raw,natural.target!,natural.operations)}:natural;}
  if(analysis.negated)return segment(raw,'ignore',analysis.field,[],'Nenhuma alteração foi feita.');
  const compact=analysis.correction?undefined:compactAssignment(analysis.literalText);if(compact){compact.text=raw;return compact;}
  if(analysis.candidates.length && (analysis.approximateAction||!fieldFromText(readAssignment(analysis.text)?.field||''))) {
    const s=clarify(raw,undefined,'Você quis dizer qual campo?');
    const assignment=readAssignment(analysis.text)||(analysis.value?{value:analysis.value,field:''}:null);
    s.choices=analysis.candidates.map(id=>({id,label:velEditableFields.find(d=>d.id===id)?.aliases[0]||id,message:assignment?`Altere ${velEditableFields.find(d=>d.id===id)?.aliases[0]} para ${assignment.value}`:`Editar ${id}`}));
    return s;
  }
  const residence=analysis.text.match(/^(?:eu )?moro (?:em|na|no) (.+)$/iu);if(residence)return textValue(velCatalog.find(d=>d.id==='address')!,raw,residence[1]);
  const assignedCourse=readAssignment(analysis.text);
  if(assignedCourse&&fieldFromText(assignedCourse.field)?.id==='courses'&&/^(?:mude|altere|atualize|troque|corrija)\b/.test(normalize(analysis.text))){
    const s=clarify(raw,'courses',resume.courses.length?'Quer alterar o nome de um curso existente ou substituí-lo por outro?':'Não há curso para alterar. Informe um curso novo no card ou use “Adicione o curso”.');
    const id=referencedId(resume.courses,'',options.dialogue?.selected?.courses);
    if(id)s.choices=[{id:'rename',label:'Alterar nome',message:`Mude o nome do curso ${id} para ${assignedCourse.value}`},{id:'replace',label:'Substituir curso',message:`Substitua o curso ${id} por ${assignedCourse.value}`}];
    return s;
  }
  if(/^(?:quero )?(?:deixar|tornar|melhorar)(?: meu| o)? curriculo mais profissional$/.test(normalize(analysis.text))){const s=clarify(raw,undefined,'Quer melhorar o visual ou o texto do currículo?');s.choices=[{id:'visual',label:'Visual',message:'Editar visual'},{id:'text',label:'Resumo profissional',message:'Melhore meu resumo'}];return s;}
  const s=interpretLegacySegment(analysis.text,resume);s.text=raw;
  if(s.kind==='conversation'&&!canUseLiteralAnswer(raw)){
    const n=normalize(raw);
    if(!hasThirdParty(raw)&&!/[?]\s*$/.test(raw)&&!/^(?:nao|nunca|se|caso|como|qual|quais|quando|onde|por que)\b/.test(n))return {...clarify(raw,undefined,'Não consegui separar os dados dessa frase. Informe o campo e o valor desejados.','unsupported'),requiresExtraction:true};
  }
  return needLanguageLevel(s,resume);
}
function continuePending(message:string,resume:ResumeData,dialogue:DialogueContext<VelEdit>,options:NaturalOptions):Segment<VelEdit>|undefined {
  const p=dialogue.pending;if(!p)return;
  const n=normalize(message).replace(/[.!?…]+$/u,'');
  const accept=(s:Segment<VelEdit>)=>p.fingerprint&&p.fingerprint!==fingerprint(resume,p)?clarify(message,p.target,'Esse item mudou desde o pedido. Faça a alteração novamente escolhendo o item atual.','stale_context'):s;
  if(p.slot==='value'){
    const descriptor=velCatalog.find(d=>d.id===p.target&&['text','email','phone','age','enum','url'].includes(d.extractor));
    const value=message;
    const a=analyzeMessage(message);
    const prose=descriptor?.id==='summary'&&canUseLiteralAnswer(message,'summary')&&!a.explicit&&!a.condition&&!a.negated&&!a.reason;
    if(descriptor&&(isFreeIntakeAnswer(message)||prose||descriptor.extractor==='url'&&/^https:\/\//.test(message))&&(descriptor.id!=='name'||nameFromAnswer(literalValue(value),true)||nameSpellingHint(value))&&(descriptor.id!=='jobTitle'||looksLikeRole(value)))return accept(textValue(descriptor,message,value));
    return;
  }
  if(p.slot==='collection'){
    const labels:Record<string,string>={courses:'cursos',experiences:'experiencias',education:'formacoes',languages:'idiomas',skills:'habilidades'};
    const index=p.targetIds?.findIndex(id=>id===n||labels[id]===n||labels[id]?.replace(/s$/,'')===n)??-1;
    if(index>=0&&p.options?.[index])return interpretVelSegment(p.options[index],resume,{...options,dialogue:{...dialogue,focus:p.targetIds![index] as DialogueContext['focus']}});
    return;
  }
  if(p.slot==='level') {
    const level=levelChoices.find(l=>normalize(l)===n.replace(/^(?:sou |tenho (?:o )?nivel |nivel (?:e )?|meu nivel e )/,''));if(!level)return;
    return accept(edit(message,p.target,p.operations.map(e=>e.op==='language'&&!e.remove&&!e.level?{...e,level:level as 'Básico'}:e)));
  }
  if(p.slot==='confirm'&&/^(?:sim|pode|adicione|confirmo)$/.test(n))return accept(edit(message,p.target,p.operations));
  if(p.slot==='jobTitle'&&isFreeIntakeAnswer(message)&&looksLikeRole(message))return accept(edit(message,p.target,p.operations.map(e=>e.op==='experience_add'?{...e,fields:{...e.fields,jobTitle:message.trim()}}:e)));
  if(p.slot==='company'&&isFreeIntakeAnswer(message))return accept(edit(message,p.target,p.operations.map(e=>e.op==='experience_add'?{...e,fields:{...e.fields,company:message.trim()}}:e)));
  if(p.slot==='target'&&['courses','experiences','education'].includes(p.target)) {
    const rows=(resume[p.target as 'courses'|'experiences'|'education'] as Array<{id:string;startDate?:string;endDate?:string;completionDate?:string}>).filter(item=>p.targetIds?.includes(item.id));
    const ordinal={primeira:0,primeiro:0,segunda:1,segundo:1,terceira:2,terceiro:2}[n]??(/^\d{1,2}$/.test(n)?Number(n)-1:undefined);
    const year=n.match(/^(?:a |o )?(?:de )?(\d{4})$/)?.[1];
    const dated=year?rows.filter(item=>[item.startDate,item.endDate,item.completionDate].some(date=>date?.includes(year))):[];
    const id=p.targetIds?.includes(message.trim())?message.trim():/^(?:ultima|ultimo)$/.test(n)?rows.at(-1)?.id:ordinal!==undefined?rows[ordinal]?.id:dated.length===1?dated[0].id:undefined;
    if(!id){if(!year&&ordinal===undefined)return;const s=clarify(message,p.target,dated.length>1?'Esse ano aparece em mais de uma opção. Escolha o item pela posição ou pelo botão.':'Essa opção não corresponde aos itens encontrados. Escolha um dos itens abaixo.','ambiguous_target');s.pending=p;s.choices=rows.map((item,index)=>({id:item.id,label:itemChoiceLabel(item,index),message:item.id}));return accept(s);}
    const selected={...dialogue.selected,[p.target]:id},reference=p.options?.[0];
    const replaced=reference?p.message.replace(reference,`${p.target==='courses'?'curso':p.target==='education'?'formação':'experiência'} ${id}`):p.message;
    return accept(interpretVelSegment(replaced,resume,{...options,dialogue:{...dialogue,selected}}));
  }
}

/** Split only at a new action; never on the conjunction inside a name/address/value. */
export function splitVelMessage(message: string): string[] {
  const serviceParts=splitVelDiscountMessage(message);
  if(serviceParts.length>1)return serviceParts.flatMap(splitVelMessage);
  message=stripCommandGreeting(message);
  const scalarNames=velCatalog.filter(d=>['text','email','phone','age','enum','url'].includes(d.extractor)).flatMap(d=>d.aliases).map(escape).sort((a,b)=>b.length-a.length).join('|');
  const postposed=message.match(new RegExp(`^(.*? (?:no|na) (?:${scalarNames}))\\s+e\\s+(.+ (?:no|na) (?:${scalarNames})[.!]*)$`,'iu'));
  if(postposed)return [postposed[1],postposed[2]];
  const assertions='(?:eu )?(?:sou|estou) (?:solteir[oa]|casad[oa]|divorciad[oa]|vi[uú]v[oa]|com .+? anos?(?: de idade)?)';
  const declarative=`(?:o |a )?(?:meu |minha )?(?:${scalarNames})(?=\\s+(?:(?:que|onde|pelo qual|pela qual)\\b[^;\\n]{0,160}?\\s+)?(?:é|eh|era|foi|se chama|deve ser)\\s+)`;
  const boundaries=new RegExp(`(?:;\\s*|\\n+|\\s+(?:e(?: depois)?|mas)\\s+|,\\s*(?:(?:e|mas)\\s+)?)(?=(?:${requestPrefixPattern}{0,4}(?:nao |não )?(?:${qrAction} (?:(?:o|meu|o meu) )?(?:qr|codigo qr)|${action}|${remove}|${spokenActionPattern}|coloka|substitua|copie|mantenha|escreva|gere|melhore|reescreva|revise|quanto|qual|como|${declarative}|meu (?:nome|cargo|telefone|whatsapp|zap|e-?mail|endereço|estado civil)|minha idade|${assertions}|(?:o |a )?(?:cor|modelo|template|layout)(?= (?:para|pra|como|em)\\b|\\s*[:,=]\\s*\\S|\\s+[-–—]\\s+\\S)|(?:o |a )?(?:estado civil|idade|cnh)(?=\\s+\\S|\\s*[:,=]\\s*\\S)|(?:o |a )?(?:e-mail|email|telefone) (?:é|e|como|para)|tenho|moro))(?![\\p{L}\\p{N}_]))`,'giu');
  const parts:string[]=[];let start=0,cursor=0,quote='';
  const matches=[...message.matchAll(boundaries)];
  for(const [index,match] of matches.entries()) {
    const at=match.index!;
    for(let i=cursor;i<at;i++) {
      const c=message[i];
      if(quote && c===quote && message[i-1]!=='\\') quote='';
      else if(!quote && (c==='"'||c==='“'||c==='‘'||(c==="'" && (i===0 || /[\s:=]/.test(message[i-1]))))) quote=c==='“'?'”':c==='‘'?'’':c;
    }
    cursor=at+match[0].length;
    if(quote) continue;
    if(/^(?:por favor|por gentileza|gentileza|favor)$/iu.test(message.slice(start,at).trim()))continue;
    const following=message.slice(cursor,matches[index+1]?.index??message.length);
    // A newly recognized spoken verb inside a value is not another request
    // without a field, e.g. "Rua Muda e Altera" or "Melhora contínua".
    if(new RegExp(`^${requestPrefixPattern}{0,4}(?:nao |não )?(?:${spokenActionPattern})(?![\\p{L}\\p{N}_])`,'iu').test(following)&&!fieldFromText(following))continue;
    const preceding=message.slice(start,at).trim(),assignment=readAssignment(preceding),field=assignment?fieldFromText(assignment.field)?.id:compactAssignment(preceding)?.target||fieldFromText(preceding)?.id;
    if(field==='summary'&&/^escreva exatamente\s*:/iu.test(following))continue;
    // Uncertainty qualifies the proposed role; splitting it off would commit
    // the first half before the user has chosen a definite value.
    if(field==='jobTitle'&&/^n[aã]o (?:tenho certeza|sei)\b/iu.test(following))continue;
    if(['name','jobTitle','address','summary','experiences.description'].includes(field||'')&&new RegExp(`^${requestPrefixPattern}{0,4}(?:nao |não )?(?:${action}|${remove})(?![\\p{L}\\p{N}_])`,'iu').test(following)&&!fieldFromText(following))continue;
    // Text revision details inherit the explicitly requested text field. Other
    // field commands remain separate and keep their own authorization.
    if(generationTarget(preceding)&&generationContinuation(message.slice(cursor,matches[index+1]?.index??message.length)))continue;
    // A bare scalar after "e" is an assignment only in a scalar command. In free
    // text it may be part of an address/name; require an explicit delimiter/action.
    if(['name','jobTitle','address','summary','experiences.description'].includes(field||'')&&/^(?:o |a )?(?:idade|estado civil|cnh|cor|modelo|template|layout)\s+(?!(?:é|e|eh|como|para|pra|em)\b)/iu.test(message.slice(cursor)))continue;
    parts.push(message.slice(start,at).trim());start=cursor;
  }
  parts.push(message.slice(start).trim());return parts.filter(Boolean);
}
/** Copies observe earlier contact commands, and share their atomic group. */
function bindContactCopies(segments:Segment<VelEdit>[],resume:ResumeData):Segment<VelEdit>[] {
  const attempts=new Map<string,{index:number;value?:string}>(),merged=new Set<number>();
  for(let index=0;index<segments.length;index++){
    const s=segments[index],copy=contactCopy(analyzeMessage(s.text).literalText);
    if(copy){
      const source=attempts.get(copy.source);
      if(source){
        const previous=segments[source.index];
        if(!source.value||previous.kind!=='edit'||validateEditGroup(resume,previous.operations)){
          Object.assign(s,clarify(s.text,copy.target,'Não copiei o número porque o pedido anterior não forneceu um telefone válido.','invalid_value'));
        }else{
          previous.operations.push({op:'set',field:copy.target,value:source.value});previous.text+=` e ${s.text}`;merged.add(index);
          attempts.set(copy.target,{index:source.index,value:source.value});continue;
        }
      }
    }
    const assignments=s.kind==='edit'?s.operations.filter(e=>e.op==='set'&&['phone','whatsappPhone'].includes(e.field)):[];
    for(const op of assignments)if(op.op==='set')attempts.set(op.field,{index,value:op.value});
    if(!assignments.length&&(s.target==='phone'||s.target==='whatsappPhone'))attempts.set(s.target,{index});
  }
  return segments.filter((_,index)=>!merged.has(index));
}
export async function interpret(request: InterpretRequest<ResumeData>, options: { embed?: Embed; bank?: SemanticBank; signal?: AbortSignal; extraction?:unknown; extractionFallback?:boolean } = {}): Promise<InterpretResult<VelEdit>> {
  if (request.domain !== 'vel.resume' || request.catalogVersion !== VEL_CATALOG_VERSION) throw new Error('Catálogo ou domínio incompatível.');
  if (!request.message.trim() || request.message.length > 4000) throw new Error('Mensagem vazia ou acima de 4000 caracteres.');
  const now=request.requestedAt??Date.now();
  const dialogue=touchIntentDialogue(request.dialogue as DialogueContext<VelEdit>||{session:'api',revision:0,touchedAt:now},now);
  const originalMessage=request.message;
  const validatedPlan=options.extraction===undefined?null:validateExtractionPlan(options.extraction,originalMessage);
  if(options.extraction!==undefined&&!validatedPlan)throw new Error('Extração sem evidência válida.');
  const suppliedPlan=options.extractionFallback?null:validatedPlan;
  // Social messages are not pending slot values, corrections or intake answers.
  if(resolveVelGreetingReply(request.message)||resolveVelDiscountReply(request.message))return {version:VEL_CATALOG_VERSION,segments:[segment(request.message,'conversation')],dialogue:{...dialogue,touchedAt:now},groups:[]};
  if(/^(?:eu )?(?:sou|estou|tenho)\b/iu.test(trimRequest(request.message))&&/\?\s*$/.test(request.message))return {version:VEL_CATALOG_VERSION,segments:[segment(request.message,'conversation')],dialogue,groups:[]};
  let correction=suppliedPlan?null:request.message.match(/^n[aã]o(?:,\s*(?:[eé]\s+)?|\s+[eé]\s+)(.+)$/iu);
  if(correction){
    const value=trimRequest(correction[1]),analysis=analyzeMessage(correction[1]);
    if(/^(?:eu )?(?:sou|estou|tenho)\b/iu.test(value)&&/\?\s*$/.test(correction[1]))return {version:VEL_CATALOG_VERSION,segments:[segment(request.message,'conversation')],dialogue,groups:[]};
    const control=/^(?:esquece|esqueca|cancela|cancelar|deixa pra la)\b/.test(normalize(value))||!!undoCommand(value);
    if(analysis.explicit||analysis.negated||analysis.condition||analysis.reason||control||extractLocalValues(correction[1]).length){request={...request,message:correction[1].trim()};correction=null;}
    else if(/\?\s*$/.test(correction[1])||!isFreeIntakeAnswer(value)&&!/^https:\/\//.test(value)){
      const target=dialogue.pending?.target||(dialogue.lastTargets?.length===1?dialogue.lastTargets[0]:undefined);
      const s=clarify(request.message,target,'Qual é o valor correto? Informe somente o valor ou um comando completo.','invalid_value');
      if(velCatalog.some(d=>d.id===target&&['text','email','phone','age','enum','url'].includes(d.extractor))&&(!dialogue.pending||dialogue.pending.slot==='value')){
        const p=dialogue.pending||{message:request.message,target:target!,slot:'value' as const,operations:[]};
        if(!dialogue.pending)p.fingerprint=fingerprint(request.context,p);
        s.pending=p;dialogue.pending=p;
      }
      return {version:VEL_CATALOG_VERSION,segments:[s],dialogue,groups:[]};
    }
    else request={...request,message:value};
  }
  const normalized=normalize(trimRequest(request.message));
  const undo=undoCommand(request.message);
  if(/^(?:esquece|esqueca|cancela|cancelar|deixa pra la)(?:,? deixa como estava)?$/.test(normalized)||dialogue.pending&&undo?.leave)return {version:VEL_CATALOG_VERSION,segments:[segment(request.message,'ignore',undefined,[],'Pedido pendente cancelado.')],dialogue:{...dialogue,pending:undefined,queued:undefined,touchedAt:now},control:'cancel'};
  if(undo?.message==='Desfazer')return {version:VEL_CATALOG_VERSION,segments:[],dialogue:{...dialogue,touchedAt:now},control:'undo'};
  if(undo)return undoRequest(undo.message,request.context,dialogue,now);
  const continuation=suppliedPlan?undefined:continuePending(request.message,request.context,dialogue,request);
  const correctedUrl=correction&&dialogue.lastTargets?.length===1&&/^https:\/\//.test(request.message)?velCatalog.find(d=>d.id===dialogue.lastTargets![0]&&d.extractor==='url'):undefined;
  let segments = suppliedPlan?suppliedPlan.candidates.map(c=>({...compileExtractedValue(originalMessage,c,request.context,{...request,dialogue}),evidence:'semantic' as const})):continuation?[continuation]:correctedUrl?[textValue(correctedUrl,originalMessage,request.message)]:splitVelMessage(request.message).flatMap(text => coordinatedLanguages(text,request.context)||[interpretVelSegment(text, request.context,{...request,dialogue})]);
  if(!segments.length)segments=[segment(originalMessage,'conversation')];
  if(!suppliedPlan&&!segments.some(s=>s.kind==='edit'||s.kind==='generate')&&hasUnresolvedStructure(originalMessage))segments[0].requiresExtraction=true;
  // Context supplies a missing target only for a bare value. An explicit field,
  // including a clarification or card request, keeps its own interpretation.
  const bareCorrection=!suppliedPlan&&!continuation&&segments.every(s=>s.kind==='conversation')?correction:null;
  if(bareCorrection&&dialogue.lastTargets?.length===1&&velCatalog.find(d=>d.id===dialogue.lastTargets![0]&&['text','email','phone','age','enum','url'].includes(d.extractor))){
    const d=velCatalog.find(d=>d.id===dialogue.lastTargets![0])!,value=trimRequest(bareCorrection[1]);
    segments=[!canUseLiteralAnswer(value,d.id)?{...clarify(request.message,undefined,'Informe o campo e somente o valor que deseja corrigir.','unsupported'),requiresExtraction:true}:d.id==='name'&&!nameFromAnswer(literalValue(value),true)&&!nameSpellingHint(value)?clarify(request.message,'name','Informe o nome correto por extenso.','invalid_value'):textValue(d,request.message,value)];
  }
  else if(bareCorrection&&dialogue.lastTargets?.length===1&&dialogue.lastTargets[0].includes('.')){
    const [parent,field]=dialogue.lastTargets[0].split('.');
    if(parent==='style'&&['color','template'].includes(field))segments=[styleValue(request.message,field==='color'?'cor':'modelo',trimRequest(bareCorrection[1]))];
    else if(['courses','education','experiences'].includes(parent)){
      const collection=parent as 'courses'|'education'|'experiences',id=dialogue.selected?.[parent];
      segments=id&&request.context[collection].some(item=>item.id===id)?[{...edit(request.message,parent,[{op:parent==='courses'?'course_update':parent==='education'?'education_update':'experience_update',id,changes:{[field]:trimRequest(bareCorrection[1])}} as VelEdit]),subfield:dialogue.lastTargets[0]}]:[clarify(request.message,parent,'Escolha novamente o item que deseja corrigir.')];
    }else segments=[clarify(request.message,parent,'Informe o campo que deseja corrigir.')];
  }
  else if(bareCorrection&&dialogue.lastTargets?.length){const s=clarify(request.message,undefined,'Qual dos campos do último pedido deseja corrigir?');s.choices=dialogue.lastTargets.map(id=>({id,label:velEditableFields.find(d=>d.id===id)?.aliases[0]||id,message:`Altere ${velEditableFields.find(d=>d.id===id)?.aliases[0]||id} para ${trimRequest(bareCorrection[1])}`}));segments=[s];}
  if(segments.every(s=>s.kind==='conversation')&&request.intake&&['name','jobTitle'].includes(request.intake)&&isFreeIntakeAnswer(request.message)&&(request.intake==='name'?nameFromAnswer(literalValue(request.message))||nameSpellingHint(request.message):looksLikeRole(request.message)&&normalize(request.message)!==normalize(request.context.personalInfo.name)))segments=[textValue(velCatalog.find(d=>d.id===request.intake)!,request.message,request.message)];
  if(!suppliedPlan)for(const s of segments){
    // An ordinal identifies an existing item. An unrecognized correction must
    // never fall through to the older parser's permissive course creation.
    if(s.kind==='edit'&&s.operations.some(op=>op.op==='course_add')&&request.context.courses.length&&referenceIn(s.text)&&!/\b(?:adicione|adicionar|inclua|incluir|novo curso|outro curso)\b/iu.test(s.text))Object.assign(s,{...clarify(s.text,'courses','Não consegui separar a alteração do curso. Informe o campo e o valor desejados.','unsupported'),requiresExtraction:true});
  }
  if(options.extractionFallback&&validatedPlan){
    let cursor=0;
    segments=segments.flatMap(s=>{
      const start=originalMessage.indexOf(s.text,cursor);
      if(start<0)return [s];
      cursor=start+s.text.length;
      if(!requiresLocalExtraction([s]))return [s];
      const values=validatedPlan.candidates.filter(c=>c.start>=start&&c.end<=cursor);
      return values.length?values.map(c=>({...compileExtractedValue(originalMessage,c,request.context,{...request,dialogue}),evidence:'semantic' as const})): [s];
    });
  }
  if(validatedPlan){
    const merged:Segment<VelEdit>[]=[];
    for(const s of segments){
      const op=s.kind==='edit'&&s.operations.length===1?s.operations[0]:undefined;
      if(op&&(op.op==='experience_update'||op.op==='education_update'||op.op==='course_update')){
        const previous=merged.find(old=>old.kind==='edit'&&old.evidence==='semantic'&&s.evidence==='semantic'&&old.operations.length===1&&old.operations[0].op===op.op&&'id' in old.operations[0]&&old.operations[0].id===op.id);
        const before=previous?.operations[0];
        if(previous&&before&&'changes' in before&&!Object.entries(op.changes).some(([key,value])=>key in before.changes&&(before.changes as Record<string,string>)[key]!==value)){
          before.changes={...before.changes,...op.changes};
          previous.extractions=[...(previous.extractions||[previous.extraction!]),s.extraction!];previous.subfield=undefined;continue;
        }
      }
      merged.push(s);
    }
    segments=merged;
  }
  segments=bindContactCopies(segments,request.context);
  const assigned=new Map<string,Set<string>>();
  for(const s of segments)for(const op of s.operations)for(const [key,value]of assignments(op)){const values=assigned.get(key)||new Set<string>();values.add(value);assigned.set(key,values);}
  for(const s of segments)if(s.operations.some(op=>assignments(op).some(([key])=>(assigned.get(key)?.size||0)>1)))Object.assign(s,clarify(s.text,s.target,'Você informou valores diferentes para o mesmo campo. Qual devo usar?'));
  for (const current of segments) {
    if (!options.embed || !options.bank || options.bank.version !== VEL_CATALOG_VERSION || !['clarify','open'].includes(current.kind)) continue;
    if (options.signal?.aborted) break;
    try {
      const analysis=analyzeMessage(current.text,velEditableFields);
      if(current.pending||current.choices?.length||['condition','stale_context','invalid_value'].includes(current.issue||'')||analysis.condition||analysis.reason||blockedSemanticMessage(current.text))continue;
      const [vector] = await options.embed([semanticQuery(current.text,options.bank.queryVersion ?? 1)], options.signal);
      const ranks = rank(vector, options.bank), best = ranks[0];
      if (!best || best.score < best.threshold || best.score <= best.negative || best.score - (ranks[1]?.score ?? -1) < best.margin) continue;
      const assignment = readAssignment(current.text);
      const explicitDescriptor=assignment?fieldFromText(assignment.field):undefined;
      const subfield=current.subfield||analysis.subfield||(explicitDescriptor?.id.includes('.')?explicitDescriptor.id:undefined);
      if(subfield&&subfield.split('.')[0]!==best.id.split('.')[0])continue;
      const descriptor = velEditableFields.find(d => d.id === (subfield||best.id));
      if (!descriptor) continue;
      // A semantic target still needs a literal value with an explicit delimiter.
      const candidate = assignment ? descriptorValue(descriptor,current.text,assignment.value,assignment.field,request.context) : segment(current.text, 'open', descriptor.id);
      if (current.target && current.target !== descriptor.id.split('.')[0]) continue;
      if(descriptor.id==='skills'&&assignment&&!/habilidade|competencia|aptidao/.test(normalize(assignment.field)))continue;
      if(descriptor.id.includes('.')&&!analysis.subfield)continue;
      Object.assign(current, needLanguageLevel(candidate,request.context), { evidence: 'semantic', similarity: best.score });
    } catch { /* Rules/cards survive unavailable or incompatible models. */ }
  }
  for (const current of segments) {
    if (current.kind !== 'edit') continue;
    const reason = validateEditGroup(request.context,current.operations);
    if (reason) Object.assign(current,clarify(current.text,current.target,reason,'invalid_value'));
  }
  for(const s of segments){const descriptor=velCatalog.find(d=>d.id===s.target&&['text','email','phone','age','enum','url'].includes(d.extractor));if(descriptor&&!s.pending&&!s.choices?.length&&s.issue!=='ambiguous_target'&&['clarify','open'].includes(s.kind)){s.pending={message:s.text,target:descriptor.id,slot:'value',operations:[]};s.pending.fingerprint=fingerprint(request.context,s.pending);}}
  const newPendings=segments.flatMap(s=>s.pending?[s.pending]:[]);
  if(newPendings.length){
    const previous=dialogue.pending;
    const queued=[...newPendings.slice(1),...(previous&&!continuation&&!newPendings.some(p=>p.message===previous.message)?[previous]:[]),...(dialogue.queued||[])];
    const pendingKey=(p:PendingIntent<VelEdit>)=>JSON.stringify([p.message,p.target,p.slot,p.operations,p.targetIds,p.options]);
    dialogue.pending=newPendings[0];dialogue.queued=queued.filter((p,i)=>pendingKey(p)!==pendingKey(dialogue.pending!)&&queued.findIndex(other=>pendingKey(other)===pendingKey(p))===i).slice(0,12);
    if(queued.length>12)segments.push(clarify(request.message,undefined,'Há pedidos pendentes demais. Conclua os anteriores e envie os demais novamente.'));
    for(const s of segments)if(s.pending&&s.pending!==dialogue.pending)delete s.choices;
  }
  else if(continuation||segments.some(s=>s.kind==='edit'&&s.target===dialogue.pending?.target)){
    dialogue.pending=dialogue.queued?.shift();
    if(dialogue.pending){const p=dialogue.pending,s=clarify(p.message,p.target,p.slot==='level'?`Qual é seu nível em ${(p.operations.find(e=>e.op==='language'&&!e.remove) as {language:string})?.language||'outro idioma'}?`:'Complete os dados do próximo pedido.');s.pending=p;if(p.slot==='level')s.choices=levelChoices.map(l=>({id:l,label:l,message:l}));segments.push(s);}
  }
  dialogue.touchedAt=now;
  const preferred=analyzeMessage(request.message,velEditableFields).preferredName;if(preferred&&preferred.length<=70)dialogue.preferredName=preferred;
  const targets=[...new Set(segments.filter(s=>s.kind==='edit').flatMap(s=>[...(s.extractions?.length?s.extractions.map(e=>e.field):s.target?[s.subfield||s.target]:[]),...s.operations.flatMap(e=>e.op==='set'&&['phone','whatsappPhone'].includes(e.field)?[e.field]:[])]))];if(targets.length)dialogue.lastTargets=targets;
  const focused=segments.filter(s=>s.target&&['courses','experiences','education','languages','skills'].includes(s.target)).at(-1)?.target;if(focused)dialogue.focus=focused as DialogueContext['focus'];
  // Grammar parses individual clauses (and may remove a correction prefix).
  // Public evidence always indexes the complete, unchanged user message.
  if(!suppliedPlan){
    let cursor=0;
    for(const s of segments){
      if(!s.extraction||s.evidence==='semantic')continue;
      const at=originalMessage.indexOf(s.text,cursor),c=s.extraction;
      if(at>=0&&originalMessage.slice(at+c.start,at+c.end)===c.value){s.extraction={...c,start:at+c.start,end:at+c.end};cursor=at+s.text.length;}
      else delete s.extraction;
    }
  }
  return { version: VEL_CATALOG_VERSION, segments,dialogue,continued:!!continuation,groups:segments.flatMap((s,i)=>s.kind==='edit'?[{id:`g${i}`,atomic:true as const,segment:i,operations:s.operations}]:[]) };
}
export function cardFor(target?: string): VelOpenStep | undefined { return velCatalog.find(d => d.id === target?.split('.')[0])?.card as VelOpenStep | undefined; }
