import { existsSync, rmSync } from 'node:fs';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import type { ResumeData, Style } from '../types';

const TARGET_DOCUMENTS = Number(process.env.CANVA_REALTEXT_STRESS_DOCS || 720);
const BATCH_SIZE = Number(process.env.CANVA_REALTEXT_STRESS_BATCH || 24);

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

const commandWorks = (command: string, args: string[]) => {
  const result = spawnSync(command, args, { encoding: 'utf8', shell: false });
  return result.status === 0;
};

const findBrowser = () => {
  for (const command of ['msedge', 'chrome']) {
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
    return new Promise<any>((resolveSend, rejectSend) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        rejectSend(new Error(`Timeout CDP em ${method}.`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: value => {
          clearTimeout(timer);
          resolveSend(value);
        },
        reject: error => {
          clearTimeout(timer);
          rejectSend(error);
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

const startVite = async (port: number) => {
  const viteBin = resolve('node_modules', 'vite', 'bin', 'vite.js');
  const processHandle = spawn(process.execPath, [viteBin, '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: process.cwd(),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  processHandle.stdout?.on('data', chunk => { output += String(chunk); });
  processHandle.stderr?.on('data', chunk => { output += String(chunk); });
  try {
    await waitForHttp(`http://127.0.0.1:${port}/scripts/canva-real-text-audit.html`, 20_000);
    return processHandle;
  } catch (error) {
    processHandle.kill();
    throw new Error(`Nao foi possivel iniciar Vite para stress real de texto. ${output}\n${error instanceof Error ? error.message : String(error)}`);
  }
};

const connectToHarness = async (browserPath: string, vitePort: number) => {
  const cdpPort = await getFreeTcpPort();
  const userDataDir = resolve('artifacts', `canva-real-text-stress-profile-${Date.now()}-${Math.round(Math.random() * 1_000_000)}`);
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
    `http://127.0.0.1:${vitePort}/scripts/canva-real-text-audit.html`,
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
    if (!webSocketDebuggerUrl) throw new Error('CDP nao retornou harness do stress real de texto.');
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
      throw new Error(`Harness de stress real de texto nao carregou. ${diagnostic}`);
    }
    return {
      cdp,
      close: () => {
        socket.close();
        browser.kill();
        try {
          rmSync(userDataDir, { recursive: true, force: true });
        } catch {
          // best effort cleanup
        }
      },
    };
  } catch (error) {
    browser.kill();
    try {
      rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // best effort cleanup
    }
    throw error;
  }
};

type DeviceProfile = {
  name: string;
  width: number;
  height: number;
  deviceScaleFactor: number;
  mobile: boolean;
};

const deviceProfiles: DeviceProfile[] = [
  { name: 'desktop-dpr1', width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false },
  { name: 'android-dpr2', width: 390, height: 844, deviceScaleFactor: 2, mobile: true },
  { name: 'ios-dpr3', width: 430, height: 932, deviceScaleFactor: 3, mobile: true },
];

const templates: Style['template'][] = ['template-modern', 'template-classic', 'template-minimalist'];
const qrModes = ['none', 'linkedin', 'whatsapp', 'both', 'invalid'] as const;
type QrMode = typeof qrModes[number];
const archetypes = [
  'empty',
  'line-end',
  'dense-courses',
  'dense-skills',
  'long-contacts',
  'long-words',
  'multilingual',
  'minimal-fields',
] as const;
type Archetype = typeof archetypes[number];

const words = [
  'atendimento', 'produto', 'operacoes', 'financeiro', 'qualidade', 'desenvolvimento',
  'integracao', 'lideranca', 'processos', 'dados', 'vendas', 'marketing', 'suporte',
  'estrategia', 'treinamento', 'sistemas', 'relatorios', 'planejamento', 'agilidade',
  'negociacao', 'logistica', 'comunicacao', 'governanca', 'seguranca', 'experiencia',
  'cliente', 'performance', 'usabilidade', 'automacao', 'documentacao', 'React',
  'TypeScript', 'Python', 'SQL', 'Power BI', 'Excel', 'AWS', 'ERP', 'CRM',
];

const longWords = [
  'ImplementacaoDeArquiteturaServerlessMulticanalSemEspacosParaTeste',
  'GestaoDeProcessosOperacionaisComplexosComIndicadoresESLAsExtensos',
  'DesenvolvimentoDePlataformasDigitaisEscalaveisComObservabilidade',
  'ComunicacaoInterdepartamentalEstrategicaParaAmbientesCorporativos',
  'EnderecoMuitoCompridoSemSeparadoresQueCostumaCortarEmPreviewCanvas',
];

const locations = [
  'Sao Paulo, SP',
  'Belo Horizonte, MG',
  'Nova Serrana, Romeu Duarte',
  'Divinopolis, MG',
  'Remoto',
  'Cidade Operacional Muito Longa Com Bairro E Complemento Profissional',
];

function mulberry32(seed: number) {
  return function rand() {
    let t = seed += 0x6D2B79F5;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

const pick = <T,>(rand: () => number, list: T[]) => list[Math.floor(rand() * list.length)];
const chance = (rand: () => number, probability: number) => rand() < probability;

function phrase(rand: () => number, min: number, max: number, longProbability = 0.04, period = true) {
  const count = min + Math.floor(rand() * (max - min + 1));
  const parts = Array.from({ length: count }, () => (
    chance(rand, longProbability) ? pick(rand, longWords) : pick(rand, words)
  ));
  return parts.join(' ') + (period ? '.' : '');
}

function paragraph(rand: () => number, minSentences: number, maxSentences: number, longProbability = 0.05) {
  const count = minSentences + Math.floor(rand() * (maxSentences - minSentences + 1));
  return Array.from({ length: count }, () => phrase(rand, 8, 24, longProbability)).join(' ');
}

function personalInfo(rand: () => number, archetype: Archetype, qrMode: QrMode, index: number): ResumeData['personalInfo'] {
  const phone = index % 3 === 0 ? '(37) 9 8411-6034' : index % 3 === 1 ? '+55 (31) 97777-1111' : '11988887777';
  const isEmpty = archetype === 'empty';
  return {
    name: isEmpty ? '' : `${pick(rand, ['Marcos', 'Ana', 'Joao', 'Carla', 'Rafael', 'Leticia'])} ${pick(rand, ['Santos', 'Oliveira', 'Pereira', 'Souza'])}${archetype === 'long-words' ? ` ${pick(rand, longWords).slice(0, 36)}` : ''}`,
    jobTitle: isEmpty || archetype === 'minimal-fields' ? '' : phrase(rand, 2, archetype === 'line-end' ? 12 : 7, archetype === 'long-words' ? 0.35 : 0.06, false),
    email: isEmpty ? '' : archetype === 'long-contacts' ? 'profissional.com.email.extraordinariamente.longo.para.auditoria@subdominio.velcurriculo.com.br' : 'marcos@velcurriculo.com.br',
    phone: isEmpty ? '' : qrMode === 'invalid' ? 'telefone invalido' : phone,
    whatsappPhone: qrMode === 'invalid' ? '1234' : chance(rand, 0.5) ? '' : phone,
    address: isEmpty ? '' : archetype === 'long-contacts' ? locations[locations.length - 1] : pick(rand, locations),
    age: isEmpty ? '' : chance(rand, 0.18) ? '' : String(18 + Math.floor(rand() * 44)),
    maritalStatus: isEmpty ? '' : chance(rand, 0.2) ? '' : pick(rand, ['Solteiro(a)', 'Casado(a)', 'Uniao estavel']),
    cnh: isEmpty ? '' : chance(rand, 0.24) ? '' : pick(rand, ['A', 'B', 'A+B', 'D']),
    linkedin: qrMode === 'linkedin' || qrMode === 'both' ? 'linkedin.com/in/auditoria-canvas-engine' : '',
    profilePicture: isEmpty || chance(rand, 0.38) ? '' : '/perfil.png',
  };
}

function makeExperiences(rand: () => number, archetype: Archetype) {
  const count = archetype === 'empty' || archetype === 'minimal-fields' ? 0
    : archetype === 'line-end' ? 3
      : archetype === 'long-words' ? 4 + Math.floor(rand() * 5)
        : 1 + Math.floor(rand() * 8);
  return Array.from({ length: count }, (_, index) => ({
    id: `exp-${index}`,
    jobTitle: phrase(rand, 2, archetype === 'long-words' ? 10 : 6, archetype === 'long-words' ? 0.28 : 0.06, false),
    company: pick(rand, ['Vel Curriculo', 'Tech Solutions', 'Grupo Nacional', 'Autonomo']),
    location: chance(rand, 0.3) ? '' : pick(rand, locations),
    startDate: pick(rand, ['Jan 2020', 'Mar 2021', '2019', 'Abr 2022']),
    endDate: pick(rand, ['Atual', 'Dez 2022', '2024', 'Fev 2021']),
    description: archetype === 'line-end'
      ? 'Atuo do inicio ao fim do projeto com foco em experiencia do usuario, com foco em sistemas deterministas, padronizacao visual e solucoes simples para evitar palavras cortadas no limite da linha.'
      : paragraph(rand, 1, archetype === 'long-words' ? 9 : 4, archetype === 'long-words' ? 0.22 : 0.05),
  }));
}

function makeCourses(rand: () => number, archetype: Archetype) {
  const count = archetype === 'dense-courses' ? 18 + Math.floor(rand() * 24)
    : archetype === 'empty' || archetype === 'minimal-fields' ? 0
      : Math.floor(rand() * 12);
  return Array.from({ length: count }, (_, index) => ({
    id: `course-${index}`,
    name: phrase(rand, 2, archetype === 'long-words' ? 10 : 7, archetype === 'long-words' ? 0.25 : 0.07, false),
    institution: phrase(rand, 1, 4, 0.04, false),
    completionDate: String(2026 - (index % 10)),
  }));
}

function makeEducation(rand: () => number, archetype: Archetype) {
  if (archetype === 'empty' || archetype === 'minimal-fields') return [];
  const count = archetype === 'dense-courses' ? 1 : Math.floor(rand() * 4);
  return Array.from({ length: count }, (_, index) => ({
    id: `edu-${index}`,
    degree: phrase(rand, 2, 7, archetype === 'long-words' ? 0.2 : 0.04, false),
    institution: phrase(rand, 1, 4, 0.04, false),
    startDate: String(2014 + index),
    endDate: String(2018 + index),
  }));
}

function makeLanguages(rand: () => number, archetype: Archetype) {
  const count = archetype === 'multilingual' ? 8 + Math.floor(rand() * 16)
    : archetype === 'empty' || archetype === 'minimal-fields' ? 0
      : Math.floor(rand() * 6);
  return Array.from({ length: count }, (_, index) => ({
    id: `lang-${index}`,
    language: archetype === 'long-words' && index % 3 === 0 ? pick(rand, longWords) : pick(rand, ['Portugues', 'Ingles', 'Espanhol', 'Frances']),
    proficiency: archetype === 'long-words' && index % 4 === 0 ? pick(rand, longWords) : pick(rand, ['Basico', 'Intermediario', 'Avancado', 'Fluente']),
  })) as ResumeData['languages'];
}

function makeSkills(rand: () => number, archetype: Archetype) {
  const count = archetype === 'dense-skills' ? 28 + Math.floor(rand() * 48)
    : archetype === 'empty' || archetype === 'minimal-fields' ? 0
      : 4 + Math.floor(rand() * 18);
  return Array.from({ length: count }, (_, index) => (
    archetype === 'long-words' && index % 3 === 0
      ? `${pick(rand, longWords)} ${pick(rand, words)}`
      : phrase(rand, 1, 4, 0.04, false)
  ));
}

function resumeFor(index: number): ResumeData {
  const rand = mulberry32((index + 1) * 2654435761);
  const template = templates[index % templates.length];
  const archetype = archetypes[Math.floor(index / templates.length) % archetypes.length];
  const qrMode = qrModes[Math.floor(index / (templates.length * archetypes.length)) % qrModes.length];
  return {
    personalInfo: personalInfo(rand, archetype, qrMode, index),
    summary: archetype === 'empty' || archetype === 'minimal-fields'
      ? ''
      : archetype === 'line-end'
        ? 'Desenvolvedor Full Stack. Transformo ideias em projetos que comunicam de verdade. Especialista no ecossistema React, TypeScript e arquitetura Serverless. Aos 22 anos, uno agilidade tecnica e visao de produto, com foco em criar experiencias de usuario fluidas, sistemas escalaveis e solucoes que geram valor real para o usuario final.'
        : paragraph(rand, 1, archetype === 'long-words' ? 10 : 5, archetype === 'long-words' ? 0.2 : 0.05),
    experiences: makeExperiences(rand, archetype),
    education: makeEducation(rand, archetype),
    courses: makeCourses(rand, archetype),
    languages: makeLanguages(rand, archetype),
    skills: makeSkills(rand, archetype),
    style: {
      template,
      color: pick(rand, ['#002e9e', '#0f766e', '#334155', '#0875d1', '#e5e7eb', '#facc15']),
      showQRCode: qrMode === 'whatsapp' || qrMode === 'both' || qrMode === 'invalid',
      showLinkedinQr: qrMode === 'linkedin' || qrMode === 'both',
    },
  };
}

const fixedCases: Array<{ label: string; resume: ResumeData }> = templates.flatMap(template => [
  {
    label: `${template}/known-line-end-risk`,
    resume: {
      ...resumeFor(1),
      personalInfo: { ...personalInfo(mulberry32(7), 'line-end', 'both', 7), profilePicture: '/perfil.png' },
      summary: 'Atuo do inicio ao fim do curriculo. Atuo do inicio ao fim com foco em experiencia do usuario, com foco em sistemas deterministas para evitar palavras cortadas no limite visual da linha.',
      experiences: makeExperiences(mulberry32(9), 'line-end'),
      courses: makeCourses(mulberry32(10), 'dense-courses').slice(0, 6),
      languages: [],
      skills: ['Comunicacao Efetiva', 'Atendimento Ao Cliente', 'Gestao De Tempo', 'Proatividade', 'Organizacao'],
      style: { template, color: '#002e9e', showQRCode: true, showLinkedinQr: true },
    },
  },
  {
    label: `${template}/blank-preview-shell`,
    resume: {
      personalInfo: personalInfo(mulberry32(11), 'empty', 'none', 11),
      summary: '',
      experiences: [],
      education: [],
      courses: [],
      languages: [],
      skills: [],
      style: { template, color: '#d1d5db', showQRCode: false, showLinkedinQr: false },
    },
  },
]);

const generatedCases = Array.from({ length: TARGET_DOCUMENTS }, (_, index) => ({
  label: `random-${index + 1}/${templates[index % templates.length]}/${archetypes[Math.floor(index / templates.length) % archetypes.length]}`,
  resume: resumeFor(index),
}));

const cases = [...fixedCases, ...generatedCases];

type AuditResult = {
  documents: number;
  pages: number;
  textNodes: number;
  lines: number;
  riskyLines: number;
  minBuffer: number | null;
  worstLine: unknown;
  signatures: Array<{ label: string; signature: string }>;
  failures: string[];
};

const browserPath = findBrowser();
if (!browserPath) {
  console.log('canva real text stress skipped: browser not found');
  process.exit(0);
}

let vite: ChildProcess | null = null;
let browserSession: Awaited<ReturnType<typeof connectToHarness>> | null = null;

try {
  const vitePort = await getFreeTcpPort();
  vite = await startVite(vitePort);
  browserSession = await connectToHarness(browserPath, vitePort);

  const baselineSignatures = new Map<string, string>();
  const signatureFailures: string[] = [];
  const allFailures: string[] = [];
  const stats = {
    profileRuns: 0,
    documents: 0,
    pages: 0,
    textNodes: 0,
    lines: 0,
    riskyLines: 0,
    minBuffer: Number.POSITIVE_INFINITY,
    worstLine: null as unknown,
  };

  for (const profile of deviceProfiles) {
    await browserSession.cdp.send('Emulation.setDeviceMetricsOverride', {
      width: profile.width,
      height: profile.height,
      deviceScaleFactor: profile.deviceScaleFactor,
      mobile: profile.mobile,
    });
    await browserSession.cdp.evaluate('window.dispatchEvent(new Event("resize"))', 5_000);

    for (let start = 0; start < cases.length; start += BATCH_SIZE) {
      const batch = cases.slice(start, start + BATCH_SIZE);
      const result = await browserSession.cdp.evaluate(`window.__auditCanvaRealText(${JSON.stringify(batch)})`, 120_000) as AuditResult;
      stats.profileRuns += 1;
      stats.documents += result.documents;
      stats.pages += result.pages;
      stats.textNodes += result.textNodes;
      stats.lines += result.lines;
      stats.riskyLines += result.riskyLines || 0;
      if (result.minBuffer !== null && result.minBuffer < stats.minBuffer) {
        stats.minBuffer = result.minBuffer;
        stats.worstLine = { profile: profile.name, ...result.worstLine as object };
      }
      result.failures.forEach(failure => allFailures.push(`${profile.name}: ${failure}`));

      result.signatures.forEach(({ label, signature }) => {
        const baseline = baselineSignatures.get(label);
        if (!baseline) {
          baselineSignatures.set(label, signature);
          return;
        }
        if (baseline !== signature) {
          signatureFailures.push(`${profile.name}: layout nao deterministico em ${label} (${baseline} != ${signature})`);
        }
      });
    }
  }

  const output = {
    casosBase: cases.length,
    perfisDeDispositivo: deviceProfiles.map(profile => profile.name),
    documentosAuditados: stats.documents,
    paginasAuditadas: stats.pages,
    textNodesAuditados: stats.textNodes,
    linhasAuditadas: stats.lines,
    linhasComBufferMenorQue4px: stats.riskyLines,
    menorBufferRealPx: Number.isFinite(stats.minBuffer) ? stats.minBuffer : null,
    piorLinha: stats.worstLine,
    falhasDeTextoOuGeometria: allFailures.length,
    falhasDeDeterminismo: signatureFailures.length,
  };
  console.log(JSON.stringify(output, null, 2));

  const failures = [...allFailures, ...signatureFailures];
  if (failures.length) {
    console.error('FALHAS DO STRESS REAL DE TEXTO:');
    failures.slice(0, 120).forEach((failure, index) => console.error(`${index + 1}. ${failure}`));
    process.exit(1);
  }
} finally {
  browserSession?.close();
  vite?.kill();
}
