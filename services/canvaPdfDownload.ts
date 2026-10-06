import type { ResumeData } from '../types.js';
import type { CanvasDocument, CanvasLayoutDiagnostics } from './canvaDocument.js';
import type { CanvaDocumentExport } from './canvaExport.js';
import { A4_HEIGHT_MM, A4_WIDTH_MM, waitForResumeFonts } from './resumeLayout.js';
import { resumeFileName } from '../shared/resumeFileName.js';

export type CanvaPdfDownloadResult = {
  documentModel: CanvasDocument;
  layoutDiagnostics: CanvasLayoutDiagnostics;
  exportResult: CanvaDocumentExport;
};

const formatMissingAssets = (missingAssets: string[]) => {
  if (missingAssets.length === 0) return '';
  return ` Itens: ${missingAssets.slice(0, 4).join(', ')}${missingAssets.length > 4 ? ', ...' : ''}.`;
};

export const formatCanvaExportDiagnostics = (diagnostics: CanvaDocumentExport['diagnostics']) => (
  `${diagnostics.pageCount} pagina(s), ${diagnostics.imageWidth}x${diagnostics.imageHeight}px, ${diagnostics.renderMs}ms, assets faltando: ${diagnostics.missingAssets.length}, overflow: ${diagnostics.overflowNodeIds.length}.${formatMissingAssets(diagnostics.missingAssets)}`
);

export const getCanvaPdfFileName = (resume: ResumeData) => resumeFileName(resume.personalInfo?.name, 'pdf');

export async function buildCanvaResumeDocument(resume: ResumeData): Promise<{ documentModel: CanvasDocument; diagnostics: CanvasLayoutDiagnostics }> {
  await waitForResumeFonts();
  const { buildCanvasDocument, getCanvasLayoutDiagnostics, hydrateCanvasDocumentAssets } = await import('./canvaDocument.js');
  const documentModel = await hydrateCanvasDocumentAssets(buildCanvasDocument(resume));
  return {
    documentModel,
    diagnostics: getCanvasLayoutDiagnostics(documentModel),
  };
}

export async function exportCanvaResumeDocument(documentModel: CanvasDocument, mimeType: 'image/png' | 'image/jpeg' = 'image/jpeg') {
  const { exportCanvasDocument } = await import('./canvaExport.js');
  return exportCanvasDocument(documentModel, {
    pixelRatio: 2,
    mimeType,
    quality: mimeType === 'image/jpeg' ? 0.92 : undefined,
  });
}

const imageFormatFromDataUrl = (dataUrl: string) => (
  dataUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG'
);

export async function createPdfDataUrlFromCanvaExport(result: CanvaDocumentExport) {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  result.pages.forEach((pageExport, index) => {
    if (index > 0) pdf.addPage();
    pdf.addImage(pageExport.dataUrl, imageFormatFromDataUrl(pageExport.dataUrl), 0, 0, A4_WIDTH_MM, A4_HEIGHT_MM, undefined, 'FAST');
  });
  return pdf.output('datauristring');
}

export async function savePdfFromCanvaExport(result: CanvaDocumentExport, fileName: string) {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  result.pages.forEach((pageExport, index) => {
    if (index > 0) pdf.addPage();
    pdf.addImage(pageExport.dataUrl, imageFormatFromDataUrl(pageExport.dataUrl), 0, 0, A4_WIDTH_MM, A4_HEIGHT_MM, undefined, 'FAST');
  });
  pdf.save(fileName);
}

export async function downloadCanvaResumePdf(resume: ResumeData, fileName = getCanvaPdfFileName(resume)): Promise<CanvaPdfDownloadResult> {
  const { documentModel, diagnostics } = await buildCanvaResumeDocument(resume);
  const exportResult = await exportCanvaResumeDocument(documentModel, 'image/jpeg');
  await savePdfFromCanvaExport(exportResult, fileName);
  return {
    documentModel,
    layoutDiagnostics: diagnostics,
    exportResult,
  };
}

