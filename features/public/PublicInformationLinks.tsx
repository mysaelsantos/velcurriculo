import React from 'react';
import { PUBLIC_DOCUMENTS, PUBLIC_PAGE_ORDER, type PublicPageId } from '../../shared/publicInformation';
import { openPublicPage } from './publicRoutes';

export function PublicInformationLink({ page, onClick, children, ...props }: Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & { page: PublicPageId }) {
  return <a {...props} href={PUBLIC_DOCUMENTS[page].path} onClick={event => {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || props.target === '_blank' || props.download !== undefined) return;
    event.preventDefault();
    openPublicPage(page);
  }}>{children ?? PUBLIC_DOCUMENTS[page].label}</a>;
}
export function PublicInformationLinks({ className = '', onNavigate }: { className?: string; onNavigate?: () => void }) {
  return <nav aria-label="Informações da Vel" className={`vel-information-links ${className}`}>
    {PUBLIC_PAGE_ORDER.map(page => <PublicInformationLink key={page} page={page} onClick={() => onNavigate?.()} />)}
  </nav>;
}
