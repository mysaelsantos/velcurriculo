import { downloadPaidResume } from '../services/paidDownloads';
import { safeWebLink } from '../shared/webLinks';
import { presentResume } from '../shared/resumePresentation.js';
import { buildWhatsappQrUrl } from '../shared/qrContract.js';
﻿import React, { useEffect, useState } from 'react';
import { Briefcase, Calendar, ChevronDown, Download, FileText, GraduationCap, Languages, Linkedin, Mail, MessageCircle, Sparkles } from 'lucide-react';
import type { PublicResumeSite as PublicResumeSiteType, ResumeData } from '../types';
import { downloadCanvaResumePdf } from '../services/canvaPdfDownload';
import { downloadCanvaResumeDocx } from '../services/canvaDocxExport';
import { MAX_PROFESSIONAL_EXPERIENCES } from '../shared/resumeLimits';

interface PublicResumeSiteProps {
  slug: string;
}

const PUBLIC_SITE_RETRY_WINDOW_MS = 15_000;
const PUBLIC_SITE_RETRY_DELAY_MS = 2_500;

type LoadState = 'loading' | 'preparing' | 'ready' | 'not-found';

function wait(ms: number) {
  return new Promise(resolve => window.setTimeout(resolve, ms));
}

function whatsappHref(value?: string | null) {
  const safe=safeWebLink(value||'');
  if(safe){const host=new URL(safe).hostname;if(['wa.me','api.whatsapp.com','www.whatsapp.com'].includes(host))return safe;}
  return buildWhatsappQrUrl(value||'');
}

function paragraphs(value?: string | null) {
  return String(value || '').split(/\n+/).map(item => item.trim()).filter(Boolean);
}

function year(value?: string | null) {
  return String(value || '').match(/\d{4}/)?.[0] || '';
}

function years(start?: string | null, end?: string | null) {
  const startYear = year(start);
  const endYear = /atual/i.test(String(end || '')) ? 'Atual' : year(end);
  return [startYear, endYear].filter(Boolean).join(' - ');
}

function initials(name?: string | null) {
  return String(name || 'P').split(/\s+/).slice(0, 2).map(part => part.charAt(0)).join('').toUpperCase();
}

export default function PublicResumeSite({ slug }: PublicResumeSiteProps) {
  const [site, setSite] = useState<PublicResumeSiteType | null>(null);
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [expandedExperience, setExpandedExperience] = useState<string | null>(null);
  const [downloadingFormat, setDownloadingFormat] = useState<'pdf' | 'docx' | null>(null);

  useEffect(() => {
    let active = true;
    const startedAt = Date.now();

    async function loadPublicSite() {
      setSite(null);
      setLoadState('loading');

      while (active) {
        const response = await fetch(`/api/public-site/${encodeURIComponent(slug)}`, { cache: 'no-store' });
        const data = await response.json().catch(() => ({}));

        if (response.ok) {
          if (active) {
            setSite(data.site as PublicResumeSiteType);
            setLoadState('ready');
          }
          return;
        }

        const canRetryNotFound = response.status === 404 && Date.now() - startedAt < PUBLIC_SITE_RETRY_WINDOW_MS;
        if (!canRetryNotFound) {
          throw new Error(data.message || 'Site não encontrado.');
        }

        if (active) setLoadState('preparing');
        await wait(PUBLIC_SITE_RETRY_DELAY_MS);
      }
    }

    loadPublicSite().catch(() => {
      if (active) {
        setSite(null);
        setLoadState('not-found');
      }
    });

    return () => { active = false; };
  }, [slug]);

  const sourceResume = site?.resumeSnapshot as ResumeData | undefined;
  const resume = sourceResume?presentResume(sourceResume):undefined;

  const name = resume?.personalInfo?.name || 'Profissional';

  const downloadResume = async (format: 'pdf' | 'docx') => {
    setDownloadingFormat(format);
    try {
      if (!sourceResume) throw new Error('Currículo indisponível.');
      if (format === 'docx') await downloadPaidResume(sourceResume, 'docx', { publicSlug: slug });
      else await downloadPaidResume(sourceResume, 'pdf', { publicSlug: slug });
    } catch (error) {
      alert((error as Error).message);
    } finally {
      setDownloadingFormat(null);
    }
  };

  if (loadState === 'loading') {
    return <div className="flex min-h-screen items-center justify-center bg-white text-blue-700">Carregando...</div>;
  }

  if (loadState === 'preparing') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white px-6 text-center text-gray-900">
        <div className="public-site-enter">
          <p className="mb-3 text-sm font-bold uppercase tracking-[0.3em] text-blue-600">VelCurrículo</p>
          <h1 className="text-3xl font-black">Procurando seu site</h1>
          <p className="mt-3 text-gray-500">Se ele acabou de ser publicado, isso pode levar alguns segundos.</p>
        </div>
      </div>
    );
  }

  if (!site?.resumeSnapshot || !resume) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white px-6 text-center text-gray-900">
        <div className="public-site-enter">
          <p className="mb-3 text-sm font-bold uppercase tracking-[0.3em] text-blue-600">VelCurrículo</p>
          <h1 className="text-3xl font-black">Site não encontrado</h1>
          <p className="mt-3 text-gray-500">Esse perfil ainda não foi publicado ou o subdomínio está incorreto.</p>
        </div>
      </div>
    );
  }

  const personal = resume.personalInfo;
  const title = site.title || personal.jobTitle || 'Profissional';
  const about = site.about || resume.summary || '';
  const linkedinUrl = safeWebLink(site.linkedinUrl || personal.linkedin);
  const whatsUrl = whatsappHref(site.whatsappUrl || personal.whatsappPhone || personal.phone);
  const experiences = (resume.experiences || []).slice(0, MAX_PROFESSIONAL_EXPERIENCES);

  return (
    <main className="min-h-screen bg-white text-gray-950">
      <style>{`
        @keyframes publicSiteEnter {
          from { opacity: 0; transform: translateY(22px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes publicSiteExpand {
          from { opacity: 0; transform: translateY(-6px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .public-site-enter { animation: publicSiteEnter .7s ease-out both; }
        .animate-public-site-expand { animation: publicSiteExpand .22s ease-out both; }
        .public-site-gradient {
          background: linear-gradient(135deg, #002e9e 0%, #075edb 52%, #19a2ff 100%);
        }
        .public-site-text-gradient {
          background: linear-gradient(135deg, #002e9e 0%, #075edb 55%, #19a2ff 100%);
          -webkit-background-clip: text;
          background-clip: text;
          color: transparent;
        }
      `}</style>

      <div className="public-site-enter mx-auto flex min-h-screen w-full max-w-[430px] flex-col items-center px-6 py-12 text-center">
        <header className="flex w-full flex-col items-center">
          {personal.profilePicture ? (
            <img src={personal.profilePicture} alt={name} className="h-32 w-32 rounded-full border-2 border-blue-600 object-cover shadow-[0_16px_35px_rgba(0,46,158,0.16)]" />
          ) : (
            <div className="public-site-gradient flex h-32 w-32 items-center justify-center rounded-full border-2 border-blue-600 text-4xl font-black text-white shadow-[0_16px_35px_rgba(0,46,158,0.16)]">
              {initials(name)}
            </div>
          )}

          <h1 className="mt-12 text-4xl font-black leading-[1.1] tracking-normal text-gray-950">
            Olá, eu sou<br />{name}.
          </h1>
          <p className="public-site-text-gradient mt-9 max-w-[320px] text-xl font-black leading-tight">{title}</p>

          <div className="mt-9 grid w-full grid-cols-2 gap-3">
            <button onClick={() => downloadResume('pdf')} disabled={Boolean(downloadingFormat)} className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-blue-100 bg-white px-4 text-sm font-bold text-gray-700 shadow-sm transition hover:bg-blue-50 disabled:opacity-60">
              <Download className="h-4 w-4 text-blue-700" /> {downloadingFormat === 'pdf' ? 'Baixando' : 'PDF'}
            </button>
            <button onClick={() => downloadResume('docx')} disabled={Boolean(downloadingFormat)} className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-blue-100 bg-white px-4 text-sm font-bold text-gray-700 shadow-sm transition hover:bg-blue-50 disabled:opacity-60">
              <FileText className="h-4 w-4 text-blue-700" /> {downloadingFormat === 'docx' ? 'Baixando' : 'Word'}
            </button>
            {linkedinUrl && (
              <a href={linkedinUrl} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-blue-100 bg-white px-4 text-sm font-bold text-gray-700 shadow-sm transition hover:bg-blue-50">
                LinkedIn <Linkedin className="h-4 w-4 text-[#0A66C2]" />
              </a>
            )}
            {whatsUrl && (
              <a href={whatsUrl} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-blue-100 bg-white px-4 text-sm font-bold text-gray-700 shadow-sm transition hover:bg-green-50">
                WhatsApp <MessageCircle className="h-4 w-4 text-[#25D366]" />
              </a>
            )}
            {personal.email && (
              <a href={`mailto:${personal.email}`} className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-blue-100 bg-white px-4 text-sm font-bold text-gray-700 shadow-sm transition hover:bg-sky-50">
                E-mail <Mail className="h-4 w-4 text-sky-600" />
              </a>
            )}
          </div>
        </header>

        <section className="mt-20 w-full">
          <h2 className="text-4xl font-black text-gray-950">Sobre mim</h2>
          <div className="mt-8 space-y-6 text-base leading-9 text-gray-600">
            {paragraphs(about).map((paragraph, index) => <p key={index}>{paragraph}</p>)}
          </div>
        </section>

        {experiences.length > 0 && (
          <section className="mt-20 w-full text-left">
            <SectionTitle icon={<Briefcase className="h-5 w-5" />} title="Experiência profissional" />
            <div className="mt-6 flex flex-col gap-3">
              {experiences.map(item => {
                const isExpanded = expandedExperience === item.id;
                return (
                  <ExperienceCard
                    key={item.id}
                    item={item}
                    isExpanded={isExpanded}
                    onToggle={() => setExpandedExperience(isExpanded ? null : item.id)}
                  />
                );
              })}
            </div>
          </section>
        )}

        {resume.education?.length > 0 && (
          <section className="mt-16 w-full text-left">
            <SectionTitle icon={<GraduationCap className="h-5 w-5" />} title="Formação acadêmica" />
            <div className="mt-6 space-y-4">
              {resume.education.map(item => <InfoItem key={item.id} title={item.degree} subtitle={item.institution} meta={years(item.startDate, item.endDate)} />)}
            </div>
          </section>
        )}

        {resume.courses?.length > 0 && (
          <section className="mt-16 w-full text-left">
            <SectionTitle icon={<Sparkles className="h-5 w-5" />} title="Cursos complementares" />
            <div className="mt-6 space-y-4">
              {resume.courses.map(item => <InfoItem key={item.id} title={item.name} subtitle={item.institution} meta={year(item.completionDate)} />)}
            </div>
          </section>
        )}

        {resume.languages?.length > 0 && (
          <section className="mt-16 w-full text-left">
            <SectionTitle icon={<Languages className="h-5 w-5" />} title="Idiomas" />
            <div className="mt-6 flex flex-wrap gap-2">
              {resume.languages.map(item => <span key={item.id} className="rounded-full bg-blue-50 px-4 py-2 text-sm font-black text-blue-700">{item.language} - {item.proficiency}</span>)}
            </div>
          </section>
        )}

        {resume.skills?.length > 0 && (
          <section className="mt-16 w-full text-left">
            <SectionTitle icon={<Sparkles className="h-5 w-5" />} title="Habilidades" />
            <div className="mt-6 flex flex-wrap gap-2">
              {resume.skills.map(skill => <span key={skill} className="rounded-full border border-blue-100 bg-white px-4 py-2 text-sm font-semibold text-gray-700 shadow-sm">{skill}</span>)}
            </div>
          </section>
        )}

        <footer className="mt-20 pb-6 text-xs font-bold text-blue-700">Criado com VelCurrículo</footer>
      </div>

    </main>
  );
}

function SectionTitle({ icon, title }: { icon: React.ReactNode; title: string }) {
  return (
    <div className="flex items-center gap-3 text-left">
      <div className="flex h-6 w-6 shrink-0 items-center justify-center text-blue-700">{icon}</div>
      <h2 className="text-2xl font-black text-gray-950">{title}</h2>
    </div>
  );
}

function ExperienceCard({
  item,
  isExpanded,
  onToggle
}: {
  item: ResumeData['experiences'][number];
  isExpanded: boolean;
  onToggle: () => void;
}) {
  const hasDescription = Boolean(item.description?.trim());

  return (
    <article className={`w-full rounded-3xl border bg-white p-5 text-left shadow-sm transition-colors duration-200 ${isExpanded ? 'border-blue-200 shadow-blue-100/70' : 'border-gray-200'}`}>
      <button
        type="button"
        onClick={hasDescription ? onToggle : undefined}
        className="flex w-full items-start justify-between gap-4 text-left"
        aria-expanded={isExpanded}
      >
        <span className="min-w-0 flex-1">
          <span className="block font-black leading-snug text-gray-950">{item.jobTitle}</span>
          <span className="mt-1 block text-sm font-semibold leading-snug text-gray-500">
            {item.company}{isExpanded && item.location ? ` - ${item.location}` : ''}
          </span>
        </span>

        <span className="flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-black text-blue-700">
          <Calendar className="h-3.5 w-3.5" />
          {years(item.startDate, item.endDate)}
          {hasDescription && <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`} />}
        </span>
      </button>

      {isExpanded && hasDescription && (
        <div className="animate-public-site-expand mt-5 border-t border-gray-100 pt-5">
          <p className="text-sm leading-7 text-gray-600">{item.description}</p>
        </div>
      )}
    </article>
  );
}

function InfoItem({ title, subtitle, meta }: { title: string; subtitle?: string; meta?: string }) {
  return (
    <div className="rounded-3xl border border-gray-200 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="font-black text-gray-950">{title}</h3>
          {subtitle && <p className="mt-1 text-sm font-semibold text-gray-500">{subtitle}</p>}
        </div>
        {meta && <span className="shrink-0 text-xs font-black text-blue-700">{meta}</span>}
      </div>
    </div>
  );
}
