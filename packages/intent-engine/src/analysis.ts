import { normalize, type Descriptor } from './index.js';
import { resolveVelGreetingReply } from '../../../shared/velConversation.js';
import { roleFromDeclaration } from '../../../shared/velRole.js';
import { canUseLiteralAnswer } from './extraction.js';

export interface MessageAnalysis {
  original: string;
  text: string;
  /** Structural corrections applied, before command aliases are normalized. */
  literalText: string;
  action?: 'assign' | 'remove' | 'replace' | 'copy' | 'keep';
  field?: string;
  subfield?: string;
  reference?: string;
  value?: string;
  valueSpan?: [number, number];
  negated: boolean;
  correction: boolean;
  condition: boolean;
  explicit: boolean;
  preferredName?: string;
  candidates: string[];
  approximateAction?:boolean;
  reason?: string;
}
const assignWords = ['coloque','colocar','altere','alterar','mude','muda','mudar','troque','troca','trocar','atualize','atualiza','atualizar','defina','definir','preencha','preencher','ajuste','ajustar','registre','registrar','adicione','adicionar','inclua','incluir','corrija','corrigir','bote','bota','ponha','use','usar','deixe','deixar','salve','insira'];
const known = new Map([['coloka','coloque'],['idadde','idade'],['templete','template']]);
// Reviewed spoken forms, never an approximate correction of a literal value.
const spokenActions: Record<string,string> = {
  muda:'mude',mudasse:'mude',troca:'troque',trocasse:'troque',altera:'altere',alterasse:'altere',
  coloca:'coloque',colocasse:'coloque',atualiza:'atualize',atualizasse:'atualize',
  define:'defina',definisse:'defina',preenche:'preencha',preenchesse:'preencha',
  ajusta:'ajuste',ajustasse:'ajuste',registra:'registre',registrasse:'registre',
  adiciona:'adicione',adicionasse:'adicione',inclui:'inclua',incluisse:'inclua',
  corrige:'corrija',corrigisse:'corrija',remove:'remova',removesse:'remova',
  retira:'retire',retirasse:'retire',tira:'tire',tirasse:'tire',apaga:'apague',apagasse:'apague',
  exclui:'exclua',excluisse:'exclua',limpa:'limpe',limpasse:'limpe',
  substitui:'substitua',substituisse:'substitua',copia:'copie',copiasse:'copie',
  mantem:'mantenha',mantivesse:'mantenha',deixa:'deixe',deixasse:'deixe',
  usa:'use',usasse:'use',salva:'salve',salvasse:'salve',insere:'insira',inserisse:'insira',
  ativa:'ative',ativasse:'ative',desativa:'desative',desativasse:'desative',
  liga:'ligue',ligasse:'ligue',desliga:'desligue',desligasse:'desligue',
  mostra:'mostre',mostrasse:'mostre',oculta:'oculte',ocultasse:'oculte',
  escreve:'escreva',escrevesse:'escreva',reescreve:'reescreva',reescrevesse:'reescreva',
  gera:'gere',gerasse:'gere',melhora:'melhore',melhorasse:'melhore',
  revisa:'revise',revisasse:'revise',adapta:'adapte',adaptasse:'adapte',
};
export const spokenActionPattern = Object.keys(spokenActions).concat(['mantém','incluísse','excluísse','substituísse']).join('|');
export const requestPrefixPattern = '(?:(?:por favor|por gentileza|gentileza|favor)[,:\\s]+|(?:eu )?(?:quero|queria|preciso|gostaria)(?: de)? que (?:(?:você|voce|vc) )?|(?:eu )?(?:quero|queria|preciso|gostaria de)\\s+|(?:(?:você|voce|vc) )?(?:pode|poderia|consegue|conseguiria)\\s+)';
const commandAfterGreeting=new RegExp(`^(?:(?:oi{1,3}|ol[aá]|opa|e a[ií]|bom dia|boa tarde|boa noite)(?:[, ]+vel)?(?:[, ]+tudo (?:bem|bom|certo))?|(?:muito )?obrigad[oa]|valeu|sim|ok)(?:[, ]+vel)?[,!.?…]*\\s+(?=${requestPrefixPattern}{0,4}(?:n[aã]o\\s+)?(?:${assignWords.join('|')}|${spokenActionPattern}|desfa[cç]a|desfaz|desfazer|reverta|reverte|reverter|volte|volta|voltar|retorne|retornar|remova|remover|retire|retirar|tire|tirar|apague|apagar|exclua|excluir|substitua|copie|mantenha|ative|ativar|desative|desativar|ligue|ligar|desligue|desligar|mostre|mostrar|oculte|ocultar|exiba|exibir|esconda|esconder|habilite|habilitar|desabilite|desabilitar|escreva|gere|melhore|reescreva|revise|meu|minha|me chamo|tenho|sou|estou)\\b)`,'iu');
export const stripCommandGreeting=(message:string)=>message.trim().replace(commandAfterGreeting,'');
/** Only command/field text may be approximated. Literal values are never passed here. */
export function damerauLevenshtein(a: string, b: string): number {
  const rows = Array.from({length:a.length+1},()=>Array<number>(b.length+1).fill(0));
  for(let i=0;i<=a.length;i++)rows[i][0]=i;
  for(let j=0;j<=b.length;j++)rows[0][j]=j;
  for(let i=1;i<=a.length;i++)for(let j=1;j<=b.length;j++) {
    rows[i][j]=Math.min(rows[i-1][j]+1,rows[i][j-1]+1,rows[i-1][j-1]+Number(a[i-1]!==b[j-1]));
    if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])rows[i][j]=Math.min(rows[i][j],rows[i-2][j-2]+1);
  }
  return rows[a.length][b.length];
}
export function fieldCandidates(text:string, descriptors:Descriptor[]):string[] {
  const words=normalize(text).split(/[^a-z]+/).filter(w=>w.length>=4);
  let best=Infinity;const found=new Set<string>();
  for(const d of descriptors)for(const alias of d.aliases) {
    const a=normalize(alias);if(!/^[a-z]{4,}$/.test(a))continue;
    for(const word of words) {
      const limit=word.length<=5?1:2;
      if(Math.abs(word.length-a.length)>limit)continue;
      const distance=damerauLevenshtein(word,a);
      if(distance===0||distance>limit)continue;
      if(distance<best){best=distance;found.clear();}
      if(distance===best)found.add(d.id);
    }
  }
  return [...found];
}
export function trimIntentRequest(message:string):string {
  let text=stripCommandGreeting(message);
  // A greeting is discourse only when a complete command follows. It may also
  // be a literal name/summary, so never strip it from an assignment value.
  // Correction discourse is not a value. Strip only reviewed introductions;
  // the command gate still handles negation, conditions and unknown actions.
  const correctionIntro=/^(?:eu )?(?:quis dizer|quero dizer|queria dizer|na verdade)(?:,)?\s+(?:para\s+)?/iu;
  const prefix=new RegExp(`^${requestPrefixPattern}`,'iu');
  for(let i=0;i<4;i++){const next=text.replace(prefix,'').replace(correctionIntro,'');if(next===text)break;text=next;}
  // A trailing politeness/question tag is discourse, only outside quoted values.
  const tail=outsideQuotes(text).match(/,\s*(?:por favor|por gentileza|pode ser|t[aá] bom|tudo bem)[.!?…]*$/iu);
  if(tail)text=text.slice(0,tail.index);
  text=text.replace(/[.!?…]+$/u,'').replace(/[, ]+por favor$/iu,'').trim();
  return text;
}
const correctionPattern=/^(?<prefix>(?:meu nome|minha idade|meu cargo|meu endereço|meu telefone|meu estado civil))\s+n[aã]o\s+[eé]\s+.+?,\s*(?:mas\s+)?[eé]\s+(?<value>.+)$/iu;
function outsideQuotes(text:string):string {
  let quote='',out='';
  for(let i=0;i<text.length;i++){const c=text[i];if(quote){out+=' ';if(c===quote&&text[i-1]!=='\\')quote='';}
    else if(c==='"'||c==='“'||c==='‘'||c==="'"&&(i===0||/[\s:=]/.test(text[i-1]))){quote=c==='“'?'”':c==='‘'?'’':c;out+=' ';}
    else out+=c;}
  return out;
}
/** Structural interpretation precedes extraction. Offsets refer to the original text. */
export function analyzeMessage(message:string, descriptors:Descriptor[]=[]):MessageAnalysis {
  let text=trimIntentRequest(message);
  text=text.replace(/^((?:n[aã]o|nunca)\s+)?([\p{L}]+)\b/iu,(_all,negation:string|undefined,verb:string)=>(negation||'')+(spokenActions[normalize(verb)]||verb));
  const result:MessageAnalysis={original:message,text,literalText:text,negated:false,correction:false,condition:false,explicit:false,candidates:[]};
  const n=normalize(outsideQuotes(text));
  result.condition=/\b(?:se (?:voce|achar|for|ficar|puder)|caso|talvez|se necessario|dependendo)\b/.test(n);
  if(result.condition){result.reason='Essa alteração depende de uma condição. Confirme o valor que deseja usar.';return result;}
  // A self-declared job goal names its own target, even during another intake
  // step or after “Não, ...”. Never treat its wrapper as a literal field value.
  const role = /\?\s*$/.test(message) ? undefined : roleFromDeclaration(text)
    ?? roleFromDeclaration(stripCommandGreeting(message).replace(/[.!…]+$/u, '').trim());
  if(role !== undefined)text=`Meu cargo é ${role}`;
  const preferred=text.match(/,?\s+mas\s+prefiro\s+ser\s+chamad[oa]\s+de\s+(.+)$/iu);
  if(preferred&&/^(?:mas|,)/.test(outsideQuotes(text).slice(preferred.index).trim())){result.preferredName=preferred[1].trim().replace(/^[“"]|[”"]$/g,'');text=text.slice(0,preferred.index).trim();}
  const correction=text.match(correctionPattern);
  if(correction?.groups&&outsideQuotes(text).match(correctionPattern)){text=`${correction.groups.prefix} é ${correction.groups.value}`;result.correction=true;}
  const marital=text.match(/^(?:eu )?n[aã]o sou\s+(?:casad[oa]|solteir[oa]|divorciad[oa]|vi[uú]v[oa]),?\s*(?:mas )?sou\s+(casad[oa]|solteir[oa]|divorciad[oa]|vi[uú]v[oa])$/iu);
  if(marital){text=`Meu estado civil é ${marital[1]}`;result.correction=true;}
  // A separately negated instruction must not become part of a literal value.
  const negativeInstruction='(?:nao|não) (?:(?:quero|desejo|preciso|gostaria de) (?:que (?:(?:voce|você) )?)?)?(?:desfa[cç]a|desfaz|desfazer|reverta|reverte|reverter|volte|volta|voltar|retorne|retornar|ativ\\w*|desativ\\w*|lig\\w*|deslig\\w*|ocult\\w*|mostr\\w*|exib\\w*|escond\\w*|habilit\\w*|desabilit\\w*|alter\\w*|mud\\w*|tro\\w*|rem\\w*|apag\\w*|col\\w*|atual\\w*|adic\\w*|excl\\w*|retir\\w*|tir\\w*|limp\\w*|substit\\w*|copi\\w*|defin\\w*|inclu\\w*|corr\\w*|preench\\w*|ajust\\w*|registr\\w*|ponh\\w*|insir\\w*|salv\\w*|deix\\w*|aprimore|reformule|revise|revisar|melhore|melhorar|reescreva|reescrever|escreva|escrever|gere|gerar|adapte|adaptar|use|usar)';
  const negatedTail=outsideQuotes(text).match(new RegExp(',?\\s+(?:mas|e)\\s+'+negativeInstruction+'\\b','iu'));
  if(negatedTail)text=text.slice(0,negatedTail.index).trim();
  result.negated=new RegExp('^(?:'+negativeInstruction+'|nunca)\\b','iu').test(text);
  result.explicit=/^(?:ativ\w+|desativ\w+|lig\w+|deslig\w+|ocult\w+|mostr\w+|exib\w+|escond\w+|habilit\w+|desabilit\w+|col\w+|alter\w+|mud\w+|tro\w+|atual\w+|def\w+|preen\w+|ajust\w+|reg\w+|adic\w+|incl\w+|corr\w+|bot\w+|pon\w+|use|deixe|salv\w+|insir\w+|rem\w+|ret\w+|tir\w+|excl\w+|apag\w+|limp\w+|substit\w+|copi\w+|manten\w+|manter|meu|minha|me chamo|tenho)\b/.test(normalize(text));
  result.explicit ||= /^(?:eu )?(?:sou|estou) (?:solteir[oa]|casad[oa]|divorciad[oa]|viuv[oa]|com .+ anos?(?: de idade)?)$/.test(normalize(text));
  const normalized=normalize(text);
  result.action=/^(?:rem|ret|tir|excl|apag|limp)/.test(normalized)?'remove':/^substit/.test(normalized)?'replace':/^copi/.test(normalized)?'copy':/^(?:manten|manter)/.test(normalized)?'keep':result.explicit?'assign':undefined;
  // Locate the assignment boundary before correcting approved aliases.
  result.literalText=text;
  const boundary=text.match(/\s+(?:para|pra|como|em|é|eh|agora é)\s+|\s*[:=]\s*/iu);
  let head=boundary?text.slice(0,boundary.index):text;
  const tail=boundary?text.slice(boundary.index!+boundary[0].length):'';
  head=head.replace(/^coloka\b/iu,'coloque');
  const fieldAlias=new RegExp(`^((?:(?:${assignWords.join('|')}|editar)\\s+)?(?:(?:o meu|a minha|o|a|meu|minha)\\s+)?)(idadde|templete)\\b`,'iu');
  head=head.replace(fieldAlias,(_all,prefix:string,alias:string)=>prefix+known.get(normalize(alias))!);
  if(boundary){result.value=tail;const start=message.lastIndexOf(tail);if(start>=0)result.valueSpan=[start,start+tail.length];}
  result.text=head+(boundary?boundary[0]+tail:'');
  const first=normalize(head).split(' ')[0];
  if(boundary&&first.length>=4&&!assignWords.includes(first)&&!first.match(/^(?:remov|retir|apag|excl|limp|substit|copi|manten|meu|minha|minhas|tenho|moro|no|na)/)){
    const limit=first.length<=5?1:2;
    if(assignWords.some(w=>Math.abs(first.length-w.length)<=limit&&damerauLevenshtein(first,w)<=limit)){
      const fieldText=normalize(head).slice(first.length).trim().replace(/^(?:o|a|meu|minha)\s+/,'');
      result.candidates=[...new Set(descriptors.filter(d=>d.aliases.some(alias=>normalize(alias)===fieldText)).map(d=>d.id))];
      result.approximateAction=true;result.explicit=true;
    }
  }
  const prefix=normalize(head).replace(new RegExp(`^(?:${assignWords.join('|')})\\s+`),'').replace(/^(?:o|a|meu|minha|o meu|a minha)\s+/,'');
  const exact=descriptors.flatMap(d=>d.aliases.map(a=>({id:d.id,a:normalize(a)}))).filter(x=>prefix===x.a).sort((a,b)=>b.a.length-a.a.length)[0];
  if(exact){result.field=exact.id.split('.')[0];result.subfield=exact.id.includes('.')?exact.id:undefined;}
  else if(boundary&&result.explicit&&!result.approximateAction){result.candidates=fieldCandidates(prefix,descriptors);}
  if(/\b(?:nao e|mas e)\b/.test(normalize(tail))&&!result.correction&&!/^[“"].*[”"]$/.test(tail))result.reason='Há valores contraditórios. Qual deles devo usar?';
  return result;
}

/** Bare intake answers must never swallow a command or a professional narrative. */
export function isFreeIntakeAnswer(message:string):boolean {
  if(resolveVelGreetingReply(message))return false;
  const n=normalize(message).replace(/[.!?…]+$/u,'');
  const analysis=analyzeMessage(message);
  return canUseLiteralAnswer(message)&&!/^(?:oi|ola|opa|bom dia|boa tarde|boa noite|obrigad[oa]|valeu|sim|ok|certo|beleza|entendi|tudo bem|nao sei)$/.test(n)&&!analysis.explicit&&!analysis.condition&&!analysis.reason&&!analysis.negated&&!/^(?:trabalhei|atuei|nao|se|caso|esquece|desfaca|deixa|qual|como)\b/.test(n)&&!/[?=:]/.test(message)&&!message.includes('\n');
}
