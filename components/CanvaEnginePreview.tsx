import React from 'react';
import CanvaDocumentPreview from './CanvaDocumentPreview';
import type { CanvasDocument } from '../services/canvaDocument';

interface CanvaEnginePreviewProps {
  documentModel: CanvasDocument | null;
  currentPage: number;
  showFillHints?: boolean;
  fitHeight?: number;
}

const CanvaEnginePreview: React.FC<CanvaEnginePreviewProps> = ({ documentModel, currentPage, showFillHints = false, fitHeight }) => (
  <CanvaDocumentPreview documentModel={documentModel} currentPage={currentPage} showFillHints={showFillHints} fitHeight={fitHeight} />
);

export default React.memo(CanvaEnginePreview);
