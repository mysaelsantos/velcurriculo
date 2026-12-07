import React from 'react';
import {Bookmark} from 'lucide-react';

type Props={jobs:boolean;downloadAvailable:boolean;downloadChecking?:boolean;canDownload?:boolean;onlySaved:boolean;onDownload:()=>void;onSaved:()=>void;onNew:()=>void};

/** A fixed action slot; its icons follow the same gesture progress as the dock. */
export default function VelHeaderActions({jobs,downloadAvailable,downloadChecking,canDownload=true,onlySaved,onDownload,onSaved,onNew}:Props){
  return <div className="vel-header-actions vel-glass-pill" data-expanded={downloadAvailable||jobs} role="group" aria-label={jobs?'Ações de vagas':'Ações do currículo'} style={{'--vel-bar-position':jobs?2:0} as React.CSSProperties}>
    <div className="vel-header-mode">
      <span className="vel-dock-resume-controls" aria-hidden={jobs||!downloadAvailable||undefined} {...(jobs||!downloadAvailable?{inert:''}:{})}>
        {downloadAvailable&&<button type="button" aria-label="Baixar currículo" aria-busy={downloadChecking} title={downloadChecking?'Verificando sua compra…':'Baixar currículo'} onClick={onDownload} disabled={!canDownload} className="vel-header-download vel-hover-gray"><svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 3v9M6.5 8.5 10 12l3.5-3.5M4 13v3h12v-3"/></svg></button>}
      </span>
      <span className="vel-dock-jobs-controls" aria-hidden={!jobs||undefined} {...(!jobs?{inert:''}:{})}>
        <button type="button" className="vel-header-saved vel-hover-gray" aria-label="Salvos" title="Salvos" aria-pressed={onlySaved} onClick={onSaved}><Bookmark size={20} strokeWidth={1.8} fill={onlySaved?'currentColor':'none'} aria-hidden="true"/></button>
      </span>
    </div>
    <button type="button" aria-label="Novo currículo" onClick={onNew} className="vel-header-new vel-hover-gray"><svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M10 4v12M4 10h12"/></svg></button>
  </div>;
}
