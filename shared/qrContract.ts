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
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 11) return '';
  return `https://wa.me/55${digits}`;
}
