import { logServerError } from '../server/http/safeLogging.js';
import { validateRequestBodySize as safeBodySize } from '../server/http/guards.js';
import { protectRequest, limitSetting, safeRequestError } from '../server/http/requestSecurity.js';
import type { VercelRequest, VercelResponse } from '../server/http/vercelTypes.js';
import { cleanPrompt, generateTextWithAI } from '../server/ai/client.js';
import { buildEnhancementMessages, type EnhanceTextTask } from '../server/ai/prompts.js';
import { cleanModelText, getSafeErrorMessage, hasStrongCliche, hasWeakExperienceLead } from '../server/ai/validation.js';
import { handleVelChat } from '../server/ai/velChat.js';
import { handleTranscribeAudio } from '../server/ai/transcribe.js';

const isEnhanceTask = (value: unknown): value is EnhanceTextTask => (
  value === 'summary' || value === 'experience_description' || value === 'generate_experience_description' || value === 'full_review'
);

const getMaxLengthForTask = (task: EnhanceTextTask | 'legacy') => (
  task === 'full_review' ? 10000 : task === 'summary' ? 1000 : 1500
);

const hasUsefulSummaryContext = (context: unknown) => {
  if (!context || typeof context !== 'object') return false;
  const record = context as Record<string, unknown>;
  const jobTitle = cleanPrompt(record.jobTitle, 200);
  const experiences = Array.isArray(record.experiences) ? record.experiences : [];

  return Boolean(jobTitle) || experiences.some((experience) => {
    if (!experience || typeof experience !== 'object') return false;
    const item = experience as Record<string, unknown>;
    return Boolean(
      cleanPrompt(item.jobTitle, 120)
      || cleanPrompt(item.company, 120)
      || cleanPrompt(item.description, 600),
    );
  });
};

const hasUsefulExperienceContext = (context: unknown) => {
  if (!context || typeof context !== 'object') return false;
  const record = context as Record<string, unknown>;
  return Boolean(cleanPrompt(record.jobTitle, 200) || cleanPrompt(record.company, 200));
};

const hasUsefulReviewContext = (context: unknown) => {
  if (!context || typeof context !== 'object') return false;
  const record = context as Record<string, unknown>;
  const personalInfo = typeof record.personalInfo === 'object' && record.personalInfo
    ? record.personalInfo as Record<string, unknown>
    : {};
  const name = cleanPrompt(personalInfo.name, 120);
  const jobTitle = cleanPrompt(personalInfo.jobTitle, 160);
  const summary = cleanPrompt(record.summary, 1200);
  const skills = Array.isArray(record.skills) ? record.skills : [];
  const experiences = Array.isArray(record.experiences) ? record.experiences : [];

  const hasSkills = skills.some((skill) => cleanPrompt(skill, 120));
  const hasExperienceContext = experiences.some((experience) => {
    if (!experience || typeof experience !== 'object') return false;
    const item = experience as Record<string, unknown>;
    return Boolean(
      cleanPrompt(item.jobTitle, 160)
      || cleanPrompt(item.company, 160)
      || cleanPrompt(item.description, 800),
    );
  });

  return Boolean(name || jobTitle || summary || hasSkills || hasExperienceContext);
};

const getQualityFeedback = (task: EnhanceTextTask | 'legacy', value: string) => {
  const issues: string[] = [];
  if (hasStrongCliche(value)) {
    issues.push('Remova cliches fortes e troque por fatos observaveis do texto/contexto.');
  }
  if ((task === 'experience_description' || task === 'generate_experience_description') && hasWeakExperienceLead(value)) {
    issues.push('Reescreva com verbo de acao especifico no inicio, sem "responsavel por", "ajudei", "participei" ou primeira pessoa.');
  }
  return issues.length ? `${issues.join(' ')} Nao invente novas informacoes.` : '';
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ message: 'Method Not Allowed' });

  // Conversa da Vel (DeepSeek): aqui dentro porque o projeto ja usa as 12 funcoes da Vercel.
  if (req.body?.task === 'vel_chat') return handleVelChat(req, res);
  // Ditado por voz (Whisper no Groq): mesma razao — nao ha funcao sobrando no plano.
  if (req.body?.task === 'transcribe_audio') return handleTranscribeAudio(req, res);

  try {
    if (req.body?.task !== 'vel_chat' && req.body?.task !== 'transcribe_audio') await protectRequest(req, 'enhance', limitSetting('ENHANCE_RATE_LIMIT_PER_HOUR', 60));
    if (!safeBodySize(req.body) && req.body?.task !== 'transcribe_audio') return res.status(413).json({ message: 'Pedido muito grande.' });
    const requestedTask = req.body?.task;
    const task: EnhanceTextTask | 'legacy' = isEnhanceTask(requestedTask) ? requestedTask : 'legacy';
    const rawText = task === 'legacy' ? req.body?.prompt : req.body?.text;
    const text = cleanPrompt(rawText, task === 'summary' ? 3000 : 5000);
    const context = req.body?.context && typeof req.body.context === 'object' ? req.body.context : {};

    if (!text && !(task === 'summary' && hasUsefulSummaryContext(context)) && !(task === 'generate_experience_description' && hasUsefulExperienceContext(context)) && !(task === 'full_review' && hasUsefulReviewContext(context))) {
      return res.status(400).json({ message: 'Texto para aprimoramento e obrigatorio.' });
    }
    if (requestedTask && task === 'legacy') return res.status(400).json({ message: 'Tarefa de IA invalida.' });

    const generate = (feedback?: string) => generateTextWithAI({
      messages: buildEnhancementMessages(task, text, context, feedback),
      temperature: 0.3,
      topP: 0.95,
      maxTokens: task === 'full_review' ? 4096 : 2048,
      responseFormat: task === 'full_review' ? 'json_object' : undefined,
      thinking: 'disabled',
    });

    let enhancedText = task === 'full_review'
      ? await generate() // Skip cleanModelText for JSON responses
      : cleanModelText(await generate(), getMaxLengthForTask(task));

    if (task !== 'full_review') {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const feedback = getQualityFeedback(task, enhancedText);
        if (!feedback) break;
        enhancedText = cleanModelText(await generate(feedback), getMaxLengthForTask(task));
      }
    }

    if (!enhancedText) throw new Error('AI_TEXT_EMPTY');

    return res.status(200).json({ text: enhancedText });
  } catch (error: any) {
    if (error?.status === 429 || error?.status === 503) { const safe = safeRequestError(error); return res.status(safe.status).json({ message: safe.message }); }
    logServerError('[enhance-text]', { message: getSafeErrorMessage(error) });
    return res.status(error?.message === 'RESOURCE_EXHAUSTED' ? 429 : 500).json({
      message: error?.message === 'RESOURCE_EXHAUSTED'
        ? 'Muitas solicitacoes no momento. Tente novamente em 1 minuto.'
        : 'Nao foi possivel processar o texto no momento.',
    });
  }
}
