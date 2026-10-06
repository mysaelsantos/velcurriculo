/**
 * Limites de tamanho do pedido de leitura de curriculo (`/api/analyze-resume-pdf`).
 *
 * Os dois lados vivem aqui juntos de proposito. Antes o cliente aceitava ate 4,1 MiB
 * (4.299.161 bytes) e o servidor recusava acima de 4.000.000: um PDF escaneado de ~3,0 a
 * ~3,2 MB virava base64 dentro dessa faixa, passava pela checagem do navegador e voltava
 * 413 do servidor — depois de a pessoa esperar o envio.
 *
 * Regra: CLIENTE <= SERVIDOR < limite de corpo da Vercel (4,5 MB).
 */

/** Teto que o navegador deixa enviar (corpo JSON inteiro, em bytes). */
export const ANALYZE_CLIENT_MAX_PAYLOAD_BYTES = Math.floor(4.1 * 1024 * 1024);

/**
 * Teto padrao do servidor. Fica acima do cliente, para todo envio que o navegador aprova
 * ser aceito, e abaixo dos 4,5 MB em que a Vercel corta o corpo sem mensagem clara.
 * Sobrescrevivel por `ANALYZE_MAX_BODY_BYTES`.
 */
export const ANALYZE_SERVER_MAX_BODY_BYTES = 4_400_000;
