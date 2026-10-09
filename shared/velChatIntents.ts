import type { ResumeData } from '../types.js';
import { type VelEdit, type VelOpen, type VelOpenStep } from './velChatEdits.js';
import { buildWhatsappQrUrl } from './qrContract.js';
import { interpretVelSegment, splitVelMessage, velColors } from '../packages/intent-engine/src/vel.js';

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[.!?…]+$/g, '').replace(/\s+/g, ' ').trim();

export type VelChatIntent =
  | { kind: 'open'; open: VelOpen }
  | { kind: 'edits'; edits: VelEdit[] }
  | { kind: 'view'; view: 'cv' | 'chat' }
  | { kind: 'steps' }
  | { kind: 'next' }
  | { kind: 'undo' };

const COLORS = velColors;

const TOPICS: Array<[RegExp, VelOpenStep, string]> = [
  [/^(?:meu )?nome(?: completo)?(?: e)?$/, 'name', 'Preencher nome'],
  [/^(?:(?:meu|o) )?cargo(?: desejado)?(?: e)?$/, 'role', 'Escolher cargo'],
  [/^(?:minhas? )?(?:experiencias?(?: profissionais?)?|emprego|empresa)$/, 'exp', 'Editar experiência'],
  [/^(?:meu )?(?:periodo|datas?)(?: de trabalho| da experiencia)?$/, 'period', 'Preencher período'],
  [/^(?:minha )?(?:formacao(?: academica)?|escolaridade|educacao|faculdade)(?: e)?$/, 'edu', 'Editar formação'],
  [/^(?:meus? )?cursos?(?: e)?$/, 'courses', 'Adicionar curso'],
  [/^(?:(?:meus?|minha) )?(?:contatos?|telefone|whatsapp|e-?mail|linkedin)(?: e)?$/, 'contact', 'Preencher contato'],
  [/^(?:meu )?endereco(?: e)?$/, 'address', 'Preencher endereço'],
  [/^(?:minha )?idade(?: e)?$/, 'age', 'Preencher idade'],
  [/^(?:meu )?estado civil(?: e)?$/, 'marital', 'Estado civil'],
  [/^(?:minha )?(?:cnh|habilitacao)$/, 'cnh', 'Preencher CNH'],
  [/^(?:(?:a|minha|o|meu) )?(?:cor|cores|modelo|visual|estilo)(?: do (?:meu )?curriculo)?$/, 'style', 'Mudar visual'],
  [/^(?:(?:a|minha) )?foto$/, 'photo', 'Escolher foto'],
  [/^(?:meus? )?idiomas?$/, 'langs', 'Adicionar idioma'],
  [/^(?:minhas? )?habilidades?$/, 'skills', 'Escolher habilidades'],
  [/^(?:meu )?(?:resumo|sobre mim)$/, 'summary', 'Editar resumo'],
  [/^(?:minhas? )?(?:redes(?: sociais)?(?: e qr codes)?|qr codes?)$/, 'qr', 'Redes e QR Codes'],
];

/** Atalhos sem dados abrem cards; comandos completos continuam como edição, nunca como cargo. */
export function resolveVelChatIntent(raw: string, resume: ResumeData, suggestion = false): VelChatIntent | null {
  const t = norm(raw);
  if (suggestion && COLORS[t]) return { kind: 'edits', edits: [{ op: 'style', color: COLORS[t] }] };
  const simpleTemplate = ({ classico: 'classic', moderno: 'modern', minimalista: 'minimalist' } as Record<string, 'classic' | 'modern' | 'minimalist'>)[t];
  if (suggestion && simpleTemplate) return { kind: 'edits', edits: [{ op: 'style', template: simpleTemplate }] };
  if (/^(?:ver |abrir |mostrar )?(?:etapas|todas as etapas)$/.test(t)) return { kind: 'steps' };
  if (/^(?:proxim[oa](?: etapa| passo)?|continuar preenchendo)$/.test(t)) return { kind: 'next' };
  if (/^(?:desfazer|desfaca)(?: a ultima alteracao)?$/.test(t)) return { kind: 'undo' };
  if (/^(?:ver|mostrar|mostre)(?: meu| o)? curriculo$/.test(t)) return { kind: 'view', view: 'cv' };
  if (/^(?:ver|mostrar|mostre)(?: a)? (?:conversa|chat)$/.test(t)) return { kind: 'view', view: 'chat' };

  // A cor e o modelo têm valores fechados e podem ser aplicados sem depender do provedor.
  const command = t.replace(/^(?:por favor,? )?(?:(?:eu )?(?:quero|queria|preciso|gostaria de)(?: de)? |(?:voce )?pode )/, '').replace(/ por favor$/, '').trim();
  const color = command.match(/^(?:mude|mudar|troque|trocar|altere|alterar|coloque|colocar|deixe|deixar)(?: a)? cor(?: do (?:meu )?curriculo)? (?:para |pra |em |de )?(#[0-9a-f]{6}|azul escuro|verde claro|azul|verde|roxo|rosa|cinza|vermelho|laranja|preto)$/i)
    || command.match(/^cor (#[0-9a-f]{6}|azul escuro|verde claro|azul|verde|roxo|rosa|cinza|vermelho|laranja|preto)$/i)
    || command.match(/^(?:mude|mudar|troque|trocar|deixe|deixar|coloque|colocar)(?: o| meu| o meu)? curriculo (?:para |pra |em |na cor )?(#[0-9a-f]{6}|azul escuro|verde claro|azul|verde|roxo|rosa|cinza|vermelho|laranja|preto)$/i);
  if (color) return { kind: 'edits', edits: [{ op: 'style', color: COLORS[color[1]] || color[1] }] };
  const template = command.match(/^(?:(?:mude|mudar|troque|trocar|use|usar|coloque|colocar)(?: o)? )?modelo(?: do (?:meu )?curriculo)? (?:para |pra |em )?(classico|moderno|minimalista)$/);
  if (template) return { kind: 'edits', edits: [{ op: 'style', template: ({ classico: 'classic', moderno: 'modern', minimalista: 'minimalist' } as const)[template[1] as 'classico' | 'moderno' | 'minimalista'] }] };
  const qr = command.match(/^(ative|ativar|ligue|ligar|mostre|mostrar|desative|desativar|desligue|desligar|oculte|ocultar|remova|remover)(?: o)? qr(?: code)?(?: do)? (whatsapp|linkedin)(?: do curriculo)?$/);
  if (qr) {
    const enabled = /^(ative|ativar|ligue|ligar|mostre|mostrar)$/.test(qr[1]);
    if (enabled && !(qr[2] === 'whatsapp' ? buildWhatsappQrUrl(resume.personalInfo.whatsappPhone || resume.personalInfo.phone) : resume.personalInfo.linkedin?.trim())) {
      return { kind: 'open', open: { step: 'contact', mode: 'card', label: 'Preencher contato' } };
    }
    return { kind: 'edits', edits: [{ op: 'style', ...(qr[2] === 'whatsapp' ? { showQRCode: enabled } : { showLinkedinQr: enabled }) }] };
  }
  if (/^(?:remova|remover|tire|tirar|exclua|excluir)(?: a minha| minha| a)? foto(?: do curriculo)?$/.test(command)) return { kind: 'edits', edits: [{ op: 'photo_remove' }] };

  if (/^(?:comecar do zero|novo curriculo|como comecar)$/.test(command)) return { kind: 'open', open: { step: 'start', mode: 'card', label: 'Como começar' } };
  if (/^(?:importar(?: com ia)?(?: meu| um| o)?(?: curriculo)?|enviar (?:um |meu )?(?:curriculo|arquivo|pdf|word))$/.test(command)) return { kind: 'open', open: { step: 'ai', mode: 'card', label: 'Importar currículo' } };
  if (/^(?:enviar |importar )?(?:minha |a )?carteira(?: de trabalho)?(?: digital)?$/.test(command)) return { kind: 'open', open: { step: 'ctps', mode: 'card', label: 'Enviar carteira' } };
  if (/^(?:baixar(?: meu| o)?(?: curriculo| arquivos| pdf| word| png)?|finalizar(?: e baixar)?|pagar|pagamento)$/.test(command)) return { kind: 'open', open: { step: 'pay', mode: 'card', label: 'Finalizar e baixar' } };
  if (/^(?:primeiro emprego|nao tenho experiencia|ja trabalhou)$/.test(command)) return { kind: 'open', open: { step: 'bin', mode: 'card', label: 'Já trabalhou?' } };
  if (/^(?:tenho experiencia|ja trabalhei)$/.test(command)) return { kind: 'open', open: { step: 'exp', mode: 'card', label: 'Preencher experiência' } };
  if (/^(?:eu )?tenho cnh$/.test(command)) return { kind: 'open', open: { step: 'cnh', mode: 'card', label: 'Preencher CNH' } };

  // Gerar texto exige IA; sem fatos disponíveis, pede o preenchimento no card correspondente.
  if (/^(?:escreva|escrever|melhore|melhorar)(?: o| meu)? resumo$/.test(command)) {
    if (!resume.summary.trim() && !resume.personalInfo.jobTitle.trim() && !resume.experiences.some(e => e.description.trim()) && !resume.education.some(e => e.degree.trim())) return { kind: 'open', open: { step: 'summary', mode: 'card', label: 'Escrever resumo' } };
    return null;
  }
  if (/^(?:sugira|sugerir|que) habilidades(?: combinam)?$/.test(command)) return null;

  const local = interpretVelSegment(raw, resume);
  if (local.kind === 'edit' && splitVelMessage(raw).length === 1) return { kind: 'edits', edits: local.operations };

  const target = command.replace(/^(?:abrir|abra|enviar|preencher|preencha|editar|edite|mudar|mude|trocar|troque|alterar|altere|atualizar|atualize|adicionar|adicione|incluir|inclua|colocar|coloque|escolher|escolha|revisar|revise)(?: um| uma)?(?: nova| novo)? /, '');
  const topic = TOPICS.find(([re]) => re.test(target));
  if (!topic || (target === command && !suggestion && !/^(?:meu nome|meu cargo|minha idade|meu endereco)/.test(command))) return null;
  const [, step, label] = topic;
  const newItem = (step === 'exp' || step === 'edu') && /^(?:adicionar|adicione|incluir|inclua|colocar|coloque)/.test(command);
  return { kind: 'open', open: { step, mode: 'card', label: newItem ? step === 'exp' ? 'Adicionar experiência' : 'Adicionar formação' : label, ...(newItem ? { new: true } : {}) } };
}

/** Rótulos incompletos ganham um verbo; atalhos repetidos e respostas sem ação são omitidos. */
export function normalizeVelSuggestions(raw: unknown, resume: ResumeData): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const label = item.trim().slice(0, 48);
    if (!label || /^(?:sim|nao|ok|certo|continuar|pronto|meu|minha|adicionar|editar|mudar)$/.test(norm(label))) continue;
    const intent = resolveVelChatIntent(label, resume, true);
    if (!intent && !/^(?:como|qual|quais|que|o que|por que|me ajude|me explique|explique|revise|revisar|escreva|escrever|melhore|melhorar|sugira|sugerir|adapte|adaptar|adicione|adicionar|inclua|incluir|remova|remover|exclua|excluir|troque|trocar|mude|mudar|altere|alterar|coloque|colocar|quero|pode|tenho|meu nome e|meu cargo e)\b/.test(norm(label))) continue;
    const clean = intent?.kind === 'open' ? intent.open.label : label;
    if (!out.some(s => norm(s) === norm(clean))) out.push(clean);
    if (out.length === 3) break;
  }
  return out;
}

export function velReplyAfterExecution(reply: string, request: string, edits: VelEdit[], changed: string[], open: VelOpen | null): string {
  if (changed.length) {
    if (edits.length && edits.every(edit => edit.op === 'collection_clear')) {
      const labels = { experiences:'todas as experiências',education:'todas as formações',courses:'todos os cursos',languages:'todos os idiomas',skills:'todas as habilidades' };
      const changedLabels = { experiences:'experiência',education:'formação',courses:'cursos',languages:'idiomas',skills:'habilidades' };
      const removed = [...new Set(edits.filter(edit => changed.includes(changedLabels[edit.collection])).map(edit => labels[edit.collection]))];
      const items = removed.length > 1 ? `${removed.slice(0,-1).join(', ')} e ${removed.at(-1)}` : removed[0];
      if (items) return `Removi ${items} do seu currículo.`;
    }
    const articles: Record<string, string> = { nome: 'o', cargo: 'o', 'e-mail': 'o', telefone: 'o', WhatsApp: 'o', endereço: 'o', idade: 'a', 'estado civil': 'o', CNH: 'a', LinkedIn: 'o', resumo: 'o', visual: 'o', habilidades: 'as', idiomas: 'os', cursos: 'os', experiência: 'a', formação: 'a', foto: 'a', 'QR Codes': 'os' };
    const labels = changed.map(label => `${articles[label] || 'o'} ${label}`);
    const items = labels.length > 1 ? `${labels.slice(0, -1).join(', ')} e ${labels[labels.length - 1]}` : labels[0];
    return `Atualizei ${items} do seu currículo.`;
  }
  if (edits.length) return 'Não houve alteração no currículo. Os dados podem já estar iguais ou o item indicado não foi encontrado.';
  if (open?.mode === 'card') return `Vamos preencher no card: ${open.label.toLocaleLowerCase('pt-BR')}.`;
  const claimsChange = /\b(?:mudei|troquei|alterei|atualizei|adicionei|inclui|removi|exclui|apaguei|melhorei|reescrevi|ajustei|salvei|ativei|desativei|abri|feito|pronto|alterad[oa]|atualizad[oa]|adicionad[oa]|mudou|foi alterad[oa])\b/i.test(norm(reply));
  const asksChange = /^(?:(?:eu )?(?:quero|queria|preciso|gostaria de) |(?:voce )?pode )?(?:mude|mudar|troque|trocar|altere|alterar|adicione|adicionar|inclua|incluir|remova|remover|exclua|excluir|apague|apagar|melhore|melhorar|reescreva|reescrever|ajuste|ajustar|escreva|escrever|coloque|colocar|atualize|atualizar|ative|ativar|desative|desativar)\b/.test(norm(request));
  if (claimsChange || (asksChange && !open && !/[?]/.test(reply))) return 'Não apliquei nenhuma alteração no currículo. Informe o que deseja mudar ou use o card correspondente.';
  return reply;
}
