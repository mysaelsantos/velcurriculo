import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, RotateCcw, SlidersHorizontal, X } from 'lucide-react';

export type LiquidGlassNavConfig = {
  gw: number;
  gh: number;
  gr: number;
  blur: number;
  saturation: number;
  brightness: number;
  contrast: number;
  opacity: number;
  tint: number;
  border: number;
  highlight: number;
  shadow: number;
  indicator: number;
};

const LIQUID_NAV_STORAGE_KEY = 'vinnx_liquid_nav_config_blur_v1';
const LIQUID_NAV_PANEL_KEY = 'vinnx_liquid_nav_panel';

export const LIQUID_GLASS_NAV_DEFAULT_CONFIG: LiquidGlassNavConfig = {
  gw: 400,
  gh: 66,
  gr: 33,
  blur: 24,
  saturation: 170,
  brightness: 112,
  contrast: 104,
  opacity: 0.3,
  tint: 0.08,
  border: 0.3,
  highlight: 0.42,
  shadow: 0.28,
  indicator: 0.34,
};

type LiquidNavControl = {
  key: keyof LiquidGlassNavConfig;
  label: string;
  min: number;
  max: number;
  step?: number;
  format?: (value: number) => string;
};

const percent = (value: number) => `${Math.round(value * 100)}%`;
const px = (value: number) => `${Math.round(value)}px`;

const LIQUID_NAV_CONTROLS: Array<{ title: string; items: LiquidNavControl[] }> = [
  {
    title: 'Barra',
    items: [
      { key: 'gw', label: 'Largura', min: 320, max: 440, format: (value) => Math.round(value).toString() },
      { key: 'gh', label: 'Altura', min: 56, max: 92, format: (value) => Math.round(value).toString() },
      { key: 'gr', label: 'Raio', min: 20, max: 48, format: (value) => Math.round(value).toString() },
    ],
  },
  {
    title: 'Vidro',
    items: [
      { key: 'blur', label: 'Desfoque', min: 0, max: 42, step: 1, format: px },
      { key: 'saturation', label: 'Saturacao', min: 100, max: 240, step: 5, format: (value) => `${Math.round(value)}%` },
      { key: 'brightness', label: 'Brilho', min: 80, max: 135, step: 1, format: (value) => `${Math.round(value)}%` },
      { key: 'contrast', label: 'Contraste', min: 85, max: 130, step: 1, format: (value) => `${Math.round(value)}%` },
    ],
  },
  {
    title: 'Aparencia',
    items: [
      { key: 'opacity', label: 'Fundo', min: 0, max: 0.7, step: 0.01, format: percent },
      { key: 'tint', label: 'Tonalidade', min: 0, max: 0.35, step: 0.01, format: percent },
      { key: 'border', label: 'Borda', min: 0, max: 0.65, step: 0.01, format: percent },
      { key: 'highlight', label: 'Reflexo', min: 0, max: 0.85, step: 0.01, format: percent },
      { key: 'shadow', label: 'Sombra', min: 0, max: 0.7, step: 0.01, format: percent },
      { key: 'indicator', label: 'Ativo', min: 0, max: 0.85, step: 0.01, format: percent },
    ],
  },
];

function clamp(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function normalizeConfig(config: Partial<LiquidGlassNavConfig>): LiquidGlassNavConfig {
  return {
    gw: clamp(config.gw ?? LIQUID_GLASS_NAV_DEFAULT_CONFIG.gw, 320, 440),
    gh: clamp(config.gh ?? LIQUID_GLASS_NAV_DEFAULT_CONFIG.gh, 56, 92),
    gr: clamp(config.gr ?? LIQUID_GLASS_NAV_DEFAULT_CONFIG.gr, 20, 48),
    blur: clamp(config.blur ?? LIQUID_GLASS_NAV_DEFAULT_CONFIG.blur, 0, 42),
    saturation: clamp(config.saturation ?? LIQUID_GLASS_NAV_DEFAULT_CONFIG.saturation, 100, 240),
    brightness: clamp(config.brightness ?? LIQUID_GLASS_NAV_DEFAULT_CONFIG.brightness, 80, 135),
    contrast: clamp(config.contrast ?? LIQUID_GLASS_NAV_DEFAULT_CONFIG.contrast, 85, 130),
    opacity: clamp(config.opacity ?? LIQUID_GLASS_NAV_DEFAULT_CONFIG.opacity, 0, 0.7),
    tint: clamp(config.tint ?? LIQUID_GLASS_NAV_DEFAULT_CONFIG.tint, 0, 0.35),
    border: clamp(config.border ?? LIQUID_GLASS_NAV_DEFAULT_CONFIG.border, 0, 0.65),
    highlight: clamp(config.highlight ?? LIQUID_GLASS_NAV_DEFAULT_CONFIG.highlight, 0, 0.85),
    shadow: clamp(config.shadow ?? LIQUID_GLASS_NAV_DEFAULT_CONFIG.shadow, 0, 0.7),
    indicator: clamp(config.indicator ?? LIQUID_GLASS_NAV_DEFAULT_CONFIG.indicator, 0, 0.85),
  };
}

function loadLiquidNavConfig(): LiquidGlassNavConfig {
  if (typeof window === 'undefined') return LIQUID_GLASS_NAV_DEFAULT_CONFIG;
  try {
    const stored = window.localStorage.getItem(LIQUID_NAV_STORAGE_KEY);
    if (!stored) return LIQUID_GLASS_NAV_DEFAULT_CONFIG;
    return normalizeConfig(JSON.parse(stored) as Partial<LiquidGlassNavConfig>);
  } catch {
    return LIQUID_GLASS_NAV_DEFAULT_CONFIG;
  }
}

function loadLiquidPanelPosition() {
  if (typeof window === 'undefined') return { x: 18, y: 76 };
  try {
    const stored = window.localStorage.getItem(LIQUID_NAV_PANEL_KEY);
    if (!stored) return { x: 18, y: 76 };
    const parsed = JSON.parse(stored) as { x?: number; y?: number };
    return {
      x: typeof parsed.x === 'number' ? parsed.x : 18,
      y: typeof parsed.y === 'number' ? parsed.y : 76,
    };
  } catch {
    return { x: 18, y: 76 };
  }
}

function getCssVariables(config: LiquidGlassNavConfig, activeColor = '#facc15') {
  const c = normalizeConfig(config);
  return {
    '--liquid-nav-active': activeColor,
    '--liquid-nav-blur': `${c.blur}px`,
    '--liquid-nav-saturation': `${c.saturation}%`,
    '--liquid-nav-brightness': `${c.brightness}%`,
    '--liquid-nav-contrast': `${c.contrast}%`,
    '--liquid-nav-bg-alpha': `${c.opacity}`,
    '--liquid-nav-tint': `${c.tint}`,
    '--liquid-nav-border': `${c.border}`,
    '--liquid-nav-highlight': `${c.highlight}`,
    '--liquid-nav-shadow': `${c.shadow}`,
    '--liquid-nav-indicator-mix': `${Math.round(c.indicator * 100)}%`,
  };
}

export function useLiquidGlassNavConfig(enabled: boolean) {
  const [config, setConfig] = useState(loadLiquidNavConfig);

  useEffect(() => {
    if (!enabled) return;
    try {
      window.localStorage.setItem(LIQUID_NAV_STORAGE_KEY, JSON.stringify(config));
    } catch {
      // Best effort only; the visual update already happened in memory.
    }
  }, [config, enabled]);

  const reset = useCallback(() => setConfig(LIQUID_GLASS_NAV_DEFAULT_CONFIG), []);

  return { config, setConfig, reset };
}

export function getLiquidGlassNavStyle(config: LiquidGlassNavConfig, activeColor: string): React.CSSProperties {
  const c = normalizeConfig(config);
  return {
    width: `min(calc(100vw - 2rem), ${c.gw}px)`,
    height: `${c.gh}px`,
    borderRadius: `${c.gr}px`,
    ...getCssVariables(c, activeColor),
  } as React.CSSProperties;
}

export function LiquidGlassNavControls({
  config,
  onChange,
  onReset,
}: {
  config: LiquidGlassNavConfig;
  onChange: (config: LiquidGlassNavConfig) => void;
  onReset: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [panelPos, setPanelPos] = useState(loadLiquidPanelPosition);
  const dragRef = useRef<{ dx: number; dy: number } | null>(null);
  const panelPosRef = useRef(panelPos);

  const safeConfig = useMemo(() => normalizeConfig(config), [config]);

  useEffect(() => {
    panelPosRef.current = panelPos;
  }, [panelPos]);

  const updateConfig = useCallback((key: keyof LiquidGlassNavConfig, value: number) => {
    onChange(normalizeConfig({ ...safeConfig, [key]: value }));
  }, [onChange, safeConfig]);

  const copyConfig = useCallback(async () => {
    const cssVariables = getCssVariables(safeConfig, 'var(--navbar-active-color)');
    const text = JSON.stringify({
      target: 'public-booking-navbar',
      technique: 'css-backdrop-blur-glass',
      config: safeConfig,
      cssVariables,
    }, null, 2);

    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const input = document.createElement('textarea');
      input.value = text;
      input.style.position = 'fixed';
      input.style.opacity = '0';
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      input.remove();
    }

    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  }, [safeConfig]);

  const beginDrag = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('button')) return;
    dragRef.current = { dx: event.clientX - panelPos.x, dy: event.clientY - panelPos.y };
    event.currentTarget.setPointerCapture(event.pointerId);
  }, [panelPos.x, panelPos.y]);

  const moveDrag = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const next = {
      x: Math.min(Math.max(event.clientX - dragRef.current.dx, 8), Math.max(8, window.innerWidth - 328)),
      y: Math.min(Math.max(event.clientY - dragRef.current.dy, 8), Math.max(8, window.innerHeight - 220)),
    };
    panelPosRef.current = next;
    setPanelPos(next);
  }, []);

  const endDrag = useCallback(() => {
    dragRef.current = null;
    try {
      window.localStorage.setItem(LIQUID_NAV_PANEL_KEY, JSON.stringify(panelPosRef.current));
    } catch {
      // Ignore storage errors; the panel still works for the current session.
    }
  }, []);

  return (
    <>
      {!open && (
        <button
          type="button"
          className="liquid-nav-panel-toggle"
          onClick={() => setOpen(true)}
          aria-label="Abrir controles da barra"
        >
          <SlidersHorizontal size={18} />
        </button>
      )}
      {open && (
        <div className="liquid-nav-controls" style={{ left: panelPos.x, top: panelPos.y }}>
          <div
            className="liquid-nav-controls-header"
            onPointerDown={beginDrag}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            <strong>Controles</strong>
            <div className="liquid-nav-controls-actions">
              <button type="button" onClick={copyConfig} aria-label="Copiar configuracao">
                {copied ? <Check size={15} /> : <Copy size={15} />}
              </button>
              <button type="button" onClick={() => setOpen(false)} aria-label="Fechar controles">
                <X size={16} />
              </button>
            </div>
          </div>
          <div className="liquid-nav-controls-body">
            {LIQUID_NAV_CONTROLS.map((group) => (
              <section key={group.title}>
                <h2>{group.title}</h2>
                {group.items.map((item) => (
                  <label key={item.key}>
                    <span>{item.label}</span>
                    <input
                      type="range"
                      min={item.min}
                      max={item.max}
                      step={item.step ?? 1}
                      value={safeConfig[item.key]}
                      onChange={(event) => updateConfig(item.key, Number(event.currentTarget.value))}
                    />
                    <em>{item.format ? item.format(safeConfig[item.key]) : safeConfig[item.key]}</em>
                  </label>
                ))}
              </section>
            ))}
            <div className="liquid-nav-controls-footer">
              <button type="button" onClick={onReset}>
                <RotateCcw size={14} />
                Reset
              </button>
              <button type="button" onClick={copyConfig}>
                {copied ? <Check size={14} /> : <Copy size={14} />}
                Copiar config
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
