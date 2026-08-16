import { existsSync } from 'node:fs';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import type { ResumeData, Style } from '../types';

const VITE_PORT = 5198;

const assert = (condition: unknown, message: string): asserts condition => {
  if (!condition) throw new Error(message);
};

const wait = (ms: number) => new Promise(resolveWait => setTimeout(resolveWait, ms));

const getFreeTcpPort = () => new Promise<number>((resolvePort, rejectPort) => {
  const server = createServer();
  server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    if (!address || typeof address === 'string') {
      server.close(() => rejectPort(new Error('Nao foi possivel resolver porta livre.')));
      return;
    }
    const port = address.port;
    server.close(() => resolvePort(port));
  });
  server.on('error', rejectPort);
});

const waitForHttp = async (url: string, timeoutMs: number) => {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // retry
    }
    await wait(250);
  }
  throw new Error(`Timeout aguardando ${url}.`);
};

const commandWorks = (command: string, args: string[]) => {
  const result = spawnSync(command, args, { encoding: 'utf8', shell: false });
  return result.status === 0;
};

const findBrowser = () => {
  const commands = ['msedge', 'chrome'];
  for (const command of commands) {
    if (commandWorks(command, ['--version'])) return command;
  }
  const candidates = [
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ];
  return candidates.find(path => existsSync(path)) || null;
};

const getJson = async <T,>(url: string, timeoutMs: number): Promise<T> => {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return await response.json() as T;
    } catch {
      // retry
    }
    await wait(250);
  }
  throw new Error(`Timeout lendo ${url}.`);
};

class CdpClient {
  private id = 0;
  private pending = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>();

  constructor(private socket: WebSocket) {
    socket.addEventListener('message', event => {
      const message = JSON.parse(String(event.data));
      if (!message.id) return;
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message || 'Erro CDP.'));
      else pending.resolve(message.result);
    });
  }

  send(method: string, params: Record<string, unknown> = {}, timeoutMs = 30_000) {
    const id = ++this.id;
    this.socket.send(JSON.stringify({ id, method, params }));
    return new Promise<any>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Timeout CDP em ${method}.`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: value => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: error => {
          clearTimeout(timer);
          reject(error);
        },
      });
    });
  }

  async evaluate(expression: string, timeoutMs = 30_000) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      timeout: timeoutMs,
    }, timeoutMs + 2_000);
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.text || 'Erro avaliando expressao no browser.');
    }
    return result.result?.value;
  }
}

type CdpPage = { type?: string; url?: string; webSocketDebuggerUrl?: string };

const startVite = async () => {
  const viteBin = resolve('node_modules', 'vite', 'bin', 'vite.js');
  const processHandle = spawn(process.execPath, [viteBin, '--host', '127.0.0.1', '--port', String(VITE_PORT), '--strictPort'], {
    cwd: process.cwd(),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  processHandle.stdout?.on('data', chunk => { output += String(chunk); });
  processHandle.stderr?.on('data', chunk => { output += String(chunk); });
  try {
    await waitForHttp(`http://127.0.0.1:${VITE_PORT}/scripts/canva-real-text-audit.html`, 20_000);
    return processHandle;
  } catch (error) {
    processHandle.kill();
    throw new Error(`Nao foi possivel iniciar Vite para auditoria real de texto. ${output}\n${error instanceof Error ? error.message : String(error)}`);
  }
};

const connectToHarness = async (browserPath: string) => {
  const cdpPort = await getFreeTcpPort();
  const userDataDir = resolve('artifacts', `canva-real-text-profile-${Date.now()}-${Math.round(Math.random() * 1_000_000)}`);
  const browser = spawn(browserPath, [
    '--headless=new',
    '--disable-gpu',
    '--disable-background-networking',
    '--disable-dev-shm-usage',
    '--disable-extensions',
    '--no-first-run',
    '--no-default-browser-check',
    '--remote-allow-origins=*',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${userDataDir}`,
    `http://127.0.0.1:${VITE_PORT}/scripts/canva-real-text-audit.html`,
  ], { stdio: 'ignore' });

  try {
    const startedAt = Date.now();
    let page: CdpPage | undefined;
    while (Date.now() - startedAt < 20_000) {
      const pages = await getJson<CdpPage[]>(`http://127.0.0.1:${cdpPort}/json/list`, 5_000);
      page = pages.find(item => item.webSocketDebuggerUrl && item.type === 'page' && (item.url || '').includes('/scripts/canva-real-text-audit.html'));
      if (page) break;
      await wait(250);
    }
    const webSocketDebuggerUrl = page?.webSocketDebuggerUrl;
    if (!webSocketDebuggerUrl) throw new Error('CDP nao retornou harness da auditoria real de texto.');
    const socket = new WebSocket(webSocketDebuggerUrl);
    await new Promise<void>((resolveOpen, rejectOpen) => {
      socket.addEventListener('open', () => resolveOpen(), { once: true });
      socket.addEventListener('error', () => rejectOpen(new Error('Falha ao conectar no CDP.')), { once: true });
    });
    const cdp = new CdpClient(socket);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    const handshakeStartedAt = Date.now();
    let ready = false;
    let reloaded = false;
    while (Date.now() - handshakeStartedAt < 60_000 && !ready) {
      ready = Boolean(await cdp.evaluate('Boolean(window.__auditCanvaRealText)', 5_000).catch(() => false));
      if (!ready && !reloaded && Date.now() - handshakeStartedAt > 25_000) {
        reloaded = true;
        await cdp.send('Page.reload', { ignoreCache: true }).catch(() => undefined);
      }
      if (!ready) await wait(250);
    }
    if (!ready) {
      const diagnostic = await cdp.evaluate(`JSON.stringify({
        href: location.href,
        readyState: document.readyState,
        body: document.body?.innerText?.slice(0, 500) || '',
        hasAudit: Boolean(window.__auditCanvaRealText),
      })`, 5_000).catch(() => 'diagnostico indisponivel');
      throw new Error(`Harness de auditoria real de texto nao carregou. ${diagnostic}`);
    }
    return { browser, cdp, close: () => { socket.close(); browser.kill(); } };
  } catch (error) {
    browser.kill();
    throw error;
  }
};

type ResumeOverrides = Omit<Partial<ResumeData>, 'personalInfo' | 'style'> & {
  personalInfo?: Partial<ResumeData['personalInfo']>;
  style?: Partial<ResumeData['style']>;
};

const baseResume = (template: Style['template'], overrides: ResumeOverrides = {}): ResumeData => ({
  personalInfo: {
    name: 'Marcos Mj Santos',
    jobTitle: 'Desenvolvedor Full Stack & Criador de Solucoes',
    email: 'marcos@velcurriculo.com.br',
    phone: '(37) 9 8411-6034',
    whatsappPhone: '(37) 9 8411-6034',
    address: 'Nova Serrana, Romeu Duarte',
    age: '22',
    maritalStatus: 'Casado(a)',
    cnh: 'A+B',
    linkedin: 'https://linkedin.com/in/marcosmj',
    profilePicture: '/perfil.png',
    ...(overrides.personalInfo || {}),
  },
  summary: overrides.summary ?? 'Desenvolvedor Full Stack. Transformo ideias em projetos que comunicam de verdade. Especialista no ecossistema React, TypeScript e arquitetura Serverless. Aos 22 anos, uno agilidade tecnica e visao de produto, com foco em criar experiencias de usuario fluidas, sistemas escalaveis e solucoes que geram valor real para o usuario final.',
  experiences: overrides.experiences ?? [{
    id: 'exp-1',
    jobTitle: 'Fundador & Desenvolvedor Lead',
    company: 'Vel Curriculo',
    location: 'Nova Serrana, MG',
    startDate: 'Jan 2023',
    endDate: 'Atual',
    description: 'Fundador e desenvolvedor responsavel pela criacao da plataforma VelCurriculo. Atuo do inicio ao fim do projeto, cuidando da estrutura do sistema, integracoes externas e da experiencia do usuario, com foco em solucoes simples, funcionais e que resolvem problemas reais.',
  }, {
    id: 'exp-2',
    jobTitle: 'Desenvolvedor Front-End Pleno',
    company: 'Tech Solutions',
    location: 'Divinopolis, MG',
    startDate: 'Mar 2021',
    endDate: 'Dez 2022',
    description: 'Desenvolvedor Front-End atuando no desenvolvimento e manutencao de interfaces para sistemas de gestao ERP, com foco em usabilidade e clareza. Participei da modernizacao de sistemas antigos, padronizacao visual dos projetos e trabalho colaborativo em equipe agil.',
  }],
  education: overrides.education ?? [{
    id: 'edu-1',
    degree: 'Analise e Desenvolvimento de Sistemas',
    institution: 'Faculdade Tecnologica',
    startDate: '2020',
    endDate: '2024',
  }],
  courses: overrides.courses ?? Array.from({ length: 4 }, (_, index) => ({
    id: `course-${index}`,
    name: `Curso complementar com nome profissional ${index + 1}`,
    institution: 'Instituicao de ensino',
    completionDate: String(2024 - index),
  })),
  languages: overrides.languages ?? [{ id: 'lang-1', language: 'Portugues', proficiency: 'Fluente' }],
  skills: overrides.skills ?? ['Comunicacao Efetiva', 'Atendimento Ao Cliente', 'Gestao De Tempo', 'Proatividade', 'Organizacao', 'Lideranca', 'Pacote Office', 'Excel Avancado'],
  style: {
    template,
    color: '#002e9e',
    showQRCode: true,
    showLinkedinQr: true,
    ...(overrides.style || {}),
  },
});

const templates: Style['template'][] = ['template-modern', 'template-classic', 'template-minimalist'];
const cases: Array<{ label: string; resume: ResumeData }> = [];

for (const template of templates) {
  cases.push({ label: `${template}/demo`, resume: baseResume(template) });
  cases.push({
    label: `${template}/line-end-risk`,
    resume: baseResume(template, {
      summary: 'Atuo do inicio ao fim do curriculo. Atuo do inicio ao fim com foco em experiencia do usuario, com foco em sistemas deterministas para evitar palavras cortadas no limite visual da linha.',
      experiences: [{
        id: 'exp-risk',
        jobTitle: 'Desenvolvedor Front-End Pleno',
        company: 'Tech Solutions',
        location: 'Remoto',
        startDate: 'Mar 2021',
        endDate: 'Dez 2022',
        description: 'Criei interfaces para sistemas de gestao e modernizacao de sistemas antigos, padronizacao visual dos projetos e solucoes simples para pequenos negocios. Cuido desde a parte tecnica ate a entrega final.',
      }],
      skills: ['Comunicacao Efetiva', 'Atendimento Ao Cliente', 'Gestao De Tempo', 'Proatividade', 'Organizacao'],
    }),
  });
  cases.push({
    label: `${template}/long-header-and-skills`,
    resume: baseResume(template, {
      personalInfo: {
        email: 'marcos.super.long.email.profissional@subdominio.velcurriculo.com.br',
        address: 'Nova Serrana, Romeu Duarte, Avenida Principal 1234, Centro, Minas Gerais',
      },
      skills: [
        'CompetenciaProfissionalLongaSemEspacosParaTestarQuebra',
        'Atendimento Ao Cliente Enterprise',
        'Gestao De Tempo',
        'Organizacao',
        'Pacote Office',
        'Excel Avancado',
        'Comunicacao Interdepartamental',
      ],
    }),
  });
}

cases.push({
  label: 'template-modern/extreme-skill-pills',
  resume: baseResume('template-modern', {
    summary: 'Resumo curto para posicionar habilidades longas com seguranca.',
    experiences: [],
    education: [],
    courses: [],
    languages: [],
    skills: [
      'EnderecoMuitoCompridoSemSeparadoresQueCostumaCortarEmPreviewCanvas otimizacao comunicacao',
      'IntegracoesDeAPIEConectoresEnterpriseMultiplataformaSemEspacos CI CD planejamento',
      'PalavraExtremamenteLongaSemEspacosParaForcarQuebraDeterministica microservicos produto',
      'CompetenciaProfissionalLongaComCaracteresEspeciaisCSharpDotNetAWS estrategia performance',
    ],
  }),
});

cases.push({
  label: 'template-modern/extreme-languages',
  resume: baseResume('template-modern', {
    summary: 'Resumo curto para posicionar idiomas longos com seguranca.',
    experiences: [],
    education: [],
    courses: [],
    skills: [],
    languages: [
      {
        id: 'lang-long-1',
        language: 'Portugues',
        proficiency: 'ImplementacaoDeArquiteturaServerlessMulticanalSemEspacosParaTesteImplementacaoDeArquitetura' as any,
      },
      {
        id: 'lang-long-2',
        language: 'Ingles',
        proficiency: 'GestaoDeProcessosOperacionaisComplexosComIndicadoresESLAsExtensosGestaoDeProcessos' as any,
      },
    ],
  }),
});

const browserPath = findBrowser();
if (!browserPath) {
  console.log('canva real text audit skipped: browser not found');
  process.exit(0);
}

let vite: ChildProcess | null = null;
let browserSession: Awaited<ReturnType<typeof connectToHarness>> | null = null;

try {
  vite = await startVite();
  browserSession = await connectToHarness(browserPath);
  const result = await browserSession.cdp.evaluate(`window.__auditCanvaRealText(${JSON.stringify(cases)})`, 60_000) as {
    documents: number;
    pages: number;
    textNodes: number;
    lines: number;
    minBuffer: number | null;
    worstLine: unknown;
    failures: string[];
  };
  console.log(JSON.stringify({
    documents: result.documents,
    pages: result.pages,
    textNodes: result.textNodes,
    lines: result.lines,
    minBuffer: result.minBuffer,
    worstLine: result.worstLine,
    failures: result.failures.length,
  }, null, 2));
  if (result.failures.length) {
    console.error('FALHAS DE MEDICAO REAL:');
    result.failures.slice(0, 80).forEach((failure, index) => console.error(`${index + 1}. ${failure}`));
    process.exit(1);
  }
} finally {
  browserSession?.close();
  vite?.kill();
}
