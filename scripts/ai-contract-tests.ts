import analyzeHandler from '../api/analyze-resume-pdf.js';
import enhanceHandler from '../api/enhance-text.js';
import skillsHandler from '../api/suggest-skills.js';
import { reviewFullResume } from '../services/aiTextService.js';
import {
  applyAiSuggestionToResume,
  getAiSuggestionContextFingerprint,
  mergeAiSuggestions,
  parseSuggestedSkills,
} from '../services/aiSuggestionUtils.js';
import { MAX_PROFESSIONAL_EXPERIENCES } from '../shared/resumeLimits.js';
import { ANALYZE_CLIENT_MAX_PAYLOAD_BYTES, ANALYZE_SERVER_MAX_BODY_BYTES } from '../shared/analyzeLimits.js';
import { analyzeResumeEvidence } from '../server/ai/validation.js';
import type { AiSuggestion } from '../services/aiTextService.js';
import type { ResumeData } from '../types.js';

type MockResponseBody = Record<string, unknown> | unknown[] | string | undefined;

type MockResponse = {
  statusCode: number;
  headers: Record<string, string>;
  body: MockResponseBody;
  status: (code: number) => MockResponse;
  json: (body: MockResponseBody) => MockResponse;
  send: (body: MockResponseBody) => MockResponse;
  setHeader: (key: string, value: string) => MockResponse;
};

const originalFetch = globalThis.fetch;

process.env.DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY || 'test-key';
process.env.GEMINI_API_KEY = process.env.GEMINI_API_KEY || 'test-gemini';
process.env.DEEPSEEK_BASE_URL = 'https://mock.deepseek';

const makeRes = (): MockResponse => ({
  statusCode: 200,
  headers: {},
  body: undefined,
  status(code: number) {
    this.statusCode = code;
    return this;
  },
  json(body: MockResponseBody) {
    this.body = body;
    return this;
  },
  send(body: MockResponseBody) {
    this.body = typeof body === 'string' ? JSON.parse(body) : body;
    return this;
  },
  setHeader(key: string, value: string) {
    this.headers[key] = value;
    return this;
  },
});

const call = async (handler: any, body: unknown) => {
  const req = { method: 'POST', body, query: {}, headers: {} };
  const res = makeRes();
  await handler(req, res);
  return res;
};

const ok = (condition: unknown, message: string) => {
  if (!condition) throw new Error(message);
};

const deepSeekResponse = (content: string) => new Response(
  JSON.stringify({ choices: [{ message: { content } }] }),
  { status: 200, headers: { 'content-type': 'application/json' } },
);

const geminiResponse = (text: string | string[]) => new Response(
  JSON.stringify({
    candidates: [{
      content: {
        parts: (Array.isArray(text) ? text : [text]).map((part) => ({ text: part })),
      },
    }],
  }),
  { status: 200, headers: { 'content-type': 'application/json' } },
);

const providerErrorResponse = (message: string, status = 400) => new Response(
  JSON.stringify({ error: { message } }),
  { status, headers: { 'content-type': 'application/json' } },
);

const tests: Array<{ name: string; run: () => Promise<void> }> = [];
const test = (name: string, run: () => Promise<void>) => tests.push({ name, run });

const makeSuggestion = (overrides: Partial<AiSuggestion>): AiSuggestion => ({
  id: 'sug-base',
  field: 'summary',
  label: 'Resumo',
  current: '',
  suggested: '',
  reason: 'Melhorar',
  source: 'import',
  status: 'pending',
  ...overrides,
});

const makeResume = (): ResumeData => ({
  personalInfo: {
    name: 'Ana Silva',
    jobTitle: 'Assistente Administrativo',
    email: 'ana@example.com',
    phone: '31999999999',
    address: 'Belo Horizonte',
    age: '29',
    maritalStatus: 'Solteira',
    cnh: 'B',
    linkedin: '',
    profilePicture: '',
  },
  summary: 'Resumo atual',
  experiences: [{
    id: 'exp-1',
    jobTitle: 'Assistente',
    company: 'ACME',
    location: 'Belo Horizonte',
    startDate: '2021',
    endDate: 'Atual',
    description: 'Atendimento e rotinas administrativas.',
  }],
  education: [],
  courses: [],
  languages: [],
  skills: ['Excel'],
  style: {
    template: 'template-modern',
    color: '#002e9e',
    showQRCode: true,
  },
});

test('full_resume sanitiza dados e remove experiencia vazia/cliche isolado', async () => {
  let deepSeekBody: any;
  globalThis.fetch = async (_url, init) => {
    deepSeekBody = JSON.parse(String(init?.body));
    return deepSeekResponse(JSON.stringify({
      personalInfo: { name: 'Ana Silva', phone: '31999999999' },
      summary: 'Resumo bom',
      experiences: [
        { company: 'XPTO', jobTitle: 'Auxiliar Administrativo' },
        { company: '', jobTitle: '' },
      ],
      education: 'nao-array',
      courses: [],
      languages: [],
      skills: ['Proatividade', 'Rotinas administrativas', 'Rotinas administrativas', 'Organizacao de documentos'],
    }));
  };

  const res = await call(analyzeHandler, { payload: 'Nome: Ana Silva\nEmpresa: XPTO', mimeType: 'text/plain', mode: 'full_resume' });
  const body = res.body as any;

  ok(res.statusCode === 200, 'full_resume deve retornar 200');
  ok(deepSeekBody.response_format.type === 'json_object', 'full_resume deve usar JSON mode');
  ok(deepSeekBody.messages[1].content.includes('<documento>'), 'texto deve ser delimitado como dado');
  ok(deepSeekBody.messages[1].content.includes('Nome: Ana Silva\nEmpresa: XPTO'), 'quebras de linha do documento devem chegar ao DeepSeek');
  ok(body.personalInfo.name === 'Ana Silva', 'nome deve ser preservado');
  ok(body.experiences.length === 1, 'experiencia vazia deve ser descartada');
  ok(!body.skills.includes('Proatividade'), 'cliche isolado deve sair das skills');
});

test('work_experience_only retorna somente envelope de experiences', async () => {
  globalThis.fetch = async () => deepSeekResponse(JSON.stringify({
    personalInfo: { name: 'Ana' },
    summary: 'Ignorar',
    skills: ['Ignorar'],
    experiences: [{ company: 'ACME', jobTitle: 'Vendedora', startDate: 'Jan 2021', endDate: 'Atual' }],
  }));

  const res = await call(analyzeHandler, { payload: 'contrato', mimeType: 'text/plain', mode: 'work_experience_only' });
  const body = res.body as any;

  ok(res.statusCode === 200, 'work_experience_only deve retornar 200');
  ok(Array.isArray(body.experiences), 'deve retornar experiences');
  ok(!('personalInfo' in body), 'nao deve retornar personalInfo no fluxo de experiencias');
});

test('extracao limita experiencias profissionais a 10 em todos os modos', async () => {
  const manyExperiences = Array.from({ length: MAX_PROFESSIONAL_EXPERIENCES + 2 }, (_, index) => ({
    company: `Empresa ${index + 1}`,
    jobTitle: `Cargo ${index + 1}`,
    startDate: `20${String(index).padStart(2, '0')}`,
  }));
  const requests: any[] = [];

  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    requests.push(body);
    return deepSeekResponse(JSON.stringify({
      personalInfo: { name: 'Pessoa Teste' },
      experiences: manyExperiences,
    }));
  };

  const fullRes = await call(analyzeHandler, {
    payload: 'Nome: Pessoa Teste\nEXPERIENCIA PROFISSIONAL\nCargo 1\nEmpresa 1',
    mimeType: 'text/plain',
    mode: 'full_resume',
  });
  const workRes = await call(analyzeHandler, {
    payload: 'EXPERIENCIA PROFISSIONAL\nCargo 1\nEmpresa 1',
    mimeType: 'text/plain',
    mode: 'work_experience_only',
  });

  const fullBody = fullRes.body as any;
  const workBody = workRes.body as any;

  ok(fullRes.statusCode === 200, 'full_resume com muitas experiencias deve retornar 200');
  ok(workRes.statusCode === 200, 'work_experience_only com muitas experiencias deve retornar 200');
  ok(fullBody.experiences.length === MAX_PROFESSIONAL_EXPERIENCES, 'full_resume deve cortar em 10 experiencias');
  ok(workBody.experiences.length === MAX_PROFESSIONAL_EXPERIENCES, 'work_experience_only deve cortar em 10 experiencias');
  ok(fullBody.experiences.at(-1).company === `Empresa ${MAX_PROFESSIONAL_EXPERIENCES}`, 'deve preservar as primeiras 10 experiencias');
  ok(requests.every((request) => request.messages[0].content.includes(`no maximo ${MAX_PROFESSIONAL_EXPERIENCES} experiencias profissionais`)), 'prompt deve orientar o limite de experiencias');
});

test('modo invalido nao cai silenciosamente em full_resume', async () => {
  const res = await call(analyzeHandler, { payload: 'texto', mimeType: 'text/plain', mode: 'bad_mode' });
  ok(res.statusCode === 400, 'modo invalido deve retornar 400');
});

test('mime invalido e rejeitado', async () => {
  const res = await call(analyzeHandler, { payload: 'abc', mimeType: 'application/x-msdownload', mode: 'full_resume' });
  ok(res.statusCode === 415, 'mime invalido deve retornar 415');
});

/**
 * O servidor precisa aceitar tudo o que o navegador deixa enviar.
 *
 * Antes o cliente aprovava ate 4,1 MiB e o servidor recusava acima de 4.000.000 bytes: PDF
 * escaneado de ~3 MB voltava 413 depois do envio. O mime invalido faz o pedido parar logo
 * apos a checagem de tamanho, sem chamar IA.
 */
const bodyWithBytes = (bytes: number) => {
  const base = { payload: '', mimeType: 'application/x-msdownload', mode: 'full_resume' };
  const overhead = Buffer.byteLength(JSON.stringify(base), 'utf8');
  return { ...base, payload: 'A'.repeat(bytes - overhead) };
};

test('teto do servidor fica acima do teto do navegador', async () => {
  ok(ANALYZE_SERVER_MAX_BODY_BYTES >= ANALYZE_CLIENT_MAX_PAYLOAD_BYTES, 'servidor recusaria envio que o cliente aprova');
  ok(ANALYZE_SERVER_MAX_BODY_BYTES < 4.5 * 1000 * 1000, 'teto do servidor deve ficar abaixo do corte da Vercel');
});

test('corpo no teto do navegador nao recebe 413', async () => {
  const body = bodyWithBytes(ANALYZE_CLIENT_MAX_PAYLOAD_BYTES);
  ok(Buffer.byteLength(JSON.stringify(body), 'utf8') === ANALYZE_CLIENT_MAX_PAYLOAD_BYTES, 'corpo de teste com tamanho errado');
  const res = await call(analyzeHandler, body);
  ok(res.statusCode !== 413, `corpo aprovado pelo cliente recebeu ${res.statusCode}`);
});

test('corpo acima do teto do servidor recebe 413 com mensagem', async () => {
  const res = await call(analyzeHandler, bodyWithBytes(ANALYZE_SERVER_MAX_BODY_BYTES + 1));
  ok(res.statusCode === 413, `esperado 413, veio ${res.statusCode}`);
  ok(typeof (res.body as { message?: unknown })?.message === 'string', '413 deve trazer mensagem legivel');
});

test('OCR vazio retorna erro especifico e acionavel', async () => {
  const res = await call(analyzeHandler, { payload: '   ', mimeType: 'text/plain', mode: 'full_resume' });
  const body = res.body as any;

  ok(res.statusCode === 422, 'OCR vazio deve retornar 422');
  ok(/texto leg[íi]vel/i.test(body.message), 'OCR vazio deve orientar o usuario sobre texto legivel');
});

test('OCR multipagina usa Gemini como OCR e DeepSeek recebe texto transcrito', async () => {
  const calls: Array<{ url: string; body: any }> = [];
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(String(init?.body));
    calls.push({ url: String(url), body });
    if (String(url).includes('generativelanguage')) return geminiResponse(['Nome: Ana', 'Empresa: XPTO\nEmpresa: ACME']);
    return deepSeekResponse(JSON.stringify({
      personalInfo: { name: 'Ana' },
      experiences: [
        { company: 'XPTO', jobTitle: 'Auxiliar' },
        { company: 'ACME', jobTitle: 'Vendedora' },
      ],
    }));
  };

  const res = await call(analyzeHandler, { payload: ['page1', 'page2'], mimeType: 'image/png', mode: 'full_resume' });
  const body = res.body as any;

  ok(res.statusCode === 200, 'OCR multipagina deve retornar 200');
  ok(calls.length === 2, 'deve chamar Gemini e depois DeepSeek');
  ok(/^guard;dur=[\d.]+, ocr;dur=[\d.]+, extract;dur=[\d.]+$/.test(res.headers['Server-Timing']||''),'OCR e extração devem ter tempos separados sem dados do documento');
  ok(calls[0].body.contents[0].parts.filter((part: any) => part.inlineData).length === 2, 'deve enviar duas paginas ao Gemini');
  ok(/transcricao OCR/i.test(calls[0].body.contents[0].parts[0].text), 'prompt Gemini deve declarar OCR tecnico');
  ok(/nao resuma|nao reescreva|nao gere JSON/i.test(calls[0].body.contents[0].parts[0].text), 'prompt Gemini deve proibir geracao editorial e JSON');
  ok(!/Formato JSON|JSON esperado|Contexto em JSON/i.test(calls[0].body.contents[0].parts[0].text), 'prompt Gemini nao deve carregar schema editorial');
  ok(calls[1].body.messages[1].content.includes('Empresa: ACME'), 'DeepSeek deve receber texto transcrito completo');
  ok(body.experiences.length === 2, 'resultado final deve vir do DeepSeek');
});

test('PDF visual em base64 usa Gemini OCR antes do DeepSeek', async () => {
  const calls: Array<{ url: string; body: any }> = [];
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(String(init?.body));
    calls.push({ url: String(url), body });
    if (String(url).includes('generativelanguage')) return geminiResponse('Nome: Bruno\nEmpresa: PDF Ltda');
    return deepSeekResponse(JSON.stringify({
      personalInfo: { name: 'Bruno' },
      experiences: [{ company: 'PDF Ltda', jobTitle: 'Assistente' }],
    }));
  };

  const res = await call(analyzeHandler, { payload: 'base64-pdf', mimeType: 'application/pdf', mode: 'full_resume' });
  const body = res.body as any;

  ok(res.statusCode === 200, 'PDF visual deve retornar 200');
  ok(calls.length === 2, 'deve chamar Gemini e depois DeepSeek para application/pdf');
  ok(calls[0].body.contents[0].parts.some((part: any) => part.inlineData?.mimeType === 'application/pdf'), 'deve enviar PDF como application/pdf');
  ok(calls[0].body.contents[0].parts[0].inlineData?.mimeType === 'application/pdf', 'PDF deve ir antes do prompt no Gemini');
  ok(calls[0].body.contents[0].parts.at(-1).text.includes('transcricao OCR'), 'prompt OCR deve acompanhar o PDF');
  ok(body.personalInfo.name === 'Bruno', 'resultado estruturado deve vir depois do OCR');
});

test('OCR visual retorna mensagem acionavel quando chave Gemini precisa de restricao', async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return providerErrorResponse(
      'You are experiencing temporary service disruptions since you are accessing Gemini API with one or more unrestricted keys. You MUST restrict your key now.',
    );
  };

  const res = await call(analyzeHandler, { payload: 'base64-image', mimeType: 'image/jpeg', mode: 'full_resume' });
  const body = res.body as { message?: string };

  ok(res.statusCode === 503, 'erro de chave Gemini irrestrita deve retornar 503');
  ok(calls === 1, 'nao deve chamar DeepSeek quando OCR visual falha na chave Gemini');
  ok(/PDF com texto selecionável|OCR/i.test(String(body.message || '')), 'mensagem deve orientar alternativa ao OCR visual');
});

test('curriculo demo por imagem preserva descricoes, formacao e cursos apos retry semantico', async () => {
  const demoOcr = [
    'Marcos Mj Santos',
    'Desenvolvedor Full Stack & Criador de Solucoes',
    'marcos@velcurriculo.com.br',
    '(37) 98411-6034',
    'Nova Serrana, Romeu Duarte',
    '22 anos',
    'Casado(a)',
    'CNH: A+B',
    'RESUMO PROFISSIONAL',
    'Desenvolvedor Full Stack. Transformo ideias em projetos que comunicam de verdade. Especialista no ecossistema React, TypeScript e arquitetura Serverless. Aos 22 anos, uno agilidade tecnica e visao de produto, com foco em criar experiencias de usuario fluidas, sistemas escalaveis e solucoes que geram valor real para o usuario final.',
    'EXPERIENCIA PROFISSIONAL',
    'Fundador & Desenvolvedor Lead',
    'Vel Curriculo - Nova Serrana, MG',
    'Jan 2023 - Atual',
    'Fundador e desenvolvedor responsavel pela criacao da plataforma VelCurriculo. Atuo do inicio ao fim do projeto, cuidando da estrutura do sistema, integracoes externas e da experiencia do usuario, com foco em solucoes simples, funcionais e que resolvem problemas reais.',
    'Desenvolvedor Front-End Pleno',
    'Tech Solutions (Remoto) - Divinopolis, MG',
    'Mar 2021 - Dez 2022',
    'Desenvolvedor Front-End atuando no desenvolvimento e manutencao de interfaces para sistemas de gestao (ERP), com foco em usabilidade e clareza. Participei da modernizacao de sistemas antigos, padronizacao visual dos projetos e trabalho colaborativo em equipe agil.',
    'Freelancer Full Stack',
    'Autonomo - Minas Gerais',
    'Jan 2020 - Fev 2021',
    'Atuacao como desenvolvedor freelancer, criando sites e lojas virtuais para pequenos negocios. Cuidei desde a parte tecnica ate a entrega final, com atencao a performance, presenca online e solucoes simples para facilitar o contato com clientes.',
    'FORMACAO ACADEMICA',
    'Analise e Desenvolvimento de Sistemas',
    'Faculdade Tecnologica',
    '2020 - 2024',
    'CURSOS COMPLEMENTARES',
    'Arquitetura de Software e Cloud Computing',
    'AWS Training',
    '2024',
    'Dominio de React, Redux e Next.js',
    'Code Academy',
    '2023',
  ].join('\n');

  const deepSeekBodies: any[] = [];
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(String(init?.body));
    if (String(url).includes('generativelanguage')) return geminiResponse(demoOcr);

    deepSeekBodies.push(body);
    if (deepSeekBodies.length === 1) {
      return deepSeekResponse(JSON.stringify({
        personalInfo: {
          name: 'Marcos Mj Santos',
          jobTitle: 'Desenvolvedor Full Stack',
          email: 'marcos@velcurriculo.com.br',
          phone: '(37) 98411-6034',
          address: 'Nova Serrana, Romeu Duarte',
          age: '22',
          maritalStatus: 'Casado(a)',
          cnh: 'A+B',
        },
        summary: 'Desenvolvedor Full Stack. Transformo ideias em projetos que comunicam de verdade.',
        experiences: [
          { jobTitle: 'Fundador & Desenvolvedor Lead', company: 'Vel Curriculo', location: 'Nova Serrana, MG', startDate: 'Jan 2023', endDate: 'Atual', description: 'Fundador e desenvolvedor responsavel pela criacao da plataforma VelCurriculo.' },
          { jobTitle: 'Desenvolvedor Front-End Pleno', company: 'Tech Solutions', location: 'Divinopolis, MG', startDate: 'Mar 2021', endDate: 'Dez 2022', description: '' },
          { jobTitle: 'Freelancer Full Stack', company: 'Autonomo', location: 'Minas Gerais', startDate: 'Jan 2020', endDate: 'Fev 2021', description: '' },
        ],
        education: [{ institution: 'Faculdade Tecnologica', startDate: '2020', endDate: '2024' }],
        courses: [
          { name: 'Arquitetura de Software e Cloud Computing', institution: 'AWS Training', completionDate: '2024' },
        ],
        languages: [],
        skills: ['React', 'TypeScript'],
      }));
    }

    return deepSeekResponse(JSON.stringify({
      personalInfo: {
        name: 'Marcos Mj Santos',
        jobTitle: 'Desenvolvedor Full Stack',
        email: 'marcos@velcurriculo.com.br',
        phone: '(37) 98411-6034',
        address: 'Nova Serrana, Romeu Duarte',
        age: '22',
        maritalStatus: 'Casado(a)',
        cnh: 'A+B',
      },
      summary: 'Desenvolvedor Full Stack. Transformo ideias em projetos que comunicam de verdade. Especialista no ecossistema React, TypeScript e arquitetura Serverless.',
      experiences: [
        { jobTitle: 'Fundador & Desenvolvedor Lead', company: 'Vel Curriculo', location: 'Nova Serrana, MG', startDate: 'Jan 2023', endDate: 'Atual', description: 'Fundador e desenvolvedor responsavel pela criacao da plataforma VelCurriculo, atuando na estrutura do sistema, integracoes externas e experiencia do usuario.' },
        { jobTitle: 'Desenvolvedor Front-End Pleno', company: 'Tech Solutions', location: 'Divinopolis, MG', startDate: 'Mar 2021', endDate: 'Dez 2022', description: 'Desenvolveu e manteve interfaces para sistemas de gestao ERP, com foco em usabilidade, clareza e padronizacao visual.' },
        { jobTitle: 'Freelancer Full Stack', company: 'Autonomo', location: 'Minas Gerais', startDate: 'Jan 2020', endDate: 'Fev 2021', description: 'Criou sites e lojas virtuais para pequenos negocios, cuidando da parte tecnica ate a entrega final.' },
      ],
      education: [{ degree: 'Analise e Desenvolvimento de Sistemas', institution: 'Faculdade Tecnologica', startDate: '2020', endDate: '2024' }],
      courses: [
        { name: 'Arquitetura de Software e Cloud Computing', institution: 'AWS Training', completionDate: '2024' },
        { name: 'Dominio de React, Redux e Next.js', institution: 'Code Academy', completionDate: '2023' },
      ],
      languages: [],
      skills: ['React', 'TypeScript', 'Arquitetura Serverless'],
    }));
  };

  const res = await call(analyzeHandler, { payload: 'demo-image-base64', mimeType: 'image/png', mode: 'full_resume' });
  const body = res.body as any;

  ok(res.statusCode === 200, 'curriculo demo por imagem deve retornar 200');
  ok(deepSeekBodies.length === 2, 'deve tentar novamente quando descricoes ou degree somem apesar de evidencia no OCR');
  const firstDeepSeekPrompt = deepSeekBodies[0].messages.map((message: any) => message.content).join('\n');
  ok(firstDeepSeekPrompt.includes('Contrato oficial do formulario'), 'prompt deve carregar o contrato oficial de campos');
  ok(
    /Experiencia Profissional:[^\n]*jobTitle = cargo[^\n]*company = empresa[^\n]*location = local[^\n]*startDate\/endDate = periodo[^\n]*description =/i.test(firstDeepSeekPrompt)
      && /description = [^\n]*(paragrafos|texto de atividades)[^\n]*abaixo daquela experiencia/i.test(firstDeepSeekPrompt)
      && /Nao resuma, nao reescreva e nao omita linhas/i.test(firstDeepSeekPrompt),
    'prompt deve explicitar o mapeamento de experiencias e preservacao integral de descricoes',
  );
  ok(deepSeekBodies[1].messages[1].content.includes('descricoes'), 'retry deve levar feedback objetivo sobre descricoes ausentes');
  ok(body.experiences.length === 3, 'deve preservar as tres experiencias');
  ok(body.experiences.every((exp: any) => exp.description.trim()), 'todas as descricoes visiveis devem ser preenchidas');
  ok(body.education[0].degree === 'Analise e Desenvolvimento de Sistemas', 'degree da formacao deve ser preservado');
  ok(body.courses.length === 2, 'cursos complementares devem ser preservados');
});

test('extracao normaliza aliases do modelo para campos oficiais do formulario', async () => {
  globalThis.fetch = async () => deepSeekResponse(JSON.stringify({
    personalInfo: {
      name: '',
      jobTitle: '',
    },
    nome: 'Livia Rocha',
    cargo: 'Assistente Administrativo',
    whatsapp: '(31) 99999-0000',
    resumo: 'Assistente administrativo com atuacao em planilhas e organizacao de documentos.',
    experiencias: [
      { role: 'Assistente Administrativo', employer: 'Empresa Alfa', period: '2021 - 2023' },
    ],
    formacao: { course: 'Ensino Medio', school: 'Escola Estadual Central', period: '2020' },
    cursos: { courseName: 'Excel Basico', provider: 'Curso Livre', year: '2022' },
    idiomas: [
      { idioma: 'Ingles', nivel: 'Basico' },
    ],
    habilidades: 'Planilhas de controle, Arquivo fisico',
  }));

  const res = await call(analyzeHandler, {
    payload: 'Nome: Livia Rocha\nCargo: Assistente Administrativo\nEmpresa: Empresa Alfa\nFormacao: Ensino Medio\nCursos Complementares\nExcel Basico - Curso Livre - 2022',
    mimeType: 'text/plain',
    mode: 'full_resume',
  });
  const body = res.body as any;

  ok(res.statusCode === 200, 'aliases devem ser aceitos sem erro');
  ok(body.personalInfo.name === 'Livia Rocha', 'alias nome deve virar personalInfo.name');
  ok(body.personalInfo.jobTitle === 'Assistente Administrativo', 'alias cargo deve virar personalInfo.jobTitle');
  ok(body.personalInfo.whatsappPhone === '(31) 99999-0000', 'alias whatsapp deve virar whatsappPhone');
  ok(body.summary.includes('Assistente administrativo'), 'alias resumo deve virar summary');
  ok(body.experiences[0].jobTitle === 'Assistente Administrativo', 'alias role deve virar jobTitle');
  ok(body.experiences[0].company === 'Empresa Alfa', 'alias employer deve virar company');
  ok(body.experiences[0].startDate === '2021', 'period deve alimentar startDate quando tiver intervalo');
  ok(body.experiences[0].endDate === '2023', 'period deve alimentar endDate quando tiver intervalo');
  ok(body.education[0].degree === 'Ensino Medio', 'course deve virar education.degree');
  ok(body.education[0].institution === 'Escola Estadual Central', 'school deve virar education.institution');
  ok(body.courses[0].name === 'Excel Basico', 'courseName deve virar courses.name');
  ok(body.courses[0].institution === 'Curso Livre', 'provider deve virar courses.institution');
  ok(body.languages[0].language === 'Ingles', 'idioma deve virar language');
  ok(body.languages[0].proficiency === 'Basico', 'nivel deve virar proficiency');
  ok(body.skills.includes('Planilhas de controle'), 'habilidades em string devem virar skills');
});

test('extracao faz retry quando DeepSeek retorna JSON invalido', async () => {
  let count = 0;
  globalThis.fetch = async () => {
    count += 1;
    return count === 1
      ? deepSeekResponse('{"personalInfo":')
      : deepSeekResponse(JSON.stringify({
        personalInfo: { name: 'Carla Souza' },
        experiences: [{ company: 'ACME', jobTitle: 'Analista' }],
      }));
  };

  const res = await call(analyzeHandler, {
    payload: 'Nome: Carla Souza\nEmpresa: ACME\nCargo: Analista',
    mimeType: 'text/plain',
    mode: 'full_resume',
  });
  const body = res.body as any;

  ok(res.statusCode === 200, 'retry de JSON invalido deve retornar 200 quando segunda tentativa corrige');
  ok(count === 2, 'deve tentar novamente quando JSON vem quebrado');
  ok(body.personalInfo.name === 'Carla Souza', 'deve retornar dados da tentativa corrigida');
});

test('extracao faz retry quando JSON valido vem semanticamente vazio', async () => {
  let count = 0;
  globalThis.fetch = async () => {
    count += 1;
    return count === 1
      ? deepSeekResponse(JSON.stringify({ experiences: [] }))
      : deepSeekResponse(JSON.stringify({
        experiences: [{ company: 'Loja Beta', jobTitle: 'Operadora de Caixa', startDate: '2022' }],
      }));
  };

  const res = await call(analyzeHandler, {
    payload: 'Empresa: Loja Beta\nCargo: Operadora de Caixa\nAdmissao: 2022',
    mimeType: 'text/plain',
    mode: 'work_experience_only',
  });
  const body = res.body as any;

  ok(res.statusCode === 200, 'retry semantico deve retornar 200 quando segunda tentativa corrige');
  ok(count === 2, 'deve tentar novamente quando ha evidencia de experiencia mas resultado vazio');
  ok(body.experiences[0].company === 'Loja Beta', 'deve retornar experiencia corrigida');
});

test('extracao remove descricao inventada quando CTPS traz apenas dados de contrato', async () => {
  globalThis.fetch = async () => deepSeekResponse(JSON.stringify({
    experiences: [{
      company: 'Loja Contrato',
      jobTitle: 'Operadora de Caixa',
      startDate: '01/2021',
      endDate: '02/2023',
      description: 'Atendia clientes e organizava produtos no ponto de venda.',
    }],
  }));

  const res = await call(analyzeHandler, {
    payload: 'CTPS Digital\nEmpresa: Loja Contrato\nCargo: Operadora de Caixa\nAdmissão: 01/2021\nDesligamento: 02/2023',
    mimeType: 'text/plain',
    mode: 'work_experience_only',
  });
  const body = res.body as any;

  ok(res.statusCode === 200, 'CTPS contrato deve retornar 200');
  ok(body.experiences[0].description === '', 'descricao sem evidencia de atividade deve ser removida');
});

test('extracao preserva descricao quando documento traz atividade explicita', async () => {
  globalThis.fetch = async () => deepSeekResponse(JSON.stringify({
    experiences: [{
      company: 'Mercado Sul',
      jobTitle: 'Operadora de Caixa',
      description: 'Atendia clientes, registrava vendas e operava o caixa durante a rotina de loja.',
    }],
  }));

  const res = await call(analyzeHandler, {
    payload: 'Empresa: Mercado Sul\nCargo: Operadora de Caixa\nAtividades: atendimento ao cliente, registro de vendas e operação de caixa.',
    mimeType: 'text/plain',
    mode: 'work_experience_only',
  });
  const body = res.body as any;

  ok(res.statusCode === 200, 'documento com atividades deve retornar 200');
  ok(body.experiences[0].description.includes('Atendia clientes'), 'descricao sustentada por atividade explicita deve ser preservada');
});

test('enhance-text faz retry quando resposta tem cliche forte', async () => {
  let count = 0;
  globalThis.fetch = async () => {
    count += 1;
    return deepSeekResponse(count === 1
      ? 'Profissional proativo e dinamico com boa comunicacao.'
      : 'Vendedor com experiencia em atendimento ao cliente, operacao de caixa e organizacao de loja.');
  };

  const res = await call(enhanceHandler, {
    task: 'summary',
    text: 'sou vendedor e fico no caixa',
    context: { jobTitle: 'Vendedor' },
  });
  const body = res.body as any;

  ok(res.statusCode === 200, 'enhance-text deve retornar 200');
  ok(count === 2, 'deve chamar retry anti-cliche');
  ok(!/proativo|dinamico|boa comunicacao/i.test(body.text), 'resposta final nao deve manter cliches fortes');
});

test('enhance-text refaz descricao de experiencia com comeco fraco', async () => {
  let count = 0;
  let secondRequest: any;
  globalThis.fetch = async (_url, init) => {
    count += 1;
    if (count === 2) secondRequest = JSON.parse(String(init?.body));
    return deepSeekResponse(count === 1
      ? 'Responsavel por atendimento ao cliente e organizacao de documentos.'
      : 'Atendia clientes e organizava documentos administrativos, apoiando a rotina operacional da equipe.');
  };

  const res = await call(enhanceHandler, {
    task: 'experience_description',
    text: 'atendimento ao cliente e documentos',
    context: {
      jobTitle: 'Assistente Administrativo',
      company: 'Empresa Alfa',
      startDate: '2022',
      endDate: 'Atual',
    },
  });
  const body = res.body as any;

  ok(res.statusCode === 200, 'experience_description deve retornar 200');
  ok(count === 2, 'deve refazer quando descricao comeca com responsavel por');
  ok(secondRequest.messages[1].content.includes('verbo de acao especifico'), 'retry deve explicar o problema editorial');
  ok(body.text.startsWith('Atendia'), 'resposta final deve iniciar com verbo de acao');
});

test('enhance-text gera resumo vazio quando existe contexto profissional', async () => {
  let deepSeekBody: any;
  globalThis.fetch = async (_url, init) => {
    deepSeekBody = JSON.parse(String(init?.body));
    return deepSeekResponse('Operadora de caixa com experiencia em atendimento ao cliente, registro de vendas e apoio a rotinas de loja.');
  };

  const res = await call(enhanceHandler, {
    task: 'summary',
    text: '',
    context: {
      jobTitle: 'Operadora de Caixa',
      experiences: [{ jobTitle: 'Operadora de Caixa', company: 'Mercado Sul', description: 'Atendimento ao cliente e operacao de caixa.' }],
    },
  });
  const body = res.body as any;

  ok(res.statusCode === 200, 'summary vazio com contexto deve retornar 200');
  ok(deepSeekBody.messages[1].content.includes('Operadora de Caixa'), 'contexto deve ser enviado ao DeepSeek');
  ok(body.text.includes('Operadora de caixa'), 'deve retornar texto gerado');
});

test('enhance-text bloqueia resumo vazio sem contexto', async () => {
  let called = false;
  globalThis.fetch = async () => {
    called = true;
    return deepSeekResponse('nao deveria chamar');
  };

  const res = await call(enhanceHandler, {
    task: 'summary',
    text: '',
    context: {},
  });

  ok(res.statusCode === 400, 'summary vazio sem contexto deve retornar 400');
  ok(!called, 'nao deve chamar DeepSeek sem texto nem contexto');
});

test('reviewFullResume filtra fields invalidos, converte legado e limita sugestoes', async () => {
  const longSummary = 'A'.repeat(1200);
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    ok(body.task === 'full_review', 'reviewFullResume deve chamar full_review');
    ok(body.context.experiences[0].id === 'exp-1', 'contexto deve levar IDs de experiencias');
    ok(body.context.personalInfo.jobTitle === 'Assistente Administrativo', 'contexto deve manter cargo alvo');
    ok(!('email' in body.context.personalInfo), 'full_review nao deve enviar email');
    ok(!('phone' in body.context.personalInfo), 'full_review nao deve enviar telefone');
    ok(!('whatsappPhone' in body.context.personalInfo), 'full_review nao deve enviar whatsappPhone');
    ok(!('linkedin' in body.context.personalInfo), 'full_review nao deve enviar linkedin');

    return new Response(JSON.stringify({
      text: JSON.stringify({
        profile: { type: 'administrativo', summary: 'Perfil administrativo' },
        suggestions: [
          { field: 'summary', label: 'Resumo', current: 'Atual', suggested: longSummary, reason: 'Melhorar resumo' },
          { field: 'personalInfo.email', label: 'Email', current: 'a@b.com', suggested: 'x@y.com', reason: 'Campo nao permitido' },
          { field: 'experience_description:missing', label: 'Experiencia ausente', current: '', suggested: 'Texto', reason: 'ID inexistente' },
          { field: 'experiences[0].description', label: 'Descricao legado', current: '', suggested: 'Descricao convertida', reason: 'Campo legado' },
          ...Array.from({ length: 12 }, (_, index) => ({
            field: 'skills',
            label: `Skills ${index}`,
            current: '',
            suggested: `Skill ${index}`,
            reason: 'Completar habilidades',
          })),
        ],
      }),
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };

  const result = await reviewFullResume({
    personalInfo: {
      name: 'Ana Silva',
      jobTitle: 'Assistente Administrativo',
      email: 'ana@example.com',
      phone: '31999999999',
      address: 'Belo Horizonte',
      age: '29',
      maritalStatus: 'Solteira',
      cnh: 'B',
      profilePicture: '',
    },
    summary: 'Resumo atual',
    experiences: [{
      id: 'exp-1',
      jobTitle: 'Assistente',
      company: 'ACME',
      location: '',
      startDate: '2020',
      endDate: 'Atual',
      description: '',
    }],
    skills: ['Excel'],
  });

  ok(result.suggestions.length === 10, 'reviewFullResume deve limitar a 10 sugestoes validas');
  ok(!result.suggestions.some((suggestion) => suggestion.field === 'personalInfo.email'), 'campo pessoal nao permitido deve ser filtrado');
  ok(!result.suggestions.some((suggestion) => suggestion.field.includes('missing')), 'ID inexistente deve ser filtrado');
  ok(result.suggestions.some((suggestion) => suggestion.field === 'experience_description:exp-1'), 'campo legado por indice deve virar ID');
  ok(result.suggestions[0].suggested.length === 1000, 'summary sugerido deve respeitar limite de tamanho');
  ok(result.suggestions.every((suggestion) => suggestion.status === 'pending'), 'sugestoes normalizadas devem iniciar pending');
});

test('ai suggestions merge prioriza sugestao acionavel e preserva inativas', async () => {
  const dismissed = makeSuggestion({
    id: 'dismissed-summary',
    field: 'summary',
    suggested: 'Resumo antigo',
    status: 'dismissed',
  });
  const importSummary = makeSuggestion({
    id: 'import-summary',
    field: 'summary',
    source: 'import',
    suggested: '',
  });
  const step7Summary = makeSuggestion({
    id: 'step7-summary',
    field: 'summary',
    source: 'step7',
    suggested: 'Resumo melhor',
  });

  const merged = mergeAiSuggestions([dismissed, importSummary], [step7Summary]);

  ok(merged.some((suggestion) => suggestion.id === 'dismissed-summary'), 'sugestao inativa deve ser preservada');
  ok(merged.some((suggestion) => suggestion.id === 'step7-summary'), 'step7 acionavel deve substituir sugestao lazy do import');
  ok(!merged.some((suggestion) => suggestion.id === 'import-summary'), 'sugestao import inferior nao deve continuar ativa no mesmo field');
});

test('ai suggestions aplica apenas campos permitidos e normaliza valores', async () => {
  const resume = makeResume();
  const withSummary = applyAiSuggestionToResume(
    resume,
    makeSuggestion({ field: 'summary' }),
    'R'.repeat(1200),
  );
  ok(withSummary !== resume, 'summary valido deve gerar novo objeto');
  ok(withSummary.summary.length === 1000, 'summary aplicado deve respeitar limite');

  const withAge = applyAiSuggestionToResume(
    resume,
    makeSuggestion({ field: 'personalInfo.age' }),
    'idade 45 anos',
  );
  ok(withAge.personalInfo.age === '45', 'idade deve manter apenas digitos no limite');

  const invalidAge = applyAiSuggestionToResume(
    resume,
    makeSuggestion({ field: 'personalInfo.age' }),
    'idade nao informada',
  );
  ok(invalidAge === resume, 'idade sem digitos nao deve limpar campo existente');

  const withSkills = applyAiSuggestionToResume(
    resume,
    makeSuggestion({ field: 'skills' }),
    JSON.stringify({ skills: ['Excel', 'excel', 'Atendimento ao cliente', ''] }),
  );
  ok(withSkills.skills.length === 2, 'skills devem ser limpas e deduplicadas');
  ok(withSkills.skills[0] === 'Excel' && withSkills.skills[1] === 'Atendimento ao cliente', 'ordem das skills validas deve ser preservada');

  const withSkillsFromStringProperty = applyAiSuggestionToResume(
    resume,
    makeSuggestion({ field: 'skills' }),
    JSON.stringify({ skills: 'Excel; Atendimento ao cliente' }),
  );
  ok(withSkillsFromStringProperty.skills.length === 2, 'skills em string dentro de JSON devem ser aceitas');

  const invalidSkillsObject = applyAiSuggestionToResume(
    resume,
    makeSuggestion({ field: 'skills' }),
    JSON.stringify({ value: 'Excel' }),
  );
  ok(invalidSkillsObject === resume, 'objeto JSON sem skills nao deve virar texto aplicado');

  const invalidPersonalInfo = applyAiSuggestionToResume(
    resume,
    makeSuggestion({ field: 'personalInfo.email' }),
    'outro@example.com',
  );
  ok(invalidPersonalInfo === resume, 'campo pessoal fora da allowlist nao deve alterar curriculo');

  const invalidExperience = applyAiSuggestionToResume(
    resume,
    makeSuggestion({ field: 'experience_description:missing' }),
    'Descricao nova',
  );
  ok(invalidExperience === resume, 'experiencia inexistente nao deve alterar curriculo');
});

test('ai suggestions fingerprint isola o contexto relevante do campo', async () => {
  const resume = makeResume();
  const summaryFingerprint = getAiSuggestionContextFingerprint(resume, { field: 'summary' });
  const titleFingerprint = getAiSuggestionContextFingerprint(resume, { field: 'experience_jobTitle:exp-1' });
  const changedDescription = {
    ...resume,
    experiences: resume.experiences.map((experience) => (
      experience.id === 'exp-1'
        ? { ...experience, description: 'Descricao alterada pelo usuario.' }
        : experience
    )),
  };

  ok(summaryFingerprint !== getAiSuggestionContextFingerprint(changedDescription, { field: 'summary' }), 'summary deve mudar quando experiencia relevante muda');
  ok(titleFingerprint === getAiSuggestionContextFingerprint(changedDescription, { field: 'experience_jobTitle:exp-1' }), 'titulo da experiencia nao deve depender da descricao');
  ok(getAiSuggestionContextFingerprint(resume, { field: 'personalInfo.email' }) === '', 'campo pessoal nao permitido deve gerar fingerprint vazio');
});

test('parseSuggestedSkills aceita JSON e texto simples', async () => {
  ok(parseSuggestedSkills('["Excel","Atendimento"]').length === 2, 'parser deve aceitar array JSON');
  ok(parseSuggestedSkills('{"skills":"Excel; Atendimento"}').length === 2, 'parser deve aceitar skills como string dentro de JSON');
  ok(parseSuggestedSkills('{"value":"Excel"}').length === 0, 'parser nao deve transformar objeto desconhecido em skill');
  ok(parseSuggestedSkills('{"skills":["Excel"').length === 0, 'parser nao deve transformar JSON quebrado em skill');
  ok(parseSuggestedSkills('Excel; Atendimento ao cliente\nCaixa').length === 3, 'parser deve aceitar texto separado por delimitadores');
});

test('enhance-text full_review aceita contexto util sem experiencia e rejeita experiencia vazia', async () => {
  let called = false;
  globalThis.fetch = async (_url, init) => {
    called = true;
    const body = JSON.parse(String(init?.body));
    ok(body.response_format.type === 'json_object', 'full_review deve usar JSON mode');
    ok(!body.messages[0].content.includes('sem acentos'), 'full_review nao deve pedir portugues sem acentos');
    ok(/acentua[cç][aã]o correta|com acentos/i.test(body.messages[0].content), 'full_review deve pedir portugues com acentos');
    ok(
      body.messages[1].content.includes('Operadora de Caixa')
        || body.messages[1].content.includes('Atendimento ao cliente'),
      'contexto util deve chegar ao prompt',
    );
    return deepSeekResponse(JSON.stringify({
      profile: { type: 'operacional', summary: 'Perfil operacional' },
      suggestions: [],
    }));
  };

  const accepted = await call(enhanceHandler, {
    task: 'full_review',
    text: '',
    context: {
      personalInfo: { jobTitle: 'Operadora de Caixa' },
      experiences: [],
      skills: [],
    },
  });

  ok(accepted.statusCode === 200, 'full_review deve aceitar cargo alvo sem experiencias');
  ok(called, 'full_review com contexto util deve chamar IA');

  called = false;
  const acceptedWithSkills = await call(enhanceHandler, {
    task: 'full_review',
    text: '',
    context: {
      personalInfo: {},
      experiences: [],
      skills: ['Atendimento ao cliente'],
    },
  });

  ok(acceptedWithSkills.statusCode === 200, 'full_review deve aceitar skills sem experiencias');
  ok(called, 'full_review com skills deve chamar IA');

  called = false;
  const rejected = await call(enhanceHandler, {
    task: 'full_review',
    text: '',
    context: {
      personalInfo: {},
      experiences: [{}],
      skills: [],
    },
  });

  ok(rejected.statusCode === 400, 'full_review deve rejeitar experiencia vazia sem contexto real');
  ok(!called, 'full_review sem contexto real nao deve chamar IA');

  const rejectedEmpty = await call(enhanceHandler, {
    task: 'full_review',
    text: '',
    context: {},
  });

  ok(rejectedEmpty.statusCode === 400, 'full_review deve rejeitar contexto totalmente vazio');
  ok(!called, 'full_review vazio nao deve chamar IA');
});

test('reviewFullResume corrige acentos e usa titulos deterministas nas sugestoes', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({
    text: JSON.stringify({
      profile: { type: 'tecnico', summary: 'Perfil tecnico com experiencia em integracao.' },
      suggestions: [
        {
          field: 'experience_description:exp-1',
          label: 'Descricao da experiencia: Engenheiro de Software na Benefitoria Solucoes',
          current: 'Texto atual',
          suggested: 'Engenheiro de software com experiencia em integracao, aceitacao do usuario e coordenacao de equipes.',
          reason: 'Pequenos ajustes de clareza e remocao de redundancias.',
        },
        {
          field: 'skills',
          label: 'Habilidades',
          current: 'Capacidade de',
          suggested: 'Testes de software, Coordenacao de equipes',
          reason: 'Adicionar coordenacao de equipes alinha as habilidades ao resumo.',
        },
      ],
    }),
  }), { status: 200, headers: { 'content-type': 'application/json' } });

  const result = await reviewFullResume({
    personalInfo: {
      name: 'Bruno',
      jobTitle: 'Engenheiro de Software',
      email: '',
      phone: '',
      address: '',
      age: '',
      maritalStatus: '',
      cnh: '',
      linkedin: '',
      profilePicture: '',
    },
    summary: 'Resumo atual',
    experiences: [{
      id: 'exp-1',
      jobTitle: 'Engenheiro de Software',
      company: 'Benefitoria Solucoes',
      location: '',
      startDate: '',
      endDate: '',
      description: 'Texto atual',
    }],
    skills: ['Capacidade de'],
  });

  ok(result.profile.summary.includes('técnico') && result.profile.summary.includes('integração'), 'profile.summary deve receber acentos');
  ok(result.suggestions[0].label === 'Descrição da experiência: Engenheiro de Software na Benefitoria Soluções', 'label de experiencia deve ser deterministica e acentuada');
  ok(result.suggestions[0].suggested.includes('experiência em integração'), 'suggested deve receber acentos');
  ok(result.suggestions[0].suggested.includes('aceitação do usuário'), 'suggested deve corrigir aceitação/usuário');
  ok(result.suggestions[0].reason.includes('remoção'), 'reason deve receber acentos');
  ok(result.suggestions[1].suggested.includes('Coordenação de equipes'), 'skills sugeridas devem receber acentos');
});

test('suggest-skills completa lista com tentativas do modelo, sem fallback fixo', async () => {
  let count = 0;
  globalThis.fetch = async () => {
    count += 1;
    if (count === 1) {
      return deepSeekResponse(JSON.stringify({
        skills: ['Excel', 'Proatividade', 'Atendimento ao cliente', 'Operacao de caixa', 'Controle de estoque', 'Atendimento ao cliente'],
      }));
    }
    if (count === 2) {
      return deepSeekResponse(JSON.stringify({
        skills: ['Registro de vendas', 'Reposicao de produtos', 'Organizacao de pedidos', 'Planilhas de controle'],
      }));
    }
    return deepSeekResponse(JSON.stringify({
      skills: ['Cadastro de clientes', 'Separacao de pedidos'],
    }));
  };

  const res = await call(skillsHandler, { jobTitle: 'Vendedor', experience: 'caixa e loja', existingSkills: ['Excel'] });
  const body = res.body as any;

  ok(res.statusCode === 200, 'suggest-skills deve retornar 200 quando completa 8 skills');
  ok(count === 3, 'deve usar terceira tentativa quando ainda faltam skills');
  ok(body.skills.length === 8, `deve retornar exatamente 8, retornou ${body.skills.length}`);
  ok(!body.skills.includes('Excel'), 'nao deve repetir habilidade existente');
  ok(!body.skills.includes('Proatividade'), 'nao deve retornar cliche isolado');
});

test('suggest-skills falha limpo quando a IA nao consegue cumprir qualidade', async () => {
  globalThis.fetch = async () => deepSeekResponse(JSON.stringify({
    skills: ['Excel', 'Proatividade', 'Atendimento ao cliente'],
  }));

  const res = await call(skillsHandler, { jobTitle: 'Vendedor', experience: '', existingSkills: ['Excel'] });
  const body = res.body as any;

  ok(res.statusCode === 422, 'deve retornar 422 quando nao ha 8 skills validas');
  ok(Array.isArray(body.skills), 'deve devolver as skills parciais para diagnostico controlado');
  ok(body.skills.length < 8, 'skills parciais devem continuar parciais, sem preenchimento artificial');
});

// ---------------------------------------------------------------------------
// Regressao da classe "heuristica bloqueia importacao".
//
// Todas as extracoes abaixo sao FIEIS ao respectivo documento e o fetch esta mockado: se
// algum cenario devolver 422, a causa so pode ser a regra de validacao — nunca o modelo.
// Foi assim que passaram batido: "Analista de ReCURSOS Humanos" abria a secao de cursos e a
// contagem exigia cursos que o documento nao tem, num loop que o modelo nao pode cumprir
// (a instrucao pede mais dados e proibe inventar).
// ---------------------------------------------------------------------------

const extracaoFiel = (extra: Record<string, unknown> = {}) => JSON.stringify({
  personalInfo: { name: 'Maria Fernanda Souza', jobTitle: 'Analista de RH', email: 'maria@email.com', phone: '(11) 98765-4321' },
  summary: 'Analista de RH com 6 anos de experiencia em recrutamento e selecao e folha de pagamento.',
  experiences: [{ jobTitle: 'Analista de RH', company: 'Grupo Vitalis', startDate: 'jan/2021', endDate: 'atual', description: 'Conduzia processos seletivos e controlava indicadores de turnover.' }],
  education: [{ degree: 'Administracao', institution: 'Universidade Mackenzie', startDate: '2014', endDate: '2018' }],
  courses: [{ name: 'Excel Avancado', institution: 'Senai', completionDate: '2019' }],
  languages: [{ language: 'Ingles', proficiency: 'Intermediario' }],
  skills: ['Recrutamento e selecao', 'Folha de pagamento'],
  ...extra,
});

const mockExtracaoFiel = (extra: Record<string, unknown> = {}) => {
  globalThis.fetch = (async () => deepSeekResponse(extracaoFiel(extra))) as typeof fetch;
};

const DOC_CANONICO = [
  'NOME: Maria Fernanda Souza',
  'CARGO: Analista de Recursos Humanos',
  'EMAIL: maria@email.com   TELEFONE: (11) 98765-4321',
  'RESUMO PROFISSIONAL',
  'Analista de RH com 6 anos de experiencia em recrutamento e selecao e folha de pagamento.',
  'EXPERIENCIA PROFISSIONAL',
  'Analista de RH - Grupo Vitalis (jan/2021 - atual)',
  'Conduzia processos seletivos, controlava indicadores de turnover e organizava treinamentos internos.',
  'FORMACAO ACADEMICA',
  'Administracao - Universidade Mackenzie (2014 - 2018)',
  'CURSOS COMPLEMENTARES',
  'Excel Avancado - Senai 2019',
  'IDIOMAS',
  'Ingles - Intermediario',
].join('\n');

test('curriculo sem secao de cursos nao vira 422 por causa da palavra "Recursos"', async () => {
  const documento = [
    'CURRICULO',
    'Analista de Recursos Humanos',
    'Grupo Vitalis | 2019 - 2021',
    'FORMACAO ACADEMICA',
    'Administracao - Universidade Mackenzie 2014 - 2018',
    'IDIOMAS',
    'Ingles - Intermediario',
  ].join('\n');
  mockExtracaoFiel({ courses: [] });

  const res = await call(analyzeHandler, { payload: documento, mimeType: 'text/plain', mode: 'full_resume' });
  ok(res.statusCode === 200, `documento valido sem secao de cursos nao pode falhar (veio ${res.statusCode})`);
  ok((res.body as any).courses.length === 0, 'cursos devem continuar vazios, sem invencao para satisfazer a regra');
});

test('secao de cursos real e lida mesmo com "Recursos" aparecendo antes', async () => {
  const documento = [
    'Analista de Recursos Humanos',
    'EMAIL: maria@email.com',
    'RESUMO PROFISSIONAL',
    'Analista de RH com 6 anos de experiencia em recrutamento e selecao e folha de pagamento.',
    'FORMACAO ACADEMICA',
    'Administracao - Universidade Mackenzie 2014 - 2018',
    'CURSOS COMPLEMENTARES',
    'Tecnico em Informatica - SENAI 2019 - 2021',
    'IDIOMAS',
    'Ingles - Intermediario',
  ].join('\n');
  mockExtracaoFiel({ courses: [{ name: 'Tecnico em Informatica', institution: 'SENAI', completionDate: '2019 - 2021' }] });

  const res = await call(analyzeHandler, { payload: documento, mimeType: 'text/plain', mode: 'full_resume' });
  ok(res.statusCode === 200, `extracao fiel de 1 curso nao pode falhar (veio ${res.statusCode})`);
});

test('contagem parcial de cursos vira aviso em _meta, nunca bloqueio', async () => {
  const documento = DOC_CANONICO.replace(
    'Excel Avancado - Senai 2019',
    'Excel Avancado - Senai 2019\nLegislacao Trabalhista - FGV 2020\nNR-35 - SEST SENAT 2021',
  );
  mockExtracaoFiel({ courses: [{ name: 'Excel Avancado', institution: 'Senai', completionDate: '2019' }] });

  const res = await call(analyzeHandler, { payload: documento, mimeType: 'text/plain', mode: 'full_resume' });
  ok(res.statusCode === 200, `heuristica de contagem nao pode bloquear (veio ${res.statusCode})`);
  const avisos = ((res.body as any)._meta?.warnings ?? []) as string[];
  ok(avisos.some((aviso) => /cursos/i.test(aviso)), `o aviso da contagem de cursos deve aparecer em _meta (veio ${JSON.stringify(avisos)})`);
});

test('resumo com cliche entra como aviso e nao bloqueia a importacao', async () => {
  mockExtracaoFiel({ summary: 'Profissional versatil com perfil proativo e resolutivo, focado em otimizar fluxos de trabalho.' });

  const res = await call(analyzeHandler, { payload: DOC_CANONICO, mimeType: 'text/plain', mode: 'full_resume' });
  ok(res.statusCode === 200, `cliche no resumo nao pode bloquear (veio ${res.statusCode})`);
  ok((res.body as any)._meta?.summaryHasCliche === true, 'o cliche deve continuar sinalizado em _meta');
});

test('skills descartadas por cliche isolado ficam nomeadas em _meta', async () => {
  mockExtracaoFiel({ skills: ['Comunicacao', 'Proatividade', 'Trabalho em equipe'] });

  const res = await call(analyzeHandler, { payload: DOC_CANONICO, mimeType: 'text/plain', mode: 'full_resume' });
  ok(res.statusCode === 200, `skills com cliche nao podem bloquear (veio ${res.statusCode})`);
  ok((res.body as any).skills.length === 0, 'cliche isolado continua fora das skills');
  const descartadas = ((res.body as any)._meta?.droppedClicheSkills ?? []) as string[];
  ok(descartadas.length === 3, `as skills descartadas precisam aparecer em _meta (veio ${JSON.stringify(descartadas)})`);
});

test('descricao removida por parecer contrato fica contada em _meta', async () => {
  const documento = [
    'NOME: Joao da Silva',
    'Cargo: Auxiliar de Logistica - Transportes Patrus Ltda',
    'Periodo: 03/2019 a 11/2021',
    'Setor de logistica, turno noturno, equipe de 12 pessoas.',
  ].join('\n');
  mockExtracaoFiel({
    experiences: [{ jobTitle: 'Auxiliar de Logistica', company: 'Transportes Patrus Ltda', description: 'Setor de logistica, turno noturno, equipe de 12 pessoas.' }],
  });

  const res = await call(analyzeHandler, { payload: documento, mimeType: 'text/plain', mode: 'full_resume' });
  ok(res.statusCode === 200, `remocao de descricao nao pode bloquear (veio ${res.statusCode})`);
  ok((res.body as any)._meta?.strippedDescriptions === 1, `a remocao precisa ficar contada (veio ${(res.body as any)._meta?.strippedDescriptions})`);
});

test('deteccao de secao ignora "informacao", "concursos" e "recursos"', async () => {
  const documento = [
    'Analista de Concursos Publicos',
    'INFORMACOES ADICIONAIS',
    'Disponibilidade para viagens',
    'FORMACAO ACADEMICA',
    'Direito - UFMG 2015 - 2019',
    'CURSOS COMPLEMENTARES',
    'Excel Avancado 2021',
  ].join('\n');
  const evidencia = analyzeResumeEvidence(documento);
  ok(evidencia.hasEducationEvidence === true, 'formacao deve ser detectada');
  ok(evidencia.coursesItemCount === 1, `a contagem deve ler a secao real de cursos (veio ${evidencia.coursesItemCount})`);
});

test('invariante: extracao fiel nunca retorna 422', async () => {
  const documentos = [
    DOC_CANONICO,
    [
      'Analista de Recursos Humanos',
      'Grupo Vitalis | 2019 - 2021',
      'FORMACAO ACADEMICA',
      'Administracao - Universidade Mackenzie 2014 - 2018',
    ].join('\n'),
    [
      'CURRICULO',
      'Desenvolvedor Full Stack',
      'EXPERIENCIA PROFISSIONAL',
      'CTO - VINNX AI SOLUTIONS LTDA (10/2023 - 10/2025)',
      'Desenvolvia sistemas e aplicativos com solucoes completas para empresas.',
      'CURSOS COMPLEMENTARES',
      'Excel Avancado 2019',
      'IDIOMAS',
      'Ingles - Avancado',
    ].join('\n'),
    [
      'NOME: Ana Paula Ribeiro',
      'Telefone: (31) 98888-7777',
      'RESUMO PROFISSIONAL',
      'Assistente administrativo com atuacao em planilhas e organizacao de documentos.',
      'HABILIDADES',
      'Organizacao de documentos, Controle de planilhas',
    ].join('\n'),
  ];

  for (const documento of documentos) {
    mockExtracaoFiel();
    const res = await call(analyzeHandler, { payload: documento, mimeType: 'text/plain', mode: 'full_resume' });
    ok(res.statusCode !== 422, `documento realista com extracao fiel nao pode retornar 422: ${documento.slice(0, 60)}...`);
  }
});

test('skills descartadas nao duplicam entre tentativas', async () => {
  let chamada = 0;
  globalThis.fetch = (async () => {
    chamada += 1;
    // 1a tentativa: sem experiencias, o que dispara nova tentativa (retry).
    if (chamada === 1) {
      return deepSeekResponse(JSON.stringify({
        personalInfo: { name: 'Maria Fernanda Souza' },
        summary: '',
        experiences: [],
        education: [],
        courses: [],
        languages: [],
        skills: ['Comunicacao'],
      }));
    }
    return deepSeekResponse(extracaoFiel({ skills: ['Comunicacao'] }));
  }) as typeof fetch;

  const res = await call(analyzeHandler, { payload: DOC_CANONICO, mimeType: 'text/plain', mode: 'full_resume' });
  ok(res.statusCode === 200, `extracao fiel na segunda tentativa deve entrar (veio ${res.statusCode})`);
  const descartadas = ((res.body as any)._meta?.droppedClicheSkills ?? []) as string[];
  ok(chamada >= 2, `o cenario precisa realmente exercitar a nova tentativa (chamadas=${chamada})`);
  ok(descartadas.length === 1, `skill descartada nao pode ser contada de novo a cada tentativa (veio ${descartadas.length}: ${JSON.stringify(descartadas)})`);
});

test('falha do provedor nao vira 422 culpando o arquivo', async () => {
  globalThis.fetch = (async () => new Response(
    JSON.stringify({ error: { message: 'upstream indisponivel' } }),
    { status: 500, headers: { 'content-type': 'application/json' } },
  )) as typeof fetch;

  const res = await call(analyzeHandler, { payload: DOC_CANONICO, mimeType: 'text/plain', mode: 'full_resume' });
  ok(res.statusCode !== 422, `erro de provedor nao pode devolver "PDF pouco legivel" (veio ${res.statusCode})`);
  ok(res.statusCode >= 500, `falha de servico precisa sair como 5xx (veio ${res.statusCode})`);
});

test('extracao degenerada nao passa como importacao bem sucedida', async () => {
  mockExtracaoFiel({
    personalInfo: { name: 'Maria Fernanda Souza' },
    summary: '',
    experiences: [],
    education: [],
    courses: [],
    languages: [],
    skills: [],
  });

  const res = await call(analyzeHandler, { payload: DOC_CANONICO, mimeType: 'text/plain', mode: 'full_resume' });
  ok(res.statusCode === 422, `so o nome nao e importacao utilizavel; deve falhar com mensagem acionavel (veio ${res.statusCode})`);
});

test('avisos do _meta sobrevivem ao mapeamento da interface', async () => {
  const { extrairAvisosDeMeta } = await import('../shared/importWarnings.js');

  const completo = extrairAvisosDeMeta({
    warnings: ['A secao de cursos cita mais anos do que cursos extraidos.'],
    droppedClicheSkills: ['Comunicacao', 'Proatividade'],
    strippedDescriptions: 2,
  });
  ok(completo.warnings.length === 1, 'aviso valido precisa chegar na interface');
  ok(completo.droppedClicheSkills.length === 2, 'skills descartadas precisam chegar nomeadas');
  ok(completo.strippedDescriptions === 2, 'contagem de descricoes removidas precisa chegar');

  const ausente = extrairAvisosDeMeta(null);
  ok(
    ausente.warnings.length === 0 && ausente.droppedClicheSkills.length === 0 && ausente.strippedDescriptions === 0,
    'meta ausente deve virar vazio, nao quebrar a importacao',
  );

  const hostil = extrairAvisosDeMeta({ warnings: 'nao e lista', droppedClicheSkills: [1, 'ok', null, '  '], strippedDescriptions: -5 });
  ok(hostil.warnings.length === 0, 'string nao pode virar lista de avisos');
  ok(hostil.droppedClicheSkills.length === 1 && hostil.droppedClicheSkills[0] === 'ok', `so string util entra na lista (veio ${JSON.stringify(hostil.droppedClicheSkills)})`);
  ok(hostil.strippedDescriptions === 0, 'numero negativo vira 0');
});

test('ressalvas da importacao saem juntas, ordenadas e sem repeticao', async () => {
  const { montarRessalvasDaImportacao } = await import('../shared/importWarnings.js');

  const nada = montarRessalvasDaImportacao(
    { droppedExperiences: 0, strippedDescriptions: 0, droppedClicheSkills: [], warnings: [] },
    10,
  );
  ok(nada.length === 0, 'importacao sem ressalva nao pode gerar mensagem');

  const limite = montarRessalvasDaImportacao(
    { droppedExperiences: 2, strippedDescriptions: 0, droppedClicheSkills: [], warnings: [] },
    10,
  );
  ok(limite.length === 1 && limite[0].includes('limite de 10'), `limite de experiencias precisa citar o teto (veio ${JSON.stringify(limite)})`);

  const umaDescricao = montarRessalvasDaImportacao(
    { droppedExperiences: 0, strippedDescriptions: 1, droppedClicheSkills: [], warnings: [] },
    10,
  );
  ok(umaDescricao[0].startsWith('Uma descrição'), `singular precisa concordar (veio ${umaDescricao[0]})`);

  const tresDescricoes = montarRessalvasDaImportacao(
    { droppedExperiences: 0, strippedDescriptions: 3, droppedClicheSkills: [], warnings: [] },
    10,
  );
  ok(tresDescricoes[0].startsWith('3 descrições'), `plural precisa concordar (veio ${tresDescricoes[0]})`);

  const tudo = montarRessalvasDaImportacao(
    { droppedExperiences: 2, strippedDescriptions: 1, droppedClicheSkills: ['Comunicacao', 'Proatividade'], warnings: ['x'] },
    10,
  );
  ok(tudo.length === 4, `as quatro ressalvas precisam sair juntas (veio ${tudo.length})`);
  ok(tudo[0].includes('limite de 10'), 'a perda de experiencia vem primeiro');
  ok(tudo[2].includes('Comunicacao, Proatividade'), 'as habilidades descartadas precisam ser nomeadas');
  ok(new Set(tudo).size === tudo.length, 'nenhuma ressalva pode repetir');
});

test('orcamento de tempo limita a duracao da chamada', async () => {
  const { timeoutDaChamada, AI_REQUEST_TIMEOUT_MS } = await import('../server/ai/client.js');

  ok(timeoutDaChamada(undefined) === AI_REQUEST_TIMEOUT_MS, 'sem prazo vale o teto por requisicao');

  const agora = 1_000_000;
  ok(timeoutDaChamada(agora + 60_000, agora) === AI_REQUEST_TIMEOUT_MS, 'prazo folgado nao passa do teto por requisicao');
  ok(timeoutDaChamada(agora + 9_000, agora) === 9_000, 'prazo apertado manda: usa o que sobra');
  ok(timeoutDaChamada(agora + 200, agora) === 2_000, 'nunca abaixo do piso de 2s, para nao abortar quem ja ia responder');
  ok(timeoutDaChamada(agora - 5_000, agora) === 2_000, 'prazo ja vencido ainda tenta uma vez, com o piso');
});

test('erro de transporte na extracao vira 5xx, nao 422 nem 500 generico', async () => {
  globalThis.fetch = (async () => {
    throw new Error('The operation was aborted due to timeout');
  }) as typeof fetch;

  const res = await call(analyzeHandler, { payload: DOC_CANONICO, mimeType: 'text/plain', mode: 'full_resume' });
  ok(res.statusCode === 502, `erro de transporte deve sair como 502 (veio ${res.statusCode})`);
});

test('erro de transporte no OCR vira 5xx, nao 422 nem 500 generico', async () => {
  // Regressao do defeito medido em producao-local: o timeout do AbortSignal abortava o OCR
  // lento e o handler respondia 500 generico, porque o cliente so marcava erro de RESPOSTA.
  globalThis.fetch = (async () => {
    throw new Error('The operation was aborted due to timeout');
  }) as typeof fetch;

  const res = await call(analyzeHandler, { payload: 'QUJD', mimeType: 'application/pdf', mode: 'full_resume' });
  ok(res.statusCode === 502, `erro de transporte no OCR deve sair como 502 (veio ${res.statusCode})`);
});

test('redes da importacao usam evidencia do texto, sem chamadas extras nem usuarios inventados',async()=>{
 let calls=0;globalThis.fetch=async()=>{calls++;return deepSeekResponse(JSON.stringify({personalInfo:{name:'Pessoa de Teste',linkedin:'Pessoa'},summary:'Perfil de teste',experiences:[],education:[],courses:[],languages:[],skills:[]}));};
 const res=await call(analyzeHandler,{payload:'Nome: Pessoa de Teste\nResumo: Perfil de teste\nGitHub: @marcos\nInstagram: @marcos\n@semrede\nEmail: marcos@example.com',mimeType:'text/plain',mode:'full_resume'});
 const body=res.body as any;ok(res.statusCode===200,'Importacao com redes deve continuar valida');ok(calls===1,'Resolver redes nao pode criar chamadas ao provedor');ok(body.personalInfo.linkedin==='','LinkedIn inventado e ausente na fonte nao pode virar QR');
 ok(body._meta.socials.length===3,'Email nao pode virar usuario de rede');ok(body._meta.socials[0].url==='https://github.com/marcos','GitHub deve ter URL propria');ok(!body._meta.socials[2].platform,'@ desconhecido precisa de plataforma');
});
test('LinkedIn por usuario ganha URL canonical e imagem usa o mesmo resolvedor apos OCR',async()=>{
 let calls=0;globalThis.fetch=async()=>{calls++;return calls===1?geminiResponse('Nome: Pessoa de Teste\nResumo: Perfil de teste\nLinkedIn: @marcos-santos\nGitHub: @marcos'):deepSeekResponse(JSON.stringify({personalInfo:{name:'Pessoa de Teste',linkedin:'@marcos-santos'},summary:'Perfil de teste',experiences:[],education:[],courses:[],languages:[],skills:[]}));};
 const res=await call(analyzeHandler,{payload:'QUJD',mimeType:'image/jpeg',mode:'full_resume'}),body=res.body as any;
 ok(res.statusCode===200,'Imagem deve usar OCR e extracao existentes');ok(calls===2,'Somente OCR e extracao');ok(body.personalInfo.linkedin==='https://linkedin.com/in/marcos-santos','@ nao pode virar dominio incorreto');ok(body._meta.socials.length===2,'Redes do OCR devem ser retornadas');
});
test('PDF que precisa de OCR preserva hyperlinks locais e ignora destinos nao web',async()=>{
 let calls=0;globalThis.fetch=async()=>{calls++;return calls===1?geminiResponse('Nome: Pessoa de Teste\nResumo: Perfil de teste'):deepSeekResponse(JSON.stringify({personalInfo:{name:'Pessoa de Teste'},summary:'Perfil de teste',experiences:[],education:[],courses:[],languages:[],skills:[]}));};
 const res=await call(analyzeHandler,{payload:'QUJD',mimeType:'application/pdf',mode:'full_resume',documentLinks:['https://github.com/marcos','javascript:alert(1)',{}]}),body=res.body as any;
 ok(res.statusCode===200,'PDF com OCR deve importar');ok(calls===2,'Hyperlinks nao exigem IA adicional');ok(body._meta.socials.length===1,'Somente hyperlink web valido deve ser considerado');ok(body._meta.socials[0].url==='https://github.com/marcos','Destino invisivel deve ser preservado');
});

test('links auxiliares nao podem retirar o texto visivel da janela de extracao',async()=>{
 let prompt='';globalThis.fetch=async(_url,init)=>{prompt=String((init as any)?.body||'');return deepSeekResponse(JSON.stringify({personalInfo:{name:'Pessoa de Teste'},summary:'Perfil de teste',experiences:[],education:[],courses:[],languages:[],skills:[]}));};
 const documentLinks=Array.from({length:64},(_,i)=>`https://example.com/${i}/`+'a'.repeat(1800));documentLinks[63]='https://github.com/marcos';
 const payload='Nome: Pessoa de Teste\nResumo: Perfil de teste\nMARCADOR_DO_TEXTO_VISIVEL\n'+'Texto do currículo. '.repeat(3000);
 const res=await call(analyzeHandler,{payload,mimeType:'text/plain',mode:'full_resume',documentLinks}),body=res.body as any;
 ok(res.statusCode===200,'Arquivo com muitos links deve importar');ok(prompt.includes('MARCADOR_DO_TEXTO_VISIVEL'),'Links nao podem ocupar toda a janela');
 ok(body._meta.socials.some((s:any)=>s.url==='https://github.com/marcos'),'Deteccao local preserva destinos mesmo fora da janela de extracao');
});

test('idade importada perde palavras e unidades duplicadas sem alterar os outros dados',async()=>{
 globalThis.fetch=async()=>deepSeekResponse(JSON.stringify({personalInfo:{name:'Pessoa de Teste',age:'23 anos anos'},summary:'Perfil de teste',experiences:[],education:[],courses:[],languages:[],skills:[]}));
 const res=await call(analyzeHandler,{payload:'Nome: Pessoa de Teste\nIdade: 23 anos\nResumo: Perfil de teste',mimeType:'text/plain',mode:'full_resume'}),body=res.body as any;
 ok(res.statusCode===200,'Idade com sufixo nao bloqueia a importacao');ok(body.personalInfo.age==='23','Campo deve guardar apenas o numero');ok(body.personalInfo.name==='Pessoa de Teste','Demais dados permanecem');
});

let failed = 0;

try {
  for (const { name, run } of tests) {
    try {
      await run();
      console.log(`PASS ${name}`);
    } catch (error) {
      failed += 1;
      console.error(`FAIL ${name}: ${(error as Error).message}`);
    }
  }
} finally {
  globalThis.fetch = originalFetch;
}

if (failed) process.exit(1);
