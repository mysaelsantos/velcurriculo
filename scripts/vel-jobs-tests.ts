import assert from 'node:assert/strict';
import {filterJobs,jobMode,jobSource,jobApplyLink,jobPublicLink,readSavedJobs,saveJobsOnDevice} from '../features/vel/velJobs.js';
import {viewAfterSwipe} from '../shared/horizontalSwipe.js';
import type {JobPost} from '../types.js';
const base={company:'Estúdio Exemplo',salary:null,description:null,tags:['CLT'],status:'published',featured:false,createdAt:'2026-10-19'} as const;
const jobs:JobPost[]=[
  {...base,id:'1',title:'Assistente administrativo',location:'São Paulo, SP',workMode:'Presencial',tags:[...base.tags]},
  {...base,id:'2',title:'Designer',location:'Brasil',workMode:'remote',tags:[...base.tags]},
  {...base,id:'3',title:'Analista',location:'Belo Horizonte, MG',workMode:'Híbrido',tags:[...base.tags]},
  {...base,id:'4',title:'Outra oportunidade',location:null,workMode:null,tags:[]},
];
assert.deepEqual(filterJobs(jobs,'assistente','sao paulo','Todas').map(job=>job.id),['1']);
assert.deepEqual(filterJobs(jobs,'estudio','','Remoto').map(job=>job.id),['2']);
assert.equal(filterJobs(jobs,'','Rio de Janeiro','Todas').length,0);
assert.equal(jobMode(null),null,'Missing mode is not assumed to mean remote');
assert.equal(jobSource({...jobs[0],applyUrl:'javascript:alert(1)'}),null);
assert.equal(jobSource({...jobs[0],applyUrl:'https://login:secret@example.com'}),null);
assert.equal(jobSource({...jobs[0],applyUrl:'https://www.example.com/vaga'}),'example.com');
const savedJob={...jobs[0],id:'00000000-0000-4000-8000-000000000001',applyUrl:'https://empresa.example/vaga'};
assert.equal(jobApplyLink(savedJob,true),savedJob.applyUrl);
assert.equal(jobApplyLink(savedJob,false),null,'An old favorite must reconfirm availability on its public page');
assert.equal(jobApplyLink({...savedJob,validThrough:'2026-10-18'},true,Date.parse('2026-10-19')),null);
assert.equal(jobPublicLink(savedJob),'https://velcurriculo.com.br/vagas/'+savedJob.id);
assert.equal(jobPublicLink({...savedJob,id:'../../private'}),null);
assert.equal(viewAfterSwipe('cv','left'),'chat');
assert.equal(viewAfterSwipe('chat','left'),'jobs');
assert.equal(viewAfterSwipe('jobs','right'),'chat');
assert.equal(viewAfterSwipe('chat','right'),'cv');
assert.equal(viewAfterSwipe('jobs','left'),null);
assert.equal(viewAfterSwipe('cv','right'),null);
let stored='';
const descriptor=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
try {
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>stored,setItem:(_key:string,value:string)=>{stored=value;}}});
  assert.equal(saveJobsOnDevice(jobs),true);
  assert.deepEqual(readSavedJobs().map(job=>job.id),['1','2','3','4']);
  stored='{malformed';assert.deepEqual(readSavedJobs(),[]);
  stored=JSON.stringify([null,{},jobs[0],jobs[0],{...jobs[1],tags:[12]},{...jobs[2],company:55}]);
  assert.deepEqual(readSavedJobs().map(job=>job.id),['1'],'Damaged or duplicate local favorites cannot crash the list');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){throw new Error('Storage denied');}});
  assert.deepEqual(readSavedJobs(),[]);
  assert.equal(saveJobsOnDevice(jobs),false,'Storage denial must not report a successful save');
}finally{
  if(descriptor)Object.defineProperty(globalThis,'localStorage',descriptor);
  else Reflect.deleteProperty(globalThis,'localStorage');
}
console.log('PASS jobs: combined search, unknown modes, safe links, three-screen navigation and resilient device favorites.');
