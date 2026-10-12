import assert from 'node:assert/strict';
import {zipSync,strToU8} from 'fflate';
import {docxHyperlinks} from '../shared/importDocxLinks.js';
import {detectImportedSocials,resolveImportedSocial,readImportedSocials,applyImportedSocials,addImportedSocial,selectImportedSocials} from '../shared/importSocials.js';
import {QR_PLATFORMS} from '../shared/qrPlatforms.js';
import {getResumeQrEntries} from '../shared/qrContract.js';
import {emptyResume} from '../features/vel/velModel.js';
import {orderedPdfText} from '../shared/importPdfPages.js';
import {validateResumeImport} from '../packages/intent-engine/src/execution.js';
let count=0,ids=0;const id=()=>`test-${ids++}`;
for(const [platform,raw,url]of [
 ['instagram','@marcossantos','https://instagram.com/marcossantos'],['github','@marcos-santos','https://github.com/marcos-santos'],['linkedin','@marcos-santos','https://linkedin.com/in/marcos-santos'],
 ['youtube','@marcossantos','https://youtube.com/@marcossantos'],['threads','@marcossantos','https://threads.com/@marcossantos'],['x','@marcossantos','https://x.com/marcossantos'],['telegram','@marcossantos','https://t.me/marcossantos'],
] as const){
 assert.equal(resolveImportedSocial(platform,raw).url,url);count++;
 for(const label of [platform,platform.toUpperCase(),platform==='instagram'?'insta':platform==='linkedin'?'Linkedln':platform])
  for(const sep of [': ',' ',' = ',' — ']){
   const candidates=detectImportedSocials(`${label}${sep}${raw}`);assert.equal(candidates.length,1,JSON.stringify({platform,label,sep,candidates}));assert.equal(candidates[0].url,url);count++;
  }
}
for(const p of QR_PLATFORMS.filter(p=>p.kind==='handle'&&p.id!=='discord')){
 const result=resolveImportedSocial(p.id,'@exemplo');assert(result.url,p.id);
 const detected=detectImportedSocials(result.url);assert.equal(detected[0].platform,p.id);assert.equal(detected[0].url,result.url);count++;
}
for(const raw of ['@marcossantos','@ana.silva','@alice@mastodon.social']){
 const r=detectImportedSocials(raw);assert.equal(r.length,1);assert.equal(r[0].platform,undefined);assert.equal(r[0].url,undefined);count++;
}
for(const text of ['marcos@gmail.com','ana.silva@empresa.com.br','Habilidades: GitHub Actions','GitHub Copilot','Instagram Ads','LinkedIn Marcos Santos','Experiência com GitHub e GitLab','Domínio de GitHub básico','Não possui Instagram','LinkedIn: https://linkedin.com/in/marcos','github.com/marcos']){
 const r=detectImportedSocials(text);
 if(text.includes('linkedin.com')||text==='github.com/marcos')assert.equal(r.length,1,text);else assert.equal(r.length,0,JSON.stringify({text,r}));count++;
}
for(const [platform,raw]of [
 ['instagram','https://github.com/marcos'],['linkedin','https://linkedin.com.evil.test/in/marcos'],['github','javascript:alert(1)'],['site','https://user:password@example.com'],['linkedin','https://linkedin.com'],
 ['instagram','@nome-invalido'],['github','@nome_invalido'],['github','a--b'],['x','abcdefghijklmnop'],['discord','@marcossantos'],['site','@marcossantos'],['stackoverflow','@marcossantos'],['linkedin','Marcos Santos'],
] as const){assert(!resolveImportedSocial(platform,raw).url,platform+raw);count++;}
const repeated=detectImportedSocials('GitHub: @marcos\nhttps://github.com/marcos\nInstagram: @marcos\nLinkedIn: @marcos');assert.equal(repeated.length,3);count++;
for(const source of ['Mastodon: https://mastodon.social/@marcos','Bluesky: https://bsky.app/profile/marcos.bsky.social','https://rede-na-lista.example/marcos']){const s=detectImportedSocials(source);assert.equal(s.length,1);assert.equal(s[0].platform,undefined);count++;}
for(const source of ['Instagram: https://github.com/marcos','LinkedIn: https://lnkd.in/exemplo']){const s=detectImportedSocials(source);assert.equal(s.length,1);assert(s[0].issue);assert.equal(s[0].url,undefined);count++;}
const r=emptyResume();const first=applyImportedSocials(r,repeated,id);assert.equal(first.activated,3);assert.equal(first.pending.length,0);assert.equal(first.resume.style.showLinkedinQr,true);assert.equal(first.resume.personalInfo.linkedin,'https://linkedin.com/in/marcos');assert.equal(first.resume.qrLinks?.length,2);assert.deepEqual(r,emptyResume());count++;
const second=applyImportedSocials(first.resume,repeated,id);assert.deepEqual(second.resume,first.resume);assert.equal(second.activated,0);count++;
const none=applyImportedSocials(r,[],id);assert.deepEqual(none.resume,r);assert(!Object.hasOwn(none.resume,'qrLinks'));count++;
const unknown=applyImportedSocials(r,detectImportedSocials('@marcossantos'),id);assert.deepEqual(unknown.resume,r);assert.equal(unknown.pending.length,1);count++;
const many=detectImportedSocials('LinkedIn: @marcos\nGitHub: @marcos\nInstagram: @marcos\nTikTok: @marcos\nYouTube: @marcos\nX: @marcos');
const full=applyImportedSocials(r,many,id);assert.equal(getResumeQrEntries(full.resume).length,4);assert.equal(full.pending.length,2);assert.equal(full.resume.qrLinks?.length,3);count++;
const changed={...full.resume,summary:'Uma edição manual posterior'};
const rejected=addImportedSocial(changed,full.pending[0],id());assert(rejected.issue);assert.deepEqual(rejected.resume,changed);count++;
assert.deepEqual(readImportedSocials({socials:[null,{raw:'a',platform:'constructor'},{raw:5},{raw:'@marcos',platform:'github',url:'https://evil.test'}]}).map(s=>s.url),[undefined,'https://github.com/marcos']);count++;
assert.equal(resolveImportedSocial('site','https://rede-na-lista.example/marcos').url,'https://rede-na-lista.example/marcos');count++;
assert.equal(resolveImportedSocial('instagram','https://instagram.com/marcos?igsh=123&utm_source=x').url,'https://instagram.com/marcos');count++;
assert.equal(resolveImportedSocial('whatsapp','https://api.whatsapp.com/send?phone=5531987654321').url,'https://wa.me/5531987654321');assert.equal(resolveImportedSocial('whatsapp','https://wa.me/5531987654321').url,'https://wa.me/5531987654321');count++;
for(const raw of ['WhatsApp: (31) 98765-4321','WhatsApp: +55 31 98765-4321','WhatsApp: 31987654321']){const detected=detectImportedSocials(raw);assert.equal(detected.length,1,JSON.stringify(detected));assert.equal(detected[0].url,'https://wa.me/5531987654321');count++;}
for(const [input,expected]of [['https://github.com/marcos','https://github.com/marcos'],['javascript:alert(1)',undefined]]){
 const xml=`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" TargetMode="External" Target="${input}" /></Relationships>`;
 const content='<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:hyperlink r:id="r1" /></w:document>';
 const data=zipSync({'word/_rels/document.xml.rels':strToU8(xml),'word/document.xml':strToU8(content)});const buffer=data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength);
 assert.deepEqual(docxHyperlinks(buffer),expected?[expected]:[]);count++;
}
const chosen=selectImportedSocials(changed,full.pending,[...getResumeQrEntries(changed).map(e=>e.id).slice(0,3),'pending:'+full.pending[0].id],id);assert(!chosen.issue);assert.equal(getResumeQrEntries(chosen.resume).length,4);assert.equal(chosen.resume.summary,changed.summary);assert(chosen.resume.qrLinks?.some(q=>q.url===full.pending[0].url));assert.equal(chosen.pending.length,2);count++;
const saved=chosen.pending.find(s=>s.resumeId);assert(saved);const restored=selectImportedSocials(chosen.resume,chosen.pending,[...getResumeQrEntries(chosen.resume).map(e=>e.id).slice(0,3),'pending:'+saved.id],id);assert(!restored.issue);assert(restored.resume.qrLinks?.some(q=>q.id===saved.resumeId));count++;
for(const keys of [['missing'],['linkedin','linkedin'],[...getResumeQrEntries(changed).map(e=>e.id),'pending:'+full.pending[0].id]]){const bad=selectImportedSocials(changed,full.pending,keys,id);assert(bad.issue);assert.deepEqual(bad.resume,changed);count++;}
let cleanups=0;
const text=await orderedPdfText({numPages:1,getPage:async()=>({getTextContent:async()=>({items:[{str:'GitHub',transform:[1,0,0,1,0,0],width:30}]}),getAnnotations:async()=>[{url:'https://github.com/marcos'},{url:'javascript:alert(1)'}],cleanup:()=>cleanups++})});assert(text.includes('https://github.com/marcos'));assert(!text.includes('javascript'));assert.equal(cleanups,1);count++;
// Reviewed regressions: contact evidence, literal destinations and source order.
for(const sentence of ['Não tenho Instagram @marcos','Não uso GitHub @marcos','Não incluir Instagram https://instagram.com/marcos','Sem conta no Instagram @marcos','Habilidades: GitHub Python','Experiência com Instagram marketing','Conhecimento: Instagram @marcos','Competências: GitHub Python']){
 assert.deepEqual(detectImportedSocials(sentence),[],sentence);count++;
}
for(const separator of [',',';',' e ',' | ','\n',' ']){
 const result=detectImportedSocials(`Instagram: @ana.silva${separator}GitHub: @marcos`);
 assert.deepEqual(result.map(s=>s.platform),['instagram','github'],separator);assert.equal(result[0].url,'https://instagram.com/ana.silva');count++;
}
for(const separator of [',',';','\n',' ']){
 assert.deepEqual(detectImportedSocials(`https://github.com/marcos${separator}https://instagram.com/ana`).map(s=>s.url),['https://github.com/marcos','https://instagram.com/ana']);count++;
}
assert.equal(resolveImportedSocial('instagram','instagram.companion').url,'https://instagram.com/instagram.companion');count++;
for(const raw of ['https://example.com/versao.','https://example.com/a,b','https://example.com/a;']){assert.equal(resolveImportedSocial('site',raw).url,raw);assert.equal(detectImportedSocials(raw)[0].raw,raw);count++;}
assert.equal(detectImportedSocials('(https://github.com/marcos)')[0].url,'https://github.com/marcos');count++;
assert.equal(detectImportedSocials('https://github.com/marcos/projeto')[0].url,'https://github.com/marcos/projeto');count++;
for(const [platform,raw]of [['github','https://github.com/abc_def'],['instagram','https://instagram.com/abc-def'],['github','https://github.com:3000/marcos'],['x','https://x.com/abcdefghijklmnop'],['github','https://github.com/a--b']] as const){assert(!resolveImportedSocial(platform,raw).url);count++;}
assert.equal(detectImportedSocials('x'.repeat(60000),['https://github.com/marcos','javascript:alert(1)'])[0].url,'https://github.com/marcos');count++;
assert.equal(detectImportedSocials('GitHub: @marcos',['https://github.com/marcos']).length,1);count++;
assert.deepEqual(detectImportedSocials('GitHub: @marcos '.repeat(4000)).map(s=>s.url),['https://github.com/marcos']);count++;
// Contact fields can awaken enabled native QRs before social operations run.
for(const native of ['whatsapp','linkedin','both'] as const){
 const previous=emptyResume();previous.personalInfo.name='Pessoa de Teste';previous.style.showQRCode=true;previous.style.showLinkedinQr=true;
 previous.qrLinks=['github','instagram','x','tiktok'].map((platform,i)=>({id:'old-'+i,platform,url:resolveImportedSocial(platform,'@marcos').url!}));
 const snapshot=structuredClone(previous),merged=structuredClone(previous);
 if(native!=='linkedin')merged.personalInfo.phone='31987654321';
 if(native!=='whatsapp')merged.personalInfo.linkedin='https://linkedin.com/in/marcos';
 assert(validateResumeImport(merged),'Baseline merged import must reproduce the capacity failure');
 const applied=applyImportedSocials(merged,detectImportedSocials('LinkedIn: @marcos'),id,previous);
 assert(!validateResumeImport(applied.resume));assert.deepEqual(applied.resume.qrLinks,previous.qrLinks);assert.equal(getResumeQrEntries(applied.resume).length,4);assert.deepEqual(previous,snapshot);
 assert(applied.pending.some(s=>s.platform=== (native==='linkedin'?'linkedin':'whatsapp')));count++;
}
const collision=emptyResume();collision.qrLinks=[{id:'same-id',platform:'github',url:'https://github.com/marcos'}];
const colliding=addImportedSocial(collision,{id:'social',resumeId:'same-id',platform:'instagram',raw:'@ana'},'new-id');assert(colliding.issue);assert.deepEqual(colliding.resume,collision);count++;
// Word fields: simple, fragmented complex, nested, missing-end and non-URL instructions.
const wordFixture=(xml:string)=>{const data=zipSync({'word/document.xml':strToU8(`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${xml}</w:document>`)});return docxHyperlinks(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength));};
assert.deepEqual(wordFixture('<w:fldSimple w:instr="HYPERLINK &quot;https://github.com/marcos&quot;"/>'),['https://github.com/marcos']);count++;
const begin='<w:fldChar w:fldCharType="begin"/>',end='<w:fldChar w:fldCharType="end"/>',separate='<w:fldChar w:fldCharType="separate"/>';
assert.deepEqual(wordFixture(begin+'<w:instrText> HYPER</w:instrText><w:instrText>LINK "https://github.</w:instrText><w:instrText>com/marcos"</w:instrText>'+separate+'<w:t>Perfil</w:t>'+end),['https://github.com/marcos']);count++;
assert.deepEqual(wordFixture(begin+'<w:instrText> HYPERLINK "https://github.com/marcos"</w:instrText>'+separate+begin+'<w:instrText> DATE </w:instrText>'+end+end),['https://github.com/marcos']);count++;
for(const xml of [begin+'<w:instrText>HYPERLINK "https://github.com/marcos"</w:instrText>','<w:fldSimple w:instr="HYPERLINK &quot;javascript:alert(1)&quot;"/>',begin+'<w:instrText>HYPER</w:instrText>'+end+begin+'<w:instrText>LINK "https://github.com/marcos"</w:instrText>'+end]){assert.deepEqual(wordFixture(xml),[]);count++;}
console.log(`PASS ${count} import social cases: source evidence, platform URLs, unknown @, deduplication, four-QR capacity, inactive legacy data, hidden links and critical negatives`);
