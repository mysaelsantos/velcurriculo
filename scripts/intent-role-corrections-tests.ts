import assert from 'node:assert/strict';
import { emptyResume } from '../features/vel/velModel.js';
import { interpret, interpretVelSegment, VEL_CATALOG_VERSION } from '../packages/intent-engine/src/vel.js';
import { executeVelGroups, executionReply } from '../packages/intent-engine/src/execution.js';
import { resolveVelChatIntent } from '../shared/velChatIntents.js';
import type { DialogueContext, InterpretRequest, SemanticBank } from '../packages/intent-engine/src/index.js';
import type { VelEdit } from '../shared/velChatEdits.js';
import type { ResumeData } from '../types.js';

const now = 1000;
const base = (): ResumeData => {
  const resume = emptyResume();
  resume.personalInfo.name = 'Marcos Mzaio';
  resume.personalInfo.jobTitle = 'Assistente administrativo';
  resume.personalInfo.address = 'Rua São João, 23';
  return resume;
};
const dialogue = (lastTargets = ['jobTitle']): DialogueContext<VelEdit> => ({ session: 'roles', revision: 0, touchedAt: now, lastTargets });
let count = 0;
async function run(message: string, state = dialogue(), intake?: InterpretRequest['intake'], context = base(), bank?: SemanticBank) {
  const result = await interpret({ message, context, dialogue: state, intake, requestedAt: now, domain: 'vel.resume', catalogVersion: VEL_CATALOG_VERSION }, bank ? { bank, embed: async () => [[1]] } : {});
  const execution = executeVelGroups(context, (result.groups || []).map(group => group.operations));
  assert.deepEqual(execution.rejected, [], message);
  return { result, execution };
}
async function changed(message: string, expectedRole: string, state = dialogue(), intake?: InterpretRequest['intake']) {
  const output = await run(message, state, intake);
  const expected = base();
  expected.personalInfo.jobTitle = expectedRole;
  assert.deepEqual(output.execution.resume, expected, JSON.stringify({ message, state, result: output.result }));
  assert(!output.result.segments.some(segment => segment.kind === 'clarify'), message);
  assert.equal(executionReply(output.execution), `Atualizei cargo para ${expectedRole==='analista'?'Analista':expectedRole}.`, message);
  count++;
  return output;
}

// The production screenshot, including the social turn before the correction.
const farewell = await run('Tchau.');
assert.deepEqual(farewell.execution.resume, base());
await changed('Não, o cargo que eu tô procurando é de analista.', 'analista', farewell.result.dialogue);

const declarations: Array<[string, string]> = [
  ['O cargo que eu tô procurando é de analista.', 'analista'],
  ['O cargo que estou procurando é Analista de Dados.', 'Analista de Dados'],
  ['O cargo que eu estou buscando é de Técnico de Segurança do Trabalho.', 'Técnico de Segurança do Trabalho'],
  ['A função que eu quero é Auxiliar de Produção.', 'Auxiliar de Produção'],
  ['A vaga que procuro é de Operador de Empilhadeira.', 'Operador de Empilhadeira'],
  ['Estou procurando uma vaga de Analista de RH.', 'Analista de RH'],
  ['Eu tô buscando emprego como Técnico em Enfermagem.', 'Técnico em Enfermagem'],
  ['Procuro uma oportunidade como Analista de Qualidade.', 'Analista de Qualidade'],
  ['Busco uma vaga para Assistente de Logística.', 'Assistente de Logística'],
  ['Quero trabalhar como Desenvolvedor C++.', 'Desenvolvedor C++'],
  ['Gostaria de trabalhar como Analista de BI/SQL.', 'Analista de BI/SQL'],
  ['Meu objetivo é trabalhar como Técnico em Eletrônica.', 'Técnico em Eletrônica'],
  ['Meu cargo desejado é de Analista Financeiro.', 'Analista Financeiro'],
  ['Meu cargo é de Analista Financeiro.', 'Analista Financeiro'],
  ['Estou procurando por uma vaga de Analista Fiscal.', 'Analista Fiscal'],
  ['Quero uma vaga de Analista de Suporte.', 'Analista de Suporte'],
  ['Meu objetivo profissional é trabalhar como Analista de RH.', 'Analista de RH'],
  ['O cargo pretendido é Analista de Sistemas.', 'Analista de Sistemas'],
  ['Quero trabalhar como Engenheiro de Segurança do Trabalho e Meio Ambiente.', 'Engenheiro de Segurança do Trabalho e Meio Ambiente'],
];
for (const [message, role] of declarations) {
  for (const state of [dialogue(), dialogue(['name']), dialogue(['address']), dialogue(['name', 'age']), dialogue([])]) {
    await changed(message, role, state, 'experiences');
    await changed(`Não, ${message}`, role, state, 'name');
  }
  const local = resolveVelChatIntent(message, base());
  assert.deepEqual(local, { kind: 'edits', edits: [{ op: 'set', field: 'jobTitle', value: role }] }, message);
  assert.equal(interpretVelSegment(message, base()).target, 'jobTitle');
}

// Explicit fields win over the last target, including incomplete/invalid commands.
for (const [message, field, value] of [
  ['Não, meu nome é João da Silva.', 'name', 'João da Silva'],
  ['Não, meu endereço é Rua Carlos e Ana, 15.', 'address', 'Rua Carlos e Ana, 15'],
  ['Não, minha idade é 24.', 'age', '24'],
] as const) {
  const output = await run(message);
  const expected = base(); expected.personalInfo[field] = value;
  assert.deepEqual(output.execution.resume, expected, message); count++;
}
for (const target of ['name', 'address', 'jobTitle']) {
  const state = dialogue([target]);
  state.pending = { target, message: `Editar ${target}`, slot: 'value', operations: [] };
  const output = await changed('Não, o cargo que eu tô procurando é de analista.', 'analista', state);
  assert.equal(output.result.continued, false);
  if (target !== 'jobTitle') assert.equal(output.result.dialogue?.pending?.target, target);
}
await changed('Não, é Analista de Dados.', 'Analista de Dados');
for (const role of ['Analista de Dados', 'Técnico em Enfermagem', 'Qualidade', 'Assistente, setor de vendas', 'Pesquisa e Desenvolvimento', 'Analista de RH / DP', 'Engenheiro de Segurança do Trabalho e Meio Ambiente']) {
  const output = await run(`Cargo: ${role}`);
  assert.equal(output.execution.resume.personalInfo.jobTitle, role); count++;
}

const bank: SemanticBank = { version: VEL_CATALOG_VERSION, model: 'fixture', queryVersion: 4, dimension: 1, entries: [{ id: 'jobTitle', vectors: [[1]], negatives: [], threshold: 0, margin: 0 }] };
for (const message of [
  'Não, o cargo que eu tô procurando é de analista ou assistente.',
  'Não, o cargo que eu tô procurando é de analista, mas não tenho certeza.',
  'O cargo que eu tô procurando é de analista?',
  'Estou procurando uma vaga de analista?',
  'Quero trabalhar como analista se você achar melhor.',
  'Não quero trabalhar como analista.',
  'Meu irmão está procurando uma vaga de analista.',
  'O cargo que meu irmão está procurando é de analista.',
  'Trabalhei como analista.',
  'O cargo que eu tô procurando é de',
  'Estou procurando uma vaga de',
  'Não, é o cargo que eu tô procurando.',
  'Não, estou procurando emprego.',
  'Não, edite meu endereço.',
  'Não, meu telefone é 123.',
]) {
  for (const intake of [undefined, 'jobTitle'] as const) {
    const output = await run(message, dialogue(), intake, base(), bank);
    assert.deepEqual(output.execution.resume, base(), JSON.stringify({ message, intake, result: output.result })); count++;
  }
}
console.log(`PASS ${count} role and correction cases: full resumes, local shortcuts, social turns, explicit fields, pending values, speech variants and semantic negatives`);
