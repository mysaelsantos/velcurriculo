export const buildHashAppUrl = (hashPath: string): string => {
  const cleanPath = hashPath.replace(/^#?\/?/, '');

  if (typeof window === 'undefined') {
    return `#/${cleanPath}`;
  }

  return `${window.location.origin}${window.location.pathname}#/${cleanPath}`;
};

export const copyTextToClipboard = async (text: string): Promise<void> => {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();

  try {
    const copied = document.execCommand('copy');
    if (!copied) {
      throw new Error('Não foi possível copiar o link.');
    }
  } finally {
    document.body.removeChild(textarea);
  }
};
