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
export const QR_ERROR_CORRECTION = 'M' as const;

/** Alvo minimo de tamanho de modulo impresso, em milimetros. */
export const QR_MIN_MM_PER_MODULE = 0.5;

export function buildLinkedinQrUrl(linkedin?: string): string {
  const value = String(linkedin || '').replace(/\s+/g, ' ').trim();
  if (!value) return '';
  return value.startsWith('http') ? value : `https://${value}`;
}

export function buildWhatsappQrUrl(phone?: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 11) return '';
  return `https://wa.me/55${digits}`;
}
