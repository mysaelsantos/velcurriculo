import React from 'react';

/** Only applies to the browser's print renderer. It does not intercept keys or screen capture. */
export default function UnpaidPrintGuard({ active }: { active: boolean }) {
  if (!active) return null;
  return <style media="print">{`
    html, body { height: auto !important; overflow: visible !important; background: white !important; }
    body > * { display: none !important; }
    body::before {
      content: "Para obter seu currículo, use a opção de download na Vel.";
      display: block !important; visibility: visible !important;
      position: static !important; transform: none !important;
      padding: 40px; color: #111 !important; font: 18px sans-serif; text-align: center;
    }
  `}</style>;
}
