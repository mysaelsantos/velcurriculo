import assert from 'node:assert/strict';
import {test} from 'node:test';
import {publicJobApiCache} from '../server/jobs/publicApiCache.js';
import type {PublicJob} from '../server/jobs/registry.js';

const now=new Date('2026-12-12T17:00:00Z');
const at=(seconds:number)=>new Date(now.getTime()+1000*seconds).toISOString();
const sample=(state:PublicJob['state']='open',lastSeenAt=at(-10),validThrough=at(3600)):PublicJob=>
  ({state,lastSeenAt,job:{validThrough}} as PublicJob);
const policy=(seconds:number)=>`public, max-age=0, s-maxage=${seconds}, must-revalidate`;

test('anonymous public response gets a short shared cache with no stale window',()=>{
  assert.equal(publicJobApiCache({},[sample()],now),policy(60));
});

test('credentials and range reads never opt into a shared cache',()=>{
  for(const headers of [{authorization:'Bearer test'},{cookie:'session=test'},{range:'bytes=0-9'}])
    assert.equal(publicJobApiCache(headers,[sample()],now),'no-store');
});

test('expiry and confirmation deadlines constrain both detail and full feed',()=>{
  assert.equal(publicJobApiCache({},[sample(),sample('open',at(-10),at(25))],now),policy(24));
  assert.equal(publicJobApiCache({},[sample('open',at(-48*3600+10))],now),policy(9));
  assert.equal(publicJobApiCache({},[sample('unverified',at(8))],now),policy(7));
  assert.equal(publicJobApiCache({},[sample('open',at(-10),at(1))],now),'no-store');
  assert.equal(publicJobApiCache({},[sample('unverified',at(8))],now,new Date(at(9))),'no-store');
});
