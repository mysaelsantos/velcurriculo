import React from 'react';

export const VelLogo = ({ style, logoRef }: { style?: React.CSSProperties; logoRef?: React.Ref<SVGSVGElement> }) => (
  <svg ref={logoRef} width="108" height="20" viewBox="0 0 108 20" role="img" aria-label="Vel currículo" style={{ display: 'block', overflow: 'visible', ...style }}>
    <text x="0" y="16.1" textLength={108} lengthAdjust="spacingAndGlyphs" fill="#0075e3" fontFamily="Poppins, system-ui, sans-serif" fontSize="19.5">
      <tspan fontWeight="700" letterSpacing="-0.9">Vel</tspan>
      <tspan dx="3.4" fontWeight="400">currículo</tspan>
    </text>
  </svg>
);
