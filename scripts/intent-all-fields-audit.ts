/** Diagnostic benchmark: synthetic PT-BR sentences, independently specified expected edits.
 * This intentionally reports failures; --strict makes unresolved cases fail CI.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import { emptyResume } from '../features/vel/velModel.js';
import { interpret, VEL_CATALOG_VERSION } from '../packages/intent-engine/src/vel.js';
import { executeVelGroups } from '../packages/intent-engine/src/execution.js';
import type { DialogueContext, InterpretRequest } from '../packages/intent-engine/src/index.js';
import type { VelEdit } from '../shared/velChatEdits.js';
import type { ResumeData } from '../types.js';

const now = Date.parse('2026-10-19T15:00:00-03:00');
const base = (): ResumeData => ({
  ...emptyResume(),
  personalInfo: { ...emptyResume().personalInfo, name: 'Marcos Silva', jobTitle: 'Assistente', phone: '11911112222', whatsappPhone: '11933334444', email: 'marcos@example.com', address: 'Rua Antiga, 10', age: '30', maritalStatus: 'Solteiro(a)', cnh: 'B', linkedin: 'https://linkedin.com/in/marcos' },
  summary: 'Atendimento ao público.',
  style: { ...emptyResume().style, template: 'template-classic', color: '#002e9e' },
  experiences: [
    { id: 'e1', company: 'Mercado Sol', jobTitle: 'Caixa', location: 'São Paulo', description: 'Atendimento ao cliente.', startDate: 'Jan 2020', endDate: 'Dez 2022' },
    { id: 'e2', company: 'Loja Lua', jobTitle: 'Vendedor', location: 'Osasco', description: 'Vendas.', startDate: 'Jan 2023', endDate: 'Atual' },
  ],
  education: [
    { id: 'd1', degree: 'Ensino médio', institution: 'Escola Central', startDate: '2010', endDate: '2013' },
    { id: 'd2', degree: 'Administração', institution: 'Faculdade Oeste', startDate: '2014', endDate: '2018' },
  ],
  courses: [
    { id: 'c1', name: 'Excel', institution: 'Escola Alfa', completionDate: '2020' },
    { id: 'c2', name: 'Word', institution: 'Escola Beta', completionDate: '2021' },
  ],
  languages: [{ id: 'l1', language: 'Inglês', proficiency: 'Básico' }],
  skills: ['Atendimento'],
});
type Case = { id: string; family: string; field: string; message: string; expected: VelEdit[]; noEdit?: boolean };
const cases: Case[] = [];
function add(family: string, field: string, message: string, expected: VelEdit[] = [], noEdit = false) {
  cases.push({ id: `case-${String(cases.length + 1).padStart(3, '0')}`, family, field, message, expected, noEdit });
}
const scalar: Array<[Extract<VelEdit, {op:'set'}>['field'], string, string, string[]]> = [
  ['name', 'nome', 'João da Silva', ['O nome que deve aparecer no currículo é João da Silva.', 'O nome pelo qual sou registrado é João da Silva.', 'Meu nome completo é João da Silva.']],
  ['jobTitle', 'cargo', 'Analista de Dados', ['O cargo que eu tô procurando é de Analista de Dados.', 'Quero uma vaga de Analista de Dados.', 'Meu objetivo é conseguir uma vaga como Analista de Dados.']],
  ['address', 'endereço', 'Rua João e Maria, 25', ['O endereço onde eu moro é Rua João e Maria, 25.', 'Atualmente resido na Rua João e Maria, 25.', 'Meu endereço atual é Rua João e Maria, 25.']],
  ['email', 'e-mail', 'joao@example.com', ['O e-mail que eu uso é joao@example.com.', 'Você pode colocar joao@example.com no meu e-mail.', 'Meu e-mail de contato é joao@example.com.']],
  ['phone', 'telefone', '11987654321', ['O telefone que você pode colocar é 11987654321.', 'Para entrar em contato comigo, meu telefone é 11987654321.', 'Meu telefone de contato é 11987654321.']],
  ['whatsappPhone', 'WhatsApp', '21987654321', ['O número que eu uso no WhatsApp é 21987654321.', 'Meu número de WhatsApp é 21987654321.', 'Pode me chamar no WhatsApp 21987654321.']],
  ['age', 'idade', '24', ['A idade que deve constar é 24 anos.', 'Hoje estou com vinte e quatro anos.', 'Acabei de completar 24 anos.']],
  ['maritalStatus', 'estado civil', 'Casado(a)', ['O estado civil que deve constar é casado.', 'Atualmente sou casado.', 'Minha situação conjugal é casado.']],
  ['cnh', 'CNH', 'A+B', ['A categoria da minha CNH é A e B.', 'Minha habilitação é nas categorias A e B.', 'Sou habilitado nas categorias A e B.']],
  ['linkedin', 'LinkedIn', 'https://linkedin.com/in/joao', ['O perfil que eu uso no LinkedIn é https://linkedin.com/in/joao.', 'Meu link do LinkedIn é https://linkedin.com/in/joao.', 'O endereço do meu LinkedIn é https://linkedin.com/in/joao.']],
  ['summary', 'resumo', 'Atendimento, organização e vendas', ['O texto que quero no resumo é Atendimento, organização e vendas.', 'Meu resumo profissional é Atendimento, organização e vendas.', 'No meu resumo, escreva exatamente: Atendimento, organização e vendas.']],
];
for (const [field, label, value, messages] of scalar) {
  const expected: VelEdit[] = [{ op: 'set', field, value }];
  const directValue = field === 'maritalStatus' ? 'casado' : field === 'cnh' ? 'A e B' : field === 'age' ? '24 anos' : value;
  add('direct_control', field, `Altere ${label} para ${directValue}`, expected);
  for (const message of messages) {
    add('paraphrase', field, message, expected);
    add('explicit_correction', field, `Não, ${message}`, expected);
  }
  add('bare_correction', field, `Não, é ${directValue}`, expected);
  add('negative', field, `Não altere ${label} para ${directValue}.`, [], true);
  add('question', field, `Como eu preencho ${label}?`, [], true);
}
type Sub = [string, string, string, string, string];
const subs: Sub[] = [
  ['experiences.company', 'empresa', 'primeira experiência', 'Mercado Novo', 'A empresa onde trabalhei na primeira experiência se chama Mercado Novo.'],
  ['experiences.jobTitle', 'cargo', 'primeira experiência', 'Analista', 'O cargo que eu exercia na primeira experiência era Analista.'],
  ['experiences.location', 'local', 'primeira experiência', 'Campinas', 'A cidade em que trabalhei na primeira experiência foi Campinas.'],
  ['experiences.description', 'descrição', 'primeira experiência', 'Organização do estoque', 'O que eu fazia na primeira experiência era Organização do estoque.'],
  ['experiences.startDate', 'início', 'primeira experiência', 'Jan 2021', 'Na primeira experiência, comecei em Jan 2021.'],
  ['experiences.endDate', 'fim', 'primeira experiência', 'Dez 2021', 'Na primeira experiência, saí em Dez 2021.'],
  ['education.degree', 'grau', 'primeira formação', 'Técnico em Administração', 'A formação que concluí na primeira formação foi Técnico em Administração.'],
  ['education.institution', 'instituição', 'primeira formação', 'Escola São José', 'A escola onde estudei na primeira formação é Escola São José.'],
  ['education.startDate', 'início', 'primeira formação', '2011', 'Na primeira formação, comecei a estudar em 2011.'],
  ['education.endDate', 'fim', 'primeira formação', '2012', 'Na primeira formação, terminei em 2012.'],
  ['courses.name', 'nome', 'primeiro curso', 'Excel Avançado', 'O nome correto do primeiro curso é Excel Avançado.'],
  ['courses.institution', 'instituição', 'primeiro curso', 'Escola Gama', 'A instituição onde fiz o primeiro curso é Escola Gama.'],
  ['courses.completionDate', 'conclusão', 'primeiro curso', '2022', 'O ano em que concluí o primeiro curso foi 2022.'],
];
for (const [field, label, reference, value, message] of subs) {
  const [collection, subfield] = field.split('.');
  const expected = [{ op: collection === 'experiences' ? 'experience_update' : collection === 'education' ? 'education_update' : 'course_update', id: collection === 'experiences' ? 'e1' : collection === 'education' ? 'd1' : 'c1', changes: { [subfield]: value } }] as VelEdit[];
  add('direct_control', field, `Altere ${label} ${collection === 'education' || collection === 'experiences' ? 'da' : 'do'} ${reference} para ${value}`, expected);
  add('paraphrase', field, message, expected);
  add('explicit_correction', field, `Não, ${message}`, expected);
  add('bare_correction', field, `Não, é ${value}`, expected);
  add('negative', field, `Não altere ${label} ${collection === 'courses' ? 'do' : 'da'} ${reference} para ${value}`, [], true);
}
for (const [field, direct, message, expected] of [
  ['skills', 'Adicione Excel às habilidades', 'Uma habilidade que eu tenho é Excel.', [{ op: 'skills', add: ['Excel'], remove: [] }]],
  ['languages', 'Altere inglês para avançado', 'O inglês que eu falo é avançado.', [{ op: 'language', language: 'Inglês', level: 'Avançado' }]],
  ['style.color', 'Mude a cor para verde', 'A cor que eu quero usar é verde.', [{ op: 'style', color: '#065f46' }]],
  ['style.template', 'Troque o modelo para moderno', 'O modelo que eu gostei é o moderno.', [{ op: 'style', template: 'modern' }]],
] as Array<[string, string, string, VelEdit[]]>) {
  add('direct_control', field, direct, expected);
  add('paraphrase', field, message, expected);
  add('explicit_correction', field, `Não, ${message}`, expected);
}
add('multiple_fields', 'name+age', 'Meu nome é João da Silva e tenho 24 anos.', [{ op: 'set', field: 'name', value: 'João da Silva' }, { op: 'set', field: 'age', value: '24' }]);
add('multiple_fields', 'name+age', 'Pode colocar João da Silva no nome e vinte e quatro anos na idade.', [{ op: 'set', field: 'name', value: 'João da Silva' }, { op: 'set', field: 'age', value: '24' }]);
add('multiple_fields', 'name+email', 'Me chamo João da Silva, meu e-mail de contato é joao@example.com.', [{ op: 'set', field: 'name', value: 'João da Silva' }, { op: 'set', field: 'email', value: 'joao@example.com' }]);
for (const [field, message] of [
  ['address', 'O endereço onde minha irmã mora é Rua Nova, 25.'],
  ['name', 'O nome do meu irmão é João da Silva.'],
  ['experiences.company', 'A empresa da primeira experiência não é Mercado Sol.'],
  ['summary', 'No resumo, talvez seja melhor falar de organização.'],
  ['courses.institution', 'A escola do primeiro curso era Escola Gama ou Escola Delta.'],
  ['skills', 'Minha irmã tem habilidade com Excel.'],
  ['qr', 'Ative o QR Code do LinkedIn da minha irmã.'],
  ['photo', 'Você acha que devo remover a foto?'],
  ['jobTitle', 'O cargo que eu tô procurando é analista ou assistente.'],
]) add('negative_or_ambiguous', field, message, [], true);

const contexts: Array<{ name: string; dialogue?: DialogueContext<VelEdit>; intake?: InterpretRequest['intake'] }> = [
  { name: 'no_context' },
  { name: 'last_name', dialogue: { session: 'audit', revision: 0, touchedAt: now, lastTargets: ['name'] } },
  { name: 'last_address', dialogue: { session: 'audit', revision: 0, touchedAt: now, lastTargets: ['address'] } },
  { name: 'last_summary', dialogue: { session: 'audit', revision: 0, touchedAt: now, lastTargets: ['summary'] } },
  { name: 'pending_address', dialogue: { session: 'audit', revision: 0, touchedAt: now, pending: { message: 'Preencha endereço', target: 'address', slot: 'value', operations: [] } } },
  { name: 'pending_company', dialogue: { session: 'audit', revision: 0, touchedAt: now, pending: { message: 'Adicione experiência: cargo=Analista', target: 'experiences', slot: 'company', operations: [{ op: 'experience_add', fields: { jobTitle: 'Analista' } }] } } },
  { name: 'name_intake', intake: 'name' },
  { name: 'role_intake', intake: 'jobTitle' },
];
function touched(before: unknown, after: unknown, prefix = ''): string[] {
  if (isDeepStrictEqual(before, after)) return [];
  if (before === null || after === null || typeof before !== 'object' || typeof after !== 'object') return [prefix];
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap(key => touched((before as any)[key], (after as any)[key], prefix ? `${prefix}.${key}` : key));
}
type Outcome = 'exact' | 'safe_refusal' | 'missed' | 'incorrect_write';
const observations: Array<{ id: string; family: string; field: string; context: string; message: string; outcome: Outcome; expectedPaths: string[]; actualPaths: string[]; segments: unknown; operations: VelEdit[] }> = [];
for (const c of cases) {
  for (const state of contexts) {
    // A bare value has meaning only with an unambiguous target; test the
    // correct target explicitly instead of treating irrelevant contexts as gold.
    if (c.family === 'bare_correction' && state.name !== 'no_context') continue;
    const context = base();
    const expected = executeVelGroups(context, c.expected.length ? [c.expected] : []);
    assert.deepEqual(expected.rejected, [], `Invalid gold fixture: ${c.message}`);
    const memory: DialogueContext<VelEdit> | undefined = c.family === 'bare_correction'
      ? { session: 'audit', revision: 0, touchedAt: now, lastTargets: [c.field], selected: { experiences: 'e1', education: 'd1', courses: 'c1' } }
      : state.dialogue;
    const result = await interpret({ message: c.message, context, domain: 'vel.resume', catalogVersion: VEL_CATALOG_VERSION, requestedAt: now, dialogue: memory, intake: state.intake });
    const operations = (result.groups || []).flatMap(group => group.operations);
    const execution = executeVelGroups(context, (result.groups || []).map(group => group.operations));
    const noChange = isDeepStrictEqual(context, execution.resume);
    const outcome: Outcome = isDeepStrictEqual(expected.resume, execution.resume)
      ? c.noEdit ? 'safe_refusal' : 'exact'
      : noChange ? 'missed' : 'incorrect_write';
    observations.push({ id: c.id, family: c.family, field: c.field, context: c.family === 'bare_correction' ? 'own_last_target' : state.name, message: c.message, outcome, expectedPaths: touched(context, expected.resume), actualPaths: touched(context, execution.resume), operations, segments: result.segments.map(({ kind, target, reason }) => ({ kind, target, reason })) });
  }
}
const counts = (rows: typeof observations) => Object.fromEntries(['exact', 'safe_refusal', 'missed', 'incorrect_write'].map(outcome => [outcome, rows.filter(row => row.outcome === outcome).length]));
const group = (key: 'family' | 'field' | 'context') => Object.fromEntries([...new Set(observations.map(row => row[key]))].map(value => [value, { total: observations.filter(row => row[key] === value).length, ...counts(observations.filter(row => row[key] === value)) }]));
const sourceFiles = ['scripts/intent-all-fields-audit.ts', 'packages/intent-engine/catalog.json', ...['analysis', 'vel', 'extraction', 'natural', 'semantic', 'execution', 'index'].map(name => `packages/intent-engine/src/${name}.ts`), 'shared/velText.ts', 'shared/velRole.ts', 'shared/velChatEdits.ts'];
const sources = Object.fromEntries(sourceFiles.map(file => [file, createHash('sha256').update(fs.readFileSync(file)).digest('hex')]));
const report = { date: '2026-10-19', catalog: VEL_CATALOG_VERSION, mode: 'rules_only_no_embeddings_no_provider', limitations: 'Synthetic exploratory cases, not a representative sample of users. Expected edits specified independently; review failures before promotion to regression. No ASR or physical-device evaluation.', cases: cases.length, executions: observations.length, sources, counts: counts(observations), byFamily: group('family'), byContext: group('context'), byField: group('field'), observations };
const output = path.resolve('artifacts/intent-engine/all-fields-audit.json');
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, JSON.stringify(report, null, 2));
if (process.argv.includes('--snapshot')) {
  const { observations: rows, ...summary } = report;
  const examples = [
    ['case-002', 'pending_address'], ['case-023', 'last_address'],
    ['case-065', 'last_summary'], ['case-004', 'pending_company'],
    ['case-191', 'pending_address'], ['case-193', 'pending_address'],
  ].map(([id, context]) => rows.find(row => row.id === id && row.context === context)).filter(Boolean);
  fs.writeFileSync('packages/intent-engine/validation/all-fields-audit-baseline-2026-10-19.json', JSON.stringify({ ...summary, examples }, null, 2));
}
console.log(JSON.stringify({ output, cases: report.cases, executions: report.executions, counts: report.counts, byFamily: report.byFamily, byContext: report.byContext }, null, 2));
if (process.argv.includes('--strict') && observations.some(row => ['missed', 'incorrect_write'].includes(row.outcome))) process.exitCode = 1;
