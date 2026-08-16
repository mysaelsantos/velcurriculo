import React, { useMemo } from 'react';
import { BarChart3, Crown, DollarSign, PieChart, ShoppingBag, Target, Trophy, Users } from 'lucide-react';
import { useFilteredData } from '../../hooks/useFilteredData';

interface IndicatorsTabProps {
  memberId: string;
}

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value || 0);

export const IndicatorsTab: React.FC<IndicatorsTabProps> = ({ memberId }) => {
  const { filteredClients: clients, filteredComandas: comandas, filteredSubscriptions: subscriptions } = useFilteredData();

  const stats = useMemo(() => {
    const chairClients = clients.filter(client => client.preferredTechnicianId === memberId);
    const closedComandas = (comandas || []).filter(comanda => comanda.technicianId === memberId && comanda.status === 'closed');
    const activeSubscriptions = subscriptions.filter(subscription => ['active', 'pending_payment'].includes(String(subscription.status).toLowerCase()));
    const subscriberIds = new Set(activeSubscriptions.map(subscription => subscription.clientId));

    const clientFrequency: Record<string, number> = {};
    closedComandas.forEach(comanda => {
      if (comanda.clientId) clientFrequency[comanda.clientId] = (clientFrequency[comanda.clientId] || 0) + 1;
    });

    const topClients = Object.entries(clientFrequency)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([clientId, count]) => ({ name: clients.find(client => client.id === clientId)?.name || 'Cliente', count }));

    const soldPlans = subscriptions.filter(subscription => subscription.soldBy === memberId);
    const activePlans = soldPlans.filter(subscription => ['active', 'pending_payment'].includes(String(subscription.status).toLowerCase()));
    const clientsWithComandas = new Set(closedComandas.map(comanda => comanda.clientId).filter(Boolean));
    const returningClients = Object.values(clientFrequency).filter(count => count > 1).length;
    const retentionRate = clientsWithComandas.size ? Math.round((returningClients / clientsWithComandas.size) * 100) : 0;

    const productSales = closedComandas.reduce((sum, comanda) =>
      sum + (comanda.items || []).filter(item => item.type === 'product').reduce((itemSum, item) => itemSum + Number(item.totalPrice || 0), 0), 0);
    const totalRevenue = closedComandas.reduce((sum, comanda) => sum + Number(comanda.finalAmount || comanda.totalAmount || 0), 0);
    const avgTicket = closedComandas.length ? totalRevenue / closedComandas.length : 0;

    const now = new Date();
    const monthComandas = closedComandas.filter(comanda => {
      const date = new Date(comanda.closedAt || comanda.openedAt);
      return date.getMonth() === now.getMonth() && date.getFullYear() === now.getFullYear();
    });
    const monthTotal = monthComandas.reduce((sum, comanda) => sum + Number(comanda.finalAmount || comanda.totalAmount || 0), 0);
    const chairSubscribers = chairClients.filter(client => subscriberIds.has(client.id)).length;
    const chairNonSubscribers = chairClients.length - chairSubscribers;

    return {
      chairClients: chairClients.length,
      topClients,
      soldPlans: soldPlans.length,
      activePlans: activePlans.length,
      retentionRate,
      productSales,
      avgTicket,
      monthComandas: monthComandas.length,
      monthTotal,
      chairSubscribers,
      chairNonSubscribers,
      totalComandas: closedComandas.length,
    };
  }, [clients, comandas, memberId, subscriptions]);

  const totalChairClients = stats.chairSubscribers + stats.chairNonSubscribers;
  const subscriberPercent = totalChairClients ? Math.round((stats.chairSubscribers / totalChairClients) * 100) : 0;

  const kpis = [
    { label: 'Clientes da cadeira', value: stats.chairClients, icon: Users },
    { label: 'Planos ativos/vendidos', value: `${stats.activePlans}/${stats.soldPlans}`, icon: Crown },
    { label: 'Ticket médio', value: formatCurrency(stats.avgTicket), icon: DollarSign },
    { label: 'Retenção', value: `${stats.retentionRate}%`, icon: Target },
  ];

  return (
    <div className="animate-in fade-in duration-300 space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {kpis.map(card => (
          <div key={card.label} className="rounded-lg border border-border bg-card p-3 sm:p-4">
            <card.icon className="h-4 w-4 text-primary" />
            <p className="mt-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{card.label}</p>
            <p className="mt-1 text-lg font-bold text-foreground">{card.value}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-border bg-card p-4">
          <h4 className="flex items-center gap-2 text-sm font-bold text-foreground"><BarChart3 className="h-4 w-4 text-primary" /> Comandas do mês</h4>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-foreground">{stats.monthComandas}</span>
            <span className="text-sm text-muted-foreground">comandas</span>
          </div>
          <p className="mt-1 text-sm font-bold text-emerald-400">{formatCurrency(stats.monthTotal)}</p>
        </div>

        <div className="rounded-lg border border-border bg-card p-4">
          <h4 className="flex items-center gap-2 text-sm font-bold text-foreground"><ShoppingBag className="h-4 w-4 text-primary" /> Vendas de produtos</h4>
          <p className="mt-3 text-2xl font-bold text-foreground">{formatCurrency(stats.productSales)}</p>
          <p className="mt-1 text-xs text-muted-foreground">{stats.totalComandas} comandas fechadas no histórico filtrado</p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-border bg-card p-4">
          <h4 className="flex items-center gap-2 text-sm font-bold text-foreground"><PieChart className="h-4 w-4 text-primary" /> Assinantes vs avulsos</h4>
          <div className="mt-4 flex items-center gap-4">
            <div className="relative h-20 w-20 rounded-full border border-border bg-muted/20">
              <div className="absolute inset-2 rounded-full border-8 border-primary" style={{ clipPath: `polygon(50% 50%, 50% 0, ${50 + subscriberPercent / 2}% 0, 100% 100%, 0 100%, 0 0, 50% 0)` }} />
              <div className="absolute inset-4 flex items-center justify-center rounded-full bg-card text-sm font-bold text-foreground">{totalChairClients}</div>
            </div>
            <div className="space-y-2 text-xs">
              <p className="text-muted-foreground">Assinantes: <span className="font-bold text-foreground">{stats.chairSubscribers}</span></p>
              <p className="text-muted-foreground">Avulsos: <span className="font-bold text-foreground">{stats.chairNonSubscribers}</span></p>
            </div>
          </div>
        </div>

        <div className="rounded-lg border border-border bg-card p-4">
          <h4 className="flex items-center gap-2 text-sm font-bold text-foreground"><Trophy className="h-4 w-4 text-primary" /> Clientes recorrentes</h4>
          {stats.topClients.length === 0 ? (
            <div className="mt-4 rounded-lg border border-border bg-muted/20 p-4 text-sm text-muted-foreground">
              Sem comandas fechadas para calcular frequência.
            </div>
          ) : (
            <div className="mt-3 space-y-2">
              {stats.topClients.map(client => (
                <div key={client.name} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/20 px-3 py-2">
                  <span className="truncate text-xs font-bold text-foreground">{client.name}</span>
                  <span className="text-xs font-bold text-primary">{client.count}x</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
