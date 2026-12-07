import React, { useEffect, useMemo, useRef, useState } from 'react';
import {VEL_DROPDOWN_SURFACE} from './VelResumeActions';
import ResumeLayoutCard from '../../components/ResumeLayoutCard';
import { withResumeScales } from '../../shared/resumeLayoutSettings';
import { ClipboardCheck, FileText, UserRoundPlus } from 'lucide-react';
import QRCode from 'qrcode';
import PaymentConfirmation from '../../components/PaymentConfirmation';
import { PublicInformationLink } from '../public/PublicInformationLinks';
import { PUBLIC_CONTACT, PUBLIC_DOCUMENTS } from '../../shared/publicInformation';
import { COUPON_REJECTIONS, COUPON_TERMS } from '../../shared/velCouponPolicy';
import VoiceInput from './VoiceInput';
import GradualBlur from './GradualBlur';
import type { Education, Experience } from '../../types';
import type { VelFlow } from './useVelFlow';
import { improveSummary } from './useVelFlow';
import {
  COLOR_OPTIONS, COLOR_SUGGESTIONS, EDU_OPTIONS, LANG_LEVELS, LANG_SUGGESTIONS, MONTHS, ROLES, SKILL_SUGGESTIONS,
  CHAR_LIMITS, CNH_OPTIONS, COURSE_SUGGESTIONS, MARITAL_OPTIONS, QR_STEP_LABEL, STEP_LABEL, SUMMARY_EXAMPLES, TEMPLATES, TERMS, type FormStep, createId, fmtMonth, fmtName, formatBRL, isEmailValid,
  maskPhone, nowMonth, phoneDigits,
  AGE_DEFAULT, AGE_MAX, AGE_MIN, STATES, UFS, ageOf, cleanAge, joinAddress, normCity, normText, splitAddress, stepAge,
} from './velModel';
import { BASE_PRICE, PIX_TTL_MS } from './velServices';
import { PIX_MOCK_TTL_MS } from './useVelPixMock';
import { RollingNumber } from './VelRollingNumber';
import { GripIcon, SortableList, moveItem, useConfirm, type DragHandleProps } from './VelSortable';
import { MAX_PROFESSIONAL_EXPERIENCES } from '../../shared/resumeLimits';
import { buildWhatsappQrUrl, getResumeQrEntries } from '../../shared/qrContract';
import { MAX_QR_TOTAL, QR_LINK_MAX_URL, QR_SITE_GLOBE_MARKUP, buildQrLinkUrl, getQrPlatform, searchQrPlatforms } from '../../shared/qrPlatforms';
import {resolveImportedSocial} from '../../shared/importSocials';
import { QR_GLYPHS } from '../../shared/qrPlatformGlyphs';
import { noDashes } from '../../shared/velText';
import { isJokeName } from '../../shared/velJokeNames';
import { isAiSessionBlockedError } from '../../services/velAiSession';

const MUTED = '#8a94a6';
const WARN = '#b45309';
const ERR = '#b42318';
const BLUE = '#0056d6';

/* ------------------------------------------------------------------ */
/* Regras de cada etapa: subtítulo e estado do botão principal          */
/* ------------------------------------------------------------------ */

export type StepMeta = {
  sub: string;
  subColor: string;
  /** Pronto: botão azul com o rótulo principal. */
  ok?: boolean;
  /** Sem botão (a escolha avança sozinha). */
  auto?: boolean;
  /** Rótulo secundário (ex.: "Pular") quando ainda não está pronto. */
  sec?: string;
  label?: string;
  busy?: boolean;
  disabled?: boolean;
  doneColor?: boolean;
  go?: () => void;
};

const sub = (t: string, c = MUTED) => ({ sub: t, subColor: c });

export function useStepMeta(v: VelFlow): StepMeta {
  const { flow, resume } = v;
  const p = resume.personalInfo;
  const exp = resume.experiences[flow.expIdx || 0];
  const edu = resume.education[flow.eduIdx || 0];
  const words = p.name.trim().split(' ').filter(Boolean).length;
  const emailValid = isEmailValid(p.email);
  const phoneValid = phoneDigits(p.phone) >= 10;
  const per = flow.period;
  const periodValid = per.current || per.end.y * 12 + per.end.m >= per.start.y * 12 + per.start.m;
  const commit = (k: FormStep) => () => v.commit(k);

  switch (flow.step) {
    case 'start': return { auto: true, ...sub('Escolha uma opção') };
    case 'ai':
    case 'ctps': {
      const kind = flow.step === 'ai' ? 'ai' : 'ct';
      const file = v.importFile[kind];
      const err = v.importErr?.kind === kind ? v.importErr.message : null;
      return {
        ok: !!file || !!v.importState,
        sec: 'Voltar',
        label: v.importState === 'busy' ? 'Analisando…' : v.importState === 'done' ? 'Dados extraídos' : kind === 'ai' ? 'Analisar arquivo' : 'Analisar PDF',
        busy: v.importState === 'busy',
        doneColor: v.importState === 'done',
        ...(err ? sub(err, ERR) : sub(file ? 'Arquivo pronto para analisar' : kind === 'ai' ? 'PDF, Word ou imagem' : 'PDF da Carteira de Trabalho Digital')),
        go: () => {
          if (v.importState) return;
          if (file) void v.runImport(kind);
          else { v.setImportErr(null); v.setFlow(f => ({ ...f, step: f.returnStep ?? 'start', returnStep: undefined, dir: -1 })); }
        },
      };
    }
    case 'ctpsHelp': return { ok: true, label: 'Entendi', ...sub('Siga os passos no app Carteira de Trabalho Digital'), go: () => v.setFlow(f => ({ ...f, step: 'ctps', dir: -1 })) };
    case 'name': return { ok: words >= 2 || (v.flow.phase === 1 && isJokeName(p.name)), ...(words === 1 ? sub('Inclua também o sobrenome', WARN) : sub('Como vai aparecer no topo do currículo')), go: commit('name') };
    case 'role': return { ok: !!p.jobTitle.trim(), ...sub(p.jobTitle ? `Selecionado: ${p.jobTitle}` : 'Escolha ou digite o seu'), go: commit('role') };
    case 'bin': return { auto: true, ...sub('Escolha uma opção') };
    case 'exp': return { ok: !!(exp?.jobTitle.trim() && exp?.company.trim()), ...sub('Cargo e empresa'), go: commit('exp') };
    case 'period': return {
      ok: periodValid && v.periodTab === 'start',
      ...(per.current ? sub(`${fmtMonth(per.start)} até hoje`) : v.periodTab === 'end' ? sub('Agora toque no mês em que saiu', BLUE) : sub(`${fmtMonth(per.start)} a ${fmtMonth(per.end)}`)),
      go: commit('period'),
    };
    case 'edu': return { ok: !!edu?.degree.trim(), ...sub(edu?.degree ? 'Instituição e ano são opcionais' : 'Escolha a sua formação'), go: commit('edu') };
    case 'courses': return { ok: resume.courses.length > 0, sec: 'Pular', ...sub(resume.courses.length ? `${resume.courses.length} adicionado(s) · instituição e ano são opcionais` : 'Toque nas sugestões ou digite o nome'), go: commit('courses') };
    case 'address': return { ok: !!p.address.trim(), sec: 'Pular', ...sub('Estado, cidade e bairro · aparece no topo do currículo'), go: commit('address') };
    case 'age': {
      const n = ageOf(p.age);
      const valid = n !== null && n >= AGE_MIN && n <= AGE_MAX;
      return { ok: valid, sec: 'Pular', ...(p.age && !valid ? sub('Confira a idade', WARN) : sub('Toda idade tem o seu valor')), go: commit('age') };
    }
    case 'marital': return { ok: !!p.maritalStatus, sec: 'Pular', ...sub('Opcional · toque numa opção'), go: commit('marital') };
    case 'cnh': return { ok: !!p.cnh, sec: 'Pular', ...sub(p.cnh === 'Não possuo' ? 'Não vai aparecer no currículo' : 'Opcional · toque na categoria'), go: commit('cnh') };
    case 'contact': return { ok: emailValid || phoneValid, sec: 'Pular', ...(p.email.includes('@') && !emailValid ? sub('Confira o e-mail', ERR) : sub('Informe um e-mail ou telefone')), go: commit('contact') };
    case 'style': return { ok: !v.picker, auto: v.picker, ...sub(v.picker ? 'Ajuste o tom do currículo' : 'Veja a mudança no currículo'), go: commit('style') };
    case 'layout': return { ok: true, label: 'Pronto', ...sub('Foto e QR Codes mantêm o tamanho'), go: v.close };
    case 'coupon': {
      const withoutCoupon=!v.coupon.trim()&&['pay','pix'].includes(flow.returnStep||'');
      return {
      ok:true, disabled:v.couponBusy||(!withoutCoupon&&!v.appliedCoupon&&(!v.coupon.trim()||!emailValid)),
      label:v.appliedCoupon?'Pronto':v.couponBusy?'Validando…':withoutCoupon?'Continuar sem cupom':'Validar cupom',busy:v.couponBusy,
      doneColor:!!v.appliedCoupon,
      ...sub(''),
      go:()=>{if(v.appliedCoupon||withoutCoupon)v.finishCoupon();else void v.applyCoupon();},
    };}
    case 'couponTerms': return { ok:true, label:'Entendi', ...sub(''), go:()=>v.setFlow(f=>({...f,step:'coupon',dir:-1})) };
    case 'photo': return { ok: !!p.profilePicture && !v.cropping, auto: v.cropping, sec: 'Pular', ...sub(v.cropping ? 'Arraste para posicionar e use o zoom' : p.profilePicture ? 'Ficou ótima' : 'Toque no círculo para enviar'), go: commit('photo') };
    case 'langs': return { ok: resume.languages.length > 0 && resume.languages.every(l=>LANG_LEVELS.includes(l.proficiency as typeof LANG_LEVELS[number])), sec: 'Não falo outro idioma', ...sub(resume.languages.length ? resume.languages.map(l => l.language).join(', ') : 'Toque para adicionar'), go: commit('langs') };
    case 'skills': return { ok: resume.skills.length > 0, sec: 'Pular', ...sub(resume.skills.length ? `${resume.skills.length} adicionadas` : 'Toque nas sugestões ou digite'), go: commit('skills') };
    case 'qr': {
      if(v.importSocials?.open)return {auto:true,...sub('')};
      const { view, platformId, editId, text } = v.qrEditor;
      const filled = view === 'form' && !!text.trim();
      const built = filled ? buildQrLinkUrl(platformId || '', text) : null;
      const full = !editId && getResumeQrEntries(resume).length >= MAX_QR_TOTAL;
      const label = filled ? editId ? 'Salvar link' : 'Adicionar ao currículo' : 'Pronto';
      return {
        ok: !filled || (!!built?.url && !full), label, sec: label, disabled: filled && (!built?.url || full),
        ...sub(`${getResumeQrEntries(resume).length} de ${MAX_QR_TOTAL} QR Codes no currículo`),
        go: v.finishQrLink,
      };
    }
    case 'summary': return { ok: resume.summary.trim().length >= 20, sec: 'Pular', ...(resume.summary && resume.summary.length < 20 ? sub('Escreva pelo menos 20 caracteres', WARN) : sub('Toque num exemplo ou escreva do seu jeito')), go: commit('summary') };
    case 'pay':
      if (v.checkoutDocument === 'privacy') return { ok: true, label: 'Voltar ao pagamento', ...sub('Saiba como seus dados são usados'), go: () => v.setCheckoutDocument(null) };
      if (v.terms) return { ok: true, label: 'Li e concordo', ...sub('Leia atentamente as condições de tratamento dos seus dados'), go: () => { v.setAgree(true); v.setTerms(false); } };
      return { ok: v.agree && emailValid, disabled:v.couponBusy||v.couponNeedsValidation, sec: 'Continuar', ...sub(v.couponBusy||v.couponNeedsValidation?'Confirmando seu cupom…':'Pague uma vez e baixe em todos os formatos'), go: () => { void v.startPix(); } };
    case 'pix': {
      if (v.pixState === 'confirmed') return { auto: true, sub: '', subColor: '#fff' };
      const ready = v.pixState === 'waiting' || v.pixState === 'checking';
      if (v.pixState === 'expired' || v.pixState === 'error') {
        return { ok: true, label: 'Gerar novo Pix', ...sub(v.pixState === 'expired' ? 'O código expirou' : 'Não foi possível gerar o Pix', ERR), go: () => { void v.startPix(); } };
      }
      return {
        ok: ready, sec: 'Gerando o QR Code…', busy: v.pixState === 'checking',
        label: v.pixState === 'checking' ? 'Confirmando pagamento…' : 'Já fiz o pagamento',
        ...sub(ready ? 'Escaneie ou copie o código no app do seu banco' : 'Gerando o QR Code…'),
        go: () => { if (ready && v.pixState !== 'checking') void v.checkPix(true); },
      };
    }
    case 'download': return { auto: true, ...sub('') };
    case 'googleLogin': return { auto: true, sub: '', subColor: MUTED };
    case 'ownerChange': return { auto: true, sub: '', subColor: MUTED };
    case 'rate': return {
      ok: v.rating > 0, sec: 'Agora não', label: 'Enviar avaliação',
      ...sub(v.rating ? ['Ruim', 'Pode melhorar', 'Bom', 'Muito bom', 'Excelente'][v.rating - 1] : 'Toque nas estrelas', v.rating ? '#0f1729' : MUTED),
      go: () => v.finishRate(v.rating > 0),
    };
    default: return { auto: true, sub: '', subColor: MUTED };
  }
}

/* ------------------------------------------------------------------ */
/* Peças visuais comuns                                                */
/* ------------------------------------------------------------------ */

const col = (gap: number): React.CSSProperties => ({ display: 'flex', flexDirection: 'column', gap });
const inputStyle = (h = 50, extra: React.CSSProperties = {}): React.CSSProperties => ({
  width: '100%', boxSizing: 'border-box', height: h, border: 'none', outline: 'none', background: '#f5f7fa', borderRadius: 999, padding: '0 20px', fontSize: 15, color: '#0f1729', ...extra,
});
const chip = (on: boolean): React.CSSProperties => ({
  flex: 'none', height: 34, border: 'none', borderRadius: 999, padding: '0 14px', fontSize: 12.5, fontWeight: 500,
  background: on ? BLUE : '#f2f4f7', color: on ? '#fff' : '#3b4558', cursor: 'pointer', whiteSpace: 'nowrap',
});
const pill = (primary: boolean): React.CSSProperties => ({
  height: 50, border: 'none', borderRadius: 999, background: primary ? BLUE : '#f2f4f7', color: primary ? '#fff' : '#0f1729', fontSize: 14.5, fontWeight: 500, cursor: 'pointer',
});

export function StepTitle({ title, meta }: { title: string; meta: Pick<StepMeta, 'sub' | 'subColor'> }) {
  return (
    <div className="vel-sticky-title" style={{ position: 'sticky', top: 20, zIndex: 3, display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'center', textAlign: 'center', paddingBottom: 4 }}>
      <div className="vel-title-scroll-blur" aria-hidden="true"><GradualBlur target="parent" position="top" height="100%" strength={2} divCount={5} curve="bezier" exponential={true} /></div>
      <span style={{ fontSize: 17, fontWeight: 400 }}>{title}</span>
      {meta.sub && <span style={{ fontSize: 13, color: meta.subColor }}>{meta.sub}</span>}
    </div>
  );
}

/** Rodapé de texto: o blur só entra quando o próprio campo tem rolagem vertical. */
function TextActions({ textareaRef, value, children }: { textareaRef: React.RefObject<HTMLTextAreaElement>; value: string; children: React.ReactNode }) {
  const [scrollable, setScrollable] = useState(false);
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const measure = () => setScrollable(textarea.scrollHeight > textarea.clientHeight + 1);
    const frame = requestAnimationFrame(measure);
    const observer = new ResizeObserver(measure);
    observer.observe(textarea);
    textarea.addEventListener('input', measure);
    return () => { cancelAnimationFrame(frame); observer.disconnect(); textarea.removeEventListener('input', measure); };
  }, [textareaRef, value]);
  return (
    <div className="vel-text-actions" data-scrollable={scrollable}>
      <div className="vel-text-actions-blur" aria-hidden="true"><GradualBlur target="parent" position="bottom" height="100%" strength={2} divCount={5} curve="bezier" exponential={true} /></div>
      {children}
    </div>
  );
}

const Chevron = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="#b4bccb" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none' }}><path d="M6 3.5l4.5 4.5L6 12.5" /></svg>
);

const Ico = ({ d, size = 22, sw = 1.5 }: { d: string | string[]; size?: number; sw?: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke={BLUE} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
    {(Array.isArray(d) ? d : [d]).map(x => <path key={x} d={x} />)}
  </svg>
);

export function OptionCard({ icon, title, subtitle, onClick, right, bg = '#f7f8fa', ring = 'none', minH = 68, disabled = false, ariaLabel }: {
  icon: React.ReactNode; title: string; subtitle: string; onClick: () => void; right?: React.ReactNode; bg?: string; ring?: string; minH?: number; disabled?: boolean;ariaLabel?:string;
}) {
  return (
    <button type="button" aria-label={ariaLabel} disabled={disabled} onClick={onClick} className="vel-hover-soft vel-press-sm" style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: minH, border: 'none', background: bg, boxShadow: ring, borderRadius: 20, padding: '10px 14px 10px 12px', cursor: disabled ? 'default' : 'pointer', textAlign: 'left', transition: 'background .2s, box-shadow .2s' }}>
      <span style={{ width: 44, height: 44, flex: 'none', borderRadius: 14, background: '#eaf2ff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{icon}</span>
      <span style={{ flex: 1, minWidth: 0, ...col(2) }}>
        <span style={{ fontSize: 14.5, fontWeight: 500, color: '#0f1729', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</span>
        <span style={{ fontSize: 12, lineHeight: 1.35, color: MUTED }}>{subtitle}</span>
      </span>
      {right ?? <Chevron />}
    </button>
  );
}

type ListOption = { value: string; label: string; hint?: string };

/**
 * Lista suspensa do Vel: cartão branco com opções em pílula. Estado e cidade usam esta mesma
 * peça. Quem abre a lista (campo ou botão) guarda o foco e comanda o realce (`active`); aqui só
 * se desenha, rola e escolhe. O preventDefault no mousedown impede que tocar numa opção tire o
 * foco de quem a abriu.
 */
export function OptionList({ id, options, active, selected, onActive, onPick, maxHeight, empty }: {
  id: string; options: ListOption[]; active: number; selected?: string;
  onActive: (i: number) => void; onPick: (value: string) => void; maxHeight?: number; empty?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const byPointer = useRef(false);

  // O teclado mantém a opção realçada à vista; o ponteiro não rola a lista debaixo de si.
  useEffect(() => {
    if (byPointer.current) { byPointer.current = false; return; }
    const el = box.current;
    const item = el?.children[active] as HTMLElement | undefined;
    if (!el || !item) return;
    const top = item.offsetTop - 4;
    const bottom = item.offsetTop + item.offsetHeight + 4;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (bottom > el.scrollTop + el.clientHeight) el.scrollTop = bottom - el.clientHeight;
  }, [active]);

  return (
    <div ref={box} id={id} role="listbox" style={{ position: 'relative', ...col(0), maxHeight, overflowY: 'auto', overscrollBehavior: 'contain', ...VEL_DROPDOWN_SURFACE }}>
      {!options.length && empty && <span style={{ padding: '12px 16px', fontSize: 13, color: MUTED }}>{empty}</span>}
      {options.map((o, i) => (
        <div
          key={o.value}
          id={`${id}-${i}`}
          role="option"
          aria-selected={o.value === selected}
          onMouseDown={e => e.preventDefault()}
          onMouseMove={() => { if (i !== active) { byPointer.current = true; onActive(i); } }}
          onClick={() => onPick(o.value)}
          style={{ flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 44, borderRadius: 999, padding: '0 16px', background: i === active ? '#f2f6fd' : 'transparent', cursor: 'pointer', fontSize: 14, color: o.value === selected ? BLUE : '#0f1729' }}
        >
          <span>{o.label}</span>
          {o.hint && <span style={{ fontSize: 11.5, color: MUTED }}>{o.hint}</span>}
        </div>
      ))}
    </div>
  );
}

const ICON_SPARK = ['M6.5 2.5l1.2 3.3 3.3 1.2-3.3 1.2-1.2 3.3-1.2-3.3L2 7l3.3-1.2z', 'M12.2 10.2v3M10.7 11.7h3'];
const ICON_DOC_PLUS = ['M9.5 2H5a1.2 1.2 0 00-1.2 1.2v9.6A1.2 1.2 0 005 14h6a1.2 1.2 0 001.2-1.2V4.7z', 'M9.5 2v2.7h2.7M8 7.5v3.5M6.25 9.25h3.5'];
const ICON_BOOK = ['M4 2.2h7.2a1 1 0 011 1v9.6a1 1 0 01-1 1H4z', 'M4 2.2v11.6M6.5 5.5h3.8M6.5 8h3.8'];
const ICON_CLIP = 'M12.5 7.2l-4.3 4.3a2.6 2.6 0 01-3.7-3.7l4.6-4.6a1.7 1.7 0 012.4 2.4L7.1 10.2a.9.9 0 01-1.2-1.2l3.9-3.9';

/* ------------------------------------------------------------------ */
/* Etapas                                                              */
/* ------------------------------------------------------------------ */

function StepStart({ v, meta }: { v: VelFlow; meta: StepMeta }) {
  return (
    <div style={col(14)}>
      <StepTitle title="Como quer começar?" meta={meta} />
      <div style={col(8)}>
        <OptionCard icon={<Ico d={ICON_SPARK} />} title="Importar com IA" subtitle="Envie um currículo em PDF, Word ou imagem" onClick={() => v.pickStart('ai')} />
        <OptionCard icon={<Ico d={ICON_DOC_PLUS} />} title="Começar do zero" subtitle="A Vel pergunta e você responde" onClick={() => v.pickStart('zero')} />
        <OptionCard icon={<Ico d={ICON_BOOK} />} title="Enviar carteira de trabalho" subtitle="PDF da Carteira de Trabalho Digital" onClick={() => v.pickStart('ctps')} />
      </div>
    </div>
  );
}

const kb = (n: number) => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1).replace('.', ',')} MB`);

function StepImport({ v, meta, kind }: { v: VelFlow; meta: StepMeta; kind: 'ai' | 'ct' }) {
  const ref = useRef<HTMLInputElement>(null);
  const file = v.importFile[kind];
  const err = v.importErr?.kind === kind;
  const card = (
    <OptionCard
      icon={<Ico d={ICON_CLIP} />}
      title={file ? file.name : kind === 'ai' ? 'Selecionar arquivo' : 'Selecionar PDF'}
      subtitle={file ? `${kb(file.size)} · toque para trocar` : kind === 'ai' ? 'PDF, Word ou imagem' : 'PDF exportado da Carteira de Trabalho Digital'}
      onClick={() => { if (!v.importState) ref.current?.click(); }}
      bg={file ? '#f5f9ff' : '#f7f8fa'}
      ring={err ? '0 0 0 2px #f1a9a0' : file ? `0 0 0 2px ${BLUE}` : 'none'}
      right={<span style={{ flex: 'none', height: 32, borderRadius: 999, background: '#fff', color: BLUE, padding: '0 12px', fontSize: 12.5, fontWeight: 500, display: 'flex', alignItems: 'center' }}>{file ? 'Trocar' : 'Escolher'}</span>}
    />
  );
  return (
    <div style={col(14)}>
      <input
        ref={ref}
        type="file"
        accept={kind === 'ai' ? '.pdf,.docx,.png,.jpg,.jpeg,.webp,image/*,application/pdf' : '.pdf,application/pdf'}
        style={{ display: 'none' }}
        onChange={e => { v.chooseImportFile(kind, e.target.files?.[0] || null); e.target.value = ''; }}
      />
      <StepTitle title={kind === 'ai' ? 'Importar com IA' : 'Enviar carteira de trabalho'} meta={meta} />
      {kind === 'ai' ? card : (
        <div style={col(8)}>
          {card}
          <OptionCard
            minH={56}
            icon={<Ico size={16} sw={1.8} d={['M8 2.2a5.8 5.8 0 100 11.6A5.8 5.8 0 008 2.2z', 'M6.4 6.3a1.7 1.7 0 113 .9c-.5.6-1.4.9-1.4 1.8M8 11.4h.01']} />}
            title="Como baixar o PDF?"
            subtitle="Veja o passo a passo no app"
            onClick={() => v.setFlow(f => ({ ...f, step: 'ctpsHelp', dir: 1 }))}
          />
        </div>
      )}
      {kind === 'ai' && <span style={{ fontSize: 12, color: MUTED, textAlign: 'center' }}>A IA lê o arquivo e preenche seus dados. Você confere tudo depois.</span>}
    </div>
  );
}

const CTPS_STEPS: Array<{ d: string | string[]; t: React.ReactNode }> = [
  { d: ['M6.1 1.8h3.8a1.6 1.6 0 011.6 1.6v9.2a1.6 1.6 0 01-1.6 1.6H6.1a1.6 1.6 0 01-1.6-1.6V3.4a1.6 1.6 0 011.6-1.6z', 'M7 12h2'], t: <>Abra o app <strong style={{ fontWeight: 600 }}>Carteira de Trabalho Digital</strong>.</> },
  { d: 'M8 10.5V3M5.2 5.8L8 3l2.8 2.8M3 10.5v1.8a1 1 0 001 1h8a1 1 0 001-1v-1.8', t: <>Toque em <strong style={{ fontWeight: 600 }}>Enviar Carteira de Trabalho Digital</strong>.</> },
  { d: 'M5.5 4.5h7M5.5 8h7M5.5 11.5h7M3 4.5h.01M3 8h.01M3 11.5h.01', t: 'Selecione os contratos de trabalho que deseja usar.' },
  { d: ['M9.5 2H5a1.2 1.2 0 00-1.2 1.2v9.6A1.2 1.2 0 005 14h6a1.2 1.2 0 001.2-1.2V4.7z', 'M9.5 2v2.7h2.7M6 8h4M6 10.5h4'], t: <>Toque no ícone de <strong style={{ fontWeight: 600 }}>PDF</strong> no canto inferior direito.</> },
  { d: 'M8 3v7.5M5.2 7.7L8 10.5l2.8-2.8M3 12.5h10', t: 'Salve o arquivo PDF no seu celular ou computador.' },
  { d: ICON_CLIP, t: 'Anexe o arquivo salvo aqui.' },
];

function StepCtpsHelp({ meta }: { meta: StepMeta }) {
  return (
    <div style={col(14)}>
      <StepTitle title="Como baixar o PDF?" meta={meta} />
      <div style={{ ...col(0), background: '#f7f8fa', borderRadius: 20, padding: '4px 14px', margin: '0 -4px' }}>
        {CTPS_STEPS.map((s, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 16, minHeight: 50, padding: '6px 0', borderTop: i ? '1px solid #eceff3' : 'none' }}>
            <span style={{ flex: 'none', display: 'flex' }}><Ico d={s.d} size={16} sw={1.8} /></span>
            <span style={{ fontSize: 13.5, lineHeight: 1.4, color: '#0f1729' }}>{s.t}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function StepName({ v, meta, onEnter }: { v: VelFlow; meta: StepMeta; onEnter: (e: React.KeyboardEvent) => void }) {
  return (
    <div style={col(14)}>
      <StepTitle title="Qual é o seu nome completo?" meta={meta} />
      <input className="vel-input" value={v.resume.personalInfo.name} maxLength={CHAR_LIMITS.name} onChange={e => v.setPersonal('name', fmtName(e.target.value))} onKeyDown={onEnter} placeholder="Ex.: maria da silva" autoComplete="name" style={inputStyle(52, { padding: '0 22px', fontSize: 16 })} />
    </div>
  );
}

const norm = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function StepRole({ v, meta }: { v: VelFlow; meta: StepMeta }) {
  const role = v.resume.personalInfo.jobTitle;
  const [q, setQ] = useState(role);
  const [cat, setCat] = useState('Todos');
  const all = useMemo(() => Object.entries(ROLES).flatMap(([c, l]) => l.map(name => ({ name, cat: c }))), []);
  const nq = norm(q.trim());
  const results = all.filter(r => (cat === 'Todos' || r.cat === cat) && (!nq || norm(r.name).includes(nq)));
  const hasCustom = !!nq && !all.some(r => norm(r.name) === nq);
  return (
    <div style={col(12)}>
      <StepTitle title="Qual cargo você busca?" meta={meta} />
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke={MUTED} strokeWidth="1.8" strokeLinecap="round" style={{ position: 'absolute', left: 18 }}><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5L14 14" /></svg>
        <input className="vel-input" value={q} maxLength={CHAR_LIMITS.jobTitle} onChange={e => setQ(e.target.value)} placeholder="Buscar cargo" style={inputStyle(48, { padding: '0 20px 0 44px' })} />
      </div>
      <div style={{ display: 'flex', gap: 6, overflowX: 'auto', margin: '0 -18px', padding: '2px 18px', WebkitMaskImage: 'linear-gradient(90deg,transparent 0,#000 18px,#000 calc(100% - 24px),transparent)', maskImage: 'linear-gradient(90deg,transparent 0,#000 18px,#000 calc(100% - 24px),transparent)' }}>
        {['Todos', ...Object.keys(ROLES)].map((label, i) => (
          <button key={label} onClick={() => setCat(label)} style={{ ...chip(cat === label), height: 32, animation: `vpop .5s ${i * 0.05}s cubic-bezier(.34,1.56,.64,1) both`, transition: 'background .25s, color .25s' }}>{label}</button>
        ))}
      </div>
      <div style={{ maxHeight: 168, overflowY: 'auto', margin: '0 -8px', WebkitMaskImage: 'linear-gradient(180deg,#000 calc(100% - 24px),transparent)', maskImage: 'linear-gradient(180deg,#000 calc(100% - 24px),transparent)' }}>
        {results.map(r => {
          const on = role === r.name;
          return (
            <button key={r.name} onClick={() => v.setPersonal('jobTitle', r.name)} className="vel-hover-soft" style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 44, border: 'none', background: on ? '#eff6ff' : 'transparent', borderRadius: 999, padding: '0 10px 0 16px', cursor: 'pointer', textAlign: 'left' }}>
              <span style={{ fontSize: 14, color: on ? BLUE : '#0f1729' }}>{r.name}</span>
              <span style={{ fontSize: 11.5, color: MUTED }}>{r.cat}</span>
            </button>
          );
        })}
        {hasCustom && (
          <button onClick={() => v.setPersonal('jobTitle', q.trim().charAt(0).toUpperCase() + q.trim().slice(1))} className="vel-hover-soft" style={{ width: '100%', display: 'flex', alignItems: 'center', minHeight: 44, border: 'none', background: 'transparent', borderRadius: 999, padding: '0 16px', cursor: 'pointer', textAlign: 'left' }}>
            <span style={{ fontSize: 14, color: BLUE }}>Usar “{q.trim()}”</span>
          </button>
        )}
      </div>
    </div>
  );
}

function StepBin({ v, meta }: { v: VelFlow; meta: StepMeta }) {
  const advance = useAutoAdvance();
  const opts = [
    { key: 'yes' as const, title: 'Já trabalhei', sub: 'Vou contar minhas experiências', icon: ClipboardCheck },
    { key: 'no' as const, title: 'Primeiro emprego', sub: 'Destaco estudos e habilidades', icon: UserRoundPlus },
  ];
  return (
    <div style={col(14)}>
      <StepTitle title="Você já trabalhou antes?" meta={meta} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        {opts.map(o => {
          const on = v.flow.bin === o.key;
          return (
            <button key={o.key} className="vel-press" onClick={() => { v.setBin(o.key); advance.schedule(() => v.commit('bin')); }} style={{ border: 'none', background: on ? '#f5f9ff' : '#f7f8fa', boxShadow: on ? `0 0 0 2px ${BLUE}` : 'none', borderRadius: 22, padding: '18px 14px', cursor: 'pointer', textAlign: 'left', ...col(14), minHeight: 136, transition: 'background .2s, box-shadow .2s' }}>
              <span style={{ width: 36, height: 36, borderRadius: '50%', background: on ? '#dbeafe' : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><o.icon size={20} strokeWidth={1.8} color={BLUE} aria-hidden="true" /></span>
              <span style={col(2)}>
                <span style={{ fontSize: 14.5, fontWeight: 500, color: '#0f1729' }}>{o.title}</span>
                <span style={{ fontSize: 12, color: '#5f6b7f', lineHeight: 1.4 }}>{o.sub}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Alça de arrastar + "x" com confirmação — o par de ações de todo card de lista. */
function RowActions({ handle, onRemove, removeTitle, removeMessage, tone = '#fff' }: {
  handle?: DragHandleProps; onRemove: () => void; removeTitle: string; removeMessage?: string; tone?: string;
}) {
  const confirm = useConfirm();
  const btn: React.CSSProperties = { width: 30, height: 30, flex: 'none', border: 'none', borderRadius: '50%', background: tone, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 };
  return (
    <span style={{ display: 'flex', gap: 6, flex: 'none' }}>
      {handle && <button type="button" {...handle} onClick={e => e.stopPropagation()} style={{ ...btn, ...handle.style }}><GripIcon /></button>}
      <button
        type="button"
        aria-label="Remover"
        onClick={async e => { e.stopPropagation(); if (await confirm({ title: removeTitle, message: removeMessage || 'Essa informação sai do seu currículo.' })) onRemove(); }}
        style={{ ...btn, cursor: 'pointer' }}
      >
        <svg width="9" height="9" viewBox="0 0 10 10" fill="none" stroke="#5f6b7f" strokeWidth="1.8" strokeLinecap="round"><path d="M2 2l6 6M8 2l-6 6" /></svg>
      </button>
    </span>
  );
}

/**
 * Experiências/formações já cadastradas: tocar escolhe qual editar, a alça (ou segurar o card
 * por 1,3 s) muda a ordem — que é a ordem do currículo — e o "x" exclui com confirmação.
 */
function ItemList({ entries, current, onPick, onRemove, onReorder, noun }: {
  entries: Array<{ id: string; label: string }>; current: number; onPick: (i: number) => void;
  onRemove: (i: number) => void; onReorder: (from: number, to: number) => void; noun: string;
}) {
  if (entries.length < 2) return null;
  return (
    <SortableList
      items={entries}
      getKey={e => e.id}
      onReorder={onReorder}
      gap={6}
      render={(entry, i, { handle }) => {
        const on = i === current;
        return (
          <div onClick={() => onPick(i)} style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 48, background: on ? '#f5f9ff' : '#f7f8fa', boxShadow: on ? `0 0 0 2px ${BLUE}` : 'none', borderRadius: 20, padding: '6px 6px 6px 16px', cursor: 'pointer', userSelect: 'none', WebkitUserSelect: 'none', transition: 'background .2s, box-shadow .2s' }}>
            <span style={{ flex: 1, minWidth: 0, fontSize: 13.5, fontWeight: 500, color: on ? BLUE : '#0f1729', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{entry.label || `${noun} ${i + 1}`}</span>
            <RowActions handle={handle} onRemove={() => onRemove(i)} removeTitle={`Excluir ${entry.label || `${noun.toLowerCase()} ${i + 1}`}?`} />
          </div>
        );
      }}
    />
  );
}

const linkBtn = (color = BLUE): React.CSSProperties => ({ height: 30, border: 'none', background: 'transparent', padding: '0 8px', fontSize: 12.5, fontWeight: 500, color, cursor: 'pointer' });

/**
 * Card fechado com o resumo do item; tocar expande ali mesmo com os campos para editar.
 * Padrão das listas da Vel (experiências e cursos): alça e "x" ficam no cabeçalho do card.
 */
function ExpandableCard({ title, subtitle, expanded, onToggle, handle, onRemove, removeTitle, children }: {
  title: string; subtitle: string; expanded: boolean; onToggle: () => void;
  handle?: DragHandleProps; onRemove: () => void; removeTitle: string; children: React.ReactNode;
}) {
  return (
    <div style={{ background: expanded ? '#fff' : '#f7f8fa', borderRadius: 20, boxShadow: expanded ? `0 0 0 2px ${BLUE}` : 'none', transition: 'background .2s, box-shadow .2s' }}>
      <div role="button" tabIndex={0} aria-expanded={expanded} onClick={onToggle} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle(); } }} style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 56, padding: '8px 8px 8px 16px', cursor: 'pointer', userSelect: 'none', WebkitUserSelect: 'none' }}>
        <span style={{ flex: 1, minWidth: 0, ...col(2) }}>
          <span style={{ fontSize: 14.5, fontWeight: 500, color: '#0f1729', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</span>
          <span style={{ fontSize: 12, color: MUTED, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{subtitle}</span>
        </span>
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="#8a94a6" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none', transform: expanded ? 'rotate(180deg)' : 'none', transition: 'transform .25s' }} aria-hidden="true"><path d="M4 6l4 4 4-4" /></svg>
        <RowActions handle={handle} onRemove={onRemove} removeTitle={removeTitle} tone={expanded ? '#f2f4f7' : '#fff'} />
      </div>
      {expanded && <div style={{ ...col(10), padding: '0 12px 12px', animation: 'vin .25s ease both' }}>{children}</div>}
    </div>
  );
}

/** Abre o card do item novo quando a lista cresce; o resto segue o toque da pessoa. */
function useExpanded(ids: string[], initial: string | null) {
  const [openId, setOpenId] = useState<string | null>(initial);
  const count = useRef(ids.length);
  useEffect(() => {
    if (ids.length > count.current) setOpenId(ids[ids.length - 1]);
    count.current = ids.length;
  }, [ids]);
  return [openId, setOpenId] as const;
}

const periodText = (exp: { startDate: string; endDate: string }) => (exp.startDate && /^atual$/i.test(exp.endDate.trim())
  ? `${exp.startDate} até hoje`
  : [exp.startDate, exp.endDate].filter(Boolean).join(' a '));

/** Campos de uma experiência (dentro do card aberto), com o "Escrever/Melhorar com IA". */
function ExperienceFields({ v, exp, onEnter, onPeriod }: { v: VelFlow; exp: Experience; onEnter: (e: React.KeyboardEvent) => void; onPeriod: () => void }) {
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState<string | null>(null);
  const descRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const ta = descRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 244)}px`;
  }, [exp.description]);

  const hasContext = !!(exp.jobTitle.trim() || exp.company.trim());
  const writeWithAi = async () => {
    if (busy || !hasContext) return;
    setBusy(true);
    setFail(null);
    try {
      const { enhanceText } = await import('../../services/aiTextService');
      const context = { jobTitle: exp.jobTitle, company: exp.company, startDate: exp.startDate, endDate: exp.endDate };
      const text = exp.description.trim()
        ? await enhanceText({ task: 'experience_description', text: exp.description, context })
        : await enhanceText({ task: 'generate_experience_description', text: '', context });
      v.updateExperience(exp.id, { description: noDashes(text).slice(0, CHAR_LIMITS.expDescription) });
    } catch (error) {
      setFail(isAiSessionBlockedError(error) ? error.message : 'Não consegui escrever agora. Tente de novo em instantes.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <input className="vel-input" value={exp.jobTitle} maxLength={CHAR_LIMITS.expJobTitle} onChange={e => v.updateExperience(exp.id, { jobTitle: e.target.value })} onKeyDown={onEnter} placeholder="Cargo" style={inputStyle(48)} />
      <input className="vel-input" value={exp.company} maxLength={CHAR_LIMITS.expCompany} onChange={e => v.updateExperience(exp.id, { company: e.target.value })} onKeyDown={onEnter} placeholder="Empresa" style={inputStyle(48)} />
      <input className="vel-input" value={exp.location} maxLength={CHAR_LIMITS.expLocation} onChange={e => v.updateExperience(exp.id, { location: e.target.value })} placeholder="Cidade (opcional)" style={inputStyle(48)} />
      <button onClick={onPeriod} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, height: 48, border: 'none', borderRadius: 999, background: '#f5f7fa', padding: '0 8px 0 20px', cursor: 'pointer', textAlign: 'left' }}>
        <span style={{ fontSize: 14, color: exp.startDate ? '#0f1729' : MUTED }}>{periodText(exp) || 'Período'}</span>
        <span style={{ height: 34, borderRadius: 999, background: '#fff', color: BLUE, padding: '0 12px', fontSize: 12.5, fontWeight: 500, display: 'flex', alignItems: 'center' }}>{exp.startDate ? 'Alterar' : 'Escolher'}</span>
      </button>
      <div className="vel-text-editor" style={{ position: 'relative', background: '#f5f7fa', borderRadius: 22, ...col(0) }}>
        <textarea ref={descRef} value={exp.description} maxLength={CHAR_LIMITS.expDescription} onChange={e => v.updateExperience(exp.id, { description: e.target.value })} placeholder="O que você fazia lá? (opcional)" style={{ width: '100%', minHeight: 116, maxHeight: 244, overflowY: 'auto', border: 'none', outline: 'none', background: 'transparent', padding: '14px 18px 52px', fontSize: 14, lineHeight: 1.5, color: '#0f1729', resize: 'none', boxSizing: 'border-box', display: 'block', opacity: busy ? 0.4 : 1 }} />
        <TextActions textareaRef={descRef} value={exp.description}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <VoiceInput size={32} label="Ditar a descrição" value={exp.description} maxLength={CHAR_LIMITS.expDescription} textareaRef={descRef} onChange={text => v.updateExperience(exp.id, { description: text })} />
            <span style={{ fontSize: 11.5, color: fail ? ERR : MUTED }}>{fail || `${exp.description.length}/${CHAR_LIMITS.expDescription}`}</span>
          </span>
          <button onClick={writeWithAi} style={{ height: 32, border: 'none', borderRadius: 999, padding: '0 12px 0 10px', fontSize: 12.5, fontWeight: 500, background: '#fff', color: BLUE, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6, opacity: hasContext ? 1 : 0.4 }}>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke={BLUE} strokeWidth="1.8" strokeLinejoin="round"><path d="M8 2.5l1.4 4.1 4.1 1.4-4.1 1.4L8 13.5l-1.4-4.1L2.5 8l4.1-1.4z" /></svg>
            {busy ? 'Escrevendo…' : exp.description.trim() ? 'Melhorar com IA' : 'Escrever com IA'}
          </button>
        </TextActions>
      </div>
    </>
  );
}

/**
 * Experiências (até MAX_PROFESSIONAL_EXPERIENCES): cada uma é um card com cargo, empresa e
 * período; tocar abre os campos dela. A ordem dos cards é a ordem do currículo.
 */
function StepExp({ v, meta, onEnter }: { v: VelFlow; meta: StepMeta; onEnter: (e: React.KeyboardEvent) => void }) {
  const list = v.resume.experiences;
  const idx = Math.min(v.flow.expIdx || 0, Math.max(0, list.length - 1));
  const ids = useMemo(() => list.map(e => e.id), [list]);
  const [openId, setOpenId] = useExpanded(ids, list[idx]?.id ?? null);
  const current = list[idx];
  const canAdd = !list.length || (list.length < MAX_PROFESSIONAL_EXPERIENCES && !!(current?.jobTitle.trim() || current?.company.trim()));
  const empty = !list.some(exp => [exp.jobTitle, exp.company, exp.location, exp.startDate, exp.endDate, exp.description].some(value => value.trim()));

  return (
    <div style={col(12)}>
      <StepTitle title={list.length > 1 ? 'Suas experiências' : 'Experiência mais recente'} meta={meta} />
      {list.length > 1 && <span style={{ fontSize: 12, color: MUTED, textAlign: 'center', marginTop: -6 }}>A mais recente primeiro · segure um card para mudar a ordem</span>}
      <SortableList
        items={list}
        getKey={e => e.id}
        onReorder={v.reorderExperiences}
        render={(exp, i, { handle }) => (
          <ExpandableCard
            title={exp.jobTitle || `Experiência ${i + 1}`}
            subtitle={[exp.company, periodText(exp)].filter(Boolean).join(' · ') || 'Toque para preencher'}
            expanded={openId === exp.id}
            onToggle={() => {
              if (openId === exp.id) { setOpenId(null); return; }
              v.selectExperience(i);
              setOpenId(exp.id);
            }}
            handle={list.length > 1 ? handle : undefined}
            onRemove={() => v.removeExperience(i)}
            removeTitle={`Excluir ${[exp.jobTitle, exp.company].filter(Boolean).join(' · ') || 'esta experiência'}?`}
          >
            <ExperienceFields v={v} exp={exp} onEnter={onEnter} onPeriod={() => { v.selectExperience(i); v.setFlow(f => ({ ...f, step: 'period', returnStep: 'exp', dir: 1 })); }} />
          </ExpandableCard>
        )}
      />
      {canAdd && <button onClick={v.addExperience} style={{ ...linkBtn(), alignSelf: 'flex-start' }}>{list.length ? '+ Outra experiência' : '+ Adicionar experiência'}</button>}
      {empty && (
        <OptionCard
          icon={<Ico d={ICON_BOOK} />}
          title="Importar da carteira de trabalho"
          subtitle="Use o PDF da Carteira de Trabalho Digital"
          onClick={() => v.setFlow(f => ({ ...f, step: 'ctps', returnStep: 'exp', open: true, list: false, dir: 1 }))}
        />
      )}
    </div>
  );
}

function StepPeriod({ v, meta }: { v: VelFlow; meta: StepMeta }) {
  const per = v.flow.period;
  const NOW = nowMonth();
  const [viewYear, setViewYear] = useState(per.start.y);
  const tab = v.periodTab;
  const gridOff = tab === 'end' && per.current;
  const a = per.start.y * 12 + per.start.m;
  const b = per.current ? NOW.y * 12 + NOW.m : per.end.y * 12 + per.end.m;
  const navBtn: React.CSSProperties = { width: 38, height: 38, border: 'none', borderRadius: '50%', background: '#f2f4f7', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' };
  return (
    <div style={col(12)}>
      <StepTitle title={v.resume.experiences.length > 1 ? `Período em ${v.resume.experiences[v.flow.expIdx || 0]?.company || 'esta experiência'}` : 'Em que período?'} meta={meta} />
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <button aria-label="Ano anterior" onClick={() => setViewYear(y => y - 1)} style={navBtn}><svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="#0f1729" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M8.5 3L4.5 7l4 4" /></svg></button>
        <span style={{ fontSize: 16, fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>{viewYear}</span>
        <button aria-label="Próximo ano" onClick={() => setViewYear(y => Math.min(NOW.y, y + 1))} style={{ ...navBtn, opacity: viewYear >= NOW.y ? 0.35 : 1 }}><svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="#0f1729" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5.5 3l4 4-4 4" /></svg></button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', rowGap: 4, opacity: gridOff ? 0.35 : 1, pointerEvents: gridOff ? 'none' : 'auto' }}>
        {MONTHS.map((label, mi) => {
          const val = viewYear * 12 + mi;
          const future = val > NOW.y * 12 + NOW.m;
          const isA = val === a;
          const isB = !per.current && val === b && tab === 'start';
          const inR = (val > a && val < b) || (per.current && val === b && val > a);
          const on = isA || isB;
          const c = mi % 4;
          const band = inR || (on && b > a) ? '#eff6ff' : 'transparent';
          const bandR = isA && b > a ? '999px 0 0 999px' : isB ? '0 999px 999px 0' : c === 0 ? '999px 0 0 999px' : c === 3 ? '0 999px 999px 0' : '0';
          const pick = () => {
            if (future) return;
            if (per.current || tab === 'start') {
              const st = { m: mi, y: viewYear };
              v.setPeriod({ ...per, start: st, end: per.end.y * 12 + per.end.m < val ? st : per.end });
              v.setPeriodTab(per.current ? 'start' : 'end');
              return;
            }
            if (val < a) { v.setPeriod({ ...per, start: { m: mi, y: viewYear } }); return; }
            v.setPeriod({ ...per, end: { m: mi, y: viewYear } });
            v.setPeriodTab('start');
          };
          return (
            <div key={label} style={{ background: band, borderRadius: bandR, transition: 'background .25s' }}>
              <button onClick={pick} style={{ width: '100%', height: 38, border: 'none', borderRadius: 999, fontSize: 13, fontWeight: 500, background: on ? BLUE : 'transparent', color: on ? '#fff' : future ? '#c4cad4' : inR ? BLUE : '#0f1729', cursor: future ? 'default' : 'pointer', transition: 'background .2s, color .2s' }}>{label}</button>
            </div>
          );
        })}
      </div>
      <button onClick={() => { v.setPeriod({ ...per, current: !per.current }); v.setPeriodTab('start'); }} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, border: 'none', background: '#f7f8fa', borderRadius: 999, padding: '8px 8px 8px 18px', cursor: 'pointer', textAlign: 'left' }}>
        <span style={{ fontSize: 13.5, color: '#0f1729' }}>Trabalho aqui atualmente</span>
        <span style={{ width: 46, height: 28, borderRadius: 999, background: per.current ? BLUE : '#d5dae2', position: 'relative', flex: 'none', transition: 'background .25s' }}>
          <span style={{ position: 'absolute', top: 3, left: 3, width: 22, height: 22, borderRadius: '50%', background: '#fff', transform: per.current ? 'translateX(18px)' : 'none', transition: 'transform .3s cubic-bezier(.32,.72,0,1)' }} />
        </span>
      </button>
    </div>
  );
}

/** Campos de formação dentro do card aberto, seguindo o padrão de experiências. */
function EducationFields({ v, edu }: { v: VelFlow; edu: Education }) {
  const [editingYear, setEditingYear] = useState(false);
  const studying = edu.endDate === 'Atualmente';
  const patch = (change: Partial<Education>) => v.patchResume(r => ({ ...r, education: r.education.map(item => item.id === edu.id ? { ...item, ...change } : item) }),Object.keys(change).map(k=>['education',`@${edu.id}`,k]));
  return (
    <>
      <input className="vel-input" value={edu.degree} maxLength={CHAR_LIMITS.eduDegree} onChange={e => patch({ degree: e.target.value })} placeholder="Formação" aria-label="Formação" style={inputStyle(48)} />
      <input className="vel-input" value={edu.institution} maxLength={CHAR_LIMITS.eduInstitution} onChange={e => patch({ institution: e.target.value })} placeholder="Escola ou instituição (opcional)" aria-label="Escola ou instituição" style={inputStyle(48)} />
      <button onClick={() => setEditingYear(open => !open)} aria-expanded={editingYear} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, height: 48, border: 'none', borderRadius: 999, background: '#f5f7fa', padding: '0 8px 0 20px', cursor: 'pointer', textAlign: 'left' }}>
        <span style={{ fontSize: 14, color: edu.endDate ? '#0f1729' : MUTED }}>{studying ? 'Cursando' : edu.endDate ? `Conclusão: ${edu.endDate}` : 'Ano de conclusão (opcional)'}</span>
        <span style={{ height: 34, borderRadius: 999, background: '#fff', color: BLUE, padding: '0 12px', fontSize: 12.5, fontWeight: 500, display: 'flex', alignItems: 'center' }}>{editingYear ? 'Pronto' : edu.endDate ? 'Alterar' : 'Escolher'}</span>
      </button>
      {editingYear && (
        <div style={{ ...col(8), animation: 'vin .25s ease both' }}>
          {!studying && <input className="vel-input" type="tel" inputMode="numeric" maxLength={4} value={edu.endDate} onChange={e => patch({ endDate: e.target.value.replace(/\D/g, '').slice(0, 4) })} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); setEditingYear(false); } }} placeholder="Ano de conclusão" aria-label="Ano de conclusão" style={inputStyle(48)} />}
          <Toggle label="Estou cursando" on={studying} onChange={on => patch({ endDate: on ? 'Atualmente' : '' })} />
        </div>
      )}
    </>
  );
}

/** Cada formação reúne nível, instituição e conclusão num card expansível. */
function StepEdu({ v, meta }: { v: VelFlow; meta: StepMeta }) {
  const all = v.resume.education;
  const isBlank = (edu: Education) => ![edu.degree, edu.institution, edu.startDate, edu.endDate].some(value => value.trim());
  const list = all.filter(edu => !isBlank(edu));
  const current = all[v.flow.eduIdx || 0];
  const ids = useMemo(() => list.map(edu => edu.id), [list]);
  const [openId, setOpenId] = useExpanded(ids, current?.id ?? null);
  const showSuggestions = !list.some(edu => edu.id === openId);
  const choose = (degree: string) => {
    const blankIdx = all.findIndex(isBlank);
    const idx = blankIdx >= 0 ? blankIdx : all.length;
    const edu = blankIdx >= 0 ? { ...all[blankIdx], degree } : { id: createId(), degree, institution: '', startDate: '', endDate: '' };
    v.patchResume(r => ({ ...r, education: blankIdx >= 0 ? r.education.map(item => item.id === edu.id ? edu : item) : [...r.education, edu] }));
    v.setFlow(f => ({ ...f, eduIdx: idx }));
    setOpenId(edu.id);
  };
  return (
    <div style={col(12)}>
      <StepTitle title={list.length > 1 ? 'Suas formações' : 'Sua formação'} meta={meta} />
      <div className="vel-education-suggestions" data-visible={showSuggestions} aria-hidden={!showSuggestions}>
        <div className="vel-education-suggestions-inner">
          <div role="group" aria-label="Escolha uma formação para adicionar" style={col(6)}>
            {EDU_OPTIONS.map(label => <button key={label} type="button" disabled={!showSuggestions} onClick={() => choose(label)} style={{ height: 44, border: 'none', borderRadius: 999, padding: '0 18px', fontSize: 14, fontWeight: 500, background: '#f7f8fa', color: '#0f1729', cursor: 'pointer', textAlign: 'left' }}>{label}</button>)}
          </div>
        </div>
      </div>
      {list.length > 1 && <span style={{ fontSize: 12, color: MUTED, textAlign: 'center', marginTop: -6 }}>A mais recente primeiro · segure um card para mudar a ordem</span>}
      <SortableList
        items={list}
        getKey={edu => edu.id}
        onReorder={(from, to) => v.reorderEducation(all.findIndex(edu => edu.id === list[from].id), all.findIndex(edu => edu.id === list[to].id))}
        render={(edu, i, { handle }) => (
          <ExpandableCard
            title={edu.degree || `Formação ${i + 1}`}
            subtitle={[edu.institution, edu.endDate === 'Atualmente' ? 'Cursando' : edu.endDate].filter(Boolean).join(' · ') || 'Toque para preencher'}
            expanded={openId === edu.id}
            onToggle={() => {
              if (openId === edu.id) { setOpenId(null); return; }
              v.selectEducation(all.findIndex(item => item.id === edu.id));
              setOpenId(edu.id);
            }}
            handle={list.length > 1 ? handle : undefined}
            onRemove={() => v.removeEducation(all.findIndex(item => item.id === edu.id))}
            removeTitle={`Excluir ${edu.degree || 'esta formação'}?`}
          >
            <EducationFields v={v} edu={edu} />
          </ExpandableCard>
        )}
      />
      {!showSuggestions && <button onClick={() => setOpenId(null)} style={{ ...linkBtn(), alignSelf: 'flex-start' }}>+ Outra formação</button>}
    </div>
  );
}

/** Cursos complementares — etapa do formulário de produção que o protótipo não tinha. */
function StepCourses({ v, meta }: { v: VelFlow; meta: StepMeta }) {
  const courses = v.resume.courses;
  const [name, setName] = useState('');
  const setCourses = (fn: (c: typeof courses) => typeof courses) => v.patchResume(r => ({ ...r, courses: fn(r.courses) }));
  const add = (label: string) => {
    const t = label.trim().slice(0, CHAR_LIMITS.courseName);
    if (!t || courses.some(c => c.name.toLowerCase() === t.toLowerCase())) return;
    setCourses(list => [...list, { id: createId(), name: t, institution: '', completionDate: '' }]);
    setName('');
  };
  const ids = useMemo(() => courses.map(c => c.id), [courses]);
  // Vindo de um toque no curso, na prévia, abre já expandido (o foco é lido só na montagem do card).
  const [openId, setOpenId] = useExpanded(ids, v.focus?.step === 'courses' ? v.focus.id ?? null : null);
  const patch = (id: string, change: Partial<(typeof courses)[number]>) => v.patchResume(r=>({...r,courses:r.courses.map(x=>x.id===id?{...x,...change}:x)}),Object.keys(change).map(k=>['courses',`@${id}`,k]));
  return (
    <div style={col(12)}>
      <StepTitle title="Fez algum curso?" meta={meta} />
      <SortableList
        items={courses}
        getKey={c => c.id}
        onReorder={(from, to) => setCourses(list => moveItem(list, from, to))}
        render={(c, _i, { handle }) => (
          <ExpandableCard
            title={c.name || 'Curso sem nome'}
            subtitle={[c.institution, c.completionDate].filter(Boolean).join(' · ') || 'Toque para incluir instituição e ano'}
            expanded={openId === c.id}
            onToggle={() => setOpenId(openId === c.id ? null : c.id)}
            handle={courses.length > 1 ? handle : undefined}
            onRemove={() => setCourses(list => list.filter(x => x.id !== c.id))}
            removeTitle={`Excluir o curso ${c.name}?`}
          >
            <input className="vel-input" value={c.name} maxLength={CHAR_LIMITS.courseName} onChange={e => patch(c.id, { name: e.target.value })} placeholder="Nome do curso" style={inputStyle(48)} />
            <input className="vel-input" value={c.institution} maxLength={CHAR_LIMITS.courseInstitution} onChange={e => patch(c.id, { institution: e.target.value })} placeholder="Instituição (opcional)" style={inputStyle(48)} />
            <input className="vel-input" type="tel" inputMode="numeric" value={c.completionDate} onChange={e => patch(c.id, { completionDate: e.target.value.replace(/\D/g, '').slice(0, 4) })} placeholder="Ano de conclusão (opcional)" style={inputStyle(48)} />
          </ExpandableCard>
        )}
      />
      <div style={{ display: 'flex', gap: 8, background: '#f5f7fa', borderRadius: 999, padding: '4px 4px 4px 18px', alignItems: 'center' }}>
        <input value={name} maxLength={CHAR_LIMITS.courseName} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add(name); }} placeholder="Nome do curso" style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', background: 'transparent', fontSize: 14, color: '#0f1729' }} />
        <button onClick={() => add(name)} style={{ height: 38, border: 'none', borderRadius: 999, background: '#fff', color: '#0f1729', padding: '0 16px', fontSize: 13, fontWeight: 500, cursor: 'pointer' }}>Adicionar</button>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {COURSE_SUGGESTIONS.filter(x => !courses.some(c => c.name === x)).map((label, i) => (
          <button key={label} onClick={() => add(label)} style={{ ...chip(false), animation: `vpop .45s ${i * 0.04}s cubic-bezier(.34,1.56,.64,1) both` }}>+ {label}</button>
        ))}
      </div>
    </div>
  );
}

/*
 * Dados pessoais do formulário de produção, um card para cada (endereço, idade, estado civil,
 * CNH). O motor imprime no topo do currículo ("32 anos", "CNH: B"); "Não possuo" fica fora.
 */

const STATE_OPTIONS: ListOption[] = STATES.map(([uf, name]) => ({ value: uf, label: name, hint: uf }));

/** Cidade e bairro cabem juntos no limite do endereço: "bairro, cidade - UF". */
const CITY_MAX = 40;
const DISTRICT_MAX = CHAR_LIMITS.address - CITY_MAX - 7;

/** Municípios do IBGE por estado (public/vel/municipios, gerado por scripts/gen-municipios.ts). */
const citiesCache = new Map<string, Promise<string[]>>();
function loadCities(uf: string): Promise<string[]> {
  let p = citiesCache.get(uf);
  if (!p) {
    p = fetch(`/vel/municipios/${uf}.json`).then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))));
    p.catch(() => citiesCache.delete(uf));
    citiesCache.set(uf, p);
  }
  return p;
}

function StepAddress({ v, meta, onEnter }: { v: VelFlow; meta: StepMeta; onEnter: (e: React.KeyboardEvent) => void }) {
  const address = v.resume.personalInfo.address;
  const [parts, setParts] = useState(() => splitAddress(address));
  // Este card fica montado (recolhido) enquanto a pessoa conversa com a Vel, e a Vel pode mudar o
  // endereço por fora. Se o endereço não é o que o card gravou por último, recomeça dele.
  const [seen, setSeen] = useState(address);
  if (address !== seen) { setSeen(address); setParts(splitAddress(address)); }

  const [loaded, setLoaded] = useState<{ uf: string; list: string[] } | null>(null);
  const [open, setOpen] = useState<'uf' | 'city' | null>(null);
  const [hi, setHi] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const cityRef = useRef<HTMLInputElement>(null);
  const districtRef = useRef<HTMLInputElement>(null);
  const typed = useRef({ text: '', at: 0 });

  const uf = parts.uf;
  const cities = loaded?.uf === uf ? loaded.list : null;
  useEffect(() => {
    if (!uf) return;
    let alive = true;
    loadCities(uf).then(list => { if (alive) setLoaded({ uf, list }); }, () => { if (alive) setLoaded({ uf, list: [] }); });
    return () => { alive = false; };
  }, [uf]);

  // Tocar fora de estado/cidade fecha a lista. Não dá para fechar ao perder o foco: o botão do
  // estado nem sempre o recebe (Safari) e, com a lista em fluxo, fechá-la no mousedown move os
  // campos antes do clique, que se perde.
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!boxRef.current?.contains(e.target as Node)) setOpen(null); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  const index = useMemo(() => (cities || []).map(c => [c, normCity(c)] as const), [cities]);
  const nq = normCity(parts.city);
  const matches = useMemo(() => {
    if (!nq) return [];
    const starts: string[] = [];
    const contains: string[] = [];
    for (const [c, n] of index) {
      if (n.startsWith(nq)) starts.push(c);
      else if (n.includes(nq)) contains.push(c);
    }
    return [...starts, ...contains].slice(0, 6);
  }, [index, nq]);
  const cityOptions = useMemo(() => matches.map(c => ({ value: c, label: c, hint: uf })), [matches, uf]);
  // Só some a sugestão quando o texto já é o nome certo: "sao paulo" ainda precisa virar "São Paulo".
  const exact = matches.length === 1 && matches[0] === parts.city.trim();
  const showCities = open === 'city' && !!nq && !exact && (!uf || matches.length > 0);

  /** O nome certo da cidade ("São Paulo") quando o texto bate com uma só, sem acento nem caixa. */
  const canonicalCity = (text: string) => {
    const n = normCity(text);
    const hit = n ? index.filter(([, x]) => x === n) : [];
    return hit.length === 1 ? hit[0][0] : text.trim();
  };

  // O currículo sempre recebe o nome certo da cidade; o campo só é corrigido ao sair dele, para
  // não mexer no texto enquanto a pessoa digita.
  const update = (patch: Partial<typeof parts>) => {
    const next = { ...parts, ...patch };
    const out = joinAddress({ ...next, city: canonicalCity(next.city) });
    setParts(next);
    setSeen(out);
    v.setPersonal('address', out);
  };

  const openUf = () => { setHi(Math.max(0, UFS.indexOf(uf))); setOpen('uf'); };
  // Trocar de um estado para outro limpa a cidade (ela era do estado anterior); escolher o
  // primeiro estado depois de digitar a cidade mantém o que foi digitado.
  const pickUf = (next: string) => { update(uf && uf !== next ? { uf: next, city: '' } : { uf: next }); setOpen(null); cityRef.current?.focus(); };
  const pickCity = (city: string) => { update({ city }); setOpen(null); districtRef.current?.focus(); };

  // Digitar com o botão do estado em foco salta até ele: "m" → Maranhão, "mg" → Minas Gerais.
  const typeAhead = (key: string) => {
    const now = Date.now();
    const text = (now - typed.current.at > 700 ? '' : typed.current.text) + normText(key);
    typed.current = { text, at: now };
    let i = STATES.findIndex(([, name]) => normText(name).startsWith(text));
    if (i < 0) i = STATES.findIndex(([sigla]) => sigla.toLowerCase().startsWith(text));
    if (i >= 0) { setHi(i); setOpen('uf'); }
  };

  const onUfKey = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    const isOpen = open === 'uf';
    if (k === 'Tab') setOpen(null);
    else if (/^[a-zà-ÿ]$/i.test(k)) typeAhead(k);
    else if (k === 'ArrowDown' || k === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) openUf();
      else setHi(i => (i + (k === 'ArrowDown' ? 1 : STATES.length - 1)) % STATES.length);
    } else if (isOpen && (k === 'Home' || k === 'End')) {
      e.preventDefault();
      setHi(k === 'Home' ? 0 : STATES.length - 1);
    } else if (isOpen && (k === 'Enter' || k === ' ')) {
      e.preventDefault();
      pickUf(STATES[hi][0]);
    } else if (isOpen && k === 'Escape') {
      e.preventDefault();
      setOpen(null);
    }
  };

  const onCityKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Tab') { setOpen(null); return; }
    if (showCities && e.key === 'Escape') { e.preventDefault(); setOpen(null); return; }
    if (showCities && matches.length) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setHi(i => (i + 1) % matches.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setHi(i => (i + matches.length - 1) % matches.length); return; }
      if (e.key === 'Enter') { e.preventDefault(); pickCity(matches[hi] ?? matches[0]); return; }
    }
    if (e.key === 'Enter') { e.preventDefault(); districtRef.current?.focus(); }
  };

  const field = inputStyle(52, { padding: '0 22px', fontSize: 16 });
  const ufOpen = open === 'uf';
  return (
    <div style={col(10)}>
      <StepTitle title="Onde você mora?" meta={meta} />
      <div ref={boxRef} style={col(10)}>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className="vel-input"
            role="combobox"
            aria-label="Estado"
            aria-haspopup="listbox"
            aria-expanded={ufOpen}
            aria-controls="vel-uf-list"
            aria-activedescendant={ufOpen ? `vel-uf-list-${hi}` : undefined}
            onClick={() => (ufOpen ? setOpen(null) : openUf())}
            onKeyDown={onUfKey}
            style={{ ...field, flex: 'none', width: 96, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 16px 0 22px', cursor: 'pointer', textAlign: 'left', color: uf ? '#0f1729' : '#9ca3af', ...(ufOpen ? { background: '#fff', boxShadow: `inset 0 0 0 2px ${BLUE}` } : null) }}
          >
            <span>{uf || 'UF'}</span>
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke={MUTED} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none', transform: ufOpen ? 'rotate(180deg)' : 'none', transition: 'transform .2s' }}><path d="M3.5 6l4.5 4.5L12.5 6" /></svg>
          </button>
          <input
            ref={cityRef}
            className="vel-input"
            role="combobox"
            aria-expanded={showCities}
            aria-autocomplete="list"
            aria-controls="vel-city-list"
            aria-activedescendant={showCities && matches.length ? `vel-city-list-${hi}` : undefined}
            value={parts.city}
            maxLength={CITY_MAX}
            // Cidade não leva vírgula: ela separaria bairro e cidade quando o endereço fosse lido de volta.
            onChange={e => { update({ city: e.target.value.replace(/,/g, '') }); setOpen('city'); setHi(0); }}
            onFocus={() => { setOpen('city'); setHi(0); }}
            // Ao sair, o campo e o currículo passam para o nome certo ("sao paulo" → "São Paulo"), mesmo que a lista só tenha carregado depois da digitação.
            onBlur={() => { const c = canonicalCity(parts.city); if (c !== parts.city) update({ city: c }); }}
            onKeyDown={onCityKey}
            placeholder="Cidade"
            autoComplete="off"
            style={{ ...field, flex: 1, minWidth: 0 }}
          />
        </div>
        {ufOpen && <OptionList id="vel-uf-list" options={STATE_OPTIONS} active={hi} selected={uf} onActive={setHi} onPick={pickUf} maxHeight={246} />}
        {showCities && <OptionList id="vel-city-list" options={cityOptions} active={hi} onActive={setHi} onPick={pickCity} empty="Escolha o estado (UF) para ver as cidades" />}
      </div>
      <input ref={districtRef} className="vel-input" value={parts.district} maxLength={DISTRICT_MAX} onChange={e => update({ district: e.target.value })} onKeyDown={onEnter} placeholder="Bairro" autoComplete="address-level3" style={field} />
    </div>
  );
}

/** Quanto o dedo percorre por ano: pouco o bastante para parar na idade certa sem pressa. */
const AGE_STEP_PX = 18;
/** Abaixo disso o gesto é um toque (para digitar), não um arrasto. */
const AGE_SLOP_PX = 8;

const AgeChevron = ({ up }: { up: boolean }) => (
  <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="#c5ccd8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ position: 'absolute', left: '50%', marginLeft: -6, [up ? 'top' : 'bottom']: 5, pointerEvents: 'none' }}>
    <path d={up ? 'M3.5 10l4.5-4.5L12.5 10' : 'M3.5 6l4.5 4.5L12.5 6'} />
  </svg>
);

/**
 * Idade: o 20 aparece em cinza como ponto de partida e só vira a idade da pessoa quando ela toca,
 * desliza ou digita (quem toca em Pular não fica com 20 anos no currículo sem querer). Deslizar
 * para cima soma, para baixo subtrai, um ano a cada AGE_STEP_PX; setas do teclado fazem o mesmo.
 * O campo continua sendo um <input> (para digitar), mas com o texto transparente: quem aparece é
 * o RollingNumber por cima, que gira os dígitos na vertical a cada mudança.
 */
function StepAge({ v, meta, onEnter }: { v: VelFlow; meta: StepMeta; onEnter: (e: React.KeyboardEvent) => void }) {
  const p = v.resume.personalInfo;
  const inputRef = useRef<HTMLInputElement>(null);
  // Vários movimentos podem chegar antes do próximo render: a conta parte da idade mais recente.
  const age = useRef(p.age);
  age.current = p.age;
  const drag = useRef<{ id: number; y: number; acc: number; moved: boolean } | null>(null);
  const dragged = useRef(false);
  const typedOver = useRef(false);
  const n = ageOf(p.age);
  // Idade que veio de fora como texto ("32 anos") vira só o número: o campo, a roda e o currículo concordam.
  useEffect(() => {
    const clean = cleanAge(p.age);
    if (clean !== p.age) v.setPersonal('age', clean);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const bump = (steps: number) => {
    const next = stepAge(age.current, steps);
    if (next === age.current) return;
    age.current = next;
    v.setPersonal('age', next);
  };

  const onDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    drag.current = { id: e.pointerId, y: e.clientY, acc: 0, moved: false };
    dragged.current = false;
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    d.acc += d.y - e.clientY;
    d.y = e.clientY;
    if (!d.moved) {
      if (Math.abs(d.acc) < AGE_SLOP_PX) return;
      d.moved = true;
      dragged.current = true;
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    }
    const steps = Math.trunc(d.acc / AGE_STEP_PX);
    if (steps) { d.acc -= steps * AGE_STEP_PX; bump(steps); }
  };
  const onUp = (e: React.PointerEvent) => { if (drag.current?.id === e.pointerId) drag.current = null; };
  // Tocar no cinza adota o 20. Não há seleção: o primeiro dígito digitado depois de focar toma o
  // lugar do número (typedOver) e, daí em diante, ficam só os dois últimos dígitos.
  const onTap = () => {
    if (dragged.current || age.current) return;
    age.current = String(AGE_DEFAULT);
    v.setPersonal('age', age.current);
  };

  return (
    <div style={col(14)}>
      <StepTitle title="Qual a sua idade?" meta={meta} />
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
        <div onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onClick={onTap} style={{ position: 'relative', width: 120, height: 64, touchAction: 'none', cursor: 'ns-resize' }}>
          <input
            ref={inputRef}
            className="vel-input vel-age"
            type="tel"
            inputMode="numeric"
            role="spinbutton"
            aria-label="Idade"
            aria-valuemin={AGE_MIN}
            aria-valuemax={AGE_MAX}
            aria-valuenow={n ?? undefined}
            aria-valuetext={n !== null ? `${n} anos` : undefined}
            value={p.age}
            onFocus={() => { typedOver.current = true; }}
            onChange={e => {
              const ne = e.nativeEvent as InputEvent;
              let digits = e.target.value.replace(/\D/g, '');
              // O primeiro dígito digitado depois de focar toma o lugar do número (sem seleção visível).
              if (typedOver.current && ne.inputType === 'insertText' && ne.data) digits = ne.data.replace(/\D/g, '');
              typedOver.current = false;
              v.setPersonal('age', digits.slice(-2).replace(/^0+(?=\d)/, ''));
            }}
            // O número não é texto para selecionar: qualquer seleção (duplo toque, arrastar, Tab) vira cursor.
            onSelect={e => { const el = e.currentTarget; if (el.selectionStart !== el.selectionEnd) el.setSelectionRange(el.value.length, el.value.length); }}
            onKeyDown={e => {
              if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); bump(e.key === 'ArrowUp' ? 1 : -1); return; }
              onEnter(e);
            }}
            style={inputStyle(64, { width: 120, textAlign: 'center', fontSize: 26, fontWeight: 600, padding: 0, fontVariantNumeric: 'tabular-nums', touchAction: 'none', cursor: 'ns-resize', color: 'transparent', WebkitTextFillColor: 'transparent', caretColor: '#0f1729' })}
          />
          <div aria-hidden="true" style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none', fontSize: 26, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
            <RollingNumber value={n ?? AGE_DEFAULT} muted={n === null} />
          </div>
          <AgeChevron up />
          <AgeChevron up={false} />
        </div>
        <span style={{ fontSize: 16, color: '#5f6b7f' }}>anos</span>
      </div>
    </div>
  );
}

/**
 * Avanço automático depois de uma escolha. Um agendamento por vez (dois toques rápidos não
 * avançam duas etapas) e cancelado se a etapa sai da tela antes — senão o avanço atrasado
 * tirava a pessoa da etapa para onde ela tinha acabado de ir.
 */
function useAutoAdvance() {
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const cancel = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
  const schedule = (fn: () => void, ms = 450) => { cancel(); timer.current = window.setTimeout(() => { timer.current = null; fn(); }, ms); };
  return { schedule, cancel };
}

/** Escolha única que avança sozinha, como os atalhos do protótipo; tocar de novo desmarca. */
function ChoiceStep({ v, meta, title, field, step, options, minWidth }: {
  v: VelFlow; meta: StepMeta; title: string; field: 'maritalStatus' | 'cnh'; step: FormStep; options: string[]; minWidth?: number;
}) {
  const value = v.resume.personalInfo[field];
  const advance = useAutoAdvance();
  const pick = (o: string) => {
    if (value === o) { advance.cancel(); v.setPersonal(field, ''); return; }
    v.setPersonal(field, o);
    advance.schedule(() => v.commit(step));
  };
  return (
    <div style={col(14)}>
      <StepTitle title={title} meta={meta} />
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
        {options.map(o => <button key={o} onClick={() => pick(o)} style={{ ...chip(value === o), height: 44, padding: '0 18px', fontSize: 14, minWidth }}>{o}</button>)}
      </div>
    </div>
  );
}

function PhoneField({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, height: 50, background: '#f5f7fa', borderRadius: 999, padding: '0 6px' }}>
      <span style={{ height: 38, padding: '0 12px', borderRadius: 999, background: '#fff', fontSize: 13, fontWeight: 500, display: 'flex', alignItems: 'center' }}>+55</span>
      <input type="tel" inputMode="tel" autoComplete="tel-national" value={value} onChange={e => onChange(maskPhone(e.target.value))} placeholder={placeholder} style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', background: 'transparent', fontSize: 15, color: '#0f1729', fontVariantNumeric: 'tabular-nums' }} />
    </div>
  );
}

export function Toggle({ label, sub: hint, on, onChange, disabled = false }: { label: string; sub?: string; on: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  return (
    <button role="switch" aria-checked={on} disabled={disabled} onClick={() => onChange(!on)} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, border: 'none', background: '#f7f8fa', borderRadius: 22, padding: '10px 8px 10px 18px', cursor: disabled ? 'default' : 'pointer', textAlign: 'left' }}>
      <span style={col(1)}>
        <span style={{ fontSize: 13.5, color: '#0f1729' }}>{label}</span>
        {hint && <span style={{ fontSize: 11.5, color: MUTED }}>{hint}</span>}
      </span>
      <span style={{ width: 46, height: 28, borderRadius: 999, background: on ? BLUE : '#d5dae2', position: 'relative', flex: 'none', transition: 'background .25s' }}>
        <span style={{ position: 'absolute', top: 3, left: 3, width: 22, height: 22, borderRadius: '50%', background: '#fff', transform: on ? 'translateX(18px)' : 'none', transition: 'transform .3s cubic-bezier(.32,.72,0,1)' }} />
      </span>
    </button>
  );
}

/** Dados de contato. Os controles de exibição dos QRs ficam no card de redes. */
function StepContact({ v, meta }: { v: VelFlow; meta: StepMeta }) {
  const p = v.resume.personalInfo;
  const [otherWhats, setOtherWhats] = useState(Boolean(p.whatsappPhone));
  return (
    <div style={col(12)}>
      <StepTitle title="Seus contatos" meta={meta} />
      <input className="vel-input" type="email" inputMode="email" autoComplete="email" maxLength={CHAR_LIMITS.email} value={p.email} onChange={e => v.setPersonal('email', e.target.value.trim().toLowerCase())} placeholder="E-mail" style={inputStyle()} />
      <PhoneField value={p.phone} onChange={x => v.setPersonal('phone', x)} placeholder="(11) 9 1234-5678" />
      {otherWhats ? (
        <div style={col(4)}>
          <PhoneField value={p.whatsappPhone || ''} onChange={x => v.setPersonal('whatsappPhone', x)} placeholder="WhatsApp" />
          <button onClick={() => { v.setPersonal('whatsappPhone', ''); setOtherWhats(false); }} style={{ ...linkBtn(MUTED), alignSelf: 'flex-end', height: 28 }}>Usar o mesmo telefone</button>
        </div>
      ) : (
        <button onClick={() => setOtherWhats(true)} className="vel-hover-gray" style={{ ...linkBtn(), alignSelf: 'flex-start', height: 28 }}>WhatsApp diferente?</button>
      )}
      <input className="vel-input" type="url" inputMode="url" maxLength={CHAR_LIMITS.linkedin} value={p.linkedin || ''} onChange={e => v.setPersonal('linkedin', e.target.value.trim())} placeholder="LinkedIn (opcional)" style={inputStyle()} />
      <button onClick={() => v.openStep('qr', true)} className="vel-hover-gray" style={{ ...linkBtn(), alignSelf: 'flex-start', height: 34 }}>+ Adicionar redes</button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Redes e QR Codes: WhatsApp, LinkedIn e outras plataformas           */
/* ------------------------------------------------------------------ */

/** Selo da plataforma (quadrado arredondado na cor da marca + o desenho): o mesmo da folha, em vetor. */
function QrLogo({ id, size = 36 }: { id: string; size?: number }) {
  const platform = getQrPlatform(id);
  if (!platform) return null;
  const glyph = QR_GLYPHS[id];
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" style={{ flex: 'none', display: 'block' }}>
      <rect x="1" y="1" width="38" height="38" rx="10" fill={platform.hex} />
      {glyph
        ? <path transform="translate(8 8)" d={glyph} fill={platform.fg} />
        : <g transform="translate(8 8)" fill="none" stroke={platform.fg} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{ __html: QR_SITE_GLOBE_MARKUP }} />}
    </svg>
  );
}

const bareUrl = (url: string) => url.replace(/^https?:\/\//, '');

/**
 * Card opcional, fora da lista de etapas: liga/desliga o QR do WhatsApp e do LinkedIn (os links
 * podem ser editados em Contato, e o LinkedIn também aqui) e cuida dos extras — pesquisar a plataforma, digitar o usuário ou colar o
 * link, reordenar e excluir. Três telas curtas (lista, escolher, link) em vez de tudo empilhado,
 * porque a folha do painel é baixa e, com o teclado aberto, cabem poucas linhas.
 */
function StepQr({ v, meta }: { v: VelFlow; meta: StepMeta }) {
  const style = v.resume.style;
  const p = v.resume.personalInfo;
  const links = v.resume.qrLinks ?? [];
  const total = getResumeQrEntries(v.resume).length;
  const full = total >= MAX_QR_TOTAL;
  const { view, platformId, editId, text } = v.qrEditor;
  const setView = (view: typeof v.qrEditor.view) => v.setQrEditor(editor => ({ ...editor, view }));
  const setPlatformId = (platformId: string | null) => v.setQrEditor(editor => ({ ...editor, platformId }));
  const setEditId = (editId: string | null) => v.setQrEditor(editor => ({ ...editor, editId }));
  const setText = (text: string) => v.setQrEditor(editor => ({ ...editor, text }));
  const [q, setQ] = useState('');
  const [linkedinEnabled, setLinkedinEnabled] = useState(() => !!(p.linkedin || '').trim() && style.showLinkedinQr !== false);
  useEffect(()=>{if(style.showLinkedinQr===false)setLinkedinEnabled(false);else if(p.linkedin?.trim())setLinkedinEnabled(true);},[style.showLinkedinQr,p.linkedin]);
  const results = useMemo(() => searchQrPlatforms(q), [q]);
  const platform = getQrPlatform(platformId ?? undefined);
  const built = platform && text.trim() ? buildQrLinkUrl(platform.id, text) : null;
  const setStyle = (patch: Partial<typeof style>) => v.patchResume(r => ({ ...r, style: { ...r.style, ...patch } }),Object.keys(patch).map(k=>['style',k]));

  if(v.importSocials?.open)return <ImportedSocialCard key={v.importSocials.session} v={v} />;

  if (view === 'pick') {
    return (
      <div style={col(12)}>
        <StepTitle title="Qual plataforma?" meta={sub('Pesquise ou toque numa')} />
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke={MUTED} strokeWidth="1.8" strokeLinecap="round" style={{ position: 'absolute', left: 18 }} aria-hidden="true"><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5L14 14" /></svg>
          <input className="vel-input" value={q} maxLength={40} onChange={e => setQ(e.target.value)} placeholder="Buscar: github, insta, behance…" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="search" aria-label="Buscar plataforma" style={inputStyle(48, { padding: '0 20px 0 44px', fontSize: 16 })} />
        </div>
        {/* Altura mínima fixa: sem ela o painel "pula" a cada letra, quando o número de resultados muda. */}
        <div style={{ minHeight: 150, maxHeight: 200, overflowY: 'auto', overscrollBehavior: 'contain', margin: '0 -6px', padding: '2px 6px', WebkitMaskImage: 'linear-gradient(180deg,#000 calc(100% - 22px),transparent)', maskImage: 'linear-gradient(180deg,#000 calc(100% - 22px),transparent)' }}>
          {results.length ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4 }}>
              {results.map(item => (
                <button key={item.id} onClick={() => { setPlatformId(item.id); setText(''); setView('form'); }} className="vel-hover-soft" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, padding: '8px 2px', border: 'none', background: 'transparent', borderRadius: 16, cursor: 'pointer' }}>
                  <QrLogo id={item.id} size={40} />
                  <span style={{ fontSize: 11, lineHeight: 1.2, minHeight: 26, color: '#3b4558', textAlign: 'center', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{item.name}</span>
                </button>
              ))}
            </div>
          ) : (
            <div style={{ ...col(8), alignItems: 'center', padding: '22px 8px', textAlign: 'center' }}>
              <span style={{ fontSize: 13.5, color: '#3b4558' }}>Nenhuma plataforma com “{q.trim()}”.</span>
              <button onClick={() => { setPlatformId('site'); setText(''); setView('form'); }} style={{ ...linkBtn(), height: 34 }}>Usar “Outro link / site”</button>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (view === 'form' && platform) {
    return (
      <div style={col(12)}>
        <StepTitle title={editId ? `Editar ${platform.name}` : platform.name} meta={sub(platform.kind === 'handle' ? 'Digite seu usuário ou cole o link' : 'Cole o link completo')} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <QrLogo id={platform.id} size={44} />
          <span style={{ flex: 1, minWidth: 0, fontSize: 14.5, fontWeight: 500, color: '#0f1729' }}>{platform.name}</span>
          {!editId && <button onClick={() => { setView('pick'); setText(''); }} style={linkBtn()}>Trocar</button>}
        </div>
        <input
          className="vel-input"
          type={platform.kind === 'url' ? 'url' : 'text'}
          inputMode={platform.kind === 'url' ? 'url' : 'text'}
          value={text}
          maxLength={QR_LINK_MAX_URL * 2}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); v.finishQrLink(); } }}
          placeholder={platform.placeholder}
          autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="done"
          aria-label={`Usuário ou link do ${platform.name}`}
          style={inputStyle(50, { fontSize: 16 })}
        />
        {editId&&<Toggle label="Mostrar no currículo" on={links.find(link=>link.id===editId)?.enabled!==false} disabled={full&&links.find(link=>link.id===editId)?.enabled===false}
          onChange={on=>v.setQrLinks(list=>list.map(link=>link.id===editId?{...link,enabled:on}:link),[['qrLinks',`@${editId}`,'enabled']])} />}
        {built?.error && <span role="alert" style={{ fontSize: 12.5, lineHeight: 1.4, color: ERR }}>{built.error}</span>}
      </div>
    );
  }

  const whatsappReady = !!buildWhatsappQrUrl(p.whatsappPhone || p.phone);
  return (
    <div style={col(12)}>
      <StepTitle title={QR_STEP_LABEL} meta={meta} />
      {!!v.importSocials?.items.length&&<button className="vel-press-sm" style={{...pill(false),color:BLUE}} onClick={()=>v.setImportSocialState(state=>state?{...state,open:true}:null)}>Redes identificadas no arquivo ({v.importSocials.items.length})</button>}
      <div style={col(8)}>
        <Toggle label="WhatsApp" sub={whatsappReady ? undefined : 'Adicione seu telefone em Contato'} disabled={!whatsappReady} on={whatsappReady && style.showQRCode} onChange={on => setStyle({ showQRCode: on })} />
        <Toggle label="LinkedIn" on={linkedinEnabled} onChange={on => { setLinkedinEnabled(on); setStyle({ showLinkedinQr: on }); }} />
        {linkedinEnabled && (
          <input
            className="vel-input"
            type="url"
            inputMode="url"
            maxLength={CHAR_LIMITS.linkedin}
            value={p.linkedin || ''}
            onChange={e => v.setPersonal('linkedin', e.target.value.trim())}
            placeholder="https://www.linkedin.com/in/seu-perfil"
            aria-label="Link do LinkedIn"
            autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
            style={inputStyle()}
          />
        )}
      </div>
      {links.length > 0 && (
        <SortableList
          items={links}
          getKey={l => l.id}
          onReorder={(from, to) => v.setQrLinks(list => moveItem(list, from, to))}
          gap={8}
          render={(l, _i, { handle }) => {
            const name = getQrPlatform(l.platform)?.name ?? l.platform;
            return (
              <div role="button" tabIndex={0} onClick={() => { setPlatformId(l.platform); setEditId(l.id); setText(l.url); setView('form'); }} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPlatformId(l.platform); setEditId(l.id); setText(l.url); setView('form'); } }} style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 56, background: '#f7f8fa', borderRadius: 20, padding: '8px 8px 8px 12px', cursor: 'pointer', userSelect: 'none', WebkitUserSelect: 'none' }}>
                <QrLogo id={l.platform} size={36} />
                <span style={{ flex: 1, minWidth: 0, ...col(2) }}>
                  <span style={{ fontSize: 14.5, fontWeight: 500, color: '#0f1729' }}>{name}</span>
                  <span style={{ fontSize: 12, color: MUTED, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.enabled===false?'Oculto no currículo · ':''}{bareUrl(l.url)}</span>
                </span>
                <RowActions handle={links.length > 1 ? handle : undefined} onRemove={() => v.setQrLinks(list => list.filter(x => x.id !== l.id))} removeTitle={`Excluir o QR Code do ${name}?`} removeMessage="Ele sai do seu currículo." />
              </div>
            );
          }}
        />
      )}
      {full ? (
        <span style={{ fontSize: 12.5, lineHeight: 1.4, color: WARN, textAlign: 'center' }}>Limite de {MAX_QR_TOTAL} QR Codes no currículo. Desligue ou exclua um para adicionar outro.</span>
      ) : (
        <button className="vel-press-sm" onClick={() => setView('pick')} style={{ ...pill(false), color: BLUE }}>+ Adicionar rede</button>
      )}
    </div>
  );
}

/** Only import ambiguities live here; ordinary QR editing keeps its existing card. */
export function ImportedSocialCard({v}:{v:Pick<VelFlow,'resume'|'importSocials'|'resolveImportSocial'|'selectImportSocials'|'setImportSocialState'>}) {
  const state=v.importSocials;
  const unresolved=state?.items.find(item=>!item.platform||!item.url);
  const [platform,setPlatform]=useState(''),[input,setInput]=useState(''),[error,setError]=useState(''),[query,setQuery]=useState('');
  const entries=getResumeQrEntries(v.resume);
  const [selected,setSelected]=useState<string[]>(()=>entries.map(e=>e.id));
  const entryVersion=entries.map(e=>e.id+':'+e.value).join('|');
  useEffect(()=>{setSelected(entries.map(e=>e.id));},[unresolved?.id,entryVersion]);
  useEffect(()=>{setPlatform(unresolved?.platform||'');setInput('');setError('');setQuery('');},[unresolved?.id]);
  if(!state)return null;
  const close=()=>{v.setImportSocialState(s=>s?{...s,open:false}:null);};
  if(unresolved){
    const fixed=[{id:'linkedin',name:'LinkedIn'},{id:'whatsapp',name:'WhatsApp'}].filter(p=>!query||p.name.toLowerCase().includes(query.toLowerCase().replace(/\s+/g,'')));
    const results=[...fixed,...searchQrPlatforms(query).filter(p=>p.id!=='site'),{id:'site',name:'Outra plataforma'}];
    const picked=platform==='linkedin'?'LinkedIn':platform==='whatsapp'?'WhatsApp':platform==='site'?'Outra plataforma':getQrPlatform(platform)?.name;
    const built=platform?resolveImportedSocial(platform,input||unresolved.raw):null;
    const choose=(id:string)=>{const result=resolveImportedSocial(id,unresolved.raw);setPlatform(id);setError('');if(result.url){const issue=v.resolveImportSocial(unresolved.id,id);if(issue)setError(issue);}};
    return <div style={col(14)} data-import-social-card="unknown">
      <StepTitle title={unresolved.platform?'Confira o link da rede':unresolved.raw.startsWith('@')?'Qual é a plataforma desse @?':'Qual é a plataforma desse link?'} meta={sub(unresolved.platform?unresolved.issue||'Confira o link completo.':`Identifiquei ${unresolved.raw}, mas não identifiquei a plataforma. Escolha uma abaixo.`)} />
      <input className="vel-input" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Buscar plataforma" aria-label="Buscar plataforma do @" style={inputStyle()} />
      <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:6,maxHeight:230,overflowY:'auto'}}>
        {results.map(p=><button key={p.id} className="vel-press-sm" onClick={()=>choose(p.id)} style={{...pill(platform===p.id),padding:'12px 8px',fontSize:12}}>{p.name}</button>)}
      </div>
      {picked&&<>
        <span style={{fontSize:14,color:MUTED}}>{picked}: {unresolved.raw}</span>
        {!resolveImportedSocial(platform,unresolved.raw).url&&<input className="vel-input" value={input} onChange={e=>{setInput(e.target.value);setError('');}} placeholder="Cole o link completo do perfil" aria-label="Link da plataforma identificada" style={inputStyle()} />}
        {(error||built?.issue)&&<span role="alert" style={{fontSize:13,color:ERR}}>{error||built?.issue}</span>}
        {!!input&&<button className="vel-press-sm" style={pill(true)} disabled={!built?.url} onClick={()=>{const issue=v.resolveImportSocial(unresolved.id,platform,input);if(issue)setError(issue);}}>Usar este link</button>}
      </>}
      <button style={linkBtn()} onClick={()=>v.setImportSocialState(s=>s?{...s,items:s.items.filter(i=>i.id!==unresolved.id)}:null)}>Não usar este @</button>
    </div>;
  }
  const options=[...entries.map(e=>({id:e.id,name:e.label,url:e.value})),...state.items.filter(s=>s.url).map(s=>({id:'pending:'+s.id,name:s.platform==='linkedin'?'LinkedIn':s.platform==='whatsapp'?'WhatsApp':getQrPlatform(s.platform)?.name||'Outra plataforma',url:s.url!}))];
  if(!state.items.length)return <div style={col(14)} data-import-social-card="complete"><StepTitle title="Redes prontas" meta={sub('Os QR Codes identificados estão ativos no currículo.')} /><button style={pill(true)} onClick={close}>Pronto</button></div>;
  return <div style={col(14)} data-import-social-card="overflow">
    <StepTitle title="Quais QR Codes deseja mostrar?" meta={sub(`Quatro QR Codes podem ficar ativos. As demais redes identificadas estão abaixo para você escolher.`)} />
    {options.map(o=><label key={o.id} style={{display:'flex',alignItems:'center',gap:12,padding:12,borderRadius:16,background:'#f7f8fa'}}><input type="checkbox" checked={selected.includes(o.id)} aria-label={`Mostrar ${o.name}: ${o.url}`} onChange={e=>{setError('');setSelected(s=>e.target.checked?[...s,o.id]:s.filter(id=>id!==o.id));}} /><span style={{minWidth:0,...col(3)}}><span>{o.name}</span><span style={{fontSize:12,color:MUTED,overflowWrap:'anywhere'}}>{o.url}</span></span></label>)}
    {error&&<span role="alert" style={{color:ERR,fontSize:13}}>{error}</span>}
    <button style={pill(true)} disabled={selected.length>MAX_QR_TOTAL} onClick={()=>{const issue=v.selectImportSocials(selected);if(issue)setError(issue);else close();}}>Mostrar {selected.length} QR Codes</button>
    {selected.length>MAX_QR_TOTAL&&<span role="alert" style={{color:ERR,fontSize:13}}>Escolha até quatro QR Codes.</span>}
    <button style={linkBtn()} onClick={close}>Manter os QR Codes atuais</button>
  </div>;
}

/* --- Visual: modelo + cor (com seletor HSV do protótipo) --- */

const hsvToHex = (h: number, s: number, val: number) => {
  const f = (n: number) => { const k = (n + h / 60) % 6; return val - val * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return `#${[f(5), f(3), f(1)].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('')}`;
};
const hexToHsv = (hex: string) => {
  const n = parseInt((hex || '#000000').slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: mx ? d / mx : 0, v: mx };
};

function StepStyle({ v, meta }: { v: VelFlow; meta: StepMeta }) {
  const style = v.resume.style;
  const color = style.color.toLowerCase();
  const setColor = (c: string) => v.patchResume(r => ({ ...r, style: { ...r.style, color: c } }),[['style','color']]);
  const [hsv, setHsv] = useState(() => hexToHsv(color));
  const [hexIn, setHexIn] = useState(color.toUpperCase());
  const [prev, setPrev] = useState(color);
  const drag = useRef<'sv' | 'hue' | null>(null);

  const pickAt = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const cl = (x: number) => Math.max(0, Math.min(1, x));
    const x = cl((e.clientX - r.left) / r.width), y = cl((e.clientY - r.top) / r.height);
    const next = drag.current === 'hue' ? { ...hsv, h: x * 360 } : { ...hsv, s: x, v: 1 - y };
    const hex = hsvToHex(next.h % 360, next.s, next.v);
    setHsv(next); setHexIn(hex.toUpperCase()); setColor(hex);
  };
  const swatch = (hex: string, on: boolean): React.CSSProperties => ({ width: 28, height: 28, flex: 'none', borderRadius: '50%', background: hex, border: 'none', cursor: 'pointer', boxShadow: on ? `0 0 0 2px #fff, 0 0 0 4px ${hex}` : 'none', transition: 'box-shadow .2s' });
  const hueHex = hsvToHex(hsv.h, 1, 1);

  return (
    <div style={col(16)}>
      <StepTitle title={v.picker ? 'Escolha uma cor' : 'Escolha o visual'} meta={meta} />
      {!v.picker ? (
        <div style={col(16)}>
          <button type="button" onClick={() => v.openStep('layout', true)} style={{ ...pill(false), fontSize: 13 }}>Ajustar espaços e fontes</button>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 10 }}>
            {[
              { ...TEMPLATES[1], headH: 18, headBg: style.color, pad: '0 0 6px', align: 'flex-start' },
              { ...TEMPLATES[0], headH: 4, headBg: style.color, pad: '8px', align: 'center' },
              { ...TEMPLATES[2], headH: 2, headBg: '#9aa3b2', pad: '10px 8px', align: 'flex-start' },
            ].map(t => {
              const on = style.template === t.id;
              return (
                <button key={t.id} onClick={() => v.patchResume(r => ({ ...r, style: { ...r.style, template: t.id } }),[['style','template']])} style={{ border: 'none', boxShadow: on ? `0 0 0 2px ${BLUE}` : '0 0 0 1px #eceff3', background: '#fff', borderRadius: 18, padding: '7px 7px 10px', cursor: 'pointer', ...col(8), transition: 'box-shadow .2s' }}>
                  <div style={{ height: 88, borderRadius: 12, background: '#f5f7fa', overflow: 'hidden', ...col(4), padding: t.pad }}>
                    <div style={{ height: t.headH, background: t.headBg, borderRadius: 2, transition: 'background .25s' }} />
                    <div style={{ height: 3, width: '70%', background: '#cfd5de', borderRadius: 2, alignSelf: t.align }} />
                    <div style={{ height: 3, width: '90%', background: '#e1e5eb', borderRadius: 2 }} />
                    <div style={{ height: 3, width: '80%', background: '#e1e5eb', borderRadius: 2 }} />
                  </div>
                  <span style={{ fontSize: 12.5, fontWeight: 500, color: on ? BLUE : '#0f1729' }}>{t.name}</span>
                </button>
              );
            })}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 14, background: '#f7f8fa', borderRadius: 999, padding: '10px 14px' }}>
            {COLOR_OPTIONS.map(hex => <button key={hex} aria-label={hex} onClick={() => setColor(hex)} style={swatch(hex, hex === color)} />)}
            <button
              aria-label="Outra cor"
              onClick={() => { setPrev(color); setHsv(hexToHsv(color)); setHexIn(color.toUpperCase()); v.setPicker(true); }}
              style={{ ...swatch('conic-gradient(#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)', false), boxShadow: COLOR_OPTIONS.includes(color) ? 'none' : `0 0 0 2px #fff, 0 0 0 4px ${color}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            >
              <span style={{ width: 16, height: 16, borderRadius: '50%', background: '#0f1729', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <svg width="8" height="8" viewBox="0 0 10 10" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round"><path d="M5 1.5v7M1.5 5h7" /></svg>
              </span>
            </button>
          </div>
        </div>
      ) : (
        <div style={{ ...col(14), animation: 'vin .35s ease both' }}>
          <div
            onPointerDown={e => { drag.current = 'sv'; e.currentTarget.setPointerCapture(e.pointerId); pickAt(e); }}
            onPointerMove={e => { if (drag.current === 'sv') pickAt(e); }}
            onPointerUp={() => { drag.current = null; }}
            onPointerCancel={() => { drag.current = null; }}
            style={{ position: 'relative', height: 150, borderRadius: 16, background: hueHex, touchAction: 'none', cursor: 'crosshair' }}
          >
            <div style={{ position: 'absolute', inset: 0, borderRadius: 16, background: 'linear-gradient(90deg,#fff,rgba(255,255,255,0))' }} />
            <div style={{ position: 'absolute', inset: 0, borderRadius: 16, background: 'linear-gradient(0deg,#000,rgba(0,0,0,0))' }} />
            <div style={{ position: 'absolute', left: `${(hsv.s * 100).toFixed(2)}%`, top: `${((1 - hsv.v) * 100).toFixed(2)}%`, width: 20, height: 20, margin: '-10px 0 0 -10px', borderRadius: '50%', border: '3px solid #fff', boxSizing: 'border-box', background: color, pointerEvents: 'none' }} />
          </div>
          <div
            onPointerDown={e => { drag.current = 'hue'; e.currentTarget.setPointerCapture(e.pointerId); pickAt(e); }}
            onPointerMove={e => { if (drag.current === 'hue') pickAt(e); }}
            onPointerUp={() => { drag.current = null; }}
            onPointerCancel={() => { drag.current = null; }}
            style={{ position: 'relative', height: 14, margin: '4px 0', borderRadius: 999, background: 'linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)', touchAction: 'none', cursor: 'pointer' }}
          >
            <div style={{ position: 'absolute', top: '50%', left: `${(hsv.h / 360 * 100).toFixed(2)}%`, width: 22, height: 22, margin: '-11px 0 0 -11px', borderRadius: '50%', border: '3px solid #fff', boxSizing: 'border-box', background: hueHex, boxShadow: '0 0 0 1px rgba(15,23,41,.12)', pointerEvents: 'none' }} />
          </div>
          <div style={col(8)}>
            <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: '.06em', color: MUTED }}>SUGESTÕES</span>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 4 }}>
              {COLOR_SUGGESTIONS.map(hex => <button key={hex} aria-label={hex} onClick={() => { setHsv(hexToHsv(hex)); setHexIn(hex.toUpperCase()); setColor(hex); }} style={swatch(hex, hex === color)} />)}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, background: '#f7f8fa', borderRadius: 18, padding: '12px 14px' }}>
            <span style={{ width: 34, height: 34, borderRadius: '50%', flex: 'none', background: color }} />
            <div style={{ ...col(1), minWidth: 0, flex: 1 }}>
              <span style={{ fontSize: 12, color: MUTED }}>Cor escolhida</span>
              <input
                value={hexIn}
                maxLength={7}
                onChange={e => {
                  const t = `#${e.target.value.replace(/[^0-9a-fA-F]/g, '').slice(0, 6)}`;
                  setHexIn(t.toUpperCase());
                  if (t.length === 7) { setHsv(hexToHsv(t)); setColor(t.toLowerCase()); }
                }}
                style={{ border: 'none', outline: 'none', background: 'transparent', padding: 0, font: '500 14px ui-monospace,Menlo,monospace', color: '#0f1729', textTransform: 'uppercase', width: '100%' }}
              />
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <button className="vel-press-sm" onClick={() => { setColor(prev); v.setPicker(false); }} style={pill(false)}>Cancelar</button>
            <button className="vel-press-sm" onClick={() => v.setPicker(false)} style={pill(true)}>Usar esta cor</button>
          </div>
        </div>
      )}
    </div>
  );
}

/* --- Foto com recorte circular --- */

const CROP = 220;

function StepPhoto({ v, meta }: { v: VelFlow; meta: StepMeta }) {
  const askConfirm = useConfirm();
  const fileRef = useRef<HTMLInputElement>(null);
  const photo = v.resume.personalInfo.profilePicture;
  const [src, setSrc] = useState<string | null>(null);
  const [nat, setNat] = useState({ w: 1, h: 1 });
  const [zoom, setZoom] = useState(1);
  const [off, setOff] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; o: { x: number; y: number } } | null>(null);

  const dims = (z = zoom) => { const k = CROP / Math.min(nat.w, nat.h) * z; return { w: Math.round(nat.w * k), h: Math.round(nat.h * k), k }; };
  const clamp = (o: { x: number; y: number }, z = zoom) => {
    const d = dims(z), mx = Math.max(0, (d.w - CROP) / 2), my = Math.max(0, (d.h - CROP) / 2);
    return { x: Math.max(-mx, Math.min(mx, o.x)), y: Math.max(-my, Math.min(my, o.y)) };
  };

  const onFile = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        setSrc(String(reader.result)); setNat({ w: img.naturalWidth, h: img.naturalHeight }); setZoom(1); setOff({ x: 0, y: 0 }); v.setCropping(true);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const confirm = () => {
    if (!src) return;
    const img = new Image();
    img.onload = () => {
      const d = dims(), size = CROP / d.k;
      const sx = nat.w / 2 + (-CROP / 2 - off.x) / d.k, sy = nat.h / 2 + (-CROP / 2 - off.y) / d.k;
      const c = document.createElement('canvas');
      // Mesmo teto do PhotoCropModal de produção: até 512 px, JPEG 0,85.
      const out = Math.max(1, Math.round(Math.min(512, size)));
      c.width = c.height = out;
      c.getContext('2d')!.drawImage(img, sx, sy, size, size, 0, 0, out, out);
      v.setPersonal('profilePicture', c.toDataURL('image/jpeg', 0.85));
      v.setCropping(false);
    };
    img.src = src;
  };

  const small: React.CSSProperties = { height: 34, border: 'none', background: '#f2f4f7', borderRadius: 999, padding: '0 14px', fontSize: 12.5, fontWeight: 500, color: '#0f1729', cursor: 'pointer' };
  return (
    <div style={col(14)}>
      <StepTitle title={v.cropping ? 'Recortar foto de perfil' : 'Quer colocar uma foto?'} meta={meta} />
      <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={e => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
      {v.cropping && src ? (
        <>
          <div
            onPointerDown={e => { drag.current = { x: e.clientX, y: e.clientY, o: off }; e.currentTarget.setPointerCapture(e.pointerId); }}
            onPointerMove={e => { if (drag.current) setOff(clamp({ x: drag.current.o.x + e.clientX - drag.current.x, y: drag.current.o.y + e.clientY - drag.current.y })); }}
            onPointerUp={() => { drag.current = null; }}
            onPointerCancel={() => { drag.current = null; }}
            style={{ position: 'relative', height: 260, margin: '0 -18px', background: '#2a2f3a', overflow: 'hidden', touchAction: 'none', userSelect: 'none', cursor: 'grab', animation: 'vin .35s ease both' }}
          >
            <img src={src} alt="" draggable={false} style={{ position: 'absolute', left: '50%', top: '50%', width: dims().w, height: 'auto', maxWidth: 'none', transform: `translate(-50%,-50%) translate(${off.x}px,${off.y}px)`, pointerEvents: 'none' }} />
            <div style={{ position: 'absolute', left: '50%', top: '50%', width: CROP, height: CROP, margin: `-${CROP / 2}px 0 0 -${CROP / 2}px`, borderRadius: '50%', boxShadow: '0 0 0 999px rgba(15,23,41,.55)', border: '2px solid rgba(255,255,255,.9)', boxSizing: 'border-box', pointerEvents: 'none' }} />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '0 4px' }}>
            <span style={{ fontSize: 13, color: '#5f6b7f' }}>Zoom</span>
            <input type="range" min="1" max="3" step="0.01" value={zoom} onChange={e => { const z = parseFloat(e.target.value); setZoom(z); setOff(o => clamp(o, z)); }} style={{ flex: 1, accentColor: BLUE, cursor: 'pointer' }} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <button className="vel-press-sm" onClick={() => v.setCropping(false)} style={pill(false)}>Cancelar</button>
            <button className="vel-press-sm" onClick={confirm} style={pill(true)}>Confirmar</button>
          </div>
        </>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, padding: '6px 0' }}>
          <button onClick={() => fileRef.current?.click()} style={{ width: 120, height: 120, borderRadius: '50%', border: 'none', cursor: 'pointer', background: photo ? `url(${photo}) center/cover no-repeat` : '#f5f7fa', boxShadow: '0 0 0 4px #fff, 0 0 0 5px #eceff3', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 500, color: '#5f6b7f' }}>{photo ? '' : '+ foto'}</button>
          {photo && (
            <div style={{ display: 'flex', gap: 8, animation: 'vin .3s ease both' }}>
              <button onClick={() => fileRef.current?.click()} style={small}>Trocar foto</button>
              {src && <button onClick={() => v.setCropping(true)} style={small}>Ajustar</button>}
              <button onClick={async () => { if (await askConfirm({ title: 'Remover a foto?', message: 'O currículo fica sem foto.', confirmLabel: 'Remover' })) { v.setPersonal('profilePicture', ''); setSrc(null); } }} style={{ ...small, color: ERR }}>Remover</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function StepLangs({ v, meta }: { v: VelFlow; meta: StepMeta }) {
  const langs = v.resume.languages;
  const setLangs = (fn: (l: typeof langs) => typeof langs, touched:string[][]=[]) => v.patchResume(r => ({ ...r, languages: fn(r.languages) }),touched);
  const [other, setOther] = useState('');
  const addOther = () => {
    const t = other.trim().slice(0, CHAR_LIMITS.language);
    if (t && !langs.some(l => l.language.toLowerCase() === t.toLowerCase())) {
      setLangs(list => [...list, { id: createId(), language: t.charAt(0).toUpperCase() + t.slice(1), proficiency: '' }]);
    }
    setOther('');
  };
  return (
    <div style={col(14)}>
      <StepTitle title="Fala outros idiomas?" meta={meta} />
      <SortableList items={langs} getKey={l => l.id} gap={14} onReorder={(from, to) => setLangs(list => moveItem(list, from, to))} render={(l, _i, { handle }) => {
        // -1 = nível que não é um dos quatro (vazio, antigo ou importado): nenhum botão marcado, em vez de marcar "Básico" sem ser.
        const idx = LANG_LEVELS.indexOf(l.proficiency as typeof LANG_LEVELS[number]);
        return (
          <div style={{ ...col(8), animation: 'vin .3s ease both', background: '#fff', borderRadius: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 4px' }}>
              <span style={{ fontSize: 14, fontWeight: 500 }}>{l.language}</span>
              <RowActions tone="#f2f4f7" handle={langs.length > 1 ? handle : undefined} onRemove={() => setLangs(list => list.filter(x => x.id !== l.id))} removeTitle={`Excluir ${l.language}?`} />
            </div>
            <div role="radiogroup" aria-label={`Nível de ${l.language}`} style={{ display: 'grid', gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:3,background: '#f2f4f7', borderRadius: 20, padding: 3 }}>
              {LANG_LEVELS.map((label, k) => (
                <button key={label} role="radio" aria-checked={idx===k} onKeyDown={e=>{if(['ArrowRight','ArrowDown','ArrowLeft','ArrowUp'].includes(e.key)){e.preventDefault();const next=LANG_LEVELS[(k+(e.key==='ArrowRight'||e.key==='ArrowDown'?1:LANG_LEVELS.length-1))%LANG_LEVELS.length];setLangs(list=>list.map(x=>x.id===l.id?{...x,proficiency:next}:x),[['languages',`@${l.id}`,'proficiency']]);const buttons=e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('button');buttons?.[(k+(e.key==='ArrowRight'||e.key==='ArrowDown'?1:LANG_LEVELS.length-1))%LANG_LEVELS.length]?.focus();}}} onClick={() => setLangs(list => list.map(x => (x.id === l.id ? { ...x, proficiency: label } : x)),[['languages',`@${l.id}`,'proficiency']])} style={{ position: 'relative', zIndex: 1, height: 36, border: 'none', background:idx===k?BLUE:'transparent', borderRadius: 999, fontSize: 12, fontWeight: 500, color: idx === k ? '#fff' : '#5f6b7f', cursor: 'pointer', transition: 'color .3s,background .3s' }}>{label}</button>
              ))}
            </div>
          </div>
        );
      }} />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {LANG_SUGGESTIONS.filter(n => !langs.some(l => l.language === n)).map((label, i) => (
          <button key={label} onClick={() => setLangs(list => [...list, { id: createId(), language: label, proficiency: '' }])} style={{ ...chip(false), height: 36, animation: `vpop .45s ${i * 0.05}s cubic-bezier(.34,1.56,.64,1) both` }}>+ {label}</button>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8, background: '#f5f7fa', borderRadius: 999, padding: '4px 4px 4px 18px', alignItems: 'center' }}>
        <input value={other} maxLength={CHAR_LIMITS.language} onChange={e => setOther(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') addOther(); }} placeholder="Outro idioma" style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', background: 'transparent', fontSize: 14, color: '#0f1729' }} />
        <button onClick={addOther} style={{ height: 38, border: 'none', borderRadius: 999, background: '#fff', color: '#0f1729', padding: '0 16px', fontSize: 13, fontWeight: 500, cursor: 'pointer' }}>Adicionar</button>
      </div>
    </div>
  );
}

function StepSkills({ v, meta }: { v: VelFlow; meta: StepMeta }) {
  const skills = v.resume.skills;
  const confirm = useConfirm();
  const [input, setInput] = useState('');
  const [aiSugs, setAiSugs] = useState<string[]>([]);
  const setSkills = (list: string[]) => v.patchResume(r => ({ ...r, skills: list }));
  const role = v.resume.personalInfo.jobTitle;

  // Sugestões da IA para o cargo (mesma rota do app clássico); a lista fixa é o reserva.
  useEffect(() => {
    let alive = true;
    if (!role.trim()) return;
    import('../../services/aiTextService')
      .then(({ suggestSkills }) => suggestSkills(role, v.resume.experiences.map(e => `${e.jobTitle} ${e.company}`).join('\n'), skills))
      .then(list => { if (alive) setAiSugs(list.slice(0, 8)); })
      .catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role]);

  const sugs = [...new Set([...aiSugs, ...SKILL_SUGGESTIONS])].filter(x => !skills.includes(x)).slice(0, 8);
  return (
    <div style={col(14)}>
      <StepTitle title="Suas habilidades" meta={meta} />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', background: '#f5f7fa', borderRadius: 24, padding: 8, minHeight: 50, boxSizing: 'border-box' }}>
        {skills.map(label => (
          <span key={label} style={{ height: 32, borderRadius: 999, background: BLUE, color: '#fff', fontSize: 12.5, fontWeight: 500, display: 'flex', alignItems: 'center', gap: 6, padding: '0 6px 0 12px', animation: 'vpop .4s cubic-bezier(.34,1.56,.64,1) both' }}>
            {label}
            <button aria-label="Remover" onClick={async () => { if (await confirm({ title: `Excluir ${label}?`, message: 'Essa habilidade sai do seu currículo.' })) setSkills(skills.filter(x => x !== label)); }} style={{ width: 20, height: 20, border: 'none', borderRadius: '50%', background: 'rgba(255,255,255,.2)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <svg width="8" height="8" viewBox="0 0 10 10" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round"><path d="M2 2l6 6M8 2l-6 6" /></svg>
            </button>
          </span>
        ))}
        <input
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              const t = input.trim().slice(0, CHAR_LIMITS.skill);
              if (t && !skills.includes(t)) setSkills([...skills, t]);
              setInput('');
            } else if (e.key === 'Backspace' && !input && skills.length) setSkills(skills.slice(0, -1));
          }}
          placeholder="Digite e aperte Enter"
          style={{ flex: 1, minWidth: 120, height: 32, border: 'none', outline: 'none', background: 'transparent', fontSize: 13.5, padding: '0 8px', color: '#0f1729' }}
        />
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {sugs.map((label, i) => <button key={label} onClick={() => setSkills([...skills, label])} style={{ ...chip(false), animation: `vpop .45s ${i * 0.04}s cubic-bezier(.34,1.56,.64,1) both` }}>{label}</button>)}
      </div>
    </div>
  );
}

function StepSummary({ v, meta }: { v: VelFlow; meta: StepMeta }) {
  const summary = v.resume.summary;
  const ref = useRef<HTMLTextAreaElement>(null);
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState<string | null>(null);
  const setSummary = (t: string) => v.patchResume(r => ({ ...r, summary: t.slice(0, CHAR_LIMITS.summary) }),[['summary']]);

  useEffect(() => {
    const ta = ref.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 284)}px`;
  }, [summary]);

  const improve = async () => {
    if (busy || !summary.trim()) return;
    setBusy(true);
    setFail(null);
    try {
      setSummary(await improveSummary(v.resume));
    } catch (error) {
      setFail(isAiSessionBlockedError(error) ? error.message : 'Não consegui melhorar agora. Tente de novo em instantes.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={col(14)}>
      <StepTitle title="Fale um pouco sobre você" meta={meta} />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, minmax(0, 1fr))', width: '100%', maxWidth: 328, alignSelf: 'center', columnGap: 8, rowGap: 10, padding: '4px 0' }}>
        {SUMMARY_EXAMPLES.map((x, i) => (
          <button key={x.label} onClick={() => setSummary(x.text)} style={{ gridColumn: `${i < 3 ? i * 2 + 1 : (i - 3) * 2 + 2} / span 2`, gridRow: i < 3 ? 1 : 2, minWidth: 0, height: 36, padding: '0 6px', boxSizing: 'border-box', border: 'none', borderRadius: 999, background: x.color, color: '#fff', boxShadow: summary === x.text ? `0 0 0 2px #fff, 0 0 0 4px ${x.color}` : 'none', cursor: 'pointer', overflow: 'hidden', transform: `rotate(${x.r}deg)`, animation: `vbub .6s ${(i * 0.09).toFixed(2)}s cubic-bezier(.34,1.56,.64,1) both` }}>
            <span style={{ fontSize: 12.5, whiteSpace: 'nowrap', display: 'inline-block', animation: `vlab .55s ${(i * 0.09 + 0.08).toFixed(2)}s cubic-bezier(.2,.8,.2,1) both` }}>{x.label}</span>
          </button>
        ))}
      </div>
      <div className="vel-text-editor" style={{ position: 'relative', background: '#f5f7fa', borderRadius: 22, ...col(0) }}>
        <textarea ref={ref} value={summary} onChange={e => setSummary(e.target.value)} placeholder="Ou escreva do seu jeito…" style={{ width: '100%', minHeight: 140, maxHeight: 284, overflowY: 'auto', border: 'none', outline: 'none', background: 'transparent', padding: '14px 18px 52px', fontSize: 14, lineHeight: 1.55, color: '#0f1729', resize: 'none', boxSizing: 'border-box', display: 'block', overflowWrap: 'anywhere', opacity: busy ? 0.4 : 1, transition: 'opacity .2s' }} />
        <TextActions textareaRef={ref} value={summary}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <VoiceInput size={32} label="Ditar o resumo" value={summary} maxLength={CHAR_LIMITS.summary} textareaRef={ref} onChange={setSummary} />
            <span style={{ fontSize: 11.5, color: fail ? ERR : MUTED, fontVariantNumeric: 'tabular-nums' }}>{fail || `${summary.length}/${CHAR_LIMITS.summary}`}</span>
          </span>
          <button onClick={improve} style={{ height: 32, border: 'none', borderRadius: 999, padding: '0 12px 0 10px', fontSize: 12.5, fontWeight: 500, background: '#fff', color: BLUE, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6, opacity: summary.trim() ? 1 : 0.4, transition: 'opacity .2s' }}>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke={BLUE} strokeWidth="1.8" strokeLinejoin="round"><path d="M8 2.5l1.4 4.1 4.1 1.4-4.1 1.4L8 13.5l-1.4-4.1L2.5 8l4.1-1.4z" /></svg>
            {busy ? 'Melhorando…' : 'Melhorar com IA'}
          </button>
        </TextActions>
      </div>
    </div>
  );
}

/* --- Pagamento (somente Pix) --- */

function StepCoupon({v,meta}:{v:VelFlow;meta:StepMeta}) {
  const [showEmail]=useState(()=>!isEmailValid(v.resume.personalInfo.email));
  return <section aria-label="Cupom de desconto" style={col(14)}>
    <StepTitle title="Cupom de desconto" meta={meta} />
    <div style={{position:'relative'}}>
      <input aria-label="Código do cupom" aria-describedby={v.couponMsg?'vel-coupon-feedback':undefined} aria-invalid={!!v.couponMsg&&!v.couponMsg.ok&&!!v.couponMsg.reason&&!['validation_error','invalid_email'].includes(v.couponMsg.reason)} className="vel-input" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={64} value={v.coupon} disabled={v.couponBusy} onChange={e=>v.setCoupon(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();if(!meta.disabled)meta.go?.();}}} placeholder="Digite o código" style={inputStyle(50,{fontSize:16,paddingRight:46})}/>
      {!!v.coupon&&<button type="button" aria-label="Limpar cupom" disabled={v.couponBusy} onClick={()=>v.setCoupon('')} style={{position:'absolute',right:8,top:7,width:36,height:36,border:0,borderRadius:999,background:'transparent',color:MUTED,fontSize:22,cursor:'pointer'}}>×</button>}
    </div>
    {showEmail&&<input aria-label="Seu e-mail" className="vel-input" type="email" autoComplete="email" disabled={v.couponBusy} value={v.resume.personalInfo.email} onChange={e=>v.setPersonal('email',e.target.value.trim().toLowerCase())} placeholder="Seu e-mail para validar" style={inputStyle(50,{fontSize:15})}/>}
    {v.couponMsg&&<div id="vel-coupon-feedback" role={v.couponMsg.ok?'status':'alert'} style={{...col(4),fontSize:13,lineHeight:1.5,textAlign:'center',color:v.couponMsg.ok?'#067647':ERR}}>
      {!v.couponMsg.ok&&v.couponMsg.reason&&<strong style={{fontWeight:600}}>{COUPON_REJECTIONS[v.couponMsg.reason].title}</strong>}
      <span>{v.appliedCoupon?`Cupom aplicado · Total ${formatBRL(v.price)}`:v.couponMsg.text}</span>
    </div>}
    <button type="button" aria-label="Regras dos cupons" className="vel-hover-gray" onClick={()=>v.setFlow(f=>({...f,step:'couponTerms',dir:1}))} style={{display:'flex',alignItems:'center',gap:12,padding:'12px 16px',border:'none',borderRadius:16,background:'#f8f9fb',textAlign:'left',cursor:'pointer'}}>
      <span style={{width:36,height:36,flex:'none',borderRadius:'50%',background:'#fff',display:'flex',alignItems:'center',justifyContent:'center'}}><FileText size={20} strokeWidth={1.8} color={BLUE} aria-hidden="true" /></span>
      <span style={{...col(3),minWidth:0}}>
        <span style={{fontSize:13,fontWeight:600,color:'#3b4558'}}>Regras dos cupons</span>
        <span style={{fontSize:12,color:'#68758a'}}>Condições de uso e restrições</span>
      </span>
    </button>
  </section>;
}

function StepCouponTerms({meta}:{meta:StepMeta}) {
  return <section aria-label="Regras dos cupons" style={col(18)}>
    <StepTitle title="Regras dos cupons" meta={meta} />
    {COUPON_TERMS.map(section=><div key={section.title} style={col(5)}>
      <span style={{fontSize:14,fontWeight:600,color:'#0f1729'}}>{section.title}</span>
      <span style={{fontSize:13,lineHeight:1.55,color:'#3b4558'}}>{section.text}</span>
    </div>)}
    <a href={PUBLIC_CONTACT.whatsapp} target="_blank" rel="noopener noreferrer" style={{fontSize:13,color:BLUE,textAlign:'center'}}>Dúvidas ou recusa indevida? Fale com a Vel</a>
  </section>;
}

function StepPay({ v, meta }: { v: VelFlow; meta: StepMeta }) {
  const email = v.resume.personalInfo.email;
  const needsEmail = !isEmailValid(email);
  const perks = ['PDF, Word e Imagem', 'Leitura por sistemas de triagem ATS', 'Baixe de novo quando quiser neste aparelho'];
  return (
    <div style={col(10)}>
      <StepTitle title="Seu currículo está pronto" meta={meta} />
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
          <span className="vel-checkout-price" style={{ fontSize: 32, fontWeight: 600, letterSpacing: '-.03em' }}>{formatBRL(v.price)}</span>
          {v.appliedCoupon && <span style={{ fontSize: 13, color: MUTED, textDecoration: 'line-through' }}>{formatBRL(BASE_PRICE)}</span>}
        </div>
        <span style={{ fontSize: 12, color: MUTED }}>Pix · pagamento único · sem assinatura</span>
      </div>
      <div style={{ ...col(0), background: '#f7f8fa', borderRadius: 20, padding: '4px 16px' }}>
        {perks.map(pk => (
          <div key={pk} style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 29 }}>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke={BLUE} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 7.5l3 3 6-7" /></svg>
            <span style={{ fontSize: 13.5, color: '#0f1729' }}>{pk}</span>
          </div>
        ))}
      </div>
      {needsEmail && (
        <div style={col(4)}>
          <input className="vel-input" type="email" inputMode="email" autoComplete="email" value={email} onChange={e => v.setPersonal('email', e.target.value.trim().toLowerCase())} placeholder="Seu e-mail (para o comprovante)" style={inputStyle(48, { fontSize: 14, boxShadow: v.nudge ? '0 0 0 2px #f1a9a0' : 'none' })} />
        </div>
      )}
      <div style={col(6)}>
        {v.appliedCoupon&&<span role="status" style={{fontSize:12,color:'#067647',paddingLeft:18}}>Cupom {v.appliedCoupon.code} aplicado · desconto de {formatBRL(v.appliedCoupon.discount)}</span>}
        <button type="button" onClick={()=>v.openStep('coupon',true)} style={{alignSelf:'flex-start',background:'none',border:0,color:BLUE,fontSize:13,padding:'0 18px',cursor:'pointer'}}>{v.appliedCoupon?'Alterar cupom':'Tenho um cupom'}</button>
        {!v.appliedCoupon&&v.couponMsg&&<span role={v.couponMsg.ok?'status':'alert'} style={{fontSize:12,color:v.couponMsg.ok?'#067647':ERR,paddingLeft:18}}>{v.couponMsg.text}</span>}
      </div>
      <div
        onClick={e => { if (e.target === e.currentTarget) v.setAgree(!v.agree); }}
        style={{ display: 'flex', alignItems: 'center', gap: 12, boxSizing: 'border-box', background: '#f7f8fa', borderRadius: 20, padding: '11px 16px', cursor: 'pointer', boxShadow: v.nudge && !v.agree ? '0 0 0 2px #f1a9a0' : 'none', transition: 'box-shadow .25s' }}
      >
        <button type="button" role="checkbox" aria-label="Li e concordo com os Termos e Condições de Uso" aria-checked={v.agree} onClick={() => v.setAgree(!v.agree)} style={{ width: 20, height: 20, padding: 0, flex: 'none', borderRadius: 5, boxSizing: 'border-box', background: v.agree ? BLUE : '#fff', border: `1.5px solid ${v.agree ? BLUE : '#9aa3b5'}`, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', transition: 'background .2s, border-color .2s' }}>
          <svg width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: v.agree ? 1 : 0, transform: `scale(${v.agree ? 1 : 0.5})`, transition: 'opacity .15s, transform .25s cubic-bezier(.34,1.56,.64,1)' }}><path d="M2.5 7.5l3 3 6-7" /></svg>
        </button>
        <span style={{ ...col(0), fontSize: 14, lineHeight: 1.4, color: '#3b4558' }}>
          <span onClick={() => v.setAgree(!v.agree)}>Li e concordo com os</span>
          <PublicInformationLink page="terms" onClick={e => { e.stopPropagation(); if(e.button===0&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey){e.preventDefault();v.setTerms(true);} }} style={{ fontWeight: 600, color: BLUE, cursor: 'pointer', alignSelf: 'flex-start' }}>Termos e Condições de Uso.</PublicInformationLink>
        </span>
      </div>
      <PublicInformationLink page="privacy" onClick={e => { if(e.button===0&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey){e.preventDefault();v.setCheckoutDocument('privacy');} }} style={{ fontSize: 11.5, color: BLUE, textAlign: 'center' }}>Como usamos seus dados</PublicInformationLink>
      <span style={{ fontSize: 11.5, color: MUTED, textAlign: 'center' }}>Aprovação na hora pelo Pix</span>
    </div>
  );
}

function StepTerms({ v, meta }: { v: VelFlow; meta: StepMeta }) {
  const privacy = v.checkoutDocument === 'privacy';
  const sections = privacy ? PUBLIC_DOCUMENTS.privacy.sections.map(section => ({ t: section.title, ps: section.paragraphs, lis: section.bullets ?? [] })) : TERMS;
  return (
    <div style={col(14)}>
      <StepTitle title={privacy ? 'Como usamos seus dados' : 'Termos e Condições de Uso'} meta={meta} />
      <div style={{ ...col(18), padding: '2px 2px 4px' }}>
        {sections.map(t => (
          <div key={t.t} style={col(6)}>
            <span style={{ fontSize: 14, fontWeight: 600, color: '#0f1729' }}>{t.t}</span>
            {(t.ps || []).map(p => <span key={p} style={{ fontSize: 13, lineHeight: 1.55, color: '#3b4558' }}>{p}</span>)}
            {(t.lis || []).map(li => (
              <div key={li} style={{ display: 'flex', gap: 10, alignItems: 'baseline' }}>
                <span style={{ width: 4, height: 4, flex: 'none', borderRadius: '50%', background: MUTED, transform: 'translateY(-2px)' }} />
                <span style={{ fontSize: 13, lineHeight: 1.55, color: '#3b4558' }}>{li}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
      <button className="vel-hover-gray" onClick={() => v.setTerms(false)} style={{ height: 40, border: 'none', background: 'transparent', borderRadius: 999, fontSize: 14, fontWeight: 500, color: '#5f6b7f', cursor: 'pointer' }}>Voltar</button>
    </div>
  );
}

function StepPix({ v, meta }: { v: VelFlow; meta: StepMeta }) {
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [left, setLeft] = useState(0);
  const code = v.pix?.copyPasteCode || '';
  const ready = !!v.pix && (v.pixState === 'waiting' || v.pixState === 'checking');

  useEffect(() => {
    let alive = true;
    setQr(null);
    // Correção de erro "H" (30%), como no PixModal de produção: é ela que deixa o QR
    // continuar legível com a logo do Pix cobrindo o centro. Se a geração local falhar, cai
    // na imagem que o Mercado Pago devolve.
    if (code) {
      QRCode.toDataURL(code, { errorCorrectionLevel: 'H', margin: 0, width: 300, color: { dark: '#000000', light: '#ffffff' } })
        .then(url => { if (alive) setQr(url); })
        .catch(() => { if (alive) setQr(v.pix?.qrCodeUrl || null); });
    }
    return () => { alive = false; };
  }, [code]);

  useEffect(() => {
    if (!v.pix) return;
    const ttl = 'pixMockActive' in v && v.pixMockActive ? PIX_MOCK_TTL_MS : PIX_TTL_MS;
    const tick = () => setLeft(Math.max(0, Math.round((v.pix!.createdAt + ttl - Date.now()) / 1000)));
    tick();
    const t = window.setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [v.pix]);

  const copy = async () => {
    if (!code) return;
    try { await navigator.clipboard.writeText(code); } catch { /* sem permissão: o código continua visível */ }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const failed = v.pixState === 'error' || v.pixState === 'expired';
  if (v.pixState === 'confirmed') return <PaymentConfirmation />;
  return (
    <div style={col(10)}>
      <StepTitle title="Pague com Pix" meta={meta} />
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
        <div style={{ width: 164, height: 164, borderRadius: 20, background: '#fff', boxShadow: '0 0 0 1px #e6e9ee, 0 10px 28px rgba(15,23,41,.07)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          {ready && qr ? (
            <div style={{ position: 'relative', width: 138, height: 138, animation: 'vin .5s ease both' }}>
              <img src={qr} alt="QR Code Pix" width={138} height={138} style={{ display: 'block', width: 138, height: 138, imageRendering: 'pixelated' }} />
              {/* Mesma logo e proporção (1/3 do lado) do PixModal de produção. */}
              <img src="/vel-qr-pix.png" alt="" aria-hidden="true" style={{ position: 'absolute', left: '50%', top: '50%', width: 46, height: 46, transform: 'translate(-50%,-50%)', objectFit: 'contain' }} />
            </div>
          ) : failed ? (
            <span style={{ fontSize: 13, color: ERR, textAlign: 'center', padding: 12 }}>{v.pixState === 'expired' ? 'Código expirado' : 'Pix indisponível'}</span>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
              <span style={{ width: 28, height: 28, borderRadius: '50%', boxSizing: 'border-box', border: '3px solid #e6e9ee', borderTopColor: BLUE, animation: 'vspin .8s linear infinite' }} />
              <span style={{ fontSize: 13, color: MUTED }}>Gerando QR Code…</span>
            </div>
          )}
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, background: '#f7f8fa', borderRadius: 999, padding: '5px 5px 5px 18px', opacity: ready ? 1 : 0.45, transition: 'opacity .3s' }}>
        <span style={{ flex: 1, minWidth: 0, font: '500 12px ui-monospace,Menlo,monospace', color: '#5f6b7f', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{code || '••••••••••••••••••••••••••'}</span>
        <button onClick={copy} disabled={!ready} style={{ height: 38, flex: 'none', border: 'none', borderRadius: 999, background: '#fff', color: BLUE, padding: '0 16px', fontSize: 13, fontWeight: 500, cursor: 'pointer' }}>{copied ? 'Copiado' : 'Copiar'}</button>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 12.5, color: v.pixNote && !ready ? ERR : MUTED, minHeight: 16, textAlign: 'center' }}>
        {ready && <span style={{ width: 7, height: 7, borderRadius: '50%', background: BLUE, animation: 'vdot 1.1s infinite ease-in-out', flex: 'none' }} />}
        {ready
          ? left > 0
            ? `Aguardando pagamento · ${formatBRL(v.pix!.amount)} · ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`
            : 'Tempo esgotado · verificando se o pagamento chegou…'
          : v.pixNote || ''}
      </div>
      {ready && v.pixNote && <span style={{ fontSize: 12, color: WARN, textAlign: 'center' }}>{v.pixNote}</span>}
      <button className="vel-hover-gray" onClick={() => v.setFlow(f => ({ ...f, step: 'pay', dir: -1 }))} style={{ height: 32, border: 'none', background: 'transparent', borderRadius: 999, fontSize: 14, fontWeight: 500, color: '#5f6b7f', cursor: 'pointer' }}>Voltar</button>
    </div>
  );
}

function StepDownload({ v, meta }: { v: VelFlow; meta: StepMeta }) {
  const opts = [
    { f: 'pdf' as const, ext: 'PDF', title: 'PDF', sub: 'Para enviar a empresas e sites de vagas', ink: '#e03c3c', fold: '#f29a9a' },
    { f: 'docx' as const, ext: 'DOC', title: 'Word (.docx)', sub: 'Para editar depois no computador', ink: '#2b6fd6', fold: '#9cbdf0' },
    { f: 'png' as const, ext: 'PNG', title: 'Imagem (PNG)', sub: 'Para mandar no WhatsApp e redes', ink: '#1f9d5c', fold: '#8fd3ae' },
  ];
  return (
    <div style={col(14)}>
      <StepTitle title="Baixar currículo" meta={meta} />
      <div style={col(8)}>
        {opts.map(o => {
          const st = v.dl[o.f];
          return (
            <button key={o.f} onClick={() => void v.download(o.f)} className="vel-hover-soft vel-press-sm" style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 64, border: 'none', background: st === 'done' ? '#f5f9ff' : '#f7f8fa', boxShadow: st === 'busy' ? `0 0 0 2px ${BLUE}` : 'none', borderRadius: 20, padding: '10px 12px', cursor: 'pointer', textAlign: 'left', transition: 'background .2s, box-shadow .2s' }}>
              <span style={{ width: 44, height: 44, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <span style={{ position: 'relative', width: 34, height: 42, display: 'block' }}>
                  <span style={{ position: 'absolute', inset: 0, background: o.ink, borderRadius: 6, clipPath: 'polygon(0 0,66% 0,100% 28%,100% 100%,0 100%)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', paddingBottom: 8, boxSizing: 'border-box', fontSize: 9.5, fontWeight: 700, letterSpacing: '.02em', color: '#fff' }}>{o.ext}</span>
                  <span style={{ position: 'absolute', top: 0, right: 0, width: '34%', height: '28%', background: o.fold, borderRadius: '0 0 0 4px' }} />
                </span>
              </span>
              <span style={{ flex: 1, minWidth: 0, ...col(2) }}>
                <span style={{ fontSize: 14.5, fontWeight: 500, color: '#0f1729' }}>{o.title}</span>
                <span style={{ fontSize: 12, color: MUTED }}>{o.sub}</span>
              </span>
              <span style={{ flex: 'none', height: 32, borderRadius: 999, background: st === 'done' ? '#e7f6ee' : st === 'busy' ? '#eff6ff' : '#fff', color: st === 'done' ? '#067647' : BLUE, padding: '0 12px', fontSize: 12.5, fontWeight: 500, display: 'flex', alignItems: 'center', gap: 6, transition: 'background .25s, color .25s' }}>
                {st === 'busy' ? 'Gerando…' : st === 'done' ? '✓ Baixado' : 'Baixar'}
              </span>
            </button>
          );
        })}
      </div>
      <span style={{ fontSize: 12, color: MUTED, textAlign: 'center' }}>Baixe de novo quando quiser pelo menu, em Meus currículos.</span>
    </div>
  );
}

function StepOwnerChange({v}:{v:VelFlow}) {
  const confirm=useConfirm();
  const change=v.ownerChange;
  if(!change)return null;
  const restorePaid=async()=>{
    if(await confirm({title:'Voltar à versão paga?',message:'As alterações feitas neste currículo serão perdidas. Vamos restaurar a versão já paga para você escolher como baixar.',confirmLabel:'Restaurar versão paga',cancelLabel:'Manter alterações'}))v.downloadPaidVersion();
  };
  return <div style={col(14)}>
    <StepTitle title="Currículo de outra pessoa?" meta={sub('Atualizações da mesma pessoa são gratuitas')} />
    <div style={{...col(12),background:'#f7f8fa',borderRadius:20,padding:16}}>
      <div style={col(3)}><span style={{fontSize:11,color:MUTED}}>Currículo já pago</span><span style={{fontSize:14,fontWeight:500}}>{change.paidResume.personalInfo.name}</span></div>
      <div style={col(3)}><span style={{fontSize:11,color:MUTED}}>Versão atual</span><span style={{fontSize:14,fontWeight:500}}>{v.resume.personalInfo.name||'Nome não informado'}</span></div>
    </div>
    <p style={{margin:0,fontSize:13,lineHeight:1.55,color:'#5f6b7f'}}>As mudanças indicam que esta versão pode ser de outra pessoa. Para baixá-la, faça um novo pagamento de R$ 5,00.</p>
    <button type="button" className="vel-press-sm" onClick={v.payForOtherPerson} style={{...pill(true),fontSize:14}}>Pagar R$ 5,00 por este currículo</button>
    <button type="button" className="vel-hover-gray" onClick={()=>void restorePaid()} style={{...pill(false),fontSize:14,background:'#f7f8fa'}}>Baixar versão já paga</button>
  </div>;
}

function StepRate({ v, meta }: { v: VelFlow; meta: StepMeta }) {
  const good = v.rating >= 4;
  const tags = good ? ['Rápido', 'Fácil de usar', 'Ficou bonito', 'Sugestões úteis', 'Preço justo'] : ['Demorou', 'Confuso', 'Faltou opção', 'Visual', 'Preço'];
  return (
    <div style={col(16)}>
      <StepTitle title="Como foi criar seu currículo?" meta={meta} />
      <div style={{ display: 'flex', justifyContent: 'center', gap: 6 }}>
        {[1, 2, 3, 4, 5].map(n => (
          <button key={n} aria-label={`${n} estrela${n > 1 ? 's' : ''}`} onClick={() => { if ((n >= 4) !== good) v.setRateTags([]); v.setRating(n); }} style={{ width: 48, height: 48, border: 'none', background: 'transparent', borderRadius: '50%', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', transform: n <= v.rating ? 'scale(1.08)' : 'none', transition: 'transform .35s cubic-bezier(.34,1.56,.64,1)' }}>
            <svg width="34" height="34" viewBox="0 0 16 16"><path d="M8 1.2l2 4.3 4.6.5-3.4 3.2.9 4.6L8 11.5l-4.1 2.3.9-4.6L1.4 6l4.6-.5z" fill={n <= v.rating ? '#f5a524' : '#e3e7ed'} strokeLinejoin="round" style={{ transition: 'fill .25s' }} /></svg>
          </button>
        ))}
      </div>
      {v.rating > 0 && (
        <div style={{ ...col(12), animation: 'vin .35s ease both' }}>
          <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: '.06em', color: MUTED, textAlign: 'center' }}>{good ? 'O QUE VOCÊ MAIS GOSTOU?' : 'O QUE PODEMOS MELHORAR?'}</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 6 }}>
            {tags.map((label, i) => {
              const on = v.rateTags.includes(label);
              return <button key={label} onClick={() => v.setRateTags(on ? v.rateTags.filter(x => x !== label) : [...v.rateTags, label])} style={{ ...chip(on), height: 36, transition: 'background .2s, color .2s', animation: `vpop .45s ${i * 0.04}s cubic-bezier(.34,1.56,.64,1) both` }}>{label}</button>;
            })}
          </div>
          <textarea value={v.rateText} onChange={e => v.setRateText(e.target.value.slice(0, 400))} placeholder="Quer contar mais? (opcional)" style={{ width: '100%', minHeight: 72, border: 'none', outline: 'none', background: '#f5f7fa', borderRadius: 22, padding: '14px 18px', fontSize: 14, lineHeight: 1.5, color: '#0f1729', resize: 'none', boxSizing: 'border-box' }} />
        </div>
      )}
    </div>
  );
}

/* --- Lista de etapas --- */

export function StepList({ v, compact = false }: { v: VelFlow; compact?: boolean }) {
  const { order, flow } = v;
  const doneN = order.filter(k => flow.done.includes(k)).length;
  const next = order.find(k => !flow.done.includes(k));
  return (
    <div style={{ ...col(12), animation: 'vin .35s ease both' }}>
      {!compact && <StepTitle title="Etapas do currículo" meta={sub(`${doneN} de ${order.length} feitas`)} />}
      <div style={{ ...col(2), margin: '0 -6px' }}>
        {order.map((k, i) => {
          const d = flow.done.includes(k), cur = k === next;
          return (
            <button key={k} onClick={() => v.openStep(k, d)} className="vel-hover-soft" style={{ display: 'flex', alignItems: 'center', gap: compact ? 8 : 12, minHeight: compact ? 38 : 46, border: 'none', background: cur || (compact && flow.open && flow.step === k) ? '#f5f9ff' : 'transparent', borderRadius: 999, padding: '0 14px 0 10px', cursor: 'pointer', textAlign: 'left', transition: 'background .2s' }}>
              <span style={{ width: 26, height: 26, borderRadius: '50%', flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', background: d ? BLUE : '#fff', boxShadow: d ? 'none' : cur ? `0 0 0 2px ${BLUE}` : '0 0 0 1.5px #d5dae2', fontSize: 11, fontWeight: 600, color: d ? '#fff' : cur ? BLUE : MUTED }}>{d ? '✓' : i + 1}</span>
              <span style={{ flex: 1, fontSize: 14, color: '#0f1729' }}>{STEP_LABEL[k]}</span>
              <span style={{ fontSize: 12, color: cur ? BLUE : MUTED }}>{d ? 'Editar' : cur ? 'Próxima' : 'Pendente'}</span>
            </button>
          );
        })}
        <button onClick={() => v.openStep('layout', true)} className="vel-hover-soft" style={{ ...pill(false), fontSize: 14 }}>Espaços e fontes · Opcional</button>
        {/* Fora da numeração e da contagem: opcional, não bloqueia o download de ninguém. */}
        <button onClick={() => v.openStep('qr', true)} className="vel-hover-soft" style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 46, border: 'none', background: 'transparent', borderRadius: 999, padding: '0 14px 0 10px', cursor: 'pointer', textAlign: 'left' }}>
          <span style={{ width: 26, height: 26, borderRadius: '50%', flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 0 0 1.5px #d5dae2', fontSize: 15, lineHeight: 1, color: MUTED }}>+</span>
          <span style={{ flex: 1, fontSize: 14, color: '#0f1729' }}>{QR_STEP_LABEL}</span>
          <span style={{ fontSize: 12, color: MUTED }}>Opcional</span>
        </button>
      </div>
      {v.downloadAvailable && (
        <button className="vel-press-sm" onClick={v.openDownload} disabled={!v.canOpenDownload} style={{ ...pill(true), fontSize: compact ? 13 : 15, opacity: v.canOpenDownload ? 1 : .5 }}>
          {v.isPaid ? 'Baixar currículo' : `Baixar currículo · ${formatBRL(v.price)}`}
        </button>
      )}
    </div>
  );
}

/* --- Seleção da etapa atual --- */

export function StepBody({ v, meta }: { v: VelFlow; meta: StepMeta }) {
  const onEnter = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && meta.ok && !v.typing) meta.go?.();
  };
  switch (v.flow.step) {
    case 'layout': return <div style={col(16)}>
      <StepTitle title="Ajustar currículo" meta={meta} />
      <ResumeLayoutCard showHeading={false} resume={v.resume} onChange={scales => v.patchResume(r => ({ ...r, style: withResumeScales(r.style, scales) }), [['style', 'fontScale'], ['style', 'spacingScale'], ['style', 'fitToOnePage']])} />
    </div>;
    case 'attachments': return (
      <div style={col(12)}>
        <StepTitle title="Anexos" meta={sub('Escolha o que deseja adicionar ao currículo')} />
        <OptionCard icon={<Ico d={ICON_CLIP} />} title="Importar currículo" subtitle="PDF, Word ou imagem · preencher com IA" onClick={() => v.openStep('ai')} />
        <OptionCard icon={<Ico d={ICON_BOOK} />} title="Carteira de trabalho" subtitle="Importar experiências do PDF da CTPS Digital" onClick={() => v.openStep('ctps')} />
        <OptionCard icon={<Ico d="M3 3h10v10H3zM3 10l3-3 3 3 2-2 2 2M10 5h.01" />} title="Foto do currículo" subtitle="Adicionar ou trocar sua foto" onClick={() => v.openStep('photo', true)} />
      </div>
    );
    case 'start': return <StepStart v={v} meta={meta} />;
    case 'ai': return <StepImport v={v} meta={meta} kind="ai" />;
    case 'ctps': return <StepImport v={v} meta={meta} kind="ct" />;
    case 'ctpsHelp': return <StepCtpsHelp meta={meta} />;
    case 'name': return <StepName v={v} meta={meta} onEnter={onEnter} />;
    case 'role': return <StepRole v={v} meta={meta} />;
    case 'bin': return <StepBin v={v} meta={meta} />;
    case 'exp': return <StepExp v={v} meta={meta} onEnter={onEnter} />;
    case 'period': return <StepPeriod v={v} meta={meta} />;
    case 'edu': return <StepEdu v={v} meta={meta} />;
    case 'courses': return <StepCourses v={v} meta={meta} />;
    case 'address': return <StepAddress v={v} meta={meta} onEnter={onEnter} />;
    case 'age': return <StepAge v={v} meta={meta} onEnter={onEnter} />;
    case 'marital': return <ChoiceStep v={v} meta={meta} title="Qual o seu estado civil?" field="maritalStatus" step="marital" options={MARITAL_OPTIONS} />;
    case 'cnh': return <ChoiceStep v={v} meta={meta} title="Você tem CNH?" field="cnh" step="cnh" options={CNH_OPTIONS} minWidth={56} />;
    case 'contact': return <StepContact v={v} meta={meta} />;
    case 'qr': return <StepQr v={v} meta={meta} />;
    case 'style': return <StepStyle v={v} meta={meta} />;
    case 'photo': return <StepPhoto v={v} meta={meta} />;
    case 'langs': return <StepLangs v={v} meta={meta} />;
    case 'skills': return <StepSkills v={v} meta={meta} />;
    case 'summary': return <StepSummary v={v} meta={meta} />;
    case 'coupon': return <StepCoupon v={v} meta={meta} />;
    case 'couponTerms': return <StepCouponTerms meta={meta} />;
    case 'pay': return v.checkoutDocument ? <StepTerms v={v} meta={meta} /> : <StepPay v={v} meta={meta} />;
    case 'pix': return <StepPix v={v} meta={meta} />;
    case 'download': return <StepDownload v={v} meta={meta} />;
    case 'ownerChange': return <StepOwnerChange v={v} />;
    case 'rate': return <StepRate v={v} meta={meta} />;
    default: return null;
  }
}
