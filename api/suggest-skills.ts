import type { VercelRequest, VercelResponse } from '../server/http/vercelTypes.js';
import { cleanPrompt, generateTextWithAI } from '../server/ai/client.js';
import { buildSkillsMessages } from '../server/ai/prompts.js';
import { getSafeErrorMessage, parseJsonResponse, sanitizeSkills } from '../server/ai/validation.js';

const REQUIRED_SKILL_COUNT = 8;
const MAX_QUALITY_ATTEMPTS = 3;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ message: 'Method Not Allowed' });

  try {
    const jobTitle = cleanPrompt(req.body?.jobTitle, 200);
    const experience = cleanPrompt(req.body?.experience, 2000);
    const existingSkills = Array.isArray(req.body?.existingSkills)
      ? req.body.existingSkills.map((skill: unknown) => cleanPrompt(skill, 80)).filter(Boolean)
      : [];

    if (!jobTitle) return res.status(400).json({ message: 'O cargo (jobTitle) e obrigatorio.' });

    const generateSkills = (acceptedSkills: string[], feedback?: string) => generateTextWithAI({
      messages: buildSkillsMessages(jobTitle, experience, [...existingSkills, ...acceptedSkills], feedback),
      temperature: 0.6,
      topP: 0.95,
      maxTokens: 900,
      responseFormat: 'json_object',
      thinking: 'disabled',
    }, 4);

    const parseSkills = (value: string, blockedSkills = existingSkills) => {
      const parsed = parseJsonResponse(value);
      const rawSkills = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as { skills?: unknown }).skills
        : [];

      return sanitizeSkills(rawSkills, {
        existingSkills: blockedSkills,
        max: REQUIRED_SKILL_COUNT,
        maxWords: 4,
      });
    };

    let skills: string[] = [];

    for (let attempt = 0; attempt < MAX_QUALITY_ATTEMPTS && skills.length < REQUIRED_SKILL_COUNT; attempt += 1) {
      const feedback = skills.length > 0
        ? [
          `Habilidades ja aceitas: ${skills.join(', ')}.`,
          `Faltam ${REQUIRED_SKILL_COUNT - skills.length} habilidades adicionais.`,
          'Gere somente novas habilidades sustentadas pelo cargo ou pela experiencia informada.',
        ].join(' ')
        : undefined;

      const extraSkills = parseSkills(await generateSkills(skills, feedback), [...existingSkills, ...skills]);

      skills = sanitizeSkills([...skills, ...extraSkills], {
        existingSkills,
        max: REQUIRED_SKILL_COUNT,
        maxWords: 4,
      });
    }

    if (skills.length < REQUIRED_SKILL_COUNT) {
      return res.status(422).json({
        message: 'A IA nao conseguiu gerar habilidades suficientes com qualidade. Tente adicionar mais detalhes de experiencia.',
        skills,
      });
    }

    return res.status(200).json({ skills });
  } catch (error: any) {
    console.error('[suggest-skills]', { message: getSafeErrorMessage(error) });
    return res.status(error?.message === 'RESOURCE_EXHAUSTED' ? 429 : 500).json({
      message: error?.message === 'RESOURCE_EXHAUSTED'
        ? 'O sistema esta com alta demanda. Tente novamente em alguns segundos.'
        : 'Nao foi possivel gerar sugestoes no momento.',
    });
  }
}
