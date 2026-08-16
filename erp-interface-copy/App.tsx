import React, { lazy, Suspense, useState, useEffect, useCallback } from 'react';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Sidebar } from './components/Sidebar';
import { BottomNav } from './components/BottomNav';
import { authService } from './lib/auth';
import { NotificationsDropdown } from './components/NotificationsDropdown';
import { ProfileDropdown } from './components/ProfileDropdown';
import { ConfirmProvider } from './components/ConfirmModal';
import { PasswordConfirmProvider } from './components/PasswordConfirmModal';
import { ToastProvider } from './components/Toast';
import { ProtectedRoute } from './components/ProtectedRoute';
import { LoadingScreen } from './components/LoadingScreen';
import { UnitSelector } from './components/UnitSelector';
import { Menu, Sun, Moon } from 'lucide-react';
import { Login } from './pages/Login';
import { useAppData } from './hooks/useAppData';
import { useFilteredData } from './hooks/useFilteredData';
import { useDynamicFavicon } from './hooks/useDynamicFavicon';
import { PWAProvider } from './components/PWAProvider';
import { useClientReassignment } from './hooks/useClientReassignment';
import { TeamMember, CompanySettings } from './types';

const Dashboard = lazy(() => import('./pages/Dashboard').then(module => ({ default: module.Dashboard })));
const Finance = lazy(() => import('./pages/Finance').then(module => ({ default: module.Finance })));
const Clients = lazy(() => import('./pages/Clients').then(module => ({ default: module.Clients })));
const Agenda = lazy(() => import('./pages/Agenda').then(module => ({ default: module.Agenda })));
const Team = lazy(() => import('./pages/Team').then(module => ({ default: module.Team })));
const Tasks = lazy(() => import('./pages/Tasks').then(module => ({ default: module.Tasks })));
const PassivoCirculante = lazy(() => import('./pages/PassivoCirculante').then(module => ({ default: module.PassivoCirculante })));
const AtivosCirculantes = lazy(() => import('./pages/AtivosCirculantes').then(module => ({ default: module.AtivosCirculantes })));
const Settings = lazy(() => import('./pages/Settings').then(module => ({ default: module.Settings })));
const Services = lazy(() => import('./pages/Services').then(module => ({ default: module.Services })));
const ComandaPage = lazy(() => import('./pages/Comanda').then(module => ({ default: module.ComandaPage })));
const Produtos = lazy(() => import('./pages/Produtos').then(module => ({ default: module.Produtos })));
const ContasBancarias = lazy(() => import('./pages/ContasBancarias').then(module => ({ default: module.ContasBancarias })));
const ContasPagar = lazy(() => import('./pages/ContasPagar').then(module => ({ default: module.ContasPagar })));
const Avaliacoes = lazy(() => import('./pages/Avaliacoes').then(module => ({ default: module.Avaliacoes })));
const BancoHoras = lazy(() => import('./pages/BancoHoras').then(module => ({ default: module.BancoHoras })));
const Ferias = lazy(() => import('./pages/Ferias').then(module => ({ default: module.Ferias })));
const FolhaPagamento = lazy(() => import('./pages/FolhaPagamento').then(module => ({ default: module.FolhaPagamento })));
const Comissoes = lazy(() => import('./pages/Comissoes').then(module => ({ default: module.default })));
const Projetos = lazy(() => import('./pages/Projetos').then(module => ({ default: module.Projetos })));
const Notificacoes = lazy(() => import('./pages/Notificacoes').then(module => ({ default: module.Notificacoes })));
const Expedientes = lazy(() => import('./pages/Expedientes').then(module => ({ default: module.Expedientes })));
const Relatorios = lazy(() => import('./pages/Relatorios').then(module => ({ default: module.Relatorios })));
const Unidades = lazy(() => import('./pages/Unidades').then(module => ({ default: module.Unidades })));
const NotaFiscal = lazy(() => import('./pages/NotaFiscal'));
const ConfiguracaoFiscal = lazy(() => import('./pages/ConfiguracaoFiscal'));
const StoreCustomizer = lazy(() => import('./pages/StoreCustomizer').then(module => ({ default: module.StoreCustomizer })));
const InstagramFeedIntegration = lazy(() => import('./pages/InstagramFeedIntegration').then(module => ({ default: module.InstagramFeedIntegration })));
const FieldAppCustomizer = lazy(() => import('./pages/FieldAppCustomizer').then(module => ({ default: module.FieldAppCustomizer })));

const DEFAULT_APP_DISPLAY_NAME = import.meta.env.VITE_APP_DISPLAY_NAME || 'VINNX ERP';
const DEFAULT_APP_SHORT_NAME = import.meta.env.VITE_APP_SHORT_NAME || DEFAULT_APP_DISPLAY_NAME;



interface LayoutProps {
  children: React.ReactNode;
  toggleTheme: () => void;
  user: TeamMember | null;
  onLogout: () => void;
}

const Layout: React.FC<LayoutProps> = ({ children, toggleTheme, user, onLogout }) => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const isDarkMode = document.documentElement.classList.contains('dark');

  return (
    <div className="flex h-screen bg-slate-50 dark:bg-dark font-sans text-slate-900 dark:text-dark-text transition-colors duration-200">
      <Sidebar isOpen={sidebarOpen} toggleSidebar={() => setSidebarOpen(!sidebarOpen)} currentUser={user} onLogout={onLogout} />

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden relative">
        {/* Top Header */}
        <header className="admin-header pointer-events-none absolute left-0 right-0 top-0 z-30 flex items-center justify-between gap-3 px-3 py-3 sm:px-4 lg:px-8 transition-colors duration-200">
          {/* Left: hamburger + app identity */}
          <div className="pointer-events-auto flex items-center gap-3">
            <button
              onClick={() => setSidebarOpen(true)}
              className="admin-header-glass flex h-9 w-9 items-center justify-center rounded-full lg:hidden"
              aria-label="Abrir menu"
            >
              <Menu size={18} />
            </button>
            <div
              className="admin-header-glass hidden h-9 max-w-[9rem] items-center rounded-full px-3 sm:flex"
              title={DEFAULT_APP_DISPLAY_NAME}
              aria-label={DEFAULT_APP_DISPLAY_NAME}
            >
              <span className="truncate whitespace-nowrap text-xs font-black tracking-normal text-slate-800 dark:text-white">
                {DEFAULT_APP_SHORT_NAME}
              </span>
            </div>
          </div>

          {/* Right: UnitSelector + controls */}
          <div className="pointer-events-auto flex min-w-0 items-center justify-end gap-2 sm:gap-3">
            <UnitSelector />

            <button
              onClick={toggleTheme}
              className="admin-header-glass hidden h-9 w-9 items-center justify-center rounded-full sm:flex"
              title={isDarkMode ? "Modo Claro" : "Modo Escuro"}
              aria-label={isDarkMode ? "Ativar modo claro" : "Ativar modo escuro"}
            >
              {isDarkMode ? <Sun size={16} /> : <Moon size={16} />}
            </button>

            <NotificationsDropdown />

            <ProfileDropdown
              user={user}
              onToggleTheme={toggleTheme}
              onLogout={onLogout}
            />
          </div>
        </header>

        {/* Main Content Area */}
        <main className="flex-1 overflow-auto px-4 pt-20 pb-32 lg:px-8 lg:pt-20 lg:pb-8">
          <div className="max-w-7xl mx-auto">
            {children}
          </div>
        </main>

        {/* Mobile Bottom Navigation */}
        <BottomNav onOpenMenu={() => setSidebarOpen(true)} currentUser={user} />
      </div>
    </div>
  );
};

const App: React.FC = () => {
  const [isDarkMode, setIsDarkMode] = useState(true);
  const [currentUser, setCurrentUser] = useState<TeamMember | null>(null);

  const [isLoadingAuth, setIsLoadingAuth] = useState(true);

  // Reveal root (hidden via index.html to prevent admin flash on public site)
  useEffect(() => { document.getElementById("root")?.classList.add("app-ready"); }, []);

  // Update favicon when company logo changes
  useDynamicFavicon();

  // App State from Supabase
  // Company settings management via AppData
  const {
    clients, setClients,
    contracts,
    members, setMembers,
    transactions, setTransactions,
    personalTasks, setPersonalTasks,
    calendarEvents, setCalendarEvents,
    services, setServices,
    loading: dataLoading,
    error: dataError,
    refresh,
    settings, setAppSettings
  } = useAppData();

  // Unit-filtered data: replaces raw lists with filtered versions based on selected unit
  const {
    filteredClients, filteredMembers, filteredServices,
    filteredTransactions, filteredCalendarEvents,
    filteredComandas, filteredProducts, selectedUnitId,
  } = useFilteredData();

  // Alias for backward compatibility
  const tasks = personalTasks;
  const setTasks = setPersonalTasks;
  // Client auto-reassignment (runs every 5 min)
  useClientReassignment();

  // Helper for company settings (use context settings, fallback to empty defaults only when fully loaded)
  const companySettings = settings?.company || {
    name: '', cnpj: '', email: '', phone: '', address: '', logo: '', primaryColor: '#00bf62'
  } as CompanySettings;
  const setCompanySettings = useCallback((newSettings: CompanySettings) => {
    // This is a wrapper to update via setAppSettings
    if (settings) {
      setAppSettings({ ...settings, company: newSettings });
    } else {
      // If settings not loaded yet, create a minimal SystemSettings
      setAppSettings({
        company: newSettings,
        hr: {} as any,
        financial: {} as any,
        projects: {} as any,
        notifications: {} as any,
        agenda: {} as any,
      });
    }
  }, [settings, setAppSettings]);

  // Auth Persistence
  useEffect(() => {
    let mounted = true;

    const initAuth = async () => {
      try {
        const user = await authService.getCurrentUser();
        if (mounted && user) {
          setCurrentUser(authService.toTeamMember(user));
        }
      } catch (error) {
        console.warn("Auth check failed:", error);
      } finally {
        if (mounted) {
          setIsLoadingAuth(false);
        }
      }
    };

    initAuth();

    const { data: { subscription } } = authService.onAuthStateChange((user) => {
      if (!mounted) return;
      if (user) {
        setCurrentUser(authService.toTeamMember(user));
      } else {
        setCurrentUser(null);
      }
      setIsLoadingAuth(false);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);



  // Initialize theme
  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDarkMode]);

  // Sync currentUser to localStorage for pages that need it (Settings, Team)
  useEffect(() => {
    if (currentUser) {
      localStorage.setItem('erp_current_user', JSON.stringify(currentUser));
    } else {
      localStorage.removeItem('erp_current_user');
    }
  }, [currentUser]);

  const toggleTheme = () => setIsDarkMode(!isDarkMode);



  const handleLogin = (user: TeamMember) => {
    setCurrentUser(user);
    // Re-load all data now that we have an authenticated session
    refresh();
  };

  const handleLogout = () => {
    authService.signOut();
    setCurrentUser(null);
  };

  if (isLoadingAuth) {
    return <LoadingScreen message="Verificando autenticação..." companyName={companySettings.name || undefined} />;
  }

  if (!currentUser) {
    return <Login onLogin={handleLogin} />;
  }

  // Show loading screen while data is being fetched from Supabase
  if (dataLoading) {
    return <LoadingScreen message="Carregando dados do sistema..." companyName={companySettings.name || undefined} />;
  }

  if (dataError) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-slate-50 dark:bg-dark text-slate-900 dark:text-white p-4">
        <div className="bg-rose-50 dark:bg-rose-900/20 p-6 rounded-2xl border border-rose-200 dark:border-rose-800/50 max-w-md text-center">
          <h2 className="text-xl font-bold text-rose-600 dark:text-rose-400 mb-2">Erro ao carregar dados</h2>
          <p className="text-slate-600 dark:text-slate-300 mb-4 text-sm">{dataError.message}</p>
          <button
            onClick={() => window.location.reload()}
            className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg transition-colors text-sm font-medium"
          >
            Tentar Novamente
          </button>
        </div>
      </div>
    );
  }

  return (
    <ToastProvider>
      <ConfirmProvider>
        <PasswordConfirmProvider>
          <HashRouter>
            <PWAProvider />
            <Layout toggleTheme={toggleTheme} user={currentUser} onLogout={handleLogout}>
              <Suspense fallback={<LoadingScreen message="Carregando tela..." companyName={companySettings.name || undefined} />}>
              <Routes>
                <Route path="/" element={<Dashboard currentUser={currentUser} />} />
                <Route
                  path="/clients"
                  element={
                    <ProtectedRoute path="/clients" currentUser={currentUser}>
                      <Clients
                        clients={filteredClients}
                        setClients={setClients}
                        members={filteredMembers}
                        contracts={contracts}
                        currentUser={currentUser}
                      />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/finance"
                  element={
                    <ProtectedRoute path="/finance" currentUser={currentUser}>
                      <Finance
                        transactions={filteredTransactions}
                        setTransactions={setTransactions}
                      />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/passivo-circulante"
                  element={
                    <ProtectedRoute path="/passivo-circulante" currentUser={currentUser}>
                      <PassivoCirculante
                        transactions={filteredTransactions}
                        setTransactions={setTransactions}
                      />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/ativos-circulantes"
                  element={
                    <ProtectedRoute path="/ativos-circulantes" currentUser={currentUser}>
                      <AtivosCirculantes
                        transactions={filteredTransactions}
                        setTransactions={setTransactions}
                      />
                    </ProtectedRoute>
                  }
                />

                <Route path="/agenda" element={
                  <ProtectedRoute path="/agenda" currentUser={currentUser}>
                    <Agenda currentUser={currentUser} />
                  </ProtectedRoute>
                } />
                <Route
                  path="/team"
                  element={
                    <ProtectedRoute path="/team" currentUser={currentUser}>
                      <Team
                        members={filteredMembers}
                        setMembers={setMembers}
                        clients={filteredClients}
                        contracts={contracts}
                        currentUser={currentUser}
                      />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/tasks"
                  element={
                    <ProtectedRoute path="/tasks" currentUser={currentUser}>
                      <Tasks
                        tasks={tasks}
                        setTasks={setTasks}
                        members={filteredMembers}
                        currentUser={currentUser}
                      />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/services"
                  element={
                    <ProtectedRoute path="/services" currentUser={currentUser}>
                      <Services
                        services={filteredServices}
                        setServices={setServices}
                        currentUser={currentUser}
                      />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/comanda"
                  element={
                    <ProtectedRoute path="/comanda" currentUser={currentUser}>
                      <ComandaPage
                        currentUser={currentUser}
                      />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/products"
                  element={
                    <ProtectedRoute path="/products" currentUser={currentUser}>
                      <Produtos
                        currentUser={currentUser}
                      />
                    </ProtectedRoute>
                  }
                />
                <Route path="/contas-bancarias" element={
                  <ProtectedRoute path="/contas-bancarias" currentUser={currentUser}>
                    <ContasBancarias />
                  </ProtectedRoute>
                } />
                <Route path="/contas-pagar" element={
                  <ProtectedRoute path="/contas-pagar" currentUser={currentUser}>
                    <ContasPagar />
                  </ProtectedRoute>
                } />
                <Route path="/avaliacoes" element={
                  <ProtectedRoute path="/avaliacoes" currentUser={currentUser}>
                    <Avaliacoes members={filteredMembers} currentUser={currentUser!} />
                  </ProtectedRoute>
                } />
                <Route path="/banco-horas" element={
                  <ProtectedRoute path="/banco-horas" currentUser={currentUser}>
                    <BancoHoras members={filteredMembers} currentUser={currentUser!} />
                  </ProtectedRoute>
                } />
                <Route path="/ferias" element={
                  <ProtectedRoute path="/ferias" currentUser={currentUser}>
                    <Ferias members={filteredMembers} currentUser={currentUser!} />
                  </ProtectedRoute>
                } />
                <Route path="/folha-pagamento" element={
                  <ProtectedRoute path="/folha-pagamento" currentUser={currentUser}>
                    <FolhaPagamento members={filteredMembers} currentUser={currentUser} />
                  </ProtectedRoute>
                } />
                <Route path="/comissoes" element={
                  <ProtectedRoute path="/comissoes" currentUser={currentUser}>
                    <Comissoes currentUser={currentUser || undefined} />
                  </ProtectedRoute>
                } />
                <Route path="/projetos" element={
                  <ProtectedRoute path="/projetos" currentUser={currentUser}>
                    <Projetos currentUser={currentUser!} />
                  </ProtectedRoute>
                } />
                <Route path="/assinaturas" element={<Navigate to="/projetos" replace />} />
                <Route path="/notificacoes" element={
                  <ProtectedRoute path="/notificacoes" currentUser={currentUser}>
                    <Notificacoes currentUser={currentUser!} />
                  </ProtectedRoute>
                } />
                <Route path="/expedientes" element={
                  <ProtectedRoute path="/expedientes" currentUser={currentUser}>
                    <Expedientes currentUser={currentUser} />
                  </ProtectedRoute>
                } />
                <Route path="/relatorios" element={
                  <ProtectedRoute path="/relatorios" currentUser={currentUser}>
                    <Relatorios currentUser={currentUser} />
                  </ProtectedRoute>
                } />
                <Route path="/unidades" element={
                  <ProtectedRoute path="/unidades" currentUser={currentUser}>
                    <Unidades currentUser={currentUser} />
                  </ProtectedRoute>
                } />
                <Route
                  path="/settings"
                  element={
                    <ProtectedRoute path="/settings" currentUser={currentUser}>
                      <Settings
                        company={companySettings}
                        setCompany={setCompanySettings}
                      />
                    </ProtectedRoute>
                  }
                />
                <Route path="/nota-fiscal" element={
                  <ProtectedRoute path="/nota-fiscal" currentUser={currentUser}>
                    <NotaFiscal currentUser={currentUser} />
                  </ProtectedRoute>
                } />
                <Route path="/configuracao-fiscal" element={
                  <ProtectedRoute path="/configuracao-fiscal" currentUser={currentUser}>
                    <ConfiguracaoFiscal currentUser={currentUser} />
                  </ProtectedRoute>
                } />
                <Route path="/personalizar" element={
                  <ProtectedRoute path="/personalizar" currentUser={currentUser}>
                    <StoreCustomizer currentUser={currentUser} />
                  </ProtectedRoute>
                } />
                <Route path="/integracoes/instagram-feed" element={
                  <ProtectedRoute path="/integracoes/instagram-feed" currentUser={currentUser}>
                    <InstagramFeedIntegration currentUser={currentUser} />
                  </ProtectedRoute>
                } />
                <Route path="/app-profissional" element={
                  <ProtectedRoute path="/app-profissional" currentUser={currentUser}>
                    <FieldAppCustomizer currentUser={currentUser} />
                  </ProtectedRoute>
                } />
                <Route path="/app-barbeiro" element={<Navigate to="/app-profissional" replace />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
              </Suspense>
            </Layout>
          </HashRouter>
        </PasswordConfirmProvider>
      </ConfirmProvider>
    </ToastProvider>
  );
};

export default App;
