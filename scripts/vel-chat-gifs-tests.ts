import assert from 'node:assert/strict';
import { CHAT_GIFS, resolveGifConversation, selectChatGif } from '../features/vel/velChatGifs';
import { existsSync } from 'node:fs';
import { resolveVelServiceReply, VEL_DISCOUNT_REPLY } from '../shared/velServiceInfo';

const discounts = [
  'Dá um desconto aí, filho.', 'Me dá um descontinho, por favor!', 'Oi, consegue fazer um desconto pra mim?',
  'Tem como ficar mais barato, amiga?', 'Quero cupom de desconto', 'Quero um cupom', 'Você tem algum cupom?',
  'Me arruma um cupom de desconto aí, chefe!', 'Por favor, me dá um cupom.', 'Tem cupom?', 'Cupom de desconto',
  'Gostaria de um cupom de desconto', 'Preciso de um desconto', 'Dá pra fazer um desconto?',
  'Tem como me dar um desconto?', 'Vel, pode me dar um desconto, por favor?', 'Dá um desconto aí, filho 😂',
  'Como uso o cupom?', 'Como aplicar um cupom de desconto?', 'Tenho um cupom', 'Qual é o cupom de desconto?',
  'Me dá desconto', 'Rola um desconto?', 'E o desconto?', 'Mais desconto', 'Algum desconto', 'Um desconto',
  'Você poderia fazer um descontinho?', 'Pode ficar mais barato?', 'Tem como ficar um pouco mais barato?',
];
for (const message of discounts) {
  const gif = selectChatGif(message);
  const reply = resolveGifConversation(message, gif);
  assert.equal(reply, VEL_DISCOUNT_REPLY, `Pedido de desconto saiu do fluxo local: ${message}`);
  assert.equal(resolveVelServiceReply(message), reply, `Cliente e servidor divergem: ${message}`);
  assert.doesNotMatch(reply, /figurinha|\bgifs?\b|sticker/i);
  assert.ok(gif === 'dog' || gif === 'homer', `Faltou reação: ${message}`);
}
for (const message of [
  'Quero cupom de desconto e adicione Excel', 'Dá um desconto aí, filho. Troque meu cargo para analista.',
  'Me dá desconto e remova meu telefone', 'Quero um cupom, mas meu nome é Ana Silva',
  'Como uso o cupom? E altere meu email para ana@ex.com', 'Tem desconto no curso de Excel?',
  'Trabalhei com cupom de desconto na Loja X', 'Quero trabalhar com desconto de títulos',
  'Não quero desconto', 'Não tenho cupom', 'Meu nome é Cupom de Desconto', 'Adicione cupom nas habilidades',
  'Desconto de imposto', 'Quero desconto no Photoshop', 'Quero desconto de 50% e trocar a cor',
  'O cupom não funciona', 'O desconto não foi aplicado', 'Qual o preço com cupom?', 'Remova meu cupom',
]) {
  assert.equal(resolveGifConversation(message, selectChatGif(message)), null, `Outro assunto ou edição capturado: ${message}`);
  assert.equal(resolveVelServiceReply(message), null, `Resposta do serviço capturou outro pedido: ${message}`);
}

const cases = [
  ['Posso baixar de graça?', 'dog'],
  ['Me dá desconto', 'dog'],
  ['Não gostei', 'spiderman'],
  ['Errei', 'homer'],
  ['Quero pagar', 'fry'],
  ['Que trabalhão', 'homelander'],
  ['Ficou perfeito', 'pacha'],
  ['Estou esperando meu currículo', 'cat'],
] as const;
for (const [message, expected] of cases) {
  assert.equal(selectChatGif(message), expected, message);
  assert.ok(resolveGifConversation(message, expected), `No reply for ${message}`);
}
assert.equal(selectChatGif('Me dá desconto', 'dog'), 'homer');
assert.equal(selectChatGif('Não gostei'), 'spiderman');
assert.equal(selectChatGif('Qual é o preço?'), undefined);
assert.equal(selectChatGif('Sou vendedor'), undefined);
for (const message of ['Não gostei, troque a cor para azul', 'Errei meu nome, coloque Ana Silva', 'Quero desconto e adicione Excel', 'Ficou perfeito, remova meu telefone', 'Quero pagar e mudar o modelo']) {
  assert.equal(resolveGifConversation(message, selectChatGif(message)), null, `Edit swallowed: ${message}`);
}
for (const gif of Object.values(CHAT_GIFS)) assert.ok(existsSync(`public${gif.src}`), `Missing ${gif.src}`);
console.log(`GIF scenarios: all ${Object.keys(CHAT_GIFS).length} assets, discount rotation and mixed editing requests passed.`);
