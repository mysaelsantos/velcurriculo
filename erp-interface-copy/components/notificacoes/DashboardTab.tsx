import React, { useMemo } from 'react';
import { Bell, Send, TrendingUp, AlertTriangle, Zap, Users } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, PieChart, Pie, Cell } from 'recharts';
import type { PushAutomationConfig, PushLogEntry } from '../../types';
import { MeasuredChartFrame } from '../charts/MeasuredChartFrame';

interface Props {
  textMain: string; textSub: string; bgCard: string;
  borderCol: string; shadowClass: string;
  logs: PushLogEntry[]; subsCount: number; automations: PushAutomationConfig[];
  onTabChange: (tab: string) => void;
  [k: string]: unknown;
}

const AUTO_LABELS: Record<string, { title: string; icon: React.ElementType }> = {
  reminder: { title: 'Lembretes', icon: Bell },
  review: { title: 'Avaliações', icon: Send },
  incomplete: { title: 'Cadastro', icon: Users },
  birthday: { title: 'Aniversário', icon: Zap },
  inactive: { title: 'Inativos', icon: AlertTriangle },
};

const PIE_COLORS = ['#10b981', '#3b82f6', '#f59e0b', '#8b5cf6', '#ef4444', '#06b6d4'];

export const DashboardTab: React.FC<Props> = ({ textMain, textSub, bgCard, borderCol, shadowClass, logs = [], subsCount = 0, automations = [], onTabChange }) => {
  const sevenDaysAgo = useMemo(() => new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString(), []);
  const recentLogs = useMemo(() => logs.filter(l => (l.createdAt || '') >= sevenDaysAgo), [logs, sevenDaysAgo]);
  const sentCount = recentLogs.filter(l => l.status === 'sent').length;
  const failedCount = recentLogs.filter(l => l.status === 'failed').length;
  const successRate = sentCount + failedCount > 0 ? Math.round((sentCount / (sentCount + failedCount)) * 100) : 100;

  // Bar chart: last 7 days
  const barData = useMemo(() => {
    const days: Record<string, { date: string; sent: number; failed: number }> = {};
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
      const key = d.toISOString().split('T')[0];
      days[key] = { date: d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }), sent: 0, failed: 0 };
    }
    recentLogs.forEach(l => {
      const key = (l.createdAt || '').split('T')[0];
      if (days[key]) { days[key][l.status === 'sent' ? 'sent' : 'failed']++; }
    });
    return Object.values(days);
  }, [recentLogs]);

  // Pie chart: by type
  const pieData = useMemo(() => {
    const map: Record<string, number> = {};
    logs.forEach(l => { map[l.type] = (map[l.type] || 0) + 1; });
    return Object.entries(map).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  }, [logs]);

  const kpis = [
    { label: 'Inscritos', value: subsCount.toString(), icon: Users, color: 'text-primary' },
    { label: 'Enviados (7d)', value: sentCount.toString(), icon: Send, color: 'text-emerald-500' },
    { label: 'Taxa de sucesso', value: `${successRate}%`, icon: TrendingUp, color: successRate >= 90 ? 'text-emerald-500' : 'text-amber-500' },
    { label: 'Falhas (7d)', value: failedCount.toString(), icon: AlertTriangle, color: failedCount > 0 ? 'text-red-500' : 'text-muted-foreground' },
  ];

  const gridStroke = 'hsl(var(--border))';
  const tickFill = 'hsl(var(--muted-foreground))';
  const tooltipBg = 'hsl(var(--popover))';
  const tooltipBorder = 'hsl(var(--border))';
  const tooltipText = 'hsl(var(--foreground))';

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {kpis.map((kpi, i) => {
          const Icon = kpi.icon;
          return (
            <div key={i} className={`${bgCard} border ${borderCol} rounded-lg p-4 ${shadowClass}`}>
              <div className="mb-3 flex items-center justify-between">
                <p className={`text-[10px] font-semibold uppercase tracking-wider ${textSub}`}>{kpi.label}</p>
                <Icon className={`h-4 w-4 ${kpi.color}`} />
              </div>
              <p className={`text-2xl font-bold ${textMain}`}>{kpi.value}</p>
            </div>
          );
        })}
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Bar Chart */}
        <div className={`${bgCard} border ${borderCol} p-6 rounded-lg ${shadowClass}`}>
          <h3 className={`text-sm font-semibold ${textMain} mb-4 flex items-center gap-2`}><Send size={16} className="text-primary" /> Envios nos últimos 7 dias</h3>
          <MeasuredChartFrame height={224}>
            {({ width, height }) => (
              <BarChart width={width} height={height} data={barData}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} opacity={0.3} />
                <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fill: tickFill, fontSize: 11 }} />
                <YAxis axisLine={false} tickLine={false} tick={{ fill: tickFill, fontSize: 11 }} />
                <Tooltip contentStyle={{ backgroundColor: tooltipBg, borderRadius: '8px', border: `1px solid ${tooltipBorder}`, color: tooltipText, fontSize: 12 }} />
                <Bar dataKey="sent" name="Enviados" fill="#10b981" radius={[4, 4, 0, 0]} />
                <Bar dataKey="failed" name="Falhas" fill="#ef4444" radius={[4, 4, 0, 0]} />
              </BarChart>
            )}
          </MeasuredChartFrame>
        </div>

        {/* Pie Chart */}
        <div className={`${bgCard} border ${borderCol} p-6 rounded-lg ${shadowClass}`}>
          <h3 className={`text-sm font-semibold ${textMain} mb-4 flex items-center gap-2`}><Zap size={16} className="text-primary" /> Distribuição por tipo</h3>
          {pieData.length === 0 ? (
            <div className={`h-56 flex items-center justify-center ${textSub}`}>Sem dados ainda</div>
          ) : (
            <div className="h-56 min-h-56 min-w-0 flex items-center">
              <MeasuredChartFrame height={224} className="w-1/2">
                {({ width, height }) => (
                  <PieChart width={width} height={height}>
                    <Pie data={pieData} cx="50%" cy="50%" innerRadius={40} outerRadius={70} paddingAngle={3} dataKey="value">
                      {pieData.map((_, i) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                    </Pie>
                    <Tooltip contentStyle={{ backgroundColor: tooltipBg, borderRadius: '8px', border: `1px solid ${tooltipBorder}`, color: tooltipText, fontSize: 12 }} />
                  </PieChart>
                )}
              </MeasuredChartFrame>
              <div className="flex-1 space-y-2">
                {pieData.slice(0, 6).map((d, i) => (
                  <div key={d.name} className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded-full" style={{ backgroundColor: PIE_COLORS[i % PIE_COLORS.length] }} />
                    <span className={`text-xs ${textSub} flex-1`}>{d.name}</span>
                    <span className={`text-xs font-bold ${textMain}`}>{d.value}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Automations Status */}
      <div className={`${bgCard} border ${borderCol} p-6 rounded-lg ${shadowClass}`}>
        <h3 className={`text-sm font-semibold ${textMain} mb-4 flex items-center gap-2`}><Zap size={16} className="text-primary" /> Status das automações</h3>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {automations.map(a => {
            const meta = AUTO_LABELS[a.id];
            if (!meta) return null;
            const Icon = meta.icon;
            return (
              <div key={a.id} className={`p-3 rounded-lg border ${borderCol} bg-muted/20 flex items-center gap-3`}>
                <Icon className={`h-4 w-4 shrink-0 ${a.enabled ? 'text-emerald-500' : 'text-muted-foreground'}`} />
                <div>
                  <p className={`text-xs font-medium ${textMain}`}>{meta.title}</p>
                  <p className={`text-[10px] font-bold ${a.enabled ? 'text-emerald-500' : 'text-muted-foreground'}`}>
                    {a.enabled ? 'Ativo' : 'Desativado'}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <button onClick={() => onTabChange('composer')}
          className="flex h-10 items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-white transition-colors hover:bg-primary/90">
          <Send size={16} /> Nova campanha
        </button>
        <button onClick={() => onTabChange('automations')}
          className={`flex h-10 items-center justify-center gap-2 rounded-full border ${borderCol} bg-card px-4 text-sm font-semibold ${textMain} transition-colors hover:border-primary/50`}>
          <Zap size={16} /> Gerenciar automações
        </button>
      </div>
    </div>
  );
};
