import type { ResumeData } from '../../types';
import { resumeSnapshotKey } from '../../services/resumeSnapshot';
import { trackResumeGenerated } from '../../services/tracker';
import { resumeFileSlug } from '../../shared/resumeFileName';
import { sanitizeVelOpen, type VelEdit, type VelOpen } from '../../shared/velChatEdits';

/**
 * Chamadas de negócio da interface Vel. São as mesmas rotas e o mesmo motor que o `App.tsx`
 * usa — nada aqui altera o motor Canva nem o backend.
 */

/**
 * Identidade de uma versão do currículo, curta o bastante para guardar no navegador.
 *
 * `resumeSnapshotKey` é o JSON inteiro do currículo — foto em base64 incluída. Guardar até 30
 * dessas chaves (versões pagas) mais a da sessão Pix estouraria a cota do localStorage. Aqui
 * vai um hash de 53 bits (cyrb53) mais o tamanho da chave: a mesma regra de "mesma versão",
 * em ~20 caracteres.
 */
export const versionId = (resume: ResumeData) => {
  const key = resumeSnapshotKey(resume);
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < key.length; i++) {
    const ch = key.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)}-${key.length.toString(36)}`;
};

/** Preço exibido antes de o servidor responder. O valor cobrado é sempre o que o servidor devolve. */
export const BASE_PRICE = 5;

export type CouponResult = { ok: true; code: string; discount: number } | { ok: false; message: string };

export async function validateCoupon(code: string, email: string): Promise<CouponResult> {
  const clean = code.trim().toUpperCase();
  if (!clean) return { ok: false, message: 'Digite um código de cupom' };
  try {
    const response = await fetch('/api/coupons/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: clean, email: email.toLowerCase().trim() }),
    });
    const data = await response.json();
    if (!response.ok || !data.valid) return { ok: false, message: data.message || 'Cupom não encontrado' };
    const coupon = data.coupon || {};
    if (coupon.isActive === false) return { ok: false, message: 'Este cupom não está mais ativo' };
    if (coupon.maxUses && coupon.usageCount >= coupon.maxUses) return { ok: false, message: 'Este cupom atingiu o limite de usos' };
    const discount = Number(Number(data.discount || 0).toFixed(2));
    return { ok: true, code: clean, discount };
  } catch {
    return { ok: false, message: 'Erro ao validar cupom. Tente novamente.' };
  }
}

export type PixSession = {
  paymentId: string;
  copyPasteCode: string;
  qrCodeUrl?: string;
  externalReference?: string | null;
  statusSecret?: string | null;
  renderToken?: string | null;
  amount: number;
  snapshotKey: string;
  createdAt: number;
  /** Versão do currículo que foi paga — é ela que sai no download automático. */
  resume?: ResumeData;
};

/** Validade do código mostrada à pessoa (igual ao PixModal de produção). */
export const PIX_TTL_MS = 10 * 60 * 1000;
/**
 * Até quando uma sessão salva ainda é reaberta: os 10 min do código mais a tolerância de
 * produção. Quem pagou e fechou o navegador no fim do prazo volta e encontra o pagamento.
 */
export const PIX_RESTORE_WINDOW_MS = 15 * 60 * 1000;

/* ---------- Sessão Pix que sobrevive ao navegador fechado ---------- */

const PIX_SESSION_KEY = 'vel:pix-session:v1';

export const savePixSession = (session: PixSession) => {
  try { localStorage.setItem(PIX_SESSION_KEY, JSON.stringify(session)); } catch { /* sem espaço: segue só em memória */ }
};

export const clearPixSession = () => {
  try { localStorage.removeItem(PIX_SESSION_KEY); } catch { /* ignore */ }
};

/** Sessão salva ainda dentro da janela de retomada, ou `null` (e a sessão velha é apagada). */
export const readPixSession = (): PixSession | null => {
  try {
    const session = JSON.parse(localStorage.getItem(PIX_SESSION_KEY) || 'null') as PixSession | null;
    if (!session?.paymentId || !session.createdAt) return null;
    if (Date.now() - session.createdAt > PIX_RESTORE_WINDOW_MS) {
      clearPixSession();
      return null;
    }
    return session;
  } catch {
    return null;
  }
};

export async function createPixPayment(resume: ResumeData, couponCode: string | null): Promise<PixSession> {
  const { name, email } = resume.personalInfo;
  const response = await fetch('/api/create-pix-payment', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      coupon: couponCode,
      email,
      firstName: name.split(' ')[0],
      lastName: name.split(' ').slice(1).join(' '),
      resume,
      product: 'pdf',
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.paymentId) throw new Error(data.message || 'Falha ao iniciar o pagamento Pix.');
  return {
    paymentId: data.paymentId,
    copyPasteCode: data.copyPasteCode || '',
    qrCodeUrl: data.qrCodeUrl,
    externalReference: data.externalReference ?? null,
    statusSecret: data.statusSecret ?? null,
    renderToken: data.renderToken ?? null,
    amount: Number(data.amount) || BASE_PRICE,
    snapshotKey: versionId(resume),
    createdAt: Date.now(),
    resume,
  };
}

export async function isPixPaid(session: PixSession): Promise<boolean> {
  try {
    const response = await fetch('/api/get-payment-status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        paymentId: session.paymentId,
        externalReference: session.externalReference || '',
        statusSecret: session.statusSecret || '',
      }),
    });
    const data = await response.json().catch(() => ({}));
    return response.ok && data.status === 'succeeded';
  } catch {
    return false;
  }
}

/* ---------- Versões pagas (para baixar de novo pelo menu) ---------- */

const PAID_KEY = 'vel:paid-snapshots:v1';

export const readPaidSnapshots = (): string[] => {
  try {
    const list = JSON.parse(localStorage.getItem(PAID_KEY) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};

export const rememberPaidSnapshot = (key: string) => {
  try {
    const list = readPaidSnapshots().filter(k => k !== key);
    localStorage.setItem(PAID_KEY, JSON.stringify([key, ...list].slice(0, 30)));
  } catch { /* armazenamento indisponível: vale só para a sessão */ }
};

/* ---------- Meus currículos (mesma chave do app clássico) ---------- */

export type SavedResume = ResumeData & { savedAt: string };

export const readSavedResumes = (): SavedResume[] => {
  try {
    const list = JSON.parse(localStorage.getItem('savedResumes') || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};

export const saveResumeToHistory = (resume: ResumeData) => {
  // Compara sem o `savedAt`: com ele, nenhum item salvo batia com o currículo e a lista
  // acumulava a mesma versão a cada pagamento.
  const key = versionId(resume);
  const list = readSavedResumes().filter(({ savedAt: _savedAt, ...item }) => versionId(item) !== key);
  const next = [...list, { ...resume, savedAt: new Date().toISOString() }];
  try {
    localStorage.setItem('savedResumes', JSON.stringify(next));
  } catch (error) {
    console.error('[Vel] Falha ao salvar currículo:', error);
  }
  return next;
};

/* ---------- Downloads (motor Canva, sem alterações) ---------- */

export type DownloadFormat = 'pdf' | 'docx' | 'png';

const dataUrlToBytes = (dataUrl: string) => {
  const match = /^data:[^;]+;base64,(.+)$/i.exec(dataUrl);
  if (!match) throw new Error('Imagem PNG inválida para download.');
  return Uint8Array.from(atob(match[1]), char => char.charCodeAt(0));
};

const downloadBlob = (blob: Blob, fileName: string) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

export async function downloadResume(resume: ResumeData, format: DownloadFormat) {
  const canva = await import('../../services/canvaPdfDownload');

  if (format === 'docx') {
    const { downloadCanvaResumeDocx } = await import('../../services/canvaDocxExport');
    await downloadCanvaResumeDocx(resume);
  } else if (format === 'pdf') {
    const { documentModel } = await canva.buildCanvaResumeDocument(resume);
    const result = await canva.exportCanvaResumeDocument(documentModel, 'image/jpeg');
    await canva.savePdfFromCanvaExport(result, canva.getCanvaPdfFileName(resume));
  } else {
    const { documentModel } = await canva.buildCanvaResumeDocument(resume);
    const result = await canva.exportCanvaResumeDocument(documentModel, 'image/png');
    const base = `curriculo-${resumeFileSlug(resume.personalInfo.name)}`;
    if (result.pages.length <= 1) {
      downloadBlob(new Blob([dataUrlToBytes(result.pages[0]?.dataUrl || '')], { type: 'image/png' }), `${base}.png`);
    } else {
      const { zipSync } = await import('fflate');
      const files = Object.fromEntries(result.pages.map((page, index) => [`${base}-pagina-${index + 1}.png`, dataUrlToBytes(page.dataUrl)]));
      downloadBlob(new Blob([zipSync(files)], { type: 'application/zip' }), `${base}-png.zip`);
    }
  }
  trackResumeGenerated(resume);
}

export async function sendReview(rating: number, text: string, author: string, email: string) {
  await fetch('/api/reviews', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rating, text, author: author || 'Anônimo', email: email || undefined }),
  }).catch(error => console.warn('[Vel] Avaliação não enviada.', error));
}

/* ---------- Conversa com a Vel (DeepSeek) ---------- */

export type VelChatReply = { reply: string; edits: VelEdit[]; suggestions: string[]; open: VelOpen | null };

/**
 * Pergunta à Vel. A rota é a tarefa `vel_chat` do endpoint de IA. Lança erro em qualquer
 * falha (rede, limite, resposta inválida) para quem chama cair nas respostas fixas.
 */
export async function askVel(message: string, history: Array<{ role: 'user' | 'assistant'; text: string }>, resume: unknown, step: string): Promise<VelChatReply> {
  const response = await fetch('/api/enhance-text', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ task: 'vel_chat', message, history, resume, step }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || typeof data.reply !== 'string') throw new Error(data?.message || `vel_chat ${response.status}`);
  return { reply: data.reply, edits: Array.isArray(data.edits) ? data.edits : [], suggestions: Array.isArray(data.suggestions) ? data.suggestions.filter((x: unknown) => typeof x === 'string') .slice(0, 3) : [], open: sanitizeVelOpen(data.open) };
}
