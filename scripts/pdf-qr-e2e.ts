/**
 * A2e — o QR do PDF FINAL decodifica, medido na pagina rasterizada.
 *
 * O `qr-density-audit` decodifica o PNG isolado, antes de ele entrar no documento. Isso deixa
 * de fora tudo que acontece depois: a escala com que o pdfmake desenha a imagem, a
 * reamostragem do rasterizador, a zona de silencio que sobra dentro do cartao branco e a
 * posicao do cartao na folha. Um QR perfeito no PNG e ilegivel no papel se qualquer uma
 * dessas etapas estragar o desenho — e e o papel que chega ao recrutador.
 *
 * Aqui o caminho e o de verdade: `renderResumePdf` -> arquivo .pdf -> `pdftoppm` (Poppler)
 * -> pixels -> `jsQR`. Tres resolucoes, escolhidas pelo que a folha realmente encontra:
 *
 *   ~110 dpi  foto de A4 inteiro com celular (~1280px na altura da folha)
 *    150 dpi  digitalizacao economica / leitura de tela em zoom
 *    300 dpi  impressao e scanner de escritorio
 *
 * Alem de decodificar, mede na propria imagem:
 *   - o tamanho impresso do QR (tem de bater com QR_BOX.size);
 *   - a zona de silencio branca ao redor (o QR e gerado com `margin: 0`);
 *   - a uniformidade dos modulos, pelo padrao de temporizacao (a fileira que alterna preto e
 *     branco de modulo em modulo). Era exatamente ali que o QR vetorial do pdfmake se traia:
 *     cada borda caia em coordenada fracionaria e as colunas saiam com larguras diferentes.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import jsQR from 'jsqr';
import sharp from 'sharp';
import QRCode from 'qrcode';
import { QR_BOX, renderResumePdf } from '../server/pdf/resumePdf.js';
import { buildLinkedinQrUrl, buildWhatsappQrUrl, QR_ERROR_CORRECTION } from '../shared/qrContract.js';
import { exigirVivacidade } from './audit-liveness.js';
import type { ResumeData } from '../types.js';

const A4 = { width: 595.28, height: 841.89 };
const PT_TO_MM = 25.4 / 72;
const SAIDA = path.resolve('artifacts/qr-e2e');

/** Resolucoes em que a folha e realmente lida. */
const DPIS = [110, 150, 300];

/** Zona de silencio que a ISO/IEC 18004 pede em volta do simbolo, em modulos. */
const QUIET_ZONE_NORMA = 4;

/**
 * Piso de zona de silencio que FALHA a suite, em modulos.
 *
 * O QR e gerado com `margin: 0`; quem fornece a borda branca e o cartao do rodape. Medido
 * hoje, o lado apertado e sempre o de cima — a etiqueta "LinkedIn"/"WhatsApp" fica a 3pt do
 * codigo — e vale 2,0 modulos no QR de WhatsApp (25 modulos, o mais comum). Ou seja: a
 * producao esta ABAIXO da norma, e por isso o piso duro fica em 1,8 (regressao) enquanto
 * tudo entre 1,8 e 4 sai como aviso.
 *
 * Nao se sobe este numero sem mexer no layout: ele existe para acusar piora, e o aviso
 * existe para nao deixar esquecer que a folga ainda nao chegou onde deveria.
 */
const QUIET_ZONE_REGRESSAO = 1.8;

const falhas: string[] = [];
const avisos: string[] = [];
const fail = (mensagem: string) => {
  falhas.push(mensagem);
  console.log(`  FALHA: ${mensagem}`);
};
/** Medicoes feitas em resolucao suficiente para valerem (ver o corte de 4px por modulo). */
let medicoesFinas = 0;

// ---------------------------------------------------------------------------
// Dados realistas
// ---------------------------------------------------------------------------

const experienciaLonga = (cargo: string, empresa: string, cidade: string, inicio: string, fim: string, texto: string, id: string) => ({
  id, jobTitle: cargo, company: empresa, location: cidade, startDate: inicio, endDate: fim, description: texto,
});

const mariana: ResumeData = {
  personalInfo: {
    name: 'Mariana Ferreira de Souza',
    jobTitle: 'Analista de Departamento Pessoal',
    email: 'mariana.ferreira@gmail.com',
    phone: '(31) 98871-4402',
    whatsappPhone: '(31) 98871-4402',
    address: 'Belo Horizonte, MG',
    age: '31',
    maritalStatus: 'Casada',
    cnh: 'B',
    linkedin: 'linkedin.com/in/mariana-ferreira-souza',
    profilePicture: '',
  },
  summary: 'Profissional de Departamento Pessoal com oito anos de experiência em folha de pagamento, admissões, rescisões e eSocial. Atuação em empresas de médio porte do setor industrial, com responsabilidade sobre o fechamento mensal de aproximadamente 400 colaboradores.',
  experiences: [
    experienciaLonga('Analista de DP Pleno', 'Metalúrgica Vale Verde Ltda.', 'Contagem, MG', '03/2020', 'Atual',
      'Responsável pelo processamento da folha de pagamento de 400 colaboradores, envio de eventos periódicos e não periódicos do eSocial, conferência de encargos (INSS, FGTS e IRRF), controle de banco de horas e apoio às auditorias trabalhistas.', 'exp-1'),
    experienciaLonga('Assistente de Departamento Pessoal', 'Grupo Andrade Comércio S.A.', 'Belo Horizonte, MG', '01/2017', '02/2020',
      'Admissão e desligamento de funcionários, emissão de guias, controle de férias e apoio ao setor de benefícios, com atendimento direto aos colaboradores.', 'exp-2'),
  ],
  education: [
    { id: 'edu-1', degree: 'Gestão de Recursos Humanos', institution: 'Centro Universitário Newton Paiva', startDate: '2014', endDate: '2017' },
  ],
  courses: [
    { id: 'cur-1', name: 'eSocial na Prática', institution: 'SENAI', completionDate: '2023' },
    { id: 'cur-2', name: 'Excel Avançado para RH', institution: 'Fundação Getúlio Vargas', completionDate: '2021' },
  ],
  languages: [{ id: 'lng-1', language: 'Inglês', proficiency: 'Intermediário' }],
  skills: ['Folha de Pagamento', 'eSocial', 'Domínio Sistemas', 'Excel Avançado', 'Legislação Trabalhista', 'Rotinas de Admissão'],
  style: { template: 'template-modern', color: '#002e9e', showQRCode: true, showLinkedinQr: true },
};

const carlos: ResumeData = {
  ...mariana,
  personalInfo: {
    ...mariana.personalInfo,
    name: 'Carlos Eduardo Nogueira da Silveira',
    jobTitle: 'Supervisor de Logística',
    email: 'carlos.silveira@outlook.com',
    phone: '(11) 3255-8890',
    whatsappPhone: '(11) 99612-3388',
    address: 'Guarulhos, SP',
    // Nome composto brasileiro: o slug longo e o caso que mais infla o QR.
    linkedin: 'linkedin.com/in/carlos-eduardo-nogueira-da-silveira-7b21',
    profilePicture: '/perfil.png',
  },
  style: { ...mariana.style, template: 'template-classic' },
};

const ana: ResumeData = {
  ...mariana,
  personalInfo: {
    ...mariana.personalInfo,
    name: 'Ana Beatriz Rocha',
    jobTitle: 'Auxiliar de Enfermagem',
    phone: '(85) 98422-1177',
    whatsappPhone: '(85) 98422-1177',
    address: 'Fortaleza, CE',
    linkedin: '',
  },
  style: { ...mariana.style, template: 'template-minimalist', showQRCode: true, showLinkedinQr: false },
};

const roberto: ResumeData = {
  ...mariana,
  personalInfo: {
    ...mariana.personalInfo,
    name: 'Roberto Tanaka',
    jobTitle: 'Desenvolvedor Back-end Sênior',
    phone: '(41) 99188-2020',
    whatsappPhone: '',
    address: 'Curitiba, PR',
    linkedin: 'https://www.linkedin.com/in/roberto-tanaka-dev/',
  },
  style: { ...mariana.style, template: 'template-modern', showQRCode: false, showLinkedinQr: true },
};

const juliana: ResumeData = {
  ...mariana,
  personalInfo: {
    ...mariana.personalInfo,
    name: 'Juliana Aparecida dos Santos Prado',
    jobTitle: 'Coordenadora Comercial',
    phone: '(62) 98301-4455',
    whatsappPhone: '(62) 98301-4455',
    linkedin: 'linkedin.com/in/juliana-aparecida-santos-prado',
  },
  // Conteudo que transborda: forca a estrategia `reserve-all-pages` e mais de uma pagina.
  experiences: Array.from({ length: 7 }, (_, i) => experienciaLonga(
    `Coordenadora Comercial ${i + 1}`, `Distribuidora Central ${i + 1} Ltda.`, 'Goiânia, GO', `01/20${10 + i}`, `12/20${11 + i}`,
    'Gestão de carteira de clientes do interior do estado, definição de metas mensais por representante, negociação de contratos de fornecimento, acompanhamento de indicadores de conversão e elaboração de relatórios gerenciais para a diretoria.',
    `exp-long-${i}`,
  )),
  skills: Array.from({ length: 24 }, (_, i) => `Competência Comercial ${i + 1}`),
};

const fernanda: ResumeData = {
  ...mariana,
  personalInfo: {
    ...mariana.personalInfo,
    name: 'Fernanda Cristina Albuquerque Vasconcelos',
    jobTitle: 'Advogada Trabalhista',
    phone: '(81) 99755-3311',
    whatsappPhone: '(81) 99755-3311',
    address: 'Recife, PE',
    // 60 caracteres de slug: o limite medido pelo qr-density-audit.
    linkedin: `linkedin.com/in/${'a'.repeat(60)}`,
  },
  style: { ...mariana.style, template: 'template-classic' },
};

const paulo: ResumeData = {
  ...mariana,
  personalInfo: {
    ...mariana.personalInfo,
    name: 'Paulo Henrique Lima',
    jobTitle: 'Técnico em Eletrotécnica',
    // Telefone fixo de 10 digitos: precisa gerar QR de WhatsApp valido do mesmo jeito.
    phone: '(47) 3644-9080',
    whatsappPhone: '(47) 3644-9080',
    address: 'Joinville, SC',
    linkedin: 'linkedin.com/in/paulo-lima',
  },
  style: { ...mariana.style, template: 'template-minimalist' },
};

type Fixture = {
  nome: string;
  resume: ResumeData;
  watermark?: boolean;
  /** Quantos QRs o cartao deve ter. Conferido contra o diagnostico e contra a imagem. */
  qrsEsperados: number;
};

const fixtures: Fixture[] = [
  { nome: '01-mariana-modern-2qr', resume: mariana, qrsEsperados: 2 },
  { nome: '02-carlos-classic-2qr-foto', resume: carlos, qrsEsperados: 2 },
  { nome: '03-ana-minimalist-so-whatsapp', resume: ana, qrsEsperados: 1 },
  { nome: '04-roberto-modern-so-linkedin', resume: roberto, qrsEsperados: 1 },
  { nome: '05-juliana-modern-transborda', resume: juliana, qrsEsperados: 2 },
  { nome: '06-fernanda-classic-slug-no-limite', resume: fernanda, qrsEsperados: 2 },
  { nome: '07-paulo-minimalist-fixo-10-digitos', resume: paulo, qrsEsperados: 2 },
  { nome: '08-mariana-preview-marca-dagua', resume: mariana, watermark: true, qrsEsperados: 2 },
];

// ---------------------------------------------------------------------------
// Leitura da pagina rasterizada
// ---------------------------------------------------------------------------

type Cinza = { data: Uint8Array; largura: number; altura: number };

/** Rasteriza a pagina 1 com o Poppler e devolve a imagem em tons de cinza. */
const rasterizarPagina1 = async (pdf: string, dpi: number): Promise<Cinza> => {
  const prefixo = path.join(SAIDA, `.raster-${path.basename(pdf, '.pdf')}-${dpi}`);
  execFileSync('pdftoppm', ['-r', String(dpi), '-f', '1', '-l', '1', '-png', pdf, prefixo], { stdio: 'pipe' });
  const png = `${prefixo}-1.png`;
  const { data, info } = await sharp(png).greyscale().raw().toBuffer({ resolveWithObject: true });
  rmSync(png, { force: true });
  return { data: new Uint8Array(data), largura: info.width, altura: info.height };
};

/** Recorte da pagina, guardando a origem para converter as medidas de volta ao papel. */
type Recorte = Cinza & { x: number; y: number };

const recortar = (img: Cinza, x0: number, y0: number, w: number, h: number): Recorte => {
  const xi = Math.max(0, Math.round(x0));
  const yi = Math.max(0, Math.round(y0));
  const largura = Math.min(Math.round(w), img.largura - xi);
  const altura = Math.min(Math.round(h), img.altura - yi);
  const data = new Uint8Array(largura * altura);
  for (let y = 0; y < altura; y += 1) {
    for (let x = 0; x < largura; x += 1) data[y * largura + x] = img.data[(yi + y) * img.largura + xi + x];
  }
  return { data, largura, altura, x: xi, y: yi };
};

const ESCURO = 128;
const escuroEm = (img: Cinza, x: number, y: number) =>
  x >= 0 && y >= 0 && x < img.largura && y < img.altura && img.data[y * img.largura + x] < ESCURO;

type Caixa = { x0: number; y0: number; x1: number; y1: number; modulo: number };

/**
 * Caixa do QR na pagina, derivada dos finder patterns que o proprio decodificador localizou.
 *
 * Os tres finders ficam a exatamente 3,5 modulos de cada borda, entao a distancia entre os
 * centros do de cima-esquerda e o de cima-direita vale `modulos - 7` modulos. Isso da a
 * escala real do desenho sem depender de onde eu supus que o pdfmake colocou o cartao — e
 * um erro meu de geometria nao vira medicao errada em silencio.
 */
const caixaPelosFinders = (loc: any, modulos: number, recorte: Recorte): Caixa | null => {
  const e = loc?.topLeftFinderPattern;
  const d = loc?.topRightFinderPattern;
  const b = loc?.bottomLeftFinderPattern;
  if (!e || !d || !b) return null;
  const passo = (Math.hypot(d.x - e.x, d.y - e.y) + Math.hypot(b.x - e.x, b.y - e.y)) / 2;
  const modulo = passo / (modulos - 7);
  const x0 = recorte.x + e.x - 3.5 * modulo;
  const y0 = recorte.y + e.y - 3.5 * modulo;
  return { x0, y0, x1: x0 + modulos * modulo, y1: y0 + modulos * modulo, modulo };
};

/**
 * Zona de silencio medida na PAGINA inteira: quanto papel branco existe de fato ao redor do
 * QR. Medir dentro do recorte responderia sobre o recorte, nao sobre a folha.
 */
const zonaDeSilencio = (pagina: Cinza, caixa: Caixa) => {
  const x0 = Math.round(caixa.x0); const y0 = Math.round(caixa.y0);
  const x1 = Math.round(caixa.x1); const y1 = Math.round(caixa.y1);
  const limite = Math.ceil(caixa.modulo * 12); // alem de 12 modulos a resposta ja nao muda nada
  /**
   * A varredura comeca meio modulo fora da borda nominal. A caixa vem extrapolada dos
   * finders e erra por fracao de pixel; sem essa folga, o proprio modulo escuro da borda do
   * simbolo era contado como vizinho e a zona saia 0 — defeito da medicao, nao do documento.
   */
  const inicio = Math.max(1, Math.round(0.5 * caixa.modulo));
  const varrer = (eixo: 'x' | 'y', sentido: -1 | 1) => {
    for (let d = inicio; d <= limite; d += 1) {
      if (eixo === 'x') {
        const x = sentido < 0 ? x0 - d : x1 + d;
        for (let y = y0; y <= y1; y += 1) if (escuroEm(pagina, x, y)) return d;
      } else {
        const y = sentido < 0 ? y0 - d : y1 + d;
        for (let x = x0; x <= x1; x += 1) if (escuroEm(pagina, x, y)) return d;
      }
    }
    return limite;
  };
  const lados = {
    esquerda: varrer('x', -1), direita: varrer('x', 1),
    acima: varrer('y', -1), abaixo: varrer('y', 1),
  };
  const px = Math.min(lados.esquerda, lados.direita, lados.acima, lados.abaixo);
  const apertado = (Object.keys(lados) as Array<keyof typeof lados>).filter(k => lados[k] === px);
  return { px, modulos: px / caixa.modulo, lados, apertado };
};

/**
 * Larguras dos modulos lidas no padrao de temporizacao — a fileira 6 do QR, que alterna
 * preto e branco de modulo em modulo. E a medida direta da uniformidade do desenho: era ali
 * que o QR vetorial se traia, com colunas de larguras diferentes.
 */
const larguraDosModulos = (pagina: Cinza, caixa: Caixa, modulos: number) => {
  const y = Math.round(caixa.y0 + 6.5 * caixa.modulo);
  if (y < 0 || y >= pagina.altura) return null;
  const xi = Math.round(caixa.x0 + 8 * caixa.modulo);
  const xf = Math.round(caixa.x0 + (modulos - 8) * caixa.modulo);
  if (xf - xi < 3) return null;
  const corridas: number[] = [];
  let atual = 0; let anterior: boolean | null = null;
  for (let x = xi; x < xf; x += 1) {
    const escuro = escuroEm(pagina, x, y);
    if (anterior === null) { anterior = escuro; atual = 1; continue; }
    if (escuro === anterior) atual += 1;
    else { corridas.push(atual); atual = 1; anterior = escuro; }
  }
  if (atual > 0) corridas.push(atual);
  // A primeira e a ultima corrida sao aparadas pelos limites da varredura.
  const miolo = corridas.slice(1, -1);
  if (miolo.length < 3) return null;
  return { esperado: caixa.modulo, minimo: Math.min(...miolo), maximo: Math.max(...miolo), corridas: miolo.length };
};

// ---------------------------------------------------------------------------
// Geometria do cartao, derivada da producao (nao copiada)
// ---------------------------------------------------------------------------

const celulaDoQr = (indice: number, cardWidth: number, right: number) => {
  const larguraDaCelula = QR_BOX.size + QR_BOX.padding; // paddingLeft + paddingRight = padding
  const esquerdaDaTabela = A4.width - right - cardWidth;
  return { x: esquerdaDaTabela + indice * larguraDaCelula, largura: larguraDaCelula };
};

// ---------------------------------------------------------------------------
// Corrida
// ---------------------------------------------------------------------------

// Limpa os arquivos, nao a pasta: no Windows um shell com o cwd ali dentro trava o `rmdir`.
mkdirSync(SAIDA, { recursive: true });
for (const arquivo of readdirSync(SAIDA)) rmSync(path.join(SAIDA, arquivo), { force: true });

let qrsDecodificados = 0;
let paginasRasterizadas = 0;
const linhasDoRelatorio: string[] = [];

for (const fixture of fixtures) {
  console.log(`\n${fixture.nome}`);
  const resultado = await renderResumePdf({
    resume: fixture.resume,
    options: { source: 'fixture', includeDiagnostics: true, watermark: fixture.watermark },
  });
  const arquivo = path.join(SAIDA, `${fixture.nome}.pdf`);
  writeFileSync(arquivo, Buffer.from(resultado.pdfBase64, 'base64'));

  const diag = resultado.diagnostics;
  const zonaSegura = diag.qr.safeZone as any;
  console.log(`  ${resultado.pageCount} pagina(s), ${(resultado.byteLength / 1024).toFixed(0)} KB, template ${diag.template}, estrategia ${diag.qrStrategy ?? '-'}`);

  if (diag.qr.count !== fixture.qrsEsperados) {
    fail(`${fixture.nome}: o diagnostico traz ${diag.qr.count} QR(s), esperava ${fixture.qrsEsperados}.`);
    continue;
  }

  // URLs que cada QR tem de conter, na ordem em que o rodape as desenha (LinkedIn, WhatsApp).
  const esperadas: string[] = [];
  const linkedin = fixture.resume.style?.showLinkedinQr !== false ? buildLinkedinQrUrl(fixture.resume.personalInfo?.linkedin) : '';
  const whatsapp = fixture.resume.style?.showQRCode
    ? buildWhatsappQrUrl(fixture.resume.personalInfo?.whatsappPhone || fixture.resume.personalInfo?.phone) : '';
  // Ordem do rodape, lida de `getQrItems`: LinkedIn primeiro, WhatsApp depois.
  if (linkedin) esperadas.push(linkedin);
  if (whatsapp) esperadas.push(whatsapp);

  if (esperadas.length !== fixture.qrsEsperados) {
    fail(`${fixture.nome}: montei ${esperadas.length} URL(s) de referencia para ${fixture.qrsEsperados} QR(s).`);
    continue;
  }

  for (const dpi of DPIS) {
    const pagina = await rasterizarPagina1(arquivo, dpi);
    paginasRasterizadas += 1;
    const ptParaPx = dpi / 72;

    for (let i = 0; i < esperadas.length; i += 1) {
      const esperado = esperadas[i];
      const modulos = QRCode.create(esperado, { errorCorrectionLevel: QR_ERROR_CORRECTION }).modules.size;
      const celula = celulaDoQr(i, zonaSegura.cardWidth || zonaSegura.width, zonaSegura.right);
      const topoDoCartao = A4.height - zonaSegura.bottom - (zonaSegura.cardHeight || 0);

      const recorte = recortar(
        pagina,
        celula.x * ptParaPx,
        topoDoCartao * ptParaPx,
        celula.largura * ptParaPx,
        (zonaSegura.cardHeight || 0) * ptParaPx,
      );

      const rgba = new Uint8ClampedArray(recorte.largura * recorte.altura * 4);
      for (let p = 0; p < recorte.data.length; p += 1) {
        rgba[p * 4] = recorte.data[p]; rgba[p * 4 + 1] = recorte.data[p];
        rgba[p * 4 + 2] = recorte.data[p]; rgba[p * 4 + 3] = 255;
      }
      const leitura = jsQR(rgba, recorte.largura, recorte.altura);
      const lido = leitura?.data ?? null;
      qrsDecodificados += 1;

      const rotulo = `  ${String(dpi).padStart(3)}dpi QR${i + 1} (${modulos} mod)`;
      if (lido !== esperado) {
        fail(`${fixture.nome} @${dpi}dpi QR${i + 1}: leu ${lido === null ? 'NADA' : `"${lido}"`}, esperava "${esperado}".`);
        console.log(`${rotulo}: FALHOU na leitura`);
        continue;
      }

      const caixa = caixaPelosFinders(leitura!.location, modulos, recorte);
      if (!caixa) {
        fail(`${fixture.nome} @${dpi}dpi QR${i + 1}: o decodificador nao devolveu os finder patterns; sem eles nao ha o que medir.`);
        continue;
      }

      const ladoMm = ((modulos * caixa.modulo) / ptParaPx) * PT_TO_MM;
      const mmPorModulo = ladoMm / modulos;
      const quieto = zonaDeSilencio(pagina, caixa);
      const modulosPx = larguraDosModulos(pagina, caixa, modulos);

      console.log(
        `${rotulo}: OK`
        + ` | ${ladoMm.toFixed(1)}mm (${mmPorModulo.toFixed(3)} mm/mod)`
        + ` | zona silenciosa ${quieto.modulos.toFixed(1)} mod (${quieto.apertado.join('/')};`
        + ` e${(quieto.lados.esquerda / caixa.modulo).toFixed(1)} d${(quieto.lados.direita / caixa.modulo).toFixed(1)}`
        + ` c${(quieto.lados.acima / caixa.modulo).toFixed(1)} b${(quieto.lados.abaixo / caixa.modulo).toFixed(1)})`
        + (modulosPx ? ` | modulo ${modulosPx.minimo}-${modulosPx.maximo}px (nominal ${modulosPx.esperado.toFixed(2)})` : ' | temporizacao nao medida'),
      );

      linhasDoRelatorio.push([fixture.nome, dpi, i + 1, modulos, 'ok',
        ladoMm.toFixed(2), mmPorModulo.toFixed(3), quieto.modulos.toFixed(2),
        modulosPx ? `${modulosPx.minimo}-${modulosPx.maximo}` : '-'].join(','));

      /**
       * Zona de silencio e uniformidade so sao medidas onde ha pixels para medir.
       *
       * Abaixo de 4px por modulo o antialiasing do rasterizador mistura a borda do simbolo
       * com o papel: a 110dpi um unico pixel cinza vizinho vira "zona de silencio de 0,4
       * modulo", que e defeito da regua e nao do documento. A leitura, essa sim, e conferida
       * nas tres resolucoes — e o que interessa ao usuario.
       */
      if (caixa.modulo < 4) continue;
      medicoesFinas += 1;

      const zonaEmModulos = quieto.modulos;

      // O QR desenhado tem de ter o tamanho que a producao promete (QR_BOX.size em pt).
      const ladoEsperadoMm = QR_BOX.size * PT_TO_MM;
      if (Math.abs(ladoMm - ladoEsperadoMm) > 0.6) {
        fail(`${fixture.nome} @${dpi}dpi QR${i + 1}: desenhado com ${ladoMm.toFixed(1)}mm, mas QR_BOX.size pede ${ladoEsperadoMm.toFixed(1)}mm.`);
      }

      if (zonaEmModulos < QUIET_ZONE_REGRESSAO) {
        fail(`${fixture.nome} @${dpi}dpi QR${i + 1}: zona de silencio de ${zonaEmModulos.toFixed(1)} modulos (${quieto.apertado.join('/')}), abaixo do piso medido de ${QUIET_ZONE_REGRESSAO}.`);
      } else if (zonaEmModulos < QUIET_ZONE_NORMA) {
        avisos.push(`${fixture.nome} @${dpi}dpi QR${i + 1}: zona de silencio de ${zonaEmModulos.toFixed(1)} modulos ${quieto.apertado.join('/')} (a norma pede ${QUIET_ZONE_NORMA}).`);
      }

      /**
       * Uniformidade dos modulos: tolerancia de +-1,3px sobre o nominal.
       *
       * Um pixel de variacao e inerente a qualquer rasterizacao — a borda do modulo cai no
       * meio de um pixel e o rasterizador tem de escolher um lado. O que o desenho vetorial
       * do pdfmake produzia era outra coisa: erro acumulado ao longo da fileira, com corridas
       * de 2 a 10px onde o nominal era 4,5. A prova por mutacao esta no cabecalho da suite.
       */
      if (modulosPx) {
        const folga = 1.3;
        if (modulosPx.minimo < modulosPx.esperado - folga || modulosPx.maximo > modulosPx.esperado + folga) {
          fail(`${fixture.nome} @${dpi}dpi QR${i + 1}: modulos de ${modulosPx.minimo} a ${modulosPx.maximo}px para um nominal de ${modulosPx.esperado.toFixed(2)}px; o desenho saiu irregular.`);
        }
      }
    }
  }
}

writeFileSync(path.join(SAIDA, 'medicoes.csv'),
  ['fixture,dpi,qr,modulos,leitura,lado_mm,mm_por_modulo,zona_silenciosa_modulos,modulo_px', ...linhasDoRelatorio].join('\n'));

console.log('');
exigirVivacidade(fail, 'paginas rasterizadas', paginasRasterizadas, fixtures.length * DPIS.length);
exigirVivacidade(fail, 'QRs decodificados da pagina', qrsDecodificados, 30);
exigirVivacidade(fail, 'medicoes de zona de silencio e uniformidade', medicoesFinas, 14);

if (avisos.length) {
  console.log(`AVISOS (${avisos.length}) — leem hoje, mas com folga menor que a norma:`);
  avisos.forEach(m => console.log(`  ! ${m}`));
  console.log('');
}

if (falhas.length) {
  console.error(`\npdf-qr-e2e: ${falhas.length} falha(s).`);
  falhas.forEach(m => console.error(`  - ${m}`));
  process.exit(1);
}
console.log(`pdf-qr-e2e: ${qrsDecodificados} leituras, todas corretas. PDFs em ${SAIDA}`);
