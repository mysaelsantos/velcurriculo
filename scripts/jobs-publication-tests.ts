import assert from 'node:assert/strict';
import path from 'node:path';
import {generateKeyPairSync,verify} from 'node:crypto';
import {normalizeJooble} from '../server/jobs/jooble.js';
import {availability,indexingIssues,jobPath,jobUrl,jobPosting,serializeJsonLd,employerJobIdentifier} from '../server/jobs/publication.js';
import {publicJobPage,jobDirectory,jobsSitemap,sitemapIndex} from '../server/jobs/pages.js';
import {parseJobReview} from '../server/jobs/review.js';
import {checkSourceLink,maintenanceAuthorized} from '../server/jobs/maintenance.js';
import {reconcileIndexing,validIndexingUrl,notifyGoogle} from '../server/jobs/googleIndexing.js';
import {resolveLocalApiRoute} from '../server/dev/viteLocalApiPlugin.js';
import type {PublicJob} from '../server/jobs/registry.js';
const now=new Date('2026-10-19T18:00:00Z');
const snippet=normalizeJooble({title:'Analista de atendimento',company:'Empresa',snippet:'Resumo da vaga',location:'Belo Horizonte',link:'https://br.jooble.org/away/1234567890123456789'},now.toISOString())!;
const full={...snippet,description:'Descrição completa confirmada.\n\nRequisitos e responsabilidades.',descriptionIsSnippet:false,publishedAt:'2026-10-18T10:00:00Z',locationDetails:{addressLocality:'Belo Horizonte',addressRegion:'MG',addressCountry:'BR'}};
const entry:PublicJob={job:full,state:'open',firstSeenAt:now.toISOString(),lastSeenAt:now.toISOString()};
assert.equal(jobPosting(snippet,'open',now),null,'Snippets never become structured job descriptions');
assert(indexingIssues(snippet,'open',now).some(issue=>issue.includes('original')));
assert.equal(jobPosting(full,'open',now)?.datePosted,full.publishedAt);
assert.equal(jobPosting(full,'open',now)?.identifier,undefined,'An aggregator UUID is not an employer-issued vacancy identifier');
const nativeIdentities=[
  {sourceName:'Greenhouse',externalId:'quintoandar:4433716009',sourceUrl:'https://job-boards.greenhouse.io/quintoandar/jobs/4433716009',value:'4433716009'},
  {sourceName:'Sólides',externalId:'solides-arcconsultoria:885447',sourceUrl:'https://arcconsultoria.vagas.solides.com.br/vaga/885447',value:'885447'},
  {sourceName:'Pandapé',externalId:'pandape-randstad-brasil:3840206',sourceUrl:'https://randstad-brasil.pandape.infojobs.com.br/Detail/3840206',value:'3840206'},
  {sourceName:'Lever',externalId:'lever-ciandt:201a7aec-f1e0-4e46-af6a-18a9eaf3769c',sourceUrl:'https://jobs.lever.co/ciandt/201a7aec-f1e0-4e46-af6a-18a9eaf3769c/apply',value:'201a7aec-f1e0-4e46-af6a-18a9eaf3769c'},
  {sourceName:'Recrut.ai',externalId:'recrutai-economart:B58PX4',sourceUrl:'https://economart.jobs.recrut.ai/job/B58PX4',value:'B58PX4'},
];
for(const {value,...native} of nativeIdentities){
  const nativeJob={...full,...native};
  assert.deepEqual(employerJobIdentifier(nativeJob),{'@type':'PropertyValue',name:full.company,value});
  assert.deepEqual(jobPosting(nativeJob,'open',now)?.identifier,employerJobIdentifier(nativeJob));
  for(const sourceUrl of [native.sourceUrl.replace(value,'different'),native.sourceUrl.replace('https:','http:'),'https://evil.example/'+value,native.sourceUrl.replace('https://','https://user@')])assert.equal(employerJobIdentifier({...nativeJob,sourceUrl}),null,'A different source URL must not assert an employer ID');
  assert.equal(employerJobIdentifier({...nativeJob,externalId:native.externalId+':extra'}),null);
}
assert.equal(employerJobIdentifier({...full,sourceName:'Jobicy',externalId:'12345',sourceUrl:'https://jobicy.com/jobs/12345-analyst'}),null,'A provider listing ID alone does not establish the employer job ID');
assert.equal(jobPosting({...full,publishedAt:null},'open',now),null,'Import timestamps cannot substitute original publication');
assert.equal(jobPosting({...full,validThrough:'2026-10-18'},'open',now),null);
assert.equal(jobPosting({...full,locationDetails:undefined},'open',now),null);
assert.equal(jobPosting({...full,workMode:'Remoto',applicantCountries:undefined},'open',now),null);
assert.equal(jobPosting({...full,workMode:'Remoto',applicantCountries:['BR']},'open',now)?.jobLocationType,'TELECOMMUTE');
assert.equal(availability(full,'2026-10-18T18:00:00Z',now),'open');
assert.equal(availability(full,'2026-10-15T18:00:00Z',now),'unverified','A missing selection does not mean vacancy closure');
assert.equal(availability({...full,validThrough:'2026-10-19T17:00:00Z'},now.toISOString(),now),'closed');
assert.equal(availability(full,now.toISOString(),now,true),'closed');
assert.equal(publicJobPage(entry,now).robots,'index,follow');
assert(publicJobPage(entry,now).html.includes('application/ld+json'));
const summary=publicJobPage({...entry,job:snippet},now);assert.equal(summary.status,200);assert.equal(summary.robots,'index,follow');assert(!summary.html.includes('application/ld+json'));
const closed=publicJobPage({...entry,state:'closed'},now);assert.equal(closed.status,410);assert(!closed.html.includes('Ver candidatura'));assert(!closed.html.includes('application/ld+json'));
const unknown=publicJobPage({...entry,state:'unverified'},now);assert.equal(unknown.status,200);assert.equal(unknown.robots,'noindex,follow');
const injection={...full,title:'</h1><script>alert(1)</script>',description:'</script><img src=x onerror=alert(1)>'};
const html=publicJobPage({...entry,job:injection},now).html;assert(!html.includes('<script>alert(1)'));assert(!html.includes('<img src=x'));
assert(!serializeJsonLd({text:'</script> & <'}).includes('<'));
assert(jobsSitemap([entry,{...entry,job:{...snippet,id:'00000000-0000-4000-8000-000000000001'}}],now).includes(jobUrl(full)));
assert(!jobsSitemap([{...entry,state:'closed'},{...entry,job:{...snippet,description:null}}],now).includes('<url>'));
assert(sitemapIndex().includes('/sitemap-vagas.xml'));
assert(jobDirectory([entry]).includes(`href="${jobPath(full)}"`));
assert(!jobDirectory([entry],'<script>').includes('value="<script>'));
assert.equal(resolveLocalApiRoute(process.cwd(),jobPath(full))?.query.jobId,full.id);
assert.equal(resolveLocalApiRoute(process.cwd(),'/sitemap-vagas.xml')?.query.route,'sitemap-jobs');
assert.equal(path.basename(resolveLocalApiRoute(process.cwd(),jobPath(full))!.filePath),'profile.ts');
const review={action:'publish',sourceConfirmed:true,permissionConfirmed:true,evidenceUrl:'https://empresa.example/vagas/1',description:full.description,publishedAt:full.publishedAt,locationDetails:full.locationDetails};
assert.equal(parseJobReview(review,snippet,'verified-admin',now).fields.descriptionIsSnippet,false);
for(const overrides of [{permissionConfirmed:false},{sourceConfirmed:false},{description:undefined},{action:'typo'},{publishedAt:'2026-12-01'},{validThrough:'2026-10-01'}])assert.throws(()=>parseJobReview({...review,...overrides},snippet,'verified-admin',now));
assert.equal(parseJobReview({action:'close',sourceConfirmed:true,evidenceUrl:review.evidenceUrl},snippet,'verified-admin',now).closed,true);
for(const status of [200,302,404,410,403,429,500]){
  const result=await checkSourceLink(snippet.applyUrl!,(async(_url,init)=>{assert.equal(init?.redirect,'manual');return new Response(null,{status});}) as typeof fetch);
  assert.equal(result,status<400?true:[404,410].includes(status)?false:null);
}
assert.equal(await checkSourceLink('https://127.0.0.1/private',(async()=>{throw new Error('must never request');}) as typeof fetch),null);
process.env.CRON_SECRET='controlled';assert(!maintenanceAuthorized(undefined));assert(!maintenanceAuthorized('Bearer wrong'));assert(maintenanceAuthorized('Bearer controlled'));delete process.env.CRON_SECRET;
const initial={version:1 as const,published:{},pending:{}};
const queued=reconcileIndexing(initial,[entry],now);assert.equal(Object.keys(queued.pending).length,1);assert.equal(Object.values(queued.pending)[0].type,'URL_UPDATED');
assert.equal(Object.keys(reconcileIndexing(queued,[{...entry,state:'closed'}],now).pending).length,0,'Withdraw unsent updates when job closes');
const task=Object.values(queued.pending)[0];
const sent={...initial,published:{[full.id]:{url:task.url,revision:task.revision}}};
assert.equal(Object.keys(reconcileIndexing(sent,[entry],now).pending).length,0,'Unchanged published jobs are not resubmitted');
const employerIdentified={...entry,job:{...full,...nativeIdentities[0]}},identityUpdate=reconcileIndexing(sent,[employerIdentified],now);
assert.equal(Object.keys(identityUpdate.pending).length,1,'Correcting employer metadata queues an update for the existing URL');
assert.equal(Object.values(identityUpdate.pending)[0].url,task.url,'Employer identity does not create another public page');
assert.equal(Object.values(reconcileIndexing(sent,[{...entry,state:'closed'}],now).pending)[0].type,'URL_DELETED');
assert(validIndexingUrl(jobUrl(full)));assert(!validIndexingUrl('https://evil.example'+jobPath(full)));assert(!validIndexingUrl(jobUrl(full)+'?secret=1'));
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
process.env.GOOGLE_INDEXING_SERVICE_ACCOUNT_JSON=JSON.stringify({client_email:'controlled@project.iam.gserviceaccount.com',private_key:privateKey.export({format:'pem',type:'pkcs8'})});
let requests=0;
await notifyGoogle(jobUrl(full),'URL_UPDATED',(async(input,init)=>{
  requests++;assert.equal(init?.redirect,'error');
  if(String(input)==='https://oauth2.googleapis.com/token'){
    const jwt=new URLSearchParams(init?.body as URLSearchParams).get('assertion')!,parts=jwt.split('.');
    assert(verify('RSA-SHA256',Buffer.from(parts[0]+'.'+parts[1]),publicKey,Buffer.from(parts[2],'base64url')));
    const claims=JSON.parse(Buffer.from(parts[1],'base64url').toString());assert.equal(claims.scope,'https://www.googleapis.com/auth/indexing');
    return new Response(JSON.stringify({access_token:'controlled-token',expires_in:3600}));
  }
  assert.equal(String(input),'https://indexing.googleapis.com/v3/urlNotifications:publish');assert.equal(new Headers(init?.headers).get('Authorization'),'Bearer controlled-token');
  assert.deepEqual(JSON.parse(String(init?.body)),{url:jobUrl(full),type:'URL_UPDATED'});return new Response('{}');
}) as typeof fetch);
assert.equal(requests,2);delete process.env.GOOGLE_INDEXING_SERVICE_ACCOUNT_JSON;
console.log('PASS job publication: full data eligibility, original dates, availability, HTML/JSON escaping, sitemaps, routes, reviewed permissions, source checks, private cron, Google queue and signed OAuth. No live providers.');
