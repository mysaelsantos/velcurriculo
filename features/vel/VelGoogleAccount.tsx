import React from 'react';
import { GoogleSignInButton } from '../../components/GoogleSignInButton';
import type { GoogleAccountState } from '../../hooks/useGoogleAccount';
import { Download, FolderOpen, Globe2 } from 'lucide-react';
import { StepTitle } from './VelSteps';

function Login({ auth }: { auth: GoogleAccountState }) {
  return <>
    <GoogleSignInButton onClick={() => void auth.login()} busy={auth.busy} disabled={auth.loading} label="Entrar com Google" />
    {auth.error && <p role="alert" style={{ margin: '8px 0 0', fontSize: 12, color: '#b42318' }}>{auth.error}</p>}
  </>;
}

export function VelDrawerAccount({ auth, onOpen }: { auth: GoogleAccountState; onOpen: () => void }) {
  const account = auth.account;
  return <div style={{ marginTop: 'auto', padding: '10px 4px 0' }}>
    {account ? <button type="button" onClick={onOpen} className="vel-hover-gray" style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: 6, border: 0, background: 'transparent', cursor: 'pointer', textAlign: 'left', borderRadius: 12 }}>
      <span style={{ width: 36, height: 36, flex: 'none', borderRadius: '50%', overflow: 'hidden', background: '#dbeafe', color: '#0076ff', fontWeight: 600, fontSize: 14, display: 'grid', placeItems: 'center' }}>
        {account.avatarUrl ? <img src={account.avatarUrl} alt="Foto da conta Google" referrerPolicy="no-referrer" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : account.name[0]?.toUpperCase()}
      </span>
      <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, gap: 2 }}>
        <span style={{ fontSize: 14, fontWeight: 500, color: '#0f1729', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{account.name}</span>
        <span style={{ fontSize: 11, color: '#8a94a6' }}>Conta e pagamentos</span>
      </span>
    </button> : <Login auth={auth} />}
  </div>;
}

export function VelPaidGoogleInvite({ auth, onSkip }: { auth: GoogleAccountState; onSkip: () => void }) {
  if (auth.loading || auth.account) return null;
  return <section aria-label="Seu currículo sempre com você" className="vel-google-invite">
    <StepTitle title="Seu currículo sempre com você" meta={{sub:'Entre com Google e tenha seu currículo sempre à mão',subColor:'#8a94a6'}} />
    <ul>
      <li><Globe2 aria-hidden="true"/><span><strong>Acesse de qualquer lugar</strong><span>No celular ou no computador.</span></span></li>
      <li><Download aria-hidden="true"/><span><strong>Baixe novamente quando precisar</strong><span>A versão que você já pagou fica na sua conta.</span></span></li>
      <li><FolderOpen aria-hidden="true"/><span><strong>Seus currículos em um só lugar</strong><span>Encontre seus arquivos e pagamentos.</span></span></li>
    </ul>
    <Login auth={auth} />
    <p className="vel-google-invite-note">Use a conta Google com o mesmo e-mail informado na compra. O login é opcional.</p>
    <button type="button" onClick={onSkip} className="vel-google-invite-skip vel-hover-gray">Agora não</button>
  </section>;
}
