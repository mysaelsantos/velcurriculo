import type { ResumeData } from '../types.js';

/**
 * Dez curriculos para inspecao visual dos dois motores.
 *
 * A lista mistura casos comuns com as situacoes que esta auditoria corrigiu — cargo vazio,
 * bullets com `\n` atravessando a virada de pagina, caracteres fora do WinAnsi, nome com
 * acento e barra, muitos cursos — para que o resultado possa ser conferido a olho nu.
 */

export type Perfil = {
  slug: string;
  nome: string;
  observacao: string;
  resume: ResumeData;
};

const base = (over: Partial<ResumeData>): ResumeData => ({
  summary: 'Profissional com oito anos de experiência em rotinas administrativas, atendimento ao cliente e organização documental, com histórico de redução de retrabalho e apoio direto a equipes comerciais.',
  experiences: [], education: [], courses: [], languages: [], skills: [],
  ...over,
  personalInfo: {
    name: 'Mariana Silva', jobTitle: 'Analista Administrativa', email: 'mariana.silva@email.com',
    phone: '(11) 98888-7777', whatsappPhone: '(11) 98888-7777', address: 'São Paulo, SP',
    age: '29', maritalStatus: 'Solteira', cnh: 'B', linkedin: 'linkedin.com/in/mariana-silva',
    profilePicture: '', ...(over.personalInfo || {}),
  },
  style: { template: 'template-modern', color: '#002e9e', showQRCode: true, showLinkedinQr: true, ...(over.style || {}) },
});

const experiencia = (index: number, over: Partial<ResumeData['experiences'][number]> = {}) => ({
  id: `exp-${index}`,
  jobTitle: `Analista Administrativa ${index + 1}`,
  company: 'Empresa Exemplo Ltda',
  location: 'São Paulo, SP',
  startDate: 'Jan 2021',
  endDate: index === 0 ? 'Atual' : 'Dez 2022',
  description: 'Controle de documentos, atendimento a clientes, elaboração de relatórios gerenciais, conferência de dados e apoio ao fechamento mensal.',
  ...over,
});

const formacao = { id: 'edu-1', degree: 'Administração', institution: 'Universidade Exemplo', startDate: '2017', endDate: '2020' };
const idiomas: ResumeData['languages'] = [
  { id: 'l1', language: 'Português', proficiency: 'Fluente' },
  { id: 'l2', language: 'Inglês', proficiency: 'Avançado' },
];
const habilidades = ['Excel Avançado', 'Atendimento ao Cliente', 'Organização', 'Relatórios', 'Comunicação', 'Rotinas Fiscais'];

export const PERFIS: Perfil[] = [
  {
    slug: '01-moderno-completo',
    nome: 'Moderno · completo com foto e 2 QRs',
    observacao: 'Caso mais comum: faixa colorida, foto, dois QRs no rodapé.',
    resume: base({
      personalInfo: { profilePicture: '/perfil.png' } as ResumeData['personalInfo'],
      experiences: [experiencia(0), experiencia(1)],
      education: [formacao],
      courses: [{ id: 'c1', name: 'Excel Avançado', institution: 'Escola Exemplo', completionDate: '2022' }],
      languages: idiomas,
      skills: habilidades,
    }),
  },
  {
    slug: '02-classico-sem-foto',
    nome: 'Clássico · sem foto, 1 QR',
    observacao: 'Cabeçalho sóbrio, só o QR do WhatsApp.',
    resume: base({
      experiences: [experiencia(0), experiencia(1)],
      education: [formacao],
      languages: idiomas,
      skills: habilidades,
      style: { template: 'template-classic', color: '#0f766e', showQRCode: true, showLinkedinQr: false },
      personalInfo: { linkedin: '' } as ResumeData['personalInfo'],
    }),
  },
  {
    slug: '03-minimalista',
    nome: 'Minimalista · tipografia Lato',
    observacao: 'Terceiro template, sem QR nenhum.',
    resume: base({
      experiences: [experiencia(0), experiencia(1), experiencia(2)],
      education: [formacao],
      languages: idiomas,
      skills: habilidades,
      style: { template: 'template-minimalist', color: '#334155', showQRCode: false, showLinkedinQr: false },
    }),
  },
  {
    slug: '04-cargo-vazio',
    nome: 'Cargo vazio · o bug que corrigimos',
    observacao: 'Sem cargo e sem empresa, a data ficava por cima da descrição. Agora a descrição desce.',
    resume: base({
      personalInfo: { profilePicture: '/perfil.png' } as ResumeData['personalInfo'],
      experiences: [
        experiencia(0, { jobTitle: '', company: '', location: '', startDate: 'Mar 2021', endDate: 'Atual' }),
        experiencia(1, { jobTitle: '', company: '' }),
      ],
      education: [formacao],
      skills: habilidades,
      style: { template: 'template-classic', color: '#002e9e', showQRCode: true, showLinkedinQr: true },
    }),
  },
  {
    slug: '05-bullets-multipagina',
    nome: 'Bullets com quebras · atravessa páginas',
    observacao: 'Descrições com \\n que cruzam a virada de página; as quebras precisam sobreviver.',
    resume: base({
      experiences: [0, 1, 2].map(index => experiencia(index, {
        description: Array.from({ length: 10 }, (_, i) => `• Responsável pela atividade ${i + 1} do setor, com acompanhamento de indicadores`).join('\n'),
      })),
      education: [formacao],
      languages: idiomas,
      skills: habilidades,
    }),
  },
  {
    slug: '06-caracteres-especiais',
    nome: 'Símbolos e acentos',
    observacao: 'Setas, check, estrela e emoji — o saneamento troca por equivalente legível.',
    resume: base({
      summary: 'Entregas: → redução de 20% ✓ meta batida ★ destaque do trimestre — resultado ≥ 5x 😀',
      experiences: [experiencia(0, {
        description: 'Processos revisados → tempo de resposta caiu 40%.\n✓ Implantação de rotina de conferência.\n★ Reconhecimento interno em 2023.',
      })],
      education: [formacao],
      skills: ['Análise & Melhoria', 'Excel (avançado)', 'Comunicação'],
      style: { template: 'template-modern', color: '#0b7bd3', showQRCode: true, showLinkedinQr: true },
    }),
  },
  {
    slug: '07-curriculo-longo',
    nome: 'Longo · 8 experiências, muitos cursos',
    observacao: 'Estressa a paginação e a regra de título órfão.',
    resume: base({
      personalInfo: { profilePicture: '/perfil.png' } as ResumeData['personalInfo'],
      experiences: Array.from({ length: 8 }, (_, index) => experiencia(index)),
      education: [formacao, { id: 'edu-2', degree: 'Técnico em Contabilidade', institution: 'Escola Técnica Estadual', startDate: '2014', endDate: '2016' }],
      courses: Array.from({ length: 9 }, (_, index) => ({
        id: `c-${index}`, name: `Curso Complementar de Gestão ${index + 1}`, institution: 'Instituto de Educação Continuada', completionDate: `${2016 + index}`,
      })),
      languages: idiomas,
      skills: [...habilidades, 'Power BI', 'ERP Totvs', 'Conciliação Bancária', 'Departamento Pessoal'],
      style: { template: 'template-minimalist', color: '#334155', showQRCode: true, showLinkedinQr: true },
    }),
  },
  {
    slug: '08-nome-com-acento',
    nome: 'Nome com acento e barra',
    observacao: 'Vira curriculo-ana-maria-souza.pdf, sem acento e sem "/".',
    resume: base({
      personalInfo: {
        name: 'Ana / Maria: Souza', jobTitle: 'Assistente Financeira', email: 'ana.souza@email.com',
        phone: '(31) 97777-1234', whatsappPhone: '(31) 97777-1234', address: 'Belo Horizonte, MG',
        age: '34', maritalStatus: 'Casada', cnh: 'AB', linkedin: 'linkedin.com/in/ana-souza', profilePicture: '',
      },
      experiences: [experiencia(0, { jobTitle: 'Assistente Financeira' })],
      education: [formacao],
      skills: habilidades,
      style: { template: 'template-classic', color: '#0f766e', showQRCode: true, showLinkedinQr: true },
    }),
  },
  {
    slug: '09-minimo',
    nome: 'Mínimo · só o essencial',
    observacao: 'Currículo enxuto de quem está começando.',
    resume: base({
      summary: 'Estudante de Administração em busca da primeira oportunidade na área.',
      personalInfo: {
        name: 'Lucas Pereira', jobTitle: '', email: 'lucas.pereira@email.com', phone: '(11) 96666-5555',
        whatsappPhone: '', address: 'Guarulhos, SP', age: '19', maritalStatus: '', cnh: '', linkedin: '', profilePicture: '',
      },
      education: [{ id: 'edu-1', degree: 'Administração (cursando)', institution: 'Faculdade Exemplo', startDate: '2023', endDate: '2027' }],
      skills: ['Pacote Office', 'Comunicação'],
      style: { template: 'template-minimalist', color: '#334155', showQRCode: false, showLinkedinQr: false },
    }),
  },
  {
    slug: '10-texto-denso',
    nome: 'Texto denso · descrições longas',
    observacao: 'Parágrafos justificados que testam a estimativa de largura.',
    resume: base({
      personalInfo: { profilePicture: '/perfil.png' } as ResumeData['personalInfo'],
      experiences: [0, 1].map(index => experiencia(index, {
        description: 'Responsável pela coordenação de rotinas administrativas e financeiras da unidade, incluindo conferência de notas fiscais, conciliação bancária, apoio ao fechamento contábil mensal, gestão de contratos com fornecedores, elaboração de relatórios gerenciais para a diretoria e acompanhamento de indicadores de desempenho da equipe, com redução comprovada de 35% no retrabalho.',
      })),
      education: [formacao],
      languages: idiomas,
      skills: habilidades,
      style: { template: 'template-modern', color: '#002e9e', showQRCode: true, showLinkedinQr: true },
    }),
  },
];
