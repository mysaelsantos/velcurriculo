import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import {
  LiquidGlassNavControls,
  type LiquidGlassNavConfig,
  getLiquidGlassNavStyle,
  useLiquidGlassNavConfig,
} from './LiquidGlassNav';

export type MobileModalPosition = 'bottom' | 'center' | 'fullscreen';

export interface MobileTab<T extends string = string> {
  key: T;
  label: string;
  icon: React.ElementType;
  visible?: boolean;
  badge?: React.ReactNode;
}

export interface MobileToastState {
  message: string;
  type: 'success' | 'error' | 'info';
}

let deferredInstallPrompt: any = null;

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event: Event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
  });
}

export function usePlatform() {
  const [userAgent] = useState(() => navigator.userAgent || '');
  const isIOS = /iphone|ipad|ipod/i.test(userAgent);
  const isAndroid = /android/i.test(userAgent);
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as any).standalone === true;

  const navbarPlatformClass = isIOS
    ? isStandalone ? 'navbar-ios-standalone' : 'navbar-ios-browser'
    : isAndroid
      ? isStandalone ? 'navbar-android-standalone' : 'navbar-android-browser'
      : isStandalone ? 'navbar-desktop-standalone' : 'navbar-desktop';

  return { isIOS, isAndroid, isStandalone, navbarPlatformClass };
}

export function useMobileToast() {
  const [toast, setToast] = useState<MobileToastState | null>(null);

  const showToast = useCallback((message: string, type: MobileToastState['type'] = 'success') => {
    setToast({ message, type });
    window.setTimeout(() => setToast(null), 3500);
  }, []);

  return { toast, showToast, clearToast: () => setToast(null) };
}

export function MobileToast({ toast }: { toast: MobileToastState | null }) {
  if (!toast) return null;
  const bg = toast.type === 'error'
    ? 'rgba(239,68,68,0.95)'
    : toast.type === 'info'
      ? 'rgba(59,130,246,0.95)'
      : 'rgba(16,185,129,0.95)';

  return (
    <div
      className="fixed left-1/2 top-5 z-[80] -translate-x-1/2 rounded-2xl px-4 py-3 text-sm font-semibold text-white shadow-2xl"
      style={{ background: bg, animation: 'toastIn 0.25s ease-out both', maxWidth: 'calc(100vw - 2rem)' }}
    >
      {toast.message}
    </div>
  );
}

export function MobileSheetModal({
  content,
  position,
  visible,
  exiting,
  onClose,
  lockClose = false,
  textColor = '#f8fafc',
}: {
  content: React.ReactNode | null;
  position: MobileModalPosition;
  visible: boolean;
  exiting: boolean;
  onClose: () => void;
  lockClose?: boolean;
  textColor?: string;
}) {
  useLayoutEffect(() => {
    if (!content) return;

    const previousHtmlOverflow = document.documentElement.style.overflow;
    const previousBodyOverflow = document.body.style.overflow;
    const previousHtmlOverscroll = document.documentElement.style.overscrollBehavior;
    const previousBodyOverscroll = document.body.style.overscrollBehavior;

    document.documentElement.classList.add('mobile-modal-open');
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overscrollBehavior = 'none';
    document.body.style.overscrollBehavior = 'none';

    return () => {
      document.documentElement.classList.remove('mobile-modal-open');
      document.documentElement.style.overflow = previousHtmlOverflow;
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overscrollBehavior = previousHtmlOverscroll;
      document.body.style.overscrollBehavior = previousBodyOverscroll;
    };
  }, [content]);

  if (!content) return null;

  return (
    <div
      className={`mobile-sheet-modal fixed inset-0 z-50 flex justify-center overflow-x-hidden booking-modal-backdrop ${visible ? 'backdrop-visible' : ''}`}
      style={{
        alignItems: position !== 'bottom' ? 'center' : 'flex-end',
        padding: position === 'fullscreen' ? 0 : position === 'center' ? '1rem' : 0,
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !lockClose) onClose();
      }}
    >
      <div
        className={`mobile-sheet-panel w-full booking-modal-enter booking-hide-scrollbar ${visible ? 'booking-modal-enter-active' : ''} ${exiting ? 'booking-modal-exit' : ''}`}
        style={{
          maxWidth: position === 'fullscreen' ? '100%' : 430,
          maxHeight: position === 'fullscreen' ? '100dvh' : '86vh',
          height: position === 'fullscreen' ? '100dvh' : undefined,
          overflowX: 'hidden',
          overflowY: 'auto',
          ...(position === 'fullscreen'
            ? { backgroundColor: 'transparent', borderRadius: 0, color: textColor }
            : position === 'bottom'
              ? {
                  background: 'rgba(10,10,10,0.97)',
                  color: textColor,
                  borderRadius: '28px 28px 0 0',
                  border: '1px solid rgba(255,255,255,0.12)',
                  borderBottom: 'none',
                  boxShadow: '0 -24px 80px rgba(0,0,0,0.45)',
                  paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))',
                }
              : {
                  background: 'rgba(10,10,10,0.97)',
                  color: textColor,
                  borderRadius: 28,
                  border: '1px solid rgba(255,255,255,0.12)',
                  boxShadow: '0 24px 80px rgba(0,0,0,0.45)',
                }),
        }}
      >
        {content}
      </div>
    </div>
  );
}

export function useMobileModal() {
  const [content, setContent] = useState<React.ReactNode | null>(null);
  const [position, setPosition] = useState<MobileModalPosition>('bottom');
  const [visible, setVisible] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [lockClose, setLockClose] = useState(false);

  const openModal = useCallback((node: React.ReactNode, pos: MobileModalPosition = 'bottom', locked = false) => {
    setExiting(false);
    setContent(node);
    setPosition(pos);
    setLockClose(locked);
    setVisible(false);
    requestAnimationFrame(() => requestAnimationFrame(() => setVisible(true)));
  }, []);

  const closeModal = useCallback((callback?: () => void) => {
    setExiting(true);
    setVisible(false);
    window.setTimeout(() => {
      setExiting(false);
      setContent(null);
      setLockClose(false);
      callback?.();
    }, 280);
  }, []);

  return { content, position, visible, exiting, lockClose, openModal, closeModal };
}

export function MobileBottomNav<T extends string>({
  tabs,
  active,
  onChange,
  activeColor,
  showLabels = true,
  blurred = false,
  liquidGlass = false,
  liquidControls = false,
  liquidGlassConfig,
  navId,
}: {
  tabs: MobileTab<T>[];
  active: T;
  onChange: (tab: T) => void;
  activeColor: string;
  showLabels?: boolean;
  blurred?: boolean;
  liquidGlass?: boolean;
  liquidControls?: boolean;
  liquidGlassConfig?: LiquidGlassNavConfig;
  navId?: string;
}) {
  const { navbarPlatformClass } = usePlatform();
  const navRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLDivElement>(null);
  const { config: liquidConfig, setConfig: setLiquidConfig, reset: resetLiquidConfig } = useLiquidGlassNavConfig(liquidGlass);
  const visibleTabs = useMemo(() => tabs.filter((tab) => tab.visible !== false), [tabs]);

  useEffect(() => {
    const nav = navRef.current;
    const indicator = indicatorRef.current;
    if (!nav || !indicator) return;
    const activeItem = nav.querySelector<HTMLElement>('.booking-nav-item.active');
    if (!activeItem) return;
    const pad = 7;
    let left = activeItem.offsetLeft;
    let width = activeItem.offsetWidth;
    const navInner = nav.clientWidth;
    if (left < pad) {
      width -= pad - left;
      left = pad;
    }
    if (left + width > navInner - pad) {
      width = navInner - pad - left;
    }
    indicator.style.left = `${left}px`;
    indicator.style.width = `${width}px`;
  }, [active, visibleTabs.length, showLabels]);

  const navStyle = useMemo(() => {
    if (!liquidGlass) return undefined;
    return getLiquidGlassNavStyle(liquidGlassConfig ?? liquidConfig, activeColor);
  }, [activeColor, liquidConfig, liquidGlass, liquidGlassConfig]);

  return (
    <>
      <div
        id={navId}
        ref={navRef}
        className={`booking-navbar ${liquidGlass ? 'liquid-nav-enabled' : ''} ${navbarPlatformClass} ${blurred ? 'booking-content-blur' : ''}`}
        style={navStyle}
      >
        <div ref={indicatorRef} className="booking-nav-indicator" style={{ backgroundColor: `${activeColor}20` }} />
        {visibleTabs.map((item) => {
          const Icon = item.icon;
          const isActive = active === item.key;
          return (
            <button
              key={item.key}
              type="button"
              aria-current={isActive?'page':undefined}
              className={`booking-nav-item ${isActive ? 'active' : ''}`}
              style={{ color: isActive ? activeColor : '#94a3b8' }}
              onClick={() => onChange(item.key)}
            >
              <div className="relative">
                <Icon style={{ width: 18, height: 18 }} />
                {item.badge}
              </div>
              {showLabels && <span>{item.label}</span>}
            </button>
          );
        })}
      </div>
      {liquidGlass && liquidControls && (
        <LiquidGlassNavControls config={liquidConfig} onChange={setLiquidConfig} onReset={resetLiquidConfig} />
      )}
    </>
  );
}

export function MobileInstallBanner({
  enabled,
  appName,
  accent,
  onToast,
}: {
  enabled: boolean;
  appName: string;
  accent: string;
  onToast: (message: string, type?: MobileToastState['type']) => void;
}) {
  const { isStandalone, isIOS } = usePlatform();
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [show, setShow] = useState(false);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    if (!enabled || isStandalone) return;
    if (deferredInstallPrompt) {
      setDeferredPrompt(deferredInstallPrompt);
      deferredInstallPrompt = null;
    }
    const handler = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event);
    };
    window.addEventListener('beforeinstallprompt', handler);
    if (isIOS) {
      const timer = window.setTimeout(() => setShow(true), 8000);
      return () => {
        window.removeEventListener('beforeinstallprompt', handler);
        window.clearTimeout(timer);
      };
    }
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, [enabled, isStandalone, isIOS]);

  useEffect(() => {
    if (!enabled || isStandalone || isIOS) return;
    if (deferredPrompt) {
      const timer = window.setTimeout(() => setShow(true), 4500);
      return () => window.clearTimeout(timer);
    }
    setShow(false);
  }, [enabled, deferredPrompt, isStandalone, isIOS]);

  const dismiss = () => {
    setExiting(true);
    window.setTimeout(() => setShow(false), 350);
  };

  const install = async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const result = await deferredPrompt.userChoice;
      if (result?.outcome === 'accepted') dismiss();
      setDeferredPrompt(null);
      return;
    }
    onToast('Use o menu do navegador para adicionar o app a tela inicial.', 'info');
    dismiss();
  };

  if (!show || isStandalone || !enabled) return null;

  return (
    <div className={`mx-5 mt-4 rounded-3xl border border-white/10 bg-white/[0.07] p-4 text-white shadow-2xl backdrop-blur-xl booking-fade-in ${exiting ? 'booking-reminder-exit' : ''}`}>
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl" style={{ background: `${accent}22`, color: accent }}>
          {isIOS ? <Share size={20} /> : <Download size={20} />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold">Instalar {appName}</p>
          <p className="mt-1 text-xs leading-5 text-slate-300">
            Tenha curriculos, vagas e alertas direto na tela inicial.
          </p>
          <button onClick={install} className="mt-3 rounded-full px-4 py-2 text-xs font-bold text-slate-950" style={{ background: accent }}>
            Instalar app
          </button>
        </div>
        <button onClick={dismiss} className="rounded-full p-1 text-slate-400">
          <X size={18} />
        </button>
      </div>
    </div>
  );
}
