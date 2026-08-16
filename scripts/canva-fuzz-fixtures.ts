import type { ResumeData, Style } from '../types';

/**
 * Gerador deterministico de curriculos para as auditorias de fuzz.
 * Extraido de `canva-engine-extreme-audit.ts` para que a triagem consiga reproduzir um caso
 * especifico sem rodar a bateria inteira. Nao mude as sequencias de `rand()`: os seeds das
 * falhas registradas dependem delas.
 */
export type QrMode = 'none' | 'linkedin' | 'whatsapp' | 'both' | 'invalid-phone';

export const templates: Style['template'][] = ['template-modern', 'template-classic', 'template-minimalist'];
export const qrModes: QrMode[] = ['none', 'linkedin', 'whatsapp', 'both', 'invalid-phone'];
const colors = ['#002e9e', '#0f766e', '#334155', '#0b7bd3'];

const words = [
  'desenvolvimento', 'arquitetura', 'frontend', 'backend', 'serverless', 'integrações',
  'otimização', 'performance', 'usabilidade', 'liderança', 'planejamento', 'comunicação',
  'automação', 'observabilidade', 'segurança', 'produto', 'estratégia', 'sistemas',
  'operações', 'clientes', 'C#/.NET', 'React', 'TypeScript', 'Next.js', 'AWS', 'SQL',
  'NoSQL', 'CI/CD', 'UX/UI', 'ERP', 'CRM', 'SaaS', 'API', 'microserviços',
];

const longWords = [
  'PalavraExtremamenteLongaSemEspacosParaForcarQuebraDeterministica',
  'IntegracoesDeAPIEConectoresEnterpriseMultiplataformaSemEspacos',
  'EnderecoMuitoCompridoSemSeparadoresQueCostumaCortarEmPreviewCanvas',
  'CompetenciaProfissionalLongaComCaracteresEspeciaisCSharpDotNetAWS',
];

const accented = [
  'São Paulo',
  'Belo Horizonte',
  'Divinópolis',
  'Nova Serrana',
  'João Pessoa',
  'Análise & Desenvolvimento',
  'Criação de Soluções',
];

function mulberry32(seed: number) {
  return function rand() {
    let t = seed += 0x6D2B79F5;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

const pick = <T>(rand: () => number, list: T[]) => list[Math.floor(rand() * list.length)];
const chance = (rand: () => number, probability: number) => rand() < probability;

export const requiredTextRenderBuffer = (node: { id: string; align?: string }) => {
  if (node.id.startsWith('contact-')) return 8;
  if (node.id.startsWith('skills-pill-text-')) return 6;
  if (node.id.startsWith('skills-text')) return 16;
  if (node.id.startsWith('languages-text-')) return node.id.endsWith('-label') ? 8 : 6;
  if (node.align === 'right' || node.id.includes('-date-')) return 6;
  return 8;
};

function sentence(
  rand: () => number,
  min: number,
  max: number,
  options: { period?: boolean; longWords?: number; accented?: number } = {},
) {
  const count = min + Math.floor(rand() * (max - min + 1));
  const output: string[] = [];
  for (let index = 0; index < count; index += 1) {
    if (options.longWords && chance(rand, options.longWords)) output.push(pick(rand, longWords));
    else if (options.accented && chance(rand, options.accented)) output.push(pick(rand, accented));
    else output.push(pick(rand, words));
  }
  return output.join(' ') + (options.period === false ? '' : '.');
}

function personalFor(rand: () => number, seed: number, qrMode: QrMode): ResumeData['personalInfo'] {
  const phone = seed % 3 === 0 ? '(37) 9 8411-6034' : seed % 3 === 1 ? '37984116034' : '+55 (11) 98888-7777';
  const invalidPhone = seed % 2 === 0 ? '12345' : 'telefone invalido';

  return {
    name: chance(rand, 0.10)
      ? ''
      : `${pick(rand, ['Marcos', 'Ana', 'João', 'Letícia', 'Carla', 'Rafael'])} ${pick(rand, ['Santos', 'Oliveira', 'Pereira', 'Almeida'])}${chance(rand, 0.12) ? ` ${pick(rand, longWords).slice(0, 28)}` : ''}`,
    jobTitle: chance(rand, 0.12) ? '' : sentence(rand, 2, 8, { period: false, longWords: 0.08, accented: 0.10 }),
    email: chance(rand, 0.18)
      ? ''
      : chance(rand, 0.18)
        ? 'nome.profissional.com.email.muito.longo.para.testes@subdominio.velsites.com.br'
        : 'marcos@velsites.com.br',
    phone: qrMode === 'invalid-phone' ? invalidPhone : (chance(rand, 0.16) ? '' : phone),
    whatsappPhone: chance(rand, 0.22) ? '' : (qrMode === 'invalid-phone' ? invalidPhone : phone),
    address: chance(rand, 0.22)
      ? ''
      : chance(rand, 0.20)
        ? sentence(rand, 4, 10, { period: false, longWords: 0.16, accented: 0.25 })
        : `${pick(rand, accented)}, Centro`,
    age: chance(rand, 0.25) ? '' : String(18 + Math.floor(rand() * 47)),
    maritalStatus: chance(rand, 0.25) ? '' : pick(rand, ['Solteiro(a)', 'Casado(a)', 'Divorciado(a)', 'União estável', 'Separado(a)']),
    cnh: chance(rand, 0.28) ? '' : pick(rand, ['A', 'B', 'A+B', 'C', 'D', 'Não possuo']),
    linkedin: qrMode === 'linkedin' || qrMode === 'both'
      ? chance(rand, 0.5)
        ? 'linkedin.com/in/profissional-teste-extremo'
        : 'https://www.linkedin.com/in/profissional-teste-extremo'
      : '',
    profilePicture: chance(rand, 0.45) ? '/perfil.png' : '',
  };
}

export function resumeFor(template: Style['template'], qrMode: QrMode, seed: number): ResumeData {
  const rand = mulberry32(seed + template.length * 1009 + qrMode.length * 7919);
  const huge = seed % 17 === 0;

  return {
    personalInfo: personalFor(rand, seed, qrMode),
    summary: chance(rand, 0.18)
      ? ''
      : sentence(rand, huge ? 180 : 18, huge ? 260 : 70, { longWords: huge ? 0.18 : 0.04, accented: 0.12 }),
    experiences: Array.from({ length: Math.floor(rand() * 10) }, (_, index) => ({
      id: `exp-${index}`,
      jobTitle: chance(rand, 0.08) ? '' : sentence(rand, 2, 9, { period: false, longWords: 0.08 }),
      company: chance(rand, 0.10)
        ? ''
        : `${pick(rand, ['Vel Sites', 'Tech Solutions', 'Autônomo', 'Empresa Nacional', 'Grupo Operacional'])}${chance(rand, 0.12) ? ` ${pick(rand, longWords).slice(0, 22)}` : ''}`,
      location: chance(rand, 0.22) ? '' : pick(rand, accented),
      startDate: chance(rand, 0.18) ? '' : pick(rand, ['Jan 2020', 'Mar 2021', '2022', 'Abr 2019', 'Mai 2024']),
      endDate: chance(rand, 0.18) ? '' : pick(rand, ['Atual', 'Dez 2022', '2024', 'Fev 2021']),
      description: chance(rand, 0.12)
        ? ''
        : sentence(rand, huge ? 90 : 16, huge ? 160 : 58, { longWords: huge ? 0.15 : 0.04, accented: 0.10 }),
    })),
    education: Array.from({ length: Math.floor(rand() * 4) }, (_, index) => ({
      id: `edu-${index}`,
      degree: chance(rand, 0.08) ? '' : sentence(rand, 2, 8, { period: false, longWords: 0.10, accented: 0.25 }),
      institution: chance(rand, 0.12) ? '' : sentence(rand, 2, 7, { period: false, longWords: 0.08, accented: 0.15 }),
      startDate: chance(rand, 0.35) ? '' : String(2010 + Math.floor(rand() * 14)),
      endDate: chance(rand, 0.35) ? '' : String(2014 + Math.floor(rand() * 12)),
    })),
    courses: Array.from({ length: Math.floor(rand() * 24) }, (_, index) => ({
      id: `course-${index}`,
      name: chance(rand, 0.06) ? '' : sentence(rand, 2, 10, { period: false, longWords: 0.12, accented: 0.10 }),
      institution: chance(rand, 0.18) ? '' : sentence(rand, 1, 6, { period: false, longWords: 0.08 }),
      completionDate: chance(rand, 0.28) ? '' : String(2018 + Math.floor(rand() * 9)),
    })),
    languages: Array.from({ length: Math.floor(rand() * 10) }, (_, index) => ({
      id: `lang-${index}`,
      language: chance(rand, 0.08)
        ? ''
        : pick(rand, ['Português', 'Inglês', 'Espanhol', 'Francês', 'Alemão', 'Mandarim', pick(rand, longWords).slice(0, 30)]),
      proficiency: chance(rand, 0.12)
        ? ''
        : pick(rand, ['Básico', 'Intermediário', 'Avançado', 'Fluente', 'Nativo', pick(rand, longWords).slice(0, 24)]),
    })) as any,
    skills: Array.from(
      { length: Math.floor(rand() * 36) },
      () => chance(rand, 0.16) ? pick(rand, longWords) : sentence(rand, 1, 4, { period: false, longWords: 0.07 }),
    ),
    style: {
      template,
      color: colors[seed % colors.length],
      showQRCode: qrMode === 'whatsapp' || qrMode === 'both' || qrMode === 'invalid-phone',
      showLinkedinQr: qrMode === 'linkedin' || qrMode === 'both',
    },
  };
}
