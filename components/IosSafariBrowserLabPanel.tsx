import React from 'react';
import type { IosSafariLabMeasurements, IosSafariLabOverlayMode } from '../hooks/useIosSafariBrowserLab';

interface IosSafariBrowserLabPanelProps {
  isActive: boolean;
  mode: IosSafariLabOverlayMode;
  measurements: IosSafariLabMeasurements;
  onModeChange: (mode: IosSafariLabOverlayMode) => void;
}

const MODES: Array<{ value: IosSafariLabOverlayMode; label: string }> = [
  { value: 'page-flow', label: 'pagina em fluxo' },
  { value: 'wizard-runway', label: 'nav agenda' },
  { value: 'flow-modal', label: 'modal em fluxo' },
  { value: 'stable-viewport', label: 'viewport estavel' },
  { value: 'normal', label: 'normal safari' },
];

const formatNumber = (value: number) => Math.round(value).toString();

const IosSafariBrowserLabPanel: React.FC<IosSafariBrowserLabPanelProps> = ({
  isActive,
  mode,
  measurements,
  onModeChange,
}) => {
  if (!isActive) return null;

  return (
    <aside
      className="fixed left-2 top-2 z-[10000] w-[min(92vw,360px)] rounded-xl border border-white/20 bg-slate-950/90 p-2 text-[11px] text-white shadow-2xl backdrop-blur-md"
      data-ios-lab-scroll-allowed
      aria-label="iOS Safari lab"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <strong className="text-[11px] uppercase tracking-[0.14em] text-blue-200">iOS Lab</strong>
        <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px]">
          {measurements.standalone ? 'standalone' : 'browser'}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[10px] text-slate-200">
        <span>scrollY {formatNumber(measurements.scrollY)}</span>
        <span>innerH {formatNumber(measurements.innerHeight)}</span>
        <span>vvH {formatNumber(measurements.visualViewportHeight)}</span>
        <span>vvTop {formatNumber(measurements.visualViewportOffsetTop)}</span>
        <span>safeT {formatNumber(measurements.safeTop)}</span>
        <span>safeB {formatNumber(measurements.safeBottom)}</span>
        <span>modal {measurements.modalRoots}</span>
        <span>{measurements.overlayOpen ? 'overlay on' : 'overlay off'}</span>
        <span className="col-span-2">top {measurements.topSample}</span>
        <span className="col-span-2">bottom {measurements.bottomSample}</span>
        <span>
          navT {measurements.wizardNavTop === null ? '-' : formatNumber(measurements.wizardNavTop)}
        </span>
        <span>
          navB {measurements.wizardNavBottom === null ? '-' : formatNumber(measurements.wizardNavBottom)}
          {measurements.wizardNavNearBottom ? ' *' : ''}
        </span>
      </div>

      <div className="mt-2 grid grid-cols-2 gap-1">
        {MODES.map(item => (
          <button
            key={item.value}
            type="button"
            onClick={() => onModeChange(item.value)}
            className={`rounded-lg px-2 py-1 text-[10px] font-bold leading-tight transition ${
              mode === item.value
                ? 'bg-blue-500 text-white'
                : 'bg-white/10 text-slate-200 hover:bg-white/20'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
    </aside>
  );
};

export default IosSafariBrowserLabPanel;
