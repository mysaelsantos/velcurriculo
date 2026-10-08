import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Education, Experience, QrLink, ResumeData } from '../../types';
import { getImportFileValidationError } from '../../services/importFileValidation';
import { montarRessalvasDaImportacao } from '../../shared/importWarnings';
import { MAX_PROFESSIONAL_EXPERIENCES } from '../../shared/resumeLimits';
import {
  type ChatAction, type ChatMessage, type FormStep, type Period, type StepKey,
  CHAR_LIMITS, FORM_STEPS, STEP_LABEL, TEMPLATES, createId, emptyExperience, emptyResume, fmtName,
  isEmailValid, periodFromExperience, stepsCoveredBy, toResumeDate,
} from './velModel';
import {
  BASE_PRICE, PIX_RESTORE_WINDOW_MS, PIX_TTL_MS, type DownloadFormat, type PixSession, type SavedResume,
  askVel, clearPixSession, createPixPayment, versionId, downloadResume, isPixPaid, readPaidSnapshots, readPixSession, readSavedResumes,
  rememberPaidSnapshot, savePixSession, saveResumeToHistory, sendReview, validateCoupon,
} from './velServices';
import { moveItem } from './VelSortable';
import type { EditTarget } from './velEditTarget';
import { applyVelEdits, resumeForAssistant } from '../../shared/velChatEdits';
import { looksLikeRole, nameFromAnswer, noDashes } from '../../shared/velText';

/**
 * Máquina de estados da interface Vel.
 *
 * Porta a lógica do protótipo "Vel Híbrido" (Claude Design), trocando os dados fictícios pelas
 * chamadas reais: importação com IA, cupom, Pix do Mercado Pago, motor Canva para download e
 * avaliação. O currículo editado é sempre um `ResumeData` completo.
 */

export type Bin = 'yes' | 'no' | null;
type Toast = { typing?: boolean; text?: string; action?: ChatAction } | null;
type ImportKind = 'ai' | 'ct';

export type Flow = {
  phase: 1 | 2;
  view: 'chat' | 'cv';
  step: StepKey;
  open: boolean;
  list: boolean;
  edit: boolean;
  dir: 1 | -1;
  done: FormStep[];
  msgs: ChatMessage[];
  bin: Bin;
  period: Period;
  rateShown: boolean;
  /** Experiência e formação em edição (as etapas editam uma de cada vez). */
  expIdx: number;
  eduIdx: number;
  /** Etapa para onde voltar ao confirmar (ex.: o período aberto pelo card da experiência). */
  returnStep?: StepKey;
};

type Draft = {
  t: number; resume: ResumeData; flow: Flow; pix?: PixSession | null; fromClassic?: boolean; fromWhatsapp?: boolean;
  /** Pagamento no WhatsApp: 'pago' = ja pagou la (o card avisa, para nao pagar de novo aqui). */
  whatsappPagamento?: 'aberto' | 'pix_aberto' | 'pago';
};

const DRAFT_KEY = 'vel:draft:v1';
const HELLO = 'Oi! Eu sou a Vel. Vou montar seu currículo com você. Como você quer começar?';

const initialFlow = (): Flow => ({
  phase: 1, view: 'chat', step: 'start', open: false, list: false, edit: false, dir: 1, done: [],
  msgs: [{ role: 'asst', text: HELLO, born: Date.now() }],
  bin: null, period: periodFromExperience(undefined), rateShown: false, expIdx: 0, eduIdx: 0,
});

const readDraft = (): Draft | null => {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null') as Draft | null;
    return d && d.flow && d.resume && d.flow.done?.length ? d : null;
  } catch {
    return null;
  }
};

/**
 * Currículo começado no editor clássico (`inProgressResume`). Quem troca de interface no meio
 * não pode perder o que já preencheu: vira um rascunho da Vel, com as etapas já cobertas.
 */
const readClassicDraft = (): Draft | null => {
  try {
    const saved = JSON.parse(localStorage.getItem('inProgressResume') || 'null') as { resumeData?: ResumeData } | null;
    const data = saved?.resumeData;
    if (!data?.personalInfo) return null;
    const resume: ResumeData = { ...emptyResume(), ...data, personalInfo: { ...emptyResume().personalInfo, ...data.personalInfo }, style: { ...emptyResume().style, ...data.style } };
    const done = stepsCoveredBy(resume);
    if (!done.length) return null;
    return {
      t: Date.now(),
      fromClassic: true,
      resume,
      flow: { ...initialFlow(), phase: 2, view: 'cv', done, bin: resume.experiences.length ? 'yes' : null, period: periodFromExperience(resume.experiences[0]) },
    };
  } catch {
    return null;
  }
};

/**
 * Curriculo vindo do WhatsApp ("continuar pelo site"): o bot manda `?continuar=CODIGO` e aqui
 * o codigo vira um rascunho da Vel, com as etapas ja cobertas (mesmo caminho do editor classico).
 */
const draftFromWhatsapp = (data: Partial<ResumeData>, etapas: { feitas?: string[]; bin?: Bin } = {}): Draft | null => {
  if (!data?.personalInfo) return null;
  const base = emptyResume();
  const resume: ResumeData = { ...base, ...data, personalInfo: { ...base.personalInfo, ...data.personalInfo }, style: { ...base.style, ...data.style } } as ResumeData;
  // Os dados mostram o que foi preenchido; as etapas do bot, o que o cliente PULOU ou respondeu
  // sem gerar dado (primeiro emprego, opcionais, foto, resumo): nao pergunta de novo.
  const resolvidas = (etapas.feitas || []).filter((k): k is FormStep => (FORM_STEPS as string[]).includes(k));
  const done = [...new Set([...stepsCoveredBy(resume), ...resolvidas])];
  return {
    t: Date.now(),
    fromWhatsapp: true,
    resume,
    flow: { ...initialFlow(), phase: done.length ? 2 : 1, view: done.length ? 'cv' : 'chat', done, bin: resume.experiences.length ? 'yes' : etapas.bin ?? null, period: periodFromExperience(resume.experiences[0]) },
  };
};

const errorText = (error: unknown, fallback: string) => {
  const detail = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  if (!detail.trim()) return fallback;
  if (/unexpected token|json|html/i.test(detail)) return 'O servidor de análise não respondeu como esperado. Tente de novo em instantes.';
  return detail;
};

export function useVelFlow() {
  const [resume, setResume] = useState<ResumeData>(emptyResume);
  const [flow, setFlow] = useState<Flow>(initialFlow);
  const [typing, setTyping] = useState(false);
  const [toast, setToast] = useState<Toast>(null);
  const [unread, setUnread] = useState(0);
  const [flash, setFlash] = useState<string | null>(null);
  const [resumeOffer, setResumeOffer] = useState<Draft | null>(null);
  const [intro, setIntro] = useState<'show' | 'leaving' | null>('show');
  const [history, setHistory] = useState<SavedResume[]>(readSavedResumes);

  // Subestados de etapa que mudam o botão principal (seletor de cor, recorte de foto).
  const [picker, setPicker] = useState(false);
  const [cropping, setCropping] = useState(false);
  const [periodTab, setPeriodTab] = useState<'start' | 'end'>('start');

  /*
   * Toque na prévia do currículo (ver `openCard`). FICA FORA do `Flow` de propósito: o `Flow` vai
   * inteiro para o rascunho (`vel:draft:v1`), e um foco guardado ali sobreviveria ao toque e
   * reabriria o mesmo curso/QR em navegações que nada têm a ver com a prévia (Etapas → Cursos).
   * `focus` é lido uma vez, na montagem do card, e apagado em seguida (`clearFocus`).
   */
  const [cardNonce, setCardNonce] = useState(0);
  const [focus, setFocus] = useState<{ step: StepKey; id?: string } | null>(null);

  // Importação
  const [importFile, setImportFile] = useState<{ ai: File | null; ct: File | null }>({ ai: null, ct: null });
  const [importErr, setImportErr] = useState<{ kind: ImportKind; message: string } | null>(null);
  const [importState, setImportState] = useState<'busy' | 'done' | null>(null);

  // Pagamento
  const [agree, setAgree] = useState(false);
  const [terms, setTerms] = useState(false);
  const [nudge, setNudge] = useState(false);
  const [coupon, setCoupon] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discount: number } | null>(null);
  const [couponMsg, setCouponMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [couponBusy, setCouponBusy] = useState(false);
  const [couponFromLink, setCouponFromLink] = useState(false);
  const [pix, setPix] = useState<PixSession | null>(null);
  const [pixState, setPixState] = useState<'idle' | 'creating' | 'waiting' | 'checking' | 'expired' | 'error'>('idle');
  const [pixNote, setPixNote] = useState<string | null>(null);
  const [paidVersion, setPaidVersion] = useState(0);

  // Download e avaliação
  const [dl, setDl] = useState<Partial<Record<DownloadFormat, 'busy' | 'done'>>>({});
  const [rating, setRating] = useState(0);
  const [rateTags, setRateTags] = useState<string[]>([]);
  const [rateText, setRateText] = useState('');

  const timers = useRef<number[]>([]);
  const toastTimer = useRef<number | null>(null);
  const flowRef = useRef(flow);
  const resumeRef = useRef(resume);
  flowRef.current = flow;
  resumeRef.current = resume;

  const later = useCallback((fn: () => void, ms: number) => {
    const t = window.setTimeout(fn, ms);
    timers.current.push(t);
    return t;
  }, []);

  useEffect(() => () => { timers.current.forEach(clearTimeout); }, []);

  /* ---------------- derivados ---------------- */

  const order = useMemo(
    () => FORM_STEPS.filter(k => !(flow.bin === 'no' && (k === 'exp' || k === 'period'))),
    [flow.bin],
  );
  const pending = useCallback((done: FormStep[] = flowRef.current.done, bin: Bin = flowRef.current.bin) => (
    FORM_STEPS.filter(k => !(bin === 'no' && (k === 'exp' || k === 'period'))).filter(k => !done.includes(k))
  ), []);
  const snapshotKey = useMemo(() => versionId(resume), [resume]);
  // paidVersion força a releitura depois de um pagamento confirmado.
  const isPaid = useMemo(() => readPaidSnapshots().includes(snapshotKey), [snapshotKey, paidVersion]);
  const price = Math.max(0.01, BASE_PRICE - (appliedCoupon?.discount || 0));
  /**
   * A prévia aceita toque para editar? Só na fase do currículo, e nunca quando trocar de card
   * estragaria algo em andamento: o Pix aberto (a consulta de pagamento só roda no step `pix`),
   * o recorte de foto (perderia o enquadramento), a importação (o resultado sobrescreve tudo) e
   * os cartões que cobrem a tela (intro, "continuar de onde parou").
   */
  const canEditFromPreview = flow.phase === 2 && !intro && !resumeOffer && flow.step !== 'pix' && !cropping && importState !== 'busy';
  const first = (resume.personalInfo.name || '').split(' ')[0];

  /* ---------------- rascunho ---------------- */

  useEffect(() => {
    const draft = readDraft() || readClassicDraft();
    if (draft) {
      setResumeOffer(draft);
      setIntro(null);
    }

    // Link do WhatsApp (?continuar=CODIGO): o que o cliente preencheu la vence o rascunho local,
    // porque ele clicou no link de proposito. O codigo sai da URL na hora (nao fica no historico).
    // O codigo vem no FRAGMENTO (#continuar=) e e enviado por POST: assim nunca aparece em log de
    // servidor. `?continuar=` ainda e aceito (os primeiros links de teste foram assim).
    const codigo = window.location.hash.match(/^#continuar=([A-Za-z0-9_-]+)/)?.[1]
      || new URLSearchParams(window.location.search).get('continuar');
    if (codigo) {
      window.history.replaceState(null, '', window.location.pathname);
      fetch('/api/continuar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ codigo }) })
        .then(async (resposta) => {
          const corpo = await resposta.json().catch(() => ({}));
          const doWhatsapp = resposta.ok ? draftFromWhatsapp(corpo.resume, corpo.etapas) : null;
          if (doWhatsapp) doWhatsapp.whatsappPagamento = corpo.situacao;
          if (doWhatsapp) {
            // O curriculo ja aparece ATRAS do card de boas-vindas (pedido do dono, 07/10/2026):
            // o cliente que saiu do WhatsApp ve o que montou antes de escolher o que fazer.
            setResume(doWhatsapp.resume);
            resumeRef.current = doWhatsapp.resume;
            setFlow({ ...doWhatsapp.flow, view: 'cv', phase: 2, open: false, list: false, edit: false });
            setResumeOffer(doWhatsapp);
            setIntro(null);
          } else {
            // Na conversa (o toast so aparece na tela do curriculo, e aqui o cliente esta no inicio).
            setIntro(null);
            setFlow(f => ({ ...f, open: true, msgs: [...f.msgs, { role: 'asst', text: 'Esse link do WhatsApp venceu ou já não vale mais. Peça um novo por lá, ou comece por aqui mesmo.', born: Date.now() }] }));
          }
        })
        .catch(() => undefined);
    }

    // Cupom de link de parceiro (#/?cupom=CODIGO ou ?cupom=CODIGO), como em produção:
    // preenche o campo e tira o código da URL para não reprocessar.
    const match = `${window.location.search}${window.location.hash}`.match(/[?&#/]cupom=([^&#]+)/i);
    if (match?.[1]) {
      const code = decodeURIComponent(match[1]).toUpperCase().trim();
      if (code) {
        setCoupon(code);
        setCouponFromLink(true);
        setCouponMsg({ ok: true, text: `Cupom ${code} veio pelo link e será aplicado no pagamento.` });
        window.history.replaceState(null, '', window.location.pathname);
      }
    }
  }, []);

  useEffect(() => {
    if (resumeOffer || !flow.done.length) return;
    const t = window.setTimeout(() => {
      try {
        const msgs = flow.msgs.map(({ role, text, action }) => ({ role, text, action }));
        localStorage.setItem(DRAFT_KEY, JSON.stringify({ t: Date.now(), resume, flow: { ...flow, msgs }, pix }));
      } catch { /* sem espaço: segue sem rascunho */ }
    }, 400);
    return () => clearTimeout(t);
  }, [resume, flow, pix, resumeOffer]);

  /* ---------------- conversa ---------------- */

  const user = useCallback((text: string) => {
    setFlow(f => ({ ...f, msgs: [...f.msgs, { role: 'user', text }] }));
  }, []);

  const asst = useCallback((raw: string, opts: { action?: ChatAction; extra?: ChatAction; step?: StepKey; delay?: number; suggestions?: string[] } = {}, after?: () => void) => {
    const text = noDashes(raw);
    setTyping(true);
    if (flowRef.current.view === 'cv') setToast({ typing: true });
    later(() => {
      setTyping(false);
      const inCv = flowRef.current.view === 'cv';
      setFlow(f => ({ ...f, msgs: [...f.msgs, { role: 'asst', text, action: opts.action, extra: opts.extra, born: Date.now(), suggestions: opts.suggestions }], ...(opts.step ? { step: opts.step } : {}) }));
      setToast(inCv ? { text, action: opts.extra || opts.action } : null);
      setUnread(u => (inCv ? u + 1 : 0));
      if (toastTimer.current) clearTimeout(toastTimer.current);
      toastTimer.current = later(() => setToast(null), 6000);
      after?.();
    }, opts.delay || 900);
  }, [later]);

  const doFlash = useCallback((sec: string) => {
    setFlash(sec);
    later(() => setFlash(null), 1900);
  }, [later]);

  /* ---------------- edição do currículo ---------------- */

  const patchResume = useCallback((fn: (r: ResumeData) => ResumeData) => setResume(r => fn(r)), []);

  /**
   * Lista de QR Codes extras (`qrLinks`). Ao ficar vazia a CHAVE é apagada, não zerada: `[]` é
   * diferente de ausente no hash de "mesma versão" (`versionId`), e um currículo já pago que
   * ganhasse `qrLinks: []` passaria a parecer não pago.
   */
  const setQrLinks = useCallback((fn: (list: QrLink[]) => QrLink[]) => {
    patchResume(r => {
      const next = fn(r.qrLinks ?? []);
      if (next.length) return { ...r, qrLinks: next };
      const { qrLinks: _removed, ...rest } = r;
      return rest;
    });
  }, [patchResume]);

  const setPersonal = useCallback((field: keyof ResumeData['personalInfo'], value: string) => {
    patchResume(r => ({ ...r, personalInfo: { ...r.personalInfo, [field]: value } }));
  }, [patchResume]);

  /*
   * Experiências e formações são listas, como no formulário de produção. O fluxo edita uma
   * de cada vez (`expIdx` / `eduIdx`); as etapas mostram as outras para trocar, somar ou tirar.
   */
  const patchExperience = useCallback((patch: Partial<Experience>) => {
    const idx = flowRef.current.expIdx || 0;
    patchResume(r => {
      const list = [...r.experiences];
      while (list.length <= idx) list.push(emptyExperience());
      list[idx] = { ...list[idx], ...patch };
      return { ...r, experiences: list };
    });
  }, [patchResume]);

  const setPeriod = useCallback((period: Period) => {
    setFlow(f => ({ ...f, period }));
    patchExperience({ startDate: toResumeDate(period.start), endDate: period.current ? 'Atual' : toResumeDate(period.end) });
  }, [patchExperience]);

  const selectExperience = useCallback((idx: number) => {
    const exp = resumeRef.current.experiences[idx];
    setFlow(f => ({ ...f, expIdx: idx, period: periodFromExperience(exp) }));
  }, []);

  const addExperience = useCallback(() => {
    const r = resumeRef.current;
    if (r.experiences.length >= MAX_PROFESSIONAL_EXPERIENCES) return;
    const idx = r.experiences.length;
    patchResume(x => ({ ...x, experiences: [...x.experiences, emptyExperience()] }));
    setFlow(f => ({ ...f, expIdx: idx, period: periodFromExperience(undefined), step: 'exp', open: true, list: false, edit: true, dir: 1 }));
  }, [patchResume]);

  /**
   * Edita uma experiência pelo id. Os cards usam isto, e não o índice em `expIdx`: depois de
   * excluir ou reordenar, o índice podia apontar para outro item e a edição do card aberto ia
   * parar na experiência errada (sobrescrevendo dados).
   */
  const updateExperience = useCallback((id: string, patch: Partial<Experience>) => {
    patchResume(r => ({ ...r, experiences: r.experiences.map(e => (e.id === id ? { ...e, ...patch } : e)) }));
  }, [patchResume]);

  /** Índice selecionado depois de tirar `removed` da lista: segue o mesmo item quando ele fica. */
  const indexAfterRemoval = (current: number, removed: number, newLength: number) => {
    if (newLength <= 0) return 0;
    if (removed < current) return current - 1;
    return Math.min(current, newLength - 1);
  };

  const removeExperience = useCallback((idx: number) => {
    patchResume(r => ({ ...r, experiences: r.experiences.filter((_, i) => i !== idx) }));
    const rest = resumeRef.current.experiences.filter((_, i) => i !== idx);
    const next = indexAfterRemoval(flowRef.current.expIdx || 0, idx, rest.length);
    setFlow(f => ({ ...f, expIdx: next, period: periodFromExperience(rest[next]) }));
  }, [patchResume]);

  /** Reordena mantendo selecionado o mesmo item que estava em edição. */
  const remapIndex = (idx: number, from: number, to: number) => {
    if (idx === from) return to;
    if (from < idx && idx <= to) return idx - 1;
    if (to <= idx && idx < from) return idx + 1;
    return idx;
  };

  const reorderExperiences = useCallback((from: number, to: number) => {
    patchResume(r => ({ ...r, experiences: moveItem(r.experiences, from, to) }));
    setFlow(f => ({ ...f, expIdx: remapIndex(f.expIdx || 0, from, to) }));
  }, [patchResume]);

  const reorderEducation = useCallback((from: number, to: number) => {
    patchResume(r => ({ ...r, education: moveItem(r.education, from, to) }));
    setFlow(f => ({ ...f, eduIdx: remapIndex(f.eduIdx || 0, from, to) }));
  }, [patchResume]);

  const patchEducation = useCallback((patch: Partial<Education>) => {
    const idx = flowRef.current.eduIdx || 0;
    patchResume(r => {
      const list = [...r.education];
      while (list.length <= idx) list.push({ id: createId(), degree: '', institution: '', startDate: '', endDate: '' });
      list[idx] = { ...list[idx], ...patch };
      return { ...r, education: list };
    });
  }, [patchResume]);

  const setEducation = useCallback((degree: string) => patchEducation({ degree }), [patchEducation]);

  const selectEducation = useCallback((idx: number) => setFlow(f => ({ ...f, eduIdx: idx })), []);

  const addEducation = useCallback(() => {
    const idx = resumeRef.current.education.length;
    patchResume(x => ({ ...x, education: [...x.education, { id: createId(), degree: '', institution: '', startDate: '', endDate: '' }] }));
    setFlow(f => ({ ...f, eduIdx: idx, step: 'edu', open: true, list: false, edit: true, dir: 1 }));
  }, [patchResume]);

  const removeEducation = useCallback((idx: number) => {
    patchResume(r => ({ ...r, education: r.education.filter((_, i) => i !== idx) }));
    const left = resumeRef.current.education.length - 1;
    setFlow(f => ({ ...f, eduIdx: indexAfterRemoval(f.eduIdx || 0, idx, left) }));
  }, [patchResume]);

  const setBin = useCallback((bin: Bin) => {
    setFlow(f => ({ ...f, bin }));
    if (bin === 'yes' && !resumeRef.current.experiences.length) {
      patchResume(r => ({ ...r, experiences: [emptyExperience()] }));
    }
  }, [patchResume]);

  /* ---------------- navegação entre etapas ---------------- */

  const openStep = useCallback((step: StepKey, edit = false) => {
    setFlow(f => ({ ...f, step, open: true, list: false, edit, dir: 1, returnStep: undefined }));
  }, []);

  const close = useCallback(() => setFlow(f => ({ ...f, open: false, list: false, edit: false })), []);

  /**
   * Abre o card de uma parte do currículo tocada na prévia. Sempre em modo edição (`edit: true`):
   * assim "Salvar" fecha o painel em vez de seguir para a próxima etapa pendente (ver `commit`).
   */
  const openCard = useCallback((target: EditTarget) => {
    const f = flowRef.current;
    const r = resumeRef.current;
    const isExp = target.step === 'exp' || target.step === 'period';
    const expAt = target.itemId && isExp ? r.experiences.findIndex(e => e.id === target.itemId) : -1;
    const eduAt = target.itemId && target.step === 'edu' ? r.education.findIndex(e => e.id === target.itemId) : -1;
    const expIdx = expAt >= 0 ? expAt : f.expIdx || 0;
    const eduIdx = eduAt >= 0 ? eduAt : f.eduIdx || 0;

    // `openStep` não zera estes: um recorte de foto ou o seletor de cor ficariam "presos" e
    // esconderiam o botão principal do card seguinte.
    setPicker(false);
    setCropping(false);
    setPeriodTab('start');
    setToast(null);

    // O card pode já estar aberto e montado. `key` só muda com step/list, e o item aberto de
    // Experiências e Cursos é estado local lido na montagem: nesses casos, forçar a remontagem.
    // Formação lê `eduIdx` ao vivo e os demais cards (inclusive o de QR, que guarda a plataforma
    // que a pessoa está digitando) não têm item: com o card já aberto, tocar de novo não os refaz.
    const sameCard = f.open && !f.list && f.step === target.step;
    const remount = !sameCard
      || (isExp && expIdx !== (f.expIdx || 0))
      || target.step === 'courses';
    setFocus(target.itemId ? { step: target.step, id: target.itemId } : null);
    if (remount) setCardNonce(n => n + 1);

    setFlow(x => ({
      ...x, step: target.step, open: true, list: false, edit: true, dir: 1, returnStep: undefined, expIdx, eduIdx,
      ...(expAt >= 0 ? { period: periodFromExperience(r.experiences[expAt]) } : {}),
    }));
  }, []);
  const clearFocus = useCallback(() => setFocus(null), []);

  const toPhase2 = useCallback((done: FormStep[], bin: Bin) => {
    later(() => {
      setFlow(f => ({ ...f, phase: 2, view: 'cv', open: false, step: pending(done, bin)[0] || 'pay' }));
      setToast(null);
      setUnread(0);
    }, 900);
    later(() => setFlow(f => (f.open || f.view !== 'cv' ? f : { ...f, open: true })), 2300);
  }, [later, pending]);

  const commit = useCallback((k: FormStep, fromChat = false) => {
    const f = flowRef.current;
    const r = resumeRef.current;
    const done = f.done.includes(k) ? f.done : [...f.done, k];
    const firstName = r.personalInfo.name.split(' ')[0];

    if (f.phase === 1 && k === 'name') {
      if (!fromChat) user(r.personalInfo.name.trim());
      setFlow(x => ({ ...x, done }));
      asst(`Prazer, ${firstName}! Qual cargo você está buscando?`, { step: 'role' });
      return;
    }
    if (f.phase === 1 && k === 'role') {
      if (!fromChat) user(r.personalInfo.jobTitle);
      setFlow(x => ({ ...x, done }));
      asst(`Já comecei seu currículo, ${firstName}. Toque em Etapas para editar qualquer parte, ou me peça por aqui que eu ajusto o currículo para você.`, { action: { label: 'Ver currículo', view: 'cv' }, suggestions: ['Revise meu currículo', 'Escreva meu resumo', 'Que habilidades combinam?'] }, () => toPhase2(done, f.bin));
      return;
    }

    // "Já trabalhei" sempre leva às experiências — também quando a pessoa troca de "Primeiro
    // emprego" pela lista de etapas, em que o modo edição fecharia o painel sem perguntar nada.
    if (k === 'bin' && f.bin === 'yes') {
      doFlash(k);
      setFlow(x => ({ ...x, done, step: 'exp', open: true, list: false, dir: 1 }));
      return;
    }

    // Período aberto pelo "Alterar" de um card: volta para a lista de experiências.
    if (f.returnStep) {
      doFlash(k);
      setFlow(x => ({ ...x, done, step: x.returnStep!, returnStep: undefined, dir: -1 }));
      return;
    }

    // Cargo e empresa seguem para o período da MESMA experiência quando ela ainda não tem —
    // inclusive a segunda ou terceira, em que "período" já consta como feito e o fluxo
    // fecharia sem pedir. Se já tem período, não obriga a passar por ele de novo.
    const currentExp = r.experiences[f.expIdx || 0];
    if (k === 'exp' && f.bin !== 'no' && currentExp && !currentExp.startDate.trim()) {
      doFlash(k);
      setFlow(x => ({ ...x, done, step: 'period', dir: 1 }));
      return;
    }

    const next = pending(done);
    // Segue a ordem a partir da etapa atual (estado civil -> CNH) e só depois volta às que
    // ficaram para trás; antes ia sempre para a primeira pendente da lista inteira.
    const here = FORM_STEPS.indexOf(k);
    const following = next.find(s => FORM_STEPS.indexOf(s) > here) || next[0];
    doFlash(k);
    if (!next.length && !isPaid && !f.edit) setFlow(x => ({ ...x, done, step: 'pay', dir: 1 }));
    else if (f.edit || !next.length) setFlow(x => ({ ...x, done, open: false, edit: false }));
    else setFlow(x => ({ ...x, done, step: following, dir: 1 }));
  }, [asst, doFlash, isPaid, pending, toPhase2, user]);

  const runAction = useCallback((a?: ChatAction) => {
    if (!a) return;
    if (a.undo) {
      const prev = aiUndo.current;
      if (!prev) return;
      aiUndo.current = null;
      resumeRef.current = prev;
      setResume(prev);
      asst('Pronto, desfiz a alteração.', { delay: 100 });
      return;
    }
    if (a.add === 'exp' && resumeRef.current.experiences.length < MAX_PROFESSIONAL_EXPERIENCES) {
      addExperience();
      setToast(null);
      return;
    }
    if (a.add === 'edu') {
      addEducation();
      setToast(null);
      return;
    }
    if (a.view) {
      setFlow(f => ({ ...f, view: a.view! }));
      setUnread(0);
      setToast(null);
      return;
    }
    if (a.step) {
      setFlow(f => ({ ...f, returnStep: undefined, step: a.step!, open: true, list: false, edit: !!a.edit || f.done.includes(a.step as FormStep), dir: 1 }));
      setToast(null);
    }
  }, [asst, addExperience, addEducation]);

  /* ---------------- início e importação ---------------- */

  const pickStart = useCallback((k: 'zero' | 'ai' | 'ctps', silent = false) => {
    if (typing) return;
    setFlow(f => ({ ...f, dir: 1 }));
    if (!silent) user({ zero: 'Começar do zero', ai: 'Importar com IA', ctps: 'Enviar carteira de trabalho' }[k]);
    if (k === 'zero') asst('Combinado! Qual é o seu nome completo?', { step: 'name' });
    else if (k === 'ai') asst('Ótimo! Envie o seu currículo atual, em PDF, Word ou imagem, e eu preencho tudo para você.', { step: 'ai' });
    else asst('Certo! Envie o PDF da sua Carteira de Trabalho Digital e eu aproveito os seus dados.', { step: 'ctps' });
  }, [asst, typing, user]);

  const chooseImportFile = useCallback((kind: ImportKind, file: File | null) => {
    if (!file) return;
    const error = getImportFileValidationError(file, kind === 'ct' ? { pdfOnly: true } : {});
    if (error) {
      setImportErr({ kind, message: error });
      return;
    }
    setImportErr(null);
    setImportFile(s => ({ ...s, [kind]: file }));
  }, []);

  const runImport = useCallback(async (kind: ImportKind) => {
    const file = importFile[kind];
    if (!file || importState) return;
    setImportState('busy');
    try {
      const { analyzeResumePDF } = await import('../../services/aiResumeService');
      const result = await analyzeResumePDF(file);
      const merged: ResumeData = {
        ...resumeRef.current,
        ...result.resume,
        personalInfo: { ...resumeRef.current.personalInfo, ...(result.resume.personalInfo || {}) },
        style: resumeRef.current.style,
      };
      setResume(merged);
      const bin: Bin = merged.experiences.length ? 'yes' : null;
      const covered = stepsCoveredBy(merged);
      setFlow(f => ({ ...f, bin, done: covered, period: periodFromExperience(merged.experiences[0]) }));
      setImportState('done');

      const shortName = file.name.length > 26 ? `${file.name.slice(0, 23)}…` : file.name;
      user(`Enviei ${shortName}`);
      const firstName = merged.personalInfo.name.split(' ')[0];
      const filled = covered.map(k => STEP_LABEL[k].toLowerCase()).filter(l => l !== 'já trabalhou?');
      const caveats = montarRessalvasDaImportacao(
        { droppedExperiences: result.droppedExperiences, strippedDescriptions: result.strippedDescriptions, droppedClicheSkills: result.droppedClicheSkills, warnings: result.warnings },
        MAX_PROFESSIONAL_EXPERIENCES,
      );
      const text = filled.length
        ? `Li o seu ${kind === 'ai' ? 'currículo' : 'documento'}${firstName ? `, ${firstName},` : ''} e já preenchi ${filled.join(', ')}. Confira e complete o que faltar.${caveats.length ? ` ${caveats.join(' ')}` : ''}`
        : 'Não consegui extrair dados úteis desse arquivo. Vamos preencher juntos, é rapidinho.';
      asst(text, { action: { label: 'Ver currículo', view: 'cv' }, delay: 700 }, () => {
        toPhase2(covered, bin);
        later(() => {
          setImportState(null);
          setImportFile({ ai: null, ct: null });
        }, 900);
      });
    } catch (error) {
      setImportState(null);
      setImportErr({ kind, message: errorText(error, 'Falha ao ler o arquivo. Tente outro formato ou comece do zero.') });
    }
  }, [asst, importFile, importState, later, toPhase2, user]);

  /* ---------------- texto livre na conversa ---------------- */

  /** Currículo antes da última edição feita pela IA — o "Desfazer" da resposta volta para ele. */
  const aiUndo = useRef<ResumeData | null>(null);

  /**
   * Manda a mensagem ao DeepSeek. Ele responde, pode editar o currículo (lista fechada de
   * operações, ver shared/velChatEdits.ts) e sugere próximos pedidos. Se a chamada falhar,
   * roda `fallback` (as regras fixas de antes), para a conversa nunca ficar sem resposta.
   */
  const askAssistant = useCallback(async (message: string, history: Array<{ role: 'user' | 'assistant'; text: string }>, fallback: () => void | Promise<void>) => {
    setTyping(true);
    if (flowRef.current.view === 'cv') setToast({ typing: true });
    try {
      const result = await askVel(message, history, resumeForAssistant(resumeRef.current), flowRef.current.step);
      setTyping(false);
      let action: ChatAction | undefined;
      // Enquanto o app pergunta nome ou cargo, só a resposta da própria pessoa grava esses campos.
      const asking = flowRef.current.phase === 1 ? flowRef.current.step : null;
      const edits = result.edits.filter(e => !(e.op === 'set' && ((asking === 'name' && e.field === 'name') || (asking === 'role' && e.field === 'jobTitle'))));
      if (edits.length) {
        const before = resumeRef.current;
        const { resume: next, changed } = applyVelEdits(before, edits);
        if (changed.length) {
          aiUndo.current = before;
          resumeRef.current = next;
          setResume(next);
          const covered = stepsCoveredBy(next);
          setFlow(x => ({ ...x, done: [...new Set([...x.done, ...covered])] as FormStep[] }));
          action = { label: 'Desfazer', undo: true };
        }
      }
      // Card pedido pela Vel: só depois da conversa inicial (antes disso o app conduz as etapas).
      const o = flowRef.current.phase === 2 ? result.open : null;
      const openAction: ChatAction | undefined = o
        ? (o.new ? { label: o.label, add: o.step as 'exp' | 'edu' } : { label: o.label, step: o.step, edit: true })
        : undefined;
      // "card" abre na hora e deixa o botão para reabrir; "button" só mostra o botão.
      asst(result.reply, { action: action || openAction, extra: action ? openAction : undefined, suggestions: result.suggestions, delay: 120 },
        o?.mode === 'card' && openAction ? () => runAction(openAction) : undefined);
    } catch (error) {
      setTyping(false);
      console.warn('[Vel] IA indisponível, usando respostas fixas.', error);
      await fallback();
    }
  }, [asst, runAction]);

  const handleText = useCallback(async (raw: string) => {
    const t = raw.trim();
    const lo = t.toLowerCase();
    const f = flowRef.current;
    const r = resumeRef.current;
    // Conversa até aqui (sem a mensagem nova), para a IA ter contexto.
    const history = f.msgs.slice(-12).map(m => ({ role: m.role === 'user' ? 'user' as const : 'assistant' as const, text: m.text }));
    user(t);

    if (f.phase === 1) {
      if (f.step === 'start') {
        const k = /carteira|ctps/.test(lo) ? 'ctps' : /zero|come[cç]ar|novo|manual/.test(lo) ? 'zero' : /\bia\b|importar|enviar|arquivo|pdf|word/.test(lo) ? 'ai' : null;
        if (k) pickStart(k, true);
        else await askAssistant(t, history, () => asst('Escolha uma das opções no cartão abaixo para começar.'));
        return;
      }
      if (f.step === 'ai' || f.step === 'ctps' || f.step === 'ctpsHelp') {
        await askAssistant(t, history, () => asst('Selecione o arquivo no cartão abaixo que eu analiso para você.'));
        return;
      }
      // Só grava se a resposta tem cara de nome: "Tudo bem?" vai para a IA, não para o currículo.
      const answeredName = f.step === 'name' ? nameFromAnswer(t) : null;
      if (answeredName) {
        const name = fmtName(answeredName);
        resumeRef.current = { ...r, personalInfo: { ...r.personalInfo, name } };
        setPersonal('name', name);
        commit('name', true);
        return;
      }
      // O próprio nome repetido não é cargo.
      if (f.step === 'role' && looksLikeRole(t) && fmtName(t) !== r.personalInfo.name) {
        const role = t.charAt(0).toUpperCase() + t.slice(1);
        resumeRef.current = { ...r, personalInfo: { ...r.personalInfo, jobTitle: role } };
        setPersonal('jobTitle', role);
        commit('role', true);
        return;
      }
      // Não reconheceu nome/cargo: pode ser uma dúvida — a IA responde e puxa de volta à pergunta.
      await askAssistant(t, history, () => asst(f.step === 'name' ? 'Pode me responder aqui mesmo. Qual é o seu nome completo, com sobrenome?' : 'Pode me responder aqui mesmo. Qual cargo você busca?'));
      return;
    }

    // Fase do currículo: tudo vai para a IA; as regras abaixo são a reserva se ela falhar.
    const legacy = async () => {
    const addDone = (k: FormStep) => setFlow(x => ({ ...x, done: x.done.includes(k) ? x.done : [...x.done, k] }));
    const next = pending()[0];

    if (/resumo|sobre mim/.test(lo)) {
      if (!r.summary.trim()) {
        asst('Escreva uma primeira versão do seu resumo, ou toque num exemplo, que eu deixo mais profissional.', { action: { label: 'Escrever resumo', step: 'summary', edit: true } });
        return;
      }
      setTyping(true);
      try {
        const { enhanceText } = await import('../../services/aiTextService');
        const summary = await enhanceText({ task: 'summary', text: r.summary, context: summaryContext(r) });
        setTyping(false);
        patchResume(x => ({ ...x, summary: noDashes(summary).slice(0, CHAR_LIMITS.summary) }));
        addDone('summary');
        doFlash('summary');
        asst('Deixei seu resumo mais profissional. A seção mudou no currículo.', { action: { label: 'Editar resumo', step: 'summary', edit: true }, delay: 200 });
      } catch (error) {
        setTyping(false);
        asst(`Não consegui melhorar o resumo agora. ${errorText(error, 'Tente de novo em instantes.')}`, { delay: 200 });
      }
      return;
    }

    if (/habilidade/.test(lo)) {
      setTyping(true);
      let added: string[] = [];
      try {
        const { suggestSkills } = await import('../../services/aiTextService');
        const exp = r.experiences.map(e => `${e.jobTitle} ${e.company} ${e.description}`).join('\n');
        added = (await suggestSkills(r.personalInfo.jobTitle, exp, r.skills)).filter(s => !r.skills.includes(s)).slice(0, 3);
      } catch {
        added = [];
      }
      setTyping(false);
      if (!added.length) {
        asst('Não encontrei sugestões novas agora. Você pode escolher na lista de habilidades.', { action: { label: 'Revisar habilidades', step: 'skills', edit: true }, delay: 200 });
        return;
      }
      patchResume(x => ({ ...x, skills: [...x.skills, ...added] }));
      addDone('skills');
      doFlash('skills');
      asst(`Incluí ${added.length === 1 ? 'uma habilidade' : `${added.length} habilidades`} para ${r.personalInfo.jobTitle || 'o seu cargo'}: ${added.join(', ')}.`, { action: { label: 'Revisar habilidades', step: 'skills', edit: true }, delay: 200 });
      return;
    }

    if (/\b(azul|verde|roxo|rosa|cinza|cor)\b/.test(lo)) {
      const map: Record<string, string> = { azul: '#0078e8', verde: '#065f46', roxo: '#7c3aed', rosa: '#db2777', cinza: '#374151' };
      const c = Object.keys(map).find(x => lo.includes(x));
      asst('Troquei a cor do seu currículo.', { action: { label: 'Mudar visual', step: 'style', edit: true } }, () => {
        patchResume(x => ({ ...x, style: { ...x.style, color: c ? map[c] : '#065f46' } }));
        doFlash('head');
      });
      return;
    }

    if (/trabalhei|experi|emprego|empresa/.test(lo)) {
      const exp = r.experiences[0];
      const needExp = !exp?.jobTitle.trim() || !exp?.company.trim();
      if (f.bin !== 'yes') {
        setBin('yes');
        addDone('bin');
      }
      asst(needExp ? 'Anotado. Para colocar no currículo, preciso do cargo e da empresa.' : 'Anotado. Para colocar no currículo, preciso do período em que você trabalhou lá.',
        { action: needExp ? { label: 'Preencher experiência', step: 'exp' } : { label: 'Preencher período', step: 'period' } });
      return;
    }

    asst(next ? `Posso ajustar o resumo, as habilidades ou a cor, é só pedir. O próximo passo é ${STEP_LABEL[next].toLowerCase()}.` : 'Seu currículo está completo. Posso ajustar o resumo, as habilidades ou a cor, é só pedir.',
      next ? { action: { label: `Preencher ${STEP_LABEL[next].toLowerCase()}`, step: next } } : {});
    };
    await askAssistant(t, history, legacy);
  }, [askAssistant, asst, commit, doFlash, patchResume, pending, pickStart, setBin, setPersonal, user]);

  /* ---------------- cupom e Pix ---------------- */

  const applyCoupon = useCallback(async () => {
    if (couponBusy || !coupon.trim()) return;
    setCouponBusy(true);
    const result = await validateCoupon(coupon, resumeRef.current.personalInfo.email);
    setCouponBusy(false);
    if (result.ok) {
      setAppliedCoupon({ code: result.code, discount: result.discount });
      setCouponMsg({ ok: true, text: `Cupom aplicado: desconto de R$ ${result.discount.toFixed(2).replace('.', ',')}` });
    } else {
      setAppliedCoupon(null);
      setCouponMsg({ ok: false, text: result.message });
    }
  }, [coupon, couponBusy]);

  // Cupom de link: aplica sozinho ao chegar no pagamento, quando já há e-mail para a validação.
  useEffect(() => {
    if (!couponFromLink || appliedCoupon || couponBusy || flow.step !== 'pay') return;
    if (!isEmailValid(resume.personalInfo.email)) return;
    setCouponFromLink(false);
    void applyCoupon();
  }, [applyCoupon, appliedCoupon, couponBusy, couponFromLink, flow.step, resume.personalInfo.email]);

  const startPix = useCallback(async () => {
    const r = resumeRef.current;
    if (!agree || !r.personalInfo.name.trim() || !isEmailValid(r.personalInfo.email)) {
      setNudge(true);
      later(() => setNudge(false), 900);
      return;
    }
    // Reaproveita um Pix ainda válido para esta mesma versão do currículo.
    if (pix && pix.snapshotKey === versionId(r) && Date.now() - pix.createdAt < PIX_TTL_MS) {
      setPixState('waiting');
      setFlow(f => ({ ...f, step: 'pix', dir: 1 }));
      return;
    }
    setFlow(f => ({ ...f, step: 'pix', dir: 1 }));
    setPix(null);
    setPixNote(null);
    setPixState('creating');
    try {
      const session = await createPixPayment(r, appliedCoupon?.code || null);
      savePixSession(session);
      setPix(session);
      setPixState('waiting');
    } catch (error) {
      setPixState('error');
      setPixNote(errorText(error, 'Não foi possível gerar o Pix agora.'));
    }
  }, [agree, appliedCoupon, later, pix]);

  /** Gera o arquivo sem passar pelo bloqueio de pagamento (quem chama já garantiu). */
  const runDownload = useCallback(async (format: DownloadFormat, target: ResumeData = resumeRef.current) => {
    setDl(s => ({ ...s, [format]: 'busy' }));
    try {
      await downloadResume(target, format);
      setDl(s => ({ ...s, [format]: 'done' }));
      if (!flowRef.current.rateShown) {
        later(() => setFlow(f => (f.step === 'download' && f.open ? { ...f, step: 'rate', rateShown: true, dir: 1 } : { ...f, rateShown: true })), 1000);
      }
    } catch (error) {
      console.error('[Vel] Falha no download:', error);
      setDl(s => ({ ...s, [format]: undefined }));
      asst(`Não consegui gerar o arquivo agora. ${errorText(error, 'Tente novamente em instantes.')}`, { delay: 100 });
    }
  }, [asst, later]);

  /**
   * Pagamento confirmado: libera a versão paga, guarda em "Meus currículos" e já baixa o PDF,
   * como o PixModal de produção. A versão é a do momento do Pix — se a pessoa editou depois,
   * ela é avisada de que as edições novas pedem outro pagamento.
   */
  const confirmPaid = useCallback((session: PixSession) => {
    const paidResume = session.resume || resumeRef.current;
    rememberPaidSnapshot(session.snapshotKey);
    setPaidVersion(v => v + 1);
    setHistory(saveResumeToHistory(paidResume));
    clearPixSession();
    setPix(null);
    setPixState('idle');
    setPixNote(null);
    setFlow(f => ({ ...f, step: 'download', dir: 1, open: true, list: false }));
    if (session.snapshotKey !== versionId(resumeRef.current)) {
      asst('Pagamento confirmado para a versão do currículo enviada no Pix. As edições feitas depois dele pedem um novo pagamento.', { delay: 300 });
    }
    later(() => { void runDownload('pdf', paidResume); }, 600);
  }, [asst, later, runDownload]);

  /**
   * Consulta o pagamento. Mesmo depois dos 10 min do código há uma última consulta antes de
   * marcar como expirado — quem pagou no último segundo não pode ver "expirado".
   */
  const checkPix = useCallback(async (manual = false, session: PixSession | null = pix) => {
    if (!session) return;
    const age = Date.now() - session.createdAt;
    if (age > PIX_RESTORE_WINDOW_MS) {
      clearPixSession();
      setPixState('expired');
      return;
    }
    if (manual) setPixState('checking');
    const paid = await isPixPaid(session);
    if (paid) {
      confirmPaid(session);
      return;
    }
    if (age >= PIX_TTL_MS) {
      clearPixSession();
      setPixNote(null);
      setPixState('expired');
      return;
    }
    if (manual) {
      setPixState('waiting');
      setPixNote('Ainda não recebemos a confirmação. Pode levar alguns segundos depois do pagamento.');
    }
  }, [confirmPaid, pix]);

  // Consulta o status a cada 3 s enquanto houver Pix aberto (mesmo ritmo de produção).
  useEffect(() => {
    if (flow.step !== 'pix' || !pix || pixState !== 'waiting') return;
    const interval = window.setInterval(() => { void checkPix(false); }, 3000);
    return () => clearInterval(interval);
  }, [checkPix, flow.step, pix, pixState]);

  /* ---------------- download e avaliação ---------------- */

  const download = useCallback(async (format: DownloadFormat) => {
    if (dl[format] === 'busy') return;
    if (!isPaid) {
      setFlow(f => ({ ...f, step: 'pay', open: true, list: false, dir: 1 }));
      return;
    }
    await runDownload(format);
  }, [dl, isPaid, runDownload]);

  const finishRate = useCallback((sent: boolean) => {
    const r = resumeRef.current;
    if (sent && rating) {
      const text = [rateTags.join(', '), rateText.trim()].filter(Boolean).join('. ');
      void sendReview(rating, text, r.personalInfo.name, r.personalInfo.email);
    }
    setFlow(f => ({ ...f, open: false, step: 'download' }));
    setToast({ text: sent ? `Obrigada pela avaliação, ${first || 'você'}! Boa sorte nas entrevistas.` : 'Tudo certo. Boa sorte nas entrevistas!' });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = later(() => setToast(null), 5000);
  }, [first, later, rateTags, rateText, rating]);

  /* ---------------- reinício, rascunho e histórico ---------------- */

  const hardReset = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
    clearPixSession();
    setResume(emptyResume());
    setFlow({ ...initialFlow(), open: true });
    setTyping(false); setToast(null); setUnread(0); setPicker(false); setCropping(false);
    setImportFile({ ai: null, ct: null }); setImportErr(null); setImportState(null);
    setAgree(false); setTerms(false); setCoupon(''); setAppliedCoupon(null); setCouponMsg(null);
    setPix(null); setPixState('idle'); setPixNote(null); setDl({}); setRating(0); setRateTags([]); setRateText('');
  }, []);

  const continueDraft = useCallback(() => {
    const d = resumeOffer;
    if (!d) return;
    const next = pending(d.flow.done, d.flow.bin)[0];
    setResume(d.resume);
    resumeRef.current = d.resume;
    setFlow({ ...d.flow, expIdx: d.flow.expIdx || 0, eduIdx: d.flow.eduIdx || 0, view: d.flow.phase === 2 ? 'cv' : 'chat', step: next || 'pay', open: true, list: false, edit: false });
    setResumeOffer(null);

    // Pix aberto antes de fechar o navegador: reabre onde parou e já consulta se foi pago.
    // Só vale para a mesma versão do currículo (regra de produção).
    const session = readPixSession() || d.pix || null;
    if (session && session.snapshotKey === versionId(d.resume) && Date.now() - session.createdAt <= PIX_RESTORE_WINDOW_MS) {
      setPix(session);
      setPixState('waiting');
      setAgree(true);
      setFlow(f => ({ ...f, step: 'pix', open: true }));
      later(() => { void checkPix(false, session); }, 300);
    } else if (session) {
      clearPixSession();
    }
  }, [checkPix, later, pending, resumeOffer]);

  /** Card do WhatsApp, "Só quero ver o currículo": aplica o rascunho e deixa o currículo na tela. */
  const viewDraft = useCallback(() => {
    continueDraft();
    setFlow(f => ({ ...f, view: 'cv', open: false }));
  }, [continueDraft]);

  const discardDraft = useCallback(() => {
    setResumeOffer(null);
    hardReset();
  }, [hardReset]);

  const openSaved = useCallback((saved: SavedResume) => {
    const { savedAt: _savedAt, ...data } = saved;
    setResume(data);
    setFlow({
      ...initialFlow(), phase: 2, view: 'cv', open: true, step: 'download',
      done: [...FORM_STEPS], bin: data.experiences.length ? 'yes' : 'no', period: periodFromExperience(data.experiences[0]), rateShown: true,
    });
    setIntro(null);
    setDl({});
  }, []);

  const beginIntro = useCallback((templateIndex: number) => {
    const t = TEMPLATES[templateIndex] || TEMPLATES[1];
    patchResume(r => ({ ...r, style: { ...r.style, template: t.id } }));
    setIntro('leaving');
    later(() => {
      setIntro(null);
      setFlow(f => ({ ...f, msgs: f.msgs.map((m, i) => (i === 0 ? { ...m, born: Date.now() } : m)) }));
    }, 880);
    later(() => setFlow(f => ({ ...f, open: true })), 1700);
  }, [later, patchResume]);

  return {
    resume, flow, setFlow, order, pending, typing, toast, setToast, unread, setUnread, flash, intro, resumeOffer, history,
    picker, setPicker, cropping, setCropping, periodTab, setPeriodTab,
    importFile, importErr, importState, chooseImportFile, runImport, setImportErr,
    agree, setAgree, terms, setTerms, nudge, coupon, setCoupon, appliedCoupon, couponMsg, couponBusy, applyCoupon,
    pix, pixState, pixNote, startPix, checkPix, price, isPaid,
    dl, download, rating, setRating, rateTags, setRateTags, rateText, setRateText, finishRate,
    first, user, asst, commit, openStep, close, openCard, cardNonce, focus, clearFocus, canEditFromPreview, runAction, pickStart, handleText,
    patchResume, setQrLinks, setPersonal, patchExperience, setPeriod, setEducation, setBin,
    selectExperience, addExperience, removeExperience, reorderExperiences, updateExperience, patchEducation, selectEducation, addEducation, removeEducation, reorderEducation,
    hardReset, continueDraft, viewDraft, discardDraft, openSaved, beginIntro,
  };
}

export type VelFlow = ReturnType<typeof useVelFlow>;

const summaryContext = (r: ResumeData) => ({
  jobTitle: r.personalInfo.jobTitle,
  experiences: r.experiences.map(e => ({ jobTitle: e.jobTitle, company: e.company, startDate: e.startDate, endDate: e.endDate, description: e.description })),
});

export const improveSummary = async (r: ResumeData) => {
  const { enhanceText } = await import('../../services/aiTextService');
  return noDashes(await enhanceText({ task: 'summary', text: r.summary, context: summaryContext(r) }));
};
