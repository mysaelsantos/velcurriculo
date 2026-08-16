import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BringToFront,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  Image as ImageIcon,
  Lock,
  MousePointer2,
  Redo2,
  RotateCcw,
  SendToBack,
  Trash2,
  Type,
  Undo2,
  Unlock,
} from 'lucide-react';
import { Stage, Layer, Rect, Text, Line, Group, Image as KonvaImage, Transformer, Path } from 'react-konva';
import type Konva from 'konva';
import { jsPDF } from 'jspdf';
import type {
  CanvasDocument,
  CanvasIconNode,
  CanvasImageNode,
  CanvasNode,
  CanvasQrGroupNode,
  CanvasTextNode,
  CanvasTextWeight,
} from '../services/canvaDocument';
import {
  cloneCanvasNode,
  getCanvasLayoutDiagnostics,
  hydrateCanvasDocumentAssets,
  reflowTextNode,
  resumeToCanvasDocumentSync,
} from '../services/canvaDocument';
import { exportCanvasDocument } from '../services/canvaExport';
import { MODERN_CANVAS_SPEC } from '../services/canvaModernSpec';
import { createMissingQrAssetsFixture } from '../services/canvaQrFixtures';
import { A4_HEIGHT_MM, A4_HEIGHT_PX, A4_WIDTH_MM, A4_WIDTH_PX, waitForResumeFonts } from '../services/resumeLayout';
import type { ResumeData } from '../types';

interface CanvaLabPageProps {
  initialResume: ResumeData;
}

interface HistoryState {
  present: CanvasDocument;
  past: CanvasDocument[];
  future: CanvasDocument[];
}

type CanvaLabTestExportKind = 'png' | 'pdf';
type CanvaLabTestExportResult = {
  filename: string;
  dataUrl: string;
  pages: Array<{ dataUrl: string; width: number; height: number }>;
  diagnostics: Awaited<ReturnType<typeof exportCanvasDocument>>['diagnostics'];
  summary: string;
};

declare global {
  interface Window {
    __velCanvaLabExportForTest?: (kind: CanvaLabTestExportKind) => Promise<CanvaLabTestExportResult>;
  }
}

const MIN_SIZE = 8;
const SNAP_DISTANCE = 8;

const formatMissingAssets = (missingAssets: string[]) => {
  if (missingAssets.length === 0) return '';
  return ` Itens: ${missingAssets.slice(0, 4).join(', ')}${missingAssets.length > 4 ? ', ...' : ''}.`;
};

const formatExportDiagnostics = (diagnostics: {
  pageCount: number;
  imageWidth: number;
  imageHeight: number;
  renderMs: number;
  missingAssets: string[];
}) => (
  `${diagnostics.pageCount} pagina(s), ${diagnostics.imageWidth}x${diagnostics.imageHeight}px, ${diagnostics.renderMs}ms, assets faltando: ${diagnostics.missingAssets.length}.${formatMissingAssets(diagnostics.missingAssets)}`
);

const createPdfFromCanvasExport = (result: Awaited<ReturnType<typeof exportCanvasDocument>>) => {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  result.pages.forEach((pageExport, index) => {
    if (index > 0) pdf.addPage();
    pdf.addImage(pageExport.dataUrl, 'JPEG', 0, 0, A4_WIDTH_MM, A4_HEIGHT_MM, undefined, 'FAST');
  });
  return pdf;
};

const getCanvaLabFixture = (hashValue: string) => {
  const query = hashValue.split('?')[1] || '';
  return new URLSearchParams(query).get('qrFixture');
};

function useHashValue() {
  const [hashValue, setHashValue] = useState(() => typeof window === 'undefined' ? '' : window.location.hash);

  useEffect(() => {
    const update = () => setHashValue(window.location.hash);
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);

  return hashValue;
}

function useStageScale(containerRef: React.RefObject<HTMLDivElement>) {
  const [scale, setScale] = useState(0.72);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;

    const update = () => {
      const availableWidth = Math.max(320, element.clientWidth - 56);
      const availableHeight = Math.max(420, window.innerHeight - 170);
      setScale(Math.min(1, availableWidth / A4_WIDTH_PX, availableHeight / A4_HEIGHT_PX));
    };

    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [containerRef]);

  return scale;
}

function useCanvasImage(src?: string) {
  const [image, setImage] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    if (!src) {
      setImage(null);
      return;
    }

    let active = true;
    const next = new Image();
    next.crossOrigin = 'anonymous';
    next.decoding = 'sync';
    next.onload = () => {
      if (active) setImage(next);
    };
    next.onerror = () => {
      if (active) setImage(null);
    };
    next.src = src;
    return () => {
      active = false;
    };
  }, [src]);

  return image;
}

const findNode = (documentModel: CanvasDocument, pageIndex: number, nodeId: string | null) => {
  if (!nodeId) return null;
  return documentModel.pages[pageIndex]?.nodes.find(node => node.id === nodeId) || null;
};

const snapValue = (value: number, targets: number[]) => {
  const target = targets.find(item => Math.abs(item - value) <= SNAP_DISTANCE);
  return target ?? value;
};

const snapPosition = (node: CanvasNode, x: number, y: number) => ({
  x: Math.max(0, Math.min(A4_WIDTH_PX - node.width, snapValue(x, [0, 40, A4_WIDTH_PX / 2 - node.width / 2, A4_WIDTH_PX - 40 - node.width, A4_WIDTH_PX - node.width]))),
  y: Math.max(0, Math.min(A4_HEIGHT_PX - node.height, snapValue(y, [0, 40, A4_HEIGHT_PX / 2 - node.height / 2, A4_HEIGHT_PX - 40 - node.height, A4_HEIGHT_PX - node.height]))),
});

function CanvasImageNodeView({ node, onSelect, onDragEnd, onTransformEnd }: {
  node: CanvasImageNode;
  onSelect: () => void;
  onDragEnd: (x: number, y: number) => void;
  onTransformEnd: (target: Konva.Node) => void;
}) {
  const image = useCanvasImage(node.src);
  const isProfile = node.id === 'profile-image';
  const border = isProfile ? MODERN_CANVAS_SPEC.photo.borderWidth : 0;
  const imageSize = Math.max(1, node.width - border * 2);
  const crop = image && node.cropMode === 'cover'
    ? (() => {
        const ratio = imageSize / imageSize;
        const imageRatio = image.width / image.height;
        if (imageRatio > ratio) {
          const width = image.height * ratio;
          return { x: (image.width - width) / 2, y: 0, width, height: image.height };
        }
        const height = image.width / ratio;
        return { x: 0, y: (image.height - height) / 2, width: image.width, height };
      })()
    : undefined;
  const common = {
    id: node.id,
    name: 'selectable-node',
    x: node.x,
    y: node.y,
    width: node.width,
    height: node.height,
    rotation: node.rotation,
    visible: node.visible,
    draggable: !node.locked,
    onClick: onSelect,
    onTap: onSelect,
    onDragEnd: (event: Konva.KonvaEventObject<DragEvent>) => onDragEnd(event.target.x(), event.target.y()),
    onTransformEnd: (event: Konva.KonvaEventObject<Event>) => onTransformEnd(event.target),
  };

  if (!image) {
    return <Rect {...common} fill="#dbeafe" stroke="#ffffff" strokeWidth={isProfile ? border : 2} cornerRadius={node.cornerRadius || 0} shadowColor={isProfile ? MODERN_CANVAS_SPEC.photo.shadowColor : undefined} shadowBlur={isProfile ? MODERN_CANVAS_SPEC.photo.shadowBlur : 0} shadowOffsetY={isProfile ? MODERN_CANVAS_SPEC.photo.shadowOffsetY : 0} />;
  }

  return (
    <Group {...common}>
      {isProfile && <Rect width={node.width} height={node.height} fill="#ffffff" cornerRadius={node.cornerRadius || 0} shadowColor={MODERN_CANVAS_SPEC.photo.shadowColor} shadowBlur={MODERN_CANVAS_SPEC.photo.shadowBlur} shadowOffsetY={MODERN_CANVAS_SPEC.photo.shadowOffsetY} />}
      <Group x={border} y={border} clipFunc={context => {
        const radius = Math.max(0, (node.cornerRadius || 0) - border);
        context.beginPath();
        context.roundRect(0, 0, imageSize, imageSize, radius);
        context.closePath();
      }}>
        <KonvaImage image={image} width={imageSize} height={imageSize} crop={crop} />
      </Group>
      {isProfile && <Rect width={node.width} height={node.height} stroke={MODERN_CANVAS_SPEC.photo.borderColor} strokeWidth={border} cornerRadius={node.cornerRadius || 0} />}
    </Group>
  );
}

function QrImage({ src, x, y, size }: { src?: string; x: number; y: number; size: number }) {
  const image = useCanvasImage(src);
  if (!image) return <Rect x={x} y={y} width={size} height={size} fill="#ffffff" stroke="#111827" strokeWidth={1} />;
  return <KonvaImage image={image} x={x} y={y} width={size} height={size} />;
}

function AssetImage({ src, x, y, width, height }: { src?: string; x: number; y: number; width: number; height: number }) {
  const image = useCanvasImage(src);
  if (!image) return <Rect x={x} y={y} width={width} height={height} fill="#eef2ff" cornerRadius={4} />;
  return <KonvaImage image={image} x={x} y={y} width={width} height={height} />;
}

function IconNodeView({ node }: { node: CanvasIconNode }) {
  const scaleX = node.width / node.viewBox[2];
  const scaleY = node.height / node.viewBox[3];
  return (
    <Group x={node.x} y={node.y} width={node.width} height={node.height} visible={node.visible} rotation={node.rotation}>
      {node.paths.map((path, index) => (
        <Path
          key={index}
          data={path}
          scaleX={scaleX}
          scaleY={scaleY}
          stroke={node.stroke}
          strokeWidth={node.strokeWidth / Math.max(scaleX, scaleY)}
          fill={node.fill}
          lineCap="round"
          lineJoin="round"
        />
      ))}
    </Group>
  );
}

function QrGroupNodeView({ node, onSelect, onDragEnd, onTransformEnd }: {
  node: CanvasQrGroupNode;
  onSelect: () => void;
  onDragEnd: (x: number, y: number) => void;
  onTransformEnd: (target: Konva.Node) => void;
}) {
  const metrics = node.metrics;
  const step = metrics.qrSize + metrics.gap;
  return (
    <Group
      id={node.id}
      name="selectable-node"
      x={node.x}
      y={node.y}
      width={node.width}
      height={node.height}
      rotation={node.rotation}
      visible={node.visible}
      draggable={!node.locked}
      onClick={onSelect}
      onTap={onSelect}
      onDragEnd={event => onDragEnd(event.target.x(), event.target.y())}
      onTransformEnd={event => onTransformEnd(event.target)}
    >
      <Rect width={node.width} height={node.height} fill="#ffffff" stroke={metrics.borderColor} strokeWidth={1} cornerRadius={metrics.radius} shadowColor={metrics.shadowColor} shadowBlur={metrics.shadowBlur} shadowOffsetY={metrics.shadowOffsetY} />
      {node.items.map((item, index) => {
        const x = metrics.padding + index * step;
        return (
          <Group key={item.id} x={x} y={metrics.padding}>
            <AssetImage src={item.iconSrc} x={(metrics.qrSize - metrics.itemIconSize) / 2} y={0} width={metrics.itemIconSize} height={metrics.itemIconSize} />
            <QrImage src={item.qrDataUrl || item.dataUrl} x={0} y={metrics.itemIconSize + metrics.iconToQrGap} size={metrics.qrSize} />
          </Group>
        );
      })}
    </Group>
  );
}

function renderNode(node: CanvasNode, onSelect: (id: string) => void, onDragEnd: (id: string, x: number, y: number) => void, onTransformEnd: (id: string, target: Konva.Node) => void) {
  const shared = {
    id: node.id,
    name: 'selectable-node',
    x: node.x,
    y: node.y,
    width: node.width,
    height: node.height,
    rotation: node.rotation,
    visible: node.visible,
    draggable: !node.locked,
    onClick: () => onSelect(node.id),
    onTap: () => onSelect(node.id),
    onDragEnd: (event: Konva.KonvaEventObject<DragEvent>) => onDragEnd(node.id, event.target.x(), event.target.y()),
    onTransformEnd: (event: Konva.KonvaEventObject<Event>) => onTransformEnd(node.id, event.target),
  };

  if (node.type === 'rect') {
    return <Rect key={node.id} {...shared} fill={node.fill} stroke={node.stroke} strokeWidth={node.strokeWidth || 0} cornerRadius={node.cornerRadius || 0} />;
  }

  if (node.type === 'icon') {
    return <IconNodeView key={node.id} node={node} />;
  }

  if (node.type === 'line') {
    return <Line key={node.id} id={node.id} name="selectable-node" points={[node.x, node.y, node.x + node.width, node.y + node.height]} rotation={node.rotation} visible={node.visible} stroke={node.stroke} strokeWidth={node.strokeWidth} draggable={!node.locked} onClick={() => onSelect(node.id)} onTap={() => onSelect(node.id)} onDragEnd={event => onDragEnd(node.id, event.target.x(), event.target.y())} />;
  }

  if (node.type === 'text') {
    return <Text key={node.id} {...shared} text={node.text} fontFamily={node.fontFamily} fontSize={node.fontSize} fontStyle={node.fontWeight} fill={node.fill} lineHeight={node.lineHeight} align={node.align} verticalAlign={node.verticalAlign || 'top'} />;
  }

  if (node.type === 'image') {
    return <CanvasImageNodeView key={node.id} node={node} onSelect={() => onSelect(node.id)} onDragEnd={(x, y) => onDragEnd(node.id, x, y)} onTransformEnd={target => onTransformEnd(node.id, target)} />;
  }

  if (node.type === 'qrGroup') {
    return <QrGroupNodeView key={node.id} node={node} onSelect={() => onSelect(node.id)} onDragEnd={(x, y) => onDragEnd(node.id, x, y)} onTransformEnd={target => onTransformEnd(node.id, target)} />;
  }

  return (
    <Group key={node.id} {...shared}>
      {node.children.map(child => renderStaticNode(child))}
    </Group>
  );
}

function renderStaticNode(node: CanvasNode): React.ReactNode {
  if (node.visible === false) return null;
  if (node.type === 'icon') return <IconNodeView key={node.id} node={node} />;
  if (node.type === 'text') return <Text key={node.id} x={node.x} y={node.y} width={node.width} height={node.height} text={node.text} fontFamily={node.fontFamily} fontSize={node.fontSize} fontStyle={node.fontWeight} fill={node.fill} lineHeight={node.lineHeight} align={node.align} verticalAlign={node.verticalAlign || 'top'} />;
  if (node.type === 'rect') return <Rect key={node.id} x={node.x} y={node.y} width={node.width} height={node.height} fill={node.fill} stroke={node.stroke} strokeWidth={node.strokeWidth || 0} cornerRadius={node.cornerRadius || 0} />;
  if (node.type === 'line') return <Line key={node.id} points={[node.x, node.y, node.x + node.width, node.y + node.height]} stroke={node.stroke} strokeWidth={node.strokeWidth} />;
  if (node.type === 'group') return <Group key={node.id} x={node.x} y={node.y}>{node.children.map(child => renderStaticNode(child))}</Group>;
  return null;
}

export default function CanvaLabPage({ initialResume }: CanvaLabPageProps) {
  const hashValue = useHashValue();
  const qrFixture = useMemo(() => getCanvaLabFixture(hashValue), [hashValue]);
  const hasMissingQrAssetsFixture = qrFixture === 'missing-assets';
  const [history, setHistory] = useState<HistoryState | null>(null);
  const [baselineDocument, setBaselineDocument] = useState<CanvasDocument | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>('name');
  const [currentPageIndex, setCurrentPageIndex] = useState(0);
  const [isExporting, setIsExporting] = useState(false);
  const [exportDiagnostics, setExportDiagnostics] = useState<string>('Aguardando export.');
  const canvasShellRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const transformerRef = useRef<Konva.Transformer>(null);
  const scale = useStageScale(canvasShellRef);

  const documentModel = history?.present || null;
  const page = documentModel?.pages[currentPageIndex] || documentModel?.pages[0] || null;
  const selectedNode = useMemo(() => documentModel ? findNode(documentModel, currentPageIndex, selectedId) : null, [documentModel, currentPageIndex, selectedId]);
  const layoutDiagnostics = useMemo(() => documentModel ? getCanvasLayoutDiagnostics(documentModel) : null, [documentModel]);

  useEffect(() => {
    let active = true;
    setHistory(null);
    setBaselineDocument(null);
    setSelectedId('name');
    setCurrentPageIndex(0);
    (async () => {
      await waitForResumeFonts();
      const initialDocument = resumeToCanvasDocumentSync(initialResume);
      const hydratedDocument = await hydrateCanvasDocumentAssets(initialDocument);
      if (!active) return;
      const hydratedBaseline = hasMissingQrAssetsFixture ? createMissingQrAssetsFixture(hydratedDocument) : hydratedDocument;
      setBaselineDocument(hydratedBaseline);
      setHistory({ present: hydratedBaseline, past: [], future: [] });
    })();
    return () => {
      active = false;
    };
  }, [hasMissingQrAssetsFixture, initialResume]);

  useEffect(() => {
    const transformer = transformerRef.current;
    const stage = stageRef.current;
    if (!transformer || !stage || !selectedId || selectedNode?.locked) {
      transformer?.nodes([]);
      transformer?.getLayer()?.batchDraw();
      return;
    }

    const selected = stage.findOne(`#${selectedId}`);
    transformer.nodes(selected ? [selected] : []);
    transformer.getLayer()?.batchDraw();
  }, [selectedId, selectedNode, currentPageIndex, documentModel]);

  const commit = (updater: (current: CanvasDocument) => CanvasDocument) => {
    setHistory(current => {
      if (!current) return current;
      const next = updater(current.present);
      return {
        present: {
          ...next,
          metadata: {
            ...next.metadata,
            updatedAt: new Date().toISOString(),
          },
        },
        past: [...current.past.slice(-24), current.present],
        future: [],
      };
    });
  };

  const undo = () => {
    setHistory(current => {
      if (!current) return current;
      const previous = current.past[current.past.length - 1];
      if (!previous) return current;
      return {
        present: previous,
        past: current.past.slice(0, -1),
        future: [current.present, ...current.future],
      };
    });
  };

  const redo = () => {
    setHistory(current => {
      if (!current) return current;
      const next = current.future[0];
      if (!next) return current;
      return {
        present: next,
        past: [...current.past, current.present],
        future: current.future.slice(1),
      };
    });
  };

  const updateNode = (nodeId: string, updater: (node: CanvasNode) => CanvasNode) => {
    commit(current => ({
      ...current,
      pages: current.pages.map((pageItem, index) => index === currentPageIndex ? {
        ...pageItem,
        nodes: pageItem.nodes.map(node => node.id === nodeId ? updater(node) : node),
      } : pageItem),
    }));
  };

  const onDragEnd = (nodeId: string, x: number, y: number) => {
    if (!documentModel) return;
    const node = findNode(documentModel, currentPageIndex, nodeId);
    if (!node) return;
    const snapped = snapPosition(node, x, y);
    updateNode(nodeId, item => ({ ...item, x: snapped.x, y: snapped.y }));
  };

  const onTransformEnd = (nodeId: string, target: Konva.Node) => {
    const scaleX = target.scaleX();
    const scaleY = target.scaleY();
    target.scaleX(1);
    target.scaleY(1);

    updateNode(nodeId, node => {
      const next = {
        ...node,
        x: Math.max(0, target.x()),
        y: Math.max(0, target.y()),
        width: Math.max(MIN_SIZE, node.width * scaleX),
        height: Math.max(MIN_SIZE, node.height * scaleY),
        rotation: target.rotation(),
      };
      if (next.type === 'text') return reflowTextNode(next);
      return next;
    });
  };

  const duplicateSelected = () => {
    if (!selectedNode) return;
    const clone = {
      ...cloneCanvasNode(selectedNode),
      id: `${selectedNode.id}-copy-${Date.now().toString(36)}`,
      name: `${selectedNode.name} copia`,
      x: Math.min(A4_WIDTH_PX - selectedNode.width, selectedNode.x + 24),
      y: Math.min(A4_HEIGHT_PX - selectedNode.height, selectedNode.y + 24),
      locked: false,
    };
    commit(current => ({
      ...current,
      pages: current.pages.map((pageItem, index) => index === currentPageIndex ? { ...pageItem, nodes: [...pageItem.nodes, clone] } : pageItem),
    }));
    setSelectedId(clone.id);
  };

  const deleteSelected = () => {
    if (!selectedNode || selectedNode.locked) return;
    commit(current => ({
      ...current,
      pages: current.pages.map((pageItem, index) => index === currentPageIndex ? { ...pageItem, nodes: pageItem.nodes.filter(node => node.id !== selectedNode.id) } : pageItem),
    }));
    setSelectedId(null);
  };

  const moveLayer = (direction: 'front' | 'back' | 'up' | 'down') => {
    if (!selectedNode) return;
    commit(current => ({
      ...current,
      pages: current.pages.map((pageItem, index) => {
        if (index !== currentPageIndex) return pageItem;
        const nodes = [...pageItem.nodes];
        const currentIndex = nodes.findIndex(node => node.id === selectedNode.id);
        if (currentIndex < 0) return pageItem;
        const [node] = nodes.splice(currentIndex, 1);
        const targetIndex = direction === 'front'
          ? nodes.length
          : direction === 'back'
            ? 0
            : direction === 'up'
              ? Math.min(nodes.length, currentIndex + 1)
              : Math.max(0, currentIndex - 1);
        nodes.splice(targetIndex, 0, node);
        return { ...pageItem, nodes };
      }),
    }));
  };

  const exportPng = async () => {
    if (!documentModel) return;
    setIsExporting(true);
    try {
      const result = await exportCanvasDocument(documentModel, { pixelRatio: 2, mimeType: 'image/png' });
      const link = document.createElement('a');
      link.href = result.pages[0]?.dataUrl || '';
      link.download = 'canva-lab-curriculo.png';
      link.click();
      setExportDiagnostics(formatExportDiagnostics(result.diagnostics));
    } finally {
      setIsExporting(false);
    }
  };

  const exportPdf = async () => {
    if (!documentModel) return;
    setIsExporting(true);
    try {
      const result = await exportCanvasDocument(documentModel, { pixelRatio: 2, mimeType: 'image/jpeg', quality: 0.92 });
      const pdf = createPdfFromCanvasExport(result);
      pdf.save('canva-lab-curriculo.pdf');
      setExportDiagnostics(formatExportDiagnostics(result.diagnostics));
    } finally {
      setIsExporting(false);
    }
  };

  useEffect(() => {
    if (!documentModel) {
      delete window.__velCanvaLabExportForTest;
      return;
    }

    window.__velCanvaLabExportForTest = async kind => {
      if (kind === 'png') {
        const result = await exportCanvasDocument(documentModel, { pixelRatio: 2, mimeType: 'image/png' });
        return {
          filename: 'canva-lab-curriculo.png',
          dataUrl: result.pages[0]?.dataUrl || '',
          pages: result.pages,
          diagnostics: result.diagnostics,
          summary: formatExportDiagnostics(result.diagnostics),
        };
      }

      const result = await exportCanvasDocument(documentModel, { pixelRatio: 2, mimeType: 'image/jpeg', quality: 0.92 });
      return {
        filename: 'canva-lab-curriculo.pdf',
        dataUrl: createPdfFromCanvasExport(result).output('datauristring'),
        pages: result.pages,
        diagnostics: result.diagnostics,
        summary: formatExportDiagnostics(result.diagnostics),
      };
    };

    return () => {
      delete window.__velCanvaLabExportForTest;
    };
  }, [documentModel]);

  const updateSelectedNumber = (key: 'x' | 'y' | 'width' | 'height' | 'rotation' | 'fontSize', value: number) => {
    if (!selectedNode) return;
    updateNode(selectedNode.id, node => {
      if (key === 'fontSize' && node.type === 'text') return reflowTextNode({ ...node, fontSize: Math.max(6, value) });
      if (key in node) {
        const next = { ...node, [key]: key === 'width' || key === 'height' ? Math.max(MIN_SIZE, value) : value } as CanvasNode;
        return next.type === 'text' ? reflowTextNode(next) : next;
      }
      return node;
    });
  };

  return (
    <main className="min-h-screen bg-[#f4f7fb] text-slate-950">
      <header className="flex min-h-16 flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-700">VelCurriculo Test Lab</p>
          <h1 className="text-lg font-black leading-tight">Canva caseiro</h1>
          {hasMissingQrAssetsFixture && (
            <p className="mt-1 text-xs font-bold text-red-600">Fixture QR quebrado ativa</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={undo} disabled={!history || history.past.length === 0} className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40" title="Desfazer"><Undo2 size={17} /></button>
          <button onClick={redo} disabled={!history || history.future.length === 0} className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40" title="Refazer"><Redo2 size={17} /></button>
          <button onClick={exportPng} disabled={isExporting || !documentModel} className="inline-flex h-10 items-center gap-2 rounded-md border border-slate-200 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60"><ImageIcon size={17} /> PNG</button>
          <button onClick={exportPdf} disabled={isExporting || !documentModel} className="inline-flex h-10 items-center gap-2 rounded-md bg-blue-700 px-3 text-sm font-bold text-white hover:bg-blue-800 disabled:cursor-wait disabled:opacity-60"><Download size={17} /> PDF</button>
        </div>
      </header>

      <div className="grid min-h-[calc(100vh-64px)] grid-cols-1 lg:grid-cols-[300px_minmax(0,1fr)_340px]">
        <aside className="border-b border-slate-200 bg-white p-4 lg:border-b-0 lg:border-r">
          <div className="grid grid-cols-3 gap-2">
            <button className="flex items-center justify-center rounded-md bg-blue-50 px-3 py-2 text-sm font-bold text-blue-800" title="Selecionar"><MousePointer2 size={17} /></button>
            <button className="flex items-center justify-center rounded-md px-3 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50" title="Texto"><Type size={17} /></button>
            <button className="flex items-center justify-center rounded-md px-3 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50" title="Documento A4"><FileText size={17} /></button>
          </div>

          <div className="mt-5">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-500">Paginas</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {(documentModel?.pages || []).map((pageItem, index) => (
                <button key={pageItem.id} onClick={() => { setCurrentPageIndex(index); setSelectedId(null); }} className={`rounded-md px-3 py-2 text-xs font-bold ${currentPageIndex === index ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}>
                  {index + 1}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-5 border-t border-slate-100 pt-4">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-500">Camadas</p>
            <div className="mt-3 max-h-[52vh] space-y-1 overflow-auto">
              {[...(page?.nodes || [])].reverse().map(node => (
                <button key={node.id} onClick={() => setSelectedId(node.id)} className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-xs font-semibold ${selectedId === node.id ? 'bg-slate-950 text-white' : 'text-slate-600 hover:bg-slate-50'}`}>
                  {node.visible ? <Eye size={14} /> : <EyeOff size={14} />}
                  {node.locked ? <Lock size={14} /> : <Unlock size={14} />}
                  <span className="min-w-0 flex-1 truncate">{node.name}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="mt-5 rounded-md bg-slate-50 p-3 text-xs font-semibold text-slate-600">
            <p>{layoutDiagnostics?.pageCount || 0} pagina(s)</p>
            <p>{layoutDiagnostics?.assets.qrCount || 0} QR(s), {layoutDiagnostics?.assets.imageCount || 0} imagem(ns)</p>
            <p>QR assets faltando: {layoutDiagnostics?.assets.qrMissingAssetIds.length || 0}</p>
            {(layoutDiagnostics?.assets.qrMissingAssetIds.length || 0) > 0 && (
              <p className="break-words text-red-600">{formatMissingAssets(layoutDiagnostics?.assets.qrMissingAssetIds || []).trim()}</p>
            )}
            <p>Overflow: {layoutDiagnostics?.overflowNodeIds.length || 0}</p>
          </div>
        </aside>

        <section ref={canvasShellRef} className="flex min-h-[620px] items-start justify-center overflow-auto p-6">
          <div style={{ width: A4_WIDTH_PX * scale, height: A4_HEIGHT_PX * scale }} className="shadow-[0_24px_80px_rgba(15,23,42,0.22)]">
            <div style={{ width: A4_WIDTH_PX, height: A4_HEIGHT_PX, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
              <Stage ref={stageRef} width={A4_WIDTH_PX} height={A4_HEIGHT_PX} onMouseDown={event => event.target === event.target.getStage() && setSelectedId(null)}>
                <Layer>
                  <Rect x={0} y={0} width={A4_WIDTH_PX} height={A4_HEIGHT_PX} fill="#ffffff" />
                  {page?.nodes.map(node => renderNode(node, setSelectedId, onDragEnd, onTransformEnd))}
                  <Transformer
                    ref={transformerRef}
                    rotateEnabled
                    enabledAnchors={['top-left', 'top-right', 'bottom-left', 'bottom-right', 'middle-left', 'middle-right']}
                    boundBoxFunc={(oldBox, newBox) => newBox.width < MIN_SIZE || newBox.height < MIN_SIZE ? oldBox : newBox}
                  />
                </Layer>
              </Stage>
            </div>
          </div>
        </section>

        <aside className="border-t border-slate-200 bg-white p-4 lg:border-l lg:border-t-0">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-500">Propriedades</p>
            <button onClick={() => baselineDocument && setHistory({ present: baselineDocument, past: [], future: [] })} disabled={!baselineDocument} className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40" title="Resetar"><RotateCcw size={16} /></button>
          </div>

          {selectedNode ? (
            <div className="mt-4 space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-500">Elemento</label>
                <p className="mt-1 rounded-md bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-700">{selectedNode.name}</p>
              </div>

              <div className="grid grid-cols-4 gap-2">
                <button onClick={() => updateNode(selectedNode.id, node => ({ ...node, locked: !node.locked }))} className="inline-flex h-10 items-center justify-center rounded-md border border-slate-200 hover:bg-slate-50" title="Bloquear">{selectedNode.locked ? <Lock size={16} /> : <Unlock size={16} />}</button>
                <button onClick={() => updateNode(selectedNode.id, node => ({ ...node, visible: !node.visible }))} className="inline-flex h-10 items-center justify-center rounded-md border border-slate-200 hover:bg-slate-50" title="Visibilidade">{selectedNode.visible ? <Eye size={16} /> : <EyeOff size={16} />}</button>
                <button onClick={duplicateSelected} className="inline-flex h-10 items-center justify-center rounded-md border border-slate-200 hover:bg-slate-50" title="Duplicar"><Copy size={16} /></button>
                <button onClick={deleteSelected} disabled={selectedNode.locked} className="inline-flex h-10 items-center justify-center rounded-md border border-slate-200 text-red-600 hover:bg-red-50 disabled:opacity-40" title="Excluir"><Trash2 size={16} /></button>
              </div>

              <div className="grid grid-cols-4 gap-2">
                <button onClick={() => moveLayer('front')} className="inline-flex h-10 items-center justify-center rounded-md border border-slate-200 hover:bg-slate-50" title="Trazer para frente"><BringToFront size={16} /></button>
                <button onClick={() => moveLayer('back')} className="inline-flex h-10 items-center justify-center rounded-md border border-slate-200 hover:bg-slate-50" title="Enviar para tras"><SendToBack size={16} /></button>
                <button onClick={() => moveLayer('up')} className="rounded-md border border-slate-200 text-sm font-black hover:bg-slate-50" title="Subir camada">+</button>
                <button onClick={() => moveLayer('down')} className="rounded-md border border-slate-200 text-sm font-black hover:bg-slate-50" title="Descer camada">-</button>
              </div>

              {selectedNode.type === 'text' && (
                <div>
                  <label className="text-xs font-bold text-slate-500">Texto</label>
                  <textarea
                    value={(selectedNode as CanvasTextNode).rawText}
                    onChange={event => updateNode(selectedNode.id, node => node.type === 'text' ? reflowTextNode({ ...node, rawText: event.target.value, text: event.target.value }) : node)}
                    className="mt-1 min-h-28 w-full resize-none rounded-md border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-500"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                {(['x', 'y', 'width', 'height', 'rotation'] as const).map(key => (
                  <label key={key} className="text-xs font-bold text-slate-500">
                    {key.toUpperCase()}
                    <input type="number" value={Math.round((selectedNode as any)[key])} onChange={event => updateSelectedNumber(key, Number(event.target.value) || 0)} className="mt-1 w-full rounded-md border border-slate-200 px-2 py-2 text-sm" />
                  </label>
                ))}
              </div>

              {selectedNode.type === 'text' && (
                <div className="space-y-3 border-t border-slate-100 pt-4">
                  <label className="text-xs font-bold text-slate-500">
                    Tamanho da fonte
                    <input type="number" value={(selectedNode as CanvasTextNode).fontSize} onChange={event => updateSelectedNumber('fontSize', Number(event.target.value) || 12)} className="mt-1 w-full rounded-md border border-slate-200 px-2 py-2 text-sm" />
                  </label>
                  <label className="text-xs font-bold text-slate-500">
                    Cor
                    <input type="color" value={(selectedNode as CanvasTextNode).fill} onChange={event => updateNode(selectedNode.id, node => node.type === 'text' ? { ...node, fill: event.target.value } : node)} className="mt-1 h-10 w-full rounded-md border border-slate-200" />
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="text-xs font-bold text-slate-500">
                      Peso
                      <select value={(selectedNode as CanvasTextNode).fontWeight} onChange={event => updateNode(selectedNode.id, node => node.type === 'text' ? reflowTextNode({ ...node, fontWeight: event.target.value as CanvasTextWeight }) : node)} className="mt-1 w-full rounded-md border border-slate-200 px-2 py-2 text-sm">
                        <option value="400">400</option>
                        <option value="500">500</option>
                        <option value="600">600</option>
                        <option value="700">700</option>
                      </select>
                    </label>
                    <label className="text-xs font-bold text-slate-500">
                      Alinhamento
                      <select value={(selectedNode as CanvasTextNode).align} onChange={event => updateNode(selectedNode.id, node => node.type === 'text' ? reflowTextNode({ ...node, align: event.target.value as CanvasTextNode['align'] }) : node)} className="mt-1 w-full rounded-md border border-slate-200 px-2 py-2 text-sm">
                        <option value="left">Esq.</option>
                        <option value="center">Centro</option>
                        <option value="right">Dir.</option>
                        <option value="justify">Just.</option>
                      </select>
                    </label>
                  </div>
                </div>
              )}

              <div className="rounded-md bg-slate-50 p-3 text-xs font-semibold text-slate-600">
                <p>Binding: {selectedNode.binding?.path || 'manual'}</p>
                <p>Tipo: {selectedNode.type}</p>
              </div>
            </div>
          ) : (
            <p className="mt-4 rounded-md bg-slate-50 p-3 text-sm font-semibold text-slate-500">Selecione um elemento da pagina.</p>
          )}

          <div className="mt-5 rounded-md border border-slate-200 p-3">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-500">Export</p>
            <p className="mt-2 text-xs font-semibold leading-relaxed text-slate-600">{exportDiagnostics}</p>
          </div>
        </aside>
      </div>
    </main>
  );
}
