/** Public rejection states shared by validation and the coupon card. */
export const COUPON_REJECTIONS = {
  invalid_code: { title: 'Confira o código', message: 'Digite um código de cupom válido.' },
  invalid_email: { title: 'Confira seu e-mail', message: 'Informe um e-mail válido para validar o cupom.' },
  not_found: { title: 'Cupom não encontrado', message: 'Confira o código e tente novamente.' },
  inactive: { title: 'Cupom inativo', message: 'Este cupom não está mais ativo.' },
  limit_reached: { title: 'Limite de usos atingido', message: 'Este cupom atingiu o limite de usos da campanha.' },
  already_used: { title: 'Limite de uso atingido', message: 'Você já utilizou este cupom até o limite permitido para seu cadastro.' },
  not_eligible: { title: 'Cupom indisponível', message: 'Este cupom não está disponível para este currículo.' },
  validation_error: { title: 'Não foi possível validar', message: 'Tente novamente em instantes.' },
} as const;

export type CouponRejectionReason = keyof typeof COUPON_REJECTIONS;
export function isCouponRejectionReason(value: unknown): value is CouponRejectionReason {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(COUPON_REJECTIONS, value);
}

/** The denial conditions are objective; valid offers and consumer rights are preserved. */
export const COUPON_TERMS = [
  { title: 'Condições de uso', text: 'Cada cupom segue as condições divulgadas na campanha, incluindo validade, público e limites de uso. É permitido um cupom por pagamento, sem conversão do desconto em dinheiro.' },
  { title: 'Uso anterior', text: 'Se o sistema identificar que o limite de uso por cliente ou currículo já foi atingido, o cupom será recusado. Um novo cadastro ou uma nova tentativa não renova esse limite.' },
  { title: 'Validação e pagamento', text: 'Validar o código não realiza cobrança nem reserva o cupom. A disponibilidade e o desconto são conferidos novamente ao gerar o pagamento. Confira o valor final antes de pagar.' },
  { title: 'Quando a Vel pode recusar', text: 'A Vel se reserva o direito de recusar cupons inválidos, inativos, com limites esgotados ou utilizados fora das condições da campanha, inclusive em tentativas de uso indevido. Permanecem respeitadas as ofertas válidas e os direitos do consumidor.' },
] as const;
