import React from 'react';
import CanvaDocumentPreview from './CanvaDocumentPreview';
import type { CanvasDocument } from '../services/canvaDocument';

interface CanvaEnginePreviewProps {
  documentModel: CanvasDocument | null;
  currentPage: number;
  showFillHints?: boolean;
}

const CanvaEnginePreview: React.FC<CanvaEnginePreviewProps> = ({ documentModel, currentPage, showFillHints = false }) => (
  <CanvaDocumentPreview documentModel={documentModel} currentPage={currentPage} showFillHints={showFillHints} />
);

export default CanvaEnginePreview;
