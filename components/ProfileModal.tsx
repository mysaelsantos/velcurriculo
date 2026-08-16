import React, { useEffect, useMemo, useState } from 'react';
import { Download, ExternalLink, FileText, Globe2, Lock, LogOut, Save, UserRound } from 'lucide-react';
import type { PublicResumeSite, ResumeData, UserProfile, UserResume } from '../types';
import { downloadCanvaResumePdf } from '../services/canvaPdfDownload';
import { downloadCanvaResumeDocx } from '../services/canvaDocxExport';

const STORAGE_KEY = '@velcurriculo:profile_session_v1';

type DashboardResume = UserResume & { renderToken?: string | null };

interface Dashboard {
  profile: UserProfile;
  resumes: DashboardResume[];
  site: PublicResumeSite | null;
  suggestedSlug: string;
}

interface ProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialEmail?: string;
  setupToken?: string | null;
  showToast: (message: string, type?: 'success' | 'error' | 'warning') => void;
}

function publicUrl(slug?: string | null) {
  return slug ? `https://${slug}.velcurriculo.com.br` : '';
}

function profileFromResume(resume?: ResumeData | null) {
  return {
    name: resume?.personalInfo?.name || 'Profissional',
    title: resume?.personalInfo?.jobTitle || '',
    photo: resume?.personalInfo?.profilePicture || '',
    linkedin: resume?.personalInfo?.linkedin || '',
    whatsapp: resume?.personalInfo?.whatsappPhone || resume?.personalInfo?.phone || ''
  };
}

export default function ProfileModal({ isOpen, onClose, initialEmail = '', setupToken, showToast }: ProfileModalProps) {
  const [sessionToken, setSessionToken] = useState('');
  const [email, setEmail] = useState(initialEmail);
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

  const selectedResume = useMemo(
    () => dashboard?.resumes.find(resume => resume.id === selectedResumeId) || dashboard?.resumes[0],
    [dashboard?.resumes, selectedResumeId]
  );
  const selectedBase = profileFromResume(selectedResume?.resumeSnapshot);
  const canOpenSavedSite = Boolean(
    dashboard?.site?.isPublished
    && dashboard.site.slug
    && dashboard.site.slug === slug
    && dashboard.site.resumeId === selectedResume?.id
  );

  const loadDashboard = async (token: string) => {
    setIsLoading(true);
    try {
      const response = await fetch('/api/profile/me', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Sessão expirada.');
      setDashboard(data);
      const site = data.site as PublicResumeSite | null;
      const firstResume = data.resumes?.[0] as DashboardResume | undefined;
      setSelectedResumeId(site?.resumeId || firstResume?.id || '');
      setSlug(site?.slug || data.suggestedSlug || '');
      setIsPublished(Boolean(site?.isPublished));
      setTitle(site?.title || firstResume?.resumeSnapshot?.personalInfo?.jobTitle || '');
      setBio(site?.bio || firstResume?.resumeSnapshot?.summary || '');
      setAbout(site?.about || firstResume?.resumeSnapshot?.summary || '');
      setPortfolioUrl(site?.portfolioUrl || '');
      setLinkedinUrl(site?.linkedinUrl || firstResume?.resumeSnapshot?.personalInfo?.linkedin || '');
      setWhatsappUrl(site?.whatsappUrl || firstResume?.resumeSnapshot?.personalInfo?.whatsappPhone || firstResume?.resumeSnapshot?.personalInfo?.phone || '');
    } catch (error) {
      localStorage.removeItem(STORAGE_KEY);
      setSessionToken('');
      showToast((error as Error).message, 'warning');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setEmail(initialEmail || email);
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        if (parsed.token) {
          setSessionToken(parsed.token);
          loadDashboard(parsed.token);
        }
      } catch {
        localStorage.removeItem(STORAGE_KEY);
      }
    }
  }, [isOpen]);

  const saveSession = (data: any) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ token: data.token, expiresAt: data.expiresAt }));
    setSessionToken(data.token);
    loadDashboard(data.token);
  };

  const submitAccess = async () => {
    setIsLoading(true);
    try {
      const endpoint = setupToken ? '/api/profile/setup-pin' : '/api/profile/login';
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, pin, setupToken })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Não foi possível acessar o perfil.');
      saveSession(data);
      setPin('');
      showToast(setupToken ? 'PIN criado. Seu perfil está pronto.' : 'Perfil aberto com sucesso.', 'success');
    } catch (error) {
      showToast((error as Error).message, 'error');
    } finally {
      setIsLoading(false);
    }
  };

  const logout = async () => {
    if (sessionToken) {
      await fetch('/api/profile/logout', { method: 'POST', headers: { Authorization: `Bearer ${sessionToken}` } }).catch(() => null);
    }
    localStorage.removeItem(STORAGE_KEY);
    setSessionToken('');
    setDashboard(null);
  };

  const downloadResume = async (resume: DashboardResume, format: 'pdf' | 'docx' = 'pdf') => {
    if (!resume.resumeSnapshot) {
      showToast('Currículo indisponível para download.', 'warning');
      return;
    }
    setIsLoading(true);
    try {
      if (format === 'docx') await downloadCanvaResumeDocx(resume.resumeSnapshot);
      else await downloadCanvaResumePdf(resume.resumeSnapshot);
      await loadDashboard(sessionToken);
    } catch (error) {
      showToast((error as Error).message || `Erro ao baixar ${format === 'docx' ? 'Word' : 'PDF'}.`, 'error');
    } finally {
      setIsLoading(false);
    }
  };

  const saveSite = async () => {
    if (!sessionToken || !selectedResume) return;
    setIsSavingSite(true);
    try {
      const response = await fetch('/api/profile/site', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
        body: JSON.stringify({
          resumeId: selectedResume.id,
          slug,
          isPublished,
          title,
          bio,
          about,
          portfolioUrl,
          linkedinUrl,
          whatsappUrl,
          themeColor: selectedResume.resumeSnapshot.style?.color
        })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Erro ao salvar site.');
      showToast(
        isPublished
          ? 'Site publicado. Agora você pode abrir o link.'
          : 'Site salvo como rascunho. Marque Publicar site para liberar o link.',
        'success'
      );
      await loadDashboard(sessionToken);
    } catch (error) {
      showToast((error as Error).message, 'error');
    } finally {
      setIsSavingSite(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="app-vv-fixed app-modal-root z-[9999] bg-black/60 backdrop-blur-sm">
      <div className="app-modal-scroll-panel w-full max-w-4xl overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-100 text-blue-700">
              <UserRound className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-gray-900">Meu Perfil</h2>
              <p className="text-sm text-gray-500">Currículos pagos e site currículo</p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-full bg-gray-100 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-200">Fechar</button>
        </div>

        {!sessionToken ? (
          <div className="mx-auto max-w-md p-6">
            <div className="mb-5 rounded-2xl bg-blue-50 p-4 text-sm text-blue-900">
              {setupToken ? 'Crie um PIN numérico de 6 dígitos para acessar seu perfil.' : 'Entre com o e-mail do currículo e seu PIN numérico.'}
            </div>
            <label className="mb-2 block text-sm font-semibold text-gray-700">E-mail</label>
            <input value={email} onChange={event => setEmail(event.target.value)} className="mb-4 w-full rounded-xl border border-gray-200 px-4 py-3 outline-none focus:border-blue-500" />
            <label className="mb-2 block text-sm font-semibold text-gray-700">PIN de 6 dígitos</label>
            <input value={pin} onChange={event => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" type="password" className="mb-5 w-full rounded-xl border border-gray-200 px-4 py-3 tracking-[0.35em] outline-none focus:border-blue-500" />
            <button onClick={submitAccess} disabled={isLoading || pin.length !== 6} className="w-full rounded-full bg-blue-700 px-5 py-3 font-bold text-white hover:bg-blue-800 disabled:bg-blue-300">
              {isLoading ? 'Aguarde...' : setupToken ? 'Criar PIN e entrar' : 'Entrar'}
            </button>
          </div>
        ) : (
          <div className="grid max-h-[calc(90vh-73px)] gap-0 overflow-y-auto lg:grid-cols-[330px_1fr]">
            <aside className="border-r border-gray-100 bg-gray-50 p-5">
              <div className="mb-5 flex items-center justify-between">
                <div>
                  <p className="font-bold text-gray-900">{dashboard?.profile.name || selectedBase.name}</p>
                  <p className="text-xs text-gray-500">{dashboard?.profile.email}</p>
                </div>
                <button onClick={logout} className="rounded-full p-2 text-gray-500 hover:bg-white hover:text-red-600" title="Sair">
                  <LogOut className="h-4 w-4" />
                </button>
              </div>

              <h3 className="mb-3 text-sm font-bold uppercase tracking-wide text-gray-500">Currículos pagos</h3>
              <div className="space-y-2">
                {dashboard?.resumes.map(resume => (
                  <button key={resume.id} onClick={() => setSelectedResumeId(resume.id)} className={`w-full rounded-xl border p-3 text-left ${selectedResumeId === resume.id ? 'border-blue-600 bg-white shadow-sm' : 'border-gray-200 bg-white/70 hover:bg-white'}`}>
                    <p className="truncate font-semibold text-gray-800">{resume.resumeSnapshot.personalInfo.name || 'Currículo'}</p>
                    <p className="text-xs text-gray-500">{resume.product === 'pdf_plus_site' ? 'PDF + site' : 'PDF'} - {new Date(resume.createdAt || '').toLocaleDateString('pt-BR')}</p>
                  </button>
                ))}
              </div>
            </aside>

            <main className="p-5">
              {selectedResume && (
                <>
                  <div className="mb-5 flex flex-col gap-3 rounded-2xl bg-gray-950 p-5 text-white sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-4">
                      {selectedBase.photo ? <img src={selectedBase.photo} className="h-16 w-16 rounded-full object-cover ring-2 ring-white" /> : <div className="h-16 w-16 rounded-full bg-blue-700" />}
                      <div>
                        <p className="text-xl font-bold">{selectedBase.name}</p>
                        <p className="text-sm text-white/70">{selectedBase.title}</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button onClick={() => downloadResume(selectedResume, 'pdf')} className="inline-flex items-center justify-center gap-2 rounded-full border border-white/20 px-4 py-2 text-sm font-bold hover:bg-white hover:text-gray-950">
                        <Download className="h-4 w-4" /> Baixar PDF
                      </button>
                      <button onClick={() => downloadResume(selectedResume, 'docx')} className="inline-flex items-center justify-center gap-2 rounded-full border border-white/20 px-4 py-2 text-sm font-bold hover:bg-white hover:text-gray-950">
                        <FileText className="h-4 w-4" /> Baixar Word
                      </button>
                    </div>
                  </div>

                  {selectedResume.product !== 'pdf_plus_site' ? (
                    <div className="rounded-2xl border border-dashed border-gray-300 p-6 text-center">
                      <Lock className="mx-auto mb-3 h-8 w-8 text-gray-400" />
                      <h3 className="font-bold text-gray-900">Site currículo não incluído nesta compra</h3>
                      <p className="mt-1 text-sm text-gray-500">Para publicar um subdomínio, compre a opção PDF + site currículo.</p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-sm font-semibold text-gray-700">Subdomínio</label>
                          <div className="flex rounded-xl border border-gray-200 focus-within:border-blue-500">
                            <input value={slug} onChange={event => setSlug(event.target.value.toLowerCase())} className="min-w-0 flex-1 rounded-l-xl px-3 py-3 outline-none" />
                            <span className="rounded-r-xl bg-gray-50 px-3 py-3 text-sm text-gray-500">.velcurriculo.com.br</span>
                          </div>
                        </div>
                        <div>
                          <label className="mb-1 block text-sm font-semibold text-gray-700">Título público</label>
                          <input value={title} onChange={event => setTitle(event.target.value)} className="w-full rounded-xl border border-gray-200 px-3 py-3 outline-none focus:border-blue-500" />
                        </div>
                      </div>
                      <div>
                        <label className="mb-1 block text-sm font-semibold text-gray-700">Bio curta</label>
                        <textarea value={bio} onChange={event => setBio(event.target.value)} rows={2} className="w-full rounded-xl border border-gray-200 px-3 py-3 outline-none focus:border-blue-500" />
                      </div>
                      <div>
                        <label className="mb-1 block text-sm font-semibold text-gray-700">Sobre mim</label>
                        <textarea value={about} onChange={event => setAbout(event.target.value)} rows={5} className="w-full rounded-xl border border-gray-200 px-3 py-3 outline-none focus:border-blue-500" />
                      </div>
                      <div className="grid gap-4 sm:grid-cols-3">
                        <input value={portfolioUrl} onChange={event => setPortfolioUrl(event.target.value)} placeholder="Portfólio URL" className="rounded-xl border border-gray-200 px-3 py-3 outline-none focus:border-blue-500" />
                        <input value={linkedinUrl} onChange={event => setLinkedinUrl(event.target.value)} placeholder="LinkedIn URL" className="rounded-xl border border-gray-200 px-3 py-3 outline-none focus:border-blue-500" />
                        <input value={whatsappUrl} onChange={event => setWhatsappUrl(event.target.value)} placeholder="WhatsApp" className="rounded-xl border border-gray-200 px-3 py-3 outline-none focus:border-blue-500" />
                      </div>
                      <div className="flex flex-col gap-3 rounded-2xl bg-gray-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                        <label className="flex items-center gap-3 text-sm font-semibold text-gray-700">
                          <input type="checkbox" checked={isPublished} onChange={event => setIsPublished(event.target.checked)} className="h-4 w-4" />
                          Publicar site
                        </label>
                        <div className="flex flex-wrap gap-2">
                          {canOpenSavedSite && <a href={publicUrl(slug)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-blue-700 shadow-sm"><ExternalLink className="h-4 w-4" /> Abrir</a>}
                          <button onClick={saveSite} disabled={isSavingSite} className="inline-flex items-center gap-2 rounded-full bg-blue-700 px-4 py-2 text-sm font-bold text-white hover:bg-blue-800 disabled:bg-blue-300">
                            {isSavingSite ? <Globe2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} {isPublished ? 'Salvar e publicar' : 'Salvar rascunho'}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </main>
          </div>
        )}
      </div>
    </div>
  );
}
