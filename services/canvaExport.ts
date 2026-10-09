/// <reference lib="dom" />
import Konva from 'konva';
import type {
  CanvasDocument,
  CanvasGroupNode,
  CanvasIconNode,
  CanvasImageNode,
  CanvasNode,
  CanvasPage,
  CanvasQrGroupNode,
  CanvasTextNode,
} from './canvaDocument.js';
import { hydrateCanvasDocumentAssets } from './canvaDocument.js';
import { getCanvaQrExportMissingAssetId } from './canvaExportAssetIds.js';
import { A4_HEIGHT_PX, A4_WIDTH_PX, waitForResumeFonts, waitForStablePaint } from './resumeLayout.js';

export interface CanvaExportOptions {
  mimeType: 'image/png' | 'image/jpeg';
  pixelRatio?: number;
  quality?: number;
  hiddenNodeTypes?: CanvasNode['type'][];
}

export interface CanvaPageExport {
  dataUrl: string;
  width: number;
  height: number;
}

export interface CanvaExportDiagnostics {
  pageCount: number;
  imageWidth: number;
  imageHeight: number;
  missingAssets: string[];
  overflowNodeIds: string[];
  renderMs: number;
}

export interface CanvaDocumentExport {
  pages: CanvaPageExport[];
  diagnostics: CanvaExportDiagnostics;
}

const imageCache = new Map<string, Promise<HTMLImageElement | null>>();
const EXPORT_IMAGE_TIMEOUT_MS = 12_000;

const blobToDataUrl = (blob: Blob): Promise<string> => (
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Falha ao preparar imagem do Canvas Lab.'));
    reader.onerror = () => reject(reader.error || new Error('Falha ao ler imagem do Canvas Lab.'));
    reader.readAsDataURL(blob);
  })
);

const decodeImage = (src: string): Promise<HTMLImageElement | null> => (
  new Promise(resolve => {
    let settled = false;
    const finish = (image: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(image);
    };
    const timer = window.setTimeout(() => finish(null), EXPORT_IMAGE_TIMEOUT_MS);
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.decoding = 'sync';
    image.loading = 'eager';
    image.onload = async () => {
      if (typeof image.decode === 'function') await image.decode().catch(() => undefined);
      finish(image);
    };
    image.onerror = () => finish(null);
    image.src = src;
  })
);

const loadExportImage = (src: string) => {
  if (!src) return Promise.resolve(null);
  if (!imageCache.has(src)) {
    imageCache.set(src, (async () => {
      if (src.startsWith('data:') || src.startsWith('blob:')) return decodeImage(src);
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), EXPORT_IMAGE_TIMEOUT_MS);
      try {
        const response = await fetch(src, { cache: 'force-cache', signal: controller.signal });
        if (!response.ok) throw new Error(`Imagem indisponivel: ${src}`);
        return decodeImage(await blobToDataUrl(await response.blob()));
      } catch {
        return decodeImage(src);
      } finally {
        window.clearTimeout(timeout);
      }
    })());
  }
  return imageCache.get(src) as Promise<HTMLImageElement | null>;
};

const applyBase = (shape: Konva.Node, node: CanvasNode) => {
  shape.rotation(node.rotation || 0);
  shape.visible(node.visible !== false);
  shape.listening(false);
};

const coverCrop = (image: HTMLImageElement, width: number, height: number) => {
  const targetRatio = width / height;
  const imageRatio = image.width / image.height;
  if (imageRatio > targetRatio) {
    const cropWidth = image.height * targetRatio;
    return { x: (image.width - cropWidth) / 2, y: 0, width: cropWidth, height: image.height };
  }
  const cropHeight = image.width / targetRatio;
  return { x: 0, y: (image.height - cropHeight) / 2, width: image.width, height: cropHeight };
};

const addIconNode = (layer: Konva.Container, node: CanvasIconNode) => {
  const group = new Konva.Group({ x: node.x, y: node.y, width: node.width, height: node.height });
  const scaleX = node.width / node.viewBox[2];
  const scaleY = node.height / node.viewBox[3];
  node.paths.forEach(path => {
    group.add(new Konva.Path({
      data: path,
      scaleX,
      scaleY,
      stroke: node.stroke,
      strokeWidth: node.strokeWidth / Math.max(scaleX, scaleY),
      fill: node.fill,
      lineCap: 'round',
      lineJoin: 'round',
      listening: false,
    }));
  });
  applyBase(group, node);
  layer.add(group);
};

const addTextNode = (layer: Konva.Container, node: CanvasTextNode) => {
  const shape = new Konva.Text({
    x: node.x,
    y: node.y,
    width: node.width,
    height: node.height,
    text: node.text,
    fontFamily: node.fontFamily,
    fontSize: node.fontSize,
    fontStyle: node.fontWeight,
    fill: node.fill,
    lineHeight: node.lineHeight,
    align: node.align || 'left',
    verticalAlign: node.verticalAlign || 'top',
    letterSpacing: node.letterSpacing || 0,
    wrap: 'none',
  });
  applyBase(shape, node);
  layer.add(shape);
};

const addImageNode = async (layer: Konva.Container, node: CanvasImageNode, missingAssets: string[]) => {
  const image = await loadExportImage(node.src);
  const isProfile = node.id === 'profile-image';
  const border = isProfile ? (node.borderWidth || 0) : 0;
  const imageWidth = Math.max(1, node.width - border * 2);
  const imageHeight = Math.max(1, node.height - border * 2);
  if (!image) {
    missingAssets.push(node.id);
    if (isProfile) {
      const fallback = new Konva.Circle({
        x: node.x + node.width / 2,
        y: node.y + node.height / 2,
        radius: node.width / 2,
        fill: node.fallbackFill || '#dbeafe',
        stroke: node.borderColor,
        strokeWidth: border,
        shadowColor: node.shadowColor,
        shadowBlur: node.shadowBlur || 0,
        shadowOffsetY: node.shadowOffsetY || 0,
      });
      applyBase(fallback, node);
      layer.add(fallback);
      return;
    }

    const fallback = new Konva.Rect({
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
      fill: node.fallbackFill || '#dbeafe',
      stroke: isProfile ? node.borderColor : '#ffffff',
      strokeWidth: isProfile ? border : 2,
      cornerRadius: node.cornerRadius || 0,
      shadowColor: isProfile ? node.shadowColor : undefined,
      shadowBlur: isProfile ? node.shadowBlur || 0 : 0,
      shadowOffsetY: isProfile ? node.shadowOffsetY || 0 : 0,
    });
    applyBase(fallback, node);
    layer.add(fallback);
    return;
  }

  const group = new Konva.Group({
    x: node.x,
    y: node.y,
    width: node.width,
    height: node.height,
  });
  if (isProfile) {
    group.add(new Konva.Circle({
      x: node.width / 2,
      y: node.height / 2,
      radius: node.width / 2,
      fill: '#ffffff',
      shadowColor: node.shadowColor,
      shadowBlur: node.shadowBlur || 0,
      shadowOffsetY: node.shadowOffsetY || 0,
      listening: false,
    }));
  }

  const imageGroup = new Konva.Group({
    x: border,
    y: border,
    clipFunc: context => {
      if (!isProfile) {
        context.rect(0, 0, imageWidth, imageHeight);
        return;
      }
      context.beginPath();
      context.arc(imageWidth / 2, imageHeight / 2, Math.min(imageWidth, imageHeight) / 2, 0, Math.PI * 2);
      context.closePath();
    },
  });
  imageGroup.add(new Konva.Image({ image, width: imageWidth, height: imageHeight, crop: node.cropMode === 'cover' ? coverCrop(image, imageWidth, imageHeight) : undefined, listening: false }));
  group.add(imageGroup);
  if (isProfile) {
    group.add(new Konva.Circle({ x: node.width / 2, y: node.height / 2, radius: node.width / 2 - border / 2, stroke: node.borderColor, strokeWidth: border, listening: false }));
  }
  applyBase(group, node);
  layer.add(group);
};

const addQrGroupNode = async (layer: Konva.Container, node: CanvasQrGroupNode, missingAssets: string[]) => {
  const metrics = node.metrics;
  const group = new Konva.Group({ x: node.x, y: node.y });
  group.add(new Konva.Rect({
    width: node.width,
    height: node.height,
    fill: '#ffffff',
    stroke: metrics.borderColor,
    strokeWidth: 1,
    cornerRadius: metrics.radius,
    shadowColor: metrics.shadowColor,
    shadowBlur: metrics.shadowBlur,
    shadowOffsetY: metrics.shadowOffsetY,
  }));

  const step = metrics.qrSize + metrics.gap;
  for (const [index, item] of node.items.entries()) {
    const x = metrics.padding + index * step;
    const icon = await loadExportImage(item.iconSrc);
    if (icon) {
      group.add(new Konva.Image({ image: icon, x: x + (metrics.qrSize - metrics.itemIconSize) / 2, y: metrics.padding, width: metrics.itemIconSize, height: metrics.itemIconSize, listening: false }));
    } else {
      missingAssets.push(getCanvaQrExportMissingAssetId(node.id, item.id, 'icon'));
      group.add(new Konva.Rect({
        x: x + (metrics.qrSize - metrics.itemIconSize) / 2,
        y: metrics.padding,
        width: metrics.itemIconSize,
        height: metrics.itemIconSize,
        fill: '#f8fafc',
        stroke: '#cbd5e1',
        strokeWidth: 1,
        cornerRadius: 3,
        listening: false,
      }));
      group.add(new Konva.Text({
        x: x + (metrics.qrSize - metrics.itemIconSize) / 2,
        y: metrics.padding + 2,
        width: metrics.itemIconSize,
        height: metrics.itemIconSize,
        text: '!',
        fontFamily: 'Poppins',
        fontSize: 13,
        fontStyle: '700',
        fill: '#64748b',
        align: 'center',
        listening: false,
      }));
    }

    const qrSrc = item.qrDataUrl || item.dataUrl;
    const qr = qrSrc ? await loadExportImage(qrSrc) : null;
    if (qr) {
      group.add(new Konva.Image({ image: qr, x, y: metrics.padding + metrics.itemIconSize + metrics.iconToQrGap, width: metrics.qrSize, height: metrics.qrSize, listening: false }));
    } else {
      missingAssets.push(getCanvaQrExportMissingAssetId(node.id, item.id, 'qr'));
      group.add(new Konva.Rect({ x, y: metrics.padding + metrics.itemIconSize + metrics.iconToQrGap, width: metrics.qrSize, height: metrics.qrSize, fill: '#ffffff', stroke: '#111827', strokeWidth: 1 }));
      Array.from({ length: 18 }).forEach((_, cell) => {
        group.add(new Konva.Rect({
          x: x + 4 + (cell % 6) * 9,
          y: metrics.padding + metrics.itemIconSize + metrics.iconToQrGap + 4 + Math.floor(cell / 6) * 12,
          width: cell % 3 === 0 ? 8 : 5,
          height: cell % 2 === 0 ? 8 : 5,
          fill: '#111827',
        }));
      });
    }
  }

  applyBase(group, node);
  layer.add(group);
};

const shouldHideNode = (node: CanvasNode, hiddenNodeTypes?: CanvasNode['type'][]) => (
  Boolean(hiddenNodeTypes?.includes(node.type))
);

const addGroupNode = async (layer: Konva.Container, node: CanvasGroupNode, missingAssets: string[], hiddenNodeTypes?: CanvasNode['type'][]) => {
  const group = new Konva.Group({ x: node.x, y: node.y });
  applyBase(group, node);
  for (const child of node.children) {
    await addNode(group, { ...child, x: child.x, y: child.y }, missingAssets, hiddenNodeTypes);
  }
  layer.add(group);
};

const addNode = async (layer: Konva.Container, node: CanvasNode, missingAssets: string[], hiddenNodeTypes?: CanvasNode['type'][]) => {
  if (node.visible === false) return;
  if (shouldHideNode(node, hiddenNodeTypes)) return;

  if (node.type === 'rect') {
    const shape = new Konva.Rect({
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
      fill: node.fill,
      stroke: node.stroke,
      strokeWidth: node.strokeWidth || 0,
      cornerRadius: node.cornerRadius || 0,
    });
    applyBase(shape, node);
    layer.add(shape);
    return;
  }

  if (node.type === 'line') {
    const shape = new Konva.Line({
      points: [node.x, node.y, node.x + node.width, node.y + node.height],
      stroke: node.stroke,
      strokeWidth: node.strokeWidth,
    });
    applyBase(shape, node);
    layer.add(shape);
    return;
  }

  if (node.type === 'icon') {
    addIconNode(layer, node);
    return;
  }

  if (node.type === 'text') {
    addTextNode(layer, node);
    return;
  }

  if (node.type === 'image') {
    await addImageNode(layer, node, missingAssets);
    return;
  }

  if (node.type === 'qrGroup') {
    await addQrGroupNode(layer, node, missingAssets);
    return;
  }

  await addGroupNode(layer, node, missingAssets, hiddenNodeTypes);
};

const renderCleanPage = async (page: CanvasPage, missingAssets: string[], hiddenNodeTypes?: CanvasNode['type'][]) => {
  const container = document.createElement('div');
  container.style.position = 'fixed';
  container.style.left = '-10000px';
  container.style.top = '0';
  container.style.width = `${A4_WIDTH_PX}px`;
  container.style.height = `${A4_HEIGHT_PX}px`;
  container.style.pointerEvents = 'none';
  document.body.appendChild(container);

  const stage = new Konva.Stage({
    container,
    width: page.width,
    height: page.height,
  });
  const layer = new Konva.Layer({ listening: false });
  stage.add(layer);
  layer.add(new Konva.Rect({ x: 0, y: 0, width: page.width, height: page.height, fill: '#ffffff', listening: false }));

  for (const node of page.nodes) {
    await addNode(layer, node, missingAssets, hiddenNodeTypes);
  }

  layer.draw();
  await waitForStablePaint(2);
  return { stage, container };
};

export async function exportCanvasDocument(documentModel: CanvasDocument, options: CanvaExportOptions): Promise<CanvaDocumentExport> {
  if (typeof document === 'undefined') throw new Error('Export indisponivel fora do navegador.');
  const startedAt = performance.now();
  const hydratedDocument = await hydrateCanvasDocumentAssets(documentModel);
  const missingAssets: string[] = [];
  const pages: CanvaPageExport[] = [];

  await waitForResumeFonts();
  for (const page of hydratedDocument.pages) {
    const { stage, container } = await renderCleanPage(page, missingAssets, options.hiddenNodeTypes);
    try {
      pages.push({
        dataUrl: stage.toDataURL({
          pixelRatio: options.pixelRatio || hydratedDocument.metadata.export.pixelRatio || 2,
          mimeType: options.mimeType,
          quality: options.quality,
        }),
        width: page.width * (options.pixelRatio || hydratedDocument.metadata.export.pixelRatio || 2),
        height: page.height * (options.pixelRatio || hydratedDocument.metadata.export.pixelRatio || 2),
      });
    } finally {
      stage.destroy();
      container.remove();
    }
  }

  return {
    pages,
    diagnostics: {
      pageCount: pages.length,
      imageWidth: pages[0]?.width || 0,
      imageHeight: pages[0]?.height || 0,
      missingAssets,
      overflowNodeIds: hydratedDocument.pages.flatMap(page => page.diagnostics.overflowNodeIds),
      renderMs: Math.round(performance.now() - startedAt),
    },
  };
}

export async function exportCanvasDocumentPage(documentModel: CanvasDocument, pageIndex: number, options: CanvaExportOptions) {
  const result = await exportCanvasDocument({ ...documentModel, pages: [documentModel.pages[pageIndex]] }, options);
  return result.pages[0]?.dataUrl || '';
}
