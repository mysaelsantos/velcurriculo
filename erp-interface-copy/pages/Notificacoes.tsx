import React, { useState, useEffect, useCallback } from 'react';
import {
  Loader2, RefreshCw, BarChart3, Send, Zap, Calendar, Clock, Users, PenTool
} from 'lucide-react';
import type { PushCampaign, PushAutomationConfig, PushLogEntry, TeamMember } from '../types';
import { supabase } from '../lib/supabase';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmModal';
import { useFilteredData } from '../hooks/useFilteredData';
import { DashboardTab } from '../components/notificacoes/DashboardTab';
import { ComposerTab } from '../components/notificacoes/ComposerTab';
import { AutomationsTab } from '../components/notificacoes/AutomationsTab';
import { TechAutomationsTab } from '../components/notificacoes/TechAutomationsTab';
import { CampaignsTab } from '../components/notificacoes/CampaignsTab';
import { HistoryTab } from '../components/notificacoes/HistoryTab';
import { SubscribersTab } from '../components/notificacoes/SubscribersTab';

interface NotificacoesProps { currentUser: TeamMember; }
type PageTab = 'dashboard' | 'composer' | 'automations' | 'technicians' | 'campaigns' | 'history' | 'subscribers';

const TABS: { key: PageTab; label: string; icon: React.ElementType }[] = [
  { key: 'dashboard', label: 'Dashboard', icon: BarChart3 },
  { key: 'composer', label: 'Compor', icon: Send },
  { key: 'automations', label: 'Automações', icon: Zap },
  { key: 'technicians', label: 'Tatuadores', icon: PenTool },
  { key: 'campaigns', label: 'Campanhas', icon: Calendar },
  { key: 'history', label: 'Histórico', icon: Clock },
  { key: 'subscribers', label: 'Inscritos', icon: Users },
];

export const Notificacoes: React.FC<NotificacoesProps> = ({ currentUser }) => {
  const { filteredClients: clients, filteredMembers: members } = useFilteredData();
  const confirm = useConfirm();
  const toast = useToast();

  const textMain = 'text-foreground';
  const textSub = 'text-muted-foreground';
  const bgCard = 'bg-card';
  const borderCol = 'border-border';
  const bgInput = 'bg-background';
  const shadowClass = '';
  const inputCls = 'flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';
  const labelCls = 'mb-1 flex items-center gap-1 text-xs font-medium text-muted-foreground';

  const [activeTab, setActiveTab] = useState<PageTab>('dashboard');
  const [loading, setLoading] = useState(true);
  const [automations, setAutomations] = useState<PushAutomationConfig[]>([]);
  const [campaigns, setCampaigns] = useState<PushCampaign[]>([]);
  const [logs, setLogs] = useState<PushLogEntry[]>([]);
  const [subsCount, setSubsCount] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [autoRes, campRes, logRes, subsRes] = await Promise.all([
        supabase.from('push_automation_config').select('*'),
        supabase.from('push_campaigns').select('*').order('createdAt', { ascending: false }).limit(50),
        supabase.from('push_log').select('*').order('createdAt', { ascending: false }).limit(200),
        supabase.from('push_subscriptions').select('id', { count: 'exact', head: true }),
      ]);
      setAutomations(autoRes.data || []);
      setCampaigns(campRes.data || []);
      setLogs(logRes.data || []);
      setSubsCount(subsRes.count || 0);
    } catch (e) {
      console.error('[Notificacoes] load error:', e);
    }
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  // Shared theme props for sub-components
  const theme = { textMain, textSub, bgCard, borderCol, bgInput, shadowClass, inputCls, labelCls };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <Loader2 size={32} className="animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="animate-in slide-in-from-bottom-4 duration-500 relative pb-16 md:pb-0">
      {/* Header */}
      <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Notificações</h1>
          <p className="text-sm text-muted-foreground">Campanhas, automações e engajamento por push.</p>
        </div>
        <button
          onClick={load}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-semibold text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
        >
          <RefreshCw className="h-4 w-4" />
          <span>Atualizar</span>
        </button>
      </div>

      {/* Tabs */}
      <div className="mb-6 flex max-w-full gap-1 overflow-x-auto rounded-full border border-border bg-muted/20 p-1">
        {TABS.map(tab => {
          const TabIcon = tab.icon;
          return (
            <button key={tab.key} onClick={() => setActiveTab(tab.key)}
              className={`inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-semibold transition-colors ${
                activeTab === tab.key
                  ? 'bg-primary text-white'
                  : 'text-muted-foreground hover:bg-muted/40 hover:text-foreground'
              }`}>
              <TabIcon className="h-3.5 w-3.5" /> {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {activeTab === 'dashboard' && (
        <DashboardTab {...theme} logs={logs} subsCount={subsCount} automations={automations} onTabChange={(tab) => setActiveTab(tab as PageTab)} />
      )}
      {activeTab === 'composer' && (
        <ComposerTab {...theme} clients={clients} members={members} currentUser={currentUser} toast={toast} onReload={load} />
      )}
      {activeTab === 'automations' && (
        <AutomationsTab {...theme} automations={automations} setAutomations={setAutomations} toast={toast} />
      )}
      {activeTab === 'technicians' && (
        <TechAutomationsTab {...theme} automations={automations} setAutomations={setAutomations} toast={toast} />
      )}
      {activeTab === 'campaigns' && (
        <CampaignsTab {...theme} campaigns={campaigns} members={members} confirm={confirm} toast={toast} onReload={load} onEdit={() => setActiveTab('composer')} />
      )}
      {activeTab === 'history' && (
        <HistoryTab {...theme} logs={logs} clients={clients} members={members} />
      )}
      {activeTab === 'subscribers' && (
        <SubscribersTab {...theme} clients={clients} members={members} toast={toast} confirm={confirm} onReload={load} />
      )}
    </div>
  );
};
