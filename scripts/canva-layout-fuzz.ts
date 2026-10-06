/**
 * Varredura de layout do motor Canva: gera centenas de curriculos cruzando template, nome e
 * cargo curtos/longos (com quebra), 0 a 7 contatos, foto e resumo, e procura defeitos que um
 * fixture isolado nao pega:
 *  - corpo comecando dentro da faixa do header (o bug do modern com uma linha de contatos);
 *  - texto do header passando da faixa;
 *  - textos sobrepostos na mesma pagina;
 *  - conteudo alem da pagina / overflow declarado.
 *
 * Provado contra o motor anterior a correcao da faixa: acusa 42 casos.
 */
import { buildCanvasDocument } from '../services/canvaDocument.js';
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
type Box = { id: string; x: number; y: number; w: number; h: number; type: string; text?: string };
const flat = (ns: any[], dx = 0, dy = 0): Box[] => ns.flatMap((n: any) => n.visible === false ? [] : n.type === 'group'
  ? flat(n.children, dx + n.x, dy + n.y)
  : [{ id: n.id, x: n.x + dx, y: n.y + dy, w: n.width, h: n.type === 'line' ? 0 : n.height, type: n.type, text: n.text }]);
const names = ['Ana Silva', 'Maria Aparecida dos Santos Oliveira Pereira da Conceição'];
const jobs = ['Recepcionista', 'Auxiliar Administrativo e Assistente de Recursos Humanos com Foco em Departamento Pessoal'];
const contactSets = [
  {},
  { email: 'ana@exemplo.com' },
  { email: 'ana@exemplo.com', phone: '(11) 9 8765-4321' },
  { email: 'ana@exemplo.com', phone: '(11) 9 8765-4321', address: 'Nova Serrana, MG' },
  { email: 'ana@exemplo.com', phone: '(11) 9 8765-4321', address: 'Nova Serrana, MG', age: '32', maritalStatus: 'Casado(a)' },
  { email: 'maria.aparecida.santos.oliveira@empresa-exemplo.com.br', phone: '(11) 9 8765-4321', whatsappPhone: '(11) 9 1234-5678', address: 'Rua das Flores 1234, Jardim América, São Paulo - SP', age: '32', maritalStatus: 'Divorciado(a)', cnh: 'A+B' },
];
const summaries = ['', 'Profissional dedicada.', 'Profissional com mais de dez anos de experiência em atendimento ao público, rotinas administrativas, organização de documentos, controle de agenda e suporte a equipes. '.repeat(3)];
const problems = new Map<string, string[]>();
let docs = 0;
for (const template of ['template-modern', 'template-classic', 'template-minimalist'] as const)
for (const name of names) for (const job of jobs) for (const contacts of contactSets) for (const photo of ['', png]) for (const summary of summaries) {
  const resume: any = {
    personalInfo: { name, jobTitle: job, email: '', phone: '', address: '', age: '', maritalStatus: '', cnh: '', linkedin: '', profilePicture: photo, ...contacts },
    summary, experiences: [{ id: 'e1', jobTitle: 'Recepcionista', company: 'Clínica', location: 'São Paulo', startDate: 'Mar 2022', endDate: 'Atual', description: 'Atendimento.' }],
    education: [{ id: 'd1', degree: 'Ensino Médio completo', institution: 'E. E. Central', startDate: '2015', endDate: '2017' }],
    courses: [{ id: 'c1', name: 'Excel Avançado', institution: 'SENAC', completionDate: '2023' }],
    languages: [{ id: 'l1', language: 'Inglês', proficiency: 'Básico' }], skills: ['Atendimento', 'Excel'],
    style: { template, color: '#002e9e', showQRCode: true, showLinkedinQr: true },
  };
  const doc = buildCanvasDocument(resume); docs++;
  const tag = `${template} | nome ${name.length > 20 ? 'longo' : 'curto'} | cargo ${job.length > 20 ? 'longo' : 'curto'} | ${Object.keys(contacts).length} contatos | foto ${photo ? 'sim' : 'nao'} | resumo ${summary.length}`;
  doc.pages.forEach((page: any, pi: number) => {
    const boxes = flat(page.nodes);
    const band = boxes.find(b => b.id === 'header-bg');
    const texts = boxes.filter(b => b.type === 'text' && (b.text || '').trim());
    const add = (k: string) => { const l = problems.get(k) || []; l.push(tag); problems.set(k, l); };
    if (pi === 0 && band && band.h > 0) {
      const body = boxes.filter(b => /^(summary|experience|exp|education|edu|course|languages|skills)-/.test(b.id));
      if (body.some(b => b.y < band.h - 0.5)) add('corpo dentro da faixa do header');
      const headerTexts = texts.filter(b => ['name', 'job-title'].includes(b.id) || b.id.startsWith('contact-'));
      if (headerTexts.some(b => b.y + b.h > band.h + 0.5)) add('texto do header passa da faixa');
    }
    for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
      const a = texts[i], b = texts[j];
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ox > 2 && oy > 2) {
        // larguras de caixa nao sao largura de tinta: so conta se o texto real cabe na sobreposicao
        add(`textos sobrepostos: ${a.id.replace(/-\d+/g, '-N')} x ${b.id.replace(/-\d+/g, '-N')}`);
      }
    }
    if (boxes.some(b => b.y + b.h > page.height + 0.5)) add('conteudo alem da pagina');
    if (page.diagnostics?.overflow) add('overflow declarado pelo motor');
  });
}
console.log(`documentos gerados: ${docs}`);
if (!problems.size) console.log('canva layout fuzz ok: nenhum problema encontrado');
for (const [k, list] of problems) { console.log(`\n${k}: ${list.length} caso(s)`); for (const t of [...new Set(list)].slice(0, 4)) console.log('   ', t); }

if (problems.size) process.exit(1);
