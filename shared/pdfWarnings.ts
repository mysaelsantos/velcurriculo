/**
 * Traducao dos avisos do motor servidor para frases uteis ao usuario.
 *
 * Sem isso o PDF sai, por exemplo, sem a foto e sem nenhuma explicacao: os avisos ficavam so
 * em `diagnostics.warnings`, que a interface nunca mostrava.
 *
 * Fica em `shared/` porque tanto o cliente quanto os scripts de auditoria precisam da lista —
 * e a auditoria nao consegue importar `services/pdfService.ts`, que depende de `import.meta.env`.
 */
export const PDF_WARNING_MESSAGES: Record<string, string> = {
  image_too_large: 'A foto era muito pesada e não entrou no PDF. Envie uma imagem menor.',
  image_normalize_failed: 'Não foi possível processar a foto, então o PDF saiu sem ela.',
  unsupported_image_type: 'O formato da foto não é aceito no PDF. Use JPG, PNG ou WebP.',
  unsupported_local_image_type: 'O formato da foto não é aceito no PDF. Use JPG, PNG ou WebP.',
  invalid_data_image: 'A foto enviada está corrompida e não entrou no PDF.',
  image_load_failed: 'Não foi possível carregar a foto, então o PDF saiu sem ela.',
  external_image_blocked: 'Fotos hospedadas em outro site são bloqueadas por segurança e não entram no PDF.'
};

export function describePdfWarningCodes(codes: string[]): string | null {
  const mensagens = codes
    .map(code => PDF_WARNING_MESSAGES[code])
    .filter((mensagem): mensagem is string => Boolean(mensagem));
  if (mensagens.length === 0) return null;
  return [...new Set(mensagens)].join(' ');
}
