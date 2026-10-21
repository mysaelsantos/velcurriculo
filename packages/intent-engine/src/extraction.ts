import catalog from '../catalog.json';
import { normalize, type Descriptor, type Segment } from './index.js';
import { roleFromDeclaration } from '../../../shared/velRole.js';

/** Offsets always refer to the user's original UTF-16 string, never a rewritten prompt. */
export interface ExtractedValue {
  field: string;
  value: string;
  start: number;
  end: number;
  reference?: string;
  qualifier?: string;
  subject: 'self' | 'third_party' | 'unknown';
  assertion: 'affirmed' | 'denied' | 'conditional' | 'question';
}
export interface ExtractionPlan { version: 1; candidates: ExtractedValue[]; }
export function requiresLocalExtraction<O>(segments:Segment<O>[]):boolean {
  return segments.some(s=>s.requiresExtraction||(['conversation','clarify'].includes(s.kind)&&!s.pending&&!s.choices?.length&&!['condition','stale_context','invalid_value'].includes(s.issue||'')));
}
export const extractionFields: Descriptor[] = [
  ...catalog.fields as Descriptor[],
  ...Object.entries(catalog.subfields).map(([id, field]) => ({ ...catalog.fields.find(d => d.id === id.split('.')[0])!, id, aliases: field.aliases, limit: field.limit })) as Descriptor[],
];
const allowedFields = new Set(extractionFields.map(d => d.id));
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function mentions(text: string, alias: string) { return new RegExp(`(?:^|[^\\p{L}\\p{N}])${esc(normalize(alias))}(?=$|[^\\p{L}\\p{N}])`, 'u').test(normalize(text)); }
export function outsideQuotes(text: string) {
  let quote = '',slashes=0,output='';
  // Iterate UTF-16 units so masking never changes evidence offsets, even after emoji.
  for(let i=0;i<text.length;i++){
    const char=text[i],escaped=slashes%2===1;
    if(quote){output+=' ';if(char===quote&&!escaped)quote='';}
    else if(char==='"'||char==='“'||char==='‘'||char==="'"&&(i===0||/[\s:=]/u.test(text[i-1]))){quote=char==='“'?'”':char==='‘'?'’':char;output+=' ';}
    else output+=char;
    slashes=char==='\\'?slashes+1:0;
  }
  return output;
}
export function hasThirdParty(text: string) {
  return /\b(?:meu|minha|seu|sua) (?:irmao|irma|pai|mae|amig[oa]|filh[oa]|colega|marido|esposa|chefe)\b/.test(normalize(outsideQuotes(text)));
}
export function hasUnresolvedStructure(message:string):boolean {
  const n=normalize(outsideQuotes(message));
  if(hasThirdParty(message)||/[?]\s*$/.test(message)||/^(?:nao (?:mude|altere|coloque|troque)|nunca|se|caso|como|qual|quais|quanto|quando|onde|por que)\b/.test(n)||/\b(?:talvez|se necessario|se voce|se achar)\b/.test(n))return false;
  return /\b(?:continua sendo|passou a ser|pelo qual|pela qual|quem|onde|completei|nasci|fiquei|conclui|terminei|semana passada|prefiro informar|em relacao ao?|ficar registrado|apareca como|conste como)\b|\bque\b.+\b(?:e|eh|era|foi|seria|constar|aparecer)\b|\bnao e\b.+\b(?:pode registrar|mas e|e sim)\b/.test(n);
}
export function referenceIn(text: string): string | undefined {
  return text.match(/\b(?:(?:primeir[oa]|segund[oa]|terceir[oa]|[uú]ltim[oa]|mais recente|ess[ae]|est[ae])\s+(?:experi[eê]ncia|forma[cç][aã]o|curso)|(?:experi[eê]ncia|forma[cç][aã]o|curso)\s+(?:primeir[oa]|segund[oa]|terceir[oa]|[uú]ltim[oa]|mais recente))\b/iu)?.[0]
    || text.match(/\b(?:experi[eê]ncia|forma[cç][aã]o|curso)\s+(?:na|no|da|do)\s+.+$/iu)?.[0];
}
export function fieldInHeader(header: string, parentHint?:string): string | undefined {
  const n = normalize(header);
  const parent = /\bexperiencia\b/.test(n) ? 'experiences' : /\bformacao\b/.test(n) ? 'education' : /\bcurso\b/.test(n) ? 'courses' : ['experiences','education','courses'].includes(parentHint||'')?parentHint:undefined;
  if (parent) {
    if(parent==='experiences'&&/\b(?:fazia|faco|atividades|responsabilidades)\b/.test(n))return 'experiences.description';
    const map: Record<string, string> = parent === 'experiences'
      ? { empresa: 'company', empregador: 'company', cargo: 'jobTitle', funcao: 'jobTitle', cidade: 'location', local: 'location', descricao: 'description', atividades: 'description', responsabilidades: 'description', inicio: 'startDate', fim: 'endDate', saida: 'endDate' }
      : parent === 'education'
        ? { instituicao: 'institution', escola: 'institution', faculdade: 'institution', universidade: 'institution', grau: 'degree', titulo: 'degree', nome: 'degree', formacao: 'degree', inicio: 'startDate', fim: 'endDate', conclusao: 'endDate' }
        : { instituicao: 'institution', escola: 'institution', nome: 'name', titulo: 'name', ano: 'completionDate', conclusao: 'completionDate' };
    // The section label is less specific than an explicitly supplied subfield.
    const found = Object.entries(map).find(([alias]) => alias !== 'formacao' && mentions(n, alias)) || (parent === 'education' && mentions(n, 'formacao') ? ['formacao', 'degree'] : undefined);
    if (found) return `${parent}.${found[1]}`;
  }
  const hits = extractionFields.filter(d => !d.id.includes('.') && d.aliases.some(alias => mentions(header, alias)))
    .sort((a, b) => Math.max(...b.aliases.filter(alias => mentions(header, alias)).map(alias => alias.length)) - Math.max(...a.aliases.filter(alias => mentions(header, alias)).map(alias => alias.length)));
  if (mentions(header, 'linkedin')) return 'linkedin';
  if (/\bwhats(?:app| app)?\b|\bzap\b/.test(n)) return 'whatsappPhone';
  if (/\bcategoria\b/.test(n) && /\b(?:cnh|habilitacao)\b/.test(n)) return 'cnh';
  if (/\bsituacao conjugal\b/.test(n)) return 'maritalStatus';
  if (hits[0]?.id === 'style') return /\b(?:cor|tonalidade)\b/.test(n) ? 'style.color' : /\b(?:modelo|template|layout)\b/.test(n) ? 'style.template' : undefined;
  if (!hits.length && /\b(?:ingles|espanhol|frances|alemao|italiano|portugues|libras)\b/.test(n)) return 'languages';
  return hits[0]?.id;
}

/** A pending text slot is not permission to consume an unrecognized sentence. */
export function canUseLiteralAnswer(message: string, target?: string, assigned=false): boolean {
  const t = message.trim();
  if (/^(?:"[\s\S]*"|“[\s\S]*”)$/u.test(t)) return true;
  const n = normalize(outsideQuotes(t));
  if(!assigned&&/^(?:(?:eu )?(?:nao|nunca)\s+)?(?:desfaca|desfazer|desfaz|reverta|reverter|reverte|volte|volta|voltar|retorne|retornar)\b/.test(n))return false;
  if (!assigned&&hasThirdParty(t)||/\?\s*$/.test(t)||/^(?:eu )?nao (?:autorizei|quero|pretendo|confirmo|coloque|troque|altere|mude|preencha)\b|^(?:caso|talvez)\b/.test(n)) return false;
  if(!assigned&&(/^(?:valeu|obrigad[oa])\b/.test(n)||/^(?:o|a|os|as)\s/iu.test(t)&&/\b\p{Ll}+(?:eceu|aram|eram|iram|avam)\b/u.test(t)))return false;
  const relation = /\b(?:que|onde|pelo qual|pela qual)\b.+\b(?:e|eh|era|foi|seria|sou|estou|esta|apareca|conste|se chama|deve|constar|aparecer)\b|\b(?:meu|minha)\b.+\b(?:e|eh|era|foi|seria)\b/.test(n)
    || /\b(?:prefiro informar|em relacao ao?|ficar registrado|apareca como|conste como)\b/.test(n)
    || /^(?:e|eh)\b.+\bque\b/.test(n)
    || !!fieldInHeader(t)&&(/\b(?:informacao|dado|valor|campo|preencher|registre)\b/.test(n)||/[:;=]/.test(t));
  const assertion = /^(?:hoje |atualmente |na verdade,? )?(?:(?:eu )?(?:sou|estou|to|tenho|moro|resido|procuro|busco|trabalhei|trabalhava|trabalho|atuei|fiquei|faco|conclui|terminei|comecei|completei|fiz|possuo|nasci|pretendo|recebo|uso|confirmo)|as pessoas|quem|pode|poderia|quero|queria|gostaria|preciso|acabei de|na |no )\b/.test(n)
    || !!fieldInHeader(t.match(/^(.+?)\s+(?:é|eh|era|foi)\s+/iu)?.[1] || '');
  if (target === 'summary' || target === 'experiences.description') {
    // Actual prose is allowed; an explicit declaration of another field is not.
    if (!relation && !/^(?:(?:eu )?(?:pretendo|recebo|confirmo|prefiro)|as pessoas|quem)\b/.test(n)&&!fieldInHeader(t.match(/^(.+?)\s+(?:é|eh|era|foi)\s+/iu)?.[1] || '')) return true;
  }
  return !relation && !assertion;
}

export function groundedCandidate(raw: string, field: string, literal: string, header = '', offset?:number): ExtractedValue | undefined {
  let value = literal.trim().replace(/[.!…]+$/u, '').trim();
  if (field === 'jobTitle') value = value.replace(/^(?:de|como|para)\s+/iu, '');
  if (!value) return undefined;
  const start = offset??raw.lastIndexOf(value);
  if (start < 0||raw.slice(start,start+value.length)!==value) return undefined;
  const hn = normalize(outsideQuotes(header)), vn = normalize(outsideQuotes(value));
  const assertion: ExtractedValue['assertion'] = /\?\s*$/.test(raw) ? 'question'
    : /\b(?:nao e|nao era|nao foi)\b/.test(hn)||/^(?:nao (?!,)|nunca )/.test(normalize(raw)) ? 'denied'
      : /\b(?:talvez|se necessario|se voce|se achar|nao sei|nao tenho certeza)\b/.test(normalize(outsideQuotes(raw))) || (!['summary', 'experiences.description'].includes(field) && /\bou\b/.test(vn)) ? 'conditional' : 'affirmed';
  return { field, value, start, end: start + value.length, reference: referenceIn(header), qualifier: header, subject: hasThirdParty(header) ? 'third_party' : 'self', assertion };
}

/** Shared declarative grammar over the field catalog; values are never normalized here. */
export function extractLocalValues(raw: string): ExtractedValue[] {
  const source = raw.trim().replace(/^(?:n[aã]o,\s*(?:[eé]\s+)?|(?:na verdade|quis dizer),?\s+)/iu, '');
  if (/^(?:n[aã]o |nunca |se |caso |como |qual |quais |quanto |quando |onde |por que )/iu.test(source)) return [];
  let match: RegExpMatchArray | null;
  const emit = (field: string, value: string, header = source.slice(0, source.lastIndexOf(value))) => {
    const result = groundedCandidate(raw, field, value, header); return result ? [result] : [];
  };
  const role=roleFromDeclaration(source.replace(/[.!…]+$/u,''));
  if(role!==undefined)return emit('jobTitle',role);
  // Literal content is distinct from a request to generate or improve prose.
  match = source.match(/^(?:no|na) (.+?),\s*(?:escreva|coloque|registre) exatamente\s*:\s*(.+)$/iu);
  if (match) { const field = fieldInHeader(match[1]); if (field) return emit(field, match[2], match[1]); }
  match = source.match(/^(?:(?:voc[eê] )?(?:pode |poderia )?(?:coloque|colocar|bote|informe|preencha|registre|registrar|use)\s+)?(.+?)\s+(?:no|na)\s+(.+)$/iu);
  if (match) {
    const header=normalize(match[2]).replace(/[.!…]+$/u,'').replace(/^(?:meu|minha|o|a) /,'');
    const descriptor=extractionFields.find(d=>!d.id.includes('.')&&['text','email','phone','age','enum','url'].includes(d.extractor)&&d.aliases.some(a=>normalize(a)===header));
    if(descriptor)return emit(descriptor.id,match[1],match[2]);
  }
  if (/^(?:mude|mudar|altere|alterar|troque|trocar|atualize|coloque|colocar|adicione|inclua|remova|exclua|apague|escreva|melhore|corrija|revise|gere)\b/iu.test(source)) return [];
  match = source.match(/^(.+?)\s+(?:[eé]|eh|era|foi|se chama|se chamava|deve ser|vai ser)\s+(.+)$/iu);
  if (match) {
    const field = fieldInHeader(match[1]);
    const n = normalize(match[1]);
    // Direct assignments stay with existing precise parsers. Declarative headers
    // may contain relative clauses and qualifiers shared by every descriptor.
    if (field && (/\b(?:que|onde|pelo qual|pela qual|atual|contato|profissional|correto|categoria|numero|link|situacao|texto|desejad[oa]|pretendid[oa])\b/.test(n) || /^(?:o |a )/.test(n))) return emit(field, match[2], match[1]);
  }
  match = source.match(/^(?:hoje |atualmente )?(?:eu )?(?:moro|resido) (?:em|na|no) (.+)$/iu);
  if (match) return emit('address', match[1]);
  match = source.match(/^(?:(?:hoje |atualmente )?(?:eu )?(?:estou|t[oô]) com|acabei de completar|(?:eu )?completei)\s+(.+? anos?)(?: de idade)?[.!]*$/iu);
  if (match) return emit('age', match[1]);
  match = source.match(/^atualmente (?:eu )?sou (.+)$/iu);
  if (match && /^(?:casad[oa]|solteir[oa]|divorciad[oa]|vi[uú]v[oa])[.!]*$/iu.test(match[1])) return emit('maritalStatus', match[1]);
  match = source.match(/^(?:eu )?(?:sou habilitad[oa]|(?:minha )?habilita[cç][aã]o [eé]) nas categorias? (.+)$/iu);
  if (match) return emit('cnh', match[1]);
  match = source.match(/^(?:pode )?me chamar no (WhatsApp|zap)\s+(.+)$/iu);
  if (match) return emit('whatsappPhone', match[2]);
  match = source.match(/^(.+?),\s*(comecei(?: a estudar)?|entrei|sa[ií]|terminei|conclu[ií]) em (.+)$/iu);
  if (match) {
    const parent = /experi[eê]ncia/iu.test(match[1]) ? 'experiences' : /forma[cç][aã]o/iu.test(match[1]) ? 'education' : /curso/iu.test(match[1]) ? 'courses' : undefined;
    if (parent) return emit(`${parent}.${parent === 'courses' ? 'completionDate' : /^(?:comecei|entrei)/iu.test(match[2]) ? 'startDate' : 'endDate'}`, match[3], match[1]);
  }
  match = source.match(/^(?:meu )?objetivo(?: profissional)? [eé] (?:conseguir|obter) (?:uma )?(?:vaga|emprego|oportunidade) (?:como|de|para) (.+)$/iu);
  if (match) return emit('jobTitle', match[1]);
  return [];
}

/** Fail the whole plan on unsupported fields, fabricated evidence or unbounded output. */
export function validateExtractionPlan(raw: unknown, message: string): ExtractionPlan | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const plan = raw as Partial<ExtractionPlan>;
  if (plan.version !== 1 || !Array.isArray(plan.candidates) || plan.candidates.length > 12) return null;
  const candidates: ExtractedValue[] = [];
  for (const c of plan.candidates) {
    if (!c || !allowedFields.has(c.field) || typeof c.value !== 'string' || !c.value.trim() || c.value.length > 1500
      || !Number.isInteger(c.start) || !Number.isInteger(c.end) || c.start < 0 || c.end <= c.start || c.end > message.length || message.slice(c.start, c.end) !== c.value
      || !['self', 'third_party', 'unknown'].includes(c.subject) || !['affirmed', 'denied', 'conditional', 'question'].includes(c.assertion)) return null;
    if (c.reference !== undefined && (typeof c.reference !== 'string' || !c.reference || !message.includes(c.reference))) return null;
    if (c.qualifier !== undefined && (typeof c.qualifier !== 'string' || !message.includes(c.qualifier))) return null;
    if(c.qualifier&&message.indexOf(c.qualifier)>c.start&&fieldInHeader(c.qualifier)!==c.field)return null;
    candidates.push({ field: c.field, value: c.value, start: c.start, end: c.end, subject: c.subject, assertion: c.assertion, ...(c.reference ? { reference: c.reference } : {}), ...(c.qualifier ? { qualifier: c.qualifier } : {}) });
  }
  return { version: 1, candidates };
}
