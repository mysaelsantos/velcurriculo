import assert from 'node:assert/strict';
import fs from 'node:fs';
import {performance} from 'node:perf_hooks';
import {interpret,interpretVelSegment,VEL_CATALOG_VERSION} from '../packages/intent-engine/src/vel.js';
import {executeVelGroups} from '../packages/intent-engine/src/execution.js';
import {emptyResume} from '../features/vel/velModel.js';
const base=()=>({...emptyResume(),personalInfo:{...emptyResume().personalInfo,name:'Ana Silva',age:'30'}});
const fields=[['nome completo','name','João e Maria Santos'],['cargo desejado','jobTitle','Técnico de enfermagem'],['idade','age','24'],['endereço','address','Rua da Paz e João, 25'],['telefone','phone','11987654321'],['correio eletrônico','email','marcos@example.com'],['estado civil','maritalStatus','Solteiro(a)']] as const;
const verbs=['Mude','Altere','Troque','Ponha','Insira','Salve','Deixe','Use','Ajusta','Corrige','Preenche'];
const wrappers=['','Por gentileza, ','Você poderia ','Favor '];
let checked=0;const timings:number[]=[];
for(const [alias,field,value]of fields)for(const verb of verbs)for(const wrapper of wrappers){
 const message=`${wrapper}${verb} o ${alias} para ${value}`,before=base(),expected=base();expected.personalInfo[field]=value;
 const start=performance.now(),result=interpretVelSegment(message,before);timings.push(performance.now()-start);
 assert.deepEqual(executeVelGroups(before,[result.operations]).resume,expected,message);checked++;
}
for(const [alias,field,value]of fields)for(const verb of ['Mude','Troque','Altere']){
 const before=base(),expected=base();expected.personalInfo[field]=value;
 const message=`${verb} o ${alias} por ${value}`;assert.deepEqual(executeVelGroups(before,[interpretVelSegment(message,before).operations]).resume,expected,message);checked++;
}
for(const message of ['Gostaria que você mudasse o nome para Marcos Santos','Gostaria que você trocasse o nome para Marcos Santos','Eu gostaria que você alterasse o nome para Marcos Santos']){assert.deepEqual(interpretVelSegment(message,base()).operations,[{op:'set',field:'name',value:'Marcos Santos'}]);checked++;}
for(const [alias]of fields){for(const verb of verbs){const message=`${verb} o ${alias}`;assert.deepEqual(interpretVelSegment(message,base()).operations,[],message);checked++;}}
for(const [alias,,value]of fields)for(const verb of ['Mude','Ponha','Insira','Salve','Deixe','Use']){
 for(const message of [`Por gentileza, não ${verb} o ${alias} para ${value}`,`Como ${verb} o ${alias} para ${value}?`]){assert.deepEqual(interpretVelSegment(message,base()).operations,[],message);checked++;}
}
const spelling=['Gleice Kelly, escrito G-L-E-Y-C-E','Gleice Kelly, a grafia é com Y e S','G-L-E-I-C-E Kelly','José Silva, com acento no é','Ana Silva com N dobrado','Ana Silva em letras maiúsculas','Ana Silva, sobrenome sem acento'];
const request={domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,context:base()};
for(const value of spelling){const result=await interpret({...request,message:`Troque o nome para ${value}`});assert.deepEqual(result.groups,[],value);assert.equal(result.dialogue?.pending?.target,'name',value);const answered=await interpret({...request,message:'Gleysy Kelly',dialogue:result.dialogue});assert.deepEqual(answered.segments[0].operations,[{op:'set',field:'name',value:'Gleysy Kelly'}]);checked+=2;}
for(const verb of ['Corrija','Corrige','Revisar','Aprimore','Reformule'])for(const article of ['meu','o meu']){
 const message=`${verb} ${article} resumo profissional e corrija erros de português`;
 const result=await interpret({...request,message});assert.deepEqual(result.segments.map(s=>[s.kind,s.target]),[['generate','summary']],message);assert.deepEqual(result.groups,[]);checked++;
}
for(const message of ['Não aprimore meu resumo','Não reformule meu resumo','Não corrija meu resumo']){assert.equal((await interpret({...request,message})).segments[0].kind,'ignore');checked++;}
for(const value of ['Estela Santos','Érica Souza','Emília Alves','João e Maria Santos'])for(const message of [`Meu nome é ${value}`,`Mude o nome para ${value} por favor`,`Por favor, troque o nome por ${value}.`]){assert.deepEqual(interpretVelSegment(message,base()).operations,[{op:'set',field:'name',value}],message);checked++;}
timings.sort((a,b)=>a-b);fs.mkdirSync('artifacts/intent-engine',{recursive:true});
fs.writeFileSync('artifacts/intent-engine/language-variants.json',JSON.stringify({checked,source:'synthetic reviewed language families; not live ASR',ruleMs:{p50:timings[Math.floor(timings.length*.5)],p95:timings[Math.floor(timings.length*.95)]}},null,2));
console.log(`PASS ${checked} variants: synonyms, polite requests, missing values, questions/negations, spelling dialogue, generation scope; full-resume comparisons`);
