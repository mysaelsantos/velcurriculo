const greeting = '(?:oi|ola|opa|e ai|bom dia|boa tarde|boa noite)';
const question = '(?:tudo (?:bem|bom|certo)(?: com (?:voce|vc))?|como (?:vai(?: voce)?|voce esta|esta voce))';
const socialMessage = new RegExp(`^(?:${greeting}(?: ${question})?|${question})$`);
const socialQuestion = new RegExp(question);

/** Whole-message social replies. Never consume a greeting followed by an edit. */
export function resolveVelGreetingReply(message: string): string | null {
  const text = message.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[,!?.…]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!socialMessage.test(text)) return null;
  if (socialQuestion.test(text)) return 'Oi! Tudo bem por aqui. Como posso ajudar com seu currículo?';
  const opening = text === 'bom dia' ? 'Bom dia!' : text === 'boa tarde' ? 'Boa tarde!' : text === 'boa noite' ? 'Boa noite!' : 'Oi!';
  return `${opening} Como posso ajudar com seu currículo?`;
}
