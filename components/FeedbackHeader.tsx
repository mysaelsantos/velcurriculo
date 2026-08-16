import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
    Bell,
    Bug,
    Check,
    FileText,
    Instagram,
    Mail,
    Menu,
    MessageCircle,
    Send,
    Smartphone,
    Star,
    Ticket,
    User,
    X,
} from 'lucide-react';
import { useFeedback } from '../contexts/FeedbackContext';
import { StableModalOverlay } from './StableModalOverlay';
import type { LiquidNavConfig } from './LiquidNavControls';
import { useModalScrollLock } from '../hooks/useModalScrollLock';

interface FeedbackHeaderProps {
    userData: { name: string; email: string };
    onOpenMyResumes: () => void;
    onOpenProfile: () => void;
    onOpenBugReport: () => void;
    liquidNavConfig?: LiquidNavConfig;
}

interface Notification {
    id: string;
    type: 'info' | 'success' | 'warning' | 'error';
    title: string;
    body: string;
    read: boolean;
    createdAt: string;
}

declare global {
    interface Window {
        deferredPrompt?: {
            prompt: () => Promise<void> | void;
            userChoice: Promise<unknown>;
        } | null;
    }
}

let _notifListeners: Array<() => void> = [];
let _notifications: Notification[] = [];

function _syncListeners() { _notifListeners.forEach(fn => fn()); }

export function pushNotification(notif: Omit<Notification, 'id' | 'createdAt' | 'read'>) {
    const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

    _notifications = [
        { ...notif, id, createdAt: new Date().toISOString(), read: false },
        ..._notifications,
    ];
    _syncListeners();
}

function subscribeToNotifications(listener: () => void) {
    _notifListeners.push(listener);
    return () => {
        _notifListeners = _notifListeners.filter(item => item !== listener);
    };
}

function markNotificationsRead() {
    _notifications = _notifications.map(item => ({ ...item, read: true }));
    _syncListeners();
}

const toneClass: Record<Notification['type'], string> = {
    info: 'bg-blue-100 text-blue-700',
    success: 'bg-emerald-100 text-emerald-700',
    warning: 'bg-amber-100 text-amber-700',
    error: 'bg-red-100 text-red-700',
};

type HeaderPanel = 'menu' | 'notifications' | 'feedback' | null;

const menuButtonBase = 'vel-header-menu-button w-full h-12 rounded-xl bg-gray-50 hover:bg-gray-100 text-gray-700 font-poppins font-medium text-sm flex items-center gap-3 px-4 transition-colors border border-gray-100 active:scale-[0.98]';
const HEADER_BACKDROP_STORAGE_KEYS = ['vel-header-chrome-surface-lab-v1', 'vel-header-chrome-surface-lab-v2'];

interface HeaderBackdropConfig {
    color: string;
    opacity: number;
    blur: number;
    saturate: number;
    statusAlpha: number;
    topBleed: number;
    surfaceHeight: number;
    solidHeight: number;
    fadeEnd: number;
    fadeMidAlpha: number;
}

const headerBackdropConfig: HeaderBackdropConfig = {
    color: '#FFFFFF',
    opacity: 0.1,
    blur: 2,
    saturate: 180,
    statusAlpha: 1,
    topBleed: 124,
    surfaceHeight: 390,
    solidHeight: 25,
    fadeEnd: 190,
    fadeMidAlpha: 0.33,
};

const normalizeHex = (value: string): string | null => {
    const clean = value.trim().replace(/^#/, '');
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
    return `#${clean.toUpperCase()}`;
};

const hexToRgb = (hex: string) => {
    const normalized = normalizeHex(hex) || '#0056D6';
    const value = normalized.slice(1);
    return {
        r: parseInt(value.slice(0, 2), 16),
        g: parseInt(value.slice(2, 4), 16),
        b: parseInt(value.slice(4, 6), 16),
    };
};

type RgbaColor = { r: number; g: number; b: number; a: number };

const LOGO_BLUE = hexToRgb('#0056D6');

const parseCssColor = (value: string): RgbaColor | null => {
    const cleanValue = value.trim();
    const hexMatch = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(cleanValue);

    if (hexMatch) {
        const hex = hexMatch[1].length === 3
            ? hexMatch[1].split('').map(channel => `${channel}${channel}`).join('')
            : hexMatch[1];

        return {
            r: parseInt(hex.slice(0, 2), 16),
            g: parseInt(hex.slice(2, 4), 16),
            b: parseInt(hex.slice(4, 6), 16),
            a: 1,
        };
    }

    const match = /rgba?\(([^)]+)\)/i.exec(cleanValue);
    if (!match) return null;

    const normalized = match[1].replace(/\s*\/\s*/, ' / ');
    const parts = normalized.includes(',')
        ? normalized.split(',').map(part => part.trim())
        : normalized.split(/\s+/).map(part => part.trim());

    const channels = parts
        .filter(Boolean);

    const slashIndex = channels.indexOf('/');
    const colorParts = slashIndex === -1 ? channels : channels.slice(0, slashIndex);
    const alphaPart = slashIndex === -1 ? channels[3] : channels[slashIndex + 1];

    if (colorParts.length < 3) return null;

    const [r, g, b] = colorParts.slice(0, 3).map(part => {
        const parsed = Number.parseFloat(part);
        return part.endsWith('%') ? (parsed * 2.55) : parsed;
    });
    const parsedAlpha = alphaPart === undefined ? 1 : Number.parseFloat(alphaPart);
    const a = alphaPart?.endsWith('%') ? parsedAlpha / 100 : parsedAlpha;

    if (![r, g, b, a].every(Number.isFinite)) return null;
    return { r, g, b, a };
};

const extractCssColors = (value: string): RgbaColor[] => (
    Array.from(value.matchAll(/rgba?\([^)]+\)/gi))
        .map(match => parseCssColor(match[0]))
        .filter((color): color is RgbaColor => color !== null && color.a > 0.08)
);

const relativeLuminance = ({ r, g, b }: RgbaColor | ReturnType<typeof hexToRgb>) => {
    const channels = [r, g, b].map(channel => {
        const normalized = channel / 255;
        return normalized <= 0.03928
            ? normalized / 12.92
            : ((normalized + 0.055) / 1.055) ** 2.4;
    });

    return (0.2126 * channels[0]) + (0.7152 * channels[1]) + (0.0722 * channels[2]);
};

const colorDistance = (a: RgbaColor, b: ReturnType<typeof hexToRgb>) => (
    Math.sqrt(((a.r - b.r) ** 2) + ((a.g - b.g) ** 2) + ((a.b - b.b) ** 2))
);

const shouldUseWhiteLogoForColor = (color: RgbaColor) => {
    const luminance = relativeLuminance(color);
    const blueDistance = colorDistance(color, LOGO_BLUE);
    const isBlueLike = color.b > 125 && color.b > color.r * 1.35 && color.b > color.g * 1.05;

    return luminance < 0.28 || (blueDistance < 132 && isBlueLike);
};

const shouldUseWhiteLogoForInkColor = (color: RgbaColor) => {
    const blueDistance = colorDistance(color, LOGO_BLUE);
    const isBlueLike = color.b > 110 && color.b > color.r * 1.18 && color.b > color.g * 0.9;

    return blueDistance < 150 || isBlueLike;
};

const getThemeAccentColor = () => {
    const rootStyle = getComputedStyle(document.documentElement);
    return parseCssColor(rootStyle.getPropertyValue('--theme-color'))
        || parseCssColor(rootStyle.getPropertyValue('--theme-section-title-color'))
        || { ...LOGO_BLUE, a: 1 };
};

const getResumePreviewVisualColor = (element: Element, point: { x: number; y: number }) => {
    const preview = element.closest('.resume-preview, .preview-wrapper, #resume-preview');
    if (!preview) return null;

    const rect = preview.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;

    const relativeY = point.y - rect.top;
    const isHeaderBand = relativeY >= 0 && relativeY <= Math.min(rect.height * 0.18, 96);
    const isAccentElement = Boolean(
        element.closest('#resume-name, #contact-info, #profile-pic-container, .section-title')
    );

    if (!isHeaderBand && !isAccentElement) return null;
    return getThemeAccentColor();
};

const isLogoBackgroundCandidate = (element: Element, logoRect: DOMRect) => {
    const tagName = element.tagName.toLowerCase();
    const rect = element.getBoundingClientRect();
    const isStructural = ['section', 'main', 'footer', 'article', 'body', 'html'].includes(tagName);
    const overlapWidth = Math.max(0, Math.min(rect.right, logoRect.right) - Math.max(rect.left, logoRect.left));
    const overlapHeight = Math.max(0, Math.min(rect.bottom, logoRect.bottom) - Math.max(rect.top, logoRect.top));
    const overlapRatio = (overlapWidth * overlapHeight) / Math.max(1, logoRect.width * logoRect.height);
    const isMeaningfulSurface = rect.width >= logoRect.width * 0.85 && rect.height >= logoRect.height * 1.05;
    const isInteractive = ['button', 'a', 'input', 'textarea', 'select'].includes(tagName);

    if (isInteractive && !isMeaningfulSurface && overlapRatio < 0.42) return false;

    return isStructural || isMeaningfulSurface || overlapRatio >= 0.18;
};

const getElementBackgroundColors = (element: Element | null) => {
    if (!element) return [];

    const style = getComputedStyle(element);
    const backgroundColor = parseCssColor(style.backgroundColor);
    const colors = extractCssColors(style.backgroundImage);

    if (backgroundColor && backgroundColor.a > 0.08) {
        colors.unshift(backgroundColor);
    }

    return colors;
};

const getElementInkColors = (element: Element | null) => {
    if (!element) return [];

    const style = getComputedStyle(element);
    const colors = [
        style.color,
        style.borderTopColor,
        style.borderRightColor,
        style.borderBottomColor,
        style.borderLeftColor,
        style.fill,
        style.stroke,
    ]
        .map(parseCssColor)
        .filter((color): color is RgbaColor => color !== null && color.a > 0.18);

    return colors;
};

const getReadableBackgroundColors = (element: Element | null) => {
    const colors: RgbaColor[] = [];
    let current: Element | null = element;

    while (current && colors.length < 8) {
        colors.push(...getElementBackgroundColors(current));
        current = current.parentElement;
    }

    return colors;
};

const getLogoBackgroundDecisionAtPoint = (point: { x: number; y: number }, logoRect: DOMRect) => {
    const candidates = document.elementsFromPoint(point.x, point.y).filter(element => (
        !element.closest('header.app-safe-header')
        && !element.closest('.vel-header-chrome-surface')
        && !element.closest('.nav-experiment-modal-root')
        && isLogoBackgroundCandidate(element, logoRect)
    ));

    let lightSurfaceVotes = 0;
    let visualVotes = 0;

    for (const element of candidates) {
        const directColors = getElementBackgroundColors(element).filter(color => color.a > 0.12);
        const inkColors = getElementInkColors(element);
        const resumeVisualColor = getResumePreviewVisualColor(element, point);
        const isResumeVisual = Boolean(element.closest('.resume-preview, .preview-wrapper, #resume-preview'));
        const hasMeaningfulInk = isResumeVisual
            || ['svg', 'path', 'h1', 'h2', 'h3', 'span'].includes(element.tagName.toLowerCase())
            || element.classList.contains('section-title');

        if (resumeVisualColor && shouldUseWhiteLogoForColor(resumeVisualColor)) {
            visualVotes += 2;
            continue;
        }

        if (directColors.some(shouldUseWhiteLogoForColor)) {
            visualVotes += 2;
            continue;
        }

        if (hasMeaningfulInk && inkColors.some(shouldUseWhiteLogoForInkColor)) {
            visualVotes += isResumeVisual ? 2 : 1;
            continue;
        }

        if (directColors.some(color => color.a > 0.72 && relativeLuminance(color) > 0.72)) {
            lightSurfaceVotes += 1;
        }
    }

    for (const element of candidates) {
        const inheritedColors = getReadableBackgroundColors(element).filter(color => color.a > 0.15);
        if (!inheritedColors.length) continue;

        if (inheritedColors.some(shouldUseWhiteLogoForColor)) {
            visualVotes += 1;
            continue;
        }

        if (inheritedColors.some(color => color.a > 0.72 && relativeLuminance(color) > 0.72)) {
            lightSurfaceVotes += 1;
        }
    }

    if (visualVotes > 0) return 'white';
    if (lightSurfaceVotes > 0) return 'blue';

    return null;
};

const shouldUseWhiteLogo = (logoElement: HTMLElement | null) => {
    if (typeof document === 'undefined' || !logoElement) return false;

    const rect = logoElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;

    const points = [
        { x: rect.left + rect.width * 0.2, y: rect.top + rect.height * 0.35 },
        { x: rect.left + rect.width * 0.5, y: rect.top + rect.height * 0.35 },
        { x: rect.left + rect.width * 0.8, y: rect.top + rect.height * 0.35 },
        { x: rect.left + rect.width * 0.2, y: rect.top + rect.height * 0.65 },
        { x: rect.left + rect.width * 0.5, y: rect.top + rect.height * 0.65 },
        { x: rect.left + rect.width * 0.8, y: rect.top + rect.height * 0.65 },
    ];

    let samples = 0;
    let whiteVotes = 0;

    points.forEach(point => {
        const decision = getLogoBackgroundDecisionAtPoint(point, rect);
        if (!decision) return;

        samples += 1;
        if (decision === 'white') {
            whiteVotes += 1;
        }
    });

    return samples >= 3 && whiteVotes >= Math.max(2, Math.ceil(samples * 0.5));
};

const parseCssPixels = (value: string | null) => {
    if (!value) return 0;
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : 0;
};

const getHeaderSurfaceFrame = (topBleed: number, surfaceHeight: number): React.CSSProperties => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return {};

    const viewport = window.visualViewport;
    const rootStyles = getComputedStyle(document.documentElement);
    const safeTop = parseCssPixels(rootStyles.getPropertyValue('--app-safe-top'));
    const safeLeft = parseCssPixels(rootStyles.getPropertyValue('--app-safe-left'));
    const safeRight = parseCssPixels(rootStyles.getPropertyValue('--app-safe-right'));
    const scrollY = window.scrollY || window.pageYOffset || 0;
    const scrollX = window.scrollX || window.pageXOffset || 0;
    const viewportTop = viewport?.offsetTop ?? 0;
    const viewportLeft = viewport?.offsetLeft ?? 0;
    const width = viewport?.width ?? window.innerWidth;

    return {
        top: scrollY - safeTop - topBleed,
        left: scrollX + viewportLeft - safeLeft,
        width: width + safeLeft + safeRight,
        height: safeTop + viewportTop + topBleed + surfaceHeight,
    };
};

const HeaderChromeSurface: React.FC<{
    style: React.CSSProperties;
    topBleed: number;
    surfaceHeight: number;
}> = ({ style, topBleed, surfaceHeight }) => {
    const [frame, setFrame] = useState<React.CSSProperties>(() => getHeaderSurfaceFrame(topBleed, surfaceHeight));

    useLayoutEffect(() => {
        if (typeof window === 'undefined') return undefined;

        let frameId = 0;
        const updateFrame = () => {
            if (frameId) window.cancelAnimationFrame(frameId);
            frameId = window.requestAnimationFrame(() => {
                setFrame(getHeaderSurfaceFrame(topBleed, surfaceHeight));
            });
        };

        updateFrame();
        window.addEventListener('scroll', updateFrame, { passive: true });
        window.addEventListener('resize', updateFrame);
        window.visualViewport?.addEventListener('scroll', updateFrame);
        window.visualViewport?.addEventListener('resize', updateFrame);

        return () => {
            if (frameId) window.cancelAnimationFrame(frameId);
            window.removeEventListener('scroll', updateFrame);
            window.removeEventListener('resize', updateFrame);
            window.visualViewport?.removeEventListener('scroll', updateFrame);
            window.visualViewport?.removeEventListener('resize', updateFrame);
        };
    }, [topBleed, surfaceHeight]);

    return (
        <div
            aria-hidden="true"
            className="vel-header-chrome-surface"
            style={{ ...style, ...frame }}
        />
    );
};

const FeedbackHeader: React.FC<FeedbackHeaderProps> = ({
    userData,
    onOpenMyResumes,
    onOpenProfile,
    onOpenBugReport,
    liquidNavConfig,
}) => {
    const { status, openFeedback, closeFeedback, submitFeedback } = useFeedback();
    const [panel, setPanel] = useState<HeaderPanel>(null);
    const [notifications, setNotifications] = useState<Notification[]>(_notifications);
    const [rating, setRating] = useState(0);
    const [feedbackText, setFeedbackText] = useState('');
    const [logoContrastMode, setLogoContrastMode] = useState<'blue' | 'white'>('blue');
    const headerRef = useRef<HTMLElement>(null);
    const logoProbeRef = useRef<HTMLDivElement>(null);
    const logoModeRef = useRef<'blue' | 'white'>('blue');
    const logoCandidateRef = useRef<'blue' | 'white'>('blue');
    const logoCandidateSinceRef = useRef(0);
    const logoContrastFrameRef = useRef(0);
    const logoContrastTimerRef = useRef<number | null>(null);
    const backdropLab = headerBackdropConfig;

    const feedbackOpen = status === 'open' || status === 'submitting' || status === 'thank_you';
    const isOpen = panel !== null || feedbackOpen;
    const unreadCount = notifications.filter(item => !item.read).length;

    const currentPanel = feedbackOpen ? 'feedback' : panel;
    const headerHeight = useMemo(() => {
        if (currentPanel === 'feedback') return '580px';
        if (currentPanel === 'menu') return 'min(690px, calc(var(--app-vv-height) - var(--app-safe-top) - max(var(--app-safe-bottom), var(--app-vv-bottom)) - 3rem))';
        if (currentPanel === 'notifications') return '360px';
        return '56px';
    }, [currentPanel]);

    const headerButtonStyle = useMemo(() => {
        const nextRgb = hexToRgb(liquidNavConfig?.nextBgStart ?? '#0056d6');
        const prevRgb = hexToRgb(liquidNavConfig?.prevBgColor ?? '#0a0c12');

        return {
            '--liquid-btn-next-bg-start': liquidNavConfig?.nextBgStart ?? '#0056d6',
            '--liquid-btn-next-bg-end': liquidNavConfig?.nextBgEnd ?? '#3b82f6',
            '--liquid-btn-next-bg-alpha': liquidNavConfig?.nextBgAlpha ?? 0.9,
            '--liquid-btn-next-border-alpha': liquidNavConfig?.nextBorderAlpha ?? 0.35,
            '--liquid-btn-next-blur': `${liquidNavConfig?.nextBlur ?? 24}px`,
            '--liquid-btn-next-shadow-opacity': liquidNavConfig?.nextShadowOpacity ?? 0.05,
            '--liquid-btn-next-text-color': liquidNavConfig?.nextTextColor ?? '#ffffff',
            '--liquid-btn-next-bg-rgb': `${nextRgb.r}, ${nextRgb.g}, ${nextRgb.b}`,
            '--liquid-btn-prev-bg-rgb': `${prevRgb.r}, ${prevRgb.g}, ${prevRgb.b}`,
            '--liquid-btn-prev-bg-alpha': liquidNavConfig?.prevBgAlpha ?? 0.65,
            '--liquid-btn-prev-border-alpha': liquidNavConfig?.prevBorderAlpha ?? 0.4,
            '--liquid-btn-prev-blur': `${liquidNavConfig?.prevBlur ?? 10}px`,
            '--liquid-nav-highlight': liquidNavConfig?.highlight ?? 0.2,
            '--liquid-nav-tint': liquidNavConfig?.tint ?? 0.08,
        } as React.CSSProperties;
    }, [liquidNavConfig]);

    useModalScrollLock(isOpen, true);

    useEffect(() => subscribeToNotifications(() => setNotifications([..._notifications])), []);

    useEffect(() => {
        if (typeof window === 'undefined') return;
        HEADER_BACKDROP_STORAGE_KEYS.forEach(key => window.localStorage.removeItem(key));
    }, []);

    useLayoutEffect(() => {
        if (typeof document === 'undefined' || typeof window === 'undefined') return undefined;

        const root = document.documentElement;
        const metaThemeColor = document.querySelector('meta[name="theme-color"]');
        const rootElement = document.getElementById('root');

        const notifyChromeChange = () => {
            window.dispatchEvent(new Event('vel-header-chrome-change'));
            window.dispatchEvent(new Event('resize'));
        };

        const applyChrome = () => {
            const isProfileChromeRoute = window.location.hash.startsWith('#/perfil') || window.location.hash.startsWith('#perfil');
            const headerChromeColor = isProfileChromeRoute ? '#ffffff' : backdropLab.color;
            root.classList.add('vel-header-chrome-active');
            root.style.setProperty('--vel-header-chrome-theme', headerChromeColor);
            document.body.style.setProperty('background-color', headerChromeColor, 'important');
            root.style.setProperty('background-color', headerChromeColor, 'important');
            rootElement?.style.setProperty('background-color', headerChromeColor, 'important');
            metaThemeColor?.setAttribute('content', headerChromeColor);
            notifyChromeChange();
            window.setTimeout(notifyChromeChange, 0);
        };

        applyChrome();
        window.addEventListener('hashchange', applyChrome);

        return () => {
            root.classList.remove('vel-header-chrome-active');
            root.style.removeProperty('--vel-header-chrome-theme');
            window.removeEventListener('hashchange', applyChrome);
            notifyChromeChange();
        };
    }, [backdropLab.color]);

    useEffect(() => {
        if (status === 'open') setPanel('feedback');
        if (status === 'thank_you') {
            setPanel('feedback');
            setRating(0);
            setFeedbackText('');
        }
        if (status === 'idle') {
            setPanel(prev => prev === 'feedback' ? null : prev);
        }
    }, [status]);

    useEffect(() => {
        if (typeof window === 'undefined') return undefined;

        const clearPendingTimer = () => {
            if (logoContrastTimerRef.current !== null) {
                window.clearTimeout(logoContrastTimerRef.current);
                logoContrastTimerRef.current = null;
            }
        };

        const commitMode = (nextMode: 'blue' | 'white') => {
            logoModeRef.current = nextMode;
            logoCandidateRef.current = nextMode;
            setLogoContrastMode(nextMode);
        };

        const updateLogoContrast = () => {
            if (logoContrastFrameRef.current) {
                window.cancelAnimationFrame(logoContrastFrameRef.current);
            }

            logoContrastFrameRef.current = window.requestAnimationFrame(() => {
                logoContrastFrameRef.current = 0;

                if (window.location.hash.startsWith('#/perfil') || window.location.hash.startsWith('#perfil')) {
                    commitMode('blue');
                    return;
                }

                const nextMode = shouldUseWhiteLogo(logoProbeRef.current) ? 'white' : 'blue';
                const currentMode = logoModeRef.current;
                const now = window.performance.now();

                if (nextMode === currentMode) {
                    logoCandidateRef.current = currentMode;
                    logoCandidateSinceRef.current = now;
                    clearPendingTimer();
                    return;
                }

                if (nextMode !== logoCandidateRef.current) {
                    logoCandidateRef.current = nextMode;
                    logoCandidateSinceRef.current = now;
                    clearPendingTimer();
                }

                const requiredStableTime = nextMode === 'white' ? 240 : 320;
                const elapsed = now - logoCandidateSinceRef.current;

                if (elapsed >= requiredStableTime) {
                    clearPendingTimer();
                    commitMode(nextMode);
                    return;
                }

                clearPendingTimer();
                logoContrastTimerRef.current = window.setTimeout(updateLogoContrast, requiredStableTime - elapsed + 40);
            });
        };

        if (isOpen) {
            clearPendingTimer();
            commitMode('blue');
            return undefined;
        }

        const safeShell = document.querySelector('.app-safe-shell');

        updateLogoContrast();
        window.addEventListener('scroll', updateLogoContrast, { passive: true });
        window.addEventListener('hashchange', updateLogoContrast);
        window.addEventListener('resize', updateLogoContrast);
        document.addEventListener('scroll', updateLogoContrast, { passive: true, capture: true });
        safeShell?.addEventListener('scroll', updateLogoContrast, { passive: true });
        window.visualViewport?.addEventListener('scroll', updateLogoContrast);
        window.visualViewport?.addEventListener('resize', updateLogoContrast);

        return () => {
            clearPendingTimer();
            if (logoContrastFrameRef.current) {
                window.cancelAnimationFrame(logoContrastFrameRef.current);
                logoContrastFrameRef.current = 0;
            }
            window.removeEventListener('scroll', updateLogoContrast);
            window.removeEventListener('hashchange', updateLogoContrast);
            window.removeEventListener('resize', updateLogoContrast);
            document.removeEventListener('scroll', updateLogoContrast, true);
            safeShell?.removeEventListener('scroll', updateLogoContrast);
            window.visualViewport?.removeEventListener('scroll', updateLogoContrast);
            window.visualViewport?.removeEventListener('resize', updateLogoContrast);
        };
    }, [isOpen]);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            setPanel(null);
            closeFeedback();
        };

        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [closeFeedback, feedbackOpen]);

    const closePanel = () => {
        setPanel(null);
        closeFeedback();
    };

    const runMenuAction = (action: () => void) => {
        setPanel(null);
        closeFeedback();
        window.setTimeout(action, 80);
    };

    const togglePanel = (nextPanel: HeaderPanel) => {
        closeFeedback();
        setPanel(prev => (prev === nextPanel ? null : nextPanel));
    };

    const handleOpenFeedback = () => {
        setPanel('feedback');
        openFeedback();
    };

    const handleInstall = async () => {
        const prompt = window.deferredPrompt;
        if (!prompt) return;

        await prompt.prompt();
        await prompt.userChoice.catch(() => null);
        window.deferredPrompt = null;
        closePanel();
    };

    const handleSubmitFeedback = async () => {
        if (!rating || status === 'submitting') return;

        await submitFeedback({
            rating,
            text: feedbackText.trim(),
            author: userData.name || 'Anonimo',
            email: userData.email || 'sem-email',
        });
    };

    const openNotifications = () => {
        togglePanel('notifications');
        markNotificationsRead();
    };

    const surfaceHeight = Math.max(backdropLab.surfaceHeight, backdropLab.solidHeight + 40, backdropLab.fadeEnd);
    const fadeEnd = Math.min(surfaceHeight, Math.max(backdropLab.fadeEnd, backdropLab.solidHeight + 40));
    const fadeMid = Math.round(backdropLab.solidHeight + ((fadeEnd - backdropLab.solidHeight) * 0.5));
    const backdropRgb = hexToRgb(backdropLab.color);
    const statusOpacity = Number((backdropLab.opacity * backdropLab.statusAlpha).toFixed(3));
    const fadeOpacity = Number((backdropLab.opacity * backdropLab.fadeMidAlpha).toFixed(3));

    const backdropLayerStyle = {
        '--vel-header-backdrop-rgb': `${backdropRgb.r} ${backdropRgb.g} ${backdropRgb.b}`,
        '--vel-header-backdrop-opacity': backdropLab.opacity,
        '--vel-header-surface-status-opacity': statusOpacity,
        '--vel-header-surface-fade-opacity': fadeOpacity,
        '--vel-header-backdrop-blur': `${backdropLab.blur}px`,
        '--vel-header-backdrop-saturate': `${backdropLab.saturate}%`,
        '--vel-header-surface-status-alpha': backdropLab.statusAlpha,
        '--vel-header-surface-top-bleed': `${backdropLab.topBleed}px`,
        '--vel-header-surface-height': `${surfaceHeight}px`,
        '--vel-header-backdrop-solid': `${backdropLab.solidHeight}px`,
        '--vel-header-backdrop-fade-mid': `${fadeMid}px`,
        '--vel-header-backdrop-fade-end': `${fadeEnd}px`,
        '--vel-header-backdrop-fade-mid-alpha': backdropLab.fadeMidAlpha,
    } as React.CSSProperties;

    const renderMenuButton = (
        label: string,
        icon: React.ReactNode,
        action: () => void,
        className = menuButtonBase,
        disabled = false,
        trailing?: React.ReactNode,
    ) => (
        <button type="button" onClick={() => runMenuAction(action)} className={className} disabled={disabled}>
            <span className="vel-header-menu-icon w-8 h-8 rounded-lg bg-white text-blue-700 flex items-center justify-center flex-shrink-0 shadow-sm">
                {icon}
            </span>
            <span className="min-w-0 flex-1 text-left">{label}</span>
            {trailing}
        </button>
    );

    const panelTitle = currentPanel === 'menu'
        ? 'Menu'
        : currentPanel === 'notifications'
            ? 'Notificações'
            : currentPanel === 'feedback'
                ? 'Avaliação'
                : '';
    const panelIcon = currentPanel === 'menu'
        ? <Menu size={18} />
        : currentPanel === 'notifications'
            ? <Bell size={18} />
            : currentPanel === 'feedback'
                ? <Star size={18} />
                : null;
    const panelCloseLabel = currentPanel === 'notifications'
        ? 'Fechar notificações'
        : currentPanel === 'feedback'
            ? 'Fechar avaliação'
            : 'Fechar menu';

    const headerContent = (
            <header
                ref={headerRef}
                className={`fixed app-safe-header rounded-[32px] z-50 transition-all duration-500 ease-in-out flex flex-col border ${isOpen ? 'pointer-events-auto border-white/10 bg-white text-gray-800 shadow-2xl' : 'pointer-events-none border-transparent bg-transparent text-gray-900 shadow-none'} ${isOpen ? 'overflow-visible' : 'overflow-hidden'}`}
                style={{ height: headerHeight, transformOrigin: 'top', willChange: 'height, background-color' }}
            >
                <div className={`flex items-center justify-between px-3 sm:px-5 h-14 shrink-0 relative z-10 ${isOpen ? 'border-b border-gray-100' : 'border-b border-transparent'}`}>
                    {isOpen ? (
                        <>
                            <div className="pointer-events-none relative flex min-w-0 items-center gap-2.5">
                                <span className="vel-header-modal-icon h-10 w-10 flex items-center justify-center rounded-full text-blue-700">
                                    {panelIcon}
                                </span>
                                <h3 className="truncate font-poppins text-base font-semibold text-gray-800">
                                    {panelTitle}
                                </h3>
                            </div>
                            <button
                                type="button"
                                aria-label={panelCloseLabel}
                                onClick={closePanel}
                                className="vel-header-modal-btn pointer-events-auto h-10 w-10 flex items-center justify-center rounded-full transition focus:outline-none"
                            >
                                <X size={18} />
                            </button>
                        </>
                    ) : (
                        <>
                            <nav className="pointer-events-auto relative flex items-center" style={headerButtonStyle}>
                                <button
                                    type="button"
                                    aria-label="Abrir menu"
                                    onClick={() => togglePanel('menu')}
                                    className="vel-header-btn vel-header-btn-glass h-10 w-10 flex items-center justify-center rounded-full text-white transition focus:outline-none"
                                >
                                    <Menu size={20} />
                                </button>
                            </nav>

                            <button
                                type="button"
                                aria-label="Ir para a página principal"
                                onClick={() => { window.location.hash = '/'; }}
                                className="pointer-events-auto absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-0 bg-transparent p-0 transition-transform active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-4"
                            >
                                <div
                                    ref={logoProbeRef}
                                    className={`vel-header-logo-stack ${logoContrastMode === 'white' ? 'is-white' : 'is-blue'}`}
                                >
                                    <img
                                        src="/logo-azul.png"
                                        alt="Vel Curriculo"
                                        className="vel-header-logo vel-header-logo-blue"
                                    />
                                    <img
                                        src="/logo-azul.png"
                                        alt=""
                                        aria-hidden="true"
                                        className="vel-header-logo vel-header-logo-white"
                                    />
                                </div>
                            </button>

                            <nav className="pointer-events-auto relative flex items-center gap-2 sm:gap-3 -mr-1" style={headerButtonStyle}>
                                <button
                                    type="button"
                                    aria-label="Notificações"
                                    onClick={openNotifications}
                                    className="vel-header-btn vel-header-btn-glass flex h-10 w-10 items-center justify-center rounded-full text-white transition"
                                >
                                    <Bell size={18} />
                                    {unreadCount > 0 && <span className="vel-header-badge h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-white" />}
                                </button>

                                <button
                                    type="button"
                                    aria-label="Meu perfil"
                                    onClick={() => runMenuAction(onOpenProfile)}
                                    className="vel-header-btn vel-header-btn-glass flex h-10 w-10 items-center justify-center rounded-full text-white"
                                >
                                    <User size={18} />
                                </button>
                            </nav>
                        </>
                    )}
                </div>

                {currentPanel === 'menu' && (
                    <div className="vel-header-menu-panel absolute top-14 left-0 right-0 bottom-0 p-4 sm:p-6 flex flex-col transition-all duration-300 opacity-100 translate-y-0 z-20 overflow-y-auto" data-modal-scroll-allowed>
                        <div className="vel-header-menu-list grid gap-2">
                            {renderMenuButton('Meus Currículos', <FileText size={16} />, onOpenMyResumes)}
                            {renderMenuButton('Avaliar o App', <Star size={16} />, handleOpenFeedback)}
                            {renderMenuButton('Meus Cupons', <Ticket size={16} />, () => { window.location.hash = '/meus-cupons'; })}
                            {renderMenuButton('Relatar Bug', <Bug size={16} />, onOpenBugReport)}
                            {renderMenuButton(
                                window.deferredPrompt ? 'Instalar App' : 'App Instalado',
                                <Smartphone size={16} />,
                                handleInstall,
                                `${menuButtonBase} ${window.deferredPrompt ? 'bg-blue-600 hover:bg-blue-700 text-white border-blue-600' : 'text-gray-400 cursor-not-allowed'}`,
                                !window.deferredPrompt,
                            )}
                        </div>

                        <div className="border-t border-gray-100 my-3" />

                        <div className="vel-header-contact-list flex flex-col gap-1">
                            <span className="vel-header-contact-title text-xs text-gray-400 font-medium px-1 mb-1">Contato</span>
                            <a href="https://wa.me/5537984116034" target="_blank" rel="noopener noreferrer" onClick={closePanel} className="vel-header-contact-link flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-gray-50 text-gray-700 text-sm font-medium transition-colors">
                                <span className="vel-header-contact-icon w-7 h-7 rounded-full bg-green-100 text-green-600 flex items-center justify-center"><MessageCircle size={15} /></span>
                                WhatsApp
                            </a>
                            <a href="mailto:contato@velcurriculo.com.br" onClick={closePanel} className="vel-header-contact-link flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-gray-50 text-gray-700 text-sm font-medium transition-colors">
                                <span className="vel-header-contact-icon w-7 h-7 rounded-full bg-purple-100 text-purple-600 flex items-center justify-center"><Mail size={15} /></span>
                                E-mail
                            </a>
                            <a href="https://www.instagram.com/velcurriculo/" target="_blank" rel="noopener noreferrer" onClick={closePanel} className="vel-header-contact-link flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-gray-50 text-gray-700 text-sm font-medium transition-colors">
                                <span className="vel-header-contact-icon w-7 h-7 rounded-full bg-pink-100 text-pink-600 flex items-center justify-center"><Instagram size={15} /></span>
                                Instagram
                            </a>
                        </div>
                    </div>
                )}

                {currentPanel === 'notifications' && (
                    <div className="absolute top-14 left-0 right-0 bottom-0 p-4 sm:p-6 overflow-y-auto z-20" data-modal-scroll-allowed>
                        <div className="space-y-2">
                            {notifications.length === 0 ? (
                                <div className="rounded-2xl bg-gray-50 border border-gray-100 p-5 text-center text-xs font-medium text-gray-500">
                                    Nada novo por aqui
                                </div>
                            ) : notifications.map(item => (
                                <div key={item.id} className="rounded-2xl bg-gray-50 border border-gray-100 p-4">
                                    <div className="flex items-start gap-3">
                                        <span className={`vel-header-notification-icon mt-0.5 h-8 w-8 rounded-lg flex items-center justify-center ${toneClass[item.type]}`}>
                                            <Bell size={15} />
                                        </span>
                                        <div className="min-w-0">
                                            <p className="text-sm font-bold text-gray-800">{item.title}</p>
                                            <p className="text-sm text-gray-600 leading-relaxed">{item.body}</p>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {currentPanel === 'feedback' && (
                    <div className="absolute top-14 left-0 right-0 bottom-0 p-5 sm:p-6 flex flex-col items-center transition-all duration-300 z-20" data-modal-scroll-allowed>
                        {status === 'thank_you' ? (
                            <div className="flex flex-col items-center text-center">
                                <div className="w-16 h-16 rounded-full bg-green-100 text-green-700 flex items-center justify-center mb-4">
                                    <Check size={30} />
                                </div>
                                <h3 className="text-xl font-poppins font-bold text-gray-800 mb-2">Obrigado!</h3>
                                <p className="text-gray-500 text-sm max-w-sm">Sua avaliacao foi enviada e ajuda a melhorar o Vel Curriculo.</p>
                            </div>
                        ) : (
                            <>
                                <div className="flex flex-1 flex-col items-center justify-center w-full pb-3">
                                    <h3 className="bg-gradient-to-r from-[#0056D6] via-blue-500 to-sky-400 bg-clip-text text-center font-poppins text-3xl font-bold leading-[1.08] text-transparent mb-7">
                                        Como foi sua<br />experiência?
                                    </h3>
                                    <div className="flex gap-3 mb-6" role="radiogroup" aria-label="Nota da experiência">
                                        {[1, 2, 3, 4, 5].map(star => (
                                            <button
                                                key={star}
                                                type="button"
                                                onClick={() => setRating(star)}
                                                className="transform transition hover:scale-125 focus:outline-none active:scale-95 text-amber-400"
                                                aria-label={`${star} estrelas`}
                                            >
                                                <Star size={34} fill={star <= rating ? 'currentColor' : 'none'} />
                                            </button>
                                        ))}
                                    </div>
                                    <textarea
                                        className="w-full max-w-md bg-gray-50 border border-gray-200 rounded-2xl p-5 text-sm md:text-base focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none resize-none h-28 text-gray-700 placeholder-gray-400 shadow-inner transition-all"
                                        placeholder="Conte-nos o que achou..."
                                        value={feedbackText}
                                        onChange={event => setFeedbackText(event.target.value)}
                                        disabled={status === 'submitting'}
                                    />
                                </div>
                                <button
                                    type="button"
                                    onClick={handleSubmitFeedback}
                                    disabled={!rating || status === 'submitting'}
                                    className={`mb-4 w-full max-w-md py-3.5 rounded-full font-bold flex items-center justify-center gap-2 transition-all shadow-lg ${rating && status !== 'submitting' ? 'bg-gradient-to-r from-blue-600 to-blue-700 text-white hover:shadow-blue-500/30 hover:-translate-y-0.5 active:translate-y-0' : 'bg-gray-300 text-gray-500 cursor-not-allowed shadow-none'}`}
                                >
                                    {status === 'submitting' ? 'Enviando...' : <><Send size={18} /> Enviar avaliação</>}
                                </button>
                            </>
                        )}
                    </div>
                )}
            </header>
    );

    if (isOpen) {
        return (
            <StableModalOverlay enabled={true} className="z-[9999]">
                <button
                    type="button"
                    aria-label="Fechar menu do cabecalho"
                    className="nav-experiment-modal-backdrop"
                    onClick={closePanel}
                />
                {headerContent}
            </StableModalOverlay>
        );
    }

    return (
        <>
            <HeaderChromeSurface
                style={backdropLayerStyle}
                topBleed={backdropLab.topBleed}
                surfaceHeight={surfaceHeight}
            />
            {headerContent}
        </>
    );
};

export default FeedbackHeader;
