import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PdfRenderResult } from '../types';
import { pdfBase64ToBlob } from '../services/pdfService';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerSrc;

interface PdfPreviewProps {
  result: PdfRenderResult | null;
  currentPage: number;
  scale?: number;
}

const PdfPreview: React.FC<PdfPreviewProps> = ({ result, currentPage, scale = 1 }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState('');
  const [isRendering, setIsRendering] = useState(false);

  const pdfUrl = useMemo(() => {
    if (!result?.pdfBase64) return null;
    const blob = pdfBase64ToBlob(result.pdfBase64);
    return URL.createObjectURL(blob);
  }, [result?.pdfBase64]);

  useEffect(() => {
    return () => {
      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
    };
  }, [pdfUrl]);

  useEffect(() => {
    let cancelled = false;

    const renderPage = async () => {
      if (!pdfUrl || !canvasRef.current) return;
      setError('');
      setIsRendering(true);

      try {
        const pdf = await pdfjsLib.getDocument(pdfUrl).promise;
        const pageNumber = Math.min(Math.max(currentPage, 1), pdf.numPages);
        const page = await pdf.getPage(pageNumber);
        const cssScale = scale;
        const outputScale = Math.max(1, window.devicePixelRatio || 1);
        const viewport = page.getViewport({ scale: cssScale });
        const renderViewport = page.getViewport({ scale: cssScale * outputScale });
        const canvas = canvasRef.current;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Canvas indisponível.');

        canvas.width = Math.floor(renderViewport.width);
        canvas.height = Math.floor(renderViewport.height);
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;

        await page.render({ canvasContext: context, viewport: renderViewport }).promise;
      } catch (err) {
        if (!cancelled) {
          console.error('[PdfPreview]', err);
          setError('Não foi possível renderizar o preview do PDF.');
        }
      } finally {
        if (!cancelled) setIsRendering(false);
      }
    };

    renderPage();

    return () => {
      cancelled = true;
    };
  }, [pdfUrl, currentPage, scale]);

  if (!result) {
    return (
      <div className="w-full h-full min-h-[420px] flex items-center justify-center text-sm text-gray-500">
        Preparando preview do PDF...
      </div>
    );
  }

  if (error) {
    return (
      <div className="w-full h-full min-h-[420px] flex items-center justify-center text-sm text-red-600">
        {error}
      </div>
    );
  }

  return (
    <div className="w-full h-full flex justify-center overflow-auto">
      <div className="relative">
        {isRendering && (
          <div className="absolute inset-0 bg-white/70 backdrop-blur-[1px] flex items-center justify-center text-sm text-gray-500 z-10">
            Atualizando PDF...
          </div>
        )}
        <canvas
          ref={canvasRef}
          className="bg-white rounded-lg shadow-[0_20px_60px_-15px_rgba(0,0,0,0.35)]"
        />
      </div>
    </div>
  );
};

export default PdfPreview;
