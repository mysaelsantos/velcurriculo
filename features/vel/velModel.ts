import type { Experience, Language, ResumeData, Style } from '../../types';

/**
 * Modelo da interface Vel (fluxo "Híbrido" do Claude Design).
 *
 * O protótipo guardava campos soltos (`name`, `expRole`, `edu`...). Aqui a fonte da verdade é
 * o `ResumeData` real — o mesmo que o motor Canva consome — e o fluxo só guarda o que é dele:
 * etapa atual, etapas concluídas, conversa e o período da experiência em edição.
 */

export type StepKey =
  | 'start' | 'ai' | 'ctps' | 'ctpsHelp' | 'attachments'
  | 'name' | 'role' | 'bin' | 'exp' | 'period' | 'edu' | 'courses' | 'contact' | 'address' | 'age' | 'marital' | 'cnh' | 'style' | 'photo' | 'langs' | 'skills' | 'summary'
  | 'pay' | 'pix' | 'download' | 'rate'
  /** Card "Redes e QR Codes": FORA de `FormStep`/`FORM_STEPS` de propósito (não entra em pendentes nem no "N de 17"). */
  | 'qr';

export type FormStep = Extract<StepKey, 'name' | 'role' | 'bin' | 'exp' | 'period' | 'edu' | 'courses' | 'contact' | 'address' | 'age' | 'marital' | 'cnh' | 'style' | 'photo' | 'langs' | 'skills' | 'summary'>;

export const FORM_STEPS: FormStep[] = ['name', 'role', 'bin', 'exp', 'period', 'edu', 'courses', 'contact', 'address', 'age', 'marital', 'cnh', 'style', 'photo', 'langs', 'skills', 'summary'];

export const STEP_LABEL: Record<FormStep, string> = {
  name: 'Nome', role: 'Cargo', bin: 'Já trabalhou?', exp: 'Experiência', period: 'Período', edu: 'Formação', courses: 'Cursos',
  contact: 'Contato', address: 'Endereço', age: 'Idade', marital: 'Estado civil', cnh: 'CNH', style: 'Visual', photo: 'Foto', langs: 'Idiomas', skills: 'Habilidades', summary: 'Resumo',
};

/**
 * O card de QR Codes é opcional e fica fora da lista obrigatória: uma etapa nova em `FORM_STEPS`
 * deixaria todo rascunho antigo "pendente" — some "Baixar currículo" até para quem já pagou, e
 * "continuar de onde parou" cairia no card em vez do pagamento.
 */
export const QR_STEP_LABEL = 'Redes e QR Codes';

export type MonthYear = { m: number; y: number };
export type Period = { start: MonthYear; end: MonthYear; current: boolean };

/** `add`: cria uma experiência ou formação em branco e abre o card dela. */
export type ChatAction = { label: string; view?: 'cv' | 'chat'; step?: StepKey; edit?: boolean; undo?: boolean; undoId?: string; undoTarget?:string; undoItemId?:string; add?: 'exp' | 'edu'; message?:string; session?:string;pendingId?:string;choiceRequest?:number };
/** `suggestions`: pedidos curtos que a Vel (DeepSeek) sugere como próximo passo — viram botões. */
export type ChatMessage = { role: 'user' | 'asst'; text: string; action?: ChatAction; extra?: ChatAction; born?: number; suggestions?: string[]; choices?:ChatAction[] };

export const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

export const nowMonth = (): MonthYear => {
  const d = new Date();
  return { m: d.getMonth(), y: d.getFullYear() };
};

export const fmtMonth = (d: MonthYear) => `${MONTHS[d.m]} ${d.y}`;

/** Formato gravado no currículo: o mesmo "Jan 2020" / "Atual" que o formulário clássico usa. */
export const toResumeDate = (d: MonthYear) => `${MONTHS[d.m].charAt(0).toUpperCase()}${MONTHS[d.m].slice(1)} ${d.y}`;

/** Leitura tolerante das datas que a importação por IA devolve ("Jan 2020", "01/2020", "2020"). */
export const parseResumeDate = (value: string | undefined): MonthYear | null => {
  const text = (value || '').trim().toLowerCase();
  if (!text) return null;
  const year = /(19|20)\d{2}/.exec(text);
  if (!year) return null;
  const y = Number(year[0]);
  const byName = MONTHS.findIndex(name => text.includes(name));
  if (byName >= 0) return { m: byName, y };
  const numeric = /(\d{1,2})\s*[/\-.]\s*(19|20)\d{2}/.exec(text);
  if (numeric) return { m: Math.min(11, Math.max(0, Number(numeric[1]) - 1)), y };
  return { m: 0, y };
};

export const isCurrentDate = (value: string | undefined) => /atual|presente|hoje|current/i.test(value || '');

export const TEMPLATES: Array<{ name: 'Clássico' | 'Moderno' | 'Minimalista'; id: Style['template'] }> = [
  { name: 'Clássico', id: 'template-classic' },
  { name: 'Moderno', id: 'template-modern' },
  { name: 'Minimalista', id: 'template-minimalist' },
];

export const COLOR_OPTIONS = ['#002e9e', '#0078e8', '#374151', '#065f46', '#7c3aed', '#db2777'];
export const COLOR_SUGGESTIONS = ['#002e9e', '#0078e8', '#22c55e', '#065f46', '#7c3aed', '#db2777', '#dc2626', '#f97316', '#0f1729'];

export const ROLES: Record<string, string[]> = {
  'Administrativo': ['Auxiliar administrativo', 'Assistente administrativo', 'Recepcionista', 'Auxiliar de escritório', 'Assistente de RH'],
  'Comércio': ['Vendedor(a)', 'Atendente', 'Operador(a) de caixa', 'Repositor(a)'],
  'Logística': ['Auxiliar de logística', 'Estoquista', 'Conferente', 'Motorista'],
  'Saúde': ['Técnico(a) de enfermagem', 'Cuidador(a) de idosos', 'Auxiliar de farmácia'],
  'Serviços': ['Auxiliar de limpeza', 'Porteiro(a)', 'Cozinheiro(a)'],
  'Tecnologia': ['Suporte técnico', 'Desenvolvedor(a)', 'Designer'],
  'Primeiro emprego': ['Jovem aprendiz', 'Estagiário(a)'],
};

export const EDU_OPTIONS = ['Ensino Fundamental', 'Ensino Médio incompleto', 'Ensino Médio completo', 'Técnico', 'Superior incompleto', 'Superior completo'];

/** Opções de produção (ResumeForm): o motor imprime o texto como está, e "Não possuo" some do currículo. */
export const MARITAL_OPTIONS = ['Solteiro(a)', 'Casado(a)', 'Divorciado(a)', 'Viúvo(a)'];
export const CNH_OPTIONS = ['Não possuo', 'A', 'B', 'A+B', 'C', 'D', 'E'];
export const COURSE_SUGGESTIONS = ['Informática Básica', 'Excel Avançado', 'Administração', 'Recursos Humanos (RH)', 'Marketing Digital', 'Gestão Financeira', 'Atendimento ao Cliente', 'Liderança e Gestão', 'Primeiros Socorros'];

/** Four explicit levels; old empty values remain unselected until the person chooses one. */
export const LANG_LEVELS: Array<Exclude<Language['proficiency'], ''>> = ['Básico', 'Intermediário', 'Avançado', 'Fluente'];
export const LANG_SUGGESTIONS = ['Inglês', 'Espanhol', 'Francês', 'Libras', 'Italiano'];

export const SKILL_SUGGESTIONS = ['Atendimento ao cliente', 'Pacote Office', 'Organização', 'Comunicação', 'Trabalho em equipe', 'Excel'];

export const SUMMARY_EXAMPLES = [
  { label: '1º emprego', r: -6, color: '#3b82f6', text: 'Estudante em busca da primeira oportunidade. Tenho facilidade para aprender, sou pontual e gosto de trabalhar em equipe.' },
  { label: 'Experiente', r: 5, color: '#10b981', text: 'Profissional com 5 anos em rotinas administrativas, atendimento e organização de documentos.' },
  { label: 'Nova área', r: 5, color: '#ffb048', text: 'Profissional em transição de carreira, levando a experiência com atendimento ao público para a área administrativa.' },
  { label: 'Estudante', r: 5, color: '#ee4444', text: 'Estudante de Administração, com boa organização e domínio do Pacote Office. Busco estágio.' },
  { label: 'Autônomo', r: -6, color: '#8b5cf6', text: 'Atuo como autônomo há 4 anos, cuidando de vendas, atendimento e finanças do meu próprio negócio.' },
];

export const TERMS = [
  { t: '1. Aceitação dos Termos', ps: ['Ao utilizar a plataforma VelCurrículo, você concorda integralmente com os presentes termos e condições. Caso não concorde com qualquer disposição, recomendamos que não prossiga com a utilização do serviço.'] },
  { t: '2. Coleta de Dados Pessoais', ps: ['Para a finalidade de criação e gestão do seu currículo, coletamos as informações inseridas voluntariamente por você, que podem incluir, mas não se limitam a: nome completo, dados de contato (telefone, e-mail), endereço, histórico profissional, formação acadêmica e foto de perfil.'] },
  { t: '3. Finalidade e Tratamento dos Dados', lis: ['Formatação e geração do documento do currículo em PDF.', 'Armazenamento local no seu dispositivo para futuras edições.', 'Análise e melhoria do conteúdo através de ferramentas de inteligência artificial integradas à plataforma.'] },
  { t: '4. Compartilhamento com Empresas (Importante)', ps: ['Ao aceitar estes termos, você autoriza expressamente que o seu currículo e os dados nele contidos sejam disponibilizados, acessados e visualizados por empresas locais e recrutadores parceiros da plataforma VelCurrículo.', 'Esta autorização tem como objetivo exclusivo aumentar as suas chances de recolocação profissional, permitindo que estas empresas entrem em contato diretamente com você para agendamento de entrevistas.'] },
  { t: '5. Responsabilidade sobre as Informações', ps: ['O usuário declara que todas as informações fornecidas são verdadeiras e assume total responsabilidade pela veracidade dos dados inseridos no currículo. A plataforma não se responsabiliza por dados incorretos ou falsos que possam prejudicar processos seletivos.'] },
  { t: '6. Armazenamento e Segurança', ps: ['A plataforma adota medidas de segurança para proteger seus dados. Grande parte das informações permanece salva localmente no seu navegador/dispositivo. Ao utilizar funcionalidades de envio ou compartilhamento, os dados trafegam de forma segura.'] },
  { t: '7. Direitos do Usuário', ps: ['Você tem o direito de, a qualquer momento, editar, baixar ou excluir os seus currículos salvos na plataforma, revogando assim a disponibilidade dos seus dados para futuras consultas.'] },
];

export const createId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export const emptyResume = (): ResumeData => ({
  personalInfo: { name: '', jobTitle: '', email: '', phone: '', address: '', age: '', maritalStatus: '', cnh: '', linkedin: '', profilePicture: '' },
  summary: '',
  experiences: [],
  education: [],
  courses: [],
  languages: [],
  skills: [],
  // Mesmo padrão de produção (`INITIAL_DATA`): QR de WhatsApp e de LinkedIn ligados.
  style: { template: 'template-modern', color: '#002e9e', showQRCode: true, showLinkedinQr: true },
});

export const emptyExperience = (): Experience => ({ id: createId(), jobTitle: '', company: '', location: '', startDate: '', endDate: '', description: '' });

export const fmtName = (v: string) => {
  const low = ['de', 'da', 'do', 'das', 'dos', 'e', 'di', 'du', 'del', 'van', 'von'];
  return v.replace(/^\s+/, '').replace(/\s{2,}/g, ' ').split(' ').map((w, i) => {
    const l = w.toLowerCase();
    if (i > 0 && low.includes(l)) return l;
    return l.split(/([-'])/).map(p => (p ? p.charAt(0).toUpperCase() + p.slice(1) : p)).join('');
  }).join(' ');
};

/**
 * Mesma máscara do formulário de produção (`formatPhoneNumber` em ResumeForm): o número sai
 * impresso no currículo, então os dois fluxos gravam o mesmo formato —
 * "(11) 9 8765-4321" no celular, "(11) 3456-7890" no fixo.
 */
export const maskPhone = (value: string) => {
  const d = value.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '').slice(0, 11);
  if (d.length > 10) return d.replace(/^(\d{2})(\d)(\d{4})(\d{4})$/, '($1) $2 $3-$4');
  if (d.length > 6) return d.replace(/^(\d{2})(\d{4})(\d{0,4})$/, '($1) $2-$3');
  if (d.length > 2) return d.replace(/^(\d{2})(\d{0,4})$/, '($1) $2');
  return d.length ? `(${d}` : '';
};

export const phoneDigits = (value: string | undefined) => (value || '').replace(/\D/g, '').length;

/** Limites de caracteres de produção (`CHAR_LIMITS` em ResumeForm). */
export const CHAR_LIMITS = {
  name: 70, jobTitle: 70, email: 100, linkedin: 200, address: 100,
  summary: 1000,
  expJobTitle: 70, expCompany: 50, expLocation: 50, expDescription: 1500,
  eduDegree: 100, eduInstitution: 70,
  courseName: 100, courseInstitution: 70,
  skill: 60, language: 30,
};

/* ---------- Endereço: estado, cidade e bairro ---------- */

/** Em ordem alfabética pelo nome, que é como a pessoa procura na lista. */
export const STATES: Array<[uf: string, name: string]> = [
  ['AC', 'Acre'], ['AL', 'Alagoas'], ['AP', 'Amapá'], ['AM', 'Amazonas'], ['BA', 'Bahia'], ['CE', 'Ceará'], ['DF', 'Distrito Federal'],
  ['ES', 'Espírito Santo'], ['GO', 'Goiás'], ['MA', 'Maranhão'], ['MT', 'Mato Grosso'], ['MS', 'Mato Grosso do Sul'], ['MG', 'Minas Gerais'],
  ['PA', 'Pará'], ['PB', 'Paraíba'], ['PR', 'Paraná'], ['PE', 'Pernambuco'], ['PI', 'Piauí'], ['RJ', 'Rio de Janeiro'], ['RN', 'Rio Grande do Norte'],
  ['RS', 'Rio Grande do Sul'], ['RO', 'Rondônia'], ['RR', 'Roraima'], ['SC', 'Santa Catarina'], ['SP', 'São Paulo'], ['SE', 'Sergipe'], ['TO', 'Tocantins'],
];
export const UFS = STATES.map(([uf]) => uf);

/** Sem acento nem caixa: base para comparar o que a pessoa digita com o nome certo. */
export const normText = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Para buscar cidade: "xique xique" acha "Xique-Xique" e "olho dagua" acha "Olho d'Água". */
export const normCity = (s: string) => normText(s).replace(/['’`´]/g, '').replace(/[-–—]/g, ' ').replace(/\s+/g, ' ').trim();

const UF_BY_NAME = new Map(STATES.map(([uf, name]) => [normText(name), uf]));

/** "mg", "MG" ou "Minas Gerais" → "MG"; qualquer outra coisa → "". */
export const ufFrom = (text: string) => {
  const t = text.trim();
  return UFS.includes(t.toUpperCase()) ? t.toUpperCase() : UF_BY_NAME.get(normText(t)) || '';
};

/**
 * "Centro, Nova Serrana - MG" → bairro, cidade e UF. O motor só conhece a linha única; também
 * vêm da importação com IA formatos como "Cidade, UF", "Cidade/UF" e "Cidade - Minas Gerais".
 * Se o final não for um estado, tudo vai para o bairro (nada se perde).
 */
export function splitAddress(address: string) {
  const text = address.trim();
  const m = text.match(/^(.*?)\s*[,/\-–—]\s*([^,/\-–—]+?)\s*$/);
  const uf = m ? ufFrom(m[2]) : '';
  const head = m ? m[1].trim() : '';
  if (!uf || !head) return { district: text, city: '', uf: '' };
  const h = head.match(/^(?:(.*)(?:,|\s[-–—]\s)\s*)?(.+)$/);
  return { district: (h?.[1] || '').trim(), city: (h?.[2] || head).trim(), uf };
}

export const joinAddress = ({ district, city, uf }: { district: string; city: string; uf: string }, max = CHAR_LIMITS.address) =>
  [district.trim(), city.trim() && (uf ? `${city.trim()} - ${uf}` : city.trim())].filter(Boolean).join(', ').slice(0, max);

/* ---------- Idade ---------- */

export const AGE_MIN = 14;
export const AGE_MAX = 99;
/** Ponto de partida do seletor: a idade mais comum de quem monta o primeiro currículo. */
export const AGE_DEFAULT = 20;

/**
 * A idade como número, lendo os dígitos do começo: "32 anos" → 32. A importação com IA devolve
 * texto livre; o que não tem número, ou passa de 99, vira null.
 */
export const ageOf = (text: string) => {
  const n = Number.parseInt(text, 10);
  return Number.isFinite(n) && n >= 0 && n <= 99 ? n : null;
};

/** Idade que chegou como texto ("32 anos", "032") vira só o número; o que não dá para ler fica como está. */
export const cleanAge = (text: string) => {
  const n = ageOf(text);
  return n === null ? text : String(n);
};

/** Soma `steps` anos (a partir do padrão se ainda não há idade), sempre dentro de 14 a 99. */
export const stepAge = (current: string, steps: number) =>
  String(Math.min(AGE_MAX, Math.max(AGE_MIN, (ageOf(current) || AGE_DEFAULT) + steps)));

export const isEmailValid = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());

export const templateName = (id: Style['template'] | undefined) => TEMPLATES.find(t => t.id === id)?.name || 'Moderno';

/** Período da experiência mais recente, lido do currículo (ou um padrão razoável). */
export const periodFromExperience = (exp: Experience | undefined): Period => {
  const now = nowMonth();
  const start = parseResumeDate(exp?.startDate) || { m: now.m, y: now.y - 1 };
  const current = exp ? isCurrentDate(exp.endDate) || !exp.endDate.trim() : true;
  const end = (!current && parseResumeDate(exp?.endDate)) || now;
  return { start, end, current };
};

/**
 * Etapas que um currículo já cobre — usado depois de importar com IA ou ao abrir um currículo
 * salvo, para o fluxo não pedir de novo o que já existe.
 */
export const stepsCoveredBy = (resume: ResumeData): FormStep[] => {
  const p = resume.personalInfo;
  const exp = resume.experiences[0];
  const done: FormStep[] = [];
  if (p.name.trim().split(/\s+/).filter(Boolean).length >= 2) done.push('name');
  if (p.jobTitle.trim()) done.push('role');
  if (exp) {
    done.push('bin');
    if (exp.jobTitle.trim() && exp.company.trim()) done.push('exp');
    if (exp.startDate.trim()) done.push('period');
  }
  if (resume.education.some(e => e.degree.trim())) done.push('edu');
  if (resume.courses.length) done.push('courses');
  if (isEmailValid(p.email) || p.phone.replace(/\D/g, '').length >= 10) done.push('contact');
  if (p.address.trim()) done.push('address');
  if (p.age.trim()) done.push('age');
  if (p.maritalStatus.trim()) done.push('marital');
  if (p.cnh.trim()) done.push('cnh');
  if (p.profilePicture) done.push('photo');
  if (resume.languages.length) done.push('langs');
  if (resume.skills.length) done.push('skills');
  if (resume.summary.trim().length >= 20) done.push('summary');
  return done;
};

export const formatBRL = (value: number) => `R$ ${value.toFixed(2).replace('.', ',')}`;
