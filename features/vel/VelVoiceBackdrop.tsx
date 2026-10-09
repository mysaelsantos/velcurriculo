import React, { useCallback, type RefObject } from 'react';
import { VoiceBeam } from 'voice-glow';

/** Camada decorativa atrás da barra; reaproveita o medidor do ditado, sem abrir outro microfone. */
export default function VelVoiceBackdrop({ levelRef, active }: { levelRef: RefObject<number>; active: boolean }) {
  const readLevel = useCallback(() => levelRef.current ?? 0, [levelRef]);
  return (
    <div aria-hidden="true" className="vel-voice-backdrop">
      <VoiceBeam
        level={readLevel}
        active={active}
        theme="light"
        type="default"
        colors={['#0056d6', '#22d3ee', '#818cf8', '#38bdf8', '#6366f1', '#67e8f9', '#2563eb']}
        bandColors={{ core: '#38bdf8', above: '#818cf8', mid: '#0056d6', below: '#22d3ee' }}
        staticColors
        idle={0}
        strength={0.9}
        sensitivity={1}
        threshold={0.02}
        attack={0.12}
        release={0.5}
        scale={1.35}
        rangeWidth={1.4}
        bloomScale={1.3}
        bloomHeight={1.8}
        innerOpacity={1.5}
        bloomOpacity={1.5}
        strokeOpacity={0}
        borderRadius={0}
        bandOffset={60}
        distortion={0}
        style={{ width: '100%', height: '100%' }}
      >
        <div style={{ width: '100%', height: '100%' }} />
      </VoiceBeam>
    </div>
  );
}
