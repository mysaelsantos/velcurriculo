/// <reference lib="dom" />

import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { createServer } from 'node:net';
import { createCanvaDocxBlob } from '../services/canvaDocxExport';
import { loadDocxTestFontAssets } from './canva-docx-test-fonts';
import { PERFIS } from './resume-showcase-profiles';
import type { CanvasDocument, CanvasNode, CanvasQrGroupNode, CanvasTextNode } from '../services/canvaDocument';
import type { ResumeData, Style } from '../types';
import { renderCanvaFiles } from '../server/canva/canvaFiles';

const MIN_RENDERED_PDF_BYTES = 8_000;
const TARGET_RENDER_DPI = 192;

type BrowserRenderResult = {
  documentModel: CanvasDocument;
  fullPages: Array<{ dataUrl: string; width: number; height: number }>;
  backgroundPages: Array<{ dataUrl: string; width: number; height: number }>;
  diagnostics: { pageCount: number; missingAssets: string[]; overflowNodeIds: string[] };
};

type BrowserSession = {
  browser: ChildProcess;
  cdp: CdpClient;
  close: () => void;
};

const assert = (condition: unknown, message: string) => {
  if (!condition) throw new Error(message);
};

/**
 * Sondar ferramenta PRECISA ter limite de tempo. Sem ele, `soffice --version` no Windows
 * trava para sempre: o soffice.exe so retorna quando o soffice.bin que ele abriu sai, e
 * esse nao sai. A suite parecia funcionar porque uma execucao anterior deixava um
 * soffice.bin vivo, e ai o --version respondia na hora — ou seja, ela so rodava por causa
 * de um processo orfao, e travava no arranque em maquina limpa.
 */
const PROBE_TIMEOUT_MS = 20_000;

const commandWorks = (command: string, args: string[]) => {
  const result = spawnSync(command, args, { encoding: 'utf8', shell: false, timeout: PROBE_TIMEOUT_MS });
  return result.status === 0;
};

const findExecutable = (commands: string[], winPaths: string[], versionArgs: string[]) => {
  // Caminho conhecido em disco primeiro: e evidencia suficiente de que a ferramenta existe
  // e nao custa executar nada. Sondar o PATH fica como ultimo recurso.
  for (const path of winPaths) {
    if (existsSync(path)) return path;
  }
  for (const command of commands) {
    if (commandWorks(command, versionArgs)) return command;
  }
  return null;
};

const findSoffice = () => findExecutable(
  ['soffice', 'libreoffice'],
  [
    'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
    'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
  ],
  ['--version'],
);

/** Diretorios filhos de `base` que casam com `pattern`, em ordem decrescente (versao mais nova antes). */
const subdirsMatching = (base: string, pattern: RegExp) => {
  if (!existsSync(base)) return [];
  try {
    return readdirSync(base, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && pattern.test(entry.name))
      .map(entry => join(base, entry.name))
      .sort()
      .reverse();
  } catch {
    return [];
  }
};

// Office16 e a versao instalada hoje, mas fixar isso no caminho faz a suite virar skip
// silencioso no dia que o Office atualizar. Varre qualquer OfficeNN sob as duas raizes.
const findWord = () => {
  const roots = [
    'C:\\Program Files\\Microsoft Office\\root',
    'C:\\Program Files (x86)\\Microsoft Office\\root',
    'C:\\Program Files\\Microsoft Office',
    'C:\\Program Files (x86)\\Microsoft Office',
  ];
  for (const root of roots) {
    for (const dir of subdirsMatching(root, /^Office\d+$/i)) {
      const candidate = join(dir, 'WINWORD.EXE');
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
};

const findBrowser = () => {
  const candidates = [
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ];
  return candidates.find(path => existsSync(path)) || null;
};

// Idem para o Poppler: a pasta carrega a versao no nome (poppler-25.07.0), entao o caminho
// fixo morre no proximo `winget upgrade`. Varre qualquer poppler-* do pacote.
const findPdftoppm = () => {
  const localAppData = process.env.LOCALAPPDATA || '';
  const popplerRoot = localAppData
    ? join(localAppData, 'Microsoft', 'WinGet', 'Packages', 'oschwartz10612.Poppler_Microsoft.Winget.Source_8wekyb3d8bbwe')
    : '';
  const winPaths = popplerRoot
    ? subdirsMatching(popplerRoot, /^poppler-/i).map(dir => join(dir, 'Library', 'bin', 'pdftoppm.exe'))
    : [];
  return findExecutable(['pdftoppm'], winPaths, ['-v']);
};

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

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

const escapePs = (value: string) => value.replace(/'/g, "''");

const dataUrlToBytes = (dataUrl: string) => {
  const match = /^data:[^;]+;base64,(.+)$/i.exec(dataUrl);
  if (!match) throw new Error('Data URL invalido.');
  return Buffer.from(match[1], 'base64');
};

const nodeBottom = (node: CanvasNode) => node.y + Math.max(node.height, node.type === 'line' ? node.strokeWidth : 1);

const assertNoQrSafeZoneCollision = (documentModel: CanvasDocument, label: string) => {
  for (const page of documentModel.pages) {
    const qr = page.nodes.find((node): node is CanvasQrGroupNode => node.type === 'qrGroup');
    if (!qr) continue;
    const collidingNode = page.nodes.find(node => {
      if (node.id === qr.id || node.visible === false) return false;
      const right = node.x + node.width;
      const bottom = nodeBottom(node);
      return node.x < qr.metrics.safeZone.right
        && right > qr.metrics.safeZone.left
        && node.y < qr.metrics.safeZone.bottom
        && bottom > qr.metrics.safeZone.top;
    });
    assert(!collidingNode, `${label}: node invadiu safe zone do QR (${collidingNode?.id || ''}).`);
  }
};

const resumeForTemplate = (template: Style['template'], variant: 'demo' | 'dense' = 'demo'): ResumeData => ({
  personalInfo: {
    name: 'Marcos Mj Santos',
    jobTitle: variant === 'dense' ? 'Desenvolvedor Full Stack & Criador de Solucoes Digitais Escalaveis' : 'Desenvolvedor Full Stack & Criador de Solucoes',
    email: 'marcos@velcurriculo.com.br',
    phone: '(37) 9 8411-6034',
    whatsappPhone: '(37) 9 8411-6034',
    address: 'Nova Serrana, Romeu Duarte',
    age: '22',
    maritalStatus: 'Casado(a)',
    cnh: 'A+B',
    linkedin: 'https://linkedin.com/in/marcosmj',
    profilePicture: '/perfil.png',
  },
  summary: variant === 'dense'
    ? Array.from({ length: 92 }, (_, index) => `Resumo profissional ${index + 1}`).join(' ')
    : 'Desenvolvedor Full Stack. Transformo ideias em projetos que comunicam de verdade. Especialista no ecossistema React, TypeScript e arquitetura Serverless. Aos 22 anos, uno agilidade tecnica e visao de produto, com foco em criar experiencias de usuario fluidas, sistemas escalaveis e solucoes que geram valor real para o usuario final.',
  experiences: variant === 'dense'
    ? Array.from({ length: 5 }, (_, index) => ({
      id: `exp-${index}`,
      jobTitle: `Desenvolvedor Front-End ${index + 1}`,
      company: 'Tech Solutions',
      location: 'Divinopolis, MG',
      startDate: `Jan ${2020 + index}`,
      endDate: index === 0 ? 'Atual' : `Dez ${2021 + index}`,
      description: Array.from({ length: 32 }, (_, wordIndex) => `experiencia ${wordIndex + 1}`).join(' '),
    }))
    : [{
      id: 'exp-1',
      jobTitle: 'Fundador & Desenvolvedor Lead',
      company: 'Vel Curriculo',
      location: 'Nova Serrana, MG',
      startDate: 'Jan 2023',
      endDate: 'Atual',
      description: 'Fundador e desenvolvedor responsavel pela criacao da plataforma VelCurriculo. Atuo do inicio ao fim do projeto, cuidando da estrutura do sistema, integracoes externas e da experiencia do usuario.',
    }],
  education: [{
    id: 'edu-1',
    degree: 'Analise e Desenvolvimento de Sistemas',
    institution: 'Faculdade Tecnologica',
    startDate: '2020',
    endDate: '2024',
  }],
  courses: Array.from({ length: variant === 'dense' ? 12 : 4 }, (_, index) => ({
    id: `course-${index}`,
    name: `Curso complementar ${index + 1}`,
    institution: 'Instituicao',
    completionDate: String(2024 - index),
  })),
  languages: variant === 'dense'
    ? [{ id: 'lang-1', language: 'Portugues', proficiency: 'Fluente' }, { id: 'lang-2', language: 'Ingles', proficiency: 'Avançado' }]
    : [],
  skills: variant === 'dense'
    ? Array.from({ length: 20 }, (_, index) => `Competencia ${index + 1}`)
    : ['Comunicacao Efetiva', 'Atendimento Ao Cliente', 'Gestao De Tempo', 'Proatividade', 'Organizacao'],
  style: {
    template,
    color: template === 'template-minimalist' ? '#111827' : '#002E9E',
    showQRCode: true,
    showLinkedinQr: true,
  },
});

const startVite = async () => {
  const port = await getFreeTcpPort();
  const viteBin = resolve('node_modules', 'vite', 'bin', 'vite.js');
  const processHandle = spawn(process.execPath, [viteBin, '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: process.cwd(),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  processHandle.stdout?.on('data', chunk => { output += String(chunk); });
  processHandle.stderr?.on('data', chunk => { output += String(chunk); });
  try {
    await waitForHttp(`http://127.0.0.1:${port}/scripts/canva-docx-browser-renderer.html`, 20_000);
    return { processHandle, port };
  } catch (error) {
    processHandle.kill();
    throw new Error(`Nao foi possivel iniciar Vite para render Canva. ${output}\n${error instanceof Error ? error.message : String(error)}`);
  }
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

const getHarnessPage = async (cdpPort: number, timeoutMs: number) => {
  type CdpPage = { type?: string; url?: string; webSocketDebuggerUrl?: string };
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const pages = await getJson<CdpPage[]>(`http://127.0.0.1:${cdpPort}/json/list`, 5_000);
    const page = pages.find(item => (
      item.webSocketDebuggerUrl
      && item.type === 'page'
      && (item.url || '').includes('/scripts/canva-docx-browser-renderer.html')
    ));
    if (page?.webSocketDebuggerUrl) return page;
    await wait(250);
  }
  throw new Error('CDP nao retornou a pagina do harness Canva DOCX.');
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

const connectToBrowser = async (browserPath: string, outDir: string, vitePort: number): Promise<BrowserSession> => {
  const cdpPort = await getFreeTcpPort();
  const userDataDir = join(outDir, `edge-profile-${Date.now()}-${Math.round(Math.random() * 1_000_000)}`);
  const browser = spawn(browserPath, [
    '--headless=new',
    '--disable-gpu',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-dev-shm-usage',
    '--no-first-run',
    '--no-default-browser-check',
    '--remote-allow-origins=*',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${userDataDir}`,
    `http://127.0.0.1:${vitePort}/scripts/canva-docx-browser-renderer.html`,
  ], { stdio: 'ignore' });

  try {
    const page = await getHarnessPage(cdpPort, 20_000);
    if (!page.webSocketDebuggerUrl) throw new Error('CDP retornou pagina do harness sem WebSocket.');
    const socket = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener('open', () => resolve(), { once: true });
      socket.addEventListener('error', () => reject(new Error('Falha ao conectar no CDP.')), { once: true });
    });
    const cdp = new CdpClient(socket);
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable').catch(() => undefined);
    const handshakeStartedAt = Date.now();
    let stableReadyChecks = 0;
    while (Date.now() - handshakeStartedAt < 35_000 && stableReadyChecks < 3) {
      try {
        const state = await cdp.evaluate(`JSON.stringify({
          href: window.location.href,
          readyState: document.readyState,
          bodyReady: document.body?.dataset.ready === 'true',
          hasRenderer: typeof window.__startCanvaDocxCase === 'function'
            && typeof window.__getCanvaDocxJob === 'function'
            && typeof window.__getCanvaDocxDocument === 'function'
            && typeof window.__readCanvaDocxPage === 'function',
        })`, 2_000);
        const parsedState = JSON.parse(String(state || '{}'));
        stableReadyChecks = parsedState.readyState === 'complete'
          && parsedState.bodyReady
          && parsedState.hasRenderer
          && String(parsedState.href || '').includes('/scripts/canva-docx-browser-renderer.html')
          ? stableReadyChecks + 1
          : 0;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/context.*destroyed/i.test(message)) throw error;
        stableReadyChecks = 0;
      }
      if (stableReadyChecks < 3) await wait(250);
    }
    if (stableReadyChecks < 3) {
      const locationHref = await cdp.evaluate('window.location.href', 5_000).catch(() => 'desconhecido');
      throw new Error(`Harness Canva DOCX nao carregou no browser (${locationHref}).`);
    }
    return {
      browser,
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

const renderCanvaCase = async (cdp: CdpClient, resume: ResumeData): Promise<BrowserRenderResult> => {
  const payload = JSON.stringify({ resume, pixelRatio: 2 });
  const jobId = await cdp.evaluate(`window.__startCanvaDocxCase(${payload})`, 10_000) as string;
  const startedAt = Date.now();
  let job: {
    id?: string;
    status?: string;
    step?: string;
    error?: string | null;
    documentPages?: number;
    fullPages?: number;
    backgroundPages?: number;
  } | null = null;

  while (Date.now() - startedAt < 240_000) {
    const serializedJob = await cdp.evaluate(`JSON.stringify(window.__getCanvaDocxJob(${JSON.stringify(jobId)}))`, 10_000);
    job = JSON.parse(String(serializedJob || '{}'));
    if (job?.status === 'done') break;
    if (job?.status === 'error' || job?.status === 'missing') {
      throw new Error(`Canva browser render falhou em ${job.step || 'unknown'}: ${job.error || 'erro desconhecido'}`);
    }
    await wait(500);
  }

  if (job?.status !== 'done') {
    throw new Error(`Timeout aguardando render Canva DOCX (${job?.step || 'sem status'}).`);
  }

  console.log(`Canva render pronto: ${JSON.stringify(job)}`);
  const serializedDocument = await cdp.evaluate(`JSON.stringify(window.__getCanvaDocxDocument(${JSON.stringify(jobId)}))`, 30_000);
  const { documentModel, diagnostics } = JSON.parse(String(serializedDocument || '{}')) as Pick<BrowserRenderResult, 'documentModel' | 'diagnostics'>;
  const fullPages = await Promise.all(Array.from({ length: job.fullPages || 0 }, async (_, pageIndex) => {
    const page = await cdp.evaluate(`JSON.stringify(window.__readCanvaDocxPage(${JSON.stringify(jobId)}, 'full', ${pageIndex}))`, 30_000);
    return JSON.parse(String(page || '{}')) as BrowserRenderResult['fullPages'][number];
  }));
  const backgroundPages = await Promise.all(Array.from({ length: job.backgroundPages || 0 }, async (_, pageIndex) => {
    const page = await cdp.evaluate(`JSON.stringify(window.__readCanvaDocxPage(${JSON.stringify(jobId)}, 'background', ${pageIndex}))`, 30_000);
    return JSON.parse(String(page || '{}')) as BrowserRenderResult['backgroundPages'][number];
  }));

  return {
    documentModel,
    diagnostics,
    fullPages,
    backgroundPages,
  };
};

const renderDocxWithWord = (docxPath: string, outDir: string, suffix: string) => {
  const pdfPath = join(outDir, `${suffix}-word.pdf`);
  const command = `
$ErrorActionPreference = 'Stop'
$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0
$doc = $null
try {
  $doc = $word.Documents.Open('${escapePs(docxPath)}', $false, $true)
  $doc.ExportAsFixedFormat('${escapePs(pdfPath)}', 17)
} finally {
  if ($doc -ne $null) { $doc.Close($false) | Out-Null }
  $word.Quit() | Out-Null
}
`;
  const result = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command], {
    encoding: 'utf8',
    shell: false,
    timeout: 90_000,
  });
  if (result.status !== 0 || !existsSync(pdfPath)) {
    throw new Error(`Word render falhou: ${result.stderr || result.stdout || 'PDF nao gerado.'}`);
  }
  return pdfPath;
};

const renderDocxWithLibreOffice = (soffice: string, docxPath: string, outDir: string) => {
  // An already-open user instance can return before conversion completes. Keep
  // this test's profile separate from interactive documents and other test runs.
  const profileUrl = pathToFileURL(join(outDir, 'libreoffice-profile')).href;
  const result = spawnSync(soffice, [`-env:UserInstallation=${profileUrl}`, '--headless', '--convert-to', 'pdf', '--outdir', outDir, docxPath], {
    encoding: 'utf8',
    shell: false,
    timeout: 90_000,
  });
  const pdfPath = docxPath.replace(/\.docx$/i, '.pdf');
  if (result.status !== 0 || !existsSync(pdfPath)) {
    throw new Error(`LibreOffice render falhou: ${result.stderr || result.stdout || 'PDF nao gerado.'}`);
  }
  return pdfPath;
};

const rasterPdf = (pdftoppm: string, pdfPath: string, prefix: string) => {
  const result = spawnSync(pdftoppm, ['-png', '-r', String(TARGET_RENDER_DPI), pdfPath, prefix], {
    encoding: 'utf8',
    shell: false,
    timeout: 90_000,
  });
  const outputDir = dirname(prefix);
  const outputBase = basename(prefix);
  const pngPaths = existsSync(outputDir)
    ? Array.from({ length: 100 }, (_, index) => join(outputDir, `${outputBase}-${index + 1}.png`)).filter(existsSync)
    : [];
  if (result.status !== 0 || !pngPaths.length) {
    throw new Error(`Raster PDF falhou: ${result.stderr || result.stdout || 'PNG nao gerado.'}`);
  }
  return pngPaths;
};

type Janela = { x: number; y: number; width: number; height: number };

const PAGINA_LARGURA_PX = 1588;
const PAGINA_ALTURA_PX = 2246;
/** A referencia sai do browser em A4 @2x; o modelo do motor esta em px de A4 @1x. */
const ESCALA_PAGINA = 2;

/**
 * Luminancia, e nao "cada canal abaixo de um limite". O predicado antigo era
 * `r<110 && g<120 && b<140`, que exclui a cor da marca `#002E9E` (b=158): em todo caso
 * template-modern a janela do header comparava 0 contra 0 e passava vacuamente.
 */
const ehEscuro = (buffer: Buffer, offset: number) => (
  0.299 * buffer[offset] + 0.587 * buffer[offset + 1] + 0.114 * buffer[offset + 2] < 160
);

const densidadeEscura = (buffer: Buffer, janela: Janela) => {
  let total = 0;
  let escuros = 0;
  for (let py = janela.y; py < janela.y + janela.height; py++) {
    for (let px = janela.x; px < janela.x + janela.width; px++) {
      total++;
      if (ehEscuro(buffer, (py * PAGINA_LARGURA_PX + px) * 4)) escuros++;
    }
  }
  return total ? escuros / total : 0;
};

/** Distancia relativa entre duas densidades, para tolerancia proporcional ao que existe. */
const divergenciaRelativa = (a: number, b: number) => {
  const maior = Math.max(a, b);
  if (maior <= 0) return 0;
  return Math.abs(a - b) / maior;
};

const BORDA_DIREITA_TOLERANCIA_PX = 12;
const BORDA_DIREITA_MINIMO_DE_LINHAS = 5;
// Medido: 14 das 16 comparacoes rendem borda (a pagina 3 do modern-dense nao tem bloco
// justificado). Abaixo de 12 alguma coisa parou de ser medida e a guarda esta encolhendo.
const BORDA_DIREITA_COMPARACOES_MINIMAS = 12;

/*
 * CALIBRACAO — medida em 16/ago/2026 rodando a suite inteira duas vezes: uma com o DOCX
 * correto e outra com o defeito (w:jc="both") reintroduzido de proposito. Os numeros abaixo
 * sao os extremos observados nesses dois baselines, nao chutes.
 *
 * BORDA DIREITA — o detector de justificacao. Excesso do render sobre a referencia Canva:
 *     limpo   : 0,000 nas 14 comparacoes medidas (o Konva nunca justifica)
 *     defeito : +0,600 a +0,938 nas mesmas 14
 *   Separacao total, sem sobreposicao. O limiar fica no meio, com folga dos dois lados.
 *
 * MEAN DIFF — NAO detecta justificacao, e nao adianta apertar para tentar. Medido:
 *     limpo   : 5,30 a 18,90
 *     defeito : 5,52 a 19,61
 *   Os intervalos praticamente coincidem; a pagina MAIS defeituosa (5,52) pontua abaixo de
 *   quase todo caso limpo, porque a metrica e MAE por canal sobre a pagina inteira e a
 *   cobertura de tinta de um curriculo e de 5 a 8%. O `42` anterior era pior que folgado:
 *   com essa cobertura o teto fisico da metrica fica perto de 41, entao ele era inalcancavel
 *   por construcao. Aqui ele vira o que de fato consegue ser: rede contra catastrofe
 *   (pagina em branco, fundo perdido, fonte nao embutida), nao guarda de layout.
 *
 * DENSIDADE — tolerancia POR JANELA, porque o piso de ruido entre elas difere ~20x. Maximos
 * medidos no baseline limpo: corpo 23,59%, header 28,11%, QR 1,30%. Uma constante unica
 * frouxa o bastante para o header tornaria a janela do QR inutil — que e a mesma falha de
 * conceito do `42`. O corpo e o header comparam texto rasterizado por motores diferentes
 * (Konva vs Word), com antialiasing proprio; o cartao de QR e geometria chapada e casa
 * quase exato.
 */
const MEAN_DIFF_MAXIMO = 26;
const DENSIDADE_CORPO_DIVERGENCIA_MAXIMA = 0.35;
const DENSIDADE_HEADER_DIVERGENCIA_MAXIMA = 0.42;
const DENSIDADE_QR_DIVERGENCIA_MAXIMA = 0.06;
const BORDA_DIREITA_EXCESSO_MAXIMO = 0.25;
/*
 * Escala de fonte, calibrada nos dois estados reais:
 *   fontSizeScale=0,9 (antigo) -> razao 0,904, ou seja desvio de 0,096
 *   fontSizeScale=1   (atual)  -> razao de 0,998 a 1,025 nas 14 comparacoes, desvio max 0,025
 * O limiar fica entre os dois: ~2x de folga sobre o pior caso bom e ~2x abaixo do defeito.
 * Um 0,03 aqui passaria a apenas 0,005 do pior caso legitimo — apertado demais para
 * sobreviver a troca de versao de fonte ou de rasterizador.
 */
const RAZAO_DE_FONTE_TOLERANCIA = 0.05;

/**
 * Largura pintada de cada faixa de linha (extremo esquerdo ao direito).
 *
 * Como o motor pre-quebra as linhas, as MESMAS palavras caem na mesma linha nos dois
 * renders — entao a razao entre as larguras mede diretamente a escala de fonte efetiva do
 * Word contra a referencia Konva. E a guarda do `fontSizeScale`: havia um 0,9 sem
 * justificativa que fazia o DOCX sair com texto 10% menor que o PDF do mesmo curriculo, e
 * nada na suite percebia.
 */
const largurasDeLinha = (buffer: Buffer, janela: Janela) => {
  const larguras: number[] = [];
  let esq = Number.POSITIVE_INFINITY;
  let dir = -1;
  let temFaixa = false;
  for (let py = janela.y; py < janela.y + janela.height; py++) {
    let linhaEsq = Number.POSITIVE_INFINITY;
    let linhaDir = -1;
    for (let px = janela.x; px < janela.x + janela.width; px++) {
      if (ehEscuro(buffer, (py * PAGINA_LARGURA_PX + px) * 4)) {
        if (px < linhaEsq) linhaEsq = px;
        linhaDir = px;
      }
    }
    if (linhaDir >= 0) {
      esq = Math.min(esq, linhaEsq);
      dir = Math.max(dir, linhaDir);
      temFaixa = true;
    } else if (temFaixa) {
      larguras.push(dir - esq);
      esq = Number.POSITIVE_INFINITY;
      dir = -1;
      temFaixa = false;
    }
  }
  if (temFaixa) larguras.push(dir - esq);
  return larguras;
};

/** Coluna mais a direita com tinta, por faixa de linha de texto, dentro da janela. */
const bordasDireitasPorLinha = (buffer: Buffer, janela: Janela) => {
  const bordas: number[] = [];
  let bordaDaFaixa = -1;
  for (let py = janela.y; py < janela.y + janela.height; py++) {
    let maiorX = -1;
    for (let px = janela.x + janela.width - 1; px >= janela.x; px--) {
      if (ehEscuro(buffer, (py * PAGINA_LARGURA_PX + px) * 4)) { maiorX = px; break; }
    }
    if (maiorX >= 0) {
      bordaDaFaixa = Math.max(bordaDaFaixa, maiorX);
    } else if (bordaDaFaixa >= 0) {
      bordas.push(bordaDaFaixa);
      bordaDaFaixa = -1;
    }
  }
  if (bordaDaFaixa >= 0) bordas.push(bordaDaFaixa);
  return bordas;
};

/**
 * Fracao das linhas cuja borda direita encosta na borda direita do bloco, medida DENTRO
 * dos blocos justificados (resumo e descricoes), nao na janela do corpo inteiro.
 *
 * E o detector direto de justificacao: justificado termina quase toda linha na mesma
 * coluna, ragged nao. Como e geometria — nao contagem — sobrevive a diferenca de hinting
 * entre o Konva e o Word. As metricas antigas eram contagens de pixel escuro, que por
 * construcao sao invariantes a deslocamento horizontal: justificar move tinta para a
 * direita sem mudar quanta tinta existe, e por isso passavam sem ver o defeito.
 *
 * Medir na janela do corpo inteiro dilui o sinal com titulos, datas e bullets, que nunca
 * sao justificados: no baseline o caso minimalist separava por apenas 0,036. Restrito aos
 * blocos justificados, o bloco justificado alinha quase toda linha e a separacao fica
 * grande em todos os casos.
 *
 * Devolve null quando nao ha linhas suficientes para a estatistica significar algo.
 */
const fracaoAlinhadaADireita = (buffer: Buffer, janelas: Janela[]) => {
  let alinhadas = 0;
  let total = 0;
  for (const janela of janelas) {
    // A borda de referencia vem do MODELO (direita da textbox), nao de max(...bordas) nos
    // proprios dados: com os dados, um bloco de 2 linhas tem por construcao 1 linha "na
    // borda", o que inflava a fracao a 0,90 em texto ragged. E o modelo e justamente o
    // alvo do w:jc="both": o Word justificado estica a linha ate a largura da textbox,
    // enquanto o ragged fica aquem.
    const bordaDoBloco = janela.x + janela.width - BORDA_DIREITA_TOLERANCIA_PX;
    for (const borda of bordasDireitasPorLinha(buffer, janela)) {
      total += 1;
      if (borda >= bordaDoBloco) alinhadas += 1;
    }
  }
  // O minimo vale para o AGREGADO da pagina, nao por bloco: resumo e descricoes tem 2-4
  // linhas cada, e exigir o minimo de cada um zerava a metrica em 3 dos 5 casos da suite.
  if (total < BORDA_DIREITA_MINIMO_DE_LINHAS) return null;
  return { fracao: alinhadas / total, linhas: total };
};

/** Nos de texto da pagina, com coordenadas absolutas (grupos achatados). */
const textosDaPagina = (nodes: CanvasNode[], offsetX = 0, offsetY = 0): Array<{ node: CanvasTextNode; x: number; y: number }> => (
  nodes.flatMap(node => {
    if (node.visible === false) return [];
    const x = offsetX + node.x;
    const y = offsetY + node.y;
    if (node.type === 'text') return [{ node, x, y }];
    if (node.type === 'group') return textosDaPagina(node.children, x, y);
    return [];
  })
);

/**
 * Janelas dos blocos justificados da pagina, derivadas do modelo — os mesmos nos que o
 * DOCX marca com w:jc. Deriva da producao em vez de hardcodar retangulo, igual a janela
 * do QR: se o layout mudar, a janela acompanha.
 */
const janelasJustificadas = (documentModel: CanvasDocument, pageIndex: number): Janela[] => {
  const page = documentModel.pages[pageIndex];
  if (!page) return [];
  return textosDaPagina(page.nodes)
    .filter(({ node }) => node.align === 'justify')
    .map(({ node, x, y }) => {
      const jx = Math.max(0, Math.round(x * ESCALA_PAGINA));
      const jy = Math.max(0, Math.round(y * ESCALA_PAGINA));
      return {
        x: jx,
        y: jy,
        width: Math.min(PAGINA_LARGURA_PX - jx, Math.round(node.width * ESCALA_PAGINA)),
        height: Math.min(PAGINA_ALTURA_PX - jy, Math.round(node.height * ESCALA_PAGINA)),
      };
    })
    .filter(janela => janela.width > 0 && janela.height > 0);
};

/**
 * Janela do cartao de QR da pagina, derivada do proprio modelo — a geometria vem do spec do
 * template e do numero de QRs, entao hardcodar um retangulo daria falso verde no dia que o
 * cartao mudasse de tamanho. Antes nenhuma janela cobria essa regiao: as duas existentes
 * paravam em y=1040, deixando os 54% de baixo da pagina sem verificacao regional.
 */
const janelaDoQr = (documentModel: CanvasDocument, pageIndex: number): Janela | null => {
  const page = documentModel.pages[pageIndex];
  const qr = page?.nodes.find((node): node is CanvasQrGroupNode => node.type === 'qrGroup');
  if (!qr) return null;
  const x = Math.max(0, Math.round(qr.x * ESCALA_PAGINA));
  const y = Math.max(0, Math.round(qr.y * ESCALA_PAGINA));
  return {
    x,
    y,
    width: Math.min(PAGINA_LARGURA_PX - x, Math.round(qr.width * ESCALA_PAGINA)),
    height: Math.min(PAGINA_ALTURA_PX - y, Math.round(qr.height * ESCALA_PAGINA)),
  };
};

const compareImages = async (
  referencePath: string,
  actualPath: string,
  label: string,
  janelaQr: Janela | null,
  janelasDeTextoJustificado: Janela[],
  pillWindows: Array<Janela & { id: string; fontSize: number }>,
  continuationBody?: Janela,
) => {
  const { default: sharp } = await import('sharp');
  const reference = sharp(referencePath).ensureAlpha();
  const referenceMeta = await reference.metadata();
  assert(
    referenceMeta.width === PAGINA_LARGURA_PX && referenceMeta.height === PAGINA_ALTURA_PX,
    `${label}: referencia precisa estar em A4 2x.`,
  );
  // Antes havia um resize(fit:'fill') aqui, que borrava borda de glifo (baixando o MAE) e
  // normalizava em silencio qualquer divergencia de tamanho de pagina. Os tres renders
  // (Konva, Word, LibreOffice) saem em 1588x2246 por construcao — TARGET_RENDER_DPI=192
  // sobre A4 —, entao divergir de tamanho e defeito, nao detalhe a acomodar.
  const actual = sharp(actualPath).ensureAlpha();
  const actualMeta = await actual.metadata();
  assert(
    actualMeta.width === PAGINA_LARGURA_PX && actualMeta.height === PAGINA_ALTURA_PX,
    `${label}: render saiu em ${actualMeta.width}x${actualMeta.height} em vez de ${PAGINA_LARGURA_PX}x${PAGINA_ALTURA_PX}.`,
  );
  const refRaw = await reference.raw().toBuffer();
  const actualRaw = await actual.raw().toBuffer();
  const pillInk = (buffer: Buffer, box: Janela) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, count = 0;
    for (let y = box.y; y < box.y + box.height; y++) {
      for (let x = box.x; x < box.x + box.width; x++) {
        const i = (y * PAGINA_LARGURA_PX + x) * 4;
        if (Math.max(buffer[i], buffer[i + 1], buffer[i + 2]) >= 120) continue;
        count++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
    }
    return count ? { x: (x0 + x1) / 2, y: (y0 + y1) / 2, width: x1 - x0 } : null;
  };
  for (const box of pillWindows) {
    const a = pillInk(actualRaw, box), b = pillInk(refRaw, box);
    assert(a && b, `${label}/${box.id}: missing skill text.`);
    assert(Math.abs(a!.y - b!.y) <= 2, `${label}/${box.id}: pill text shifted vertically by ${Math.abs(a!.y - b!.y)} px.`);
    // Word stores sizes in integer half-points: 13px becomes 10pt (13.33px).
    // Allow only that unavoidable quantization plus rasterizer edge differences.
    const widthTolerance = Math.abs(Math.round(box.fontSize * 1.5) / (box.fontSize * 1.5) - 1) * b!.width + 3;
    assert(Math.abs(a!.x - b!.x) <= 3 && Math.abs(a!.width - b!.width) <= widthTolerance,
      `${label}/${box.id}: pill text shifted or changed width (${JSON.stringify({ actual: a, reference: b, widthTolerance })}).`);
  }
  let diff = 0;
  for (let index = 0; index < refRaw.length; index += 4) {
    diff += Math.abs(refRaw[index] - actualRaw[index]);
    diff += Math.abs(refRaw[index + 1] - actualRaw[index + 1]);
    diff += Math.abs(refRaw[index + 2] - actualRaw[index + 2]);
  }
  const meanDiff = diff / ((refRaw.length / 4) * 3);

  const janelaCorpo: Janela = continuationBody ?? { x: 80, y: 420, width: 1300, height: 620 };
  const janelaHeader: Janela = { x: 80, y: 80, width: 1200, height: 260 };

  const bodyRef = densidadeEscura(refRaw, janelaCorpo);
  const bodyActual = densidadeEscura(actualRaw, janelaCorpo);
  const headerRef = densidadeEscura(refRaw, janelaHeader);
  const headerActual = densidadeEscura(actualRaw, janelaHeader);
  // Escala de fonte efetiva: mediana da razao de largura por linha, so em linhas com corpo
  // (abaixo de 100px sao restos e o ruido domina a razao).
  const razoesDeLargura: number[] = [];
  for (const janela of janelasDeTextoJustificado) {
    const larguraRef = largurasDeLinha(refRaw, janela);
    const larguraActual = largurasDeLinha(actualRaw, janela);
    for (let i = 0; i < Math.min(larguraRef.length, larguraActual.length); i += 1) {
      if (larguraRef[i] >= 100) razoesDeLargura.push(larguraActual[i] / larguraRef[i]);
    }
  }
  const razaoDeFonte = razoesDeLargura.length
    ? [...razoesDeLargura].sort((a, b) => a - b)[Math.floor(razoesDeLargura.length / 2)]
    : null;

  const medidaRef = fracaoAlinhadaADireita(refRaw, janelasDeTextoJustificado);
  const medidaActual = fracaoAlinhadaADireita(actualRaw, janelasDeTextoJustificado);
  const bordaRef = medidaRef?.fracao ?? null;
  const bordaActual = medidaActual?.fracao ?? null;
  const qrRef = janelaQr ? densidadeEscura(refRaw, janelaQr) : null;
  const qrActual = janelaQr ? densidadeEscura(actualRaw, janelaQr) : null;

  assert(meanDiff < MEAN_DIFF_MAXIMO, `${label}: diferenca media alta contra Canva PNG (${meanDiff.toFixed(2)} >= ${MEAN_DIFF_MAXIMO}).`);
  assert(
    divergenciaRelativa(bodyRef, bodyActual) < DENSIDADE_CORPO_DIVERGENCIA_MAXIMA,
    `${label}: densidade de texto do corpo divergiu (${bodyRef.toFixed(4)} / ${bodyActual.toFixed(4)}).`,
  );
  assert(
    divergenciaRelativa(headerRef, headerActual) < DENSIDADE_HEADER_DIVERGENCIA_MAXIMA,
    `${label}: densidade de texto do topo da pagina divergiu (${headerRef.toFixed(4)} / ${headerActual.toFixed(4)}).`,
  );
  assert(headerRef > 0, `${label}: janela do header nao viu tinta na referencia — a comparacao seria vacua.`);
  assert(bodyRef > 0, `${label}: janela do corpo nao viu tinta na referencia — a comparacao seria vacua.`);
  // Se um lado mediu e o outro nao, a comparacao sairia calada. Isso so acontece se os
  // dois renders discordarem na propria contagem de linhas, que ja e defeito.
  assert(
    (medidaRef === null) === (medidaActual === null),
    `${label}: a borda direita mediu so um dos lados (referencia ${medidaRef?.linhas ?? 0} linhas, render ${medidaActual?.linhas ?? 0}).`,
  );
  if (bordaRef !== null && bordaActual !== null) {
    // Direcional, e nao |ref - actual|. A referencia Konva tem borda naturalmente mais
    // cheia que o Word ragged, entao a diferenca absoluta mede divergencia de motor: no
    // baseline ela ficou MAIOR no caso limpo (0,203) do que no defeituoso (0,105), ou seja,
    // reprovaria o certo e aprovaria o errado. Justificar so faz o render ganhar linhas
    // alinhadas a direita, entao o que acusa o defeito e o excesso do actual sobre a
    // referencia.
    assert(
      bordaActual - bordaRef < BORDA_DIREITA_EXCESSO_MAXIMO,
      `${label}: o render alinhou ${(bordaActual * 100).toFixed(0)}% das linhas a direita contra ${(bordaRef * 100).toFixed(0)}% da referencia Canva — sinal de que ele justifica o texto e a referencia nao.`,
    );
  }
  if (razaoDeFonte !== null) {
    assert(
      Math.abs(razaoDeFonte - 1) < RAZAO_DE_FONTE_TOLERANCIA,
      `${label}: o texto do render saiu a ${razaoDeFonte.toFixed(3)}x da largura da referencia Canva — a escala de fonte do DOCX divergiu (fontSizeScale).`,
    );
  }
  if (qrRef !== null && qrActual !== null) {
    assert(qrRef > 0, `${label}: janela do cartao de QR nao viu tinta na referencia.`);
    assert(
      divergenciaRelativa(qrRef, qrActual) < DENSIDADE_QR_DIVERGENCIA_MAXIMA,
      `${label}: densidade do cartao de QR divergiu (${qrRef.toFixed(4)} / ${qrActual.toFixed(4)}).`,
    );
  }
  return {
    meanDiff, bodyRef, bodyActual, headerRef, headerActual,
    bordaRef, bordaActual, linhasMedidas: medidaRef?.linhas ?? 0, razaoDeFonte, qrRef, qrActual,
  };
};

const outRoot = resolve('artifacts', 'docx-visual-smoke');
const outDir = join(outRoot, `run-${Date.now()}`);
mkdirSync(outDir, { recursive: true });

const soffice = findSoffice();
const word = findWord();
const browserPath = findBrowser();
const pdftoppm = findPdftoppm();

// Ferramenta ausente era `exit(0)`: a suite dava verde sem comparar um pixel sequer, e foi
// assim que o DOCX justificado passou despercebido. Agora falta de ferramenta e falha. Quem
// realmente nao tem o ambiente precisa declarar isso, em vez de receber verde de graca.
const permiteSkip = process.env.DOCX_VISUAL_ALLOW_SKIP === '1';
// A anotacao `never` fica na DECLARACAO, e nao so no corpo: para narrowing por chamada que
// nunca retorna, o TypeScript exige o tipo explicito na variavel. Sem isso `browserPath` e
// `pdftoppm` seguem `string | null` la embaixo, mesmo depois da checagem.
const semFerramenta: (mensagem: string) => never = (mensagem: string) => {
  if (!permiteSkip) {
    throw new Error(`${mensagem} Instale a ferramenta ou rode com DOCX_VISUAL_ALLOW_SKIP=1 para pular conscientemente.`);
  }
  console.log(`Canva DOCX visual smoke pulado (DOCX_VISUAL_ALLOW_SKIP=1): ${mensagem}`);
  process.exit(0);
};

if (!browserPath) semFerramenta('Chromium/Edge nao encontrado.');
if (!pdftoppm) semFerramenta('pdftoppm/poppler nao encontrado.');
// O Word e o unico render que representa o que o usuario abre. O LibreOffice sozinho nao
// substitui: ele tem seu proprio motor de justificacao e quebra de linha.
if (!word) semFerramenta('Microsoft Word nao encontrado.');
if (!soffice) semFerramenta('LibreOffice nao encontrado.');

const fontAssets = loadDocxTestFontAssets();
const serverExport = process.argv.includes('--server');
const cases: Array<{ label: string; resume: ResumeData }> = [
  { label: 'modern-demo', resume: resumeForTemplate('template-modern') },
  { label: 'classic-demo', resume: resumeForTemplate('template-classic') },
  { label: 'minimalist-demo', resume: resumeForTemplate('template-minimalist') },
  { label: 'modern-dense', resume: resumeForTemplate('template-modern', 'dense') },
  // Os demais casos cabem em uma pagina, entao o Word real nunca via uma virada. Este e o caso
  // que o usuario reportou: o cartao de QR fica na pagina 1 e a descricao continua na 2, onde
  // ela precisa voltar a largura cheia.
  { label: 'modern-qr-multipagina', resume: PERFIS.find(perfil => perfil.slug === '05-bullets-multipagina')!.resume },
];
const reportedSkills = structuredClone(cases[0].resume);
reportedSkills.skills = ['Pacote Office (Word, Excel, PowerPoint, Outlook)', 'Organização', 'Gestão De Tempo', "Wilcom's Embroiderystudio", 'Corel Drwan', 'Photoshop'];
cases.push({ label: 'modern-reported-skills', resume: reportedSkills });
const multilineSkills = structuredClone(reportedSkills);
multilineSkills.skills = ['Organização, comunicação e atendimento ao cliente com planejamento de atividades e acompanhamento de equipes de trabalho '.repeat(3), ...reportedSkills.skills];
cases.push({ label: 'modern-multiline-skills', resume: multilineSkills });
for (const template of ['template-modern', 'template-classic', 'template-minimalist'] as const) {
  const resume = structuredClone(PERFIS[0].resume);
  resume.style.template = template;
  resume.style.fitToOnePage = true;
  resume.personalInfo.profilePicture = '/perfil.png';
  resume.experiences = Array.from({ length: template === 'template-minimalist' ? 5 : 4 }, (_, i) => ({ ...resume.experiences[0], id: `fit-${i}` }));
  cases.push({ label: `${template}-fit`, resume });
  const manual = structuredClone(resume);
  delete manual.style.fitToOnePage;
  manual.style.fontScale = .95;
  manual.style.spacingScale = .85;
  cases.push({ label: `${template}-manual`, resume: manual });
}

let vite: ChildProcess | null = null;
const rendered: string[] = [];
// Vivacidade das metricas regionais: uma metrica que devolve null em todo caso passaria
// por verde sem ter olhado nada — foi assim que a assercao do header ficou 0 vs 0 por
// causa de um predicado de cor que excluia a cor da marca.
let comparacoesComBordaMedida = 0;
let comparacoesComQrMedido = 0;
let pillComparisons = 0;

try {
  console.log(`DOCX visual artifacts: ${outDir}`);
  const viteSession = await startVite();
  vite = viteSession.processHandle;
  console.log(`Vite pronto para harness DOCX na porta ${viteSession.port}.`);

  for (const item of cases) {
    console.log(`Renderizando Canva: ${item.label}`);
    const browserSession = await connectToBrowser(browserPath, outDir, viteSession.port);
    console.log(`Browser conectado ao harness DOCX: ${item.label}`);
    let browserResult: BrowserRenderResult;
    try {
      browserResult = await renderCanvaCase(browserSession.cdp, item.resume);
    } finally {
      browserSession.close();
    }
    assert(browserResult.fullPages.length === browserResult.documentModel.pages.length, `${item.label}: paginas Canva divergentes.`);
    assert(browserResult.backgroundPages.length === browserResult.documentModel.pages.length, `${item.label}: fundos Canva divergentes.`);
    assert(browserResult.diagnostics.overflowNodeIds.length === 0, `${item.label}: CanvasDocument com overflow.`);
    assertNoQrSafeZoneCollision(browserResult.documentModel, item.label);
    if (item.label === 'modern-qr-multipagina') {
      assert(browserResult.documentModel.pages.length > 1, `${item.label}: o caso precisa virar de pagina, senao o Word volta a so ver documentos de uma folha.`);
    }

    const docxBlob = serverExport ? null : createCanvaDocxBlob(
      browserResult.documentModel,
      browserResult.backgroundPages.map(page => page.dataUrl),
      { fontAssets },
    );
    const docxPath = join(outDir, `${item.label}.docx`);
    const referencePaths = browserResult.fullPages.map((_, pageIndex) => join(outDir, `${item.label}-canva-${pageIndex + 1}.png`));
    const serverDocx = serverExport ? (await renderCanvaFiles(item.resume, { formats: ['docx'] })).files.find(file => file.format === 'docx')! : null;
    writeFileSync(docxPath, serverDocx ? serverDocx.bytes : new Uint8Array(await docxBlob!.arrayBuffer()));
    browserResult.fullPages.forEach((page, pageIndex) => {
      writeFileSync(referencePaths[pageIndex], dataUrlToBytes(page.dataUrl));
    });
    console.log(`DOCX gerado: ${item.label}`);

    const renderers: Array<{ name: string; pdfPath: string }> = [];
    if (word) {
      console.log(`Renderizando Word: ${item.label}`);
      renderers.push({ name: 'word', pdfPath: renderDocxWithWord(docxPath, outDir, item.label) });
    }
    if (soffice) {
      console.log(`Renderizando LibreOffice: ${item.label}`);
      renderers.push({ name: 'libreoffice', pdfPath: renderDocxWithLibreOffice(soffice, docxPath, outDir) });
    }

    for (const renderer of renderers) {
      console.log(`Rasterizando ${renderer.name}: ${item.label}`);
      const pdfSize = statSync(renderer.pdfPath).size;
      assert(pdfSize > MIN_RENDERED_PDF_BYTES, `${item.label}/${renderer.name}: PDF pequeno demais (${pdfSize}).`);
      const pngPaths = rasterPdf(pdftoppm, renderer.pdfPath, join(outDir, `${item.label}-${renderer.name}`));
      assert(pngPaths.length === referencePaths.length, `${item.label}/${renderer.name}: quantidade de paginas renderizadas divergiu (${pngPaths.length}/${referencePaths.length}).`);
      for (const [pageIndex, pngPath] of pngPaths.entries()) {
        console.log(`Comparando ${renderer.name}: ${item.label} pagina ${pageIndex + 1}`);
        const rotulo = `${item.label}/${renderer.name}/p${pageIndex + 1}`;
        const pillWindows = textosDaPagina(browserResult.documentModel.pages[pageIndex].nodes)
          .filter(({ node }) => node.id.startsWith('skills-pill-text-'))
          .map(({ node, x, y }) => ({ id: node.id, fontSize: node.fontSize, x: Math.floor(x * ESCALA_PAGINA), y: Math.floor(y * ESCALA_PAGINA), width: Math.ceil(node.width * ESCALA_PAGINA), height: Math.ceil(node.height * ESCALA_PAGINA) }));
        // Continuação curta pode terminar antes de y=420. Mede a união dos textos
        // reais da referência, sem relaxar as tolerâncias nem aceitar comparação vazia.
        const textBoxes = textosDaPagina(browserResult.documentModel.pages[pageIndex].nodes).filter(({node}) => node.text.trim());
        const top = Math.max(0, Math.floor(Math.min(...textBoxes.map(b => b.y)) * ESCALA_PAGINA) - 4);
        const bottom = Math.min(PAGINA_ALTURA_PX, Math.ceil(Math.max(...textBoxes.map(b => b.y + b.node.height)) * ESCALA_PAGINA) + 4);
        const continuationBody = pageIndex > 0 ? {x:0,y:top,width:PAGINA_LARGURA_PX,height:bottom-top} : undefined;
        const comparison = await compareImages(
          referencePaths[pageIndex],
          pngPath,
          rotulo,
          janelaDoQr(browserResult.documentModel, pageIndex),
          janelasJustificadas(browserResult.documentModel, pageIndex),
          pillWindows,
          continuationBody,
        );
        pillComparisons += pillWindows.length;
        rendered.push(
          `${rotulo}: ${pngPath} meanDiff=${comparison.meanDiff.toFixed(2)}`
          + ` corpo=${comparison.bodyRef.toFixed(4)}/${comparison.bodyActual.toFixed(4)}`
          + ` header=${comparison.headerRef.toFixed(4)}/${comparison.headerActual.toFixed(4)}`
          + ` borda=${comparison.bordaRef?.toFixed(3) ?? "-"}/${comparison.bordaActual?.toFixed(3) ?? "-"}(${comparison.linhasMedidas}l) fonte=${comparison.razaoDeFonte?.toFixed(3) ?? "-"}`
          + ` qr=${comparison.qrRef?.toFixed(4) ?? '-'}/${comparison.qrActual?.toFixed(4) ?? '-'}`,
        );
        if (comparison.bordaRef !== null) comparacoesComBordaMedida += 1;
        if (comparison.qrRef !== null) comparacoesComQrMedido += 1;
      }
    }
  }
} finally {
  vite?.kill();
}

assert(comparacoesComBordaMedida >= BORDA_DIREITA_COMPARACOES_MINIMAS, `A metrica de borda direita so mediu ${comparacoesComBordaMedida} comparacao(oes), abaixo do minimo de ${BORDA_DIREITA_COMPARACOES_MINIMAS}; ela parou de guardar a justificacao.`);
assert(comparacoesComQrMedido > 0, 'Nenhuma comparacao mediu o cartao de QR; a janela do QR nao esta guardando nada.');
assert(pillComparisons >= 26, 'Skill pill alignment was not exercised in Word and LibreOffice.');

console.log(`Canva DOCX visual smoke ok (${serverExport ? 'server' : 'browser'} export, ${pillComparisons} skill pills; borda medida em ${comparacoesComBordaMedida} comparacoes, QR em ${comparacoesComQrMedido}):\n${rendered.join('\n')}`);
