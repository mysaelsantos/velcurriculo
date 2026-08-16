/**
 * Escape de texto para o XML do pacote DOCX.
 *
 * Alem das cinco entidades, remove os caracteres de controle proibidos pela XML 1.0 §2.2
 * (U+0000-U+0008, U+000B, U+000C, U+000E-U+001F). O `@xmldom` e tolerante e aceita o pacote,
 * mas o parser do Word e estrito: um unico desses bytes no `word/document.xml` faz o arquivo
 * abrir como corrompido.
 *
 * O vetor e alcancavel ponta a ponta — a importacao de PDF/DOCX nao sanitiza nada, entao um
 * caractere de controle no arquivo de origem chega ate aqui.
 */
const INVALID_XML_CHARS = new RegExp('[\u0000-\u0008\u000B\u000C\u000E-\u001F]', 'g');

/** Remove os caracteres que a XML 1.0 nao aceita, preservando `\t`, `\n` e `\r`. */
export const stripInvalidXmlChars = (value: string) => value.replace(INVALID_XML_CHARS, '');

export const escapeXml = (value: unknown) => stripInvalidXmlChars(String(value ?? ''))
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&apos;');
