import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Circle, Group, Image as KonvaImage, Layer, Line, Path, Rect, Stage, Text } from 'react-konva';
import type {
  CanvasDocument,
  CanvasIconNode,
  CanvasImageNode,
  CanvasNode,
  CanvasTextNode,
  CanvasQrGroupNode,
} from '../services/canvaDocument';
import { A4_HEIGHT_PX, A4_WIDTH_PX } from '../services/resumeLayout';
import { getHeaderContrastColors, getReadableAccentColor } from '../services/themeContrast';

interface CanvaDocumentPreviewProps {
  documentModel: CanvasDocument | null;
  currentPage: number;
  showFillHints?: boolean;
  /** Altura real da área da prévia; omitir preserva o enquadramento do editor clássico. */
  fitHeight?: number;
}

function usePreviewScale(containerRef: React.RefObject<HTMLDivElement>, fitHeight?: number) {
  const [scale, setScale] = useState(0.72);

  useLayoutEffect(() => {
    const element = containerRef.current;
    if (!element) return;

    const update = () => {
      const availableWidth = Math.max(fitHeight === undefined ? 280 : 1, element.clientWidth);
      const availableHeight = fitHeight === undefined ? Math.max(420, window.innerHeight - 190) : Math.max(1, fitHeight);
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
  }, [containerRef, fitHeight]);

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

function IconNodeView({ node }: { node: CanvasIconNode }) {
  const scaleX = node.width / node.viewBox[2];
  const scaleY = node.height / node.viewBox[3];
  return (
    <Group x={node.x} y={node.y} width={node.width} height={node.height} visible={node.visible} rotation={node.rotation} listening={false}>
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
          listening={false}
        />
      ))}
    </Group>
  );
}

function CanvasImageNodeView({ node }: { node: CanvasImageNode }) {
  const image = useCanvasImage(node.src);
  const isProfile = node.id === 'profile-image';
  const border = isProfile ? (node.borderWidth || 0) : 0;
  const imageWidth = Math.max(1, node.width - border * 2);
  const imageHeight = Math.max(1, node.height - border * 2);
  const crop = image && node.cropMode === 'cover' ? coverCrop(image, imageWidth, imageHeight) : undefined;

  if (!image) {
    if (isProfile) {
      return (
        <Circle
          x={node.x + node.width / 2}
          y={node.y + node.height / 2}
          radius={node.width / 2}
          rotation={node.rotation}
          visible={node.visible}
          fill={node.fallbackFill || '#dbeafe'}
          stroke={node.borderColor}
          strokeWidth={border}
          shadowColor={node.shadowColor}
          shadowBlur={node.shadowBlur || 0}
          shadowOffsetY={node.shadowOffsetY || 0}
          listening={false}
        />
      );
    }

    return (
      <Rect
        x={node.x}
        y={node.y}
        width={node.width}
        height={node.height}
        rotation={node.rotation}
        visible={node.visible}
        fill={node.fallbackFill || '#dbeafe'}
        stroke={isProfile ? node.borderColor : '#ffffff'}
        strokeWidth={isProfile ? border : 2}
        cornerRadius={node.cornerRadius || 0}
        shadowColor={isProfile ? node.shadowColor : undefined}
        shadowBlur={isProfile ? node.shadowBlur || 0 : 0}
        shadowOffsetY={isProfile ? node.shadowOffsetY || 0 : 0}
        listening={false}
      />
    );
  }

  return (
    <Group x={node.x} y={node.y} width={node.width} height={node.height} rotation={node.rotation} visible={node.visible} listening={false}>
      {isProfile && (
        <Circle
          x={node.width / 2}
          y={node.height / 2}
          radius={node.width / 2}
          fill="#ffffff"
          shadowColor={node.shadowColor}
          shadowBlur={node.shadowBlur || 0}
          shadowOffsetY={node.shadowOffsetY || 0}
          listening={false}
        />
      )}
      <Group
        x={border}
        y={border}
        clipFunc={context => {
          if (!isProfile) {
            context.rect(0, 0, imageWidth, imageHeight);
            return;
          }
          context.beginPath();
          context.arc(imageWidth / 2, imageHeight / 2, Math.min(imageWidth, imageHeight) / 2, 0, Math.PI * 2);
          context.closePath();
        }}
        listening={false}
      >
        <KonvaImage image={image} width={imageWidth} height={imageHeight} crop={crop} listening={false} />
      </Group>
      {isProfile && (
        <Circle
          x={node.width / 2}
          y={node.height / 2}
          radius={node.width / 2 - border / 2}
          stroke={node.borderColor}
          strokeWidth={border}
          listening={false}
        />
      )}
    </Group>
  );
}

function AssetImage({ src, x, y, width, height }: { src?: string; x: number; y: number; width: number; height: number }) {
  const image = useCanvasImage(src);
  if (!image) return <Rect x={x} y={y} width={width} height={height} fill="#eef2ff" cornerRadius={4} listening={false} />;
  return <KonvaImage image={image} x={x} y={y} width={width} height={height} listening={false} />;
}

function QrImage({ src, x, y, size }: { src?: string; x: number; y: number; size: number }) {
  const image = useCanvasImage(src);
  if (!image) return <Rect x={x} y={y} width={size} height={size} fill="#ffffff" stroke="#111827" strokeWidth={1} listening={false} />;
  return <KonvaImage image={image} x={x} y={y} width={size} height={size} listening={false} />;
}

function QrGroupNodeView({ node }: { node: CanvasQrGroupNode }) {
  const metrics = node.metrics;
  const step = metrics.qrSize + metrics.gap;
  return (
    <Group x={node.x} y={node.y} width={node.width} height={node.height} rotation={node.rotation} visible={node.visible} listening={false}>
      <Rect
        width={node.width}
        height={node.height}
        fill="#ffffff"
        stroke={metrics.borderColor}
        strokeWidth={1}
        cornerRadius={metrics.radius}
        shadowColor={metrics.shadowColor}
        shadowBlur={metrics.shadowBlur}
        shadowOffsetY={metrics.shadowOffsetY}
        listening={false}
      />
      {node.items.map((item, index) => {
        const x = metrics.padding + index * step;
        return (
          <Group key={item.id} x={x} y={metrics.padding} listening={false}>
            <AssetImage src={item.iconSrc} x={(metrics.qrSize - metrics.itemIconSize) / 2} y={0} width={metrics.itemIconSize} height={metrics.itemIconSize} />
            <QrImage src={item.qrDataUrl || item.dataUrl} x={0} y={metrics.itemIconSize + metrics.iconToQrGap} size={metrics.qrSize} />
          </Group>
        );
      })}
    </Group>
  );
}

function TextNodeView({ node }: { node: CanvasTextNode }) {
  return <Text key={node.id} x={node.x} y={node.y} width={node.width} height={node.height} rotation={node.rotation} text={node.text} fontFamily={node.fontFamily} fontSize={node.fontSize} fontStyle={node.fontWeight} fill={node.fill} lineHeight={node.lineHeight} align={node.align} verticalAlign={node.verticalAlign || 'top'} letterSpacing={node.letterSpacing || 0} wrap="none" listening={false} />;
}

function renderNode(node: CanvasNode): React.ReactNode {
  if (node.visible === false) return null;

  if (node.type === 'rect') {
    return <Rect key={node.id} x={node.x} y={node.y} width={node.width} height={node.height} rotation={node.rotation} fill={node.fill} stroke={node.stroke} strokeWidth={node.strokeWidth || 0} cornerRadius={node.cornerRadius || 0} listening={false} />;
  }

  if (node.type === 'icon') return <IconNodeView key={node.id} node={node} />;

  if (node.type === 'line') {
    return <Line key={node.id} points={[node.x, node.y, node.x + node.width, node.y + node.height]} rotation={node.rotation} stroke={node.stroke} strokeWidth={node.strokeWidth} listening={false} />;
  }

  if (node.type === 'text') {
    return <TextNodeView key={node.id} node={node} />;
  }

  if (node.type === 'image') return <CanvasImageNodeView key={node.id} node={node} />;
  if (node.type === 'qrGroup') return <QrGroupNodeView key={node.id} node={node} />;

  return (
    <Group key={node.id} x={node.x} y={node.y} width={node.width} height={node.height} rotation={node.rotation} visible={node.visible} listening={false}>
      {node.children.map(child => renderNode(child))}
    </Group>
  );
}

const flattenNodes = (nodes: CanvasNode[]): CanvasNode[] => (
  nodes.flatMap(node => node.type === 'group' ? [node, ...flattenNodes(node.children)] : [node])
);

function GhostText({ x, y, width, label, color, fontSize, fontWeight = 400, fontFamily = 'Poppins', uppercase = false, letterSpacing = 0, align = 'left' }: {
  x: number;
  y: number;
  width: number;
  label: string;
  color: string;
  fontSize: number;
  fontWeight?: 400 | 500 | 600 | 700;
  fontFamily?: 'Poppins' | 'Lato';
  uppercase?: boolean;
  letterSpacing?: number;
  align?: 'left' | 'center' | 'right';
}) {
  return (
    <div
      style={{
        position: 'absolute',
        left: x,
        top: y,
        width,
        color,
        fontFamily: `${fontFamily}, sans-serif`,
        fontSize,
        fontWeight,
        letterSpacing,
        lineHeight: `${Math.round(fontSize * 1.35)}px`,
        textTransform: uppercase ? 'uppercase' : 'none',
        textAlign: align,
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
      }}
    >
      {label}
    </div>
  );
}

function FillHintsOverlay({ documentModel, page, visible }: { documentModel: CanvasDocument | null; page: CanvasDocument['pages'][number] | null; visible: boolean }) {
  const template = documentModel?.theme.template || 'template-modern';
  const themeColor = documentModel?.theme.color || '#002e9e';
  const modernHeaderTextColor = getHeaderContrastColors(themeColor).primary;
  const readableAccentColor = getReadableAccentColor(themeColor);
  const nodes = flattenNodes(page?.nodes || []);
  const has = (id: string) => nodes.some(node => node.id === id || node.id.startsWith(id));
  const hasName = has('name');
  const hasJob = has('job-title');
  const hasContacts = has('contact-');
  const hasPhoto = has('profile-image');
  const hasHeaderContent = hasName || hasJob || hasContacts || hasPhoto;
  const hasBodyContent = has('summary-text') || has('exp-title-') || has('edu-title-') || has('course-title-') || has('languages-text-') || has('skills-pill-text-') || has('skills-text');
  const showNameHint = !hasHeaderContent && !hasBodyContent;
  const isModern = template === 'template-modern';
  const isMinimalist = template === 'template-minimalist';
  const fontFamily = isMinimalist ? 'Lato' : 'Poppins';

  return (
    <div
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        opacity: visible ? 1 : 0,
        transition: 'opacity 700ms ease',
        zIndex: 2,
      }}
    >
      {showNameHint && (
        <>
          {isModern && <div style={{ position: 'absolute', left: 0, top: 0, width: A4_WIDTH_PX, height: 105, background: themeColor }} />}
          <GhostText
            x={40}
            y={isModern ? 31 : isMinimalist ? 40 : 40}
            width={isMinimalist ? 330 : 360}
            label="Seu nome"
            color={isModern ? modernHeaderTextColor : isMinimalist ? 'rgba(17,24,39,0.45)' : readableAccentColor}
            fontFamily={fontFamily}
            fontSize={isMinimalist ? 26 : isModern ? 29 : 32}
            fontWeight={isMinimalist ? 700 : isModern ? 700 : 600}
            uppercase={isMinimalist}
            letterSpacing={isMinimalist ? 2 : 0}
          />
        </>
      )}
    </div>
  );
}

const CanvaDocumentPreview: React.FC<CanvaDocumentPreviewProps> = ({ documentModel, currentPage, showFillHints = false, fitHeight }) => {
  const shellRef = useRef<HTMLDivElement>(null);
  const scale = usePreviewScale(shellRef, fitHeight);
  const pageIndex = Math.max(0, Math.min((documentModel?.pages.length || 1) - 1, currentPage - 1));
  const page = documentModel?.pages[pageIndex] || null;
  const shouldShowFillHints = showFillHints && pageIndex === 0;

  return (
    <div ref={shellRef} className="flex w-full justify-center overflow-visible">
      <div style={{ width: A4_WIDTH_PX * scale, height: A4_HEIGHT_PX * scale }}>
        <div
          style={{
            position: 'relative',
            width: A4_WIDTH_PX,
            height: A4_HEIGHT_PX,
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
          }}
        >
          {!page ? (
            <div className="flex h-full w-full items-center justify-center bg-white text-sm text-gray-500">
              Preparando preview Canva...
            </div>
          ) : (
            <Stage width={A4_WIDTH_PX} height={A4_HEIGHT_PX} listening={false}>
              <Layer listening={false}>
                <Rect x={0} y={0} width={A4_WIDTH_PX} height={A4_HEIGHT_PX} fill="#ffffff" listening={false} />
                {page.nodes.map(node => renderNode(node))}
              </Layer>
            </Stage>
          )}
          <FillHintsOverlay documentModel={documentModel} page={page} visible={shouldShowFillHints} />
        </div>
      </div>
    </div>
  );
};

export default CanvaDocumentPreview;
