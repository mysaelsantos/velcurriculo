import { rememberDownloadProof } from '../../services/paidDownloads';
import { downloadProofFor,requestDownloadAuthorization,ResumeOwnerChangeError } from '../../services/paidDownloads';
import { ProfileRequestError } from '../../services/profileAccess';
import { useResumeHistory } from '../../hooks/useResumeHistory';
import { assessResumeOwnership } from '../../shared/resumeOwnership';
import type { ResumeConversation } from '../../shared/resumeConversation';
import useResumeOnePageOffer from '../../hooks/useResumeOnePageOffer';
import { withResumeScales } from '../../shared/resumeLayoutSettings';
import { PAYMENT_CONFIRMATION_DURATION_MS } from '../../shared/paymentPresentation';
import { ASSISTANT_REPLY_DELAY_MS } from '../../shared/voiceRuntimePolicy';
import {tryWorkspaceEntry,type WorkspaceEntry} from '../../services/workspaceTools';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Education, Experience, QrLink, ResumeData } from '../../types';
import { getImportFileValidationError } from '../../services/importFileValidation';
import { montarRessalvasDaImportacao } from '../../shared/importWarnings';
import {applyImportedSocials,addImportedSocial,resolveImportedSocial,selectImportedSocials,type ImportedSocial} from '../../shared/importSocials';
import { MAX_PROFESSIONAL_EXPERIENCES } from '../../shared/resumeLimits';
import {COMMERCIAL_NOTICE_VERSION,type CommercialResumeOrigin} from '../../shared/commercialResume';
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
import { resumeForAssistant, type VelEdit } from '../../shared/velChatEdits';
import { executeVelGroups,executionReply,validateResumeImport,resumeImportDateWarnings } from '../../packages/intent-engine/src/execution';
import { ResumeJournal } from '../../packages/intent-engine/src/journal';
import type { DialogueContext } from '../../packages/intent-engine/src/index';
import {activeIntentTrial,beginIntentTrial,finishIntentTrial,markIntentResponseVisible,updateIntentTrial,recordIntentProviderResult} from '../../services/velIntentTelemetry';
import {taskStatus} from '../../packages/intent-engine/src/task';
import {isAiSessionBlockedError} from '../../services/velAiSession';
import { cardFor, resolveDescriptionTarget, markManualIntentTouches, touchIntentDialogue, VEL_CATALOG_VERSION } from '../../packages/intent-engine/src/vel';
import { interpretLocally, disposeIntentEngine } from '../../services/velIntentEngine';
import { captureExecutionFlow, executionFlow, undoExecutionFlow, undoExecutionResume, type JournalExecutionFlow } from './velEditExecution';
import { looksLikeRole, nameFromAnswer, noDashes } from '../../shared/velText';
import { buildQrLinkUrl, MAX_QR_TOTAL } from '../../shared/qrPlatforms';
import { buildWhatsappQrUrl, getResumeQrEntries } from '../../shared/qrContract';
import { normalizeVelSuggestions, resolveVelChatIntent, velReplyAfterExecution } from '../../shared/velChatIntents';
import { resolveVelServiceReply, resolveVelDiscountReply } from '../../shared/velServiceInfo';
import type { CouponRejectionReason } from '../../shared/velCouponPolicy';
import { selectChatGif, resolveGifConversation, type ChatGif } from './velChatGifs';
import { isJokeName, jokeNameFromMessage, jokeNameKey, jokeNameReply, JOKE_NAME_CARD_DELAY_MS } from '../../shared/velJokeNames';
import type {Bin,Flow} from './velFlowTypes';
export type {Bin,Flow} from './velFlowTypes';

/**
 * Máquina de estados da interface Vel.
 *
 * Porta a lógica do protótipo "Vel Híbrido" (Claude Design), trocando os dados fictícios pelas
 * chamadas reais: importação com IA, cupom, Pix do Mercado Pago, motor Canva para download e
 * avaliação. O currículo editado é sempre um `ResumeData` completo.
 */

type Toast = { typing?: boolean; text?: string; action?: ChatAction } | null;
type ImportKind = 'ai' | 'ct';
type QrEditor = { view: 'list' | 'pick' | 'form'; platformId: string | null; editId: string | null; text: string };
type JournalFlow=JournalExecutionFlow&{expSelectionRevision:number;eduSelectionRevision:number};
const emptyQrEditor = (): QrEditor => ({ view: 'list', platformId: null, editId: null, text: '' });

type Draft = {
  t: number; resume: ResumeData; flow: Flow; pix?: PixSession | null; fromClassic?: boolean; fromWhatsapp?: boolean; conversationId?:string;ownerId?:string;
  /** Pagamento no WhatsApp: 'pago' = ja pagou la (o card avisa, para nao pagar de novo aqui). */
  whatsappPagamento?: 'aberto' | 'pix_aberto' | 'pago';
  commercial?: CommercialResumeOrigin;
  couponCode?: string;
};

const DRAFT_KEY = 'vel:draft:v1';
const HELLO = 'Oi! Eu sou a Vel. Vou montar seu currículo com você. Como você quer começar?';

const initialFlow = (): Flow => ({
  phase: 1, view: 'chat', step: 'start', open: false, list: false, edit: false, dir: 1, done: [],
  msgs: [{ role: 'asst', text: HELLO, born: Date.now() }],
  bin: null, period: periodFromExperience(undefined), rateShown: false, expIdx: 0, eduIdx: 0,
});

const readDraft = (ownerId?:string): Draft | null => {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null') as Draft | null;
    return d && (!d.ownerId||d.ownerId===ownerId) && d.flow && d.resume && d.flow.done?.length ? d : null;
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

export function useVelFlow(suspendPayments = false, googleSignedIn = false) {
  const googleSignedInRef = useRef(googleSignedIn);
  googleSignedInRef.current = googleSignedIn;
  const paymentsSuspended = useRef(suspendPayments);
  paymentsSuspended.current = suspendPayments;
  const [resume, setResumeState] = useState<ResumeData>(emptyResume);
  const [flow, setFlow] = useState<Flow>(initialFlow);
  const [typing, setTyping] = useState(false);
  const [toast, setToast] = useState<Toast>(null);
  const [unread, setUnread] = useState(0);
  const [flash, setFlash] = useState<string | null>(null);
  const [resumeOffer, setResumeOffer] = useState<Draft | null>(null);
  // Recolher o painel preserva as boas-vindas; abrir outra etapa encerra esse card.
  const [welcomeOffer, setWelcomeOffer] = useState<Draft | null>(null);
  const [commercialOrigin,setCommercialOrigin]=useState<CommercialResumeOrigin|null>(null);
  const incomingLink=useRef<AbortController|null>(null),incomingCode=useRef<string|null>(null);
  const [intro, setIntro] = useState<'show' | 'leaving' | null>('show');
  const [workspace,setWorkspace]=useState<WorkspaceEntry|null>(null);
  const [developerAccess,setDeveloperAccess]=useState<WorkspaceEntry|null>(null);
  const openDeveloper=useCallback(()=>{if(developerAccess)setWorkspace(developerAccess);},[developerAccess]);
  const workspaceAttempt=useRef(0);
  const {history,purchaseHistory,historyLoading,historyError,refreshHistory,saveConversation,removeConversation,historyOwnerId,historyAuthReady}=useResumeHistory(!suspendPayments);
  const historyRef=useRef(history);historyRef.current=history;
  const purchaseHistoryRef=useRef(purchaseHistory);purchaseHistoryRef.current=purchaseHistory;
  const pendingSavedDownload=useRef<string|null>(null);
  const [initialConversationId]=useState(()=>readDraft()?.conversationId||createId());
  const conversationId=useRef(initialConversationId);
  const editorOwner=useRef<string|undefined>(undefined);
  const ownedDraftRestored=useRef(false);
  const paidSource=useRef<{resume:ResumeData;paymentId?:string;ownerId?:string;createdAt:string}|null>(null);
  const [ownerChange,setOwnerChange]=useState<ResumeOwnerChangeError|null>(null);
  const ownerChangeRef=useRef(ownerChange);ownerChangeRef.current=ownerChange;
  const [downloadChecking,setDownloadChecking]=useState(false);
  const downloadCheckTicket=useRef(0);
  const downloadCheckController=useRef<AbortController|null>(null);
  useEffect(()=>()=>downloadCheckController.current?.abort(),[]);
  useEffect(()=>{
    const saved=history.find(c=>c.id===conversationId.current);
    if(saved&&!paidSource.current)paidSource.current={resume:saved.paidResume,paymentId:saved.paymentId,ownerId:saved.ownerId,createdAt:saved.createdAt};
    else if(saved?.ownerId&&paidSource.current&&!paidSource.current.ownerId)paidSource.current.ownerId=saved.ownerId;
  },[history]);

  // Subestados de etapa que mudam o botão principal (seletor de cor, recorte de foto).
  const [picker, setPicker] = useState(false);
  const [cropping, setCropping] = useState(false);
  const [qrEditor, setQrEditor] = useState<QrEditor>(emptyQrEditor);
  const [importSocialState,setImportSocialState]=useState<{session:string;open:boolean;items:ImportedSocial[]}|null>(null);
  useEffect(() => {
    if (!flow.open || flow.step !== 'qr' || flow.list) setQrEditor(emptyQrEditor());
  }, [flow.open, flow.step, flow.list]);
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
  const [checkoutDocument, setCheckoutDocument] = useState<'terms' | 'privacy' | null>(null);
  const terms = checkoutDocument === 'terms';
  const setTerms = useCallback((open: boolean) => setCheckoutDocument(open ? 'terms' : null), []);
  const [nudge, setNudge] = useState(false);
  const [coupon, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discount: number; snapshotKey: string } | null>(null);
  const [couponMsg, setCouponMsg] = useState<{ ok: boolean; text: string; reason?: CouponRejectionReason } | null>(null);
  const [couponBusy, setCouponBusy] = useState(false);
  const [couponFromLink, setCouponFromLink] = useState(false);
  const couponTicket = useRef(0);
  const pixRequestTicket = useRef(0);
  const [pix, setPix] = useState<PixSession | null>(null);
  const [pixState, setPixState] = useState<'idle' | 'creating' | 'waiting' | 'checking' | 'confirmed' | 'expired' | 'error'>('idle');
  const confirmedPayments = useRef(new Set<string>());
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
  const journal=useRef(new ResumeJournal<JournalFlow>(createId()));
  const dialogue=useRef<DialogueContext<VelEdit>>({session:journal.current.session,revision:0,touchedAt:Date.now()});
  const manualSelection=useRef({experiences:0,education:0});
  const chatEpoch = useRef(0);
  const nameWarningTicket = useRef(0);
  const nameWarning = useRef<{ name: string; session: string; epoch: number; request: number }>();
  const confirmedName = useRef<{ key: string; epoch: number }>();
  const visibleTrial=useRef<number|undefined>(undefined);
  const handleTextRef=useRef<(message:string)=>Promise<boolean>>(async()=>false);
  /** Every resume mutation goes through this gateway; React updates remain pure. */
  const setResume=useCallback((next:ResumeData,origin='manual',touched:string[][]=[])=>{
    const prior=resumeRef.current;
    if(next!==prior){downloadCheckController.current?.abort();downloadCheckTicket.current++;setDownloadChecking(false);}
    if(origin==='manual'){
      markManualIntentTouches(dialogue.current,prior,touched);
      dialogue.current.lastTargets=dialogue.current.lastTargets?.filter(target=>{const [parent,subfield]=target.split('.');if(subfield&&['courses','education','experiences'].includes(parent)){const id=dialogue.current.selected?.[parent],k=parent as 'courses';return !touched.some(path=>path[0]===parent&&path.includes(`@${id}`)&&path.includes(subfield))&&JSON.stringify(prior[k]?.find(x=>x.id===id))===JSON.stringify(next[k]?.find(x=>x.id===id));}const field=target as keyof ResumeData['personalInfo'];return !touched.some(path=>path.includes(target))&&(field in prior.personalInfo?prior.personalInfo[field]===next.personalInfo[field]:target==='summary'?prior.summary===next.summary:true);});
      for(const [collection,id]of Object.entries(dialogue.current.selected||{})){const k=collection as 'courses';if(JSON.stringify(prior[k]?.find(x=>x.id===id))!==JSON.stringify(next[k]?.find(x=>x.id===id)))delete dialogue.current.selected![collection];}
    }
    if(origin!=='journal')journal.current.track(resumeRef.current,next,origin,touched);
    resumeRef.current=next;setResumeState(next);
  },[]);
  flowRef.current = flow;
  resumeRef.current = resume;
  const setCoupon=useCallback((value:string)=>{
    couponTicket.current++;
    setCouponInput(value.toUpperCase().slice(0,64));
    setAppliedCoupon(null);setCouponMsg(null);setCouponBusy(false);setCouponFromLink(false);
  },[]);
  const draftState=useRef({resume,flow,pix,resumeOffer,commercialOrigin,coupon,ownerId:historyOwnerId});
  draftState.current={resume,flow,pix,resumeOffer,commercialOrigin,coupon,ownerId:historyOwnerId};
  const persistDraft=useCallback(()=>{
    const {resume,flow,pix,resumeOffer,commercialOrigin,coupon,ownerId}=draftState.current;
    if(resumeOffer||!flow.done.length)return;
    const source=paidSource.current;
    editorOwner.current=source?.ownerId||ownerId||editorOwner.current;
    if(source)void saveConversation({id:conversationId.current,resume,paidResume:source.resume,paymentId:source.paymentId,ownerId:source.ownerId,createdAt:source.createdAt,updatedAt:new Date().toISOString(),flow});
    try{
      const msgs=flow.msgs.map(({role,text,action})=>({role,text,action}));
      localStorage.setItem(DRAFT_KEY,JSON.stringify({t:Date.now(),conversationId:conversationId.current,ownerId:editorOwner.current,resume,flow:{...flow,msgs},pix,couponCode:coupon||undefined,...(commercialOrigin?{commercial:commercialOrigin}:{})}));
    }catch{/* Sem espaço ou acesso ao armazenamento: a edição continua. */}
  },[saveConversation]);
  useEffect(()=>{
    const hidden=()=>{if(document.visibilityState==='hidden')persistDraft();};
    window.addEventListener('pagehide',persistDraft);document.addEventListener('visibilitychange',hidden);
    return()=>{window.removeEventListener('pagehide',persistDraft);document.removeEventListener('visibilitychange',hidden);};
  },[persistDraft]);

  const later = useCallback((fn: () => void, ms: number) => {
    const epoch=chatEpoch.current;
    const t = window.setTimeout(()=>{if(epoch===chatEpoch.current)fn();}, ms);
    timers.current.push(t);
    return t;
  }, []);

  useEffect(()=>{
    if(!historyAuthReady||!historyOwnerId||ownedDraftRestored.current||flowRef.current.done.length||incomingCode.current)return;
    const draft=readDraft(historyOwnerId);
    if(!draft?.ownerId)return;
    ownedDraftRestored.current=true;editorOwner.current=draft.ownerId;
    conversationId.current=draft.conversationId||conversationId.current;
    const saved=historyRef.current.find(c=>c.id===conversationId.current);
    if(saved)paidSource.current={resume:saved.paidResume,paymentId:saved.paymentId,ownerId:saved.ownerId,createdAt:saved.createdAt};
    setResumeOffer(draft);setIntro(null);
  },[historyAuthReady,historyOwnerId]);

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
  const isPaid = useMemo(() => readPaidSnapshots().includes(snapshotKey)||purchaseHistory.some(c=>assessResumeOwnership(c.paidResume,resume).decision==='same_person'), [snapshotKey, paidVersion,purchaseHistory,resume]);
  const activeCoupon=appliedCoupon?.snapshotKey===snapshotKey?appliedCoupon:null;
  const couponNeedsValidation=!!appliedCoupon&&!activeCoupon;
  const price = Math.max(0.01, BASE_PRICE - (activeCoupon?.discount || 0));
  /**
   * A prévia aceita toque para editar? Só na fase do currículo, e nunca quando trocar de card
   * estragaria algo em andamento: o Pix aberto (a consulta de pagamento só roda no step `pix`),
   * o recorte de foto (perderia o enquadramento), a importação (o resultado sobrescreve tudo) e
   * os cartões que cobrem a tela (intro, "continuar de onde parou").
   */
  const canEditFromPreview = flow.phase === 2 && !intro && !resumeOffer && flow.step !== 'pix' && !cropping && importState !== 'busy';
  const downloadAvailable = flow.phase === 2 && !intro && !resumeOffer;
  const canOpenDownload = downloadAvailable && !workspace && !cropping && importState !== 'busy' && pixState !== 'creating' && pixState !== 'confirmed';
  const first = dialogue.current.preferredName || (resume.personalInfo.name || '').split(' ')[0];

  /* ---------------- rascunho ---------------- */

  useEffect(() => {
    const draft = readDraft() || readClassicDraft();
    if (draft) {
      if(readPaidSnapshots().includes(versionId(draft.resume))){
        const now=new Date().toISOString(),paymentId=downloadProofFor(draft.resume)?.paymentId||undefined;
        paidSource.current={resume:draft.resume,paymentId,createdAt:now};
        void saveConversation({id:draft.conversationId||conversationId.current,resume:draft.resume,paidResume:draft.resume,paymentId,flow:draft.flow,createdAt:now,updatedAt:now});
      }
      if(draft.couponCode){setCoupon(draft.couponCode);setCouponFromLink(true);}
      if (!draft.commercial) setResumeOffer(draft);
      setIntro(null);
      if(draft.commercial){
        const welcomeFlow: Flow={...draft.flow,step:pending(draft.flow.done,draft.flow.bin)[0]||'pay',view:'cv',phase:2,open:true,list:false,edit:false};
        setCommercialOrigin(draft.commercial);setResume(draft.resume);resumeRef.current=draft.resume;
        setFlow(welcomeFlow);setWelcomeOffer({...draft,flow:welcomeFlow});
      }
    }

    // Link do WhatsApp (?continuar=CODIGO): o que o cliente preencheu la vence o rascunho local,
    // porque ele clicou no link de proposito. O codigo sai da URL na hora (nao fica no historico).
    // O codigo vem no FRAGMENTO (#continuar=) e e enviado por POST: assim nunca aparece em log de
    // servidor. `?continuar=` ainda e aceito (os primeiros links de teste foram assim).
    const codigo = incomingCode.current||window.location.hash.match(/^#continuar=([A-Za-z0-9_-]+)/)?.[1]
      || new URLSearchParams(window.location.search).get('continuar');
    if (codigo) {
      incomingCode.current=codigo;
      const request=new AbortController();incomingLink.current=request;
      window.history.replaceState(null, '', window.location.pathname);
      setResumeOffer(null);setWelcomeOffer(null);setIntro(null);setTyping(true);
      // Let an effect cleanup cancel the request before it starts (including StrictMode's rehearsal).
      Promise.resolve().then(()=>request.signal.aborted?null:fetch('/api/continuar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ codigo }),signal:request.signal }))
        .then(async (resposta) => {
          if(!resposta||request.signal.aborted)return;
          const corpo = await resposta.json().catch(() => ({}));
          if(request.signal.aborted)return;
          incomingCode.current=null;
          let doWhatsapp = resposta.ok ? draftFromWhatsapp(corpo.resume, corpo.etapas) : null;
          const commercial=corpo.commercial?.noticeVersion===COMMERCIAL_NOTICE_VERSION&&/^[a-f0-9]{64}$/.test(corpo.commercial?.id||'')?corpo.commercial as CommercialResumeOrigin:null;
          if (doWhatsapp) {
            if(commercial){
              // The immutable proposal never overwrites this customer's local edits on reopening.
              if(draft?.commercial?.id===commercial.id)doWhatsapp={...draft};
              doWhatsapp.commercial=commercial;doWhatsapp.fromWhatsapp=false;
              delete doWhatsapp.whatsappPagamento;
              setCommercialOrigin(commercial);
            }else{
              setCommercialOrigin(null);
              doWhatsapp.whatsappPagamento = corpo.situacao;
              rememberDownloadProof(doWhatsapp.resume, { whatsappCode: codigo });
              if (corpo.downloadAuthorized === true) {
                rememberPaidSnapshot(versionId(doWhatsapp.resume));
                setPaidVersion(v => v + 1);
              }
            }
          }
          if (doWhatsapp) {
            // O curriculo ja aparece ATRAS do card de boas-vindas (pedido do dono, 07/10/2026):
            // o cliente que saiu do WhatsApp ve o que montou antes de escolher o que fazer.
            setResume(doWhatsapp.resume);
            resumeRef.current = doWhatsapp.resume;
            const welcomeFlow: Flow={...doWhatsapp.flow,step:doWhatsapp.whatsappPagamento==='pago'&&readPaidSnapshots().includes(versionId(doWhatsapp.resume))?'download':pending(doWhatsapp.flow.done,doWhatsapp.flow.bin)[0]||'pay',view:'cv',phase:2,open:true,list:false,edit:false};
            setFlow(welcomeFlow);
            setWelcomeOffer({...doWhatsapp,flow:welcomeFlow});
            setIntro(null);
          } else {
            // A falha precisa aparecer também quando há uma prévia comercial salva neste navegador.
            setIntro(null);
            setFlow(f => ({ ...f, view:'chat',open:true,list:false,edit:false, msgs: [...f.msgs, { role: 'asst', text: resposta.status===404?'Esse link para o currículo venceu ou já não vale mais. Peça um novo a quem enviou, ou comece por aqui mesmo.':'Não foi possível abrir o currículo agora. Tente abrir o link novamente em instantes.', born: Date.now() }] }));
          }
          setTyping(false);
        })
        .catch(() => {if(request.signal.aborted)return;incomingCode.current=null;setTyping(false);setFlow(f=>({...f,view:'chat',open:true,list:false,edit:false,msgs:[...f.msgs,{role:'asst',text:'Não foi possível abrir o currículo agora. Tente abrir o link novamente em instantes.',born:Date.now()}]}));});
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
    return()=>incomingLink.current?.abort();
  }, []);

  useEffect(()=>{
    if(welcomeOffer&&(flow.list||flow.edit||workspace||flow.step!==welcomeOffer.flow.step))setWelcomeOffer(null);
  },[welcomeOffer,flow.list,flow.edit,flow.step,workspace]);

  useEffect(() => {
    if (resumeOffer || !flow.done.length) return;
    const t = window.setTimeout(persistDraft,400);
    return () => clearTimeout(t);
  }, [resume, flow, pix, resumeOffer,commercialOrigin,coupon,persistDraft]);

  /* ---------------- conversa ---------------- */

  const pendingGif = useRef<ChatGif>();
  const previousGif = useRef<ChatGif>();
  const user = useCallback((text: string) => {
    nameWarningTicket.current++;
    pendingGif.current = selectChatGif(text, previousGif.current);
    setFlow(f => ({ ...f, msgs: [...f.msgs, { role: 'user', text }] }));
  }, []);

  const asst = useCallback((raw: string, opts: { action?: ChatAction; extra?: ChatAction; step?: StepKey; delay?: number; suggestions?: string[]; choices?:ChatAction[]; gif?: ChatGif } = {}, after?: () => void) => {
    const text = noDashes(raw);
    const gif = opts.gif ?? pendingGif.current;
    pendingGif.current = undefined;
    const epoch=chatEpoch.current,request=workspaceAttempt.current,trial=activeIntentTrial(),born=Date.now();
    const session=journal.current.session,stamped=(action?:ChatAction)=>action?{...action,session}:undefined;
    const suggestions=normalizeVelSuggestions(opts.suggestions,resumeRef.current);
    const action=stamped(opts.action),extra=stamped(opts.extra),choices=opts.choices?.map(a=>({...stamped(a)!,choiceRequest:request}));
    setTyping(true);
    if (flowRef.current.view === 'cv') setToast({ typing: true });
    later(() => {
      if(epoch!==chatEpoch.current||request!==workspaceAttempt.current)return;
      setTyping(false);
      const inCv = flowRef.current.view === 'cv';
      visibleTrial.current=trial;
      if (gif) previousGif.current = gif;
      setFlow(f => ({ ...f, msgs: [...f.msgs, { role: 'asst', text, action, extra, born, suggestions,choices,gif }], ...(opts.step ? { step: opts.step } : {}) }));
      setToast(inCv ? { text, action: extra || action } : null);
      setUnread(u => (inCv ? u + 1 : 0));
      if (toastTimer.current) clearTimeout(toastTimer.current);
      toastTimer.current = later(() => {if(epoch===chatEpoch.current&&session===journal.current.session&&request===workspaceAttempt.current)setToast(null);}, 6000);
      after?.();
    }, opts.delay ?? ASSISTANT_REPLY_DELAY_MS);
  }, [later]);

  const doFlash = useCallback((sec: string) => {
    setFlash(sec);
    later(() => setFlash(null), 1900);
  }, [later]);

  /* ---------------- edição do currículo ---------------- */

  const patchResume = useCallback((fn: (r: ResumeData) => ResumeData,touched:string[][]=[]) => {
    const next = fn(resumeRef.current);setResume(next,'manual',touched);
  }, []);

  const onePageOffer = useResumeOnePageOffer({
    resume, session: journal.current.session, paid: isPaid,
    blocked: flow.phase !== 2 || !!intro || !!resumeOffer || !!welcomeOffer || !!workspace || flow.list || flow.edit
      || typing || !!importState || !!importSocialState?.open || cropping || picker || !!checkoutDocument
      || !!pix || ['creating', 'checking', 'confirmed'].includes(pixState) || ['pix', 'download', 'googleLogin', 'ownerChange', 'rate'].includes(flow.step),
    onApply: scales => patchResume(r => ({ ...r, style: withResumeScales(r.style, scales) }), [['style', 'fontScale'], ['style', 'spacingScale'], ['style', 'fitToOnePage']]),
  });
  useEffect(() => { if (onePageOffer.offer) setFlow(f => ({ ...f, open: true })); }, [onePageOffer.offer]);

  /**
   * Lista de QR Codes extras (`qrLinks`). Ao ficar vazia a CHAVE é apagada, não zerada: `[]` é
   * diferente de ausente no hash de "mesma versão" (`versionId`), e um currículo já pago que
   * ganhasse `qrLinks: []` passaria a parecer não pago.
   */
  const setQrLinks = useCallback((fn: (list: QrLink[]) => QrLink[],touched:string[][]=[]) => {
    patchResume(r => {
      const next = fn(r.qrLinks ?? []);
      if (next.length) return { ...r, qrLinks: next };
      const { qrLinks: _removed, ...rest } = r;
      return rest;
    },touched);
  }, [patchResume]);

  const setPersonal = useCallback((field: keyof ResumeData['personalInfo'], value: string) => {
    let qrSuppressed=false;
    patchResume(r => {
      const personalInfo = { ...r.personalInfo, [field]: value };
      const whatsapp = buildWhatsappQrUrl(personalInfo.whatsappPhone || personalInfo.phone);
      const previousWhatsapp = buildWhatsappQrUrl(r.personalInfo.whatsappPhone || r.personalInfo.phone);
      const activateQr = (field === 'phone' || field === 'whatsappPhone') && !!whatsapp && whatsapp !== previousWhatsapp;
      const next={ ...r, personalInfo, ...(activateQr ? { style: { ...r.style, showQRCode: true } } : {}) };
      const count=(data:ResumeData)=>getResumeQrEntries({...data,qrLinks:[]}).length+(data.qrLinks?.filter(link=>link.enabled!==false).length||0);
      if(['phone','whatsappPhone','linkedin'].includes(field)&&count(next)>MAX_QR_TOTAL&&count(next)>count(r)){
        qrSuppressed=true;next.style={...next.style,...(field==='linkedin'?{showLinkedinQr:false}:{showQRCode:false})};
      }
      return next;
    },[['personalInfo',field]]);
    if(qrSuppressed)setToast({text:'Atualizei o contato. Para mostrar seu QR, remova ou desative outro no card de redes; o limite é de quatro.'});
  }, [patchResume]);

  /*
   * Experiências e formações são listas, como no formulário de produção. O fluxo edita uma
   * de cada vez (`expIdx` / `eduIdx`); as etapas mostram as outras para trocar, somar ou tirar.
   */
  const patchExperience = useCallback((patch: Partial<Experience>) => {
    const idx = flowRef.current.expIdx || 0;
    const id=resumeRef.current.experiences[idx]?.id;
    patchResume(r => {
      const list = [...r.experiences];
      while (list.length <= idx) list.push(emptyExperience());
      list[idx] = { ...list[idx], ...patch };
      return { ...r, experiences: list };
    },id?Object.keys(patch).map(k=>['experiences',`@${id}`,k]):[]);
  }, [patchResume]);

  const setPeriod = useCallback((period: Period) => {
    setFlow(f => ({ ...f, period }));
    patchExperience({ startDate: toResumeDate(period.start), endDate: period.current ? 'Atual' : toResumeDate(period.end) });
  }, [patchExperience]);

  const selectExperience = useCallback((idx: number) => {
    const exp = resumeRef.current.experiences[idx];
    if(exp)manualSelection.current.experiences++;
    if(exp)dialogue.current={...dialogue.current,focus:'experiences',touchedAt:Date.now(),selected:{...dialogue.current.selected,experiences:exp.id}};
    setFlow(f => ({ ...f, expIdx: idx, period: periodFromExperience(exp) }));
  }, []);

  const addExperience = useCallback(() => {
    const r = resumeRef.current;
    if (r.experiences.length >= MAX_PROFESSIONAL_EXPERIENCES) return;
    const idx = r.experiences.length;
    patchResume(x => ({ ...x, experiences: [...x.experiences, emptyExperience()] }));
    setFlow(f => ({ ...f, bin: 'yes', expIdx: idx, period: periodFromExperience(undefined), step: 'exp', open: true, list: false, edit: true, dir: 1 }));
  }, [patchResume]);

  /**
   * Edita uma experiência pelo id. Os cards usam isto, e não o índice em `expIdx`: depois de
   * excluir ou reordenar, o índice podia apontar para outro item e a edição do card aberto ia
   * parar na experiência errada (sobrescrevendo dados).
   */
  const updateExperience = useCallback((id: string, patch: Partial<Experience>) => {
    patchResume(r => ({ ...r, experiences: r.experiences.map(e => (e.id === id ? { ...e, ...patch } : e)) }),Object.keys(patch).map(k=>['experiences',`@${id}`,k]));
  }, [patchResume]);

  /** Índice selecionado depois de tirar `removed` da lista: segue o mesmo item quando ele fica. */
  const indexAfterRemoval = (current: number, removed: number, newLength: number) => {
    if (newLength <= 0) return 0;
    if (removed < current) return current - 1;
    return Math.min(current, newLength - 1);
  };

  const removeExperience = useCallback((idx: number) => {
    const rest = resumeRef.current.experiences.filter((_, i) => i !== idx);
    patchResume(r => ({ ...r, experiences: r.experiences.filter((_, i) => i !== idx) }));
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
    const id=resumeRef.current.education[idx]?.id;
    patchResume(r => {
      const list = [...r.education];
      while (list.length <= idx) list.push({ id: createId(), degree: '', institution: '', startDate: '', endDate: '' });
      list[idx] = { ...list[idx], ...patch };
      return { ...r, education: list };
    },id?Object.keys(patch).map(k=>['education',`@${id}`,k]):[]);
  }, [patchResume]);

  const setEducation = useCallback((degree: string) => patchEducation({ degree }), [patchEducation]);

  const selectEducation = useCallback((idx: number) => {const item=resumeRef.current.education[idx];if(item){manualSelection.current.education++;dialogue.current={...dialogue.current,focus:'education',touchedAt:Date.now(),selected:{...dialogue.current.selected,education:item.id}};}setFlow(f => ({ ...f, eduIdx: idx }));}, []);

  const addEducation = useCallback(() => {
    const idx = resumeRef.current.education.length;
    patchResume(x => ({ ...x, education: [...x.education, { id: createId(), degree: '', institution: '', startDate: '', endDate: '' }] }));
    setFlow(f => ({ ...f, eduIdx: idx, step: 'edu', open: true, list: false, edit: true, dir: 1 }));
  }, [patchResume]);

  const removeEducation = useCallback((idx: number) => {
    patchResume(r => ({ ...r, education: r.education.filter((_, i) => i !== idx) }));
    const left = resumeRef.current.education.length;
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
    nameWarningTicket.current++;
    onePageOffer.cancel();
    setWelcomeOffer(null);
    setFlow(f => ({ ...f, step, open: true, list: false, edit, dir: 1, returnStep: step==='coupon'?(['coupon','couponTerms'].includes(f.step)?f.returnStep:f.step):undefined }));
  }, []);

  const close = useCallback(() => { nameWarningTicket.current++; onePageOffer.cancel(); setFlow(f => ({ ...f, open: false, list: false, edit: false })); }, [onePageOffer.cancel]);
  const finishCoupon=useCallback(()=>setFlow(f=>{const step=f.returnStep==='pix'?'pay':f.returnStep||'pay';return {...f,step,returnStep:undefined,edit:f.phase===2&&f.done.includes(step as FormStep),dir:-1};}),[]);

  /** All download entry points share the current snapshot and preserve an existing matching Pix. */
  const openDownload = useCallback(async () => {
    onePageOffer.cancel();
    if (!canOpenDownload || flowRef.current.phase !== 2) return;
    downloadCheckController.current?.abort();
    const request=++downloadCheckTicket.current;
    setDownloadChecking(false);
    const key = versionId(resumeRef.current);
    const reusable=purchaseHistoryRef.current.find(c=>assessResumeOwnership(c.paidResume,resumeRef.current).decision==='same_person');
    const paid = readPaidSnapshots().includes(key)||!!reusable;
    if(reusable){
      paidSource.current={resume:reusable.paidResume,paymentId:reusable.paymentId,ownerId:reusable.ownerId,createdAt:paidSource.current?.createdAt||new Date().toISOString()};
      const proof=downloadProofFor(reusable.paidResume);if(proof)rememberDownloadProof(resumeRef.current,proof);
    }
    const activePix = !paid && pix?.snapshotKey === key && (pix.couponCode||null)===(activeCoupon?.code||null) && Date.now() - pix.createdAt < PIX_TTL_MS;
    setPaidVersion(n => n + 1);
    setWelcomeOffer(null); setCheckoutDocument(null); setPicker(false); setToast(null);
    if (activePix) setPixState('waiting');
    if(!paid&&!activePix){
      const prior=historyRef.current.find(c=>c.id===conversationId.current)||historyRef.current.at(-1);
      if(prior||googleSignedInRef.current){
        const epoch=chatEpoch.current,controller=new AbortController();
        downloadCheckController.current=controller;
        const timeout=window.setTimeout(()=>controller.abort(),15000);
        setDownloadChecking(true);
        try{
          const grant=await requestDownloadAuthorization(resumeRef.current,true,prior?downloadProofFor(prior.paidResume):undefined,controller.signal);
          if(request!==downloadCheckTicket.current||epoch!==chatEpoch.current||key!==versionId(resumeRef.current))return;
          if(grant.paidResume){paidSource.current={resume:grant.paidResume,paymentId:grant.paymentId,ownerId:historyOwnerId,createdAt:new Date().toISOString()};rememberPaidSnapshot(key);setPaidVersion(n=>n+1);}
          setFlow(f=>({...f,step:'download',open:true,list:false,edit:false,dir:1}));
          return;
        }catch(error){
          if(request!==downloadCheckTicket.current||epoch!==chatEpoch.current||key!==versionId(resumeRef.current))return;
          if(error instanceof ResumeOwnerChangeError){setOwnerChange(error);setFlow(f=>({...f,step:'ownerChange',open:true,list:false,edit:false,dir:1}));return;}
          if(prior&&error instanceof ProfileRequestError&&error.status===403){setToast({text:'Entre com Google usando o mesmo e-mail da compra para recuperar o acesso a este currículo.'});return;}
          if(!(error instanceof ProfileRequestError&&error.status===403)){setToast({text:'Não conseguimos verificar sua compra agora. Tente novamente.'});return;}
        }finally{clearTimeout(timeout);if(request===downloadCheckTicket.current){downloadCheckController.current=null;setDownloadChecking(false);}}
      }
    }
    setFlow(f => ({ ...f, step: paid ? 'download' : activePix ? 'pix' : 'pay', open: true, list: false, edit: false, dir: 1, returnStep: undefined }));
  }, [canOpenDownload, pix, activeCoupon,historyOwnerId]);

  const finishQrLink = () => {
    const { view, platformId, editId, text } = qrEditor;
    if (view !== 'form' || !text.trim()) { close(); return; }
    const built = buildQrLinkUrl(platformId || '', text);
    if (!built.url) return;
    const url = built.url;
    const id = createId();
    setQrLinks(list => {
      if (editId) return list.map(link => link.id === editId ? { ...link, url } : link);
      if (getResumeQrEntries({ ...resumeRef.current, qrLinks: list }).length >= MAX_QR_TOTAL) return list;
      return [...list, { id, platform: platformId!, url }];
    },editId?[['qrLinks',`@${editId}`,'url']]:[]);
    setQrEditor(emptyQrEditor());
  };

  /**
   * Abre o card de uma parte do currículo tocada na prévia. Sempre em modo edição (`edit: true`):
   * assim "Salvar" fecha o painel em vez de seguir para a próxima etapa pendente (ver `commit`).
   */
  const openCard = useCallback((target: EditTarget) => {
    onePageOffer.cancel();
    setWelcomeOffer(null);
    const f = flowRef.current;
    const r = resumeRef.current;
    const collection=target.step==='exp'||target.step==='period'?'experiences':target.step==='edu'?'education':target.step==='courses'?'courses':target.step==='langs'?'languages':undefined;
    if(collection&&target.itemId)dialogue.current={...dialogue.current,touchedAt:Date.now(),selected:{...dialogue.current.selected,[collection]:target.itemId}};
    const isExp = target.step === 'exp' || target.step === 'period';
    const expAt = target.itemId && isExp ? r.experiences.findIndex(e => e.id === target.itemId) : -1;
    const eduAt = target.itemId && target.step === 'edu' ? r.education.findIndex(e => e.id === target.itemId) : -1;
    if(expAt>=0)manualSelection.current.experiences++;
    if(eduAt>=0)manualSelection.current.education++;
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
    const focusedSection=target.step==='courses'?'courses':target.step==='edu'?'education':isExp?'experiences':target.step==='skills'?'skills':target.step==='langs'?'languages':undefined;
    if(focusedSection)dialogue.current={...dialogue.current,focus:focusedSection,touchedAt:Date.now()};
    if (remount) setCardNonce(n => n + 1);

    setFlow(x => ({
      ...x, step: target.step, open: true, list: false, edit: true, dir: 1, returnStep: undefined, expIdx, eduIdx,
      ...(expAt >= 0 ? { period: periodFromExperience(r.experiences[expAt]) } : {}),
    }));
  }, []);
  const clearFocus = useCallback(() => setFocus(null), []);

  const toPhase2 = useCallback((done: FormStep[], bin: Bin,importStep?:StepKey) => {
    later(() => {
      setFlow(f => ({ ...f, phase: 2, view: 'cv', open: false, step: importStep||pending(done, bin)[0] || 'pay' }));
      setToast(null);
      setUnread(0);
    }, 900);
    later(() => setFlow(f => (f.open || f.view !== 'cv' ? f : { ...f, open: true })), 2300);
  }, [later, pending]);

  const reactToJokeName = useCallback((name: string) => {
    user(name);
    const ticket = ++nameWarningTicket.current;
    const request = ++workspaceAttempt.current;
    const epoch = chatEpoch.current;
    const session = journal.current.session;
    nameWarning.current = { name, session, epoch, request };
    setPersonal('name', '');
    const revision = journal.current.revision;
    setFlow(f => ({ ...f, view: 'chat', step: 'name', open: false, list: false, edit: false, done: f.done.filter(k => k !== 'name') }));
    asst(jokeNameReply(name, dialogue.current.preferredName), { gif: 'prank', delay: 120, choices: [{ label: 'É meu nome mesmo', message: 'Esse é meu nome mesmo' }] }, () => {
      later(() => {
        if (ticket !== nameWarningTicket.current || request !== workspaceAttempt.current || epoch !== chatEpoch.current || session !== journal.current.session || revision !== journal.current.revision) return;
        const current = flowRef.current;
        if (current.step !== 'name' || current.open || current.done.includes('name')) return;
        setFlow(f => ({ ...f, step: 'name', open: true, list: false, edit: false, dir: 1 }));
      }, JOKE_NAME_CARD_DELAY_MS);
    });
  }, [user, setPersonal, asst, later]);

  const commit = useCallback((k: FormStep, fromChat = false) => {
    const f = flowRef.current;
    const r = resumeRef.current;
    if (f.phase === 1 && k === 'name' && isJokeName(r.personalInfo.name)) {
      if (confirmedName.current?.epoch !== chatEpoch.current || confirmedName.current.key !== jokeNameKey(r.personalInfo.name)) {
        reactToJokeName(r.personalInfo.name.trim());
        return;
      }
      confirmedName.current = undefined;
      nameWarning.current = undefined;
    }
    const done = f.done.includes(k) ? f.done : [...f.done, k];
    const firstName = r.personalInfo.name.split(' ')[0];

    if (f.phase === 1 && k === 'name') {
      if (!fromChat) user(r.personalInfo.name.trim());
      setFlow(x => ({ ...x, done }));
      asst(`Prazer, ${dialogue.current.preferredName||firstName}! Qual cargo você está buscando?`, { step: 'role' });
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
    if (!next.length && pending(f.done).length > 0 && !f.edit && !isPaid) onePageOffer.trigger('completion', r);
    // Segue a ordem a partir da etapa atual (estado civil -> CNH) e só depois volta às que
    // ficaram para trás; antes ia sempre para a primeira pendente da lista inteira.
    const here = FORM_STEPS.indexOf(k);
    const following = next.find(s => FORM_STEPS.indexOf(s) > here) || next[0];
    doFlash(k);
    if (!next.length && !isPaid && !f.edit) setFlow(x => ({ ...x, done, step: 'pay', dir: 1 }));
    else if (f.edit || !next.length) setFlow(x => ({ ...x, done, open: false, edit: false }));
    else setFlow(x => ({ ...x, done, step: following, dir: 1 }));
  }, [asst, doFlash, isPaid, pending, toPhase2, user, reactToJokeName]);

  const runAction = useCallback((a?: ChatAction,trial?:number) => {
    if (!a) return;
    if(a.session&&a.session!==journal.current.session){asst('Esse botão pertence a outro currículo. Envie o pedido novamente.',{delay:100});return;}
    if(a.message){if(a.choiceRequest!==undefined&&a.choiceRequest!==workspaceAttempt.current){asst('Essa escolha pertence a um pedido anterior. Envie novamente.',{delay:100});return;}if(a.pendingId&&(a.pendingId!==dialogue.current.pending?.requestId||Date.now()-dialogue.current.touchedAt>300000)){asst('Essa escolha expirou. Envie o pedido novamente.',{delay:100});return;}void handleTextRef.current(a.message);return;}
    nameWarningTicket.current++;
    if (a.undo) {
      if(trial===undefined){if(textInFlight.current)updateIntentTrial(activeIntentTrial(),{cancelled:true});workspaceAttempt.current++;}
      const measuredTrial=trial??beginIntentTrial();
      const current = resumeRef.current;
      const restored = journal.current.undo(current,a.undoId,a.undoTarget,a.undoItemId),prev=restored.entry;
      const undoTargets=restored.restored.flatMap(group=>group.patches.map(patch=>patch.path[0]==='personalInfo'?patch.path[1]:patch.path[0]==='qrLinks'?'qr':patch.path[0]));
      updateIntentTrial(measuredTrial,{source:'rule',kinds:['undo'],targets:a.undoTarget?[a.undoTarget]:[...new Set(undoTargets)],undoConflicts:restored.conflicts,taskStatus:restored.changed.length?restored.conflicts.length?'partial':'completed':'rejected'});
      if(trial===undefined)finishIntentTrial(measuredTrial,!!restored.changed.length);
      if (!restored.changed.length) {
        asst(restored.conflicts.join(' ')||'Não há alteração para desfazer.', { delay: 100 });
        return;
      }
      setResume(restored.resume,'journal');
      // The first snapshot survives an extended mixed request (local edit + generation).
      const selectionChanged={experiences:manualSelection.current.experiences!==prev!.flowBefore.expSelectionRevision,education:manualSelection.current.education!==prev!.flowBefore.eduSelectionRevision};
      setFlow(f => ({...f,...undoExecutionFlow(f,current,restored.resume,restored.changed,prev!,selectionChanged)}));
      asst(['Pronto, desfiz a alteração.',...restored.conflicts].join(' '), { delay: 100 });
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
    if (a.add === 'exp') {
      asst(`Você já tem ${MAX_PROFESSIONAL_EXPERIENCES} experiências. Edite ou remova uma para incluir outra.`, { action: { label: 'Editar experiências', step: 'exp', edit: true }, delay: 100 });
      return;
    }
    if (a.view) {
      setFlow(f => ({ ...f, view: a.view! }));
      setUnread(0);
      setToast(null);
      return;
    }
    if (a.step) {
      if(a.step==='download'||(a.step==='pay'&&isPaid)){void openDownload();return;}
      setWelcomeOffer(null);
      setPicker(false);
      setCropping(false);
      setTerms(false);
      setPeriodTab('start');
      if (a.step === 'exp' && !resumeRef.current.experiences.length) { addExperience(); return; }
      if (a.step === 'edu' && !resumeRef.current.education.length) { addEducation(); return; }
      setFlow(f => ({ ...f, returnStep: a.step==='coupon'?(['coupon','couponTerms'].includes(f.step)?f.returnStep:f.step):undefined, step: a.step === 'pay' && isPaid ? 'download' : a.step === 'download' && !isPaid ? 'pay' : a.step!, open: true, list: false, edit: !!a.edit || f.done.includes(a.step as FormStep), dir: 1 }));
      setToast(null);
    }
  }, [asst, addExperience, addEducation, isPaid,openDownload]);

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
    const epoch=chatEpoch.current,session=journal.current.session,revision=journal.current.revision;
    const current=()=>epoch===chatEpoch.current&&session===journal.current.session;
    setImportState('busy');
    try {
      const { analyzeResumePDF } = await import('../../services/aiResumeService');
      const result = await analyzeResumePDF(file);
      if(!current())return;
      if(revision!==journal.current.revision){setImportState(null);setImportErr({kind,message:'Você editou o currículo durante a importação. Confira o arquivo e importe novamente.'});return;}
      let merged: ResumeData = {
        ...resumeRef.current,
        ...result.resume,
        personalInfo: { ...resumeRef.current.personalInfo, ...(result.resume.personalInfo || {}) },
        style: resumeRef.current.style,
      };
      const networks=applyImportedSocials(merged,result.socials||[],createId,resumeRef.current);merged=networks.resume;
      const importError=validateResumeImport(merged);
      if(importError)throw new Error(`Não apliquei a importação: ${importError}`);
      setResume(merged,'import',[
        ...Object.keys(merged.personalInfo).map(key=>['personalInfo',key]),['summary'],
        ...Object.keys(merged.style).map(key=>['style',key]),
        ...(['experiences','education','courses','languages','qrLinks'] as const).flatMap(key=>(merged[key]||[]).flatMap(item=>Object.keys(item).map(field=>[key,`@${item.id}`,field]))),
      ]);
      setImportSocialState(networks.pending.length?{session,open:true,items:networks.pending}:null);
      delete dialogue.current.pending;delete dialogue.current.queued;delete dialogue.current.lastTargets;delete dialogue.current.selected;delete dialogue.current.focus;
      const bin: Bin = merged.experiences.length ? 'yes' : null;
      const covered = stepsCoveredBy(merged);
      setFlow(f => ({ ...f, bin, done: covered, edit: false, list: false, period: periodFromExperience(merged.experiences[0]), returnStep: undefined }));
      setImportState('done');
      onePageOffer.trigger('import', merged);

      const shortName = file.name.length > 26 ? `${file.name.slice(0, 23)}…` : file.name;
      user(`Enviei ${shortName}`);
      const firstName = merged.personalInfo.name.split(' ')[0];
      const filled = covered.map(k => STEP_LABEL[k].toLowerCase()).filter(l => l !== 'já trabalhou?');
      const caveats = [...montarRessalvasDaImportacao(
        { droppedExperiences: result.droppedExperiences, strippedDescriptions: result.strippedDescriptions, droppedClicheSkills: result.droppedClicheSkills, warnings: result.warnings },
        MAX_PROFESSIONAL_EXPERIENCES,
      ), ...resumeImportDateWarnings(merged)];
      const text = filled.length
        ? `Li o seu ${kind === 'ai' ? 'currículo' : 'documento'}${firstName ? `, ${firstName},` : ''} e já preenchi ${filled.join(', ')}. Confira e complete o que faltar.${caveats.length ? ` ${caveats.join(' ')}` : ''}`
        : 'Não consegui extrair dados úteis desse arquivo. Vamos preencher juntos, é rapidinho.';
      asst(text, { action: { label: 'Ver currículo', view: 'cv' }, delay: 700, gif: 'cat' }, () => {
        toPhase2(covered, bin,networks.pending.length?'qr':undefined);
        later(() => {
          if(!current())return;
          setImportState(null);
          setImportFile({ ai: null, ct: null });
        }, 900);
      });
    } catch (error) {
      if(!current())return;
      setImportState(null);
      setImportErr({ kind, message: errorText(error, 'Falha ao ler o arquivo. Tente outro formato ou comece do zero.') });
    }
  }, [asst, importFile, importState, later, toPhase2, user]);

  const importSocials=importSocialState?.session===journal.current.session?importSocialState:null;
  const resolveImportSocial=useCallback((id:string,platform:string,input?:string)=>{
    if(!importSocialState||importSocialState.session!==journal.current.session)return 'Esse pedido pertence a outro currículo.';
    const item=importSocialState.items.find(s=>s.id===id);if(!item)return 'Essa referência não está mais disponível.';
    const raw=input||item.raw,resolved=resolveImportedSocial(platform,raw);if(!resolved.url)return resolved.issue||'Confira o link.';
    const candidate={...item,raw,platform,url:resolved.url,issue:undefined};
    const added=addImportedSocial(resumeRef.current,candidate,createId());
    if(added.added){const invalid=validateResumeImport(added.resume);if(invalid)return invalid;setResume(added.resume,'manual');}
    setImportSocialState(state=>state?.session===journal.current.session?{...state,items:added.issue?state.items.map(s=>s.id===id?{...candidate,issue:added.issue}:s):state.items.filter(s=>s.id!==id)}:null);
    return undefined;
  },[importSocialState]);
  const selectImportSocials=useCallback((keys:string[])=>{
    if(!importSocialState||importSocialState.session!==journal.current.session)return 'Esse pedido pertence a outro currículo.';
    const result=selectImportedSocials(resumeRef.current,importSocialState.items,keys,createId);if(result.issue)return result.issue;
    const invalid=validateResumeImport(result.resume);if(invalid)return invalid;
    setResume(result.resume,'manual');setImportSocialState(state=>state?{...state,items:result.pending}:null);return undefined;
  },[importSocialState]);

  /* ---------------- texto livre na conversa ---------------- */

  /** Latest assistant request in the delta journal; no duplicate resume snapshot. */
  const aiUndo = useRef<{id:string}|null>(null);
  useEffect(() => () => { chatEpoch.current++; disposeIntentEngine(); }, []);
  const commitEdits = useCallback((result: ReturnType<typeof executeVelGroups>, extendUndo = false) => {
    const before = resumeRef.current, flowBefore = captureExecutionFlow(flowRef.current);
    const targets=[...new Set(result.receipts.flatMap(receipt=>receipt.operations.flatMap(op=>{
      if(op.op==='set')return [op.field];
      if(op.op==='course_update'||op.op==='experience_update'||op.op==='education_update'){const parent=op.op==='course_update'?'courses':op.op==='experience_update'?'experiences':'education';return Object.keys(op.changes).map(field=>`${parent}.${field}`);}
      return [];
    })))];
    if(targets.length)dialogue.current.lastTargets=[...new Set([...(extendUndo?dialogue.current.lastTargets||[]:[]),...targets])];
    const collectionTarget=result.receipts.flatMap(receipt=>receipt.operations.flatMap(op=>'collection' in op?[op.collection]:op.op.startsWith('course')?['courses']:op.op.startsWith('experience')?['experiences']:op.op.startsWith('education')?['education']:op.op==='language'?['languages']:op.op==='skills'?['skills']:[])).at(-1);
    if(collectionTarget)dialogue.current.focus=collectionTarget as DialogueContext['focus'];
    if (result.changed.length) {
      const previous = extendUndo ? aiUndo.current : null;
      const patch = executionFlow(flowBefore, before, result.resume, result.changed);
      const selection={expSelectionRevision:manualSelection.current.experiences,eduSelectionRevision:manualSelection.current.education};
      const id=previous?.id||createId();journal.current.record(id,result.receipts,{...flowBefore,...selection,selectedExpId:before.experiences[flowBefore.expIdx]?.id,selectedEduId:before.education[flowBefore.eduIdx]?.id},{...patch,...selection,selectedExpId:result.resume.experiences[patch.expIdx]?.id,selectedEduId:result.resume.education[patch.eduIdx]?.id},!!previous);aiUndo.current={id};
      setResume(result.resume,'journal');
      for(const receipt of result.receipts)for(const op of receipt.operations){const collection=op.op==='experience_add'||op.op==='experience_update'?'experiences':op.op==='education_add'||op.op==='education_update'?'education':op.op==='course_add'||op.op==='course_update'?'courses':op.op==='language'&&!op.remove?'languages':undefined;if(collection){const id='id' in op?op.id:receipt.createdIds.find(id=>result.resume[collection].some(item=>item.id===id));if(id)dialogue.current.selected={...dialogue.current.selected,[collection]:id};}}
      flowRef.current = { ...flowRef.current, ...patch };
      setFlow(x => ({ ...x, ...patch }));
    }
    return result;
  }, []);
  const executeEdits = useCallback((groups: VelEdit[][], extendUndo = false) => commitEdits(executeVelGroups(resumeRef.current, groups),extendUndo),[commitEdits]);

  const fitOnePageFromChat = useCallback(async (remainingMessage = '') => {
    onePageOffer.cancel();
    const before=resumeRef.current,epoch=chatEpoch.current,request=workspaceAttempt.current,revision=journal.current.revision,session=journal.current.session;
    const trial=activeIntentTrial();
    const current=()=>epoch===chatEpoch.current&&request===workspaceAttempt.current&&session===journal.current.session;
    setTyping(true);
    if(flowRef.current.view==='cv')setToast({typing:true});
    try {
      const {adjustResumeToSinglePage}=await import('../../services/resumePageAdjustment');
      if(!current())return;
      const local=remainingMessage?await interpretLocally({message:remainingMessage,domain:'vel.resume',context:before,catalogVersion:VEL_CATALOG_VERSION,requestedAt:Date.now(),dialogue:{...dialogue.current,revision}}):null;
      if(!current())return;
      if(revision!==journal.current.revision||before!==resumeRef.current){updateIntentTrial(trial,{cancelled:true,outcome:'cancelled'});asst('Você editou o currículo durante a análise. Mantive suas alterações. Envie o pedido novamente.',{delay:120});return;}
      if(local&&(local.control||!local.segments.length||local.segments.some(s=>s.kind!=='edit'))){
        updateIntentTrial(trial,{outcome:'unchanged',taskStatus:'rejected'});
        asst('Ainda não apliquei o pedido. Envie a outra alteração separadamente para eu confirmar os dados antes de ajustar para uma página.',{delay:120});return;
      }
      const edits=executeVelGroups(before,local?.segments.map(s=>s.operations)||[]);
      if(edits.rejected.length){updateIntentTrial(trial,{outcome:'unchanged',taskStatus:'rejected'});asst('Não apliquei o pedido porque a outra alteração precisa ser conferida. Envie os dados novamente.',{delay:120});return;}
      const result=adjustResumeToSinglePage(edits.resume);
      const changed=[...edits.changed,...(result.status==='adjusted'?['ajuste de página']:[])];
      const layoutReply=result.status==='adjusted'?'Ajustei seu currículo para uma página, preservando todo o conteúdo.':result.status==='already-fits'?'Seu currículo já está em uma página. Não foi preciso alterar o tamanho.':'Não consegui acomodar todo o conteúdo em uma página com segurança. Mantive o tamanho do currículo.';
      if(changed.length){
        const receipts=[...edits.receipts,...(result.status==='adjusted'?[{group:edits.receipts.length,operations:[],before:edits.resume,after:result.resume,changed:['ajuste de página'],createdIds:[]}]:[])];
        if(local?.dialogue)dialogue.current=local.dialogue;
        commitEdits({...edits,resume:result.resume,changed,receipts});
        dialogue.current={...dialogue.current,...(!edits.changed.length?{lastTargets:['style']}:{}),revision:journal.current.revision};
        updateIntentTrial(trial,{outcome:'changed',taskStatus:result.status==='cannot-fit'?'partial':'completed',targets:changed});
        asst([edits.changed.length?executionReply(edits):'',layoutReply].filter(Boolean).join(' '),{action:{label:'Desfazer',undo:true,undoId:aiUndo.current!.id},delay:120});
      }else{
        updateIntentTrial(trial,{outcome:'unchanged',taskStatus:result.status==='already-fits'?'completed':'rejected'});
        asst(result.status==='already-fits'?'Seu currículo já está em uma página. Não foi preciso alterar.':'Não consegui acomodar todo o conteúdo em uma página com segurança. Mantive seu currículo como está.',{...(result.status==='cannot-fit'?{action:{label:'Ajustar tamanho',step:'layout' as const,edit:true}}:{}),delay:120});
      }
    }catch{
      if(!current())return;
      updateIntentTrial(trial,{outcome:'unchanged',taskStatus:'rejected'});
      asst('Não consegui verificar o ajuste agora. Nenhuma alteração foi feita.',{action:{label:'Ajustar tamanho',step:'layout',edit:true},delay:120});
    }
  },[asst,onePageOffer.cancel,commitEdits]);

  /**
   * Manda conversa ou geração ao DeepSeek. Somente geração pode alterar o campo autorizado
   * pelo pedido. Se a chamada falhar,
   * oferece um card sem fingir sucesso nem inferir alterações a partir de palavras soltas.
   */
  const askAssistant = useCallback(async (message: string, history: Array<{ role: 'user' | 'assistant'; text: string }>, fallback: () => void | Promise<void>, generation?: { target: 'summary' | 'description'; id?: string }, extendUndo = false) => {
    const serviceReply = !generation ? resolveVelServiceReply(message) : null;
    if (serviceReply) {
      recordIntentProviderResult(activeIntentTrial(), 'conversation');
      const action:ChatAction|undefined=resolveVelDiscountReply(message)?{label:'Validar cupom',step:'coupon',edit:true}:undefined;
      asst(serviceReply, { delay: 120, action },action?()=>runAction(action):undefined);
      return;
    }
    const epoch = chatEpoch.current;
    const attempt = workspaceAttempt.current;
    const requestedResume = resumeRef.current;
    const requestedRevision=journal.current.revision;
    const measuredTrial=activeIntentTrial();
    setTyping(true);
    if (flowRef.current.view === 'cv') setToast({ typing: true });
    try {
      const result = await askVel(message, history, resumeForAssistant(resumeRef.current), flowRef.current.step, generation,{preferredName:dialogue.current.preferredName});
      if (epoch !== chatEpoch.current || attempt !== workspaceAttempt.current) return;
      setTyping(false);
      if (requestedRevision!==journal.current.revision) {
        updateIntentTrial(measuredTrial,{cancelled:true});
        asst('Você editou o currículo enquanto eu respondia. Não apliquei o pedido para preservar suas alterações. Pode enviar novamente.', { delay: 120 });
        return;
      }
      let action: ChatAction | undefined;
      let changed: string[] = [];
      const edits = result.edits.filter(e => generation && (generation.target === 'summary' ? e.op === 'set' && e.field === 'summary' : e.op === 'experience_update' && e.id === generation.id && Object.keys(e.changes).every(k => k === 'description')));
      if (edits.length) {
        const applied = executeEdits([edits], extendUndo);
        recordIntentProviderResult(measuredTrial,applied.rejected.length?'rejected':'completed');
        changed = applied.changed;
        if (changed.length) {
          action = { label: 'Desfazer', undo: true, undoId: aiUndo.current!.id };
        }
      }
      else recordIntentProviderResult(measuredTrial,generation?'rejected':'conversation');
      // Nome, cargo e demais cards também funcionam durante a conversa inicial.
      const o = result.open;
      const openAction: ChatAction | undefined = o
        ? (o.new ? { label: o.label, add: o.step as 'exp' | 'edu' } : { label: o.label, step: o.step, edit: true })
        : undefined;
      // "card" abre na hora e deixa o botão para reabrir; "button" só mostra o botão.
      const reply = velReplyAfterExecution(result.reply, message, edits, changed, o);
      const responseRevision=journal.current.revision;
      asst(reply, { action: action || openAction, extra: action ? openAction : undefined, suggestions: result.suggestions, delay: 120 },
        o?.mode === 'card' && openAction ? () => {if(responseRevision===journal.current.revision)runAction(openAction);} : undefined);
    } catch (error) {
      if (epoch !== chatEpoch.current || attempt !== workspaceAttempt.current) return;
      setTyping(false);
      if(isAiSessionBlockedError(error)){
        updateIntentTrial(measuredTrial,{providerBlocked:true});recordIntentProviderResult(measuredTrial,'rejected');
        const step=generation?.target==='summary'?'summary':generation?.target==='description'?'exp':undefined;
        asst(error.message,{action:step?{label:'Editar pelo card',step,edit:true}:undefined,delay:120});return;
      }
      console.warn('[Vel] IA indisponível, usando respostas fixas.', error);
      recordIntentProviderResult(measuredTrial,'failed');
      await fallback();
    }
  }, [asst, runAction, executeEdits]);

  const handleTextImpl = useCallback(async (raw: string, fromSuggestion = false) => {
    const t = raw.trim();
    if (!t || typing) return;
    const workspaceRequest=++workspaceAttempt.current;
    if(/^\d{6}$/.test(t)){
      try{
        const access=await tryWorkspaceEntry(t);
        if(workspaceRequest!==workspaceAttempt.current)return;
        if(access){setDeveloperAccess(access);setWorkspace(access);return;}
        asst('Acesso indisponível. Confira o código e tente novamente.');return;
      }catch{
        if(workspaceRequest===workspaceAttempt.current){
          const message='Não foi possível acessar. Tente novamente.';
          if(flowRef.current.view==='cv'&&!flowRef.current.open)setToast({text:message});
          else asst(message);
        }
        return;
      }
    }
    const lo = t.toLowerCase();
    const f = flowRef.current;
    const r = resumeRef.current;
    const resolutionStart=performance.now();
    if (f.phase === 1 && f.step === 'name') {
      const warning = nameWarning.current;
      if (/^esse [eé] meu nome mesmo[.!]?$/i.test(t) && warning?.session === journal.current.session && warning.epoch === chatEpoch.current && warning.request === workspaceRequest - 1) {
        user(t);
        confirmedName.current = { key: jokeNameKey(warning.name), epoch: chatEpoch.current };
        setPersonal('name', warning.name);
        commit('name', true);
        return;
      }
      const jokeName = jokeNameFromMessage(t);
      if (jokeName) {
        updateIntentTrial(activeIntentTrial(), { source: 'rule', kinds: ['conversation'], targets: ['name'], taskStatus: 'conversation', interpretationMs: performance.now() - resolutionStart });
        reactToJokeName(jokeName);
        return;
      }
    }
    const reaction = selectChatGif(t, previousGif.current);
    const reactionReply = resolveGifConversation(t, reaction);
    if (reactionReply) {
      user(t);
      updateIntentTrial(activeIntentTrial(), { source: 'rule', kinds: ['conversation'], targets: [], taskStatus: 'conversation', interpretationMs: performance.now() - resolutionStart });
      const action:ChatAction|undefined=resolveVelDiscountReply(t)?{label:'Validar cupom',step:'coupon',edit:true}:undefined;
      asst(reactionReply, { gif: reaction, delay: 120, action },action?()=>runAction(action):undefined);
      return;
    }
    const intent = resolveVelChatIntent(t, r, fromSuggestion);
    if(intent)updateIntentTrial(activeIntentTrial(),{source:'rule',interpretationMs:performance.now()-resolutionStart,kinds:[intent.kind],targets:intent.kind==='edits'?Array.from(new Set(intent.edits.flatMap(e=>'field' in e?[e.field]:'collection' in e?[e.collection]:e.op==='style'?['style']:e.op==='photo_remove'?['photo']:e.op.startsWith('experience')?['experiences']:e.op.startsWith('education')?['education']:e.op.startsWith('language')?['languages']:e.op.startsWith('course')?['courses']:e.op.startsWith('skill')?['skills']:e.op.startsWith('qr')?['qr']:[]))):[]});
    if (intent?.kind === 'steps') { setFlow(x => ({ ...x, open: true, list: true })); return; }
    if (intent?.kind === 'next') {
      runAction({ label: 'Próxima etapa', step: pending()[0] || 'pay', edit: f.phase === 2 });
      return;
    }
    if (intent?.kind === 'open') {
      const o = intent.open;
      runAction(o.new ? { label: o.label, add: o.step as 'exp' | 'edu' } : { label: o.label, step: o.step, edit: f.phase === 2 });
      return;
    }
    if (intent?.kind === 'view') { runAction({ label: t, view: intent.view }); return; }
    if (intent?.kind === 'undo') { runAction({ label: 'Desfazer', undo: true },activeIntentTrial()); return; }
    if (intent?.kind === 'fit-one-page') { user(t);await fitOnePageFromChat(intent.remainingMessage);return; }
    // Conversa até aqui (sem a mensagem nova), para a IA ter contexto.
    const history = f.msgs.slice(-12).map(m => ({ role: m.role === 'user' ? 'user' as const : 'assistant' as const, text: m.text }));
    user(t);

    const serviceReply = resolveVelServiceReply(t);
    if (serviceReply) {
      dialogue.current=touchIntentDialogue({...dialogue.current,revision:journal.current.revision});
      updateIntentTrial(activeIntentTrial(), { source: 'rule', kinds: ['conversation'], targets: [], taskStatus: 'conversation', interpretationMs: performance.now() - resolutionStart });
      const action:ChatAction|undefined=resolveVelDiscountReply(t)?{label:'Validar cupom',step:'coupon',edit:true}:undefined;
      asst(serviceReply, { delay: 120, action },action?()=>runAction(action):undefined);
      return;
    }

    const epoch = chatEpoch.current;
    const measuredTrial=activeIntentTrial();
    const revision=journal.current.revision;
    const pendingTask=dialogue.current.pending?.taskId;
    const local = await interpretLocally({ message:t,domain:'vel.resume',context:r,catalogVersion:VEL_CATALOG_VERSION,requestedAt:Date.now(),dialogue:{...dialogue.current,revision,...(f.step==='exp'&&f.open&&r.experiences[f.expIdx]?{selected:{...dialogue.current.selected,experiences:r.experiences[f.expIdx].id}}:{})},intake:f.phase===1&&f.step==='name'?'name':f.phase===1&&f.step==='role'?'jobTitle':f.step==='exp'&&f.open?'experiences':undefined });
    if (workspaceRequest !== workspaceAttempt.current || epoch !== chatEpoch.current || revision!==journal.current.revision) {updateIntentTrial(measuredTrial,{cancelled:true,outcome:'cancelled'});return;}
    if(local.dialogue)dialogue.current=local.dialogue;
    const taskId=local.continued||local.control==='cancel'?pendingTask??measuredTrial:measuredTrial;
    updateIntentTrial(measuredTrial,{taskId});
    for(const pending of [dialogue.current.pending,...dialogue.current.queued||[]])if(pending&&pending.taskId===undefined)pending.taskId=taskId;
    if(local.control==='undo'){runAction({label:'Desfazer',undo:true,undoTarget:local.controlTarget,undoItemId:local.controlItemId},measuredTrial);return;}
    if(dialogue.current.pending&&!dialogue.current.pending.requestId)dialogue.current.pending.requestId=createId();
    if(intent?.kind==='edits'&&local.segments.every(s=>s.kind==='conversation'))local.segments=[{text:t,kind:'edit',target:'style',operations:intent.edits,evidence:'rule'}];
    const actionable = local.segments.filter(s => s.kind !== 'conversation');
    if (actionable.length) {
      const applied = executeEdits(local.segments.filter(s => s.kind === 'edit').map(s => s.operations));
      const remaining = local.segments.filter(s => s.kind === 'generate' || s.kind === 'conversation');
      const pendingLocal = local.segments.filter(s => s.kind === 'clarify' || s.kind === 'open');
      const visiblePending = pendingLocal.filter(s=>!s.pending||s.pending===dialogue.current.pending);
      updateIntentTrial(measuredTrial,{outcome:pendingLocal.length?'pending':applied.changed.length?'changed':'unchanged',taskStatus:taskStatus(local,applied),clarifications:pendingLocal.map(s=>s.target||'unknown'),catalogVersion:local.version});
      if(f.phase===1&&!pendingLocal.length&&!applied.rejected.length&&!remaining.length&&local.segments.some(s=>s.kind==='edit'&&s.operations.some(e=>e.op==='set'&&e.field===(f.step==='name'?'name':f.step==='role'?'jobTitle':undefined)))){commit(f.step as 'name'|'role',true);return;}
      const card = cardFor(visiblePending[0]?.target);
      const reply = [executionReply(applied),...visiblePending.map(s=>s.reason || 'Complete os dados no card correspondente.')].filter(Boolean).join(' ');
      const choices=visiblePending.flatMap(s=>(s.choices||[]).map(choice=>({label:choice.label,message:choice.message,...(s.pending?{pendingId:dialogue.current.pending?.requestId}:{})})));
      if (reply || !remaining.length) asst(reply || (local.control==='cancel'?'Pedido pendente cancelado.':applied.receipts.length?'O currículo já está assim.':'Nenhuma alteração foi feita.'), { action: applied.changed.length ? {label:'Desfazer',undo:true,undoId:aiUndo.current!.id} : card ? {label:STEP_LABEL[card as FormStep] || 'Editar',step:card,edit:true} : undefined, extra:applied.changed.length && card ? {label:STEP_LABEL[card as FormStep] || 'Editar',step:card,edit:true} : undefined, choices,delay:120 });
      if (pendingLocal.length && card&&!choices.length) runAction({label:'Editar',step:card,edit:f.phase===2});
      let groupStarted = applied.changed.length > 0;
      for (const s of remaining) {
        const id = s.target === 'experiences' ? resolveDescriptionTarget(s.text,resumeRef.current,flowRef.current.expIdx) : undefined;
        if (s.kind === 'generate' && s.target === 'experiences' && !id) { runAction({label:'Experiência',step:'exp',edit:true}); continue; }
        const generation = s.kind === 'generate' ? { target: s.target === 'summary' ? 'summary' as const : 'description' as const, ...(id ? {id} : {}) } : undefined;
        const beforeGeneration = JSON.stringify(resumeRef.current);
        await askAssistant(s.text,history,()=>asst('Não consegui responder agora. Use o card para continuar.'),generation,groupStarted);
        if (JSON.stringify(resumeRef.current) !== beforeGeneration) groupStarted = true;
        if (workspaceRequest !== workspaceAttempt.current || epoch !== chatEpoch.current) return;
      }
      return;
    }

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
      // Não reconheceu nome/cargo: pode ser uma dúvida — a IA responde e puxa de volta à pergunta.
      await askAssistant(t, history, () => asst(f.step === 'name' ? 'Pode me responder aqui mesmo. Qual é o seu nome completo, com sobrenome?' : 'Pode me responder aqui mesmo. Qual cargo você busca?'));
      return;
    }

    // Falha do provedor não autoriza alterações inferidas por palavras soltas.
    const legacy = () => {
      const next = pending()[0];
      asst('Não consegui processar esse pedido agora. Nenhuma alteração foi feita. Você pode editar pelo card.', {
        action: { label: next ? `Preencher ${STEP_LABEL[next].toLowerCase()}` : 'Mudar visual', step: next || 'style', edit: true },
      });
    };
    await askAssistant(t, history, legacy);
  }, [askAssistant, asst, commit, doFlash, patchResume, pending, pickStart, runAction, setBin, setPersonal, typing, user, executeEdits, reactToJokeName, fitOnePageFromChat]);

  const textInFlight = useRef(false);
  const [processingText, setProcessingText] = useState(false);
  const handleText=useCallback(async(raw:string,fromSuggestion=false): Promise<boolean>=>{
    if(!raw.trim()||typing||textInFlight.current)return false;
    textInFlight.current=true;setProcessingText(true);
    try {
      if(/^\d{6}$/.test(raw.trim())){await handleTextImpl(raw,fromSuggestion);return true;}
      const id=beginIntentTrial(),before=JSON.stringify(resumeRef.current);
      try{await handleTextImpl(raw,fromSuggestion);finishIntentTrial(id,before!==JSON.stringify(resumeRef.current));}
      catch(error){finishIntentTrial(id,false,true);throw error;}
      return true;
    } finally {textInFlight.current=false;setProcessingText(false);}
  },[handleTextImpl,typing]);
  handleTextRef.current=handleText;
  useEffect(()=>{if(flow.msgs.at(-1)?.role!=='asst')return;const trial=visibleTrial.current;let painted:number|undefined;const frame=requestAnimationFrame(()=>{painted=requestAnimationFrame(()=>markIntentResponseVisible(trial));});return()=>{cancelAnimationFrame(frame);if(painted!==undefined)cancelAnimationFrame(painted);};},[flow.msgs]);

  /* ---------------- cupom e Pix ---------------- */

  const applyCoupon = useCallback(async () => {
    if (couponBusy || !coupon.trim()) return;
    const r=resumeRef.current;
    if(!isEmailValid(r.personalInfo.email)){setCouponMsg({ok:false,reason:'invalid_email',text:'Informe seu e-mail para validar o cupom.'});return;}
    const ticket=++couponTicket.current,session=journal.current.session,key=versionId(r);
    setCouponBusy(true);
    const result = await validateCoupon(coupon, r.personalInfo.email,r);
    if(ticket!==couponTicket.current)return;
    setCouponBusy(false);
    if(session!==journal.current.session){setAppliedCoupon(null);setCouponMsg(null);return;}
    if(key!==versionId(resumeRef.current)){setAppliedCoupon(null);setCouponMsg({ok:false,text:'O currículo mudou. Valide o cupom novamente.'});return;}
    if (result.ok) {
      setAppliedCoupon({ code: result.code, discount: result.discount, snapshotKey:key });
      setCouponMsg({ ok: true, text: `Cupom aplicado: desconto de R$ ${result.discount.toFixed(2).replace('.', ',')}` });
    } else {
      setAppliedCoupon(null);
      setCouponMsg({ ok: false, text: result.message, reason: result.reason });
    }
  }, [coupon, couponBusy]);

  // A coupon belongs to the validated resume. Refresh its eligibility when
  // reaching checkout after further edits, without persisting trusted discounts.
  useEffect(()=>{
    if(flow.step==='pay'&&couponNeedsValidation&&!couponBusy&&isEmailValid(resume.personalInfo.email))void applyCoupon();
  },[flow.step,couponNeedsValidation,couponBusy,resume.personalInfo.email,snapshotKey,applyCoupon]);

  // Cupom de link: aplica sozinho ao chegar no pagamento, quando já há e-mail para a validação.
  useEffect(() => {
    if (!couponFromLink || appliedCoupon || couponBusy || flow.step !== 'pay') return;
    if (!isEmailValid(resume.personalInfo.email)) return;
    setCouponFromLink(false);
    void applyCoupon();
  }, [applyCoupon, appliedCoupon, couponBusy, couponFromLink, flow.step, resume.personalInfo.email]);

  const startPix = useCallback(async () => {
    if(couponBusy||couponNeedsValidation)return;
    onePageOffer.cancel();
    const r = resumeRef.current;
    if (!agree || !r.personalInfo.name.trim() || !isEmailValid(r.personalInfo.email)) {
      setNudge(true);
      later(() => setNudge(false), 900);
      return;
    }
    // Reaproveita um Pix ainda válido para esta mesma versão do currículo.
    if (pix && pix.snapshotKey === versionId(r) && (pix.couponCode||null)===(activeCoupon?.code||null) && Date.now() - pix.createdAt < PIX_TTL_MS) {
      setPixState('waiting');
      setFlow(f => ({ ...f, step: 'pix', dir: 1 }));
      return;
    }
    setFlow(f => ({ ...f, step: 'pix', dir: 1 }));
    setPix(null);
    setPixNote(null);
    setPixState('creating');
    const request=++pixRequestTicket.current,epoch=chatEpoch.current,sessionId=journal.current.session,key=versionId(r),couponRevision=couponTicket.current;
    const current=()=>request===pixRequestTicket.current&&epoch===chatEpoch.current&&sessionId===journal.current.session;
    try {
      const session = await createPixPayment(r, activeCoupon?.code || null);
      if(!current())return;
      if(key!==versionId(resumeRef.current)||couponRevision!==couponTicket.current){
        setPixState('error');setPixNote('O currículo ou cupom mudou. Confira o valor e gere um novo Pix.');return;
      }
      rememberDownloadProof(r, session);
      savePixSession(session);
      setPix(session);
      setPixState('waiting');
    } catch (error) {
      if(!current())return;
      setPixState('error');
      setPixNote(errorText(error, 'Não foi possível gerar o Pix agora.'));
    }
  }, [agree, activeCoupon, couponBusy, couponNeedsValidation, later, pix]);

  /** Gera o arquivo sem passar pelo bloqueio de pagamento (quem chama já garantiu). */
  const runDownload = useCallback(async (format: DownloadFormat, target: ResumeData = resumeRef.current) => {
    const epoch=chatEpoch.current,source=paidSource.current;
    setDl(s => ({ ...s, [format]: 'busy' }));
    try {
      const grant=await downloadResume(target, format);
      if(epoch!==chatEpoch.current)return;
      const now=new Date().toISOString();
      paidSource.current={resume:grant.paidResume||source?.resume||target,paymentId:grant.paymentId||source?.paymentId||downloadProofFor(target)?.paymentId||undefined,ownerId:source?.ownerId,createdAt:source?.createdAt||now};
      rememberPaidSnapshot(versionId(target));setPaidVersion(n=>n+1);
      void saveConversation({id:conversationId.current,resume:resumeRef.current,paidResume:paidSource.current.resume,paymentId:paidSource.current.paymentId,ownerId:paidSource.current.ownerId,createdAt:paidSource.current.createdAt,updatedAt:now,flow:flowRef.current});
      if(googleSignedInRef.current)void refreshHistory();
      setDl(s => ({ ...s, [format]: 'done' }));
      later(() => setFlow(f => {
        if (f.step !== 'download' || !f.open) return f;
        if (!googleSignedInRef.current) return { ...f, step: 'googleLogin', dir: 1 };
        return f.rateShown ? f : { ...f, step: 'rate', rateShown: true, dir: 1 };
      }), 1000);
    } catch (error) {
      if(epoch!==chatEpoch.current)return;
      console.error('[Vel] Falha no download:', error);
      setDl(s => ({ ...s, [format]: undefined }));
      if(error instanceof ResumeOwnerChangeError){setOwnerChange(error);setFlow(f=>({...f,step:'ownerChange',open:true,list:false,dir:1}));return;}
      asst(`Não consegui gerar o arquivo agora. ${errorText(error, 'Tente novamente em instantes.')}`, { delay: 100 });
    }
  }, [asst, later,saveConversation,refreshHistory]);

  /**
   * Pagamento confirmado: libera a versão paga, guarda em "Meus currículos" e já baixa o PDF,
   * como o PixModal de produção. O pagamento mantém o original como referência imutável;
   * futuras versões da mesma pessoa são autorizadas pelo servidor sem nova cobrança.
   */
  const confirmPaid = useCallback((session: PixSession) => {
    if (confirmedPayments.current.has(session.paymentId)) return;
    confirmedPayments.current.add(session.paymentId);
    const paidResume = session.resume || resumeRef.current;
    rememberDownloadProof(paidResume, session);
    rememberPaidSnapshot(session.snapshotKey);
    setPaidVersion(v => v + 1);
    saveResumeToHistory(paidResume);
    const now=new Date().toISOString();
    paidSource.current={resume:paidResume,paymentId:session.paymentId,createdAt:paidSource.current?.createdAt||now};
    void saveConversation({id:conversationId.current,resume:resumeRef.current,paidResume,paymentId:session.paymentId,createdAt:paidSource.current.createdAt,updatedAt:now,flow:flowRef.current});
    if(googleSignedInRef.current)void refreshHistory();
    clearPixSession();
    setPix(null);
    setPixState('confirmed');
    setPixNote(null);
    setFlow(f => ({ ...f, step: 'pix', dir: 1, open: true, list: false, edit: false }));
    if (session.snapshotKey !== versionId(resumeRef.current)) {
      asst('Pagamento confirmado para a versão enviada no Pix. Você também pode atualizar o seu próprio currículo sem pagar novamente.', { delay: 300 });
    }
    later(() => {
      setPixState('idle');
      setFlow(f => ({ ...f, step: 'download', dir: 1, open: true, list: false }));
      later(() => { void runDownload('pdf', paidResume); }, 600);
    }, PAYMENT_CONFIRMATION_DURATION_MS);
  }, [asst, later, runDownload,saveConversation,refreshHistory]);

  /**
   * Consulta o pagamento. Mesmo depois dos 10 min do código há uma última consulta antes de
   * marcar como expirado — quem pagou no último segundo não pode ver "expirado".
   */
  const checkPix = useCallback(async (manual = false, session: PixSession | null = pix) => {
    if (!session || paymentsSuspended.current) return;
    const epoch = chatEpoch.current;
    const age = Date.now() - session.createdAt;
    if (age > PIX_RESTORE_WINDOW_MS) {
      clearPixSession();
      setPixState('expired');
      return;
    }
    if (manual) setPixState('checking');
    const paid = await isPixPaid(session);
    if (epoch !== chatEpoch.current || confirmedPayments.current.has(session.paymentId)) return;
    if (paymentsSuspended.current) {
      if (manual) setPixState('waiting');
      return;
    }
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
    if (suspendPayments || flow.step !== 'pix' || !pix || pixState !== 'waiting') return;
    const interval = window.setInterval(() => { void checkPix(false); }, 3000);
    return () => clearInterval(interval);
  }, [checkPix, flow.step, pix, pixState, suspendPayments]);

  /* ---------------- download e avaliação ---------------- */

  const finishGoogleInvite = useCallback(() => {
    setFlow(f => f.step !== 'googleLogin' ? f : f.rateShown
      ? { ...f, step: 'download', open: false, dir: 1 }
      : { ...f, step: 'rate', rateShown: true, dir: 1 });
  }, []);

  const download = useCallback(async (format: DownloadFormat) => {
    if (dl[format] === 'busy') return;
    if (!isPaid) {
      void openDownload();
      return;
    }
    await runDownload(format);
  }, [dl, isPaid, runDownload,openDownload]);

  // Called only after the shared confirmation dialog accepts discarding the edited résumé.
  const downloadPaidVersion=useCallback(()=>{
    if(!ownerChange||ownerChangeRef.current!==ownerChange||versionId(resumeRef.current)!==snapshotKey)return;
    const original=structuredClone(ownerChange.paidResume),now=new Date().toISOString();
    const source=paidSource.current;
    downloadCheckController.current?.abort();downloadCheckTicket.current++;setDownloadChecking(false);
    onePageOffer.cancel();workspaceAttempt.current++;chatEpoch.current++;
    timers.current.forEach(clearTimeout);timers.current=[];
    journal.current.reset(createId());dialogue.current={session:journal.current.session,revision:journal.current.revision,touchedAt:Date.now()};
    aiUndo.current=null;pixRequestTicket.current++;
    clearPixSession();setPix(null);setPixState('idle');setPixNote(null);setCoupon('');setAgree(false);
    paidSource.current={resume:original,paymentId:ownerChange.paymentId,ownerId:source?.ownerId,createdAt:source?.createdAt||now};
    rememberPaidSnapshot(versionId(original));setPaidVersion(n=>n+1);
    setResume(original,'journal');setDl({});setTyping(false);setToast(null);setUnread(0);setPicker(false);setCropping(false);
    setCommercialOrigin(null);setOwnerChange(null);
    const restored:Flow={...flowRef.current,step:'download',phase:2,view:'cv',open:true,list:false,edit:false,dir:1,returnStep:undefined,done:[...FORM_STEPS],bin:original.experiences.length?'yes':'no',expIdx:0,eduIdx:0,period:periodFromExperience(original.experiences[0])};
    setFlow(restored);
    void saveConversation({id:conversationId.current,resume:original,paidResume:original,paymentId:ownerChange.paymentId,ownerId:source?.ownerId,createdAt:paidSource.current.createdAt,updatedAt:now,flow:restored});
  },[ownerChange,snapshotKey,onePageOffer.cancel,setCoupon,setResume,saveConversation]);
  const payForOtherPerson=useCallback(()=>{
    downloadCheckController.current?.abort();downloadCheckTicket.current++;setDownloadChecking(false);
    const source=paidSource.current;
    if(source){
      const now=new Date().toISOString();
      void saveConversation({id:conversationId.current,resume:source.resume,paidResume:source.resume,paymentId:source.paymentId,ownerId:source.ownerId,createdAt:source.createdAt,updatedAt:now,flow:flowRef.current});
    }
    conversationId.current=createId();paidSource.current=null;setOwnerChange(null);setCoupon('');setAgree(false);
    setFlow(f=>({...f,step:'pay',open:true,list:false,edit:false,dir:1}));
  },[saveConversation,setCoupon]);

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
    pendingSavedDownload.current=null;
    downloadCheckController.current?.abort();
    persistDraft();conversationId.current=createId();paidSource.current=null;editorOwner.current=undefined;setOwnerChange(null);downloadCheckTicket.current++;setDownloadChecking(false);
    onePageOffer.cancel();
    incomingLink.current?.abort();incomingLink.current=null;incomingCode.current=null;setResumeOffer(null);setWelcomeOffer(null);
    setCommercialOrigin(null);
    workspaceAttempt.current++;setWorkspace(null);
    chatEpoch.current++;
    journal.current.reset(createId());dialogue.current={session:journal.current.session,revision:journal.current.revision,touchedAt:Date.now()};
    aiUndo.current = null;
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
  }, [persistDraft]);

  useEffect(()=>{
    const owner=paidSource.current?.ownerId||editorOwner.current;
    if(!suspendPayments&&historyAuthReady&&owner&&owner!==historyOwnerId&&(!googleSignedIn||!!historyOwnerId))hardReset();
  },[suspendPayments,googleSignedIn,historyAuthReady,historyOwnerId,hardReset]);

  const continueDraft = useCallback(() => {
    onePageOffer.cancel();
    // A conversa pode alterar o currículo enquanto este card está recolhido.
    const d = resumeOffer || (welcomeOffer ? {...welcomeOffer,resume:resumeRef.current,flow:flowRef.current} : null);
    if (!d) return;
    conversationId.current=d.conversationId||conversationId.current;
    editorOwner.current=d.ownerId;
    const saved=historyRef.current.find(c=>c.id===conversationId.current);
    if(saved)paidSource.current={resume:saved.paidResume,paymentId:saved.paymentId,ownerId:saved.ownerId,createdAt:saved.createdAt};
    setCommercialOrigin(d.commercial||null);
    chatEpoch.current++;
    journal.current.reset(createId());dialogue.current={session:journal.current.session,revision:journal.current.revision,touchedAt:Date.now()};
    aiUndo.current = null;
    setTyping(false);
    setToast(null);
    const next = pending(d.flow.done, d.flow.bin)[0];
    if(d.couponCode){setCoupon(d.couponCode);setCouponFromLink(true);}
    setResume(d.resume);
    resumeRef.current = d.resume;
    const canReuse=readPaidSnapshots().includes(versionId(d.resume))||purchaseHistoryRef.current.some(c=>assessResumeOwnership(c.paidResume,d.resume).decision==='same_person');
    setFlow({ ...d.flow, expIdx: d.flow.expIdx || 0, eduIdx: d.flow.eduIdx || 0, view: d.flow.phase === 2 ? 'cv' : 'chat', step: d.flow.phase === 2 && canReuse ? 'download' : d.flow.phase === 1 ? d.flow.step : next || 'pay', open: true, list: false, edit: d.flow.phase === 1 && d.flow.edit });
    setResumeOffer(null);
    setWelcomeOffer(null);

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
  }, [checkPix, later, pending, resumeOffer, welcomeOffer]);

  /** Card do WhatsApp, "Só quero ver o currículo": aplica o rascunho e deixa o currículo na tela. */
  const viewDraft = useCallback(() => {
    chatEpoch.current++;
    aiUndo.current = null;
    continueDraft();
    setFlow(f => ({ ...f, view: 'cv', open: false }));
  }, [continueDraft]);

  const discardDraft = useCallback(() => {
    setResumeOffer(null);
    hardReset();
  }, [hardReset]);

  const openSaved = useCallback((saved: ResumeConversation,action:'chat'|'edit'|'download'='chat') => {
    if(saved.id===conversationId.current&&flowRef.current.phase===2)saved={...saved,resume:resumeRef.current,flow:flowRef.current};
    persistDraft();
    downloadCheckController.current?.abort();
    downloadCheckTicket.current++;setDownloadChecking(false);setOwnerChange(null);
    timers.current.forEach(clearTimeout);timers.current=[];
    conversationId.current=saved.id;
    pendingSavedDownload.current=action==='download'?saved.id:null;
    editorOwner.current=saved.ownerId;
    paidSource.current={resume:saved.paidResume,paymentId:saved.paymentId,ownerId:saved.ownerId,createdAt:saved.createdAt};
    onePageOffer.cancel();
    incomingLink.current?.abort();incomingLink.current=null;incomingCode.current=null;setResumeOffer(null);setWelcomeOffer(null);
    setCommercialOrigin(null);
    chatEpoch.current++;
    journal.current.reset(createId());dialogue.current={session:journal.current.session,revision:journal.current.revision,touchedAt:Date.now()};
    aiUndo.current = null;
    setTyping(false);
    setToast(null);
    const data=saved.resume;
    setResume(data);
    setFlow({
      ...(saved.flow||{...initialFlow(),msgs:[{role:'asst' as const,text:'Recuperei o currículo da sua compra. A conversa antiga não estava salva, mas você pode continuar editando por aqui.'}],done:[...FORM_STEPS],bin:data.experiences.length?'yes':'no',period:periodFromExperience(data.experiences[0])}), phase:2,view:action==='chat'?'chat':'cv',open:action==='edit',list:action==='edit',edit:false,step:'download',rateShown:true,
    });
    setIntro(null);
    setDl({});
    clearPixSession();setPix(null);setPixState('idle');setPixNote(null);setPicker(false);setCropping(false);setUnread(0);
  }, [persistDraft]);
  useEffect(()=>{
    if(pendingSavedDownload.current!==conversationId.current||flow.phase!==2||!canOpenDownload)return;
    pendingSavedDownload.current=null;
    void openDownload();
  },[flow,resume,canOpenDownload,openDownload]);
  const deleteSaved=useCallback(async(saved:ResumeConversation)=>{
    if(saved.id===conversationId.current)hardReset();
    await removeConversation(saved);
  },[hardReset,removeConversation]);

  useEffect(()=>{
    if(history.length&&intro==='show'&&!resumeOffer&&!flow.done.length){
      setIntro(null);setFlow(f=>({...f,open:true}));
    }
  },[history.length,intro,resumeOffer,flow.done.length]);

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
    resume, flow, setFlow, onePageOffer, order, pending, typing, processingText, voiceContext: chatEpoch.current, toast, setToast, unread, setUnread, flash, intro, resumeOffer, history,historyLoading,historyError,refreshHistory,activeConversationId:conversationId.current,deleteSaved,ownerChange,downloadPaidVersion,payForOtherPerson,workspace,setWorkspace,developerAccess,openDeveloper,
    picker, setPicker, cropping, setCropping, periodTab, setPeriodTab, qrEditor, setQrEditor, finishQrLink,
    importFile, importErr, importState, chooseImportFile, runImport, setImportErr,
    importSocials,resolveImportSocial,selectImportSocials,setImportSocialState,
    agree, setAgree, terms, setTerms, checkoutDocument, setCheckoutDocument, nudge, coupon, setCoupon, appliedCoupon:activeCoupon, couponMsg:couponNeedsValidation?{ok:false,text:'O currículo mudou. O cupom será validado novamente no pagamento.'}:couponMsg, couponBusy, couponNeedsValidation, applyCoupon, finishCoupon,
    pix, pixState, pixNote, startPix, checkPix, price, isPaid,
    dl, download, downloadAvailable, canOpenDownload, downloadChecking, openDownload, finishGoogleInvite, rating, setRating, rateTags, setRateTags, rateText, setRateText, finishRate,
    first, user, asst, commit, openStep, close, openCard, cardNonce, focus, clearFocus, canEditFromPreview, runAction, pickStart, handleText, welcomeOffer,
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
