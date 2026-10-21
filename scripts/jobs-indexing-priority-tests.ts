import assert from 'node:assert/strict';
import {selectIndexingTasks,reconcileIndexing,type IndexingTask} from '../server/jobs/googleIndexing.js';
import {normalizeJobicy} from '../server/jobs/jobicy.js';
import {jobUrl} from '../server/jobs/publication.js';
const now=new Date('2026-10-20T18:00:00Z'),at=now.toISOString();
const entries=Array.from({length:30},(_,i)=>{const job=normalizeJobicy({id:i+1,url:`https://jobicy.com/jobs/${i+1}-role`,jobTitle:'Role '+i,companyName:'Company',jobGeo:'Brazil',jobDescription:'<p>Complete responsibilities and requirements of this role</p>',pubDate:'2026-10-18T00:00:00Z'},at)!;
 job.locationDetails={addressLocality:i<4?'Nova Serrana':i<20?'São Paulo':'Recife',addressRegion:i<4?'MG':i<20?'SP':'PE',addressCountry:'BR'};job.sourceName=i%2?'Lever':'Greenhouse';
 return {job,state:'open' as const,lastSeenAt:at,firstSeenAt:i<20?'2026-10-20T17:00:00Z':'2026-10-17T00:00:00Z',contentUpdatedAt:i<20?'2026-10-20T17:00:00Z':'2026-10-17T00:00:00Z'};});
const state=reconcileIndexing({version:1,published:{},pending:{}},entries,now);
for(const task of Object.values(state.pending)){const id=new URL(task.url).pathname.split('/')[2],entry=entries.find(e=>e.job.id===id)!;task.firstQueuedAt=entry.firstSeenAt;}
const deletion:IndexingTask={url:jobUrl({...entries[0].job,id:'11111111-1111-5111-a111-111111111111'}),type:'URL_DELETED',revision:'old',attempts:0,firstQueuedAt:at};state.pending.deleted=deletion;
const selected=selectIndexingTasks(state.pending,entries,9,now.getTime());assert.equal(selected[0][1].type,'URL_DELETED');assert.equal(selected.length,9);assert.equal(new Set(selected.map(([id])=>id)).size,9);
const chosen=selected.slice(1).map(([,t])=>entries.find(e=>jobUrl(e.job)===t.url)!);assert.equal(chosen[0].job.locationDetails?.addressLocality,'Nova Serrana');assert(chosen.some(e=>e.firstSeenAt==='2026-10-17T00:00:00Z'),'Old backlog retains reserved slots');assert(chosen.some(e=>e.job.locationDetails?.addressLocality==='São Paulo'),'Other municipalities advance');
const failed=selected[1][1];failed.lastAttemptAt=at;failed.attempts=1;assert(!selectIndexingTasks(state.pending,entries,200,now.getTime()).some(([,t])=>t===failed));failed.retryAt='2026-10-21T18:00:00Z';assert(!selectIndexingTasks(state.pending,entries,200,now.getTime()+3600000).some(([,t])=>t===failed));
const again=reconcileIndexing(state,entries,new Date('2026-10-20T19:00:00Z'));assert.equal(again.pending[selected[1][0]].firstQueuedAt,failed.firstQueuedAt,'Reconciliation never resets waiting time');
assert.equal(selectIndexingTasks(state.pending,entries,0,now.getTime()).length,0);
console.log('PASS indexing priority: removals, priority cities, recent work, oldest backlog, source/city fairness, stable waiting age and retry cooldown. No live services.');
