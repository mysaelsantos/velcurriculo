import React from 'react';

export function GoogleSignInButton({onClick, busy=false, disabled=false, label='Continuar com Google'}: {onClick:()=>void;busy?:boolean;disabled?:boolean;label?:string}) {
  return <button type="button" onClick={onClick} disabled={disabled||busy} aria-busy={busy}
    style={{display:'inline-flex',alignItems:'center',justifyContent:'center',gap:12,width:'100%',minHeight:44,padding:'12px 20px',border:0,borderRadius:24,background:'#f7f8fa',color:'#1f1f1f',fontSize:14,fontWeight:500,cursor:disabled||busy?'default':'pointer',opacity:disabled||busy ? .65 : 1}}>
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6C44.4 38.03 46.98 31.89 46.98 24.55Z"/><path fill="#FBBC05" d="M10.53 28.59A14.41 14.41 0 0 1 9.78 24c0-1.59.27-3.13.75-4.59l-7.98-6.19A23.87 23.87 0 0 0 0 24c0 3.87.93 7.53 2.56 10.78l7.97-6.19Z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.91-5.8l-7.73-6c-2.15 1.45-4.92 2.3-8.18 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z"/></svg>
    {busy?'Conectando...':label}
  </button>;
}
