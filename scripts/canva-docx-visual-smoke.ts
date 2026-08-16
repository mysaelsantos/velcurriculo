/// <reference lib="dom" />

import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { createCanvaDocxBlob } from '../services/canvaDocxExport';
import { loadDocxTestFontAssets } from './canva-docx-test-fonts';
import { PERFIS } from './resume-showcase-profiles';
import type { CanvasDocument, CanvasNode, CanvasQrGroupNode } from '../services/canvaDocument';
import type { ResumeData, Style } from '../types';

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

const commandWorks = (command: string, args: string[]) => {
  const result = spawnSync(command, args, { encoding: 'utf8', shell: false });
  return result.status === 0;
};

const findExecutable = (commands: string[], winPaths: string[], versionArgs: string[]) => {
  for (const command of commands) {
    if (commandWorks(command, versionArgs)) return command;
  }
  for (const path of winPaths) {
    if (existsSync(path) && commandWorks(path, versionArgs)) return path;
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

const findWord = () => {
  const candidates = [
    'C:\\Program Files\\Microsoft Office\\root\\Office16\\WINWORD.EXE',
    'C:\\Program Files (x86)\\Microsoft Office\\root\\Office16\\WINWORD.EXE',
  ];
  return candidates.find(path => existsSync(path)) || null;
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

const findPdftoppm = () => {
  const localAppData = process.env.LOCALAPPDATA || '';
  const winPaths = localAppData ? [
    join(localAppData, 'Microsoft', 'WinGet', 'Packages', 'oschwartz10612.Poppler_Microsoft.Winget.Source_8wekyb3d8bbwe', 'poppler-25.07.0', 'Library', 'bin', 'pdftoppm.exe'),
  ] : [];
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
  const result = spawnSync(soffice, ['--headless', '--convert-to', 'pdf', '--outdir', outDir, docxPath], {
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

const compareImages = async (referencePath: string, actualPath: string, label: string) => {
  const { default: sharp } = await import('sharp');
  const reference = sharp(referencePath).ensureAlpha();
  const referenceMeta = await reference.metadata();
  assert(referenceMeta.width === 1588 && referenceMeta.height === 2246, `${label}: referencia precisa estar em A4 2x.`);
  const actual = sharp(actualPath).resize(referenceMeta.width, referenceMeta.height, { fit: 'fill' }).ensureAlpha();
  const refRaw = await reference.raw().toBuffer();
  const actualRaw = await actual.raw().toBuffer();
  let diff = 0;
  for (let index = 0; index < refRaw.length; index += 4) {
    diff += Math.abs(refRaw[index] - actualRaw[index]);
    diff += Math.abs(refRaw[index + 1] - actualRaw[index + 1]);
    diff += Math.abs(refRaw[index + 2] - actualRaw[index + 2]);
  }
  const meanDiff = diff / ((refRaw.length / 4) * 3);

  const countDark = (buffer: Buffer, x: number, y: number, width: number, height: number) => {
    let total = 0;
    let dark = 0;
    for (let py = y; py < y + height; py++) {
      for (let px = x; px < x + width; px++) {
        const offset = (py * (referenceMeta.width || 0) + px) * 4;
        total++;
        if (buffer[offset] < 110 && buffer[offset + 1] < 120 && buffer[offset + 2] < 140) dark++;
      }
    }
    return total ? dark / total : 0;
  };

  const bodyRef = countDark(refRaw, 80, 420, 1300, 620);
  const bodyActual = countDark(actualRaw, 80, 420, 1300, 620);
  const headerRef = countDark(refRaw, 80, 80, 1200, 260);
  const headerActual = countDark(actualRaw, 80, 80, 1200, 260);

  assert(meanDiff < 42, `${label}: diferenca media alta contra Canva PNG (${meanDiff.toFixed(2)}).`);
  assert(Math.abs(bodyRef - bodyActual) < 0.08, `${label}: densidade de texto do corpo divergiu (${bodyRef.toFixed(3)} / ${bodyActual.toFixed(3)}).`);
  assert(Math.abs(headerRef - headerActual) < 0.10, `${label}: densidade de texto do header divergiu (${headerRef.toFixed(3)} / ${headerActual.toFixed(3)}).`);
  return { meanDiff, bodyRef, bodyActual, headerRef, headerActual };
};

const outRoot = resolve('artifacts', 'docx-visual-smoke');
const outDir = join(outRoot, `run-${Date.now()}`);
mkdirSync(outDir, { recursive: true });

const soffice = findSoffice();
const word = findWord();
const browserPath = findBrowser();
const pdftoppm = findPdftoppm();

if (!browserPath) {
  console.log('Canva DOCX visual smoke skipped: Chromium/Edge not found.');
  process.exit(0);
}
if (!pdftoppm) {
  console.log('Canva DOCX visual smoke skipped: pdftoppm/poppler not found.');
  process.exit(0);
}
if (!word && !soffice) {
  console.log('Canva DOCX visual smoke skipped: Word/LibreOffice not found.');
  process.exit(0);
}

const fontAssets = loadDocxTestFontAssets();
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

let vite: ChildProcess | null = null;
const rendered: string[] = [];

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

    const docxBlob = createCanvaDocxBlob(
      browserResult.documentModel,
      browserResult.backgroundPages.map(page => page.dataUrl),
      { fontAssets },
    );
    const docxPath = join(outDir, `${item.label}.docx`);
    const referencePaths = browserResult.fullPages.map((_, pageIndex) => join(outDir, `${item.label}-canva-${pageIndex + 1}.png`));
    writeFileSync(docxPath, new Uint8Array(await docxBlob.arrayBuffer()));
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
        const comparison = await compareImages(referencePaths[pageIndex], pngPath, `${item.label}/${renderer.name}/p${pageIndex + 1}`);
        rendered.push(`${item.label}/${renderer.name}/p${pageIndex + 1}: ${pngPath} meanDiff=${comparison.meanDiff.toFixed(2)}`);
      }
    }
  }
} finally {
  vite?.kill();
}

console.log(`Canva DOCX visual smoke ok:\n${rendered.join('\n')}`);
