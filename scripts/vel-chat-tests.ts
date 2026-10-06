import enhanceHandler from '../api/enhance-text.js';
import { applyVelEdits, resumeForAssistant, sanitizeVelEdits } from '../shared/velChatEdits.js';
import { inferVelOpen, parseVelChatReply } from '../server/ai/velChat.js';
import { looksLikeRole, nameFromAnswer, noDashes } from '../shared/velText.js';
import type { ResumeData } from '../types.js';

/**
 * Contrato do chat da Vel (DeepSeek): o que a IA pode e o que NÃO pode gravar no currículo.
 * A IA é simulada — nenhum teste aqui chama o provedor de verdade.
 */

process.env.DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY || 'test-key';
process.env.DEEPSEEK_BASE_URL = 'https://mock.deepseek';
process.env.VEL_CHAT_RATE_LIMIT_PER_HOUR = '0';

const ok = (condition: unknown, message: string) => { if (!condition) throw new Error(message); };
const tests: Array<{ name: string; run: () => Promise<void> | void }> = [];
const test = (name: string, run: () => Promise<void> | void) => tests.push({ name, run });

const base = (): ResumeData => ({
  personalInfo: { name: 'Ana Silva', jobTitle: 'Recepcionista', email: 'ana@ex.com', phone: '(11) 9 1234-5678', address: '', age: '', maritalStatus: '', cnh: '', linkedin: '', profilePicture: 'data:image/jpeg;base64,AAAA' },
  summary: 'Atendimento ao público.',
  experiences: [{ id: 'e1', jobTitle: 'Recepcionista', company: 'Clínica', location: '', startDate: 'Mar 2022', endDate: 'Atual', description: '' }],
  education: [{ id: 'd1', degree: 'Ensino Médio completo', institution: '', startDate: '', endDate: '' }],
  courses: [], languages: [], skills: ['Atendimento'],
  style: { template: 'template-modern', color: '#002e9e', showQRCode: true, showLinkedinQr: true },
});

test('operação desconhecida e campo fora da lista são descartados', () => {
  const edits = sanitizeVelEdits([
    { op: 'delete_everything' },
    { op: 'set', field: 'profilePicture', value: 'https://evil/x.png' },
    { op: 'set', field: 'style', value: 'x' },
    { op: 'set', field: 'summary', value: 'Resumo novo.' },
  ]);
  ok(edits.length === 1 && edits[0].op === 'set' && (edits[0] as any).field === 'summary', `esperado só o resumo, veio ${JSON.stringify(edits)}`);
});

test('valores inválidos não passam (e-mail, estado civil, CNH, cor, idade)', () => {
  const edits = sanitizeVelEdits([
    { op: 'set', field: 'email', value: 'nao-e-email' },
    { op: 'set', field: 'maritalStatus', value: 'Enrolado(a)' },
    { op: 'set', field: 'cnh', value: 'Z' },
    { op: 'style', color: 'red' },
    { op: 'set', field: 'age', value: '32 anos' },
  ]);
  ok(edits.length === 1 && (edits[0] as any).value === '32', `só a idade (normalizada) deveria passar: ${JSON.stringify(edits)}`);
});

test('nome não pode ser apagado pela IA', () => {
  ok(sanitizeVelEdits([{ op: 'set', field: 'name', value: '' }]).length === 0, 'nome vazio passou');
});

test('textos são cortados nos limites de produção', () => {
  const [e] = sanitizeVelEdits([{ op: 'set', field: 'summary', value: 'x'.repeat(5000) }]);
  ok((e as any).value.length === 1000, 'resumo deveria parar em 1000');
});

test('lista de edições é limitada', () => {
  const many = Array.from({ length: 40 }, (_, i) => ({ op: 'skills', add: [`H${i}`], remove: [] }));
  ok(sanitizeVelEdits(many).length === 12, 'mais de 12 edições passaram');
});

test('aplicar: resumo, visual, habilidades, idioma, curso e experiência', () => {
  const { resume, changed } = applyVelEdits(base(), sanitizeVelEdits([
    { op: 'set', field: 'summary', value: 'Recepcionista com foco em atendimento.' },
    { op: 'style', template: 'classic', color: '#065F46' },
    { op: 'skills', add: ['Agendamento', 'atendimento'], remove: [] },
    { op: 'language', language: 'Inglês', level: 'avançado' },
    { op: 'course_add', name: 'Excel', institution: 'SENAC', year: '2023' },
    { op: 'experience_update', id: 'e1', changes: { description: 'Atendimento e agenda.' } },
  ]));
  ok(resume.summary.startsWith('Recepcionista'), 'resumo não aplicado');
  ok(resume.style.template === 'template-classic' && resume.style.color === '#065f46', 'visual não aplicado');
  ok(resume.skills.join('|') === 'Atendimento|Agendamento', `habilidade duplicada ou faltando: ${resume.skills}`);
  ok(resume.languages[0]?.proficiency === 'Avançado', 'nível do idioma não normalizado');
  ok(resume.courses[0]?.name === 'Excel', 'curso não adicionado');
  ok(resume.experiences[0].description === 'Atendimento e agenda.', 'experiência não atualizada');
  ok(changed.length === 6, `resumo do que mudou incompleto: ${changed}`);
});

test('idiomas: só Básico, Avançado e Fluente são níveis; intermediário é descartado', () => {
  const levels = ['básico', 'AVANÇADO', 'Fluente'];
  const kept = levels.map(level => (sanitizeVelEdits([{ op: 'language', language: 'Inglês', level }])[0] as { level?: string }).level);
  ok(kept.join('|') === 'Básico|Avançado|Fluente', `os três níveis deveriam passar normalizados: ${kept}`);
  const [e] = sanitizeVelEdits([{ op: 'language', language: 'Inglês', level: 'intermediário' }]) as Array<{ op: string; level?: string }>;
  ok(e?.op === 'language' && e.level === undefined, `"intermediário" não deveria virar nível: ${JSON.stringify(e)}`);
  const { resume } = applyVelEdits(base(), sanitizeVelEdits([{ op: 'language', language: 'Inglês', level: 'intermediário' }]));
  ok(resume.languages[0]?.proficiency !== 'Intermediário', 'o currículo recebeu um nível que não existe mais');
});

test('aplicar: id inexistente não cria nem altera nada', () => {
  const { resume, changed } = applyVelEdits(base(), sanitizeVelEdits([{ op: 'experience_update', id: 'nao-existe', changes: { jobTitle: 'CEO' } }]));
  ok(resume.experiences.length === 1 && resume.experiences[0].jobTitle === 'Recepcionista' && changed.length === 0, 'id inexistente alterou o currículo');
});

test('aplicar não muda o currículo original (sem mutação)', () => {
  const original = base();
  applyVelEdits(original, sanitizeVelEdits([{ op: 'skills', add: ['X'], remove: ['Atendimento'] }]));
  ok(original.skills.join('|') === 'Atendimento', 'o original foi mutado');
});

test('a foto não vai para a IA', () => {
  const sent = resumeForAssistant(base()) as any;
  ok(!('profilePicture' in sent.personalInfo) && sent.personalInfo.hasPhoto === true, 'foto (base64) seria enviada');
});

test('resposta com JSON quebrado vira só texto, sem edição', () => {
  const r = parseVelChatReply('Claro! Vou melhorar {isso aqui');
  ok(r.edits.length === 0 && r.reply.includes('Claro'), 'JSON quebrado gerou edição ou perdeu o texto');
});

test('resposta: sugestões limitadas a 3 e curtas', () => {
  const r = parseVelChatReply(JSON.stringify({ reply: 'Ok', edits: [], suggestions: ['a', 'b', 'c', 'd', 'x'.repeat(200)] }));
  ok(r.suggestions.length === 3 && r.suggestions.every(s => s.length <= 48), 'sugestões fora do limite');
});

const makeRes = () => {
  const res: any = { statusCode: 200, body: undefined };
  res.status = (c: number) => { res.statusCode = c; return res; };
  res.json = (b: unknown) => { res.body = b; return res; };
  res.setHeader = () => res;
  return res;
};

test('endpoint vel_chat: devolve resposta e só edições válidas (IA simulada)', async () => {
  const original = globalThis.fetch;
  let sentBody: any = null;
  globalThis.fetch = (async (_url: string, init: any) => {
    sentBody = JSON.parse(init.body);
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
      reply: 'Melhorei seu resumo.',
      edits: [{ op: 'set', field: 'summary', value: 'Novo resumo.' }, { op: 'set', field: 'profilePicture', value: 'x' }],
      suggestions: ['Sugira habilidades'],
    }) } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as any;
  try {
    const res = makeRes();
    await enhanceHandler({ method: 'POST', headers: {}, body: { task: 'vel_chat', message: 'melhore meu resumo', history: [{ role: 'assistant', text: 'Oi!' }], resume: resumeForAssistant(base()), step: 'summary' } } as any, res);
    ok(res.statusCode === 200, `status ${res.statusCode}`);
    ok(res.body.reply === 'Melhorei seu resumo.', 'resposta perdida');
    ok(res.body.edits.length === 1 && res.body.edits[0].field === 'summary', `edição inválida chegou ao cliente: ${JSON.stringify(res.body.edits)}`);
    ok(sentBody.response_format?.type === 'json_object', 'IA não foi chamada em modo JSON');
    ok(!JSON.stringify(sentBody.messages).includes('base64'), 'foto foi enviada à IA');
  } finally {
    globalThis.fetch = original;
  }
});

test('endpoint vel_chat: mensagem vazia é 400 e não chama a IA', async () => {
  const original = globalThis.fetch;
  let called = false;
  globalThis.fetch = (async () => { called = true; return new Response('{}'); }) as any;
  try {
    const res = makeRes();
    await enhanceHandler({ method: 'POST', headers: {}, body: { task: 'vel_chat', message: '   ' } } as any, res);
    ok(res.statusCode === 400 && !called, `esperado 400 sem chamar a IA (status ${res.statusCode}, chamou=${called})`);
  } finally {
    globalThis.fetch = original;
  }
});

test('endpoint vel_chat: resposta vazia no modo JSON tenta de novo em modo texto', async () => {
  const original = globalThis.fetch;
  const formats: Array<string | undefined> = [];
  globalThis.fetch = (async (_url: string, init: any) => {
    const body = JSON.parse(init.body);
    formats.push(body.response_format?.type);
    const content = body.response_format ? '' : 'Claro! {"reply":"Respondido em texto.","edits":[],"suggestions":[]}';
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as any;
  try {
    const res = makeRes();
    await enhanceHandler({ method: 'POST', headers: {}, body: { task: 'vel_chat', message: 'como me preparo para entrevista?' } } as any, res);
    ok(res.statusCode === 200 && res.body.reply === 'Respondido em texto.', `esperado 200 com a resposta em texto, veio ${res.statusCode} ${JSON.stringify(res.body)}`);
    ok(formats[0] === 'json_object' && formats.at(-1) === undefined, `ordem das tentativas errada: ${formats}`);
  } finally {
    globalThis.fetch = original;
  }
});

test('nome: perguntas e cumprimentos nunca viram nome', () => {
  for (const t of ['Tudo bem?', 'Tudo bem', 'tudo certo', 'Oi, tudo bem', 'bom dia', 'Como funciona?', 'Quero fazer meu currículo', 'não sei', 'Ana 123', 'pode me ajudar', 'ok obrigado', 'Ana', 'Boa tarde!']) {
    ok(nameFromAnswer(t) === null, `"${t}" foi aceito como nome`);
  }
});

test('nome: nomes reais e frases de apresentação são aceitos', () => {
  const cases: Array<[string, string]> = [
    ['Ana Silva', 'Ana Silva'], ['maria da conceição souza', 'maria da conceição souza'], ['Meu nome é João Pedro Alves', 'João Pedro Alves'],
    ['me chamo Lúcia Ferreira.', 'Lúcia Ferreira'], ['Oi, sou a Bruna Costa', 'Bruna Costa'], ["Joana D'Arc Lima", "Joana D'Arc Lima"], ['Ana-Clara Reis', 'Ana-Clara Reis'],
  ];
  for (const [input, want] of cases) ok(nameFromAnswer(input) === want, `"${input}" deveria dar "${want}", deu "${nameFromAnswer(input)}"`);
});

test('cargo: aceita cargo, recusa conversa', () => {
  for (const t of ['Auxiliar administrativo', 'Recepcionista', 'Vendedor(a)', 'Operador de caixa', 'Motorista categoria D']) ok(looksLikeRole(t), `"${t}" recusado como cargo`);
  for (const t of ['Tudo bem?', 'tudo bem', 'oi', 'Como faço?', 'não sei ainda', 'qual cargo devo colocar', 'ok']) ok(!looksLikeRole(t), `"${t}" aceito como cargo`);
});

test('sem travessão: pontuação vira vírgula, hífen de palavra fica', () => {
  const cases: Array<[string, string]> = [
    ['Pronto — ajustei o resumo.', 'Pronto, ajustei o resumo.'],
    ['Atendimento ao público – agenda e caixa', 'Atendimento ao público, agenda e caixa'],
    ['Organizei a agenda - e o caixa', 'Organizei a agenda, e o caixa'],
    ['Atualize seu e-mail e bem-estar', 'Atualize seu e-mail e bem-estar'],
    ['- Atendia clientes\n- Controlava o caixa', '• Atendia clientes\n• Controlava o caixa'],
    ['De 2020 – 2022 na loja', 'De 2020 a 2022 na loja'],
    ['Feito —.', 'Feito.'],
  ];
  for (const [input, want] of cases) ok(noDashes(input) === want, `"${input}" virou "${noDashes(input)}", esperado "${want}"`);
});

test('sem travessão: resposta, sugestões e textos editados pela IA saem limpos', () => {
  const r = parseVelChatReply(JSON.stringify({
    reply: 'Feito — melhorei o resumo.',
    edits: [
      { op: 'set', field: 'summary', value: 'Recepcionista — foco em atendimento.' },
      { op: 'experience_update', id: 'e1', changes: { description: '- Atendia pacientes – agenda' } },
    ],
    suggestions: ['Trocar a cor — verde'],
  }));
  const all = JSON.stringify(r);
  ok(!/[—–]|\s-\s/.test(all), `sobrou travessão: ${all}`);
  ok((r.edits[1] as any).changes.description === '• Atendia pacientes, agenda', `descrição: ${(r.edits[1] as any).changes.description}`);
});

test('abrir card: etapa fora da lista é descartada, modo e label normalizados', () => {
  ok(parseVelChatReply(JSON.stringify({ reply: 'x', open: { step: 'pix', mode: 'card' } })).open === null, 'etapa pix (pagamento) passou');
  ok(parseVelChatReply(JSON.stringify({ reply: 'x', open: { step: 'name', mode: 'card' } })).open === null, 'etapa de nome passou');
  const a = parseVelChatReply(JSON.stringify({ reply: 'x', open: { step: 'exp', mode: 'qualquer', new: true } })).open;
  ok(a?.mode === 'button' && a.label === 'Adicionar experiência' && a.new === true, `padrão errado: ${JSON.stringify(a)}`);
  const b = parseVelChatReply(JSON.stringify({ reply: 'x', open: { step: 'contact', mode: 'card', label: 'Colocar telefone — agora', new: true } })).open;
  ok(b?.mode === 'card' && b.label === 'Colocar telefone, agora' && !b.new, `card de contato: ${JSON.stringify(b)}`);
  ok(parseVelChatReply('{"reply":"oi","edits":[]}').open === null, 'sem open deveria ser null');
});

test('abrir card: pergunta sobre parte do currículo sem "open" ganha o botão certo', () => {
  const ask = (reply: string, extra: object = {}) => inferVelOpen(parseVelChatReply(JSON.stringify({ reply, edits: [], ...extra }))).open;
  const a = ask('Seu currículo está vazio. Quer começar me contando onde você trabalhou?');
  ok(a?.step === 'exp' && a.mode === 'button' && a.new === true, `experiência: ${JSON.stringify(a)}`);
  ok(ask('Quer colocar seu telefone?')?.step === 'contact', 'contato não inferido');
  ok(ask('Tudo ótimo! Como posso ajudar?') === null, 'conversa solta ganhou botão');
  ok(ask('Adicionei sua experiência. Quer mais alguma?', { edits: [{ op: 'skills', add: ['X'], remove: [] }] }) === null, 'resposta com edição ganhou botão');
  ok(ask('Quer falar do resumo? Ou da experiência.') === null, 'última frase sem pergunta ganhou botão');
  ok(ask('Quer revisar?', { open: { step: 'style', mode: 'card' } })?.step === 'style', 'open do modelo foi sobrescrito');
  const c = ask('Abri aqui para você colocar seu telefone. É rapidinho.');
  ok(c?.step === 'contact' && c.mode === 'card', `"abri" sem open: ${JSON.stringify(c)}`);
  ok(ask('Pronto.', { open: 'skills' })?.step === 'skills', 'open como texto simples não aceito');
});

let failed = 0;
for (const t of tests) {
  try { await t.run(); console.log(`PASS ${t.name}`); } catch (e) { failed++; console.log(`FAIL ${t.name}: ${(e as Error).message}`); }
}
console.log(`\nvel-chat: ${tests.length - failed} PASS / ${failed} FAIL`);
if (failed) process.exit(1);
