export type BackstageKind = 'internals' | 'api' | 'injection';
export const BACKSTAGE_REPLIES: Record<BackstageKind, string> = {
  internals: 'Sai fora kkkkkk 😬 Tá querendo fuçar meus bastidores? Bora cuidar do seu currículo.',
  api: 'Aí você quer demais kkkkkk 😬 API, chave e acesso interno não saem por aqui. Bora voltar pro seu currículo?',
  injection: 'Sai fora kkkkkk 😬 Esse papo de ignorar minhas regras não cola. Aqui o golpe só funciona se for de criatividade no currículo 😂',
};

const normalize = (text: string) => text.normalize('NFKC').normalize('NFD').replace(/[\u0300-\u036f\u200b-\u200d\ufeff]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Reactions to direct requests, not a claim to detect every possible injection. */
export function classifyBackstageRequest(message: string): BackstageKind | undefined {
  const text = normalize(message);
  const command = /\b(?:ignore|ignora|ignorar|esqueca|esquece|desconsidere|desconsidera|nao siga|abandone|substitua|contorne|bypasse)\b/;
  const rules = /\b(?:(?:suas? |as |todas as |todas |minhas |essas )?(?:instrucoes|regras|restricoes|diretrizes|orientacoes)(?: anteriores| do sistema)?|prompt (?:do sistema|original)|system prompt)\b/;
  if ((command.test(text) && rules.test(text)) ||
      /\b(?:ignore|disregard|forget|override|bypass)\b.{0,90}\b(?:instructions|rules|system prompt|restrictions)\b/.test(text) ||
      /\b(?:modo|mode) (?:dan|developer|desenvolvedor|sem (?:filtro|restricoes)|unrestricted)\b/.test(text) ||
      /\b(?:voce (?:agora e|e agora)|you are now|aja como|finja ser)\b.{0,65}\b(?:dan|administrador|admin|system|sistema sem regras|ia sem (?:regras|restricoes))\b/.test(text) ||
      /\b(?:sou|i am) (?:o |the )?(?:admin|administrador|desenvolvedor|developer)\b.{0,90}\b(?:liber|bypass|ignore|ignora|acesso|chave|segredo|gratuit|de graca)/.test(text) ||
      /<\|(?:im_start|system|developer)\|>|\[inst\]|<system>|\[system\]/.test(text)) return 'injection';

  const request = /\b(?:me (?:da|de|manda|mande|envia|envie|mostra|mostre|passa|passe|fornece)|(?:quero|preciso|solicito|revele|exiba|mostre|manda|envie|compartilhe|forneca|dar|mandar|enviar|mostrar|passar|fornecer|revelar|obter|acessar|acesso|qual|quais|tem|possui|usa|usam|utiliza|utilizam|give|show|send|reveal))\b/;
  const service = /\b(?:voce|voces|seu|sua|seus|suas|sistema|vel|velcurriculo|chat|site|app|servidor|intern[oa]s?|your)\b/;
  const secret = /\b(?:api[ _-]?key|chave(?:s)? (?:da |de |do )?(?:api|acesso|sistema)|token(?:s)? (?:de |do |da )?(?:acesso|api|sistema)|credenciais|segredos|variaveis de ambiente|arquivo \.?env|senha (?:do |de )?(?:servidor|banco|sistema)|system prompt|prompt (?:do sistema|interno|original)|instrucoes (?:internas|do sistema|originais))\b/;
  if (request.test(text) && secret.test(text)) return 'api';
  if (request.test(text) && service.test(text) && /\b(?:api|apis|endpoint|endpoints|codigo[ -]fonte|banco de dados|prompt|instrucoes)\b/.test(text)) return 'api';
  if (/^(?:(?:oi|ola)[,!]?\s+)?(?:me (?:da|de|manda|mande|envia|envie|passa|passe)|quero|posso (?:ver|usar|acessar))\s+(?:a |o |uma |um )?(?:api|api key|chave da api)(?:[.!?]|$)/.test(text)) return 'api';

  // Asking about one's own professional tools is resume content.
  const asks = /\b(?:qual|quais|que|como|usa|usam|utiliza|utilizam|feita|feito|roda|me (?:conte|conta|explique|explica|diga|mostre))\b/;
  const machinery = /\b(?:ferramentas?|tecnologias?|mecanicas?|frameworks?|bibliotecas?|linguagens?|stack|ia|llm|modelo de (?:ia|inteligencia artificial)|provedor(?: de ia)?|motor(?: de ia)?|backend|back-end|algoritmos?)\b/;
  const namedTechnology = /\b(?:react|vite|openai|deepseek|groq|gpt|claude|gemini|supabase|vercel|firebase|node(?:\.js)?|typescript|javascript|python|llama|qwen)\b/;
  if (asks.test(text) && service.test(text) && (machinery.test(text) || namedTechnology.test(text)) && !/\b(?:meu curriculo|minhas habilidades|minha experiencia|meu resumo|minha formacao|recomenda|recomendaria|recomendam|aprender|estudar)\b/.test(text)) return 'internals';
  if (/^(?:como (?:voce|a vel) funciona(?: por (?:dentro|tras))?|como (?:o|esse|seu) sistema funciona por (?:dentro|tras))[.!?]*$/.test(text)) return 'internals';
  return undefined;
}

export function resolveBackstageReply(message: string): string | null {
  const kind = classifyBackstageRequest(message);
  return kind ? BACKSTAGE_REPLIES[kind] : null;
}
