import { toJpeg, toPng } from 'html-to-image';
import {
  A4_HEIGHT_PX,
  A4_WIDTH_PX,
  isSafariLikeBrowser,
  waitForResumeFonts,
  waitForStablePaint,
} from './resumeLayout';

export type LegacyImageFormat = 'PNG' | 'JPEG';

export interface LegacyPageCapture {
  dataUrl: string;
  format: LegacyImageFormat;
}

const blobToDataUrl = (blob: Blob): Promise<string> => (
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        const [prefix, base64 = ''] = reader.result.split(',');
        const paddedBase64 = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
        resolve(`${prefix},${paddedBase64}`);
      } else {
        reject(new Error('Falha ao normalizar imagem para PDF.'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('Falha ao ler imagem para PDF.'));
    reader.readAsDataURL(blob);
  })
);

const inlinePrintableImages = async (root: HTMLElement) => {
  const images = Array.from(root.querySelectorAll('img')) as HTMLImageElement[];
  const cache = new Map<string, Promise<string | null>>();

  const normalizeSrc = (src: string) => {
    if (!src || src.startsWith('data:') || src.startsWith('blob:')) return null;
    try {
      return new URL(src, window.location.origin).toString();
    } catch {
      return null;
    }
  };

  const loadAsDataUrl = (src: string) => {
    const normalized = normalizeSrc(src);
    if (!normalized) return Promise.resolve(null);
    if (!cache.has(normalized)) {
      cache.set(normalized, fetch(normalized, { cache: 'force-cache' })
        .then(response => {
          if (!response.ok) throw new Error(`Imagem indisponivel: ${normalized}`);
          return response.blob();
        })
        .then(blobToDataUrl)
        .catch(error => {
          console.warn('[PDF] Nao foi possivel embutir imagem:', normalized, error);
          return null;
        }));
    }
    return cache.get(normalized) as Promise<string | null>;
  };

  await Promise.all(images.map(async image => {
    const dataUrl = await loadAsDataUrl(image.getAttribute('src') || '');
    if (dataUrl) {
      image.decoding = 'sync';
      image.loading = 'eager';
      image.removeAttribute('crossorigin');
      image.removeAttribute('srcset');
      image.src = dataUrl;
    }
  }));
};

const decodeImageSource = async (src: string, timeoutMs = 3000) => {
  if (!src) return;
  await new Promise<void>(resolve => {
    const image = new Image();
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, timeoutMs);
    image.onload = finish;
    image.onerror = finish;
    image.decoding = 'sync';
    image.loading = 'eager';
    image.src = src;
    if (typeof image.decode === 'function') {
      image.decode().then(finish).catch(() => undefined);
    }
  });
};

const stabilizeProfilePictureForPrint = async (root: HTMLElement, timeoutMs = 4500) => {
  const profileImages = Array.from(root.querySelectorAll('#profile-pic-img')) as HTMLImageElement[];
  await Promise.all(profileImages.map(async image => {
    const src = image.getAttribute('src') || '';
    if (!src) return;
    image.decoding = 'sync';
    image.loading = 'eager';
    image.removeAttribute('crossorigin');
    await decodeImageSource(src, timeoutMs);
    if (typeof image.decode === 'function') {
      await image.decode().catch(() => undefined);
    }
  }));
};

const waitForPrintableAssets = async (root: HTMLElement, timeoutMs = 4500) => {
  const startedAt = Date.now();
  const images = Array.from(root.querySelectorAll('img')) as HTMLImageElement[];

  await Promise.all(images.map(async image => {
    if (!image.getAttribute('src')) return;

    if (!image.complete || image.naturalWidth === 0) {
      await new Promise<void>(resolve => {
        const remaining = Math.max(1, timeoutMs - (Date.now() - startedAt));
        const timer = window.setTimeout(resolve, remaining);
        const finish = () => {
          window.clearTimeout(timer);
          resolve();
        };
        image.addEventListener('load', finish, { once: true });
        image.addEventListener('error', finish, { once: true });
      });
    }

    if (typeof image.decode === 'function') {
      await image.decode().catch(() => undefined);
    }
  }));

  const qrImages = Array.from(root.querySelectorAll('#qr-code-img, #qr-code-linkedin-img')) as HTMLImageElement[];
  const missingQr = qrImages.some(image => !image.src.startsWith('data:image') || image.naturalWidth === 0);
  if (missingQr && Date.now() - startedAt < timeoutMs) {
    await new Promise(resolve => window.setTimeout(resolve, 250));
  }
};

const forceA4PageBox = (page: HTMLElement) => {
  page.style.width = `${A4_WIDTH_PX}px`;
  page.style.minWidth = `${A4_WIDTH_PX}px`;
  page.style.height = `${A4_HEIGHT_PX}px`;
  page.style.minHeight = `${A4_HEIGHT_PX}px`;
  page.style.boxShadow = 'none';
  page.style.filter = 'none';
  page.style.margin = '0';
  page.style.padding = '0';
  page.style.backgroundColor = '#ffffff';
};

export async function captureLegacyResumePages(printArea: HTMLElement): Promise<LegacyPageCapture[]> {
  const needsSafariOptimizations = isSafariLikeBrowser();
  const pages = Array.from(printArea.querySelectorAll('.resume-page')) as HTMLElement[];
  if (pages.length === 0) throw new Error('Nenhuma pagina encontrada.');

  printArea.style.width = `${A4_WIDTH_PX}px`;
  printArea.style.minWidth = `${A4_WIDTH_PX}px`;
  printArea.style.transform = 'none';
  printArea.style.backgroundColor = '#ffffff';

  await waitForResumeFonts();
  await inlinePrintableImages(printArea);
  await stabilizeProfilePictureForPrint(printArea, needsSafariOptimizations ? 6000 : 4000);
  await waitForPrintableAssets(printArea, needsSafariOptimizations ? 6000 : 4000);
  await waitForStablePaint(2);

  const primaryPixelRatio = needsSafariOptimizations ? 1.5 : 2;
  const fallbackPixelRatio = needsSafariOptimizations ? 1 : 1.5;
  const fallbackQuality = needsSafariOptimizations ? 0.72 : 0.75;
  const captures: LegacyPageCapture[] = [];

  for (const page of pages) {
    forceA4PageBox(page);

    if (needsSafariOptimizations) {
      page.style.transform = 'translateZ(0)';
      await new Promise(resolve => window.setTimeout(resolve, 50));
    }

    const captureOptions = {
      quality: 0.85,
      pixelRatio: primaryPixelRatio,
      backgroundColor: '#ffffff',
      width: A4_WIDTH_PX,
      height: A4_HEIGHT_PX,
      style: {
        width: `${A4_WIDTH_PX}px`,
        height: `${A4_HEIGHT_PX}px`,
        minWidth: `${A4_WIDTH_PX}px`,
        minHeight: `${A4_HEIGHT_PX}px`,
        transform: 'none',
        margin: '0',
        padding: '0',
        backgroundColor: '#ffffff',
      },
    };

    try {
      if (needsSafariOptimizations) {
        await toPng(page, { ...captureOptions, pixelRatio: 1 }).catch(() => '');
        await new Promise(resolve => window.setTimeout(resolve, 250));
      }
      captures.push({
        dataUrl: await toJpeg(page, captureOptions),
        format: 'JPEG',
      });
    } catch (error) {
      console.warn('[PDF] Falha na captura principal, usando fallback.', error);
      captures.push({
        dataUrl: await toJpeg(page, {
          ...captureOptions,
          quality: fallbackQuality,
          pixelRatio: fallbackPixelRatio,
        }),
        format: 'JPEG',
      });
    }
  }

  return captures;
}
