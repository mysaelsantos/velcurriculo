import React from 'react';

export function ProfileLoadError({message,onRetry,onLogout}:{message: string;onRetry:()=>void;onLogout:()=>void}) {
  return <div className="mx-auto flex min-h-[50vh] max-w-sm flex-col items-center justify-center gap-4 px-5 py-10 text-center">
    <p role="alert" className="text-sm text-slate-600">{message}</p>
    <button onClick={onRetry} className="w-full rounded-full bg-blue-700 px-5 py-3 font-semibold text-white">Tentar novamente</button>
    <button onClick={onLogout} className="px-4 py-2 text-sm font-semibold text-slate-600">Sair</button>
  </div>;
}
