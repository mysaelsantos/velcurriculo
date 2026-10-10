import React, { useLayoutEffect, useRef, useState } from 'react';
import { PUBLIC_CONTACT, PUBLIC_DOCUMENTS, PUBLIC_INFORMATION_UPDATED, PUBLIC_PAGE_ORDER, type PublicPageId } from '../../shared/publicInformation';
import { VelLogo } from '../vel/VelLogo';
import GradualBlur from '../vel/GradualBlur';
import { BookOpen, Cookie, ScrollText, ShieldCheck } from 'lucide-react';
import BottomNavBar, { type BottomNavItem } from '../../components/ui/bottom-nav-bar';
import { PublicInformationLink } from './PublicInformationLinks';
import { closePublicPage, openPublicPage } from './publicRoutes';

const PAGE_ICONS = { service: BookOpen, terms: ScrollText, privacy: ShieldCheck, cookies: Cookie };
const MOBILE_LABEL_WIDTH = { service: 90, terms: 44, privacy: 70, cookies: 48 };
const MOBILE_PAGES: BottomNavItem<PublicPageId>[] = PUBLIC_PAGE_ORDER.map(id => ({
  id, label: PUBLIC_DOCUMENTS[id].label, href: PUBLIC_DOCUMENTS[id].path,
  icon: PAGE_ICONS[id], labelWidth: MOBILE_LABEL_WIDTH[id],
}));

export default function PublicInformationPage({ page }: { page: PublicPageId }) {
  const doc = PUBLIC_DOCUMENTS[page];
  const scroll = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [contentsOpen, setContentsOpen] = useState(false);
  useLayoutEffect(() => {
    scroll.current?.scrollTo({ top: 0 });
    setContentsOpen(false);
    heading.current?.focus({ preventScroll: true });
  }, [page]);
  const goToSection = (event: React.MouseEvent<HTMLAnchorElement>, id: string) => {
    event.preventDefault();
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    scroll.current?.querySelector<HTMLElement>(`#${page}-${id}`)?.scrollIntoView({ block: 'start', behavior: reduced ? 'instant' : 'smooth' });
  };
  const toc = <ol>{doc.sections.map(section => <li key={section.id}><a href={`#${page}-${section.id}`} onClick={event => goToSection(event, section.id)}>{section.title.replace(/^\d+\. /, '')}</a></li>)}</ol>;
  const pages = <>{PUBLIC_PAGE_ORDER.map(id => {
    const Icon = PAGE_ICONS[id];
    return <PublicInformationLink key={id} page={id} aria-current={id === page ? 'page' : undefined}><Icon size={20} strokeWidth={2} aria-hidden="true" /><span>{PUBLIC_DOCUMENTS[id].label}</span></PublicInformationLink>;
  })}</>;
  return <div className="vel-public-page" data-public-page={page}>
    <div className="vel-public-top-blur" aria-hidden="true"><GradualBlur target="parent" position="top" height="100%" strength={2} divCount={6} curve="bezier" exponential /></div>
    <header className="vel-public-header">
      <div className="vel-public-header-row">
        <a href="/" aria-label="Voltar à Vel Currículos" onClick={event => { if (event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) { event.preventDefault(); closePublicPage(); } }}><VelLogo /></a>
      </div>
      <BottomNavBar className="vel-public-mobile-pages" ariaLabel="Páginas de informações" items={MOBILE_PAGES} activeId={page} onNavigate={openPublicPage} />
    </header>
    <div ref={scroll} className="vel-public-scroll" data-modal-scroll-allowed>
      <div className="vel-public-layout">
        <aside className="vel-public-sidebar"><nav aria-label="Páginas de informações">{pages}</nav><p>Clareza em cada etapa do seu currículo.</p></aside>
        <main className="vel-public-document" id="vel-public-document">
          <h1 ref={heading} tabIndex={-1}>{doc.title}</h1>
          <p className="vel-public-description">{doc.description}</p>
          <p className="vel-public-date">Atualizado em {PUBLIC_INFORMATION_UPDATED}</p>
          <div className="vel-public-summary"><span>O essencial</span><p>{doc.summary}</p></div>
          <div className="vel-public-mobile-toc"><button aria-expanded={contentsOpen} aria-controls="vel-public-toc" onClick={() => setContentsOpen(open => !open)}>Nesta página <span aria-hidden="true">{contentsOpen ? '−' : '+'}</span></button><nav id="vel-public-toc" aria-label="Índice desta página" hidden={!contentsOpen}>{toc}</nav></div>
          {doc.sections.map(section => <section key={section.id} id={`${page}-${section.id}`} className="vel-public-section">
            <h2>{section.title}</h2>
            {section.paragraphs.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
            {section.bullets && <ul>{section.bullets.map(bullet => <li key={bullet}>{bullet}</li>)}</ul>}
          </section>)}
          <section className="vel-public-contact"><h2>Precisa de ajuda?</h2><p>Suporte, cancelamentos e pedidos sobre seus dados pessoais pelo WhatsApp.</p><a href={PUBLIC_CONTACT.whatsapp} target="_blank" rel="noopener noreferrer">{PUBLIC_CONTACT.phone} <span aria-hidden="true">↗</span></a></section>
          <section className="vel-public-sources"><h2>Referências</h2><p>Legislação e orientações oficiais relacionadas a esta página.</p><ul>{doc.sources.map(source => <li key={source.href}><a href={source.href} target="_blank" rel="noopener noreferrer">{source.label} <span aria-hidden="true">↗</span></a></li>)}</ul></section>
          <nav className="vel-public-related" aria-label="Outras informações">{PUBLIC_PAGE_ORDER.filter(id => id !== page).map(id => <PublicInformationLink key={id} page={id}>{PUBLIC_DOCUMENTS[id].title} <span aria-hidden="true">→</span></PublicInformationLink>)}</nav>
        </main>
        <aside className="vel-public-toc"><span className="vel-public-eyebrow">Nesta página</span><nav aria-label="Índice desta página">{toc}</nav></aside>
      </div>
    </div>
    <div className="vel-public-bottom-blur" aria-hidden="true"><GradualBlur target="parent" position="bottom" height="100%" strength={2} divCount={5} curve="bezier" exponential /></div>
  </div>;
}
