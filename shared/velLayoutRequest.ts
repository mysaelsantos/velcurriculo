/** Only a complete layout request is accepted; mixed edits and negations continue to the interpreter. */
export function isSinglePageLayoutRequest(raw: string): boolean {
  let text = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  text = text.replace(/[.!?…]+$/g, '').replace(/^(?:por favor|por gentileza)[, ]+/, '').replace(/^nao,\s*/, '').replace(/[, ]+(?:por favor|por gentileza)$/, '').trim();
  text = text.replace(/^(?:(?:eu )?(?:quero|queria|preciso|gostaria)(?: de)? |(?:voce )?(?:pode|poderia|consegue|conseguiria) |(?:tem como|da para|da pra) )/, '').replace(/^que (?:voce )?/, '').replace(/\bnuma\b/g, 'em uma');
  const document = '(?:(?:o |meu |o meu |esse |este )?(?:curriculo|cv)(?: inteiro)?|tudo)';
  const page = '(?:uma unica|uma|1|uma so) (?:pagina|folha)(?: so| unica| apenas)?';
  const ending = '(?:[, ]+(?:sem (?:apagar|remover|cortar)(?: nada| (?:o )?conteudo)|mantendo (?:todo )?(?:o )?conteudo))?';
  return [
    `(?:deix[ae]r?|coloc(?:ar|a|ue)|ajust(?:ar|a|e)|reduz(?:ir|a)|compact(?:ar|a|e)|encaix(?:ar|a|e)) (?:${document} )?(?:para (?:(?:caber|ficar) (?:em )?)?|em )(?:so |apenas |somente )?${page}`,
    `(?:faca|fazer|faz) (?:${document} )?caber em ${page}`,
    `(?:faca|fazer|faz) caber (?:${document} )?em ${page}`,
    `(?:${document} )?caber em ${page}`,
    `(?:caiba|fique) em ${page}`,
    `${document} (?:(?:caiba|fique) )?em ${page}`,
    `${document} (?:deve|precisa|tem que) (?:ficar|caber) em ${page}`,
    `(?:ajust(?:ar|a|e)|reduz(?:ir|a)|compact(?:ar|a|e)) (?:${document} )?para ${page}`,
  ].some(pattern => new RegExp(`^(?:${pattern})${ending}$`).test(text));
}
