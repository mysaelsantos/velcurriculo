const greeting = '(?:oi{1,3}|ola|opa|e ai|bom dia|boa tarde|boa noite)(?: vel)?';
const question = '(?:tudo (?:bem|bom|certo)(?: com (?:voce|vc)| contigo)?|como (?:vai(?: voce)?|voce esta|esta voce))';
const socialMessage = new RegExp(`^(?:${greeting}(?: ${question})?|${question})(?: vel)?$`);
const socialQuestion = new RegExp(question);
const thanks = /^(?:muito )?(?:obrigad[oa]|valeu)(?: vel)?(?: (?:ajudou muito|pela ajuda|por ajudar))?$/;
const well = /^(?:estou |to |esta )?tudo (?:otimo|bem|certo|bom)$/;

/** Whole-message social replies. Never consume a greeting followed by an edit. */
export function resolveVelGreetingReply(message: string): string | null {
  const text = message.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[,!?.…]+/g, ' ').replace(/\s+/g, ' ').trim();
  if(thanks.test(text))return 'De nada! Se precisar de outro ajuste no currículo, é só pedir.';
  if(well.test(text)&&text!=='tudo bem'&&text!=='tudo certo'&&text!=='tudo bom')return 'Que bom! Como posso ajudar com seu currículo?';
  if (!socialMessage.test(text)) return null;
  if (socialQuestion.test(text)) return 'Oi! Tudo bem por aqui. Como posso ajudar com seu currículo?';
  const opening = text.startsWith('bom dia') ? 'Bom dia!' : text.startsWith('boa tarde') ? 'Boa tarde!' : text.startsWith('boa noite') ? 'Boa noite!' : 'Oi!';
  return `${opening} Como posso ajudar com seu currículo?`;
}
