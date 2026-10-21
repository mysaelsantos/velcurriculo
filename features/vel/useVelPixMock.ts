import { useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { ResumeData } from '../../types';
import type { Flow, VelFlow } from './useVelFlow';
import { versionId, type DownloadFormat, type PixSession } from './velServices';
import { createId } from './velModel';
import { PAYMENT_CONFIRMATION_DURATION_MS } from '../../shared/paymentPresentation';

export const PIX_MOCK_TTL_MS = 30_000;
type Mock = {
  expiresAt: number;
  resume: ResumeData;
  flow: Flow;
  pix: PixSession | null;
  pixState: VelFlow['pixState'];
  pixNote: string | null;
  isPaid: boolean;
  dl: VelFlow['dl'];
  rating: number;
  rateTags: string[];
  rateText: string;
};

/** A separate, in-memory flow: no payment proofs, drafts, history or business API calls. */
export function useVelPixMock(base: VelFlow, onActiveChange: (active: boolean) => void) {
  const [mock, setMock] = useState<Mock | null>(null);
  const current = useRef(mock); current.current = mock;
  const original = useRef(base); original.current = base;
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const generation = useRef(0);
  const cancel = () => {
    generation.current++;
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };
  const later = (action: () => void, delay: number) => {
    const epoch = generation.current;
    timers.current.push(setTimeout(() => {
      if (epoch === generation.current && current.current && current.current.expiresAt > Date.now()) action();
    }, delay));
  };
  const stopPixMock = () => {
    cancel(); current.current = null; setMock(null); onActiveChange(false);
    const access = original.current.developerAccess;
    original.current.setWorkspace(access && access.expiresAt > Date.now() ? access : null);
  };
  useEffect(() => () => cancel(), []);
  useEffect(() => {
    if (!mock) return;
    const timer = setTimeout(() => {
      stopPixMock();
      original.current.setToast({ text: 'O acesso de desenvolvedor venceu. A simulação foi encerrada.' });
    }, Math.max(0, mock.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [mock?.expiresAt]);

  const startPix = async () => {
    const active = current.current;
    if (!active || active.expiresAt <= Date.now() || ['creating', 'checking', 'confirmed'].includes(active.pixState)) return;
    cancel();
    setMock(s => s && ({ ...s, pix: null, pixState: 'creating', pixNote: null, isPaid: false, dl: {}, flow: { ...s.flow, step: 'pix', open: true, list: false, dir: 1, rateShown: false } }));
    later(() => {
      const createdAt = Date.now(), paymentId = `mock_${createId()}`;
      const session: PixSession = {
        paymentId, createdAt, amount: original.current.price, snapshotKey: versionId(active.resume), resume: active.resume,
        // Intentionally not a bank payment payload. The real QR generator renders this text.
        copyPasteCode: `VELCURRICULO SIMULACAO SEM VALOR ${paymentId}`,
      };
      setMock(s => s && ({ ...s, pix: session, pixState: 'waiting' }));
      later(() => setMock(s => s?.pix?.paymentId === paymentId && s.pixState === 'waiting'
        ? { ...s, pixState: 'expired', pixNote: 'Código expirado. Gere um novo Pix para continuar a simulação.' } : s), PIX_MOCK_TTL_MS);
    }, 700);
  };
  const startPixMock = () => {
    const access = original.current.developerAccess;
    if (!access || access.expiresAt <= Date.now()) return;
    cancel();
    const resume = structuredClone(original.current.resume);
    // A developer can try the cards before filling a resume; this stays in the sandbox.
    resume.personalInfo.name ||= 'Ana Demonstração';
    resume.personalInfo.email ||= 'demo@example.invalid';
    const initial: Mock = {
      expiresAt: access.expiresAt, resume,
      flow: { ...original.current.flow, phase: 2, view: 'cv', step: 'pix', open: true, list: false, edit: false, dir: 1, rateShown: false },
      pix: null, pixState: 'idle', pixNote: null, isPaid: false, dl: {}, rating: 0, rateTags: [], rateText: '',
    };
    current.current = initial; setMock(initial); onActiveChange(true);
    original.current.setWorkspace(null);
    void startPix();
  };
  const expirePixMock = () => {
    if (current.current?.pixState !== 'waiting') return;
    cancel();
    setMock(s => s && ({ ...s, pixState: 'expired', pixNote: 'Código expirado. Gere um novo Pix para continuar a simulação.' }));
  };
  const payPixMock = () => {
    const active = current.current;
    if (!active?.pix || active.pixState !== 'waiting') return;
    if (Date.now() - active.pix.createdAt >= PIX_MOCK_TTL_MS) { expirePixMock(); return; }
    cancel();
    setMock(s => s && ({ ...s, pixState: 'checking', pixNote: 'Confirmando pagamento simulado…' }));
    later(() => {
      setMock(s => s && ({ ...s, isPaid: true, pixState: 'confirmed', pixNote: null }));
      later(() => {
        setMock(s => s && ({ ...s, pixState: 'idle', pixNote: 'Pagamento simulado confirmado. Preparando o PDF automático…', flow: { ...s.flow, step: 'download', open: true, dir: 1 }, dl: { pdf: 'busy' } }));
        later(() => setMock(s => s && ({ ...s, dl: { ...s.dl, pdf: 'done' }, pixNote: 'PDF automático simulado. Escolha um formato para testar o download e a avaliação.' })), 900);
      }, PAYMENT_CONFIRMATION_DURATION_MS);
    }, 650);
  };
  const checkPix = async () => {
    if (current.current?.pixState !== 'waiting') return;
    setMock(s => s && ({ ...s, pixNote: 'Ainda não recebemos a confirmação. Use “Simular pagamento” para confirmar o Pix.' }));
  };
  const download = async (format: DownloadFormat) => {
    if (!current.current?.isPaid || current.current.dl[format] === 'busy') return;
    setMock(s => s && ({ ...s, dl: { ...s.dl, [format]: 'busy' }, pixNote: `Gerando ${format === 'docx' ? 'Word' : format.toUpperCase()} simulado…` }));
    later(() => {
      setMock(s => s && ({ ...s, dl: { ...s.dl, [format]: 'done' }, pixNote: 'Download simulado concluído. A avaliação aparece a seguir.' }));
      later(() => setMock(s => s && ({ ...s, flow: { ...s.flow, step: 'rate', rateShown: true, open: true, dir: 1 } })), 1000);
    }, 800);
  };
  const fieldSetter = <K extends 'rating' | 'rateTags' | 'rateText'>(key: K): Dispatch<SetStateAction<Mock[K]>> => value => {
    setMock(s => s && ({ ...s, [key]: typeof value === 'function' ? (value as (prior: Mock[K]) => Mock[K])(s[key]) : value }));
  };
  const controls = { pixMockActive: !!mock, startPixMock, stopPixMock, expirePixMock, payPixMock };
  if (!mock) return { ...base, ...controls };
  const setFlow: VelFlow['setFlow'] = value => setMock(s => {
    if (!s) return s;
    const next = typeof value === 'function' ? value(s.flow) : value;
    // All navigation within this sandbox stays in the payment/download cards.
    return { ...s, flow: { ...next, list: false, edit: false, step: ['pay', 'pix', 'download', 'rate'].includes(next.step) ? next.step : s.flow.step } };
  });
  return {
    ...base, ...controls, ...mock, setFlow,
    intro: null, resumeOffer: null, welcomeOffer: null, typing: false, toast: null,
    picker: false, cropping: false, checkoutDocument: null, terms: false,
    agree: true, coupon: '', appliedCoupon: null, couponMsg: null, couponBusy: false,
    canEditFromPreview: false, downloadAvailable: true, canOpenDownload: mock.pixState !== 'confirmed',
    startPix, checkPix, download,
    openDownload: async () => setFlow(f => ({ ...f, step: mock.isPaid ? 'download' : mock.pixState === 'waiting' ? 'pix' : 'pay', open: true })),
    openStep: (...args: Parameters<VelFlow['openStep']>) => { stopPixMock(); original.current.setWorkspace(null); original.current.openStep(...args); },
    openCard: () => {}, runAction: (...args: Parameters<VelFlow['runAction']>) => { stopPixMock(); original.current.setWorkspace(null); original.current.runAction(...args); },
    handleText: async () => { setMock(s => s && ({ ...s, pixNote: 'Encerre a simulação para voltar à conversa e editar seu currículo.' })); return false; },
    hardReset: () => { stopPixMock(); original.current.hardReset(); },
    openSaved: (...args: Parameters<VelFlow['openSaved']>) => { stopPixMock(); original.current.setWorkspace(null); original.current.openSaved(...args); },
    setPersonal: () => {}, setAgree: () => {}, setCoupon: () => {}, applyCoupon: async () => {},
    setTerms: () => {}, setCheckoutDocument: () => {},
    setRating: fieldSetter('rating'), setRateTags: fieldSetter('rateTags'), setRateText: fieldSetter('rateText'),
    finishRate: () => setMock(s => s && ({ ...s, pixNote: 'Avaliação simulada concluída. Você pode testar novamente ou encerrar.', flow: { ...s.flow, step: 'download', open: true, dir: -1 } })),
  };
}
