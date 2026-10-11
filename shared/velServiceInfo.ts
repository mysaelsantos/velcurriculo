import { BASE_PRICE_LABEL } from './paymentPricing.js';
import { resolveVelGreetingReply } from './velConversation.js';

export const VEL_PRICE_REPLY = `Custa ${BASE_PRICE_LABEL}, em um pagamento único por Pix. Você pode baixar essa versão do currículo em PDF, Word e PNG quantas vezes quiser.`;

const PRICE_QUESTIONS = new Set([
  'qual o preco', 'qual e o preco', 'qual o valor', 'qual e o valor',
  'qual o custo', 'qual e o custo', 'quanto custa', 'quanto e',
  'quanto vou pagar', 'quanto eu vou pagar', 'quanto tenho que pagar',
  'quanto eu tenho que pagar', 'quanto preciso pagar', 'quanto devo pagar',
]);

// Match the whole question. An unknown subject or a second request stays in the
// interpretation/conversation flow, so a price answer cannot swallow an edit.
const SERVICE_SUBJECT = / (?:do |de |para |pra )?(?:(?:o |um |meu |esse |este )?curriculo(?: em (?:pdf|word|png|docx))?|velcurriculo|(?:o |esse |este )?servico|(?:o )?download(?: do curriculo)?|baixar(?: (?:o |meu )?curriculo)?(?: em)?(?: (?:pdf|word|png|docx))?|(?:o )?(?:pdf|word|png|docx))$/;

export function resolveVelServiceReply(message: string): string | null {
  const greeting = resolveVelGreetingReply(message);
  if (greeting) return greeting;
  const text = message.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim()
    .replace(/^(?:oi|ola|bom dia|boa tarde|boa noite)[,!]?\s+/, '')
    .replace(/^por favor,?\s+/, '')
    .replace(/[.!?…]+$/, '').trim()
    .replace(/,? por favor$/, '');
  const question = text.replace(SERVICE_SUBJECT, '');
  return PRICE_QUESTIONS.has(question) ? VEL_PRICE_REPLY : null;
}
