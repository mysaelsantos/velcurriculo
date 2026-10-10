import React from 'react';
import type { useVelPixMock } from './useVelPixMock';

export default function VelPixMockControls({ v }: { v: ReturnType<typeof useVelPixMock> }) {
  const waiting = v.pixState === 'waiting';
  const busy = v.pixState === 'creating' || v.pixState === 'checking';
  return <section aria-label="Simulação de Pix" className="vel-pix-mock">
    <strong>Pix mock · modo desenvolvedor</strong>
    <span>Sem cobrança. QR de demonstração, expiração em 30 segundos e downloads simulados.</span>
    {v.pixNote && <span role="status">{v.pixNote}</span>}
    <div className="vel-pix-mock-actions">
      {v.flow.step === 'pix' && waiting && <>
        <button type="button" onClick={v.payPixMock}>Simular pagamento</button>
        <button type="button" onClick={v.expirePixMock}>Expirar agora</button>
      </>}
      {(v.flow.step !== 'pix' || v.pixState === 'expired') && <button type="button" disabled={busy} onClick={() => void v.startPix()}>Reiniciar simulação</button>}
      <button type="button" onClick={v.stopPixMock}>Encerrar simulação</button>
    </div>
  </section>;
}
