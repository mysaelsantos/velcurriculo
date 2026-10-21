import type { ResumeData } from '../types';
import { withResumeScales } from '../shared/resumeLayoutSettings';
import { analyzeCanvasPageAdjustment, buildCanvasDocument } from './canvaDocument';
import { hasSameCanvasContent, isSafeSinglePageCanvas } from './canvaFitToPage';

export type SinglePageAdjustment = { status: 'adjusted' | 'already-fits' | 'cannot-fit'; resume: ResumeData };

/** Reuses the layout card's search and verifies the resulting page before changing any data. */
export function adjustResumeToSinglePage(resume: ResumeData): SinglePageAdjustment {
  const original = buildCanvasDocument(resume);
  if (isSafeSinglePageCanvas(original)) return { status: 'already-fits', resume };
  const analysis = analyzeCanvasPageAdjustment(resume);
  if (!analysis.suggestion) return { status: 'cannot-fit', resume };
  const next = { ...resume, style: withResumeScales(resume.style, analysis.suggestion) };
  const adjusted = buildCanvasDocument(next);
  if (!isSafeSinglePageCanvas(adjusted) || !hasSameCanvasContent(original, adjusted)) return { status: 'cannot-fit', resume };
  return { status: 'adjusted', resume: next };
}
