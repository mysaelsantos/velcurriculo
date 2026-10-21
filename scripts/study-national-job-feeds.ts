/** Local analysis of explicitly published integration feeds. Never publishes jobs. */
import fs from 'node:fs';
import {Parser} from 'htmlparser2';
import {plainJobHtml} from '../server/jobs/jobicy.js';
const path='artifacts/empregando-brasil-feed-probe.txt',xml=fs.readFileSync(path,'utf8');
if(/<!DOCTYPE|<!ENTITY/i.test(xml)||!xml.trimEnd().endsWith('</jobs>'))throw new Error('Incomplete or unsupported feed');
const stack:string[]=[],items:Record<string,string>[]=[],generated:{at?:string}={};let item:Record<string,string>|null=null;
new Parser({
  onopentag(name,attributes){stack.push(name);if(name==='jobs')generated.at=attributes.generated;if(name==='job')item={};},
  ontext(value){if(item&&stack.at(-2)==='job'){const field=stack.at(-1)!;item[field]=(item[field]||'')+value;}},
  onclosetag(name){if(name==='job'&&item){items.push(item);item=null;}stack.pop();},
},{xmlMode:true,decodeEntities:true}).end(xml);
const normalized=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const uf=new Set('AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' '));
const histogram=(values:string[])=>Object.fromEntries([...new Set(values)].map(value=>[value,values.filter(item=>item===value).length]).sort((a,b)=>Number(b[1])-Number(a[1])));
const anonymous=(value:string)=>!value||/^(?:confidencial|nao informad[ao]|empresa confidencial)$/i.test(normalized(value.trim()));
const safeUrl=(value:string)=>{try{const url=new URL(value);return url.protocol==='https:'&&url.hostname==='empregandobrasil.com.br'&&!url.username&&!url.password&&(url.pathname.startsWith('/vagas/')||/^\/empresas-contratando\/[^/]+\/[^/]+\/$/.test(url.pathname));}catch{return false;}};
const invalid={identity:0,company:0,location:0,date:0,description:0,url:0};
for(const job of items){
  if(!job.id||!job.title)invalid.identity++;
  if(anonymous(job.company))invalid.company++;
  if(!job.city||!uf.has(job.state))invalid.location++;
  if(!Number.isFinite(Date.parse(job.published||''))||Date.parse(job.published)>Date.now())invalid.date++;
  if(!plainJobHtml(job.description||''))invalid.description++;
  if(!safeUrl(job.url))invalid.url++;
}
const keywords={administrativo:/administrativ|assistente executiv/,atendimento:/atendimento|recepcion|call center|telemarketing|sac\b/,vendas:/vended|vendas|comercial|consultor de negoci/,logistica:/logistic|estoqu|motorista|entreg|expedi|almoxarif/,tecnologia:/desenvolv|programad|software|(?:analista|cientista|engenheiro) de dados|tecnologia|suporte tecnico/,saude:/enferm|medic[ao]|saude|fisioterap|farmac|odont|nutric/,industria:/producao|operador de maquina|mecanic|soldador|manutencao/,construcao:/pedreir|constru[cç]|eletric|engenheir|pintor/,alimentacao:/cozinh|gar[cç]om|restaurante|atendente de lanch|padeir|confeit/,limpeza:/limpeza|faxin|servi[cç]os gerais|higieniz/,educacao:/professor|pedagog|educa[cç]|instrutor/,financeiro:/financeir|contabil|contador|tesour|fiscal|auditor/,recursosHumanos:/recursos humanos|recrut|departamento pessoal/,agro:/agro|rural|agricol|pecuar/,juridico:/advogad|juridic/,estagioAprendiz:/estagi|aprendiz/};
const matches=Object.fromEntries(Object.entries(keywords).map(([name,expression])=>[name,{count:items.filter(job=>expression.test(normalized(job.title))).length,examples:items.filter(job=>expression.test(normalized(job.title))).slice(0,3).map(job=>({title:job.title,company:job.company,city:job.city,state:job.state,url:job.url}))}]));
const descriptions=items.map(job=>plainJobHtml(job.description||'').length).sort((a,b)=>a-b),dates=items.map(job=>Date.parse(job.published)).filter(Number.isFinite).sort((a,b)=>a-b);
const portugal=JSON.parse(fs.readFileSync('artifacts/bons-empregos-feed-probe.txt','utf8'));
const report={checkedAt:new Date().toISOString(),mode:'local-read-only',feed:'https://empregandobrasil.com.br/feeds/partners/jobs.xml',generatedAt:generated.at,bytes:Buffer.byteLength(xml),
  received:items.length,uniqueIds:new Set(items.map(job=>job.id)).size,uniqueUrls:new Set(items.map(job=>job.url)).size,distinctCompanyLabels:new Set(items.map(job=>job.company)).size,distinctIdentifiedCompanyLabels:new Set(items.filter(job=>!anonymous(job.company)).map(job=>job.company)).size,
  states:histogram(items.map(job=>job.state)),cities:new Set(items.map(job=>job.city+', '+job.state)).size,invalid,
  publicationRange:{oldest:new Date(dates[0]).toISOString(),newest:new Date(dates.at(-1)!).toISOString()},
  descriptionLengths:{min:descriptions[0],median:descriptions[Math.floor(descriptions.length/2)],max:descriptions.at(-1)},
  titleKeywordMatchesNotExclusive:matches,
  otherFeed:{name:'Bons Empregos',received:Array.isArray(portugal.jobs)?portugal.jobs.length:null,locations:[...new Set((portugal.jobs||[]).map((job:any)=>job.jobloc))].slice(0,20),brazilCoverageVerified:false},
  limitations:['Keyword groups are analytical examples, not an official taxonomy or mutually exclusive categories.','The feed documents published/created dates, but employer original-publication semantics remain unconfirmed.','No jobs have been imported or submitted to Google by this study.','This is a snapshot of one feed; it cannot prove complete national coverage.']};
fs.writeFileSync('artifacts/national-job-feeds-study.json',JSON.stringify(report,null,2));
console.log(JSON.stringify({...report,titleKeywordMatchesNotExclusive:Object.fromEntries(Object.entries(matches).map(([key,value])=>[key,{count:value.count,examples:value.examples.map(job=>job.title)}]))},null,2));
