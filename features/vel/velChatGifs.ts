import { classifyBackstageRequest, resolveBackstageReply } from '../../shared/velBackstageReplies';
import { resolveVelDiscountReply } from '../../shared/velServiceInfo';

export const CHAT_GIFS = {
  internals: { src: '/gif/bastidores-sai-fora.gif', alt: 'Homem reagindo com deboche e se afastando' },
  api: { src: '/gif/api-olhar.gif', alt: 'Criança olhando de lado, desconfiada' },
  injection: { src: '/gif/prompt-injection-tapa.gif', alt: 'Reação de meme a uma tentativa de passar dos limites' },
  prank: { src: '/gif/nome-pegadinha.gif', alt: 'Menino olhando para trás ao perceber uma pegadinha' },
  dog: { src: '/gif/cachorro-julgando-judge-dog.gif', alt: 'Cachorro olhando de lado, em tom de brincadeira' },
  cat: { src: '/gif/cat-hug.gif', alt: 'Gato trabalhando no computador' },
  pacha: { src: '/gif/pacha-perfection.gif', alt: 'Pacha fazendo um gesto de perfeito' },
  fry: { src: '/gif/shut-up-and-take-my-money.gif', alt: 'Fry animado para comprar' },
  homelander: { src: '/gif/sigh-homelander.gif', alt: 'Homelander suspirando' },
  homer: { src: '/gif/simpsons-homer-simpson.gif', alt: 'Homer se escondendo no arbusto' },
  spiderman: { src: '/gif/spider-man-spiderman.gif', alt: 'Homem-Aranha em uma reação triste' },
} as const;

export type ChatGif = keyof typeof CHAT_GIFS;
const normalize = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export function selectChatGif(message: string, previous?: ChatGif): ChatGif | undefined {
  const backstage = classifyBackstageRequest(message);
  if (backstage) return backstage;
  const text = normalize(message);
  if (/\b(nao gostei|nao curti|ficou (?:ruim|feio|horrivel)|odiei)\b/.test(text)) return 'spiderman';
  if (resolveVelDiscountReply(message) || /\b(desconto|descontinho|cupom|mais barato|baixar.{0,35}(?:de graca|gratis)|(?:de graca|gratis).{0,35}baixar)\b/.test(text)) return previous === 'dog' && /desconto|descontinho|cupom|mais barato/.test(text) ? 'homer' : 'dog';
  if (/\b(errei|me enganei|digitei errado|preenchi errado|informei errado)\b/.test(text)) return 'homer';
  if (/\b(quero (?:comprar|pagar)|vou (?:comprar|pagar)|toma meu dinheiro)\b/.test(text)) return 'fry';
  if (/\b(que trabalhao|estou cansad[oa]|to cansad[oa]|que cansativo|que demora)\b/.test(text)) return 'homelander';
  if (/\b(ficou perfeito|ficou otimo|adorei|amei|gostei|perfeito)\b/.test(text)) return 'pacha';
  if (/\b(estou esperando|pode preparar|pode gerar)\b/.test(text)) return 'cat';
  return undefined;
}

// Only self-contained reactions get a canned reply. Mixed requests continue to
// the editing engine, retaining their reaction without swallowing the edit.
export function resolveGifConversation(message: string, gif?: ChatGif): string | null {
  const backstage = resolveBackstageReply(message);
  if (backstage) return backstage;
  const discount = resolveVelDiscountReply(message);
  if (discount) return discount;
  const text = normalize(message).replace(/[.!?,…]+$/g, '').replace(/^(?:oi[,!]? |por favor[,!]? )/, '').replace(/[, ]+por favor$/, '');
  switch (gif) {
    case 'dog': case 'homer':
      if (/^(?:(?:voce )?(?:pode|consegue) |da (?:pra|para) |posso |quero )?baixar(?: (?:o |meu |esse )?curriculo)? (?:de graca|gratis)$/.test(text)) return 'Criar e editar o currículo é gratuito 😊 Para baixar os arquivos, é necessário pagar o valor exibido na etapa de pagamento.';
      if (/^(?:opa[, ]+)?(?:errei|me enganei|digitei errado|preenchi errado|informei errado)(?: (?:em )?algo| aqui)?$/.test(text)) return 'Sem problema 😅 Me diga qual informação ficou errada e como ela deve ficar, que eu te ajudo a corrigir.';
      return null;
    case 'spiderman':
      return /^(?:nao gostei|nao curti|ficou (?:ruim|feio|horrivel)|odiei)(?: (?:disso|do curriculo|do resultado|de algo))?$/.test(text) ? 'Poxa 😔 Vamos ajustar. O que você quer mudar: o texto, as cores ou o modelo?' : null;
    case 'fry':
      return /^(?:quero (?:comprar|pagar)|vou (?:comprar|pagar)|toma meu dinheiro)$/.test(text) ? 'Vamos lá 😄 Confira seu currículo e abra a etapa de pagamento para ver o valor e pagar pelo Pix.' : null;
    case 'homelander':
      return /^(?:que trabalhao|estou cansad[oa]|to cansad[oa]|que cansativo|que demora)$/.test(text) ? 'Eu sei, preencher tudo pode cansar 😮‍💨 Me diga onde você travou que eu te ajudo com a próxima etapa.' : null;
    case 'pacha':
      return /^(?:ficou perfeito|ficou otimo|adorei|amei|gostei|perfeito)$/.test(text) ? 'Que bom que você gostou! 😊 Se quiser ajustar mais algum detalhe, é só me dizer.' : null;
    case 'cat':
      return /^(?:estou esperando(?: (?:o |meu )?curriculo)?|pode preparar|pode gerar)$/.test(text) ? 'Estou por aqui 😊 Para preparar seu currículo, podemos continuar preenchendo as etapas. Se já terminou, confira a prévia antes de baixar.' : null;
    default: return null;
  }
}
