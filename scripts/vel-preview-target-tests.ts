import { buildCanvasDocument, type CanvasDocument, type CanvasNode, type CanvasPage } from '../services/canvaDocument.js';
import { hitTestPage, isOverBackdrop, listPageTargets, NEAR_PX, REGION_PAD_PX } from '../services/canvaHitTest.js';
import { resolveEditTarget, type EditTarget } from '../features/vel/velEditTarget.js';
import { FORM_STEPS, type FormStep } from '../features/vel/velModel.js';
import { exigirVivacidade } from './audit-liveness.js';
import type { ResumeData } from '../types.js';

/**
 * Tocar numa parte do curriculo abre o card certo. Cobre as duas metades:
 *  - `hitTestPage`: do ponto da folha ao `binding` (algoritmo, em paginas sinteticas);
 *  - o caminho inteiro (documento real -> hit-test -> `resolveEditTarget`), nos 3 templates.
 *
 * O ESPERADO vem do curriculo de teste (ids e ordem conhecidos), nao dos `path` do documento:
 * conferir o `binding` contra o proprio `binding` nao pegaria nada. As mutacoes no fim provam
 * que o verificador sabe falhar.
 */

type Falhar = (mensagem: string) => void;

const falhas: string[] = [];
const registrarFalha: Falhar = mensagem => { falhas.push(mensagem); };
let verificacoes = 0;
const igual = (falhar: Falhar, nome: string, obtido: unknown, esperado: unknown) => {
  verificacoes += 1;
  if (JSON.stringify(obtido) !== JSON.stringify(esperado)) falhar(`${nome}: esperado ${JSON.stringify(esperado)}, veio ${JSON.stringify(obtido)}`);
};

/* ---------- paginas sinteticas ---------- */

const A4 = { width: 794, height: 1123 };
const noSint = (id: string, x: number, y: number, width: number, height: number, binding?: CanvasNode['binding'], extra: Record<string, unknown> = {}) => ({
  id, type: 'text', name: id, x, y, width, height, rotation: 0, visible: true, locked: false, binding, ...extra,
}) as unknown as CanvasNode;
const paginaSint = (nodes: CanvasNode[]): CanvasPage => ({ id: 'p', name: 'p', ...A4, nodes, diagnostics: { overflow: false, overflowNodeIds: [] } });
const res = (path: string, sourceId?: string) => ({ source: 'resume' as const, path, ...(sourceId ? { sourceId } : {}) });

function verificarAlgoritmo(falhar: Falhar, invertida = false) {
  const ordem = <T,>(lista: T[]) => (invertida ? [...lista].reverse() : lista);
  const via = (page: CanvasPage, x: number, y: number) => { const h = hitTestPage(page, x, y); return h ? `${h.nodeId}/${h.via}` : null; };
  // No vao entre as linhas de um item qualquer no dele serve: o que importa e QUAL item (sourceId).
  const viaItem = (page: CanvasPage, x: number, y: number) => { const h = hitTestPage(page, x, y); return h ? `${h.binding.sourceId ?? h.binding.path}/${h.via}` : null; };

  // Dentro, perto, longe.
  const A = noSint('A', 100, 100, 200, 20, res('personalInfo.name'));
  const p1 = paginaSint([A]);
  igual(falhar, 'dentro do no', via(p1, 150, 110), 'A/exact');
  igual(falhar, `a ${NEAR_PX - 3}px do no`, via(p1, 150, 120 + NEAR_PX - 3), 'A/near');
  igual(falhar, `a ${NEAR_PX + 4}px do no`, via(p1, 150, 120 + NEAR_PX + 4), null);

  // O mais perto vence; empate: o de cima.
  const B = noSint('B', 100, 130, 200, 20, res('personalInfo.jobTitle'));
  igual(falhar, 'mais perto de A', via(paginaSint([A, B]), 150, 123), 'A/near');
  igual(falhar, 'mais perto de B', via(paginaSint([A, B]), 150, 127), 'B/near');

  // Sobreposicao: o que esta por cima (ultimo na ordem de desenho) vence — o QR sobre um curso.
  const embaixo = noSint('embaixo', 100, 300, 200, 40, res('courses.0.completionDate', 'c1'));
  const emcima = noSint('emcima', 150, 310, 60, 20, { source: 'generated', path: 'qr' });
  // Esperado FIXO: o QR vence. A mutacao inverte a ordem de desenho e isso precisa ser acusado.
  igual(falhar, 'sobreposto: o de cima', via(paginaSint(ordem([embaixo, emcima])), 170, 320), 'emcima/exact');

  // Vao entre as linhas do MESMO item: a regiao (uniao) pega o toque.
  const t1 = noSint('t1', 40, 100, 300, 20, res('experiences.0.jobTitle', 'x'));
  const t2 = noSint('t2', 40, 160, 300, 20, res('experiences.0.description', 'x'));
  igual(falhar, 'vao dentro do item (regiao)', viaItem(paginaSint([t1, t2]), 100, 140), 'x/region');
  igual(falhar, `vao fora da folga de regiao (${REGION_PAD_PX}px)`, via(paginaSint([t1, t2]), 100, 200), null);
  // Itens diferentes nao se unem: o vao entre dois itens nao e de nenhum.
  const outro = noSint('outro', 40, 160, 300, 20, res('experiences.1.description', 'y'));
  igual(falhar, 'vao entre itens diferentes', via(paginaSint([t1, outro]), 100, 140), null);
  // A regiao menor vence a maior.
  // A regiao do resumo (grande) tambem contem o ponto: a da formacao, menor, precisa vencer.
  const g1 = noSint('g1', 40, 100, 600, 10, res('summary'));
  const g2 = noSint('g2', 40, 300, 600, 10, res('summary'));
  const pequeno = noSint('pq1', 500, 150, 100, 10, res('education.0.degree', 'e'));
  const pequeno2 = noSint('pq2', 500, 190, 100, 10, res('education.0.institution', 'e'));
  igual(falhar, 'regiao menor primeiro (a formacao, nao o resumo)', viaItem(paginaSint([g1, g2, pequeno, pequeno2]), 520, 175), 'e/region');

  // Fundo (faixa do cabecalho): so vence quando nada esta por perto.
  const faixa = noSint('faixa', 0, 0, 794, 200, { source: 'theme', path: 'color' }, { type: 'rect' });
  const nome = noSint('nome', 40, 50, 200, 20, res('personalInfo.name'));
  const pf = paginaSint([faixa, nome]);
  igual(falhar, 'vazio da faixa: fundo', via(pf, 500, 150), 'faixa/backdrop');
  igual(falhar, 'texto sobre a faixa', via(pf, 45, 55), 'nome/exact');
  igual(falhar, 'perto do texto, sobre a faixa: o texto', via(pf, 45, 70 + NEAR_PX - 3), 'nome/near');

  // Invisivel nao conta (nem o filho de um grupo invisivel).
  const oculto = noSint('oculto', 100, 100, 200, 20, res('personalInfo.name'), { visible: false });
  igual(falhar, 'no invisivel', via(paginaSint([oculto]), 150, 110), null);
  const grupoOculto = noSint('grupo', 0, 0, 400, 400, undefined, { type: 'group', visible: false, children: [noSint('filho', 100, 100, 100, 20, res('summary'))] });
  igual(falhar, 'filho de grupo invisivel', via(paginaSint([grupoOculto]), 120, 110), null);

  // Grupo com binding (o contato) e UM alvo; o filho repete o binding e nao conta de novo.
  const contato = noSint('contact-0', 40, 100, 280, 19, res('personalInfo.email'), {
    type: 'group',
    children: [noSint('contact-0-text', 20, 0, 200, 19, res('personalInfo.email'))],
  });
  igual(falhar, 'grupo com binding: um alvo so', listPageTargets(paginaSint([contato])).length, 1);
  igual(falhar, 'grupo com binding: o grupo', via(paginaSint([contato]), 50, 108), 'contact-0/exact');

  // O realce muda de cor sobre a faixa do cabecalho: so se o retangulo estiver INTEIRO sobre ela.
  const dentro = { left: 40, top: 50, right: 240, bottom: 70 };
  igual(falhar, 'contorno sobre a faixa', isOverBackdrop(pf, dentro), true);
  igual(falhar, 'contorno no papel (abaixo da faixa)', isOverBackdrop(pf, { left: 40, top: 300, right: 240, bottom: 320 }), false);
  igual(falhar, 'contorno que passa da faixa', isOverBackdrop(pf, { left: 40, top: 190, right: 240, bottom: 230 }), false);
  igual(falhar, 'sem faixa nao ha fundo', isOverBackdrop(paginaSint([nome]), dentro), false);

  // Linha nunca e alvo; fora da folha nao e nada.
  const linha = noSint('linha', 40, 100, 500, 0, res('summary'), { type: 'line' });
  igual(falhar, 'linha nao e alvo', via(paginaSint([linha]), 100, 100), null);
  igual(falhar, 'fora da folha (x)', via(p1, -1, 110), null);
  igual(falhar, 'fora da folha (y)', via(p1, 150, A4.height + 1), null);
}

/* ---------- curriculos de teste ---------- */

const FOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
type Template = ResumeData['style']['template'];
const TEMPLATES: Template[] = ['template-modern', 'template-classic', 'template-minimalist'];

const curriculo = (template: Template, ajustes: Partial<ResumeData> = {}): ResumeData => ({
  personalInfo: {
    name: 'Marcos Mysael Santos', jobTitle: 'Desenvolvedor Full Stack', email: 'marcos@exemplo.com', phone: '(37) 9 8416-9386',
    whatsappPhone: '', address: 'Nova Serrana, MG', age: '23', maritalStatus: 'Casado(a)', cnh: 'B', linkedin: '', profilePicture: FOTO,
  },
  summary: 'Profissional versátil com vivência em liderança técnica e rotinas operacionais, combinando tecnologia, organização e gestão de tempo.',
  experiences: [
    { id: 'exp-A', jobTitle: 'CTO - Desenvolvedor Full Stack', company: 'VINNX AI SOLUTIONS', location: 'Nova Serrana, MG', startDate: 'Mar 2026', endDate: 'Out 2026', description: 'Desenvolvia sistemas, softwares e aplicativos com soluções completas.' },
    { id: 'exp-B', jobTitle: 'Assistente Operacional', company: 'PATRUS TRANSPORTES', location: 'Nova Serrana, MG', startDate: 'Jan 2023', endDate: 'Abr 2026', description: 'Liberava viagens e emitia documentos CTE.' },
  ],
  education: [
    { id: 'edu-A', degree: 'Análise e Desenvolvimento de Sistemas', institution: 'Faculdade Tecnológica', startDate: '', endDate: '2024' },
    { id: 'edu-B', degree: 'Ensino Médio Completo', institution: 'E. E. Maria Zeli Diniz Fonseca', startDate: '', endDate: '2020' },
  ],
  courses: [
    { id: 'cur-A', name: 'Arquitetura de Software e Cloud Computing', institution: 'AWS Training', completionDate: '2024' },
    { id: 'cur-B', name: 'Domínio de React, Redux e Next.js', institution: 'Code Academy', completionDate: '2023' },
    { id: 'cur-C', name: 'Integrações de API e Microsserviços', institution: 'Alura', completionDate: '2022' },
  ],
  languages: [
    { id: 'lang-A', language: 'Inglês', proficiency: 'Avançado' },
    { id: 'lang-B', language: 'Espanhol', proficiency: 'Básico' },
  ],
  skills: ['React', 'TypeScript', 'AWS', 'Liderança', 'Organização'],
  style: { template, color: '#002e9e', showQRCode: true, showLinkedinQr: true },
  ...ajustes,
});

type Cenario = { nome: string; resume: (t: Template) => ResumeData; minimoPaginas?: number; exigeIndiceDeslocado?: boolean };

const EM_BRANCO = { id: 'exp-VAZIA', jobTitle: '', company: '', location: '', startDate: '', endDate: '', description: '' };
const bullets = (quantas: number) => Array.from({ length: quantas }, (_, i) => `• Responsável pela atividade ${i + 1} do setor administrativo e financeiro`).join('\n');
/** Maior que uma folha inteira: a divisao do bloco entre paginas (fragmento `-cont-`) e inevitavel. */
const descricaoGigante = bullets(60);
const descricaoLonga = bullets(14);

const CENARIOS: Cenario[] = [
  { nome: 'completo', resume: t => curriculo(t) },
  {
    // A Vel cria itens em branco de proposito: o indice do `binding` (lista filtrada) deixa de ser o do curriculo.
    nome: 'item em branco no meio',
    exigeIndiceDeslocado: true,
    resume: t => {
      const base = curriculo(t);
      return curriculo(t, {
        experiences: [base.experiences[0], EM_BRANCO, base.experiences[1]],
        courses: [{ id: 'cur-VAZIO', name: '', institution: '', completionDate: '' }, ...base.courses],
      });
    },
  },
  {
    nome: 'divide de pagina',
    minimoPaginas: 2,
    resume: t => curriculo(t, {
      experiences: ['A', 'B', 'C', 'D'].map((letra, i) => ({ id: `exp-${letra}`, jobTitle: `Cargo ${i + 1}`, company: `Empresa ${letra}`, location: 'SP', startDate: 'Jan 2020', endDate: 'Atual', description: i === 0 ? descricaoGigante : descricaoLonga })),
    }),
  },
  {
    nome: 'minimo, sem foto nem QR',
    resume: t => curriculo(t, {
      personalInfo: { name: 'Ana Souza', jobTitle: 'Recepcionista', email: 'ana@exemplo.com', phone: '(11) 9 8888-7777', whatsappPhone: '', address: '', age: '', maritalStatus: '', cnh: 'Não possuo', linkedin: '', profilePicture: '' },
      summary: '', experiences: [], education: [], courses: [], languages: [], skills: [],
      style: { template: t, color: '#002e9e', showQRCode: false, showLinkedinQr: false },
    }),
  },
  {
    nome: 'QR so com telefone, WhatsApp separado e LinkedIn',
    resume: t => {
      const base = curriculo(t);
      return curriculo(t, { personalInfo: { ...base.personalInfo, whatsappPhone: '(37) 9 9999-0000', linkedin: 'linkedin.com/in/marcos' } });
    },
  },
];

/* ---------- o esperado, vindo do curriculo ---------- */

const preenchido = (...campos: string[]) => campos.some(campo => String(campo || '').trim());

const contatosEsperados = (r: ResumeData): FormStep[] => {
  const p = r.personalInfo;
  const lista: FormStep[] = [];
  if (p.email) lista.push('contact');
  if (p.phone) lista.push('contact');
  if (p.whatsappPhone) lista.push('contact');
  if (p.address) lista.push('address');
  if (p.age) lista.push('age');
  if (p.maritalStatus) lista.push('marital');
  if (p.cnh && p.cnh !== 'Não possuo') lista.push('cnh');
  return lista;
};

const SECAO: Record<string, FormStep> = { summary: 'summary', experience: 'exp', education: 'edu', courses: 'courses', languages: 'langs', skills: 'skills' };

/** `undefined` = no sem alvo esperado (decorativo). */
function esperado(id: string, r: ResumeData): EditTarget | undefined {
  const contatos = contatosEsperados(r);
  const exps = r.experiences.filter(e => preenchido(e.jobTitle, e.company, e.description));
  const edus = r.education.filter(e => preenchido(e.degree, e.institution));
  const curs = r.courses.filter(c => preenchido(c.name, c.institution));

  if (id === 'name') return { step: 'name' };
  if (id === 'job-title') return { step: 'role' };
  if (id === 'profile-image') return { step: 'photo' };
  if (id === 'header-bg') return { step: 'style' };
  if (id === 'qr-card') return { step: 'qr' };
  if (id === 'summary-text' || id.startsWith('summary-text-cont-')) return { step: 'summary' };
  const contato = /^contact-(\d+)(-text)?$/.exec(id);
  if (contato) return { step: contatos[Number(contato[1])] };
  const secao = /^(summary|experience|education|courses|languages|skills)-title$/.exec(id);
  if (secao) return { step: SECAO[secao[1]] };
  const exp = /^exp-(title|date|company|desc)-(\d+)/.exec(id);
  if (exp) return { step: exp[1] === 'date' ? 'period' : 'exp', itemId: exps[Number(exp[2])].id };
  const edu = /^edu-(title|date|school)-(\d+)/.exec(id);
  if (edu) return { step: 'edu', itemId: edus[Number(edu[2])].id };
  const curso = /^course-(title|date|school)-(\d+)/.exec(id);
  if (curso) return { step: 'courses', itemId: curs[Number(curso[2])].id };
  if (/^languages-text-\d+-(label|value)/.test(id)) return { step: 'langs' };
  if (/^skills-(pill-(bg|text)-\d+|text)/.test(id)) return { step: 'skills' };
  return undefined;
}

const contem = (r: { left: number; top: number; right: number; bottom: number }, x: number, y: number) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;

const percorrer = (nodes: CanvasNode[], visitar: (node: CanvasNode) => void) => {
  for (const node of nodes) {
    visitar(node);
    if (node.type === 'group') percorrer(node.children, visitar);
  }
};

type Contagem = { sondados: number; sobrepostos: number; faixa: number; ignorados: number };

/** Sonda o centro de cada no de cada pagina e confere o caminho inteiro: hit-test + resolvedor. */
function verificarDocumento(falhar: Falhar, rotulo: string, doc: CanvasDocument, resume: ResumeData): Contagem {
  const conta: Contagem = { sondados: 0, sobrepostos: 0, faixa: 0, ignorados: 0 };
  doc.pages.forEach((page, indicePagina) => {
    const alvos = listPageTargets(page);

    // O inverso: todo no que DEVERIA abrir um card precisa ter virado alvo. Sem isto, um no que perdeu
    // o binding simplesmente some da lista e nada acusa — o toque nele nao abriria nada.
    const idsAlvo = new Set(alvos.map(a => a.nodeId));
    const exigirAlvo = (nodes: CanvasNode[]) => {
      for (const node of nodes) {
        if (node.visible === false) continue;
        if (node.type !== 'line' && node.width > 0 && node.height > 0 && esperado(node.id, resume) !== undefined && !idsAlvo.has(node.id)) {
          falhar(`${rotulo} p${indicePagina + 1} ${node.id}: no que abre um card ficou sem binding (o toque nele nao abriria nada)`);
        }
        if (node.type === 'group' && !node.binding) exigirAlvo(node.children);
      }
    };
    exigirAlvo(page.nodes);

    for (const alvo of alvos) {
      const nome = `${rotulo} p${indicePagina + 1} ${alvo.nodeId}`;
      const exp = esperado(alvo.nodeId, resume);
      if (exp === undefined) {
        // Todo no com binding precisa ter um alvo esperado: um id novo sem regra no teste e falha, nao silencio.
        if (alvo.binding.source === 'resume') { falhar(`${nome}: sem regra de esperado no teste (id novo?)`); }
        conta.ignorados += 1;
        continue;
      }
      if (alvo.nodeId === 'header-bg') continue; // tratado a parte (so vale onde nada esta por perto)
      const x = (alvo.rect.left + alvo.rect.right) / 2;
      const y = (alvo.rect.top + alvo.rect.bottom) / 2;
      // Outro alvo cobrindo o mesmo ponto: o resultado depende de qual esta por cima. Fora deste caso.
      const cobertos = alvos.filter(o => o !== alvo && o.binding.source !== 'theme' && contem(o.rect, x, y));
      if (cobertos.length) { conta.sobrepostos += 1; continue; }
      const hit = hitTestPage(page, x, y);
      conta.sondados += 1;
      if (!hit) { falhar(`${nome}: o centro do no nao acertou nada`); continue; }
      const obtido = resolveEditTarget(hit.binding, resume);
      const e = exp.step === undefined ? null : exp;
      igual(falhar, nome, obtido, e);
    }

    // A faixa do cabecalho: um ponto dentro dela e longe de qualquer texto abre "Visual".
    const faixa = alvos.find(a => a.nodeId === 'header-bg');
    if (faixa) {
      const longe = NEAR_PX + REGION_PAD_PX + 2;
      let achou = false;
      for (let y = faixa.rect.top + 2; y < faixa.rect.bottom - 2 && !achou; y += 4) {
        for (let x = 4; x < page.width - 4 && !achou; x += 8) {
          const perto = alvos.some(o => o.nodeId !== 'header-bg' && (o.region.left - longe <= x && x <= o.region.right + longe && o.region.top - longe <= y && y <= o.region.bottom + longe));
          if (perto) continue;
          achou = true;
          conta.faixa += 1;
          const hit = hitTestPage(page, x, y);
          igual(falhar, `${rotulo} p${indicePagina + 1} faixa em (${x},${Math.round(y)})`, hit && resolveEditTarget(hit.binding, resume), { step: 'style' });
        }
      }
    }
  });
  return conta;
}

/* ---------- execucao ---------- */

console.log('Algoritmo do hit-test (paginas sinteticas)');
verificarAlgoritmo(registrarFalha);

// Os bindings continuam abrindo o mesmo card após fontes/espaços mudarem o fluxo.
for (const [nome, scales] of [
  ['ajuste só de espaços', { fontScale: 1, spacingScale: .8 }],
  ['ajuste só de fontes', { fontScale: .85, spacingScale: 1 }],
  ['ajuste combinado', { fontScale: .9, spacingScale: .8 }],
] as const) {
  CENARIOS.push({ nome, resume: t => {
    const base = curriculo(t);
    return { ...base, style: { ...base.style, ...scales } };
  } });
}
const divided = CENARIOS.find(c => c.nome === 'divide de pagina')!;
CENARIOS.push({ nome: 'continuação com ajuste ativo', minimoPaginas: 2, resume: t => {
  const base = divided.resume(t);
  return { ...base, style: { ...base.style, fontScale: .9, spacingScale: .8 } };
} });

const totais: Record<string, { sondados: number; faixa: number }> = {};
const documentos: Array<{ rotulo: string; doc: CanvasDocument; resume: ResumeData; cenario: Cenario }> = [];

for (const template of TEMPLATES) {
  for (const cenario of CENARIOS) {
    const resume = cenario.resume(template);
    const doc = buildCanvasDocument(resume);
    if (resume.style.fontScale !== undefined) igual(registrarFalha, `${cenario.nome}: ajuste aplicado`, doc.metadata.adjustment?.status, 'applied');
    const rotulo = `${template.replace('template-', '')}/${cenario.nome}`;
    documentos.push({ rotulo, doc, resume, cenario });

    if (cenario.minimoPaginas) exigirVivacidade(registrarFalha, `${rotulo}: paginas geradas (o cenario precisa dividir)`, doc.pages.length, cenario.minimoPaginas);

    // Premissa do hit-test: nenhum no rotacionado.
    percorrer(doc.pages.flatMap(p => p.nodes), node => igual(registrarFalha, `${rotulo}: rotacao de ${node.id}`, node.rotation, 0));

    const conta = verificarDocumento(registrarFalha, rotulo, doc, resume);
    totais[template] = { sondados: (totais[template]?.sondados || 0) + conta.sondados, faixa: (totais[template]?.faixa || 0) + conta.faixa };
    console.log(`  ${rotulo.padEnd(54)} ${doc.pages.length} pag | sondados ${String(conta.sondados).padStart(3)} | sobrepostos ${conta.sobrepostos} | ignorados ${conta.ignorados}`);

    if (cenario.exigeIndiceDeslocado) {
      // O cenario so presta se o indice do `binding` for MESMO diferente do real — senao testar por indice passaria.
      const alvos = doc.pages.flatMap(p => listPageTargets(p));
      const exp = alvos.find(a => a.binding.path.startsWith('experiences.1.') && a.binding.sourceId === 'exp-B');
      exigirVivacidade(registrarFalha, `${rotulo}: experiencia com indice filtrado (1) diferente do real (2)`, exp ? 1 : 0);
      if (exp) igual(registrarFalha, `${rotulo}: indice real da exp-B`, resume.experiences.findIndex(e => e.id === 'exp-B'), 2);
    }
  }
}

for (const template of TEMPLATES) {
  exigirVivacidade(registrarFalha, `${template}: nos sondados`, totais[template]?.sondados || 0, 60);
}
exigirVivacidade(registrarFalha, 'modern: pontos de faixa testados', totais['template-modern']?.faixa || 0, 3);

// Nome, cargo, foto e contatos: o MESMO card nos tres templates, mesmo com a geometria diferente.
console.log('Mesmo campo, mesmo card nos 3 templates');
{
  const stepsPorTemplate = TEMPLATES.map(template => {
    const resume = curriculo(template);
    const doc = buildCanvasDocument(resume);
    const alvos = listPageTargets(doc.pages[0]);
    const passo = (id: string) => {
      const alvo = alvos.find(a => a.nodeId === id);
      if (!alvo) return `sem ${id}`;
      const hit = hitTestPage(doc.pages[0], (alvo.rect.left + alvo.rect.right) / 2, (alvo.rect.top + alvo.rect.bottom) / 2);
      return hit ? resolveEditTarget(hit.binding, resume)?.step : 'nada';
    };
    const posicao = (id: string) => { const a = alvos.find(x => x.nodeId === id); return a ? `${Math.round(a.rect.left)},${Math.round(a.rect.top)}` : '-'; };
    return { template, steps: ['name', 'job-title', 'profile-image', 'contact-0'].map(passo), posicoes: ['name', 'job-title', 'profile-image', 'contact-0'].map(posicao) };
  });
  for (const t of stepsPorTemplate) igual(registrarFalha, `${t.template}: steps de nome, cargo, foto e e-mail`, t.steps, ['name', 'role', 'photo', 'contact']);
  // Se a geometria fosse igual nos 3, o teste nao provaria independencia de layout.
  exigirVivacidade(registrarFalha, 'templates com posicao de nome/foto/contato diferente', new Set(stepsPorTemplate.map(t => t.posicoes.join('|'))).size, 2);
}

console.log('Pagina 2: continuacao aponta para o mesmo item');
{
  const dividido = documentos.filter(d => d.cenario.minimoPaginas);
  exigirVivacidade(registrarFalha, 'documentos que dividem de pagina', dividido.length, 3);
  let continuacoes = 0;
  for (const { rotulo, doc, resume } of dividido) {
    doc.pages.slice(1).forEach(page => {
      for (const alvo of listPageTargets(page)) {
        const cont = /^exp-desc-(\d+)-cont-/.exec(alvo.nodeId);
        if (!cont) continue;
        continuacoes += 1;
        const exp = resume.experiences[Number(cont[1])];
        const hit = hitTestPage(page, (alvo.rect.left + alvo.rect.right) / 2, (alvo.rect.top + alvo.rect.bottom) / 2);
        igual(registrarFalha, `${rotulo}: continuacao ${alvo.nodeId}`, hit && resolveEditTarget(hit.binding, resume), { step: 'exp', itemId: exp.id });
      }
    });
  }
  exigirVivacidade(registrarFalha, 'fragmentos de continuacao na pagina 2', continuacoes, 3);
}

console.log('Pontos em branco nao abrem nada');
{
  for (const { rotulo, doc } of documentos.filter(d => d.cenario.nome === 'completo')) {
    igual(registrarFalha, `${rotulo}: canto inferior esquerdo`, hitTestPage(doc.pages[0], 3, doc.pages[0].height - 3), null);
    igual(registrarFalha, `${rotulo}: ponto fora da folha`, hitTestPage(doc.pages[0], -5, 50), null);
  }
  const classico = documentos.find(d => d.rotulo === 'classic/completo');
  // Sem faixa (Classico/Minimalista), o topo vazio da folha nao e nada.
  igual(registrarFalha, 'classic: canto superior esquerdo', classico && hitTestPage(classico.doc.pages[0], 3, 3), null);
}

/* ---------- resolveEditTarget: a tabela ---------- */

console.log('resolveEditTarget');
{
  const resume = curriculo('template-modern', { experiences: [curriculo('template-modern').experiences[0], EM_BRANCO] });
  const alvo = (source: 'resume' | 'theme' | 'generated' | 'asset', path: string, sourceId?: string, order?: readonly FormStep[]) => resolveEditTarget({ source, path, ...(sourceId ? { sourceId } : {}) }, resume, order);
  const casos: Array<[string, EditTarget | null, EditTarget | null]> = [
    ['nome', alvo('resume', 'personalInfo.name'), { step: 'name' }],
    ['cargo', alvo('resume', 'personalInfo.jobTitle'), { step: 'role' }],
    ['foto', alvo('resume', 'personalInfo.profilePicture'), { step: 'photo' }],
    ['email', alvo('resume', 'personalInfo.email'), { step: 'contact' }],
    ['telefone', alvo('resume', 'personalInfo.phone'), { step: 'contact' }],
    ['whatsapp', alvo('resume', 'personalInfo.whatsappPhone'), { step: 'contact' }],
    ['endereco', alvo('resume', 'personalInfo.address'), { step: 'address' }],
    ['idade', alvo('resume', 'personalInfo.age'), { step: 'age' }],
    ['estado civil', alvo('resume', 'personalInfo.maritalStatus'), { step: 'marital' }],
    ['cnh', alvo('resume', 'personalInfo.cnh'), { step: 'cnh' }],
    ['resumo', alvo('resume', 'summary'), { step: 'summary' }],
    ['experiencia (cargo)', alvo('resume', 'experiences.0.jobTitle', 'exp-A'), { step: 'exp', itemId: 'exp-A' }],
    ['experiencia (empresa)', alvo('resume', 'experiences.0.company', 'exp-A'), { step: 'exp', itemId: 'exp-A' }],
    ['experiencia (descricao)', alvo('resume', 'experiences.0.description', 'exp-A'), { step: 'exp', itemId: 'exp-A' }],
    ['experiencia (datas)', alvo('resume', 'experiences.0.dates', 'exp-A'), { step: 'period', itemId: 'exp-A' }],
    ['experiencia: id que sumiu', alvo('resume', 'experiences.0.jobTitle', 'exp-FANTASMA'), { step: 'exp' }],
    ['experiencia: sem id', alvo('resume', 'experiences.0.jobTitle'), { step: 'exp' }],
    ['datas sem id: abre a lista, nao o periodo de outra', alvo('resume', 'experiences.0.dates'), { step: 'exp' }],
    ['formacao', alvo('resume', 'education.1.degree', 'edu-B'), { step: 'edu', itemId: 'edu-B' }],
    ['formacao: id que sumiu', alvo('resume', 'education.1.degree', 'edu-FANTASMA'), { step: 'edu' }],
    ['curso', alvo('resume', 'courses.2.completionDate', 'cur-C'), { step: 'courses', itemId: 'cur-C' }],
    ['curso: sem id', alvo('resume', 'courses.2.name'), { step: 'courses' }],
    ['idioma', alvo('resume', 'languages.0.proficiency', 'lang-A'), { step: 'langs' }],
    ['habilidade', alvo('resume', 'skills.3'), { step: 'skills' }],
    ['habilidades (lista)', alvo('resume', 'skills'), { step: 'skills' }],
    ['titulo: resumo', alvo('generated', 'sections.summary.title'), { step: 'summary' }],
    ['titulo: experiencia', alvo('generated', 'sections.experience.title'), { step: 'exp' }],
    ['titulo: formacao', alvo('generated', 'sections.education.title'), { step: 'edu' }],
    ['titulo: cursos', alvo('generated', 'sections.courses.title'), { step: 'courses' }],
    ['titulo: idiomas', alvo('generated', 'sections.languages.title'), { step: 'langs' }],
    ['titulo: habilidades', alvo('generated', 'sections.skills.title'), { step: 'skills' }],
    // O card "Redes e QR Codes" existe sempre: nao depende de `order` (fica fora da lista de etapas obrigatorias).
    ['qr', alvo('generated', 'qr'), { step: 'qr' }],
    ['qr com a lista sem experiencia', alvo('generated', 'qr', undefined, FORM_STEPS.filter(k => k !== 'exp' && k !== 'period')), { step: 'qr' }],
    ['qr com a lista de etapas vazia', alvo('generated', 'qr', undefined, []), { step: 'qr' }],
    ['faixa (theme/color)', alvo('theme', 'color'), { step: 'style' }],
    // O path `color` so vale com source `theme`: a mesma string vinda de outro lugar nao e a faixa.
    ['color com source errado', alvo('resume', 'color'), null],
    ['theme com outro path', alvo('theme', 'fontFamily'), null],
    ['path desconhecido', alvo('resume', 'personalInfo.xyz'), null],
    ['titulo de secao desconhecida', alvo('generated', 'sections.nada.title'), null],
    ['source asset', alvo('asset', 'x'), null],
    // Primeiro emprego: sem card de experiencia nem de periodo.
    ['sem experiencia (bin=no): experiencia', alvo('resume', 'experiences.0.jobTitle', 'exp-A', FORM_STEPS.filter(k => k !== 'exp' && k !== 'period')), null],
    ['sem experiencia (bin=no): periodo', alvo('resume', 'experiences.0.dates', 'exp-A', FORM_STEPS.filter(k => k !== 'exp' && k !== 'period')), null],
    ['sem experiencia (bin=no): nome continua', alvo('resume', 'personalInfo.name', undefined, FORM_STEPS.filter(k => k !== 'exp' && k !== 'period')), { step: 'name' }],
  ];
  for (const [nome, obtido, esperadoTarget] of casos) igual(registrarFalha, nome, obtido, esperadoTarget);
  exigirVivacidade(registrarFalha, 'casos da tabela de resolveEditTarget', casos.length, 40);
}

/* ---------- mutacoes: o verificador sabe falhar? ---------- */

console.log('Mutacoes (cada uma PRECISA ser pega)');
{
  const exigirPego = (nome: string, executar: (falhar: Falhar) => void) => {
    const pegas: string[] = [];
    executar(m => pegas.push(m));
    verificacoes += 1;
    if (!pegas.length) registrarFalha(`mutacao NAO pega: ${nome} — o verificador nao acusou nada, entao o verde nao prova isso.`);
    else console.log(`  pega: ${nome} (${pegas.length} falha(s) acusadas)`);
  };
  const clonar = <T,>(valor: T): T => JSON.parse(JSON.stringify(valor));
  const alvoDoc = documentos.find(d => d.rotulo === 'modern/item em branco no meio');
  const alvoClassico = documentos.find(d => d.rotulo === 'classic/item em branco no meio');
  if (!alvoDoc || !alvoClassico) {
    registrarFalha('mutacoes: documento de base nao encontrado');
  } else {
    const semMutacao: string[] = [];
    verificarDocumento(m => semMutacao.push(m), 'controle', alvoDoc.doc, alvoDoc.resume);
    igual(registrarFalha, 'controle: sem mutacao o verificador nao acusa nada', semMutacao, []);

    exigirPego('apagar o sourceId de todos os bindings (volta ao indice filtrado)', falhar => {
      const doc = clonar(alvoDoc.doc);
      percorrer(doc.pages.flatMap(p => p.nodes), node => { if (node.binding) delete node.binding.sourceId; });
      verificarDocumento(falhar, 'mut-sourceId', doc, alvoDoc.resume);
    });

    exigirPego('trocar os bindings de nome e cargo', falhar => {
      const doc = clonar(alvoDoc.doc);
      const nos: CanvasNode[] = [];
      percorrer(doc.pages[0].nodes, node => { if (node.id === 'name' || node.id === 'job-title') nos.push(node); });
      const [a, b] = nos;
      const troca = a.binding;
      a.binding = b.binding;
      b.binding = troca;
      verificarDocumento(falhar, 'mut-troca', doc, alvoDoc.resume);
    });

    exigirPego('apontar o binding de uma experiencia para o indice vizinho', falhar => {
      const doc = clonar(alvoClassico.doc);
      percorrer(doc.pages[0].nodes, node => { if (node.id === 'exp-title-1' && node.binding) node.binding.sourceId = 'exp-A'; });
      verificarDocumento(falhar, 'mut-vizinho', doc, alvoClassico.resume);
    });

    exigirPego('apagar o binding da foto', falhar => {
      const doc = clonar(alvoDoc.doc);
      percorrer(doc.pages[0].nodes, node => { if (node.id === 'profile-image') delete node.binding; });
      verificarDocumento(falhar, 'mut-foto', doc, alvoDoc.resume);
    });

    exigirPego('mudar o path da faixa de theme para resume', falhar => {
      const doc = clonar(alvoDoc.doc);
      percorrer(doc.pages[0].nodes, node => { if (node.id === 'header-bg' && node.binding) node.binding.source = 'resume'; });
      verificarDocumento(falhar, 'mut-faixa', doc, alvoDoc.resume);
    });

    exigirPego('inverter a ordem de desenho no algoritmo (o de baixo vence)', falhar => verificarAlgoritmo(falhar, true));
  }
}

exigirVivacidade(registrarFalha, 'verificacoes executadas', verificacoes, 400);

if (falhas.length) {
  console.log(`vel-preview-target: ${falhas.length} FALHA(S)`);
  for (const f of falhas) console.log(`  FAIL ${f}`);
  process.exit(1);
}
console.log(`vel-preview-target: ${verificacoes} verificações PASS`);
