import React, { useState, useEffect } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard, Briefcase, Users, Calendar, DollarSign, Settings,
  Layers, ChevronLeft, ChevronRight, UserCog, CheckSquare,
  FileSpreadsheet, FileSignature, LogOut, Kanban,
  Key, CreditCard, ChevronDown, ChevronUp,
  Home, ShoppingBag, PiggyBank, UserCircle, Wrench, PenTool, Package, ClipboardList, Crown, BarChart3, Building2, Receipt, Globe, Bell, BadgeDollarSign, Instagram
} from 'lucide-react';
import { TeamMember } from '../types';
import { safeStorage } from '../utils';
import { useMenuBadges } from '../hooks/useMenuBadges';
import { useAppData } from '../context/AppDataContext';
import { usePermissions } from '../hooks/usePermissions';

interface SidebarProps {
  isOpen: boolean;
  toggleSidebar: () => void;
  currentUser?: TeamMember;
  onLogout?: () => void;
}

interface NavItem {
  icon: React.ElementType;
  label: string;
  path: string;
}

interface NavSection {
  id: string;
  label: string;
  icon: React.ElementType;
  items: NavItem[];
}

const SECTIONS: NavSection[] = [
  {
    id: 'principal',
    label: 'Principal',
    icon: Home,
    items: [
      { icon: LayoutDashboard, label: 'Dashboard', path: '/' },
      { icon: Calendar, label: 'Agenda', path: '/agenda' },
      { icon: CheckSquare, label: 'Tarefas', path: '/tasks' },
      { icon: ClipboardList, label: 'Comanda', path: '/comanda' },
    ],
  },
  {
    id: 'comercial',
    label: 'Comercial',
    icon: ShoppingBag,
    items: [
      { icon: Users, label: 'Clientes', path: '/clients' },
      { icon: Layers, label: 'Sessões', path: '/services' },
      { icon: Package, label: 'Produtos', path: '/products' },
      { icon: Briefcase, label: 'Projetos', path: '/projetos' },
      { icon: Bell, label: 'Notificações', path: '/notificacoes' },
    ],
  },
  {
    id: 'financeiro',
    label: 'Financeiro',
    icon: PiggyBank,
    items: [
      { icon: DollarSign, label: 'Financeiro', path: '/finance' },
      { icon: CreditCard, label: 'Contas Bancárias', path: '/contas-bancarias' },
      { icon: FileSpreadsheet, label: 'Contas a Pagar', path: '/contas-pagar' },
      { icon: Receipt, label: 'Nota Fiscal', path: '/nota-fiscal' },
    ],
  },
  {
    id: 'equipe',
    label: 'Equipe',
    icon: UserCircle,
    items: [
      { icon: Calendar, label: 'Expedientes', path: '/expedientes' },
      { icon: UserCog, label: 'Membros', path: '/team' },
      { icon: BadgeDollarSign, label: 'Comissões', path: '/comissoes' },
    ],
  },
  {
    id: 'sistema',
    label: 'Sistema',
    icon: Wrench,
    items: [
      { icon: BarChart3, label: 'Relatórios', path: '/relatorios' },
      { icon: Building2, label: 'Unidades', path: '/unidades' },
      { icon: Globe, label: 'App do Cliente', path: '/personalizar' },
      { icon: Instagram, label: 'Instagram Feed', path: '/integracoes/instagram-feed' },
      { icon: PenTool, label: 'App do Profissional', path: '/app-profissional' },
      { icon: Settings, label: 'Configurações', path: '/settings' },
    ],
  },
];

const STORAGE_KEY = 'erp_sidebar_sections';
const COLLAPSE_STORAGE_KEY = 'erp_sidebar_collapsed';

export const Sidebar: React.FC<SidebarProps> = ({ isOpen, toggleSidebar, currentUser, onLogout }) => {
  const { settings, permissions: contextPermissions } = useAppData();
  const { canAccess } = usePermissions(currentUser || null, contextPermissions);
  const [isCollapsed, setIsCollapsed] = useState(() => safeStorage.get<boolean>(COLLAPSE_STORAGE_KEY, false));

  // UI State can persist in localStorage as user preference
  const [openSections, setOpenSections] = useState<Set<string>>(() => {
    const saved = safeStorage.get<string[]>(STORAGE_KEY, ['principal', 'comercial']);
    return new Set(saved);
  });

  const location = useLocation();
  const menuBadges = useMenuBadges();

  // Company Branding
  const companyName = settings?.company?.name || 'VINNX';
  const companyLogo = settings?.company?.logo;

  // Check if user has access to a page (centralized)
  const hasAccess = (path: string): boolean => canAccess(path);

  // Filter sections and items based on permissions
  const filteredSections = SECTIONS.map(section => ({
    ...section,
    items: section.items.filter(item => hasAccess(item.path))
  })).filter(section => section.items.length > 0);

  // Get section badge count
  const getSectionBadgeCount = (section: NavSection) => {
    return section.items.reduce((total, item) => total + (menuBadges[item.path] || 0), 0);
  };

  // Persist open sections
  useEffect(() => {
    safeStorage.set(STORAGE_KEY, Array.from(openSections));
  }, [openSections]);

  useEffect(() => {
    safeStorage.set(COLLAPSE_STORAGE_KEY, isCollapsed);
  }, [isCollapsed]);

  // Auto-open section containing current route
  useEffect(() => {
    const currentSection = SECTIONS.find(section =>
      section.items.some(item => item.path === location.pathname)
    );
    if (currentSection && !openSections.has(currentSection.id)) {
      setOpenSections(prev => new Set([...prev, currentSection.id]));
    }
  }, [location.pathname]);

  const toggleCollapse = () => setIsCollapsed(!isCollapsed);

  const toggleSection = (sectionId: string) => {
    setOpenSections(prev => {
      const newSet = new Set(prev);
      if (newSet.has(sectionId)) {
        newSet.delete(sectionId);
      } else {
        newSet.add(sectionId);
      }
      return newSet;
    });
  };

  const handleSectionClick = (sectionId: string) => {
    if (isCollapsed) {
      setIsCollapsed(false);
      setOpenSections(prev => new Set([...prev, sectionId]));
      return;
    }
    toggleSection(sectionId);
  };

  const getInitials = (name: string) => {
    return name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase();
  };

  const isItemActive = (path: string) => location.pathname === path;

  return (
    <>
      {/* Mobile Overlay */}
      {isOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/50 backdrop-blur-sm transition-opacity lg:hidden"
          onClick={toggleSidebar}
        />
      )}

      {/* Sidebar Container */}
      <aside
        className={`
          admin-sidebar-floating
          fixed bottom-4 left-4 top-4 z-40 lg:relative lg:bottom-auto lg:left-auto lg:top-auto lg:z-20 lg:my-3 lg:ml-4 lg:mr-0
          text-slate-800 dark:text-slate-200 
          transition-[width,transform,opacity] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]
          ${isOpen ? 'translate-x-0 opacity-100' : '-translate-x-[calc(100%+2rem)] opacity-0 lg:translate-x-0 lg:opacity-100'}
          ${isCollapsed ? 'w-[54px]' : 'w-[280px]'}
          flex h-[calc(100dvh-2rem)] flex-col lg:h-[calc(100dvh-1.5rem)]
        `}
      >
        {/* Header */}
        <div className={`relative flex h-[72px] items-center border-b border-slate-200/70 transition-all dark:border-white/[0.07] ${isCollapsed ? 'justify-center px-1' : 'justify-start px-4'}`}>
          {!isCollapsed ? (
            <div className="flex w-full min-w-0 items-center gap-2.5 pr-8 animate-in fade-in slide-in-from-left-1 duration-300">
              {companyLogo ? (
                <img src={companyLogo} alt={companyName} className="w-8 h-8 object-contain flex-shrink-0" />
              ) : (
                <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white shadow-sm dark:bg-white dark:text-slate-950">
                  <span className="font-bold">{companyName.charAt(0)}</span>
                </div>
              )}
              <div className="h-5 w-px flex-shrink-0 bg-slate-200 dark:bg-white/[0.08]" />
              <span className="min-w-0 flex-1 font-semibold text-xs leading-tight text-slate-700 dark:text-slate-200 line-clamp-2">{companyName}</span>
            </div>
          ) : (
            <>
              {companyLogo ? (
                <img src={companyLogo} alt={companyName} className="w-6 h-6 object-contain" />
              ) : (
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-900 text-white shadow-sm animate-in fade-in duration-300 dark:bg-white dark:text-slate-950">
                  <span className="text-xl font-bold">{companyName.charAt(0)}</span>
                </div>
              )}
            </>
          )}

          {/* Collapse Toggle (Desktop Only) */}
          <button
            onClick={toggleCollapse}
            className={`admin-sidebar-collapse absolute right-2 z-50 hidden p-1 lg:flex ${isCollapsed ? 'top-[54px]' : 'top-6'}`}
            aria-label={isCollapsed ? 'Expandir menu lateral' : 'Recolher menu lateral'}
          >
            {isCollapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
          </button>

          {/* Close Button (Mobile Only) */}
          <button onClick={toggleSidebar} className="absolute right-4 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 lg:hidden">
            <ChevronLeft size={24} />
          </button>
        </div>

        {/* Navigation with Sections */}
        <nav className={`custom-scrollbar flex-1 space-y-2 overflow-y-auto overflow-x-hidden py-4 ${isCollapsed ? 'px-1.5' : 'px-3'}`}>
          {filteredSections.map((section) => {
            const SectionIcon = section.icon;
            const isSectionOpen = openSections.has(section.id);
            const hasActiveItem = section.items.some(item => isItemActive(item.path));
            const sectionBadgeCount = getSectionBadgeCount(section);

            return (
              <div key={section.id} className="space-y-1">
                {/* Section Header */}
                <button
                  onClick={() => handleSectionClick(section.id)}
                  className={`
                    group/sidebar-section relative w-full flex items-center rounded-xl transition-all duration-200
                    ${isCollapsed ? 'justify-center px-1 py-3' : 'justify-between px-3 py-2'}
                    ${hasActiveItem
                      ? 'bg-slate-900/[0.06] text-slate-900 dark:bg-white/[0.07] dark:text-white'
                      : 'text-slate-400 hover:bg-slate-100/80 hover:text-slate-700 dark:hover:bg-white/[0.05] dark:hover:text-slate-200'
                    }
                  `}
                  title={isCollapsed ? section.label : ''}
                >
                  <div className="flex items-center gap-2 relative">
                    <SectionIcon size={18} className="flex-shrink-0" />
                    {isCollapsed && sectionBadgeCount > 0 && (
                      <span className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center">
                        {sectionBadgeCount > 9 ? '9+' : sectionBadgeCount}
                      </span>
                    )}
                    {!isCollapsed && (
                      <span className="text-xs font-bold uppercase tracking-wider">{section.label}</span>
                    )}
                  </div>
                  {!isCollapsed && (
                    <div className="flex items-center gap-2">
                      {sectionBadgeCount > 0 && (
                        <span className="w-5 h-5 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center">
                          {sectionBadgeCount > 9 ? '9+' : sectionBadgeCount}
                        </span>
                      )}
                      <span className="text-slate-300 dark:text-slate-600">
                        {isSectionOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                      </span>
                    </div>
                  )}
                </button>

                {/* Section Items */}
                {!isCollapsed && (
                  <div className={`grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${isSectionOpen || isCollapsed ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
                    <div className="ml-2 min-h-0 space-y-0.5 overflow-hidden border-l border-slate-200/80 pl-3 dark:border-white/[0.07]">
                    {section.items.map((item) => {
                      const itemBadge = menuBadges[item.path] || 0;
                      return (
                        <NavLink
                          key={item.path}
                          to={item.path}
                          onClick={() => window.innerWidth < 1024 && toggleSidebar()}
                          className={({ isActive }) =>
                            `group/sidebar-item relative flex items-center rounded-xl transition-all duration-200
                            ${isCollapsed ? 'justify-center px-2 py-2.5' : 'justify-between px-3 py-2'}
                            ${isActive
                              ? 'bg-slate-950 text-white font-semibold shadow-sm dark:bg-white dark:text-slate-950'
                              : 'text-slate-500 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.05] dark:hover:text-slate-100'
                            }`
                          }
                          title={isCollapsed ? item.label : ''}
                        >
                          <div className="flex items-center gap-3 relative">
                            <item.icon size={18} className={`flex-shrink-0 transition-transform duration-200 ${isCollapsed ? '' : 'group-hover/sidebar-item:scale-110'}`} />
                            {isCollapsed && itemBadge > 0 && (
                              <span className="absolute -top-1 -right-1 w-3.5 h-3.5 bg-red-500 rounded-full" />
                            )}
                            {!isCollapsed && <span className="text-sm truncate">{item.label}</span>}
                          </div>
                          {!isCollapsed && itemBadge > 0 && (
                            <span className="w-5 h-5 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center">
                              {itemBadge > 9 ? '9+' : itemBadge}
                            </span>
                          )}
                        </NavLink>
                      );
                    })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {/* Footer User Profile */}
        <div className={`border-t border-slate-200/70 dark:border-white/[0.07] ${isCollapsed ? 'p-2' : 'p-4'}`}>
          <div className={`flex items-center transition-all ${isCollapsed ? 'justify-center flex-col gap-2' : 'gap-3'}`}>
            <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center overflow-hidden rounded-full border border-slate-200 bg-slate-100 dark:border-white/[0.1] dark:bg-white/[0.06]">
              {currentUser?.image ? (
                <img src={currentUser.image} alt={currentUser.name} className="w-full h-full object-cover" />
              ) : (
                <span className="text-sm font-bold text-slate-600 dark:text-slate-200">{currentUser ? getInitials(currentUser.name) : 'U'}</span>
              )}
            </div>

            {!isCollapsed && (
              <div className="flex-1 min-w-0 animate-in fade-in duration-300">
                <p className="text-sm font-semibold text-slate-800 dark:text-white truncate">{currentUser?.name || 'Usuário'}</p>
                <p className="text-[10px] uppercase font-bold text-slate-400 truncate">{currentUser?.role || 'Membro'}</p>
              </div>
            )}

            <button
              onClick={onLogout}
              className={`text-slate-400 hover:text-red-500 transition-colors ${isCollapsed ? '' : 'ml-auto'}`}
              title="Sair"
            >
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};
