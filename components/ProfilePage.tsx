import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Cropper from 'react-easy-crop';
import type { Area } from 'react-easy-crop';
import type { PublicResumeSite, ResumeData, UserProfile, UserResume } from '../types';
import { downloadCanvaResumePdf } from '../services/canvaPdfDownload';
import { downloadCanvaResumeDocx } from '../services/canvaDocxExport';
import { StableModalOverlay } from './StableModalOverlay';

const STORAGE_KEY = '@velcurriculo:profile_session_v1';
const PROFILE_PHOTO_STORAGE_PREFIX = '@velcurriculo:profile_photo:';
export const PROFILE_SETUP_CONTEXT_KEY = '@velcurriculo:profile_setup_context_v1';

type DashboardResume = UserResume & { renderToken?: string | null };
type ProfileView = 'profile' | 'site';
type NoticeType = 'success' | 'error' | 'warning';

interface Dashboard {
  profile: UserProfile;
  resumes: DashboardResume[];
  site: PublicResumeSite | null;
  suggestedSlug: string;
}

interface SetupContext {
  email?: string;
  setupToken?: string | null;
}

interface ProfilePageProps {
  initialView?: ProfileView;
  embedded?: boolean;
}

function publicUrl(slug?: string | null) {
  return slug ? `https://${slug}.velcurriculo.com.br` : '';
}

function profileFromResume(resume?: ResumeData | null) {
  return {
    name: resume?.personalInfo?.name || 'Profissional',
    title: resume?.personalInfo?.jobTitle || '',
    photo: resume?.personalInfo?.profilePicture || '',
  };
}

function formatDate(date?: string) {
  if (!date) return 'Data indisponível';
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return 'Data indisponível';
  return parsed.toLocaleDateString('pt-BR');
}

function readSetupContext(): SetupContext {
  try {
    const raw = sessionStorage.getItem(PROFILE_SETUP_CONTEXT_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch { return {}; }
}

export function storeProfileSetupContext(context: SetupContext) {
  try {
    sessionStorage.setItem(PROFILE_SETUP_CONTEXT_KEY, JSON.stringify(context));
  } catch { /* silent */ }
}

// ─── Ícones SVG inline ────────────────────────────────────────────────────────

const createProfileCroppedImage = async (imageSrc: string, croppedAreaPixels: Area): Promise<string> => {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = reject;
    image.src = imageSrc;
  });

  const canvas = document.createElement('canvas');
  const size = Math.min(croppedAreaPixels.width, croppedAreaPixels.height, 512);
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2, 0, 2 * Math.PI);
  ctx.clip();
  ctx.drawImage(
    image,
    croppedAreaPixels.x,
    croppedAreaPixels.y,
    croppedAreaPixels.width,
    croppedAreaPixels.height,
    0,
    0,
    size,
    size
  );

  return canvas.toDataURL('image/png', 1.0);
};

function ProfilePhotoCropModal({
  imageSrc,
  onConfirm,
  onCancel,
}: {
  imageSrc: string;
  onConfirm: (croppedBase64: string) => void;
  onCancel: () => void;
}) {
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);

  const onCropComplete = useCallback((_croppedArea: Area, croppedPixels: Area) => {
    setCroppedAreaPixels(croppedPixels);
  }, []);

  const handleConfirm = async () => {
    if (!croppedAreaPixels) return;
    setIsProcessing(true);
    try {
      onConfirm(await createProfileCroppedImage(imageSrc, croppedAreaPixels));
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <StableModalOverlay enabled={true} className="z-[9999]">
      <div className="nav-experiment-modal-backdrop" />
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md mx-4 overflow-hidden nav-experiment-modal-panel" data-modal-scroll-allowed>
        <div className="px-5 py-4 border-b border-gray-100">
          <h3 className="text-lg font-bold text-gray-900">Recortar foto de perfil</h3>
          <p className="text-sm text-gray-500 mt-1">Ajuste a área de recorte circular.</p>
        </div>
        <div className="relative w-full" style={{ height: 320 }}>
          <Cropper
            image={imageSrc}
            crop={crop}
            zoom={zoom}
            aspect={1}
            cropShape="round"
            showGrid={false}
            onCropChange={setCrop}
            onZoomChange={setZoom}
            onCropComplete={onCropComplete}
          />
        </div>
        <div className="px-5 py-3 border-t border-gray-100">
          <label className="flex items-center gap-3 text-sm text-gray-600">
            <span className="flex-shrink-0">Zoom</span>
            <input
              type="range"
              min={1}
              max={3}
              step={0.05}
              value={zoom}
              onChange={event => setZoom(Number(event.target.value))}
              className="flex-1 h-1.5 bg-gray-200 rounded-full appearance-none cursor-pointer accent-blue-600"
            />
          </label>
        </div>
        <div className="flex gap-3 px-5 py-4 border-t border-gray-100">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 py-2.5 px-4 rounded-full border border-gray-200 text-gray-700 font-semibold hover:bg-gray-50 transition-colors"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={isProcessing}
            className="flex-1 py-2.5 px-4 rounded-full bg-blue-600 text-white font-semibold hover:bg-blue-700 transition-colors disabled:opacity-60"
          >
            {isProcessing ? 'Processando...' : 'Confirmar'}
          </button>
        </div>
      </div>
    </StableModalOverlay>
  );
}

const IcoArrowLeft = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M19 12H5" /><path d="m12 19-7-7 7-7" />
  </svg>
);
const IcoDownload = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" />
  </svg>
);
const IcoFile = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" />
    <polyline points="14 2 14 8 20 8" />
  </svg>
);
const IcoGlobe = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="17" height="17" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10" />
    <line x1="2" y1="12" x2="22" y2="12" />
    <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
  </svg>
);
const IcoLogOut = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="17" height="17" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
    <polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" />
  </svg>
);
const IcoChevronRight = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="9 18 15 12 9 6" />
  </svg>
);
const IcoExternalLink = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
    <polyline points="15 3 21 3 21 9" /><line x1="10" y1="14" x2="21" y2="3" />
  </svg>
);
const IcoSave = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
    <polyline points="17 21 17 13 7 13 7 21" /><polyline points="7 3 7 8 15 8" />
  </svg>
);
const IcoLock = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
  </svg>
);
const IcoCamera = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="30" height="30" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" />
    <circle cx="12" cy="13" r="3" />
  </svg>
);
const IcoGift = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="8" width="18" height="4" rx="1" /><path d="M12 8v13" /><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" /><path d="M7.5 8a2.5 2.5 0 1 1 2.5-2.5C10 7 12 8 12 8s2-1 2-2.5A2.5 2.5 0 1 1 16.5 8" />
  </svg>
);
const IcoEdit = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z" />
  </svg>
);
const IcoBell = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M13.73 21a2 2 0 0 1-3.46 0" />
  </svg>
);
const IcoShare = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="m8.6 13.5 6.8 4" /><path d="m15.4 6.5-6.8 4" />
  </svg>
);
const IcoCreditCard = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="2" y="5" width="20" height="14" rx="2" /><path d="M2 10h20" />
  </svg>
);
const IcoMessage = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15a4 4 0 0 1-4 4H7l-4 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z" />
  </svg>
);
const IcoChevronDown = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="6 9 12 15 18 9" />
  </svg>
);

// ─── Componente ───────────────────────────────────────────────────────────────

export default function ProfilePage({ initialView = 'profile', embedded = false }: ProfilePageProps) {
  const [view, setView] = useState<ProfileView>(initialView);
  const [setupContext, setSetupContext] = useState<SetupContext>(() => readSetupContext());
  const [sessionToken, setSessionToken] = useState('');
  const [email, setEmail] = useState(() => setupContext.email || '');
  const [pin, setPin] = useState('');
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSavingSite, setIsSavingSite] = useState(false);
  const [selectedResumeId, setSelectedResumeId] = useState('');
  const [slug, setSlug] = useState('');
  const [isPublished, setIsPublished] = useState(false);
  const [title, setTitle] = useState('');
  const [bio, setBio] = useState('');
  const [about, setAbout] = useState('');
  const [portfolioUrl, setPortfolioUrl] = useState('');
  const [linkedinUrl, setLinkedinUrl] = useState('');
  const [whatsappUrl, setWhatsappUrl] = useState('');
  const [notice, setNotice] = useState<{ message: string; type: NoticeType } | null>(null);
  const [profilePhoto, setProfilePhoto] = useState('');
  const [pendingProfileCropImage, setPendingProfileCropImage] = useState<string | null>(null);
  const profilePhotoInputRef = useRef<HTMLInputElement>(null);

  const setupToken = setupContext.setupToken || null;
  const selectedResume = useMemo(
    () => dashboard?.resumes.find(r => r.id === selectedResumeId) || dashboard?.resumes[0],
    [dashboard?.resumes, selectedResumeId]
  );
  const canOpenSavedSite = Boolean(
    dashboard?.site?.isPublished && dashboard.site.slug
    && dashboard.site.slug === slug && dashboard.site.resumeId === selectedResume?.id
  );

  const showNotice = (message: string, type: NoticeType = 'success') => {
    setNotice({ message, type });
    window.setTimeout(() => setNotice(c => c?.message === message ? null : c), 4500);
  };

  useEffect(() => {
    if (!dashboard?.profile?.id) return;
    const storedPhoto = localStorage.getItem(`${PROFILE_PHOTO_STORAGE_PREFIX}${dashboard.profile.id}`) || '';
    setProfilePhoto(storedPhoto || profileFromResume(selectedResume?.resumeSnapshot).photo || '');
  }, [dashboard?.profile?.id, selectedResume?.resumeSnapshot]);

  const handleProfilePhotoUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = loadEvent => {
      setPendingProfileCropImage(String(loadEvent.target?.result || ''));
    };
    reader.readAsDataURL(file);
  };

  const handleProfileCropConfirm = (croppedBase64: string) => {
    setProfilePhoto(croppedBase64);
    if (dashboard?.profile?.id) {
      localStorage.setItem(`${PROFILE_PHOTO_STORAGE_PREFIX}${dashboard.profile.id}`, croppedBase64);
    }
    setPendingProfileCropImage(null);
    showNotice('Foto de perfil atualizada.', 'success');
  };

  const navigateView = (nextView: ProfileView) => {
    setView(nextView);
    window.location.hash = nextView === 'site' ? '/perfil/site' : '/perfil';
  };

  const loadDashboard = async (token: string) => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/profile/me', { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Sessão expirada.');
      setDashboard(data);
      const site = data.site as PublicResumeSite | null;
      const first = data.resumes?.[0] as DashboardResume | undefined;
      setSelectedResumeId(site?.resumeId || first?.id || '');
      setSlug(site?.slug || data.suggestedSlug || '');
      setIsPublished(Boolean(site?.isPublished));
      setTitle(site?.title || first?.resumeSnapshot?.personalInfo?.jobTitle || '');
      setBio(site?.bio || first?.resumeSnapshot?.summary || '');
      setAbout(site?.about || first?.resumeSnapshot?.summary || '');
      setPortfolioUrl(site?.portfolioUrl || '');
      setLinkedinUrl(site?.linkedinUrl || first?.resumeSnapshot?.personalInfo?.linkedin || '');
      setWhatsappUrl(site?.whatsappUrl || first?.resumeSnapshot?.personalInfo?.whatsappPhone || first?.resumeSnapshot?.personalInfo?.phone || '');
    } catch (err) {
      localStorage.removeItem(STORAGE_KEY);
      setSessionToken('');
      showNotice((err as Error).message, 'warning');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const sync = () => {
      const hash = window.location.hash;
      setView(hash.includes('/perfil/site') ? 'site' : 'profile');
    };
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  useEffect(() => {
    const ctx = readSetupContext();
    setSetupContext(ctx);
    if (ctx.email) setEmail(ctx.email);
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return;
    try {
      const parsed = JSON.parse(stored);
      if (parsed.token) { setSessionToken(parsed.token); loadDashboard(parsed.token); }
    } catch { localStorage.removeItem(STORAGE_KEY); }
  }, []);

  const saveSession = (data: { token: string; expiresAt: string }) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ token: data.token, expiresAt: data.expiresAt }));
    sessionStorage.removeItem(PROFILE_SETUP_CONTEXT_KEY);
    setSetupContext({});
    setSessionToken(data.token);
    loadDashboard(data.token);
  };

  const submitAccess = async () => {
    setIsLoading(true);
    try {
      const endpoint = setupToken ? '/api/profile/setup-pin' : '/api/profile/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, pin, setupToken }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Não foi possível acessar o perfil.');
      saveSession(data);
      setPin('');
      showNotice(setupToken ? 'PIN criado. Perfil pronto.' : 'Perfil aberto com sucesso.', 'success');
    } catch (err) {
      showNotice((err as Error).message, 'error');
    } finally { setIsLoading(false); }
  };

  const logout = async () => {
    if (sessionToken) {
      await fetch('/api/profile/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${sessionToken}` },
      }).catch(() => null);
    }
    localStorage.removeItem(STORAGE_KEY);
    setSessionToken('');
    setDashboard(null);
    navigateView('profile');
  };

  const downloadResume = async (resume: DashboardResume, format: 'pdf' | 'docx' = 'pdf') => {
    if (!resume.resumeSnapshot) { showNotice('Currículo indisponível para download.', 'warning'); return; }
    setIsLoading(true);
    try {
      if (format === 'docx') await downloadCanvaResumeDocx(resume.resumeSnapshot);
      else await downloadCanvaResumePdf(resume.resumeSnapshot);
      await loadDashboard(sessionToken);
    } catch (err) {
      showNotice((err as Error).message || `Erro ao baixar ${format === 'docx' ? 'Word' : 'PDF'}.`, 'error');
    } finally { setIsLoading(false); }
  };

  const saveSite = async () => {
    if (!sessionToken || !selectedResume) return;
    setIsSavingSite(true);
    try {
      const res = await fetch('/api/profile/site', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
        body: JSON.stringify({ resumeId: selectedResume.id, slug, isPublished, title, bio, about, portfolioUrl, linkedinUrl, whatsappUrl, themeColor: selectedResume.resumeSnapshot.style?.color }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Erro ao salvar site.');
      showNotice(isPublished ? 'Site publicado com sucesso.' : 'Site salvo como rascunho.', 'success');
      await loadDashboard(sessionToken);
      navigateView('profile');
    } catch (err) { showNotice((err as Error).message, 'error'); }
    finally { setIsSavingSite(false); }
  };

  // ─── Dados derivados ──────────────────────────────────────────────────────

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
  const firstName = dashboard?.profile?.name?.split(' ')[0] || 'Profissional';
  const initials = dashboard?.profile?.name
    ? dashboard.profile.name.trim().split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase()
    : 'P';
  const memberSince = (dashboard?.profile as any)?.createdAt
    ? new Date((dashboard!.profile as any).createdAt).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
    : null;

  // ─── Render helpers ───────────────────────────────────────────────────────

  const inputCls = 'w-full rounded-2xl border border-slate-200 bg-white px-4 py-3.5 text-sm font-medium text-slate-950 placeholder-slate-400 outline-none transition focus:border-blue-500 focus:ring-4 focus:ring-blue-100';
  const labelCls = 'block text-[11px] font-bold uppercase tracking-[0.18em] text-slate-500 mb-2';

  // ─── Tela de autenticacao ─────────────────────────────────────────────────

  const renderAuth = () => (
    <div className="relative flex min-h-[72vh] items-center justify-center overflow-hidden px-5 py-10">
      <div className="pointer-events-none absolute inset-0 bg-white" />
      <div className="relative w-full max-w-sm">
        <h1 className="mb-7 text-center text-xl font-bold tracking-tight text-[#0056D6]">
          {setupToken ? 'Crie seu acesso' : 'Acesse seu perfil'}
        </h1>

        <label className={labelCls}>E-mail</label>
        <input
          value={email}
          onChange={e => setEmail(e.target.value)}
          className={`${inputCls} mb-4`}
          autoComplete="email"
          placeholder="seu@email.com"
        />

        <label className={labelCls}>PIN de 6 dígitos</label>
        <input
          value={pin}
          onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
          inputMode="numeric"
          type="password"
          className={`${inputCls} tracking-[0.35em] mb-6`}
          autoComplete={setupToken ? 'new-password' : 'current-password'}
          placeholder="••••••"
        />

        <button
          onClick={submitAccess}
          disabled={isLoading || pin.length !== 6 || !email.trim()}
          className="w-full rounded-full bg-[#0056D6] py-3.5 text-sm font-bold text-white shadow-lg shadow-blue-600/20 transition-all hover:-translate-y-0.5 hover:bg-blue-700 active:translate-y-0 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none"
        >
          {isLoading ? 'Aguarde...' : setupToken ? 'Criar PIN e entrar' : 'Entrar'}
        </button>
      </div>
    </div>
  );

  // ─── Loading ──────────────────────────────────────────────────────────────

  const renderLoading = () => (
    <div className="flex min-h-[60vh] items-center justify-center">
      <div className="text-center">
        <svg className="mx-auto mb-4 h-10 w-10 animate-spin text-blue-500" viewBox="0 0 24 24" fill="none">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
        </svg>
        <p className="font-bold text-slate-950">Carregando perfil...</p>
        <p className="mt-1 text-sm text-slate-500">Buscando seus currículos.</p>
      </div>
    </div>
  );

  // ─── Dashboard principal (estilo PerfilView) ──────────────────────────────

  const renderProfileHome = () => {
    const resumeProfile = profileFromResume(selectedResume?.resumeSnapshot);
    const profileName = dashboard?.profile.name || resumeProfile.name || 'Profissional';
    const clientSince = memberSince ? `Cliente desde ${memberSince}` : dashboard?.profile.email || '';
    const optionText = 'text-sm font-medium text-slate-900';

    const SectionTitle = ({ children }: { children: React.ReactNode }) => (
      <p className="mb-2 mt-4 px-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">
        {children}
      </p>
    );

    const CardGroup = ({ children }: { children: React.ReactNode }) => (
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm divide-y divide-slate-200">
        {children}
      </div>
    );

    const OptionRow = ({
      icon,
      label,
      action,
      trailing,
      chevron = true,
    }: {
      icon: React.ReactNode;
      label: React.ReactNode;
      action?: () => void;
      trailing?: React.ReactNode;
      chevron?: boolean;
    }) => (
      <button
        type="button"
        onClick={action}
        className="flex w-full items-center justify-between gap-3 p-4 text-left transition-colors hover:bg-slate-50 active:bg-slate-100"
      >
        <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center text-[#0056D6]">
          {icon}
        </span>
        <span className="min-w-0 flex-1">
          {typeof label === 'string' ? <span className={optionText}>{label}</span> : label}
        </span>
        {trailing}
        {chevron && (
          <span className="flex h-4 w-4 flex-shrink-0 items-center justify-center text-slate-400">
            <IcoChevronRight />
          </span>
        )}
      </button>
    );

    return (
      <div className="min-h-full bg-white p-6 pt-8" style={{ paddingBottom: 'calc(6rem + env(safe-area-inset-bottom, 0px))' }}>
        <section className="pt-8 mb-8 text-center">
          <input
            ref={profilePhotoInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={handleProfilePhotoUpload}
          />
          <button
            type="button"
            onClick={() => profilePhotoInputRef.current?.click()}
            className="group relative inline-flex rounded-full outline-none transition duration-200 hover:-translate-y-0.5 focus-visible:ring-4 focus-visible:ring-blue-200"
            aria-label="Alterar foto de perfil"
          >
            <span className="block h-32 w-32 rounded-full bg-[#0056D6] p-[4px] shadow-lg shadow-blue-200/60">
              <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-slate-100 text-3xl font-bold text-[#0056D6]">
                {profilePhoto ? (
                  <img src={profilePhoto} alt="Foto de perfil" className="h-full w-full object-cover" />
                ) : (
                  initials
                )}
              </span>
            </span>
            <span className="absolute bottom-1 right-1 flex h-10 w-10 items-center justify-center rounded-full bg-[#FFD11A] text-slate-950 shadow-lg transition-transform group-hover:scale-105">
              <IcoCamera />
            </span>
          </button>

          <p className="mt-4 text-sm text-slate-500">{greeting},</p>
          <h2 className="mt-0.5 text-2xl font-bold leading-tight text-slate-950">
            {profileName}
          </h2>
          {clientSince && (
            <p className="mt-2 text-xs text-slate-500">{clientSince}</p>
          )}
        </section>

        <section className="mx-auto max-w-lg">
          <SectionTitle>Créditos</SectionTitle>
          <CardGroup>
            <OptionRow
              icon={<IcoGift />}
              label={(
                <span className="flex flex-wrap items-baseline gap-1.5">
                  <span className="text-sm font-bold text-slate-950">R$ 0.00</span>
                  <span className="text-xs text-slate-500">0 indicações</span>
                </span>
              )}
              action={() => showNotice('Créditos em breve.', 'warning')}
              chevron={false}
              trailing={<span className="text-slate-400"><IcoChevronDown /></span>}
            />
          </CardGroup>

          <SectionTitle>Conta</SectionTitle>
          <CardGroup>
            <OptionRow
              icon={<IcoEdit />}
              label="Editar Perfil"
              action={() => showNotice('Edição de perfil em breve.', 'warning')}
            />
            <OptionRow
              icon={<IcoLock />}
              label="Alterar Senha"
              action={() => showNotice('Alteração de senha em breve.', 'warning')}
            />
            <OptionRow
              icon={<IcoBell />}
              label="Notificações"
              action={() => showNotice('Notificações ativas.', 'success')}
              trailing={(
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                  Ativo
                </span>
              )}
            />
          </CardGroup>

          <SectionTitle>Benefícios</SectionTitle>
          <CardGroup>
            <OptionRow
              icon={<IcoShare />}
              label="Indique um Amigo"
              action={() => showNotice('Indicações em breve.', 'warning')}
            />
            <OptionRow
              icon={<IcoCreditCard />}
              label="Cashback"
              action={() => { window.location.hash = '/meus-cupons'; }}
            />
          </CardGroup>

          <SectionTitle>Suporte</SectionTitle>
          <CardGroup>
            <OptionRow
              icon={<IcoMessage />}
              label="Fale Conosco"
              action={() => { window.location.href = 'https://wa.me/5537984116034'; }}
            />
          </CardGroup>

          <button
            type="button"
            onClick={logout}
            className="mt-8 flex w-full items-center justify-center gap-2 rounded-lg border border-red-500 bg-white py-3 text-sm font-semibold text-red-500 transition-colors hover:bg-red-50 active:bg-red-100"
          >
            <IcoLogOut />
            Sair da Conta
          </button>
        </section>
      </div>
    );
  };

  const renderSiteEditor = () => {
    if (!selectedResume || (selectedResume as any).product !== 'pdf_plus_site') {
      return (
        <div className="flex min-h-[60vh] items-center justify-center px-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
            <IcoLock />
            <h1 className="text-lg font-bold text-slate-950 mt-4">Site não disponível</h1>
            <p className="text-sm text-slate-500 mt-2">Escolha um currículo com a opção PDF + site.</p>
            <button onClick={() => navigateView('profile')}
              className="mt-5 rounded-full bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-700 transition-colors">
              Voltar
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="px-4 max-w-lg mx-auto py-4">
        <h1 className="text-xl font-bold text-slate-950 mb-1">Editar site currículo</h1>
        <p className="text-sm text-slate-500 mb-6">Configure a página pública do seu subdomínio.</p>

        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className={labelCls}>Subdomínio</label>
              <div className="flex overflow-hidden rounded-xl border border-slate-200 bg-white focus-within:border-blue-500/60 focus-within:ring-4 focus-within:ring-blue-100">
                <input value={slug} onChange={e => setSlug(e.target.value.toLowerCase())}
                  className="flex-1 bg-white px-3 py-3 text-sm font-medium text-slate-950 outline-none placeholder-slate-400" />
                <span className="flex items-center border-l border-slate-200 bg-slate-50 px-3 text-[10px] font-semibold text-slate-500 whitespace-nowrap">
                  .velcurriculo.com.br
                </span>
              </div>
            </div>
            <div>
              <label className={labelCls}>Título público</label>
              <input value={title} onChange={e => setTitle(e.target.value)} className={inputCls} />
            </div>
          </div>

          <div>
            <label className={labelCls}>Bio curta</label>
            <textarea value={bio} onChange={e => setBio(e.target.value)} rows={3}
              className={`${inputCls} resize-y`} />
          </div>

          <div>
            <label className={labelCls}>Sobre mim</label>
            <textarea value={about} onChange={e => setAbout(e.target.value)} rows={5}
              className={`${inputCls} resize-y`} />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            {[
              { val: portfolioUrl, set: setPortfolioUrl, ph: 'Portfolio URL' },
              { val: linkedinUrl, set: setLinkedinUrl, ph: 'LinkedIn URL' },
              { val: whatsappUrl, set: setWhatsappUrl, ph: 'WhatsApp' },
            ].map((f, i) => (
              <input key={i} value={f.val} onChange={e => f.set(e.target.value)}
                placeholder={f.ph} className={inputCls} />
            ))}
          </div>

          <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
            <label className="flex items-center gap-3 text-sm font-semibold text-slate-900 cursor-pointer">
              <input type="checkbox" checked={isPublished} onChange={e => setIsPublished(e.target.checked)}
                className="h-4 w-4 rounded accent-blue-600" />
              Publicar site
            </label>
            <div className="flex flex-wrap gap-2">
              {canOpenSavedSite && (
                <a href={publicUrl(slug)} target="_blank" rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors">
                  <IcoExternalLink /> Abrir
                </a>
              )}
              <button onClick={saveSite} disabled={isSavingSite}
                className="inline-flex items-center gap-2 rounded-full bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-700 transition-colors disabled:opacity-50">
                {isSavingSite
                  ? <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>
                  : <IcoSave />}
                {isPublished ? 'Salvar e publicar' : 'Salvar rascunho'}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  // ─── Container principal ──────────────────────────────────────────────────

  return (
    <div
      className={`${embedded ? 'app-safe-profile-container' : 'app-safe-profile-standalone'} overflow-x-hidden`}
      style={{ backgroundColor: '#ffffff', color: '#0f172a' }}
    >
      {/* Toast */}
      {pendingProfileCropImage && (
        <ProfilePhotoCropModal
          imageSrc={pendingProfileCropImage}
          onConfirm={handleProfileCropConfirm}
          onCancel={() => setPendingProfileCropImage(null)}
        />
      )}

      {notice && (
        <div className="fixed inset-x-0 top-20 z-40 flex justify-center px-4 pointer-events-none">
          <div className={`rounded-xl px-4 py-3 text-sm font-bold shadow-xl pointer-events-auto ${
            notice.type === 'success' ? 'bg-emerald-500 text-white'
            : notice.type === 'error' ? 'bg-red-500 text-white'
            : 'bg-amber-400 text-gray-950'
          }`}>
            {notice.message}
          </div>
        </div>
      )}

      {/* Conteúdo */}
      <div style={{ paddingBottom: 'calc(4rem + env(safe-area-inset-bottom, 0px))' }}>
        {!sessionToken
          ? renderAuth()
          : isLoading && !dashboard
            ? renderLoading()
            : view === 'site'
              ? renderSiteEditor()
              : renderProfileHome()}
      </div>
    </div>
  );
}
