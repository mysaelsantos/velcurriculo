import React from 'react';
import { LucideIcon, ArrowUpRight, ArrowDownRight } from 'lucide-react';

interface StatCardProps {
  label: string;
  value: string;
  trend?: number;
  trendDirection?: 'up' | 'down';
  Icon: LucideIcon;
  color?: string; // Tailwind text color class
  bgIconColor?: string; // Optional specific BG for icon
  subtitle?: string; // Optional context line below value
  variant?: 'default' | 'dashboard';
}

export const StatCard: React.FC<StatCardProps> = ({ label, value, trend, trendDirection, Icon, color = "text-primary", bgIconColor, subtitle, variant = 'default' }) => {
  // Derive icon bg: if bgIconColor provided use it, else build from color
  const iconBg = bgIconColor || 'bg-primary/15';
  const isDashboard = variant === 'dashboard';

  return (
    <div className={`dash-card flex h-full flex-col bg-card ${isDashboard ? 'min-h-[108px] p-4' : 'p-4'}`}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-medium text-muted-foreground">{label}</p>
          <h3 className={`${isDashboard ? 'mt-1 text-xl font-semibold leading-tight tracking-normal' : 'mt-1 text-2xl font-bold'} text-foreground`}>{value}</h3>
          {subtitle && <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>}
        </div>
        <div className={`flex shrink-0 items-center justify-center ${isDashboard ? 'h-8 w-8' : `h-10 w-10 rounded-full ${iconBg}`}`}>
          <Icon size={isDashboard ? 19 : 20} className={color} />
        </div>
      </div>
      {trend !== undefined && (
        <div className={`${isDashboard ? 'pt-2 text-xs' : 'pt-2.5 text-sm'} mt-auto flex items-center whitespace-nowrap`}>
          <span className={`flex items-center font-medium ${trendDirection === 'up' ? 'text-emerald-400' : 'text-red-400'}`}>
            {trendDirection === 'up' ? <ArrowUpRight size={isDashboard ? 14 : 16} className="mr-1" /> : <ArrowDownRight size={isDashboard ? 14 : 16} className="mr-1" />}
            {trend}%
          </span>
          <span className="text-muted-foreground ml-2">vs. mês anterior</span>
        </div>
      )}
    </div>
  );
};
