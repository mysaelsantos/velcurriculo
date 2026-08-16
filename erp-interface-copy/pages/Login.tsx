import React, { useState } from 'react';
import { AlertCircle, ArrowRight } from 'lucide-react';
import { TeamMember } from '../types';
import { authService } from '../lib/auth';

interface LoginProps {
  onLogin: (user: TeamMember) => void;
}

export const Login: React.FC<LoginProps> = ({ onLogin }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  const isValidEmail = (email: string): boolean => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!isValidEmail(email)) {
      setError('E-mail inválido');
      return;
    }

    if (password.length < 6) {
      setError('Senha deve ter pelo menos 6 caracteres');
      return;
    }

    setIsLoading(true);

    try {
      const { user, error } = await authService.signIn(email, password);

      if (error) {
        throw error;
      }

      if (user) {
        setIsLoading(false);
        onLogin(authService.toTeamMember(user));
      } else {
        throw new Error('Usuário não encontrado');
      }
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : 'Erro ao autenticar';

      if (errorMessage.includes('Invalid login credentials')) {
        setError('E-mail ou senha incorretos');
      } else if (errorMessage.includes('Email not confirmed')) {
        setError('Por favor, confirme seu e-mail antes de fazer login');
      } else if (errorMessage.includes('User already registered')) {
        setError('Este e-mail já está cadastrado');
      } else if (errorMessage.includes('timed out')) {
        setError('Conexão lenta. Tente novamente.');
      } else {
        setError(errorMessage);
      }
      setIsLoading(false);
    }
  };

  return (
    <div
      className="min-h-screen w-full flex items-center justify-center p-4 relative overflow-hidden font-sans"
      style={{
        backgroundColor: '#111111',
        backgroundImage: 'radial-gradient(ellipse at 50% 0%, rgba(255,255,255,0.03) 0%, transparent 60%)',
      }}
    >
      {/* Subtle noise texture overlay */}
      <div
        className="absolute inset-0 pointer-events-none opacity-[0.015]"
        style={{
          backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")`,
          backgroundRepeat: 'repeat',
          backgroundSize: '128px 128px',
        }}
      />

      <div className="w-full max-w-[400px] z-10 login-fade-in">
        {/* ===== ANIMATED ADMIN LOGO ===== */}
        <div className="flex justify-center mb-8">
          <img
            src="/admin-login-logo.svg?v=2"
            alt="Artefact Ink"
            className="admin-login-logo h-auto w-[285px] max-w-full sm:w-[330px]"
          />
        </div>

        {/* ===== TAGLINE ===== */}
        <p className="text-center text-neutral-500 text-sm mb-10 tracking-wide">
          Sistema integrado de gestão e automação.
        </p>

        {/* ===== FORM ===== */}
        <form onSubmit={handleSubmit} className="space-y-5">
          {error && (
            <div className="flex items-center gap-3 px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/20">
              <AlertCircle className="text-red-400 shrink-0" size={16} />
              <p className="text-xs font-semibold text-red-400 tracking-wide">{error}</p>
            </div>
          )}

          {/* Email */}
          <div className="space-y-2">
            <label className="text-[11px] font-semibold uppercase text-neutral-500 tracking-[0.15em] ml-1">
              E-mail
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-4 py-3.5 rounded-xl text-sm text-white font-medium transition-all duration-200 outline-none placeholder:text-neutral-600"
              style={{
                backgroundColor: 'rgba(255,255,255,0.04)',
                border: '1px solid rgba(255,255,255,0.08)',
              }}
              onFocus={(e) => {
                e.currentTarget.style.borderColor = 'rgba(255,255,255,0.25)';
                e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.06)';
              }}
              onBlur={(e) => {
                e.currentTarget.style.borderColor = 'rgba(255,255,255,0.08)';
                e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.04)';
              }}
              placeholder="voce@empresa.com"
              autoComplete="email"
            />
          </div>

          {/* Password */}
          <div className="space-y-2">
            <label className="text-[11px] font-semibold uppercase text-neutral-500 tracking-[0.15em] ml-1">
              Senha
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-4 py-3.5 rounded-xl text-sm text-white font-medium transition-all duration-200 outline-none placeholder:text-neutral-600"
              style={{
                backgroundColor: 'rgba(255,255,255,0.04)',
                border: '1px solid rgba(255,255,255,0.08)',
              }}
              onFocus={(e) => {
                e.currentTarget.style.borderColor = 'rgba(255,255,255,0.25)';
                e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.06)';
              }}
              onBlur={(e) => {
                e.currentTarget.style.borderColor = 'rgba(255,255,255,0.08)';
                e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.04)';
              }}
              placeholder="••••••••"
              autoComplete="current-password"
            />
          </div>

          {/* Submit */}
          <button
            type="submit"
            disabled={isLoading}
            className="w-full mt-3 py-3.5 bg-white text-black font-bold text-sm uppercase tracking-wider rounded-xl flex items-center justify-center gap-2 transition-all duration-200 hover:bg-neutral-200 disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.98]"
          >
            {isLoading ? (
              <div className="w-5 h-5 border-2 border-neutral-300 border-t-black rounded-full animate-spin" />
            ) : (
              <>
                Entrar
                <ArrowRight size={16} strokeWidth={2.5} />
              </>
            )}
          </button>
        </form>

        {/* ===== FOOTER INFO ===== */}
        <p className="mt-8 text-center text-[11px] text-neutral-600">
          Acesso restrito. Contate um administrador para obter credenciais.
        </p>

        {/* ===== COPYRIGHT ===== */}
        <p className="text-center text-neutral-700 text-[10px] font-semibold uppercase tracking-[0.2em] mt-12">
          &copy; 2026 Vinnx AI Solutions
        </p>
      </div>
    </div>
  );
};
