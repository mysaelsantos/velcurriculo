/** Self-declared job goals. Capture from the original text to preserve spelling. */
export function roleFromDeclaration(text: string): string | undefined {
  const subject = '(?:(?:eu )?(?:estou|t[oô]) (?:procurando|buscando)|(?:eu )?(?:procuro|busco|quero))';
  const patterns = [
    new RegExp(`^(?:(?:o |meu |o meu )?cargo|(?:a |minha |a minha )?(?:fun[cç][aã]o|vaga)) que ${subject} (?:[eé]|eh)\\s*(.*)$`, 'iu'),
    /^(?:(?:o |meu |o meu )?cargo(?: (?:desejado|pretendido))?|(?:a |minha |a minha )?fun[cç][aã]o desejada) (?:[eé]|eh)\s*(.*)$/iu,
    /^(?:eu )?(?:(?:estou|t[oô]) (?:procurando|buscando)|procuro|busco|quero) (?:por )?(?:uma? )?(?:vaga|emprego|oportunidade) (?:de|como|para)\s*(.*)$/iu,
    /^(?:eu )?(?:quero|gostaria de|pretendo) (?:trabalhar|atuar) como\s*(.*)$/iu,
    /^(?:(?:o )?meu )?objetivo(?: profissional)? (?:[eé]|eh) (?:trabalhar|atuar) como\s*(.*)$/iu,
  ];
  for (const pattern of patterns) {
    const match = text.trim().match(pattern);
    if (match) return match[1].replace(/^(?:de|como|para)(?:\s+|$)/iu, '').trim();
  }
  return undefined;
}
