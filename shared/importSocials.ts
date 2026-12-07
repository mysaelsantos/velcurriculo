import type {ResumeData,QrLink} from '../types.js';
import {QR_PLATFORMS,getQrPlatform,MAX_QR_TOTAL,normalizeQrUrl} from './qrPlatforms.js';
import {getResumeQrEntries,buildWhatsappQrUrl} from './qrContract.js';
import {safeWebLink} from './webLinks.js';

export interface ImportedSocial {id:string;raw:string;platform?:string;url?:string;issue?:string;resumeId?:string}
const domains:Record<string,string[]>={linkedin:['linkedin.com'],whatsapp:['wa.me','api.whatsapp.com'],instagram:['instagram.com'],facebook:['facebook.com','fb.com'],tiktok:['tiktok.com'],x:['x.com','twitter.com'],threads:['threads.com','threads.net'],telegram:['t.me','telegram.me'],youtube:['youtube.com','youtu.be'],linktree:['linktr.ee'],googledrive:['drive.google.com','docs.google.com'],notion:['notion.so','notion.site'],behance:['behance.net'],dribbble:['dribbble.com'],figma:['figma.com'],pinterest:['pinterest.com'],github:['github.com'],gitlab:['gitlab.com'],stackoverflow:['stackoverflow.com'],discord:['discord.gg','discord.com'],twitch:['twitch.tv'],spotify:['open.spotify.com'],medium:['medium.com']};
const aliases=new Map<string,string>([['linkedin','linkedin'],['linkedln','linkedin'],['linked in','linkedin'],['whatsapp','whatsapp'],['whats app','whatsapp'],...QR_PLATFORMS.filter(p=>p.id!=='site').flatMap(p=>[p.id,p.name,...p.aliases.filter(a=>!['git','portfolio','links','video','canal','codigo','repositorio','pdf','design','comunidade','servidor','blog','artigos','musica','podcast','live','stream'].includes(a))].map(a=>[a.toLowerCase(),p.id] as [string,string]))]);
const labelPattern=[...aliases.keys()].sort((a,b)=>b.length-a.length).map(a=>a.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|');
const handlePatterns:Record<string,RegExp>={github:/^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/,instagram:/^[a-zA-Z0-9._]{1,30}$/,x:/^[a-zA-Z0-9_]{1,15}$/,youtube:/^[\p{L}\p{N}][\p{L}\p{N}_.·-]{1,28}[\p{L}\p{N}]$/u};
const validHandle=(platform:string,value:string)=>(handlePatterns[platform]||/^[a-zA-Z0-9._-]{1,60}$/).test(value)&&!(platform==='github'&&value.includes('--'));
const qrCount=(resume:ResumeData)=>getResumeQrEntries({...resume,qrLinks:[]}).length+(resume.qrLinks?.filter(link=>link.enabled!==false).length||0);
export function socialPlatform(url:string):string|undefined {
 try{const host=new URL(url).hostname.toLowerCase().replace(/^www\./,'');return Object.entries(domains).find(([,hosts])=>hosts.some(d=>host===d||host.endsWith('.'+d)))?.[0];}catch{return;}
}
/** New imports only. Never rewrite stored paid snapshots or guess the platform of a bare @. */
export function resolveImportedSocial(platform:string,input:string):{url?:string;issue?:string} {
 const raw=input.trim();
 if(!raw||raw.length>2048||/[\u0000-\u001f\u007f]/.test(raw))return {issue:'Informe o usuário ou link completo.'};
 const isLink=/^(?:https?:\/\/|www\.)/i.test(raw)||raw.includes('/')||(!raw.startsWith('@')&&Object.values(domains).flat().some(d=>raw.toLowerCase()===d||raw.toLowerCase().startsWith(d+':')));
 if(isLink||platform==='site'){
  const safe=safeWebLink(raw);if(!safe)return {issue:'Informe um link HTTP ou HTTPS válido, sem credenciais.'};
  if(platform!=='site'&&socialPlatform(safe)!==platform)return {issue:'O domínio do link não corresponde à plataforma escolhida.'};
  const u=new URL(safe);
  if(platform!=='site'&&u.port)return {issue:'Confira o link da plataforma: a porta informada não é padrão.'};
  if(platform!=='site')u.protocol='https:';
  if(handlePatterns[platform]&&/^\/[^/]+\/?$/.test(u.pathname)){
   let handle:string;try{handle=decodeURIComponent(u.pathname.replace(/^\/|\/$/g,'')).replace(platform==='youtube'?/^@/:/^$/,'');}catch{return {issue:'Confira a grafia do link.'};}
   // Content URLs and repositories with multiple segments remain URLs, not inferred profiles.
   if(platform!=='youtube'||u.pathname.startsWith('/@'))if(!validHandle(platform,handle))return {issue:'Confira a grafia do usuário dessa plataforma.'};
  }
  if(platform==='linkedin'&&!/^\/(?:in|company|school)\/[^/]+\/?$/i.test(u.pathname))return {issue:'Informe o link completo do perfil ou página do LinkedIn.'};
  if(platform!=='site'&&u.pathname==='/')return {issue:'O link aponta só para a página inicial. Informe seu perfil.'};
  if(platform==='whatsapp'){
   const number=u.hostname==='wa.me'?u.pathname.slice(1):u.searchParams.get('phone')||'';
   const national=number.startsWith('55')&&number.length>=12?number.slice(2):number;
   if(!/^\d{10,11}$/.test(national))return {issue:'Confira o número brasileiro do WhatsApp ou use o link completo em Outra plataforma.'};
   return {url:buildWhatsappQrUrl(national)};
  }
  const result=normalizeQrUrl(u.href);return result.url?{url:result.url}:{issue:result.error};
 }
 const handle=raw.replace(/^@/,'');
 if(platform==='whatsapp'){
  if(!/^[\d\s()+.-]+$/.test(handle))return {issue:'Informe o telefone do WhatsApp com DDD.'};
  const digits=handle.replace(/\D/g,''),national=digits.startsWith('55')&&digits.length>=12?digits.slice(2):digits;
  return /^\d{10,11}$/.test(national)?{url:buildWhatsappQrUrl(national)}:{issue:'Informe o telefone do WhatsApp com DDD.'};
 }
 if(platform==='discord')return {issue:'Um usuário não identifica um convite do Discord. Cole o link completo.'};
 if(platform==='linkedin')return /^[a-zA-Z0-9-]{3,100}$/.test(handle)?resolveImportedSocial(platform,`https://linkedin.com/in/${handle}`):{issue:'Informe o link completo do perfil do LinkedIn.'};
 const p=getQrPlatform(platform);if(!p||p.kind!=='handle'||!p.base)return {issue:'Essa plataforma precisa do link completo.'};
 if(!validHandle(platform,handle))return {issue:'Confira a grafia do usuário dessa plataforma.'};
 const base=platform==='threads'?'https://threads.com/@':p.base;
 return resolveImportedSocial(platform,base+encodeURIComponent(handle));
}
export function detectImportedSocials(source:string,documentLinks:readonly string[]=[]):ImportedSocial[] {
 const evidence:Array<{raw:string;platform?:string;position:number}>=[];
 const contactEnds=new Set<number>();
 let offset=0;
 const add=(raw:string,platform:string|undefined,position:number)=>{evidence.push({raw,platform,position:offset+position});contactEnds.add(offset+position+raw.length);};
 const denied=(prefix:string)=>/(?:\bn[aã]o\s+(?:tenho|possuo|uso|utilizo|utilizar|usar|incluir|inclua)|\bsem\s+(?:perfil|conta))[^,;|]*$/i.test(prefix);
 for(const line of [...source.slice(0,60000).split(/\r?\n/),...documentLinks.slice(0,64).filter(url=>url.length<=2048&&/^https?:\/\//i.test(url)&&!/[\s<>]/.test(url))]){
  const occupied=new Uint8Array(line.length);
  const cover=(start:number,end:number)=>occupied.fill(1,start,Math.min(end,line.length));
  const urlTokens=/(?:https?:\/\/|www\.)[^\s<>"“”]+|(?:[a-zA-Z0-9-]+\.)+[a-zA-Z]{2,63}\/[^\s<>"“”]+/g;
  for(const token of line.matchAll(urlTokens)){
   // A comma belongs to a URL unless it separates another explicit URL.
   let partOffset=0;
   for(const part of token[0].split(/[,;](?=(?:https?:\/\/|www\.|(?:[a-zA-Z0-9-]+\.)+[a-zA-Z]{2,63}\/))/i)){
    const start=token.index!+partOffset;partOffset+=part.length+1;
    let raw=part;
    for(const [open,close]of [['(',')'],['[',']']] as const)while(raw.endsWith(close)&&raw.split(close).length>raw.split(open).length)raw=raw.slice(0,-1);
    const safe=safeWebLink(raw),platform=socialPlatform(safe);
    cover(start,start+part.length);
    const prefix=line.slice(0,start);if(denied(prefix))continue;
    const labeled=prefix.match(new RegExp(`(?:^|[|,;]|\\s+e)\\s*(${labelPattern})\\s*[:=–—-]?\\s*$`,'i'));
    const declared=labeled?aliases.get(labeled[1].toLowerCase()):undefined;
    if(declared)add(raw,declared,start);
    else if(platform)add(raw,platform,start);
    else if(/(?:portf[oó]lio|meu site|site pessoal|blog pessoal|outra rede|outra plataforma)\s*[:=-]?\s*$/i.test(prefix))add(raw,'site',start);
    else if(safe)add(raw,undefined,start);
   }
  }
  for(const m of line.matchAll(/(?:^|[\s|,;])(?:whatsapp|whats app|zap)\s*[:=–—-]?\s*(\+?(?:\(\d{2}\)|\d)[\d\s().-]{8,24})(?=$|[|,;])/giu)){
   const start=m.index!+m[0].lastIndexOf(m[1]);if(occupied[start])continue;
   cover(start,start+m[1].length);if(!denied(line.slice(0,start)))add(m[1].trim(),'whatsapp',start);
  }
  for(const m of line.matchAll(new RegExp(`(?:^|[\\s|,;])(${labelPattern})(?![\\p{L}\\p{N}])\\s*[:=–—-]?\\s*(@?[\\p{L}\\p{N}][\\p{L}\\p{N}_.-]*)(?=$|[\\s|,;])`,'giu'))){
   const start=m.index!+m[0].lastIndexOf(m[2]);if(occupied[start])continue;
   const labelStart=m.index!+m[0].indexOf(m[1]),prefix=line.slice(0,labelStart).trim();
   const afterContact=contactEnds.has(offset+line.slice(0,labelStart).trimEnd().length);
   const fieldLike=!prefix||afterContact||/[|,;:]$/.test(prefix)||/^(?:meu|minha|perfil|contato|rede social)\s*$/i.test(prefix)||/\s+e$/.test(prefix);
   if(denied(prefix)||!fieldLike){cover(start,start+m[2].length);continue;}
   const value=m[2];if(/^(?:com|para|em|no|na|atual|avancado|básico|basico|habilidades|actions|copilot|desktop|pages|flow|cli|api|studio|ads|e|o|a|https|www)$/i.test(value))continue;
   const tail=line.slice(start+value.length).trim();
   if(tail&&!/^[|,;]/.test(tail)&&!new RegExp(`^(?:e\\s+)?(?:${labelPattern})(?![\\p{L}\\p{N}])`,'iu').test(tail))continue;
   // Skill/experience headings are not contact labels, even after a colon.
   if(/(?:habilidades|compet[eê]ncias|experi[eê]ncia|conhecimento|dom[ií]nio)\s*[^|,;]*$/i.test(prefix)){cover(start,start+value.length);continue;}
   add(value,aliases.get(m[1].toLowerCase()),start);cover(start,start+value.length);
  }
  for(const m of line.matchAll(/(?<![\p{L}\p{N}_.@-])@[\p{L}\p{N}][\p{L}\p{N}_.-]*(?:@[a-zA-Z0-9.-]+)?/gu)){
   if(occupied[m.index!]||denied(line.slice(0,m.index!)))continue;
   add(m[0],undefined,m.index!);
  }
  offset+=line.length+1;
 }
 const candidates:ImportedSocial[]=[],seen=new Set<string>();
 for(const {raw,platform}of evidence.sort((a,b)=>a.position-b.position)){
  const resolved=platform?resolveImportedSocial(platform,raw):{};
  const key=resolved.url||`${platform||'?'}:${raw}`;if(seen.has(key)||candidates.length>=64)continue;seen.add(key);
  candidates.push({id:`social-${candidates.length}`,raw,...(platform?{platform}:{}),...resolved});
 }
 return candidates;
}
/** The client reparses source tokens; no arbitrary URL from model output is accepted. */
export function readImportedSocials(meta:unknown):ImportedSocial[] {
 const list=(meta as {socials?:unknown})?.socials;if(!Array.isArray(list))return [];
 return list.slice(0,64).flatMap((v,i)=>{
  if(!v||typeof v.raw!=='string'||v.raw.length>2048)return [];
  const platform=typeof v.platform==='string'&&(v.platform==='linkedin'||v.platform==='whatsapp'||!!getQrPlatform(v.platform))?v.platform:undefined;
  return [{id:`social-${i}`,raw:v.raw,...(platform?{platform,...resolveImportedSocial(platform,v.raw)}:{})}];
 });
}
export function addImportedSocial(resume:ResumeData,candidate:ImportedSocial,newId:string):{resume:ResumeData;added:boolean;issue?:string} {
 if(!candidate.platform)return {resume,added:false,issue:'Escolha a plataforma.'};
 const resolved=resolveImportedSocial(candidate.platform,candidate.url||candidate.raw);if(!resolved.url)return {resume,added:false,issue:resolved.issue};
 const entries=getResumeQrEntries(resume);
 if(entries.some(e=>e.value===resolved.url))return {resume,added:false};
 if(candidate.platform==='linkedin'&&entries.some(e=>e.id==='linkedin'))return {resume,added:false,issue:'Há mais de um LinkedIn. Escolha qual perfil deseja mostrar.'};
 if(candidate.platform==='whatsapp'&&entries.some(e=>e.id==='whatsapp'))return {resume,added:false,issue:'Há mais de um WhatsApp. Escolha qual contato deseja mostrar.'};
 if(qrCount(resume)>=MAX_QR_TOTAL)return {resume,added:false,issue:'Quatro QR Codes já estão ativos. Escolha quais manter.'};
 const targetId=candidate.resumeId||newId;
 if(candidate.platform!=='linkedin'&&candidate.platform!=='whatsapp'&&(!targetId||['linkedin','whatsapp'].includes(targetId)||resume.qrLinks?.some(q=>q.id===targetId)))return {resume,added:false,issue:'A identificação da rede já está em uso. Escolha novamente.'};
 let next:ResumeData;
 if(candidate.platform==='linkedin')next={...resume,personalInfo:{...resume.personalInfo,linkedin:resolved.url},style:{...resume.style,showLinkedinQr:true}};
 else if(candidate.platform==='whatsapp'){
  const u=new URL(resolved.url),number=u.hostname==='wa.me'?u.pathname.slice(1):u.searchParams.get('phone')||'';
  const national=number.startsWith('55')&&number.length>=12?number.slice(2):number;
  if(!/^\d{10,11}$/.test(national))return {resume,added:false,issue:'Confira o número brasileiro do WhatsApp.'};
  next={...resume,personalInfo:{...resume.personalInfo,whatsappPhone:national},style:{...resume.style,showQRCode:true}};
 }else next={...resume,qrLinks:[...(resume.qrLinks||[]),{id:candidate.resumeId||newId,platform:candidate.platform,url:resolved.url} as QrLink]};
 return {resume:next,added:true};
}
export function applyImportedSocials(resume:ResumeData,candidates:ImportedSocial[],id:()=>string,previous?:ResumeData):{resume:ResumeData;pending:ImportedSocial[];activated:number} {
 let next=resume,activated=0;const pending:ImportedSocial[]=[];
 // Imported contacts may make an enabled but previously empty native QR appear.
 // Preserve existing extras and defer only those newly available contacts.
 if(previous){
  const oldNative=new Set(getResumeQrEntries({...previous,qrLinks:[]}).map(e=>e.id));
  const native=getResumeQrEntries({...next,qrLinks:[]});
  for(const entry of [...native].reverse()){
   if(qrCount(next)<=MAX_QR_TOTAL)break;
   if(oldNative.has(entry.id))continue;
   next={...next,style:{...next.style,...(entry.id==='linkedin'?{showLinkedinQr:false}:{showQRCode:false})}};
   pending.push({id:'import-native-'+entry.id,raw:entry.value,url:entry.value,platform:entry.id,issue:'Quatro QR Codes já estão ativos. Escolha quais manter.'});
  }
 }
 for(const candidate of candidates){if(!candidate.platform||candidate.issue||!candidate.url){pending.push(candidate);continue;}
  if(pending.some(s=>s.url===candidate.url))continue;
  const result=addImportedSocial(next,candidate,id());next=result.resume;if(result.added)activated++;if(result.issue)pending.push({...candidate,issue:result.issue,...(!/^(?:Quatro|Há mais)/.test(result.issue)?{url:undefined}:{})});
 }
 return {resume:next,pending,activated};
}
export function selectImportedSocials(current:ResumeData,items:ImportedSocial[],keys:string[],id:()=>string):{resume:ResumeData;pending:ImportedSocial[];issue?:string} {
 const fail=(issue:string)=>({resume:current,pending:items,issue});
 if(new Set(keys).size!==keys.length||keys.length>MAX_QR_TOTAL)return fail('Escolha até quatro QR Codes.');
 const known=new Set([...getResumeQrEntries(current).map(e=>e.id),...items.filter(s=>s.url).map(s=>'pending:'+s.id)]);
 if(keys.some(k=>!known.has(k)))return fail('A lista de redes mudou. Escolha novamente.');
 const qrLinks=(current.qrLinks||[]).filter(q=>keys.includes(q.id));
 let next:ResumeData={...current,style:{...current.style,showQRCode:keys.includes('whatsapp'),showLinkedinQr:keys.includes('linkedin')}};
 if(qrLinks.length)next.qrLinks=qrLinks;else delete next.qrLinks;
 for(const item of items.filter(s=>keys.includes('pending:'+s.id))){
  const result=addImportedSocial(next,item,id());if(result.issue)return fail(result.issue);next=result.resume;
 }
 const pending=items.filter(s=>!keys.includes('pending:'+s.id));
 for(const entry of getResumeQrEntries(current).filter(e=>!keys.includes(e.id))){
  if(pending.some(s=>s.url===entry.value))continue;
  const extra=current.qrLinks?.find(q=>q.id===entry.id);
  pending.push({id:'saved-'+entry.id,raw:entry.value,url:entry.value,platform:extra?.platform||entry.id,...(extra?{resumeId:extra.id}:{})});
 }
 return {resume:next,pending};
}
