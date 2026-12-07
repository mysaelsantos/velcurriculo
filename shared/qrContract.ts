/**
 * Contrato unico do QR para os dois motores (Canva no cliente e pdfmake no servidor).
 *
 * Antes cada motor montava a URL e escolhia o nivel de correcao por conta propria, e o mesmo
 * curriculo saia com QRs diferentes. Pior: os dois ficavam ilegiveis, por motivos distintos.
 *
 * Medido em um QR de ~17,5 mm impresso (o tamanho usado nos dois motores), com o piso pratico
 * de leitura por camera de celular em 0,5 mm por modulo:
 *
 * | URL do WhatsApp                     | ECC | modulos | mm/modulo |
 * |-------------------------------------|-----|---------|-----------|
 * | com a mensagem longa (era o padrao) | M   |      45 |     0,382 |
 * | com a mensagem longa                | H   |      57 |     0,309 |  <- motor servidor
 * | mensagem curta sem acento           | M   |      37 |     0,465 |
 * | sem mensagem                        | M   |      25 |     0,688 |  <- adotado
 *
 * A mensagem pre-preenchida custava a legibilidade do proprio QR: um codigo que a camera nao
 * le nao tem valor nenhum. Por isso a URL vai limpa.
 */
import type { ResumeData } from '../types.js';
import { brazilPhone } from './brazilPhone.js';
import { getQrPlatform, MAX_QR_TOTAL, normalizeQrUrl, qrPlatformIconFile } from './qrPlatforms.js';

export const QR_ERROR_CORRECTION = 'M' as const;

/**
 * Pixels por modulo do PNG do QR.
 *
 * Inteiro de proposito: com valor fracionario a borda de cada modulo cai em pixel quebrado e
 * o codigo sai com colunas de larguras diferentes. Foi exatamente esse o defeito do QR do
 * motor servidor, que desenhava o codigo como VETOR — o pdfmake posiciona cada modulo em
 * coordenada fracionaria (54pt / 25 modulos = 2,16pt) e qualquer rasterizador arredonda cada
 * borda para um pixel diferente, deixando o QR visivelmente irregular no zoom de tela.
 */
export const QR_PIXELS_PER_MODULE = 8;

/**
 * PNG do QR com modulo de tamanho inteiro, usado pelos DOIS motores. Devolve `undefined` se
 * o valor nao puder ser codificado, para o chamador decidir o que fazer.
 */
export async function qrPngDataUrl(value: string): Promise<string | undefined> {
  const QRCode = (await import('qrcode')).default;
  return QRCode.toDataURL(value, {
    errorCorrectionLevel: QR_ERROR_CORRECTION,
    margin: 0,
    scale: QR_PIXELS_PER_MODULE,
  }).catch(() => undefined);
}

/** Alvo minimo de tamanho de modulo impresso, em milimetros. */
export const QR_MIN_MM_PER_MODULE = 0.5;

export function buildLinkedinQrUrl(linkedin?: string): string {
  const value = String(linkedin || '').replace(/\s+/g, ' ').trim();
  if (!value) return '';
  return value.startsWith('http') ? value : `https://${value}`;
}

export function buildWhatsappQrUrl(phone?: string): string {
  const parsed=brazilPhone(String(phone||''));
  if(parsed)return `https://wa.me/${parsed.international}`;
  const digits = String(phone || '').replace(/\D/g, '');
  if(!/^[\d\s()+.-]+$/.test(String(phone||''))||String(phone).trim().startsWith('+'))return '';
  if (digits.length < 10 || digits.length > 11) return '';
  return `https://wa.me/55${digits}`;
}

/** Um QR do curriculo, pronto para qualquer motor desenhar. */
export interface QrEntry {
  id: string;
  label: string;
  value: string;
  color: string;
  /** Arquivo do selo, relativo a `public/` (sem barra inicial). */
  icon: string;
}

/**
 * Os QRs que o curriculo tem, na ordem em que aparecem no cartao: LinkedIn, WhatsApp e depois os
 * extras (`qrLinks`) na ordem da pessoa. UMA lista para o motor Canva (cliente) e o pdfmake
 * (servidor): antes cada um montava a sua e so conhecia dois QRs.
 *
 * Teto de `MAX_QR_TOTAL` no total — o excedente (sempre os extras do fim) e ignorado, porque o
 * cartao cresce 87 px por QR e passa a esmagar o texto da pagina 1. Extra com plataforma
 * desconhecida ou URL que nao passa na normalizacao tambem fica de fora: melhor sem o QR do que
 * um QR ilegivel ou apontando para `javascript:` num arquivo pago.
 *
 * Curriculo sem `qrLinks` (todos os antigos) devolve exatamente o que os dois motores
 * devolviam antes.
 */
export function getResumeQrEntries(resume: ResumeData): QrEntry[] {
  const entries: QrEntry[] = [];
  const linkedin = resume.style?.showLinkedinQr !== false ? buildLinkedinQrUrl(resume.personalInfo?.linkedin) : '';
  const whatsapp = resume.style?.showQRCode ? buildWhatsappQrUrl(resume.personalInfo?.whatsappPhone || resume.personalInfo?.phone) : '';
  if (linkedin) entries.push({ id: 'linkedin', label: 'LinkedIn', value: linkedin, color: '#0a66c2', icon: 'linkedin.png' });
  if (whatsapp) entries.push({ id: 'whatsapp', label: 'WhatsApp', value: whatsapp, color: '#22c55e', icon: 'whatsapp.png' });

  const seen = new Set<string>(entries.map(entry => entry.id));
  for (const link of resume.qrLinks ?? []) {
    if(link?.enabled===false)continue;
    const platform = getQrPlatform(link?.platform);
    const normalized = normalizeQrUrl(link?.url ?? '');
    if (!platform || !normalized.url) continue;
    const id = link.id && !seen.has(link.id) ? link.id : `${platform.id}-${entries.length}`;
    seen.add(id);
    entries.push({ id, label: platform.name, value: normalized.url, color: platform.hex, icon: qrPlatformIconFile(platform.id) });
  }
  return entries.slice(0, MAX_QR_TOTAL);
}
