import { safeRequestError } from '../server/http/requestSecurity.js';
import { logServerError } from '../server/http/safeLogging.js';
import type { VercelRequest, VercelResponse } from '../server/http/vercelTypes.js';
import { dentroDoLimite, ipDaRequisicao, tokenDeServicoValido } from '../server/http/protection.js';
import { ANALYZE_SERVER_MAX_BODY_BYTES } from '../shared/analyzeLimits.js';
import {detectImportedSocials} from '../shared/importSocials.js';
import { cleanPrompt, generateTextWithAI, generateVisionWithGemini, isProviderFailure } from '../server/ai/client.js';
import { buildExtractionMessages, OCR_VISUAL_PROMPT, type AnalyzeResumeMode } from '../server/ai/prompts.js';
import {
  analyzeResumeEvidence,
  getSafeErrorMessage,
  hasStrongCliche,
  parseJsonResponse,
  sanitizeResumeData,
  sanitizeWorkExperiences,
  type ResumeEvidence,
  type SanitizeStats,
  type SanitizedExperience,
  type SanitizedResumeData,
} from '../server/ai/validation.js';

const TEXT_MIME_TYPE = 'text/plain';

/**
 * Limite por hora para quem NAO se identifica como servico (0 desliga).
 * 20/hora e folgado para uso humano: uma pessoa importa 1 ou 2 documentos.
 */
const LIMITE_POR_HORA = Number.parseInt(process.env.ANALYZE_RATE_LIMIT_PER_HOUR ?? '20', 10);

/**
 * Teto de corpo, em bytes. A Vercel ja corta em ~4,5 MB; aqui a mensagem e clara.
 *
 * O padrao vem de `shared/analyzeLimits.ts`, ao lado do teto do navegador: o servidor
 * precisa aceitar tudo o que o cliente deixa enviar. Valor invalido na variavel cai no
 * padrao — antes, `NaN` desligava o teto em silencio.
 */
const MAX_BODY_BYTES = (() => {
  const configurado = Number.parseInt(process.env.ANALYZE_MAX_BODY_BYTES ?? '', 10);
  return Number.isFinite(configurado) && configurado > 0 ? configurado : ANALYZE_SERVER_MAX_BODY_BYTES;
})();

const SUPPORTED_VISION_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const getAnalyzeMode = (value: unknown): AnalyzeResumeMode => {
  if (value == null || value === '') return 'full_resume';
  if (value === 'full_resume' || value === 'work_experience_only') return value;
  throw new Error('INVALID_ANALYZE_MODE');
};

const getSupportedMimeType = (value: unknown) => {
  const mimeType = cleanPrompt(value || TEXT_MIME_TYPE, 120).toLowerCase();
  if (mimeType === TEXT_MIME_TYPE || SUPPORTED_VISION_MIME_TYPES.has(mimeType)) return mimeType;
  throw new Error('UNSUPPORTED_MIME_TYPE');
};

const normalizePayloadList = (payload: unknown) => (
  (Array.isArray(payload) ? payload : [payload])
    .map((item) => cleanPrompt(item, 25_000_000))
    .filter(Boolean)
);

const hasAnyPersonalInfo = (data: SanitizedResumeData) => (
  Object.entries(data.personalInfo)
    .filter(([key]) => key !== 'profilePicture')
    .some(([, value]) => Boolean(String(value || '').trim()))
);

const removeUnsupportedDescriptions = <T extends { experiences: SanitizedExperience[] }>(
  result: T,
  evidence: ResumeEvidence,
): T => {
  // Preserve descriptions whenever the source has an experience section,
  // activity evidence, or visible description paragraphs.
  if (evidence.hasExperienceSection || evidence.hasActivityEvidence || evidence.hasExperienceDescriptions) return result;

  // Only strip descriptions when the document is clearly a contract/CTPS
  // with no activity text at all (e.g. only employer, role, and dates).
  if (!evidence.hasEmploymentEvidence) return result;

  return {
    ...result,
    experiences: result.experiences.map((experience) => ({
      ...experience,
      description: '',
    })),
  };
};

const buildExtractionMeta = (
  result: SanitizedResumeData | { experiences: SanitizedExperience[] },
  mode: AnalyzeResumeMode,
) => {
  const expWithDesc = result.experiences.filter((e) => e.description.trim().length > 0);
  const expWithoutDesc = result.experiences.filter((e) => !e.description.trim());
  const fullResult = mode === 'full_resume' ? (result as SanitizedResumeData) : null;

  return {
    experiencesWithDescription: expWithDesc.length,
    experiencesWithoutDescription: expWithoutDesc.length,
    hasSummary: fullResult ? Boolean(fullResult.summary.trim()) : false,
    summaryLength: fullResult ? fullResult.summary.trim().length : 0,
    // Avisos (nao bloqueiam a importacao) — uteis para sugerir reescrita depois.
    summaryHasCliche: fullResult ? hasStrongCliche(fullResult.summary) : false,
    descriptionClicheCount: result.experiences.filter((experience) => hasStrongCliche(experience.description)).length,
  };
};

/**
 * Conteudo utilizavel de verdade — o criterio do invariante final.
 *
 * `hasStructuredData` responde "veio algum campo?", o que basta para a regra de bloqueio
 * ("a resposta veio vazia"). Para ENTREGAR o resultado sem bloquear a exigencia e maior: um
 * objeto so com o nome, sem resumo, experiencias, formacao, cursos, idiomas ou skills, nao e
 * um curriculo importado — e uma tela em branco com o nome preenchido. Esse caso continua
 * falhando com mensagem acionavel.
 */
const temConteudoUtilizavel = (fullResult: SanitizedResumeData) => (
  fullResult.experiences.length > 0
  || fullResult.education.length > 0
  || fullResult.courses.length > 0
  || fullResult.languages.length > 0
  || fullResult.skills.length > 0
  || Boolean(fullResult.summary.trim())
);

const hasStructuredData = (fullResult: SanitizedResumeData) => (
  hasAnyPersonalInfo(fullResult)
  || Boolean(fullResult.summary)
  || fullResult.experiences.length > 0
  || fullResult.education.length > 0
  || fullResult.courses.length > 0
  || fullResult.languages.length > 0
  || fullResult.skills.length > 0
);

/**
 * Separacao entre BLOQUEIO e AVISO — o nucleo da robustez desta validacao.
 *
 * Bloqueio pede nova tentativa ao modelo: o documento mostra que existe dado e a extracao
 * veio vazia NAQUELA dimensao. Repetir tem chance real de corrigir.
 *
 * Aviso nunca bloqueia: sao heuristicas de contagem (quantos cursos, quantas descricoes) e
 * de forma (degree vazio, cliche). Repetir nao resolve — o modelo ja devolveu o documento
 * fielmente, e "extraia mais" so se cumpre inventando dado, que a mesma mensagem proibe.
 * Foi assim que um curriculo sem secao de cursos tomava 422: "Analista de ReCURSOS Humanos"
 * mais dois anos no bloco de cabecalho alimentavam a contagem de cursos.
 */
const getExtractionIssues = (
  mode: AnalyzeResumeMode,
  result: SanitizedResumeData | { experiences: SanitizedExperience[] },
  evidence: ResumeEvidence,
): { retry: string[]; warn: string[] } => {
  const retry: string[] = [];
  const warn: string[] = [];
  const experienceDescriptionCount = result.experiences.filter((experience) => Boolean(experience.description.trim())).length;
  const hasAnyExperienceDescription = experienceDescriptionCount > 0;

  if (mode === 'work_experience_only') {
    if (evidence.hasEmploymentEvidence && result.experiences.length === 0) {
      retry.push('O documento contem sinais de experiencia/contrato, mas nenhuma experiencia foi extraida.');
    }

    if (evidence.hasExperienceDescriptions && result.experiences.length > 0 && !hasAnyExperienceDescription) {
      retry.push('O documento contem descricoes/atividades visiveis em experiencias, mas as descricoes vieram vazias.');
    }

    if (evidence.experienceDescriptionCount > 1 && experienceDescriptionCount < Math.min(evidence.experienceDescriptionCount, result.experiences.length)) {
      retry.push('O documento contem multiplas descricoes de experiencias, mas parte delas nao foi extraida.');
    }

    return { retry, warn };
  }

  const fullResult = result as SanitizedResumeData;

  if (evidence.hasResumeEvidence && !hasStructuredData(fullResult)) {
    retry.push('O documento contem dados de curriculo, mas a resposta estruturada veio vazia.');
  }

  if (evidence.hasEmploymentEvidence && fullResult.experiences.length === 0) {
    retry.push('O documento contem sinais de experiencia/contrato, mas nenhuma experiencia foi extraida.');
  }

  if (evidence.hasSummaryEvidence && !fullResult.summary.trim()) {
    retry.push('O documento contem resumo profissional visivel, mas summary veio vazio.');
  }

  if (evidence.hasEducationEvidence && fullResult.education.length === 0) {
    retry.push('O documento contem formacao academica, mas nenhuma formacao foi extraida.');
  }

  if (evidence.hasCoursesEvidence && fullResult.courses.length === 0) {
    retry.push('O documento contem cursos complementares/certificacoes, mas courses veio vazio.');
  }

  if (evidence.hasPersonalContactEvidence && !hasAnyPersonalInfo(fullResult)) {
    retry.push('O documento contem contatos/dados pessoais, mas personalInfo veio vazio.');
  }

  if (evidence.hasExperienceDescriptions && fullResult.experiences.length > 0 && !hasAnyExperienceDescription) {
    retry.push('O documento contem descricoes/atividades visiveis em experiencias, mas as descricoes vieram vazias.');
  }

  if (evidence.experienceDescriptionCount > 1 && experienceDescriptionCount < Math.min(evidence.experienceDescriptionCount, fullResult.experiences.length)) {
    retry.push('O documento contem multiplas descricoes de experiencias, mas parte delas nao foi extraida.');
  }

  if (evidence.hasEducationDegreeEvidence && fullResult.education.length > 0 && !fullResult.education.some((education) => education.degree.trim())) {
    retry.push('O documento contem nome de curso/formacao, mas education.degree veio vazio.');
  }

  /**
   * A contagem de cursos e o unico item SÓ de aviso.
   *
   * Ela conta ANOS citados na secao, nao cursos: "Tecnico em Informatica - SENAI 2019 - 2021"
   * vale 2 e e um curso so. Repetir a extracao nao tem como satisfazer essa conta — o modelo
   * teria de inventar um curso — entao ela nunca pede nova tentativa nem, muito menos,
   * bloqueia a importacao. Fica visivel em `_meta.warnings` para quem quiser conferir.
   */
  if (evidence.coursesItemCount > 1 && fullResult.courses.length < evidence.coursesItemCount) {
    warn.push('A secao de cursos cita mais anos do que cursos extraidos; confira se algum curso ficou de fora.');
  }

  // Cliches NAO bloqueiam a importacao: a extracao deve ser fiel ao documento, entao
  // pedir que o modelo "reescreva" o resumo cria um loop impossivel — ele devolve o texto
  // original e a validacao falha sempre, mesmo com o arquivo perfeitamente legivel.
  // O sinal continua disponivel em `_meta.summaryHasCliche` / `descriptionClicheCount`
  // para quem quiser oferecer a reescrita (fluxo de `enhance-text`).
  return { retry, warn };
};

/**
 * Orcamento de tempo da importacao inteira (OCR + extracao).
 *
 * `vercel.json` da 60s para as funcoes de `api/`. Este prazo de 45s garante que uma nova
 * tentativa so comece se couber no orcamento, para o pior caso virar uma resposta 5xx legivel
 * em vez de um 504 sem corpo JSON — que a interface nao consegue nem explicar ao usuario.
 * Repetir tem custo: tres tentativas de OCR (esperas de 2s e 4s) mais tres extracoes passam
 * dos 30s com folga, e a medicao em producao deu 26s num unico import.
 */
const ANALYZE_TIME_BUDGET_MS = 45_000;

const callDeepSeekExtraction = async (
  sourceText: string,
  mode: AnalyzeResumeMode,
  feedback?: string,
  prazo?: number,
) => (
  generateTextWithAI({
    messages: buildExtractionMessages(mode, sourceText, feedback),
    temperature: 0.1,
    maxTokens: mode === 'work_experience_only' ? 3000 : 8000,
    responseFormat: 'json_object',
    thinking: 'disabled',
  }, 3, prazo)
);

const extractStructuredDataWithDeepSeek = async (sourceText: string, mode: AnalyzeResumeMode, prazo?: number) => {
  const cleanedSource = cleanPrompt(sourceText, 60000);
  const evidence = analyzeResumeEvidence(cleanedSource);
  let feedback: string | undefined;
  let ultimoResultado: SanitizedResumeData | { experiences: SanitizedExperience[] } | null = null;
  let ultimosAvisos: string[] = [];
  let descricoesRemovidas = 0;
  let skillsDescartadas: string[] = [];

  for (let attempt = 0; attempt < 3; attempt += 1) {
    // Sempre tenta a primeira vez; so a REPETICAO respeita o orcamento, porque o usuario
    // prefere um resultado parcial dentro do prazo a um erro por estouro do limite.
    if (attempt > 0 && prazo !== undefined && Date.now() >= prazo) break;
    /**
     * A chamada ao provedor fica FORA do try de conteudo, de proposito.
     *
     * Erro de rede/provedor nao e problema do arquivo. Quando ele caia no mesmo catch da
     * validacao, o usuario recebia 422 mandando "enviar um PDF mais legivel" por causa de
     * uma indisponibilidade nossa. Agora propaga como AI_PROVIDER_FAILED e o handler
     * responde 5xx com mensagem de servico.
     */
    let jsonString: string;
    try {
      jsonString = await callDeepSeekExtraction(cleanedSource, mode, feedback, prazo);
    } catch (error) {
      const mensagem = getSafeErrorMessage(error);
      if (mensagem === 'RESOURCE_EXHAUSTED') throw error;
      if (isProviderFailure(mensagem)) throw error;
      throw new Error(`AI_PROVIDER_FAILED: ${mensagem}`);
    }

    // Contadores proprios por tentativa: sem isto a mesma skill descartada era contada de
    // novo a cada repeticao e `_meta.droppedClicheSkills` saia duplicado.
    const stats: SanitizeStats = { droppedClicheSkills: [] };

    try {
      const parsed = parseJsonResponse(jsonString);
      const sanitized = mode === 'work_experience_only'
        ? { experiences: sanitizeWorkExperiences(parsed) }
        : sanitizeResumeData(parsed, stats);
      const descricoesAntes = sanitized.experiences.filter((experience) => experience.description.trim()).length;
      const result = removeUnsupportedDescriptions(sanitized, evidence);
      const { retry, warn } = getExtractionIssues(mode, result, evidence);

      ultimoResultado = result;
      ultimosAvisos = [...warn, ...retry];
      descricoesRemovidas = descricoesAntes - result.experiences.filter((experience) => experience.description.trim()).length;
      skillsDescartadas = stats.droppedClicheSkills;

      if (retry.length === 0) {
        return { result, warnings: warn, droppedClicheSkills: skillsDescartadas, strippedDescriptions: descricoesRemovidas };
      }

      feedback = [
        `A resposta anterior falhou na validacao: ${retry.join(' ')}`,
        'Retorne novamente somente JSON valido no formato esperado.',
        'Nao invente informacoes para preencher campos ausentes.',
      ].join(' ');
    } catch (error) {
      feedback = [
        `A resposta anterior nao foi JSON valido ou nao pode ser lida: ${getSafeErrorMessage(error)}.`,
        'Retorne novamente somente JSON valido no formato esperado.',
        'Nao inclua markdown, comentario ou texto fora do JSON.',
      ].join(' ');
    }
  }

  /**
   * INVARIANTE: heuristica nao bloqueia importacao.
   *
   * Se o modelo entregou conteudo utilizavel, o usuario recebe o curriculo com os avisos em
   * `_meta` — nunca um 422 culpando o arquivo. O 422 fica reservado para quando a resposta
   * nao tem NENHUM conteudo aproveitavel apos as tentativas: ai nao ha o que importar.
   */
  const entregavel = ultimoResultado !== null && (mode === 'work_experience_only'
    ? ultimoResultado.experiences.length > 0
    : temConteudoUtilizavel(ultimoResultado as SanitizedResumeData));

  if (entregavel && ultimoResultado) {
    return {
      result: ultimoResultado,
      warnings: [...ultimosAvisos, 'A extracao foi entregue com pendencias de validacao; confira os campos antes de salvar.'],
      droppedClicheSkills: skillsDescartadas,
      strippedDescriptions: descricoesRemovidas,
    };
  }

  throw new Error('AI_JSON_VALIDATION_FAILED');
};

const transcribeVisibleTextWithGemini = async (payload: unknown, mimeType: string, prazo?: number) => {
  const payloads = normalizePayloadList(payload);
  if (payloads.length === 0) throw new Error('EMPTY_VISION_PAYLOAD');
  const inlineParts = payloads
    .filter(Boolean)
    .map((data) => ({ inlineData: { mimeType, data } }));
  const parts = mimeType === 'application/pdf'
    ? [
      ...inlineParts,
      { text: OCR_VISUAL_PROMPT },
    ]
    : [
      { text: OCR_VISUAL_PROMPT },
      ...inlineParts,
    ];

  const result: any = await generateVisionWithGemini({
    contents: [
      {
        parts,
      },
    ],
    generationConfig: {
      temperature: 0,
      maxOutputTokens: 20000,
    },
  }, 3, prazo);

  const textParts = Array.isArray(result.candidates?.[0]?.content?.parts)
    ? result.candidates[0].content.parts
      .map((part: { text?: unknown }) => String(part.text || '').trim())
      .filter(Boolean)
    : [];

  return textParts.join('\n').trim();
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const started=performance.now(),timings:Record<string,number>={};
  const timing=()=>res.setHeader('Server-Timing',Object.entries(timings).map(([name,ms])=>`${name};dur=${ms.toFixed(1)}`).join(', '));
  const phase=async<T>(name:string,work:()=>Promise<T>):Promise<T>=>{const at=performance.now();try{return await work();}finally{timings[name]=performance.now()-at;}};
  if (req.method !== 'POST') return res.status(405).json({ message: 'Method Not Allowed' });

  // Teto de corpo com mensagem clara: a Vercel corta em ~4,5 MB e o usuario
  // receberia um erro de plataforma sem explicacao. Vem ANTES do limite por hora: um
  // envio recusado por tamanho nao gasta IA e nao deve consumir a cota da pessoa.
  // Mede em bytes, como o navegador mede antes de enviar.
  if (Buffer.byteLength(JSON.stringify(req.body ?? {}), 'utf8') > MAX_BODY_BYTES) {
    return res.status(413).json({
      message: 'Arquivo muito grande. Envie um PDF menor ou uma foto do curriculo.',
    });
  }

  /**
   * Protecao do endpoint publico.
   *
   * POR QUE EXISTE (verificado em 05/10/2026): este endpoint respondia 200 SEM
   * autenticacao, e cada chamada gasta Gemini + DeepSeek na conta do projeto. Um
   * script esgotando a cota deixa CLIENTE DE VERDADE sem importar.
   *
   * - token de servico valido (o bot do WhatsApp) -> passa direto, sem limite;
   * - sem token -> limite por IP, generoso, so para conter abuso;
   * - sem IP ou com banco fora -> LIBERA (nunca travar cliente por falha nossa).
   *
   * `ANALYZE_RATE_LIMIT_PER_HOUR=0` desliga sem deploy.
   */
  if (!tokenDeServicoValido(req)) {
    const permitido = await dentroDoLimite(ipDaRequisicao(req), LIMITE_POR_HORA);
    if (!permitido) {
      return res.status(429).json({
        message: 'Muitas solicitacoes em pouco tempo. Tente novamente em alguns minutos.',
      });
    }
  }

  timings.guard=performance.now()-started;
  try {
    const { payload, mimeType } = req.body || {};
    const mode = getAnalyzeMode(req.body?.mode);
    if (!payload) return res.status(400).json({ message: 'Conteudo para analise vazio.' });

    const orcamento = Date.now() + ANALYZE_TIME_BUDGET_MS;
    const safeMimeType = getSupportedMimeType(mimeType);
    let sourceText = safeMimeType === TEXT_MIME_TYPE
      ? String(payload || '')
      : await phase('ocr',()=>transcribeVisibleTextWithGemini(payload, safeMimeType, orcamento));

    if (!sourceText.trim()) throw new Error('OCR_EMPTY');
    // Hyperlinks can exist even in a PDF whose visible text needs OCR.
    const documentLinks:string[]=Array.isArray(req.body?.documentLinks)?req.body.documentLinks.slice(0,64).filter((v:unknown):v is string=>typeof v==='string'&&v.length<=2048&&/^https?:\/\//i.test(v)&&!/[\s<>]/.test(v)):[];
    // Visible résumé text gets priority. Auxiliary URLs must not consume the
    // extraction window; social detection still reads each bounded link separately.
    let extractionText=sourceText.slice(0,60000),linkBudget=Math.min(8192,60000-extractionText.length);
    for(const link of [...new Set(documentLinks)])if(link.length+1<=linkBudget){extractionText+='\n'+link;linkBudget-=link.length+1;}
    const extraction = await phase('extract',()=>extractStructuredDataWithDeepSeek(extractionText, mode, orcamento));
    const socials=mode==='full_resume'?detectImportedSocials(sourceText,documentLinks):[];
    if(mode==='full_resume'){
      const result=extraction.result as SanitizedResumeData;
      const linkedin=socials.find(s=>s.platform==='linkedin'&&s.url);
      if(linkedin?.url)result.personalInfo.linkedin=linkedin.url;
      else result.personalInfo.linkedin='';
    }
    const _meta = {
      socials,
      ...buildExtractionMeta(extraction.result, mode),
      /**
       * Avisos e perdas ficam visiveis no resultado. Antes, uma skill descartada por ser
       * cliche isolado e uma descricao removida por parecer contrato sumiam sem deixar
       * rastro: o import "dava certo" e o usuario so descobria contando os campos.
       */
      warnings: extraction.warnings,
      droppedClicheSkills: extraction.droppedClicheSkills,
      strippedDescriptions: extraction.strippedDescriptions,
    };
    timing();return res.status(200).json({ ...extraction.result, _meta });
  } catch (error: any) {
    timing();
    if (error?.message === 'VISION_MODEL_MISSING') {
      return res.status(501).json({
        message: 'Leitura de imagem/PDF escaneado precisa de um modelo visual configurado.',
      });
    }

    if (error?.message === 'VISION_KEY_RESTRICTION_REQUIRED') {
      return res.status(503).json({
        message: 'A leitura de imagens e PDFs escaneados está temporariamente indisponível. Envie um PDF com texto selecionável ou tente novamente após configurar o OCR.',
      });
    }

    if (error?.message === 'INVALID_ANALYZE_MODE') {
      return res.status(400).json({ message: 'Modo de análise inválido.' });
    }

    if (error?.message === 'EMPTY_VISION_PAYLOAD') {
      return res.status(400).json({ message: 'Conteúdo visual para análise vazio.' });
    }

    if (error?.message === 'UNSUPPORTED_MIME_TYPE') {
      return res.status(415).json({ message: 'Formato de arquivo não suportado para análise.' });
    }

    if (error?.message === 'AI_JSON_VALIDATION_FAILED') {
      return res.status(422).json({
        message: 'A IA não conseguiu estruturar dados confiáveis a partir deste arquivo. Tente enviar um PDF mais legível ou com mais texto.',
      });
    }

    if (error?.message === 'OCR_EMPTY') {
      return res.status(422).json({
        message: 'Não encontramos texto legível neste arquivo. Envie um PDF exportado com texto, ou uma imagem mais nítida e bem enquadrada.',
      });
    }

    /**
     * Falha de rede/provedor: o arquivo nao tem culpa, e o usuario precisa saber disso.
     * 502 (bad gateway) separa "o provedor de IA nao respondeu" de "erro inesperado nosso"
     * (500) e, principalmente, do 422 que manda o usuario reenviar um arquivo que estava bom.
     */
    if (isProviderFailure(String(error?.message ?? ''))) {
      logServerError('[analyze-resume-pdf] falha do provedor de IA:', getSafeErrorMessage(error));
      return res.status(502).json({
        message: 'O servico de IA nao respondeu agora. O arquivo NAO foi analisado — tente novamente em instantes.',
      });
    }

    logServerError('[analyze-resume-pdf]', { message: getSafeErrorMessage(error) });

    return res.status(error?.message === 'RESOURCE_EXHAUSTED' ? 429 : 500).json({
      message: error?.message === 'RESOURCE_EXHAUSTED'
        ? 'Muitas solicitações no momento. Tente novamente em 1 minuto.'
        : 'Erro ao processar o currículo com a IA. Tente novamente mais tarde.',
    });
  }
}
