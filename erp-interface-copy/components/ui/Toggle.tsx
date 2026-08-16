import React from 'react';

interface ToggleProps {
  value: boolean;
  onChange: (v: boolean) => void;
  label: string;
}

export const Toggle: React.FC<ToggleProps> = ({ value, onChange, label }) => (
  <button type="button" onClick={() => onChange(!value)} className="flex items-center gap-3 w-full group">
    <div className={`relative w-11 h-6 rounded-full transition-colors ${value ? 'bg-primary' : 'bg-muted-foreground/30'}`}>
      <div className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${value ? 'translate-x-[22px]' : 'translate-x-0.5'}`} />
    </div>
    <span className="text-sm text-foreground group-hover:text-primary transition-colors">{label}</span>
  </button>
);
