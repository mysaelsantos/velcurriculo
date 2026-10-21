import { extractionFields, fieldInHeader, groundedCandidate, hasThirdParty, outsideQuotes, referenceIn, validateExtractionPlan, type ExtractionPlan } from './extraction.js';
import { normalize } from './index.js';

/** A trained local span head paired with its immutable encoder. No external API. */
export interface SlotModel {
  version:1|2; strategy:'span-head-schema-target-v1'|'typed-bio-v2'; encoder:string;
  encoderSha256:string; tokenizerSha256:string; dimension:384; hidden:number;
  labels:string[]; threshold:number;
  decoding?:'factorized-bio-v2';fieldThreshold?:number;
  weights:{w1:number[][];b1:number[];w2:number[][];b2:number[]};
}
export function validateSlotModel(value:unknown,encoder:string):SlotModel {
  const m=value as SlotModel;
  const vector=(v:unknown,n:number):v is number[]=>Array.isArray(v)&&v.length===n&&v.every(x=>typeof x==='number'&&Number.isFinite(x));
  const fields=new Set(extractionFields.map(d=>d.id));
  const legacy=m?.version===1&&m.strategy==='span-head-schema-target-v1'&&JSON.stringify(m.labels)===JSON.stringify(['O','B-value','I-value']);
  const typed=m?.version===2&&m.strategy==='typed-bio-v2'&&Array.isArray(m.labels)&&m.labels.length>=3&&m.labels.length<=101&&m.labels.length%2===1&&m.labels[0]==='O'
    &&new Set(m.labels).size===m.labels.length&&m.labels.slice(1).every((label,i)=>typeof label==='string'&&label.startsWith(i%2?'I-':'B-')&&fields.has(label.slice(2))&&(i%2===0||label.slice(2)===m.labels[i].slice(2)));
  if(!m||(!legacy&&!typed)||m.encoder!==encoder||m.dimension!==384||!Number.isInteger(m.hidden)||m.hidden<1||m.hidden>256
    ||m.decoding!==undefined&&(m.version!==2||m.decoding!=='factorized-bio-v2'||typeof m.fieldThreshold!=='number'||m.fieldThreshold<.5||m.fieldThreshold>1)
    ||!Number.isFinite(m.threshold)||m.threshold<.8||m.threshold>1
    ||!vector(m.weights?.b1,m.hidden)||!vector(m.weights?.b2,m.labels.length)||!Array.isArray(m.weights.w1)||m.weights.w1.length!==m.hidden||m.weights.w1.some(w=>!vector(w,768))
    ||!Array.isArray(m.weights.w2)||m.weights.w2.length!==m.labels.length||m.weights.w2.some(w=>!vector(w,m.hidden)))throw new Error('Extrator local incompatível.');
  return m;
}
/** Alignment fails closed rather than guessing when token normalization cannot be reversed. */
export function alignSlotTokens(text:string,pieces:string[]):Array<[number,number]>|null {
  let normalized='',offset=0;
  const starts:number[]=[],ends:number[]=[];
  // Normalize a base character together with its combining marks. Normalizing
  // each code point separately loses canonical composition (e.g. e + acute).
  for(const match of text.matchAll(/\P{M}\p{M}*|\p{M}+/gu)){const char=match[0],part=char.normalize('NFKC');normalized+=part;for(let i=0;i<part.length;i++){starts.push(offset);ends.push(offset+char.length);}offset+=char.length;}
  let cursor=0;const result:Array<[number,number]>=[];
  for(const token of pieces){
    if(['<s>','</s>','<pad>','[CLS]','[SEP]','[PAD]'].includes(token)){result.push([0,0]);continue;}
    if(token==='<unk>'||token==='[UNK]')return null;
    const piece=token.replace(/^▁/u,'');
    if(!piece){let at=cursor;while(at<normalized.length&&/\s/u.test(normalized[at]))at++;result.push(at<normalized.length?[starts[at],ends[at]]:[0,0]);continue;}
    const at=normalized.indexOf(piece,cursor);
    if(at<0||normalized.slice(cursor,at).trim())return null;
    const start=starts[at],end=ends[at+piece.length-1];
    if(text.slice(start,end).normalize('NFKC')!==piece)return null;
    result.push([start,end]);cursor=at+piece.length;
  }
  return normalized.slice(cursor).trim()?null:result;
}
export interface PredictedSlot {start:number;end:number;field?:string;}
export function predictSlots(model:SlotModel,hidden:ArrayLike<number>,offsets:Array<[number,number]>):PredictedSlot[] {
  const n=offsets.length,d=384;
  if(hidden.length!==n*d||n>128)return [];
  const mean=new Float64Array(d);
  for(let i=0;i<n;i++)for(let j=0;j<d;j++)mean[j]+=hidden[i*d+j]/n;
  const norm=(v:ArrayLike<number>)=>Math.max(1e-9,Math.sqrt(Array.from(v).reduce((s,x)=>s+x*x,0)));
  const meanNorm=norm(mean);for(let j=0;j<d;j++)mean[j]/=meanNorm;
  const x=new Float64Array(d*2);x.set(mean,d);
  const spans:Array<PredictedSlot&{score:number;fieldScores?:number[]}>=[];let active:typeof spans[number]|undefined;
  for(let i=0;i<n;i++){
    const token=Array.from({length:d},(_,j)=>hidden[i*d+j]),denom=norm(token);
    for(let j=0;j<d;j++)x[j]=token[j]/denom;
    const z=model.weights.w1.map((w,k)=>{let sum=model.weights.b1[k];for(let j=0;j<768;j++)sum+=w[j]*x[j];return Math.tanh(sum);});
    const logits=model.weights.w2.map((w,k)=>{let sum=model.weights.b2[k];for(let j=0;j<model.hidden;j++)sum+=w[j]*z[j];return sum;});
    const max=Math.max(...logits),exps=logits.map(v=>Math.exp(v-max)),sum=exps.reduce((a,b)=>a+b,0);
    const probabilities=exps.map(p=>p/sum);
    const factorized=model.decoding==='factorized-bio-v2';
    const bio=factorized?[probabilities[0],probabilities.reduce((s,p,j)=>s+(j%2===1?p:0),0),probabilities.reduce((s,p,j)=>s+(j>0&&j%2===0?p:0),0)]:undefined;
    const label=bio?bio.indexOf(Math.max(...bio)):logits.indexOf(max),confidence=bio?bio[label]:probabilities[label],[start,end]=offsets[i];
    if(end<=start||label===0){if(active){spans.push(active);active=undefined;}continue;}
    const name=model.labels[label],field=model.version===2&&!factorized?name.slice(2):undefined;
    const begin=factorized||model.version===1?label===1:name.startsWith('B-');
    const fieldScores=factorized?Array.from({length:(model.labels.length-1)/2},(_,j)=>probabilities[1+2*j]+probabilities[2+2*j]):undefined;
    if(model.version===2&&!begin&&(!active||!factorized&&active.field!==field))return [];
    if(begin||!active){if(active)spans.push(active);active={start,end,score:confidence,field,fieldScores};}
    else{active.end=end;active.score=Math.min(active.score,confidence);if(fieldScores)for(let j=0;j<fieldScores.length;j++)active.fieldScores![j]+=fieldScores[j];}
  }
  if(active)spans.push(active);
  if(spans.length>12||spans.some(s=>s.score<model.threshold))return [];
  for(const s of spans)if(s.fieldScores){
    const best=Math.max(...s.fieldScores),total=s.fieldScores.reduce((a,b)=>a+b,0);
    // A literal field in the user's sentence can resolve an uncertain neural
    // type. Implicit destinations still require a reliable learned type.
    s.field=best/total>=(model.fieldThreshold??.7)?model.labels[1+2*s.fieldScores.indexOf(best)].slice(2):undefined;
  }
  return spans.map(({start,end,field})=>({start,end,field}));
}
export function predictSlotSpans(model:SlotModel,hidden:ArrayLike<number>,offsets:Array<[number,number]>):Array<[number,number]> {
  return predictSlots(model,hidden,offsets).map(s=>[s.start,s.end]);
}
/** Resolve a predicted span against catalog/context; no invented or rewritten values. */
export function planFromSlotSpans(text:string,spans:Array<[number,number]>):ExtractionPlan|null {
  return planFromSlots(text,spans.map(([start,end])=>({start,end})));
}
export function planFromSlots(text:string,spans:PredictedSlot[]):ExtractionPlan|null {
  const normalized=normalize(outsideQuotes(text));
  if(hasThirdParty(text)||/\?\s*$/.test(text)||/\bnao (?:autorizei|quero|pretendo|confirmo|coloque|troque|altere|mude|preencha)\b|\b(?:caso|talvez|em duvida|nao tenho certeza|nao sei)\b|^(?:se|nunca)\b/.test(normalized))return null;
  // This model proposes assignments only. Other speech acts keep their normal
  // parser and must never be reinterpreted as permission to save a value.
  if(/\b(?:remova|remove|remover|exclua|exclui|excluir|apague|apaga|apagar|retire|retira|retirar|tire|tira|tirar|limpe|limpa|limpar|delete|deletar)\b|\bnao (?:use|registre|salve|inclua|adicione|informe)\b/.test(normalized))return null;
  spans=spans.map(s=>{let {end}=s;while(end>s.start&&/[.!…,\s]/u.test(text[end-1]))end--;return {...s,end};});
  // SentencePiece may start a new B segment inside the same contiguous value.
  // Join only adjacent evidence with compatible types and no intervening words.
  const joined:PredictedSlot[]=[];
  for(const slot of spans){
    const previous=joined.at(-1);
    if(previous&&slot.start>=previous.start&&slot.end>=previous.end&&(!previous.field||!slot.field||previous.field===slot.field)&&!text.slice(previous.end,slot.start).trim()){
      previous.end=slot.end;previous.field ||= slot.field;
    }else joined.push({...slot});
  }
  spans=joined;
  const candidates=[];let previous=0;
  for(const [i,span]of spans.entries()){
    const {start,end}=span;
    if(!Number.isInteger(start)||!Number.isInteger(end)||start<previous||end<=start||end>text.length)return null;
    // Never accept part of a word, even if the isolated fragment looks valid.
    const word=(char:string)=>/[\p{L}\p{N}]/u.test(char);
    if(start>0&&word(text[start-1])&&word(text[start])||end<text.length&&word(text[end-1])&&word(text[end]))return null;
    const prefix=text.slice(previous,start),before=prefix.split(/[;.!?]\s+|\n+/u).at(-1)||prefix;
    const between=text.slice(end,spans[i+1]?.start??text.length);
    const coordinatedDate=spans[i+1]?.field?.endsWith('Date')&&span.field?.split('.')[0]===spans[i+1]?.field?.split('.')[0]&&/^\s+e\s+(?:sa[ií]|terminei|conclu[ií]|comecei|entrei)\s+em\s*$/iu.test(between);
    const after=coordinatedDate?'':between.split(/[;.!]|,?\s+e\s+(?:meu|minha|para|o |a )/iu)[0];
    // Remaining noun-phrase words are evidence of a clipped value. Recognized
    // postposed field binders and courtesy suffixes are outside the value.
    if(after.trim()&&!/^[,:\s]*(?:como|para|pra|ao|na|no|que|obrigad[oa]|por favor|por gentileza)\b/iu.test(after))return null;
    const preceding=candidates.at(-1);
    const inheritedParent=preceding?.reference&&preceding.field.split('.')[0]===span.field?.split('.')[0]&&!/[;.!?\n]/u.test(prefix)?preceding.field.split('.')[0]:undefined;
    const explicit=fieldInHeader(before,inheritedParent)||fieldInHeader(after);
    if(span.field&&explicit&&span.field!==explicit&&span.field.split('.')[0]!==explicit)return null;
    const field=span.field||explicit;
    if(!field)return null;
    const c=groundedCandidate(text,field,text.slice(start,end),before||after,start);
    if(!c||c.start!==start||c.end!==end)return null;
    c.reference=referenceIn(before)||referenceIn(after)||
      (preceding?.field.split('.')[0]===field.split('.')[0]&&!/[;.!?\n]/u.test(prefix)?preceding.reference:undefined);
    candidates.push(c);previous=end;
  }
  // A model must not silently omit another explicitly requested field in a
  // separate clause. Keep the complete request pending if a clause is missing.
  let clauseStart=0;
  const unquoted=outsideQuotes(text);
  const boundaries=[...unquoted.matchAll(/[;\n]|[.!?]\s+|,?\s+e\s+/giu)].filter(b=>{
    if(!/\be\b/iu.test(b[0]))return true;
    const rest=unquoted.slice(b.index!+b[0].length);
    const header=rest.match(/^(.{1,160}?)(?:[:=]|\s+(?:é|eh|era|foi|para|como)\s+)/iu)?.[1];
    return !!header&&!!fieldInHeader(header);
  });
  const ends=[...boundaries,{index:text.length,0:''}];
  for(const [i,boundary]of ends.entries()){
    const clauseEnd=boundary.index!,clause=text.slice(clauseStart,clauseEnd);
    const field=fieldInHeader(clause);
    if(field&&!candidates.some(c=>c.start<clauseEnd&&c.end>clauseStart)){
      const nextStart=clauseEnd+boundary[0].length,nextEnd=ends[i+1]?.index??text.length;
      const continuation=candidates.find(c=>c.start>=nextStart&&c.end<=nextEnd&&c.field===field);
      if(!continuation||fieldInHeader(text.slice(nextStart,continuation.start)))return null;
    }
    clauseStart=clauseEnd+boundary[0].length;
  }
  return candidates.length?validateExtractionPlan({version:1,candidates},text):null;
}
