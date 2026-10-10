import assert from 'node:assert/strict';
import { emptyResume } from '../features/vel/velModel.js';
import { interpret, VEL_CATALOG_VERSION } from '../packages/intent-engine/src/vel.js';
import { executeVelGroups } from '../packages/intent-engine/src/execution.js';
import { buildVelChatMessages } from '../server/ai/velChat.js';
import type { ResumeData } from '../types.js';

const base = (): ResumeData => ({ ...emptyResume(), personalInfo: { ...emptyResume().personalInfo, name: 'Ana Silva', age: '30', phone: '11987654321' }, skills: ['Excel', 'Photoshop'], summary: 'Atendimento ao público.' });
const request = (message: string, context = base()) => interpret({ message, context, domain: 'vel.resume', catalogVersion: VEL_CATALOG_VERSION });
let count = 0;
const prefixes = ['', 'Pode ', 'Você pode ', 'Você poderia ', 'Você consegue ', 'Eu quero que você ', 'Quero que ', 'Queria que você ', 'Eu gostaria que você ', 'Gostaria de ', 'Por favor, eu quero que você ', 'Por gentileza, '];
const suffixes = ['.', '?', ', por favor.', ', pode ser?', ', tá bom?'];
const edits: Array<[string, (r: ResumeData) => void]> = [
  ['mude o nome para Marcos Santos', r => { r.personalInfo.name = 'Marcos Santos'; }],
  ['muda meu nome para Marcos Santos', r => { r.personalInfo.name = 'Marcos Santos'; }],
  ['troca meu nome para Marcos Santos', r => { r.personalInfo.name = 'Marcos Santos'; }],
  ['coloca minha idade como 23 anos', r => { r.personalInfo.age = '23'; }],
  ['altera a idade para 24', r => { r.personalInfo.age = '24'; }],
  ['trocasse o estado civil para casada', r => { r.personalInfo.maritalStatus = 'Casado(a)'; }],
  ['remove a habilidade Photoshop', r => { r.skills = ['Excel']; }],
  ['removesse a habilidade Photoshop', r => { r.skills = ['Excel']; }],
  ['desativa o QR Code do WhatsApp', r => { r.style.showQRCode = false; }],
];
for (const prefix of prefixes) for (const suffix of suffixes) for (const [command, change] of edits) {
  const message = prefix + command + suffix, before = base(), expected = structuredClone(before);
  change(expected);
  const result = await request(message, before);
  assert(result.segments.every(s => s.kind === 'edit'), `${message}: ${JSON.stringify(result.segments)}`);
  assert.equal(result.dialogue?.pending, undefined, message);
  assert.deepEqual(executeVelGroups(before, result.segments.map(s => s.operations)).resume, expected, message);
  count++;
}
for (const prefix of prefixes) for (const command of ['revise meu resumo profissional', 'revisa meu resumo profissional', 'revisasse meu resumo profissional', 'melhora meu resumo']) {
  const result = await request(prefix + command + '?');
  assert.equal(result.segments.length, 1);
  assert.equal(result.segments[0].kind, 'generate', prefix + command);
  assert.equal(result.segments[0].target, 'summary');
  assert.equal(result.dialogue?.pending, undefined);
  count++;
}
for (const message of ['Não coloca minha idade como 23 anos', 'Eu quero que você não remova a habilidade Photoshop', 'Não quero que você mude meu nome para Marcos Santos', 'Você pode mudar meu nome para Marcos Santos se você achar melhor?', 'Como mudar meu nome para Marcos Santos?', 'Meu irmão quer que você coloque minha idade como 23 anos', 'Coloca minha idade como 100 anos', 'Pode trocar minha idade para 23,5?', 'Pode alterar meu telefone para 123?', 'Remova a habilidade desconhecida']) {
  const before = base(), result = await request(message, before);
  assert.deepEqual(executeVelGroups(before, result.segments.filter(s => s.kind === 'edit').map(s => s.operations)).resume, before, message);
  count++;
}
for (const message of ['Coloca minha idade', 'Pode adicionar inglês?', 'Quero que você mude meu nome']) {
  const result = await request(message);
  assert(result.segments.some(s => s.kind === 'open' || s.kind === 'clarify'), message);
  assert(!result.segments.some(s => s.kind === 'edit'), message);
  count++;
}
for (const [message, value] of [
  ['Muda meu nome para "Muda Silva"', 'Muda Silva'],
  ['Eu quero que você mude meu nome para "Ana, pode ser"', 'Ana, pode ser'],
  ['Muda meu nome para João e Maria', 'João e Maria'],
  ['Troca meu endereço para Rua Muda e Altera, 24', 'Rua Muda e Altera, 24'],
  ['Muda meu cargo para Organização e Melhora contínua', 'Organização e Melhora contínua'],
] as const) {
  const result = await request(message), operations = result.segments.flatMap(s => s.operations);
  assert.equal(operations.length, 1, message);
  assert.equal((operations[0] as {value:string}).value, value, message);
  count++;
}
{
  const message = 'Eu quero que você coloque a idade como 23 e eu gostaria que você trocasse o estado civil para casada';
  const before = base(), result = await request(message, before), expected = structuredClone(before);
  expected.personalInfo.age = '23'; expected.personalInfo.maritalStatus = 'Casado(a)';
  assert.deepEqual(executeVelGroups(before, result.segments.filter(s => s.kind === 'edit').map(s => s.operations)).resume, expected, message);
  count++;
}
// References that actually require a choice must still ask for the item, not
// turn the user's authorization into a second blanket approval step.
{
  const before=base();
  before.courses=[{id:'c1',name:'Excel',institution:'A',completionDate:'2020'},{id:'c2',name:'Excel',institution:'B',completionDate:'2024'}];
  const result=await request('Eu quero que você apague o curso Excel',before);
  assert.equal(result.segments[0].kind,'clarify');
  assert.equal(result.segments[0].choices?.length,2);
  assert.deepEqual(executeVelGroups(before,result.segments.map(s=>s.operations)).resume,before);
  count++;
}
const system = buildVelChatMessages('Revise meu resumo', [], base(), 'summary')[0].content;
assert(system.includes('Execute sem perguntar "posso aplicar?"'), 'The AI must not reconfirm an already authorized request');
console.log(`PASS ${count} direct requests, generation routing, missing data, literal values and rejection guards`);
