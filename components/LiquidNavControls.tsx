import React, { useState, useRef, useEffect } from 'react';
import { Sliders, Copy, RotateCcw, ChevronDown, ChevronUp, Layers, Eye } from 'lucide-react';

export interface LiquidNavConfig {
  bgAlpha: number;
  border: number;
  highlight: number;
  shadow: number;
  blur: number;
  saturation: number;
  brightness: number;
  contrast: number;
  tint: number;
  activeColor: string;
  
  // Customização do Botão Esquerdo (Anterior)
  prevBgColor: string;
  prevBgAlpha: number;
  prevColor: string;
  prevBorderAlpha: number;
  prevBlur: number;
  
  // Customização do Botão Direito (Próximo)
  nextBgStart: string;
  nextBgEnd: string;
  nextBgAlpha: number;
  nextBorderAlpha: number;
  nextBlur: number;
  nextTextColor: string;
  nextShadowOpacity: number;
  nextUseGlass: boolean;
}

interface LiquidNavControlsProps {
  config: LiquidNavConfig;
  onChange: React.Dispatch<React.SetStateAction<LiquidNavConfig>>;
  onReset: () => void;
}

const LiquidNavControls: React.FC<LiquidNavControlsProps> = ({ config, onChange, onReset }) => {
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isBarSectionOpen, setIsBarSectionOpen] = useState(false); // Recolhido por padrão
  const [position, setPosition] = useState({ x: 20, y: 90 }); // Initial position from top-right
  const [isDragging, setIsDragging] = useState(false);
  const dragStart = useRef({ x: 0, y: 0 });

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('input, button, select')) return;
    
    setIsDragging(true);
    dragStart.current = {
      x: e.clientX - position.x,
      y: e.clientY - position.y
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    
    const newX = Math.max(10, Math.min(window.innerWidth - 330, e.clientX - dragStart.current.x));
    const newY = Math.max(10, Math.min(window.innerHeight - 80, e.clientY - dragStart.current.y));
    
    setPosition({ x: newX, y: newY });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    setIsDragging(false);
    e.currentTarget.releasePointerCapture(e.pointerId);
  };

  const handleConfigChange = (key: keyof LiquidNavConfig, value: number | string | boolean) => {
    onChange(prev => ({
      ...prev,
      [key]: value
    }));
  };

  const handleCopyConfig = () => {
    const serialized = JSON.stringify(config, null, 2);
    navigator.clipboard.writeText(serialized).then(() => {
      alert("Configuração copiada! Você pode colar no chat para compartilhar.");
    }).catch(() => {
      const textArea = document.createElement('textarea');
      textArea.value = serialized;
      document.body.appendChild(textArea);
      textArea.select();
      document.execCommand('copy');
      document.body.removeChild(textArea);
      alert("Configuração copiada! Você pode colar no chat para compartilhar.");
    });
  };

  useEffect(() => {
    const handleResize = () => {
      setPosition(prev => ({
        x: Math.min(window.innerWidth - 330, prev.x),
        y: Math.min(window.innerHeight - 80, prev.y)
      }));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  if (isCollapsed) {
    return (
      <button
        onClick={() => setIsCollapsed(false)}
        className="liquid-nav-panel-toggle shadow-lg flex items-center justify-center transition-all hover:scale-105 hover:bg-slate-800/80 active:scale-95"
        style={{
          position: 'fixed',
          right: '20px',
          bottom: '100px',
          zIndex: 270,
          background: 'rgba(15, 23, 42, 0.9)',
          border: '1px solid rgba(255, 255, 255, 0.18)',
          boxShadow: '0 8px 32px rgba(0, 0, 0, 0.35)',
        }}
        title="Abrir controles da barra e botões"
      >
        <Sliders size={20} className="text-blue-400" />
      </button>
    );
  }

  return (
    <div
      className="liquid-nav-controls"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      style={{
        position: 'fixed',
        left: `${position.x}px`,
        top: `${position.y}px`,
        touchAction: 'none',
        zIndex: 270,
        userSelect: 'none',
        cursor: isDragging ? 'grabbing' : 'grab',
        width: '320px',
      }}
    >
      {/* Header */}
      <div className="liquid-nav-controls-header flex items-center justify-between border-b border-white/10 px-4 py-3 bg-slate-900/40">
        <div className="flex items-center gap-2">
          <Sliders size={16} className="text-blue-400" />
          <span className="font-extrabold text-sm tracking-wider text-slate-100">DESIGN DOS BOTÕES</span>
        </div>
        <button
          onClick={() => setIsCollapsed(true)}
          className="p-1 rounded-full hover:bg-white/10 text-slate-400 hover:text-white transition-colors"
          title="Minimizar painel"
        >
          <ChevronDown size={16} />
        </button>
      </div>

      {/* Body */}
      <div className="liquid-nav-controls-body p-4 space-y-4 max-h-[480px] overflow-y-auto custom-scrollbar">
        
        {/* BOTÃO ESQUERDO (ANTERIOR) */}
        <section className="space-y-3">
          <h2 className="text-xs font-black text-blue-400 tracking-wider flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-blue-400"></span>
            BOTÃO ESQUERDO (ANTERIOR)
          </h2>

          {/* Cor de Fundo */}
          <div className="space-y-1">
            <div className="flex justify-between text-xs text-slate-200">
              <span>Cor do Fundo</span>
              <span className="font-mono text-[10px] text-slate-400">{config.prevBgColor || '#000000'}</span>
            </div>
            <div className="flex gap-2">
              <input
                type="color"
                value={config.prevBgColor || '#000000'}
                onChange={e => handleConfigChange('prevBgColor', e.target.value)}
                className="w-8 h-8 rounded-lg bg-transparent border-0 cursor-pointer flex-shrink-0"
              />
              <input
                type="text"
                value={config.prevBgColor || '#000000'}
                onChange={e => handleConfigChange('prevBgColor', e.target.value)}
                className="flex-1 px-3 py-1 bg-slate-950/80 border border-white/10 rounded-lg font-mono text-xs text-slate-100 uppercase"
                maxLength={7}
              />
            </div>
          </div>

          {/* Opacidade do Fundo */}
          <label className="flex flex-col gap-1">
            <div className="flex justify-between text-xs text-slate-200">
              <span>Opacidade Fundo</span>
              <em className="text-blue-400">{Math.round((config.prevBgAlpha ?? 0.3) * 100)}%</em>
            </div>
            <input
              type="range"
              min="0.0"
              max="0.95"
              step="0.05"
              value={config.prevBgAlpha ?? 0.3}
              onChange={e => handleConfigChange('prevBgAlpha', parseFloat(e.target.value))}
              className="accent-blue-500 h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer"
            />
          </label>

          {/* Opacidade da Borda */}
          <label className="flex flex-col gap-1">
            <div className="flex justify-between text-xs text-slate-200">
              <span>Opacidade Borda</span>
              <em className="text-blue-400">{Math.round((config.prevBorderAlpha ?? 0) * 100)}%</em>
            </div>
            <input
              type="range"
              min="0.0"
              max="0.6"
              step="0.05"
              value={config.prevBorderAlpha ?? 0}
              onChange={e => handleConfigChange('prevBorderAlpha', parseFloat(e.target.value))}
              className="accent-blue-500 h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer"
            />
          </label>

          {/* Efeito Desfoque (Blur) */}
          <label className="flex flex-col gap-1">
            <div className="flex justify-between text-xs text-slate-200">
              <span>Desfoque (Blur próprio)</span>
              <em className="text-blue-400">{config.prevBlur ?? 0}px</em>
            </div>
            <input
              type="range"
              min="0"
              max="24"
              step="2"
              value={config.prevBlur ?? 0}
              onChange={e => handleConfigChange('prevBlur', parseInt(e.target.value))}
              className="accent-blue-500 h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer"
            />
          </label>

          {/* Cor do Texto */}
          <div className="space-y-1">
            <div className="flex justify-between text-xs text-slate-200">
              <span>Cor do Texto</span>
              <span className="font-mono text-[10px] text-slate-400">{config.prevColor || '#ffffff'}</span>
            </div>
            <div className="flex gap-2">
              <input
                type="color"
                value={config.prevColor || '#ffffff'}
                onChange={e => handleConfigChange('prevColor', e.target.value)}
                className="w-8 h-8 rounded-lg bg-transparent border-0 cursor-pointer flex-shrink-0"
              />
              <input
                type="text"
                value={config.prevColor || '#ffffff'}
                onChange={e => handleConfigChange('prevColor', e.target.value)}
                className="flex-1 px-3 py-1 bg-slate-950/80 border border-white/10 rounded-lg font-mono text-xs text-slate-100 uppercase"
                maxLength={7}
              />
            </div>
          </div>
        </section>

        {/* BOTÃO DIREITO (PRÓXIMO) */}
        <section className="space-y-3 pt-3 border-t border-white/10">
          <h2 className="text-xs font-black text-emerald-400 tracking-wider flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
            BOTÃO DIREITO (PRÓXIMO)
          </h2>

          {/* Estilo Visual do Botão */}
          <div className="space-y-1">
            <span className="text-xs text-slate-200">Estilo do Botão</span>
            <select
              value={config.nextUseGlass ? 'glass' : 'gradient'}
              onChange={e => handleConfigChange('nextUseGlass', e.target.value === 'glass')}
              className="w-full px-3 py-1.5 bg-slate-950/80 border border-white/10 rounded-lg text-xs text-slate-100 focus:outline-none focus:border-blue-500 cursor-pointer"
            >
              <option value="gradient">Gradiente Ativo (Sólido)</option>
              <option value="glass">Vidro Fosco (Translucido)</option>
            </select>
          </div>

          {/* Renderização Condicional com base no estilo */}
          {config.nextUseGlass ? (
            // Controles de Vidro/Fosco
            <div className="space-y-3 pt-1">
              <div className="space-y-1">
                <div className="flex justify-between text-xs text-slate-200">
                  <span>Cor de Fundo</span>
                  <span className="font-mono text-[10px] text-slate-400">{config.nextBgStart}</span>
                </div>
                <div className="flex gap-2">
                  <input
                    type="color"
                    value={config.nextBgStart}
                    onChange={e => handleConfigChange('nextBgStart', e.target.value)}
                    className="w-8 h-8 rounded-lg bg-transparent border-0 cursor-pointer flex-shrink-0"
                  />
                  <input
                    type="text"
                    value={config.nextBgStart}
                    onChange={e => handleConfigChange('nextBgStart', e.target.value)}
                    className="flex-1 px-3 py-1 bg-slate-950/80 border border-white/10 rounded-lg font-mono text-xs text-slate-100 uppercase"
                    maxLength={7}
                  />
                </div>
              </div>

              <label className="flex flex-col gap-1">
                <div className="flex justify-between text-xs text-slate-200">
                  <span>Opacidade Fundo</span>
                  <em className="text-emerald-400">{Math.round((config.nextBgAlpha ?? 0.85) * 100)}%</em>
                </div>
                <input
                  type="range"
                  min="0.1"
                  max="0.95"
                  step="0.05"
                  value={config.nextBgAlpha ?? 0.85}
                  onChange={e => handleConfigChange('nextBgAlpha', parseFloat(e.target.value))}
                  className="accent-emerald-500 h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer"
                />
              </label>

              <label className="flex flex-col gap-1">
                <div className="flex justify-between text-xs text-slate-200">
                  <span>Desfoque (Blur próprio)</span>
                  <em className="text-emerald-400">{config.nextBlur ?? 0}px</em>
                </div>
                <input
                  type="range"
                  min="0"
                  max="24"
                  step="2"
                  value={config.nextBlur ?? 0}
                  onChange={e => handleConfigChange('nextBlur', parseInt(e.target.value))}
                  className="accent-emerald-500 h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer"
                />
              </label>
            </div>
          ) : (
            // Controles de Gradiente
            <div className="space-y-3 pt-1">
              <div className="space-y-1">
                <div className="flex justify-between text-xs text-slate-200">
                  <span>Gradiente Início</span>
                  <span className="font-mono text-[10px] text-emerald-400">{config.nextBgStart}</span>
                </div>
                <div className="flex gap-2">
                  <input
                    type="color"
                    value={config.nextBgStart}
                    onChange={e => handleConfigChange('nextBgStart', e.target.value)}
                    className="w-8 h-8 rounded-lg bg-transparent border-0 cursor-pointer flex-shrink-0"
                  />
                  <input
                    type="text"
                    value={config.nextBgStart}
                    onChange={e => handleConfigChange('nextBgStart', e.target.value)}
                    className="flex-1 px-3 py-1 bg-slate-950/80 border border-white/10 rounded-lg font-mono text-xs text-slate-100 uppercase"
                    maxLength={7}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs text-slate-200">
                  <span>Gradiente Fim</span>
                  <span className="font-mono text-[10px] text-emerald-400">{config.nextBgEnd || '#0b43bd'}</span>
                </div>
                <div className="flex gap-2">
                  <input
                    type="color"
                    value={config.nextBgEnd || '#0b43bd'}
                    onChange={e => handleConfigChange('nextBgEnd', e.target.value)}
                    className="w-8 h-8 rounded-lg bg-transparent border-0 cursor-pointer flex-shrink-0"
                  />
                  <input
                    type="text"
                    value={config.nextBgEnd || '#0b43bd'}
                    onChange={e => handleConfigChange('nextBgEnd', e.target.value)}
                    className="flex-1 px-3 py-1 bg-slate-950/80 border border-white/10 rounded-lg font-mono text-xs text-slate-100 uppercase"
                    maxLength={7}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Opacidade Borda */}
          <label className="flex flex-col gap-1">
            <div className="flex justify-between text-xs text-slate-200">
              <span>Opacidade Borda</span>
              <em className="text-emerald-400">{Math.round((config.nextBorderAlpha ?? 0.15) * 100)}%</em>
            </div>
            <input
              type="range"
              min="0.0"
              max="0.6"
              step="0.05"
              value={config.nextBorderAlpha ?? 0.15}
              onChange={e => handleConfigChange('nextBorderAlpha', parseFloat(e.target.value))}
              className="accent-emerald-500 h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer"
            />
          </label>

          {/* Cor do Texto */}
          <div className="space-y-1">
            <div className="flex justify-between text-xs text-slate-200">
              <span>Cor do Texto</span>
              <span className="font-mono text-[10px] text-slate-400">{config.nextTextColor || '#ffffff'}</span>
            </div>
            <div className="flex gap-2">
              <input
                type="color"
                value={config.nextTextColor || '#ffffff'}
                onChange={e => handleConfigChange('nextTextColor', e.target.value)}
                className="w-8 h-8 rounded-lg bg-transparent border-0 cursor-pointer flex-shrink-0"
              />
              <input
                type="text"
                value={config.nextTextColor || '#ffffff'}
                onChange={e => handleConfigChange('nextTextColor', e.target.value)}
                className="flex-1 px-3 py-1 bg-slate-950/80 border border-white/10 rounded-lg font-mono text-xs text-slate-100 uppercase"
                maxLength={7}
              />
            </div>
          </div>

          {/* Sombra do Botão */}
          <label className="flex flex-col gap-1">
            <div className="flex justify-between text-xs text-slate-200">
              <span>Intensidade da Sombra</span>
              <em className="text-emerald-400">{Math.round((config.nextShadowOpacity ?? 0.3) * 100)}%</em>
            </div>
            <input
              type="range"
              min="0"
              max="0.8"
              step="0.05"
              value={config.nextShadowOpacity ?? 0.3}
              onChange={e => handleConfigChange('nextShadowOpacity', parseFloat(e.target.value))}
              className="accent-emerald-500 h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer"
            />
          </label>
        </section>

        {/* SEÇÃO RECOLHÍVEL: ESTILO DA BARRA (GERAL) */}
        <section className="pt-2 border-t border-white/10">
          <button
            onClick={() => setIsBarSectionOpen(!isBarSectionOpen)}
            className="w-full flex items-center justify-between py-1.5 text-xs font-black text-slate-400 hover:text-white transition-colors"
          >
            <span className="flex items-center gap-1.5">
              <Layers size={13} />
              ESTILO DA BARRA (GERAL)
            </span>
            {isBarSectionOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>

          {isBarSectionOpen && (
            <div className="space-y-4 pt-3 pl-1 animate-fade-in-scale">
              {/* Opacidade de Fundo */}
              <label className="flex flex-col gap-1">
                <div className="flex justify-between text-xs text-slate-200">
                  <span>Opacidade Fundo</span>
                  <em className="text-blue-400">{Math.round(config.bgAlpha * 100)}%</em>
                </div>
                <input
                  type="range"
                  min="0.1"
                  max="0.95"
                  step="0.05"
                  value={config.bgAlpha}
                  onChange={e => handleConfigChange('bgAlpha', parseFloat(e.target.value))}
                  className="accent-blue-500 h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer"
                />
              </label>

              {/* Intensidade Blur */}
              <label className="flex flex-col gap-1">
                <div className="flex justify-between text-xs text-slate-200">
                  <span>Intensidade Blur</span>
                  <em className="text-blue-400">{config.blur}px</em>
                </div>
                <input
                  type="range"
                  min="0"
                  max="48"
                  step="2"
                  value={config.blur}
                  onChange={e => handleConfigChange('blur', parseInt(e.target.value))}
                  className="accent-blue-500 h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer"
                />
              </label>

              {/* Borda */}
              <label className="flex flex-col gap-1">
                <div className="flex justify-between text-xs text-slate-200">
                  <span>Borda Opacidade</span>
                  <em className="text-blue-400">{Math.round(config.border * 100)}%</em>
                </div>
                <input
                  type="range"
                  min="0.05"
                  max="0.6"
                  step="0.05"
                  value={config.border}
                  onChange={e => handleConfigChange('border', parseFloat(e.target.value))}
                  className="accent-blue-500 h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer"
                />
              </label>

              {/* Brilho Interno */}
              <label className="flex flex-col gap-1">
                <div className="flex justify-between text-xs text-slate-200">
                  <span>Brilho Interno</span>
                  <em className="text-blue-400">{Math.round(config.highlight * 100)}%</em>
                </div>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={config.highlight}
                  onChange={e => handleConfigChange('highlight', parseFloat(e.target.value))}
                  className="accent-blue-500 h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer"
                />
              </label>

              {/* Saturação */}
              <label className="flex flex-col gap-1">
                <div className="flex justify-between text-xs text-slate-200">
                  <span>Saturação</span>
                  <em className="text-blue-400">{config.saturation}%</em>
                </div>
                <input
                  type="range"
                  min="50"
                  max="250"
                  step="10"
                  value={config.saturation}
                  onChange={e => handleConfigChange('saturation', parseInt(e.target.value))}
                  className="accent-blue-500 h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer"
                />
              </label>

              {/* Brilho */}
              <label className="flex flex-col gap-1">
                <div className="flex justify-between text-xs text-slate-200">
                  <span>Brilho</span>
                  <em className="text-blue-400">{config.brightness}%</em>
                </div>
                <input
                  type="range"
                  min="60"
                  max="160"
                  step="5"
                  value={config.brightness}
                  onChange={e => handleConfigChange('brightness', parseInt(e.target.value))}
                  className="accent-blue-500 h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer"
                />
              </label>

              {/* Contraste */}
              <label className="flex flex-col gap-1">
                <div className="flex justify-between text-xs text-slate-200">
                  <span>Contraste</span>
                  <em className="text-blue-400">{config.contrast}%</em>
                </div>
                <input
                  type="range"
                  min="60"
                  max="160"
                  step="5"
                  value={config.contrast}
                  onChange={e => handleConfigChange('contrast', parseInt(e.target.value))}
                  className="accent-blue-500 h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer"
                />
              </label>
            </div>
          )}
        </section>
      </div>

      {/* Footer */}
      <div className="liquid-nav-controls-footer flex items-center justify-between border-t border-white/10 p-3 bg-slate-900/40">
        <button
          onClick={onReset}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white/5 hover:bg-white/10 active:scale-95 transition-all text-slate-300"
          title="Resetar para o padrão"
        >
          <RotateCcw size={13} />
          Resetar
        </button>
        <button
          onClick={handleCopyConfig}
          className="flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white active:scale-95 transition-all shadow-md shadow-blue-900/30"
          title="Copiar JSON de configuração"
        >
          <Copy size={13} />
          Copiar Config
        </button>
      </div>
    </div>
  );
};

export default LiquidNavControls;
