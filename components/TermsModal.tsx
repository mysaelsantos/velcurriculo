import React from 'react';
import { StableModalOverlay } from './StableModalOverlay';
import { useModalScrollLock } from '../hooks/useModalScrollLock';
import { PUBLIC_DOCUMENTS } from '../shared/publicInformation';
import { PublicInformationLink } from '../features/public/PublicInformationLinks';
import GradualBlur from '../features/vel/GradualBlur';

interface TermsModalProps { isOpen: boolean; onClose: () => void; }

export function TermsModal({ isOpen, onClose }: TermsModalProps) {
  useModalScrollLock(isOpen, true);
  if (!isOpen) return null;
  return <StableModalOverlay enabled className="z-[9999]">
    <div className="nav-experiment-modal-backdrop" style={{backdropFilter:'blur(8px)',WebkitBackdropFilter:'blur(8px)'}} />
    <div role="dialog" aria-modal="true" aria-labelledby="classic-terms-title" className="bg-white rounded-3xl shadow-2xl w-full max-w-lg nav-experiment-modal-panel" style={{position:'relative',height:'min(90dvh,680px)',overflow:'hidden'}} data-modal-scroll-allowed onClick={event=>event.stopPropagation()}>
      <div aria-hidden="true" style={{position:'absolute',top:0,left:0,right:0,height:90,zIndex:2,pointerEvents:'none'}}><GradualBlur target="parent" position="top" height="100%" strength={2} divCount={5} curve="bezier" exponential /></div>
      <header style={{position:'absolute',top:0,left:0,right:0,zIndex:3,padding:24,pointerEvents:'none'}}><h2 id="classic-terms-title" className="text-xl font-semibold text-gray-800">Termos e condições</h2></header>
      <div style={{position:'absolute',inset:0,overflowY:'auto',padding:'94px 24px 104px'}} className="text-gray-700 leading-relaxed text-sm space-y-6" data-modal-scroll-allowed>
        <p>{PUBLIC_DOCUMENTS.terms.summary}</p>
        {PUBLIC_DOCUMENTS.terms.sections.map(section=><section key={section.id}><h3 className="font-semibold text-gray-900 mb-2">{section.title}</h3>{section.paragraphs.map(paragraph=><p key={paragraph} className="mb-3">{paragraph}</p>)}</section>)}
        <nav aria-label="Documentos completos" className="flex flex-wrap gap-4 text-blue-700"><PublicInformationLink page="terms" onClick={onClose}>Abrir página de termos</PublicInformationLink><PublicInformationLink page="privacy" onClick={onClose}>Política de privacidade</PublicInformationLink><PublicInformationLink page="cookies" onClick={onClose}>Cookies e armazenamento</PublicInformationLink></nav>
      </div>
      <div aria-hidden="true" style={{position:'absolute',bottom:0,left:0,right:0,height:100,zIndex:2,pointerEvents:'none'}}><GradualBlur target="parent" position="bottom" height="100%" strength={2} divCount={5} curve="bezier" exponential /></div>
      <footer style={{position:'absolute',bottom:0,left:0,right:0,padding:20,zIndex:3,display:'flex',justifyContent:'center',pointerEvents:'none'}}><button onClick={onClose} style={{pointerEvents:'auto',background:'#0056d6',color:'#fff',border:0,borderRadius:999,padding:'12px 28px',fontSize:14}}>Voltar à compra</button></footer>
    </div>
  </StableModalOverlay>;
}
