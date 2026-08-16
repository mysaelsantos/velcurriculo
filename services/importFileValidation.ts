export const PDF_MIME_TYPE = 'application/pdf';
export const DOCX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const LEGACY_DOC_MIME_TYPE = 'application/msword';
export const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024;

export const SUPPORTED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export const IMPORT_FILE_ACCEPT = [
  PDF_MIME_TYPE,
  '.pdf',
  DOCX_MIME_TYPE,
  '.docx',
  'image/jpeg',
  'image/png',
  'image/webp',
].join(',');

export type ImportFileKind = 'pdf' | 'docx' | 'legacy_doc' | 'image' | 'unsupported_image' | 'unsupported';

const getLowerFileName = (file: File) => file.name.toLowerCase();

const getFileExtension = (file: File) => {
  const name = getLowerFileName(file);
  const dotIndex = name.lastIndexOf('.');
  return dotIndex >= 0 ? name.slice(dotIndex) : '';
};

export const getSupportedImageMimeType = (file: File): string => {
  const mimeType = file.type.toLowerCase();
  if (SUPPORTED_IMAGE_MIME_TYPES.has(mimeType)) return mimeType;

  const extension = getFileExtension(file);
  if (extension === '.jpg' || extension === '.jpeg') return 'image/jpeg';
  if (extension === '.png') return 'image/png';
  if (extension === '.webp') return 'image/webp';

  return '';
};

export const getImportFileKind = (file: File): ImportFileKind => {
  const mimeType = file.type.toLowerCase();
  const extension = getFileExtension(file);

  if (mimeType === PDF_MIME_TYPE || extension === '.pdf') return 'pdf';
  if (mimeType === DOCX_MIME_TYPE || extension === '.docx') return 'docx';
  if (mimeType === LEGACY_DOC_MIME_TYPE || extension === '.doc') return 'legacy_doc';
  if (getSupportedImageMimeType(file)) return 'image';
  if (mimeType.startsWith('image/') || ['.heic', '.heif', '.gif', '.bmp', '.tiff', '.tif', '.svg', '.avif'].includes(extension)) {
    return 'unsupported_image';
  }

  return 'unsupported';
};

export const getImportFileValidationError = (
  file: File,
  options: { maxBytes?: number; pdfOnly?: boolean } = {},
) => {
  const maxBytes = options.maxBytes ?? MAX_IMPORT_FILE_BYTES;
  if (file.size === 0) {
    return 'Arquivo vazio. Selecione um arquivo valido.';
  }

  if (maxBytes > 0 && file.size > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    return `Arquivo muito grande. Envie um arquivo de ate ${maxMb} MB.`;
  }

  const kind = getImportFileKind(file);

  if (options.pdfOnly && kind !== 'pdf') {
    return 'Envie um arquivo PDF valido.';
  }

  if (kind === 'legacy_doc') {
    return 'Arquivos .doc antigos nao sao suportados. Salve ou exporte como .docx ou PDF.';
  }

  if (kind === 'unsupported_image') {
    return 'Formato de imagem nao suportado. Use JPG, PNG ou WEBP.';
  }

  if (kind === 'unsupported') {
    return 'Formato nao suportado. Use PDF, Word (.docx), JPG, PNG ou WEBP.';
  }

  return '';
};
