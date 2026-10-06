export { A4_HEIGHT_MM, A4_HEIGHT_PX, A4_WIDTH_MM, A4_WIDTH_PX } from '../shared/a4.js';

export const RESUME_FONT_FAMILIES = ['Poppins', 'Lato'] as const;

export function isSafariLikeBrowser() {
  if (typeof navigator === 'undefined') return false;
  const isSafari = /^((?!chrome|android).)*safari/i.test(navigator.userAgent);
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
  return isSafari || isIOS;
}

export async function waitForResumeFonts() {
  if (typeof document === 'undefined' || !document.fonts) return;

  const resumeFontsReady = Promise.allSettled([
    document.fonts.load('400 14px Poppins'),
    document.fonts.load('500 14px Poppins'),
    document.fonts.load('600 14px Poppins'),
    document.fonts.load('700 14px Poppins'),
    document.fonts.load('400 14px Lato'),
    document.fonts.load('700 14px Lato'),
  ]).then(() => undefined);
  const timeout = new Promise<void>((resolve) => {
    window.setTimeout(resolve, 3_000);
  });

  await Promise.race([resumeFontsReady, timeout]);
}

export async function waitForStablePaint(frameCount = 2) {
  for (let index = 0; index < frameCount; index += 1) {
    await new Promise(resolve => window.requestAnimationFrame(resolve));
  }
}
