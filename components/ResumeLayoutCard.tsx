import React, { useEffect, useId, useState } from 'react';
import type { ResumeData } from '../types';
import type { CanvasPageAdjustmentAnalysis } from '../services/canvaDocument';
import { getResumeScales, isLegacyResumeFitEnabled, MIN_RESUME_FONT_SCALE, MIN_RESUME_SPACING_SCALE, type ResumeScales } from '../shared/resumeLayoutSettings';

const blue = '#0056d6';
const button: React.CSSProperties = { border: 0, borderRadius: 999, padding: '11px 16px', fontSize: 13, cursor: 'pointer' };

export default function ResumeLayoutCard({ resume, onChange, showHeading = true }: {
  resume: ResumeData;
  onChange: (scales: ResumeScales) => void;
  showHeading?: boolean;
}) {
  const [mode, setMode] = useState<'spacingScale' | 'fontScale'>('spacingScale');
  const [analysis, setAnalysis] = useState<{ resume: ResumeData; result?: CanvasPageAdjustmentAnalysis; error?: boolean } | null>(null);
  const rangeId = useId();
  const pending = analysis?.resume !== resume;
  const result = pending ? undefined : analysis?.result;
  const legacy = isLegacyResumeFitEnabled(resume.style);
  const scales = legacy && result ? result.scales : getResumeScales(resume.style);
  const minimum = Math.round((mode === 'fontScale' ? MIN_RESUME_FONT_SCALE : MIN_RESUME_SPACING_SCALE) * 100);
  const value = Math.round(scales[mode] * 100);

  useEffect(() => {
    let cancelled = false;
    // Arrastar atualiza a prévia; a busca automática aguarda uma pausa na edição.
    const timer = window.setTimeout(async () => {
      try {
        const { analyzeCanvasPageAdjustment } = await import('../services/canvaDocument');
        if (cancelled) return;
        const result = analyzeCanvasPageAdjustment(resume);
        if (!cancelled) setAnalysis({ resume, result });
      } catch {
        if (!cancelled) setAnalysis({ resume, error: true });
      }
    }, 180);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [resume]);

  const apply = (next: ResumeScales) => onChange(next);
  const message = pending ? 'Conferindo ajuste…'
    : analysis?.error ? 'Não foi possível conferir o ajuste agora. Tente novamente após editar.'
    : result?.rejected ? 'Esse ajuste não pôde ser aplicado com segurança. O tamanho original foi mantido.'
    : result?.pageCount === 1 ? 'Seu currículo está em uma página.'
    : result?.suggestion ? `Seu currículo tem ${result.pageCount} páginas. Pode caber em uma.`
    : `Seu currículo tem ${result?.pageCount || 1} páginas. Ajuste os controles para compactar.`;

  return <section aria-label="Espaços e fontes" data-testid="resume-layout-card" style={{ display: 'flex', flexDirection: 'column', gap: 14, color: '#0f1729' }}>
    {showHeading && <h3 style={{ fontSize: 17, fontWeight: 400, textAlign: 'center', margin: 0 }}>Ajustar currículo</h3>}
    <div role="group" aria-label="O que ajustar" style={{ display: 'flex', justifyContent: 'center', gap: 8 }}>
      {(['spacingScale', 'fontScale'] as const).map(key => <button key={key} type="button" className="vel-press-sm" aria-pressed={mode === key} onClick={() => setMode(key)} style={{ height: 34, border: 'none', borderRadius: 999, padding: '0 14px', fontSize: 12.5, fontWeight: 500, background: mode === key ? blue : '#f2f4f7', color: mode === key ? '#fff' : '#3b4558', cursor: 'pointer' }}>{key === 'spacingScale' ? 'Espaços' : 'Fontes'}</button>)}
    </div>
    <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '8px 4px' }}>
      <label htmlFor={rangeId} style={{ fontSize: 13, color: '#5f6b7f' }}>{mode === 'fontScale' ? 'Fontes' : 'Espaços'}</label>
      <input id={rangeId} type="range" min={minimum} max={100} step={1} value={value}
        disabled={legacy && (pending || Boolean(analysis?.error))} aria-valuetext={value + '% do tamanho original'}
        onChange={event => apply({ ...scales, [mode]: Number(event.target.value) / 100 })}
        style={{ flex: 1, minWidth: 0, height: 28, accentColor: blue, cursor: 'pointer', touchAction: 'pan-y' }} />
      <output htmlFor={rangeId} style={{ minWidth: 35, fontSize: 13, color: '#5f6b7f', fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>{value}%</output>
    </div>
    <p role="status" data-testid="layout-adjustment-status" style={{ margin: 0, fontSize: 12, lineHeight: 1.4, textAlign: 'center', color: '#8a94a6' }}>{message}</p>
    {result?.suggestion && <button type="button" className="vel-press-sm" onClick={() => apply(result.suggestion!)} style={{ height: 50, border: 'none', borderRadius: 999, background: '#f2f4f7', color: blue, fontSize: 14.5, fontWeight: 500, cursor: 'pointer' }}>Ajustar em uma página</button>}
    {(resume.style.fitToOnePage || scales.fontScale !== 1 || scales.spacingScale !== 1) && <button type="button" className="vel-hover-gray" onClick={() => apply({ fontScale: 1, spacingScale: 1 })} style={{ ...button, alignSelf: 'center', padding: '4px 12px', background: 'transparent', color: '#8a94a6', fontSize: 12 }}>Restaurar tamanho original</button>}
  </section>;
}
