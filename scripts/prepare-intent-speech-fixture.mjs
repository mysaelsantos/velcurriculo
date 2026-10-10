/** Text metadata only: do not download audio or use this corpus for training. */
import fs from 'node:fs';
import {createHash} from 'node:crypto';
const revision='70bb2e84b976b7e960aa89f1c648e09c59f894dd';
const url=`https://huggingface.co/datasets/google/fleurs/resolve/${revision}/data/pt_br/test.tsv`;
const response=await fetch(url);if(!response.ok)throw Error(`FLEURS metadata: ${response.status}`);
const raw=await response.text(),seen=new Set();
const samples=[];for(const row of raw.trim().split('\n')){const [id,recording,transcript,normalized]=row.split('\t');if(seen.has(id))continue;seen.add(id);samples.push({id,recording,transcript,normalized,expected:'no_edit'});if(samples.length===50)break;}
if(samples.length!==50)throw Error('Unexpected metadata format');
const fixture={source:'Google FLEURS',language:'pt_br',split:'test',revision,url,license:'CC-BY-4.0',attribution:'Conneau et al., FLEURS: Few-shot Learning Evaluation of Universal Representations of Speech (2022). https://huggingface.co/datasets/google/fleurs',metadataSha256:createHash('sha256').update(raw).digest('hex'),selection:'First 50 distinct utterance IDs in the pinned test TSV. Human-reviewed background speech negatives. Recorded read speech; not ASR-generated or spontaneous curriculum commands.',samples};
fs.mkdirSync('packages/intent-engine/fixtures',{recursive:true});fs.writeFileSync('packages/intent-engine/fixtures/fleurs-pt-br-test.json',JSON.stringify(fixture,null,2)+'\n');
console.log('Prepared 50 distinct PT-BR recorded speech transcripts; text metadata only.');
