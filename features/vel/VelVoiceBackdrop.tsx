import React, { useCallback, useRef, type RefObject } from 'react';
import { VoiceBeam } from 'voice-glow';

/** Camada decorativa atrás da barra; reaproveita o medidor do ditado, sem abrir outro microfone. */
export default function VelVoiceBackdrop({ levelRef, active, processing = false, call = false }: { levelRef: RefObject<number>; active: boolean; processing?: boolean; call?: boolean }) {
  const readLevel = useCallback(() => levelRef.current ?? 0, [levelRef]);
  const motionRef = useRef({ gather: 0, phase: 0, last: 0 });
  // A versão instalada oferece `motion`, não `processing`. Reúne o brilho suavemente
  // ao trabalhar; uma nova fala volta a dar prioridade à reação ao volume.
  const readMotion = useCallback(() => {
    const motion = motionRef.current, now = performance.now();
    const dt = Math.min(0.05, Math.max(0, (now - motion.last) / 1000));
    motion.last = now;
    const target = processing && (levelRef.current ?? 0) < 0.12 ? 1 : 0;
    motion.gather += (target - motion.gather) * (1 - Math.exp(-dt / 0.3));
    motion.phase += dt * motion.gather;
    return { gather: motion.gather, offset: Math.sin(motion.phase * 1.4) * 0.45, stretch: 0.08, heldLevel: 0.18 * motion.gather };
  }, [processing, levelRef]);
  return (
    <div aria-hidden="true" className={`vel-voice-backdrop${call ? ' vel-voice-backdrop-call' : ''}`}>
      <VoiceBeam
        level={readLevel}
        active={active}
        motion={readMotion}
        theme="light"
        type={call ? 'pill' : 'default'}
        colors={['#0056d6', '#22d3ee', '#818cf8', '#38bdf8', '#6366f1', '#67e8f9', '#2563eb']}
        bandColors={{ core: '#38bdf8', above: '#818cf8', mid: '#0056d6', below: '#22d3ee' }}
        staticColors
        idle={call ? 0.06 : 0}
        strength={call ? 0.75 : 0.9}
        sensitivity={1}
        threshold={0.02}
        attack={0.12}
        release={0.5}
        scale={call ? 1.1 : 1.35}
        rangeWidth={1.4}
        bloomScale={1.3}
        bloomHeight={1.8}
        innerOpacity={1.5}
        bloomOpacity={1.5}
        strokeOpacity={0}
        borderRadius={0}
        bandOffset={call ? 36 : 60}
        distortion={0}
        style={{ width: '100%', height: '100%' }}
      >
        <div style={{ width: '100%', height: '100%' }} />
      </VoiceBeam>
    </div>
  );
}
