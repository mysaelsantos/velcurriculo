import { buildDocDefinition, renderResumePdf } from '../server/pdf/resumePdf.js';
import type { PdfRenderDiagnostics } from '../types.js';
import { extractPdfTextItems, lowestBaselinePerPage, baselineOf, type PdfTextItem } from './pdf-audit-lib.js';
import type { ResumeData } from '../types.js';
import { EMBEDDED_FONTS_AVAILABLE, pdfFontCoverageSize } from '../server/pdf/pdfFonts.js';
import { sanitizePdfText } from '../server/pdf/pdfTextSanitizer.js';
import { describePdfWarningCodes } from '../shared/pdfWarnings.js';
import { MAX_PROFESSIONAL_EXPERIENCES } from '../shared/resumeLimits.js';

const base: ResumeData = {
  personalInfo: {
    name: 'Mariana Silva',
    jobTitle: 'Analista Administrativa',
    email: 'mariana@example.com',
    phone: '(11) 98888-7777',
    whatsappPhone: '(11) 97777-6666',
    address: 'São Paulo, SP',
    age: '29',
    maritalStatus: 'Solteira',
    cnh: 'B',
    linkedin: 'linkedin.com/in/mariana-silva',
    profilePicture: ''
  },
  summary: 'Profissional com experiência em rotinas administrativas, atendimento ao cliente, organização documental e apoio a equipes comerciais.',
  experiences: Array.from({ length: 9 }, (_, index) => ({
    id: `exp-${index}`,
    jobTitle: `Analista ${index + 1}`,
    company: 'Empresa Exemplo',
    location: 'São Paulo',
    startDate: '01/2021',
    endDate: 'Atual',
    description: 'Atuação em controle de documentos, atendimento a clientes, elaboração de relatórios, conferência de dados e apoio ao fechamento mensal do time comercial e administrativo.'
  })),
  education: [{ id: 'edu-1', degree: 'Administração', institution: 'Universidade Exemplo', startDate: '2017', endDate: '2020' }],
  courses: [{ id: 'course-1', name: 'Excel Avançado', institution: 'Escola Exemplo', completionDate: '2022' }],
  languages: [{ id: 'lang-1', language: 'Inglês', proficiency: 'Intermediário' }],
  skills: ['Excel', 'Atendimento ao Cliente', 'Organização', 'Relatórios', 'Comunicação'],
  style: { template: 'template-modern', color: '#002e9e', showQRCode: true, showLinkedinQr: true }
};

/**
 * Mediana maxima da folga entre o fim do conteudo da pagina 1 e o topo da faixa do QR,
 * considerando so os casos em que o documento transborda para a pagina 2 sob `page-1-only`.
 *
 * Por que MEDIANA e nao limite por caso: um caso pode ter folga grande de forma legitima
 * quando o proximo bloco e alto (uma experiencia inteira nao cabe em 60pt). Medido nas 84
 * combinacoes do fuzz, 28 transbordam e a distribuicao da folga e min=0,1 / mediana=8,1 /
 * p90=34,4 / max=68,2pt — ou seja, o motor encosta na faixa no caso tipico e os extremos
 * sao granularidade de bloco. Um limite por caso em 60 reprovava o max legitimo.
 *
 * A mediana pega o que importa: se a reserva do QR ficar conservadora demais, a folga cresce
 * em TODOS os casos e a mediana sobe junto. 25 da ~3x de margem sobre os 8,1 medidos.
 */
const MEDIANA_MAXIMA_DE_FOLGA = 25;

const failures: string[] = [];
const fail = (message: string) => {
  failures.push(message);
  console.log(`  FALHA: ${message}`);
};

/** Diagnostics minimo para construir um docDefinition fora do fluxo de render (A12). */
const diagnosticsVazio = (): PdfRenderDiagnostics => ({
  engine: 'pdfmake',
  template: 'template-modern',
  pages: 1,
  watermarked: false,
  image: { included: false, source: 'none' },
  qr: { enabled: false, count: 0, safeZone: { width: 0, height: 0, bottom: 0, right: 0 } },
  blocks: [],
  warnings: [],
  generatedAt: new Date().toISOString(),
});

const render = async (resume: ResumeData) => {
  const result = await renderResumePdf({ resume, options: { source: 'fixture', includeDiagnostics: true } });
  return { result, items: extractPdfTextItems(Buffer.from(result.pdfBase64, 'base64'), { decodeText: true }) };
};

/** Itens de conteudo abaixo do topo da faixa do QR. As etiquetas do proprio cartao nao contam. */
const invademFaixaDoQr = (items: PdfTextItem[], bandTop: number) => items.filter(item => (
  item.page === 1
  && item.text.trim()
  && item.y < bandTop
  && !/^(LinkedIn|WhatsApp)$/.test(item.text.trim())
));

// A1 — o titulo da primeira secao nao pode nascer acima (ou na mesma linha) da linha de contato.
console.log('A1: titulo de secao x linha de contato');
for (const template of ['template-modern', 'template-classic', 'template-minimalist'] as const) {
  const { items } = await render({
    ...base,
    experiences: [base.experiences[0]],
    style: { ...base.style, template, showQRCode: false, showLinkedinQr: false }
  });
  const contact = baselineOf(items, /mariana@example\.com/);
  const title = baselineOf(items, /RESUMO/);
  if (contact === null || title === null) {
    fail(`${template}: nao localizei contato/titulo no content stream.`);
    continue;
  }
  const gap = contact - title;
  console.log(`  ${template.padEnd(22)} contato=${contact.toFixed(2)} titulo=${title.toFixed(2)} folga=${gap.toFixed(2)}pt`);
  if (gap < 6) fail(`${template}: titulo a apenas ${gap.toFixed(2)}pt abaixo do contato (esperado >= 6pt).`);
}

// A3 — ligar o QR nao pode custar uma pagina inteira.
console.log('\nA3: custo de pagina do cartao de QR');
{
  const semQr = await render({ ...base, style: { ...base.style, showQRCode: false, showLinkedinQr: false } });
  const comQr = await render({ ...base, style: { ...base.style, showQRCode: true, showLinkedinQr: true } });
  console.log(`  sem QR: ${semQr.result.pageCount} pagina(s) | com QR: ${comQr.result.pageCount} pagina(s)`);
  if (comQr.result.pageCount > semQr.result.pageCount) {
    fail(`ligar o QR adicionou ${comQr.result.pageCount - semQr.result.pageCount} pagina(s).`);
  }

  const zone = comQr.result.diagnostics.qr.safeZone as { bottom: number; cardHeight?: number };
  const bandTop = zone.bottom + (zone.cardHeight || 0) + 10.5;
  const invasores = invademFaixaDoQr(comQr.items, bandTop);
  console.log(`  faixa protegida da pagina 1: y < ${bandTop.toFixed(1)}pt | invasores: ${invasores.length}`);
  invasores.slice(0, 5).forEach(item => console.log(`    y=${item.y.toFixed(1)} "${item.text.slice(0, 60)}"`));
  if (invasores.length > 0) fail(`${invasores.length} item(ns) de texto invadem a area do cartao de QR na pagina 1.`);

  // Aqui existia uma comparacao "curto:" de paginas intermediarias entre os dois renders.
  // Ela foi REMOVIDA porque nao podia medir nada: o fixture curto cabe em 2 paginas, entao
  // `ultimaCheia` valia 1, o laco ia de page=2 ate 1 e rodava zero vezes — e o retorno, que
  // dizia quantas paginas foram comparadas, era descartado no call site. O resultado era uma
  // chamada que aparentava cobertura e nao tinha nenhuma. Quem cobre de verdade essa
  // preocupacao e o fixture longo abaixo, que passa de 3 paginas e ja falha explicitamente
  // se perder a pagina intermediaria.
  const longo: ResumeData = {
    ...base,
    experiences: Array.from({ length: MAX_PROFESSIONAL_EXPERIENCES }, (_, index) => ({
      id: `exp-longo-${index}`,
      jobTitle: `Analista Administrativa ${index + 1}`,
      company: 'Empresa Exemplo',
      location: 'São Paulo',
      startDate: '01/2021',
      endDate: 'Atual',
      description: Array.from({ length: 4 }, (_, linha) => (
        `Responsavel ${linha + 1} por controle de documentos, atendimento a clientes, elaboracao de relatorios gerenciais, conferencia de dados cadastrais e apoio ao fechamento mensal das equipes comercial e administrativa.`
      )).join(' '),
    })),
    courses: Array.from({ length: 8 }, (_, index) => ({
      id: `curso-longo-${index}`,
      name: `Curso complementar ${index + 1}`,
      institution: 'Escola Exemplo',
      completionDate: '2023',
    })),
  };
  const semQrLongo = await render({ ...longo, style: { ...longo.style, showQRCode: false, showLinkedinQr: false } });
  const comQrLongo = await render({ ...longo, style: { ...longo.style, showQRCode: true, showLinkedinQr: true } });
  console.log(`  longo — sem QR: ${semQrLongo.result.pageCount} pagina(s) | com QR: ${comQrLongo.result.pageCount} pagina(s) | estrategia: ${comQrLongo.result.diagnostics.qrStrategy}`);
  if (comQrLongo.result.pageCount > semQrLongo.result.pageCount) {
    fail(`longo: ligar o QR adicionou ${comQrLongo.result.pageCount - semQrLongo.result.pageCount} pagina(s).`);
  }
  // Aqui a comparacao entre os dois renders nao serve: ligar o QR empurra conteudo da pagina 1
  // e desalinha os blocos, entao a diferenca no rodape da pagina 2 mede granularidade de bloco,
  // nao reserva de espaco (chega a ~32pt sem nenhum defeito). A pergunta real e direta — a
  // pagina 2 pode escrever dentro da faixa que o cartao ocuparia na pagina 1? Se pode, nao ha
  // reserva. `reserve-all-pages` e a excecao declarada: la a margem inflada vale para todas.
  const lowestLongo = lowestBaselinePerPage(comQrLongo.items);
  const paginasCheias = comQrLongo.result.pageCount - 1;
  if (paginasCheias < 2) {
    fail(`o fixture longo caiu para ${comQrLongo.result.pageCount} pagina(s) e nao tem mais pagina intermediaria — a assercao abaixo virou letra morta.`);
  }
  for (let page = 2; page <= paginasCheias; page += 1) {
    const fim = lowestLongo.get(page);
    const usaAFaixa = fim !== undefined && fim < bandTop;
    console.log(`  longo pagina ${page}: conteudo desce ate y=${fim?.toFixed(1)} | faixa do QR comeca em ${bandTop.toFixed(1)} | usa a faixa: ${usaAFaixa ? 'sim' : 'nao'}`);
    if (comQrLongo.result.diagnostics.qrStrategy === 'page-1-only' && !usaAFaixa) {
      fail(`pagina ${page} para em y=${fim?.toFixed(1)} e nao encosta na faixa do QR (${bandTop.toFixed(1)}pt), como se reservasse espaco para um cartao que so existe na pagina 1.`);
    }
  }
}

// A5 — repertorio de caracteres: setas, simbolos e travessao precisam sair fieis.
console.log('\nA5: repertorio de caracteres no PDF do servidor');
{
  // Os dois modos sao validos: Helvetica (padrao, nao mexe na paginacao) e TTF embutida
  // (`PDF_EMBEDDED_FONTS=on`). O que precisa valer nos dois e o texto sair fiel ao saneado.
  console.log(`  modo: ${EMBEDDED_FONTS_AVAILABLE ? 'TTF embutida (Poppins/Lato)' : 'Helvetica/WinAnsi (padrao)'} | glifos cobertos: ${pdfFontCoverageSize()}`);

  // Curto o bastante para caber numa linha so, o que permite comparar o texto inteiro.
  // Mistura o que a fonte NAO desenha (deve ser trocado) com o que ela desenha (deve passar
  // intacto): aspas curvas, travessao, meia-risca, `·` e `×` sao WinAnsi validos.
  const probe = 'Meta → 20% ✓ ok ★ — fim • ≥ 5 “aspas” ‘x’ · × – 3 😀';
  const preservar = '“”‘’—–·×';
  // O saneamento troca o que a fonte nao desenha por equivalente legivel; e esse texto que
  // precisa chegar intacto ao PDF.
  const esperado = sanitizePdfText(probe).replace(/\s+/g, ' ').trim();

  const { items } = await render({
    ...base,
    summary: probe,
    experiences: [base.experiences[0]],
    style: { ...base.style, showQRCode: false, showLinkedinQr: false }
  });
  // pdfmake emite um `Tj` por trecho; a linha inteira e o conjunto de itens na mesma baseline.
  const ancora = items.find(item => item.page === 1 && item.text.includes('Meta'));
  const saida = ancora
    ? items
      .filter(item => item.page === 1 && Math.abs(item.y - ancora.y) < 0.5)
      .sort((esquerda, direita) => esquerda.x - direita.x)
      .map(item => item.text)
      .join('')
      .replace(/\s+/g, ' ')
      .trim()
    : '';

  console.log(`  entrada : ${probe}`);
  console.log(`  esperado: ${esperado}`);
  console.log(`  saida   : ${saida || '(nao encontrado)'}`);
  if (saida !== esperado) fail(`o texto no PDF nao bate com o saneado. esperado="${esperado}" saida="${saida}"`);
  if (/[→✓★😀]/.test(saida)) fail('sobrou caractere fora do repertorio da fonte no PDF.');

  // O saneamento nao pode mexer no que a fonte ja desenha — seria mudanca de aparencia.
  const perdidos = [...preservar].filter(char => !saida.includes(char));
  console.log(`  preservados sem alteracao: ${[...preservar].filter(char => saida.includes(char)).join(' ')}`);
  if (perdidos.length) fail(`o saneamento alterou caracteres que a fonte desenha: ${perdidos.join(' ')}`);
}

// A11 — fotos grandes e WebP nao podem sumir em silencio.
console.log('\nA11: pipeline de foto do servidor');
{
  const sharp = (await import('sharp')).default;
  const cases: Array<{ nome: string; buffer: Buffer; mime: string }> = [
    {
      nome: '4000x3000 JPEG (12 MP)',
      buffer: await sharp({ create: { width: 4000, height: 3000, channels: 3, background: '#3366aa' } }).jpeg().toBuffer(),
      mime: 'image/jpeg'
    },
    {
      nome: 'WebP 400x400',
      buffer: await sharp({ create: { width: 400, height: 400, channels: 3, background: '#aa3366' } }).webp().toBuffer(),
      mime: 'image/webp'
    }
  ];

  for (const item of cases) {
    const { result } = await render({
      ...base,
      experiences: [base.experiences[0]],
      personalInfo: { ...base.personalInfo, profilePicture: `data:${item.mime};base64,${item.buffer.toString('base64')}` },
      style: { ...base.style, showQRCode: false, showLinkedinQr: false }
    });
    const avisos = result.diagnostics.warnings.map(warning => warning.code).join(', ') || 'nenhum';
    console.log(`  ${item.nome.padEnd(24)} foto incluida=${result.diagnostics.image.included} avisos=[${avisos}]`);
    if (!result.diagnostics.image.included) fail(`${item.nome}: foto descartada (${avisos}).`);
  }

  // Afrouxar o pipeline nao pode fazer o motor engolir lixo em silencio.
  const recusas: Array<{ nome: string; dataUrl: string; codigo: string }> = [
    { nome: 'base64 corrompido', dataUrl: 'data:image/png;base64,####nao-e-base64####', codigo: 'invalid_data_image' },
    { nome: 'PNG truncado', dataUrl: `data:image/png;base64,${Buffer.from('nao sou um png').toString('base64')}`, codigo: 'image_normalize_failed' },
    { nome: 'SVG (nao suportado)', dataUrl: 'data:image/svg+xml;base64,PHN2Zy8+', codigo: 'unsupported_image_type' }
  ];

  for (const caso of recusas) {
    const { result } = await render({
      ...base,
      experiences: [base.experiences[0]],
      personalInfo: { ...base.personalInfo, profilePicture: caso.dataUrl },
      style: { ...base.style, showQRCode: false, showLinkedinQr: false }
    });
    const codigos = result.diagnostics.warnings.map(warning => warning.code);
    console.log(`  ${caso.nome.padEnd(24)} foto incluida=${result.diagnostics.image.included} avisos=[${codigos.join(', ') || 'nenhum'}]`);
    if (result.diagnostics.image.included) fail(`${caso.nome}: entrada invalida foi aceita como foto.`);
    if (!codigos.includes(caso.codigo)) fail(`${caso.nome}: esperava o aviso ${caso.codigo}, veio [${codigos.join(', ') || 'nenhum'}].`);
  }

  // O aviso precisa virar frase para o usuario; era o que faltava para ele nao receber um
  // PDF sem foto e sem explicacao. Todo codigo que o motor emite tem de ter traducao.
  const codigosEmitidos = [...new Set(
    (await Promise.all(
      [...cases.map(item => `data:${item.mime};base64,${item.buffer.toString('base64')}`), ...recusas.map(caso => caso.dataUrl), 'https://exemplo.com/foto.png', '/sem-permissao.gif']
        .map(async profilePicture => {
          const { result } = await render({
            ...base,
            experiences: [base.experiences[0]],
            personalInfo: { ...base.personalInfo, profilePicture },
            style: { ...base.style, showQRCode: false, showLinkedinQr: false }
          });
          return result.diagnostics.warnings.map(warning => warning.code);
        })
    )).flat()
  )];
  const semMensagem = codigosEmitidos.filter(codigo => !describePdfWarningCodes([codigo]));
  if (semMensagem.length) fail(`avisos sem mensagem visivel ao usuario: ${semMensagem.join(', ')}.`);
  console.log(`  avisos emitidos: [${codigosEmitidos.join(', ')}] — todos com mensagem: ${semMensagem.length === 0}`);
}

// A12 — a regra de orfao precisa realmente ser chamada pelo pdfmake.
console.log('\nA12: regra pageBreakBefore viva');
{
  // Antes existia aqui uma `probe` local que imitava a assinatura e NUNCA era invocada:
  // o `fail` dentro dela era inalcancavel, e o unico teste era `probe.length >= 2` — uma
  // tautologia sobre a aridade da propria funcao de teste, que nada dizia sobre a producao.
  // Agora quem responde e o `pageBreakBefore` de verdade, tirado de um docDefinition real.
  const docReal = buildDocDefinition(
    { ...base, experiences: base.experiences.slice(0, 8) },
    diagnosticsVazio(),
    false,
    'page-1-only',
    null,
    false,
  );
  const regra = (docReal as { pageBreakBefore?: (...args: any[]) => boolean }).pageBreakBefore;
  if (typeof regra !== 'function') {
    fail('o docDefinition de producao nao expoe pageBreakBefore — a regra de orfao sumiu.');
  } else {
    console.log(`  pageBreakBefore de producao: ${regra.length} parametros declarados`);
    // pdfmake so calcula `following`/`previous` se a funcao declarar os parametros
    // (layoutBuilder.js: pageBreakBeforeFct(node.nodeInfo, following, next, previous)).
    if (regra.length < 2) fail('pageBreakBefore precisa declarar ao menos 2 parametros, senao o pdfmake nao calcula "following".');

    // Entradas reais, com o formato que o pdfmake entrega.
    const blocoDeTopo = { id: 'blk-3', startPosition: { top: 700 }, pageNumbers: [1], headlineLevel: 1 };
    const naoEhBlocoDeTopo = { id: 'texto-qualquer', startPosition: { top: 700 }, pageNumbers: [1] };
    const seguintes = [{ id: 'blk-4', startPosition: { top: 760 } }];
    const anteriores = [{ id: 'blk-2' }];

    // 1) No que nao e bloco de topo nunca quebra — quebrar dentro de um columns/stack
    //    desmontaria o bloco.
    if (regra(naoEhBlocoDeTopo, seguintes, [], anteriores) !== false) {
      fail('pageBreakBefore quebrou antes de um no que nao e bloco de topo.');
    }
    // 2) Sem nada antes na pagina, quebrar so produziria uma pagina em branco.
    if (regra(blocoDeTopo, seguintes, [], []) !== false) {
      fail('pageBreakBefore quebrou antes do primeiro no da pagina, o que geraria pagina em branco.');
    }
    // 3) Existe uma fronteira: descendo o titulo pela pagina, em algum ponto ele fica sem
    //    espaco para o conteudo dele e precisa descer junto. Varrer e melhor que cravar um
    //    top magico — o limiar depende do tamanho de fonte do template e mudaria com ele.
    let fronteira: number | null = null;
    for (let top = 60; top <= 820 && fronteira === null; top += 5) {
      if (regra({ ...blocoDeTopo, startPosition: { top } }, seguintes, [], anteriores) === true) fronteira = top;
    }
    if (fronteira === null) {
      fail('pageBreakBefore nunca desce um titulo de secao, por mais colado no rodape que ele esteja — a regra de orfao esta morta.');
    } else {
      console.log(`  titulo de secao passa a descer a partir de top=${fronteira}pt`);
      // A fronteira tem de estar na metade de baixo: se fosse no topo, a regra estaria
      // quebrando pagina cedo demais e picotando o documento.
      if (fronteira < 400) fail(`pageBreakBefore comeca a quebrar em top=${fronteira}pt, cedo demais para ser regra de orfao.`);
      // 4) Logo acima da fronteira ainda ha espaco, entao nao pode quebrar.
      if (regra({ ...blocoDeTopo, startPosition: { top: fronteira - 40 } }, seguintes, [], anteriores) !== false) {
        fail(`pageBreakBefore quebrou em top=${fronteira - 40}pt, onde ainda havia espaco abaixo.`);
      }
    }
    // 5) Titulo sem nenhum bloco seguinte na pagina desce sempre — nao ha conteudo para ele.
    if (regra(blocoDeTopo, [], [], anteriores) !== true) {
      fail('pageBreakBefore manteve um titulo de secao sem nenhum bloco seguinte na pagina.');
    }

    /*
     * 6) O limite do titulo tem de ser a FAIXA DO QR, nao a margem inferior.
     *
     * Ponto cego que este bloco tinha: a varredura do item 3 acha "uma" fronteira e se
     * contenta. So que com o cartao na pagina existem dois limites — a margem inferior, que
     * a regra de orfao usava, e o topo da faixa do QR, bem mais alto. Um titulo entre os
     * dois passava no teste de orfao, era desenhado, e so entao o primeiro item da secao
     * batia na faixa e descia sozinho para a pagina seguinte. Foi o que aconteceu com
     * "FORMAÇÃO ACADÊMICA" a 4,4pt da faixa: titulo numa folha, conteudo na outra.
     *
     * A fronteira precisa sobrar espaco para o titulo MAIS o comeco do conteudo acima da
     * faixa, entao ela fica estritamente acima de `qrBandTop`.
     */
    const diagDoCartao = diagnosticsVazio();
    buildDocDefinition({ ...base, experiences: base.experiences.slice(0, 8) }, diagDoCartao, false, 'page-1-only', null, false);
    const zona = diagDoCartao.qr.safeZone as any;
    if (!diagDoCartao.qr.enabled || !zona.cardHeight) {
      fail('A12 item 6: o cenario nao tem cartao de QR, entao nao mede nada.');
    } else {
      const qrBandTop = 841.89 - (zona.bottom + zona.cardHeight + (zona.verticalPadding || 0));
      const grudadoNaFaixa = { ...blocoDeTopo, startPosition: { top: qrBandTop - 10 } };
      console.log(`  faixa do QR comeca em top=${qrBandTop.toFixed(1)}pt; titulo a 10pt dela deve descer`);
      if (regra(grudadoNaFaixa, seguintes, [{ id: 'blk-5' }], anteriores) !== true) {
        fail(`pageBreakBefore deixou um titulo de secao em top=${(qrBandTop - 10).toFixed(1)}pt, colado na faixa do QR: o conteudo dele desce e o titulo fica orfao.`);
      }
      if (fronteira !== null && fronteira >= qrBandTop) {
        fail(`a fronteira do titulo (${fronteira}pt) nao esta acima do topo da faixa do QR (${qrBandTop.toFixed(1)}pt); o titulo cabe onde o conteudo dele nao cabe.`);
      }
    }
  }

  for (const count of [6, 7, 8]) {
    const { result, items } = await render({
      ...base,
      experiences: base.experiences.slice(0, count),
      style: { ...base.style, showQRCode: false, showLinkedinQr: false }
    });
    const lowest = lowestBaselinePerPage(items);
    const orfaos: string[] = [];
    for (const [page, y] of lowest) {
      if (page === result.pageCount) continue;
      const ultimo = items
        .filter(item => item.page === page && Math.abs(item.y - y) < 0.5)
        .map(item => item.text)
        .join('');
      if (/^[A-ZÁÂÃÉÊÍÓÔÕÚÇ\s]{5,}$/.test(ultimo.trim())) orfaos.push(`p${page}:"${ultimo.trim()}"`);
    }
    console.log(`  ${count} experiencias -> ${result.pageCount} pagina(s) | titulo orfao: ${orfaos.length ? orfaos.join(', ') : 'nenhum'}`);
    if (orfaos.length) fail(`titulo de secao ficou orfao no rodape: ${orfaos.join(', ')}`);
  }
}

// A3-fuzz — a faixa do QR precisa continuar limpa em conteudos de tamanhos variados,
// que e onde a regra `pageBreakBefore` pode deixar passar o ultimo no da pagina 1.
console.log('\nA3-fuzz: faixa do QR limpa em varios tamanhos de conteudo');
{
  let piorInvasao = 0;
  let casos = 0;
  let comCustoDePagina = 0;
  let piorDesperdicio = 0;
  let paginasComparadas = 0;
  let paginasComparadasPage1Only = 0;
  const folgasAcimaDaFaixa: number[] = [];
  const estrategias = new Map<string, number>();

  for (const template of ['template-modern', 'template-classic', 'template-minimalist'] as const) {
    for (const experiencias of [1, 3, 5, 6, 7, 8, 9]) {
      for (const tamanhoResumo of [0, 400]) {
      // A dimensao de descricao existe para o item 4 poder rodar. Com as descricoes curtas
      // do `base`, nenhuma das 42 combinacoes originais passava de 2 paginas, e o item 4 —
      // que so olha paginas INTERMEDIARIAS — executava zero vezes, imprimindo 0.0pt de
      // desperdicio como se fosse aprovacao. Descricao rica e a alavanca que leva a 3+
      // paginas (e a mesma receita do fixture "longo" do A3).
      for (const descricoesRicas of [false, true]) {
        casos += 1;
        const rotulo = `${template} com ${experiencias} exp, resumo de ${tamanhoResumo} chars${descricoesRicas ? ' e descricoes ricas' : ''}`;
        const experienciasDoCaso = base.experiences.slice(0, experiencias).map((experiencia, index) => (
          descricoesRicas
            ? {
              ...experiencia,
              description: Array.from({ length: 4 }, (_, linha) => (
                `Responsavel ${index + 1}.${linha + 1} por controle de documentos, atendimento a clientes, elaboracao de relatorios gerenciais, conferencia de dados cadastrais e apoio ao fechamento mensal das equipes comercial e administrativa.`
              )).join(' '),
            }
            : experiencia
        ));
        const resume: ResumeData = {
          ...base,
          summary: tamanhoResumo === 0 ? '' : 'Profissional com experiência comprovada. '.repeat(Math.ceil(tamanhoResumo / 40)).slice(0, tamanhoResumo),
          experiences: experienciasDoCaso,
          // Os 8 cursos acompanham a descricao rica porque o `Math.min` do item 4 exige 3+
          // paginas nos DOIS renders: so engordar a experiencia levava o render com QR a 3
          // paginas e o sem QR ficava em 2, e ai o minimo continuava 2 e o laco nao rodava.
          courses: descricoesRicas
            ? Array.from({ length: 8 }, (_, index) => ({
              id: `curso-fuzz-${index}`,
              name: `Curso complementar ${index + 1}`,
              institution: 'Escola Exemplo',
              completionDate: '2023',
            }))
            : base.courses,
          style: { ...base.style, template, showQRCode: true, showLinkedinQr: true }
        };
        const comQr = await render(resume);
        const semQr = await render({ ...resume, style: { ...resume.style, showQRCode: false, showLinkedinQr: false } });

        // 1) A faixa do cartao precisa ficar limpa na pagina 1.
        const zone = comQr.result.diagnostics.qr.safeZone as { bottom: number; cardHeight?: number };
        const bandTop = zone.bottom + (zone.cardHeight || 0) + 10.5;
        const invasores = invademFaixaDoQr(comQr.items, bandTop);
        if (invasores.length) {
          piorInvasao = Math.max(piorInvasao, invasores.length);
          fail(`${rotulo}: ${invasores.length} invasor(es) na faixa do QR, o pior em y=${Math.min(...invasores.map(item => item.y)).toFixed(1)} ("${invasores[0].text.slice(0, 40)}").`);
        }

        // 2) O cartao ocupa espaco real na pagina 1, entao pode custar no maximo 1 pagina.
        const custo = comQr.result.pageCount - semQr.result.pageCount;
        if (custo > 0) comCustoDePagina += 1;
        if (custo > 1) fail(`${rotulo}: o QR custou ${custo} paginas (o cartao so ocupa espaco na pagina 1, entao o teto e 1).`);

        // 3) O render pode rodar duas vezes (estrategia otimista + fallback). Os diagnosticos
        //    acumulativos nao podem sair duplicados por causa disso.
        const ids = comQr.result.diagnostics.blocks.map(bloco => bloco.id);
        const duplicados = ids.filter((id, indice) => ids.indexOf(id) !== indice);
        if (duplicados.length) fail(`${rotulo}: diagnostics.blocks veio com ids duplicados (${[...new Set(duplicados)].slice(0, 3).join(', ')}).`);
        const avisos = comQr.result.diagnostics.warnings.map(aviso => aviso.code);
        if (avisos.length !== new Set(avisos).size) fail(`${rotulo}: diagnostics.warnings veio com avisos repetidos.`);

        estrategias.set(comQr.result.diagnostics.qrStrategy || '?', (estrategias.get(comQr.result.diagnostics.qrStrategy || '?') || 0) + 1);

        // 5) Quando o documento transborda, a pagina 1 tem de ser preenchida ATE a faixa do
        //    QR. O cartao reserva ~78pt da primeira pagina, e isso empurra conteudo — o que
        //    e aritmetica, nao defeito. O defeito seria parar bem acima da faixa e ainda
        //    assim mandar secao para a pagina seguinte: ai o espaco reservado teria sido
        //    maior que o necessario, ou o empacotamento teria desistido cedo.
        //
        //    A assercao A3 acima so olha CONTAGEM de paginas, entao desperdicio dentro da
        //    pagina 1 passava batido. Medido nos perfis reais da vitrine, a folga fica em
        //    12,2 e 16,0pt — o motor encosta na faixa. O limiar de 60pt fica abaixo de
        //    qualquer bloco de secao (titulo + regua + uma linha dao ~40-50pt) e ~4x acima
        //    do pior caso observado.
        if (comQr.result.pageCount > 1 && comQr.result.diagnostics.qrStrategy === 'page-1-only') {
          const corpoP1 = comQr.items.filter(item => (
            item.page === 1 && item.text.trim() && !/^(LinkedIn|WhatsApp)$/.test(item.text.trim())
          ));
          if (corpoP1.length) {
            const fimDaPagina1 = Math.min(...corpoP1.map(item => item.y));
            const folga = fimDaPagina1 - bandTop;
            folgasAcimaDaFaixa.push(folga);
          }
        }

        // 4) O essencial do A3: paginas cheias depois da 1 nao podem perder altura para um
        //    cartao que nem existe nelas.
        //
        // O `<` (e nao `<=`) e proposital: exclui a ultima pagina, que termina onde o
        // conteudo acabou e por isso mede granularidade de bloco, nao reserva de espaco.
        // A consequencia e que este laco so roda com 3+ paginas nos dois renders — e por
        // isso `paginasComparadas` existe: sem ele, zero iteracoes eram indistinguiveis de
        // "nenhum desperdicio", e o relatorio imprimia 0.0pt como se fosse aprovacao.
        const fimSem = lowestBaselinePerPage(semQr.items);
        const fimCom = lowestBaselinePerPage(comQr.items);
        for (let page = 2; page < Math.min(semQr.result.pageCount, comQr.result.pageCount); page += 1) {
          paginasComparadas += 1;
          const desperdicio = (fimCom.get(page) ?? 0) - (fimSem.get(page) ?? 0);
          piorDesperdicio = Math.max(piorDesperdicio, desperdicio);
          // `reserve-all-pages` reserva a faixa do cartao em TODAS as paginas de proposito
          // — la o espaco a mais nao e desperdicio, e a estrategia. A assercao original nao
          // fazia essa distincao, mas como nunca rodou, ninguem percebeu que ela acusaria o
          // comportamento projetado. Ela so vale para `page-1-only`, igual ao A3 longo.
          const estrategia = comQr.result.diagnostics.qrStrategy;
          if (estrategia === 'page-1-only') paginasComparadasPage1Only += 1;
          if (desperdicio > 12 && estrategia === 'page-1-only') {
            fail(`${rotulo}: pagina ${page} termina ${desperdicio.toFixed(1)}pt mais alto por causa do QR, que so existe na pagina 1 (estrategia ${estrategia}).`);
          }
        }
      }

      }
    }
  }
  console.log(`  ${casos} combinacoes | invasoes: ${piorInvasao ? `pior caso ${piorInvasao} itens` : 'nenhuma'}`);
  console.log(`  custo do cartao: ${comCustoDePagina}/${casos} casos ganharam 1 pagina | paginas intermediarias comparadas: ${paginasComparadas} (page-1-only: ${paginasComparadasPage1Only}) | pior desperdicio: ${piorDesperdicio.toFixed(1)}pt`);
  if (paginasComparadas === 0) {
    fail('A3-fuzz item 4 nao comparou nenhuma pagina intermediaria: nenhuma combinacao chegou a 3 paginas nos dois renders, entao o 0.0pt de desperdicio nao e aprovacao, e ausencia de teste.');
  }
  // Nao basta comparar paginas: a assercao so pode falhar sob `page-1-only`, entao e essa
  // contagem que diz se ela esta viva. Com zero aqui, todas as comparacoes teriam caido no
  // ramo `reserve-all-pages`, onde o espaco a mais e projetado e nada e verificado.
  if (folgasAcimaDaFaixa.length === 0) {
    fail('nenhuma combinacao transbordou para a pagina 2 sob page-1-only: a guarda de folga acima da faixa do QR nao foi exercitada.');
  } else {
    const ordenada = [...folgasAcimaDaFaixa].sort((a, b) => a - b);
    const mediana = ordenada[Math.floor(ordenada.length / 2)];
    console.log(`  pagina 1 x faixa do QR: ${ordenada.length} caso(s) com overflow | folga mediana ${mediana.toFixed(1)}pt (limite ${MEDIANA_MAXIMA_DE_FOLGA}pt) | max ${ordenada[ordenada.length - 1].toFixed(1)}pt`);
    if (mediana > MEDIANA_MAXIMA_DE_FOLGA) {
      fail(`a pagina 1 esta parando ${mediana.toFixed(1)}pt acima da faixa do QR no caso tipico e ainda assim mandando conteudo para a pagina seguinte — a reserva do cartao ficou conservadora demais.`);
    }
  }
  if (paginasComparadasPage1Only === 0) {
    fail('A3-fuzz item 4 nao comparou nenhuma pagina intermediaria sob a estrategia page-1-only — a unica em que a assercao pode falhar.');
  }
  console.log(`  estrategia usada: ${[...estrategias].map(([nome, total]) => `${nome}=${total}`).join(' ')}`);
}

// B7 — `pageCount` vai para o cliente e para a tabela `pdf_renders`; conferir contra uma
// contagem independente feita no binario.
console.log('\nB7: pageCount confere com o PDF gerado');
{
  for (const experiencias of [1, 5, 9, 14]) {
    const { result } = await render({
      ...base,
      experiences: Array.from({ length: experiencias }, (_, index) => ({
        ...base.experiences[0],
        id: `exp-${index}`,
        description: 'Atuação em controle de documentos e relatórios. '.repeat(6)
      })),
      style: { ...base.style, showQRCode: false, showLinkedinQr: false }
    });
    const binario = Buffer.from(result.pdfBase64, 'base64').toString('latin1');
    const noBinario = (binario.match(/\/Type\s*\/Page\b/g) || []).length;
    console.log(`  ${String(experiencias).padStart(2)} experiencias -> pageCount=${result.pageCount} | /Type /Page no binario=${noBinario}`);
    if (result.pageCount !== noBinario) {
      fail(`pageCount=${result.pageCount} nao bate com as ${noBinario} paginas do binario.`);
    }
  }
}

console.log('');
if (failures.length) {
  console.error(`pdf-engine-audit: ${failures.length} falha(s).`);
  failures.forEach(message => console.error(`  - ${message}`));
  process.exit(1);
}
console.log('pdf-engine-audit: todas as assercoes passaram.');
