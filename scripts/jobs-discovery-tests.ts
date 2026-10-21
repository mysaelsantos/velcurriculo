import assert from 'node:assert/strict';
import {paginationPages,relatedJobs,publicJobPage,jobDirectory} from '../server/jobs/pages.js';
import {normalizeJooble} from '../server/jobs/jooble.js';
import {jobPath} from '../server/jobs/publication.js';
import type {PublicJob} from '../server/jobs/registry.js';
const total=526,distances=new Map([[1,0]]),queue=[1];
for(let offset=0;offset<queue.length;offset++)for(const next of paginationPages(queue[offset],total)){assert(next>=1&&next<=total);assert(paginationPages(queue[offset],total).length<=9);if(!distances.has(next)){distances.set(next,distances.get(queue[offset])!+1);queue.push(next);}}
assert.equal(distances.size,total);assert(Math.max(...distances.values())<=12,'Every list page must be reachable without traversing hundreds of previous pages');
const now=new Date(),at=now.toISOString(),make=(i:number,city='São Paulo'):PublicJob=>({job:{...normalizeJooble({title:'Analista financeiro '+i,company:'Empresa '+i,snippet:'Descrição completa das atividades e requisitos reais da oportunidade.',link:'https://br.jooble.org/away/'+i},at)!,descriptionIsSnippet:false,publishedAt:new Date(now.getTime()-86400000).toISOString(),category:'Financeiro',location:city,locationDetails:{addressLocality:city,addressCountry:'BR'}},state:'open',firstSeenAt:at,lastSeenAt:at});
const first=make(1),other=make(2),closed={...make(3),state:'closed' as const},expired={...make(4),job:{...make(4).job,validThrough:new Date(now.getTime()-1000).toISOString()}},duplicate={...make(5),job:{...make(5).job,applyUrl:first.job.applyUrl}};
const related=relatedJobs(first,[first,other,closed,expired,duplicate],now);assert.deepEqual(related.map(row=>row.job.id),[other.job.id]);assert.equal(relatedJobs(closed,[other],now).length,0);
const page=publicJobPage(first,now,related);assert(page.html.includes('aria-labelledby="related-heading"'));assert(page.html.includes('href="'+jobPath(other.job)+'"'));assert.equal([...page.html.matchAll(/application\/ld\+json/g)].length,1,'Related lists cannot acquire additional JobPosting markup');
const directory=jobDirectory([first,other]);assert(directory.includes('aria-label="Vagas por área de atuação"'));assert(!directory.includes('category=Todas'));assert(directory.includes('<link rel="canonical" href="https://velcurriculo.com.br/vagas">'));
const filtered=jobDirectory([first],'<script>', '',1,'Todas as áreas');assert(!filtered.includes('value="<script>'));assert(filtered.includes('noindex,follow'));
console.log('PASS public discovery: bounded crawl depth across 526 pages, stable canonical links, real category navigation, relevant live jobs, expiry and duplicate link exclusion, escaped filters and a single leaf JobPosting. No live services.');
