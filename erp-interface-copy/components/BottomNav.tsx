import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import {
  LayoutDashboard, Users, Calendar, DollarSign, Settings,
  Home, ShoppingBag, PiggyBank, UserCircle, Wrench, CheckSquare,
  FileSpreadsheet, Layers, UserCog,
  CreditCard, PenTool, Package, ClipboardList, Bell, BadgeDollarSign,
  Crown, Receipt, BarChart3, Building2, Globe, Briefcase, Instagram
} from 'lucide-react';
import { SectionModal } from './SectionModal';
import { useMenuBadges } from '../hooks/useMenuBadges';
import { useAppData } from '../context/AppDataContext';
import { usePermissions } from '../hooks/usePermissions';
import { usePlatform } from '../hooks/usePlatform';
import { TeamMember } from '../types';

interface BottomNavProps {
  onOpenMenu: () => void;
  currentUser?: TeamMember;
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

export const BottomNav: React.FC<BottomNavProps> = ({ onOpenMenu: _onOpenMenu, currentUser }) => {
  const { permissions: contextPermissions } = useAppData();
  const { canAccess } = usePermissions(currentUser || null, contextPermissions);
  const [activeSection, setActiveSection] = useState<NavSection | null>(null);
  const location = useLocation();
  const menuBadges = useMenuBadges();

  // Refs for measuring button positions
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Sliding indicator state
  const [indicatorStyle, setIndicatorStyle] = useState<{ left: number; width: number } | null>(null);

  // ── Platform detection (shared hook) ──
  const { navbarPlatformClass } = usePlatform();

  // Check if user has access to a page (centralized)
  const hasAccess = (path: string): boolean => canAccess(path);

  // Filter sections and items based on permissions
  const filteredSections = useMemo(() => {
    return SECTIONS.map(section => ({
      ...section,
      items: section.items.filter(item => hasAccess(item.path))
    })).filter(section => section.items.length > 0);
  }, [currentUser, contextPermissions]);

  // Calculate section badge count
  const getSectionBadgeCount = (section: NavSection) => {
    return section.items.reduce((total, item) => total + (menuBadges[item.path] || 0), 0);
  };

  // Find active section index
  const activeSectionId = useMemo(() => {
    const found = filteredSections.find(s => s.items.some(i => location.pathname === i.path));
    return found?.id || null;
  }, [location.pathname, filteredSections]);

  // Update indicator position when active section changes
  useEffect(() => {
    if (!activeSectionId || !containerRef.current) {
      setIndicatorStyle(null);
      return;
    }
    const el = buttonRefs.current[activeSectionId];
    if (el && containerRef.current) {
      const containerRect = containerRef.current.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      setIndicatorStyle({
        left: elRect.left - containerRect.left,
        width: elRect.width,
      });
    }
  }, [activeSectionId, filteredSections]);

  // Recalculate on resize
  useEffect(() => {
    const handleResize = () => {
      if (!activeSectionId || !containerRef.current) return;
      const el = buttonRefs.current[activeSectionId];
      if (el && containerRef.current) {
        const containerRect = containerRef.current.getBoundingClientRect();
        const elRect = el.getBoundingClientRect();
        setIndicatorStyle({
          left: elRect.left - containerRect.left,
          width: elRect.width,
        });
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [activeSectionId]);

  const SectionButton = ({ section }: { section: NavSection }) => {
    const SectionIcon = section.icon;
    const isActive = activeSectionId === section.id;
    const isModalOpen = activeSection?.id === section.id;
    const badgeCount = getSectionBadgeCount(section);

    return (
      <button
        onClick={() => setActiveSection(prev => prev?.id === section.id ? null : section)}
        className={`relative flex flex-col items-center justify-center w-full py-2 transition-all duration-300 ease-out
          ${isActive
            ? 'text-primary'
            : isModalOpen
              ? 'text-primary/70'
              : 'text-slate-400 dark:text-slate-500 active:scale-90'
          }`}
      >
        {/* Modal-open subtle pulse */}
        {isModalOpen && !isActive && (
          <div className="absolute inset-0 bg-primary/5 dark:bg-primary/8 rounded-full animate-pulse" />
        )}

        <div className={`relative z-10 flex flex-col items-center gap-0.5 transition-transform duration-300 ${isModalOpen && !isActive ? 'scale-95' : ''}`}>
          <SectionIcon size={20} strokeWidth={isActive ? 2.5 : 1.8} />
          <span className={`text-[10px] font-medium leading-tight transition-opacity duration-200 ${isActive || isModalOpen ? 'opacity-100' : 'opacity-70'}`}>
            {section.label}
          </span>
        </div>

        {badgeCount > 0 && (
          <span className="absolute top-0.5 right-0.5 w-2 h-2 bg-red-500 rounded-full ring-2 ring-white dark:ring-dark-surface z-20" />
        )}
      </button>
    );
  };

  return (
    <>
      {/* Section Modal */}
      <SectionModal
        section={activeSection}
        isOpen={!!activeSection}
        onClose={() => setActiveSection(null)}
        badges={menuBadges}
      />

      {/* Gradient Fade */}
      <div className="fixed bottom-0 left-0 w-full h-28 bg-gradient-to-t from-slate-50 via-slate-50/80 to-transparent dark:from-dark dark:via-dark/80 dark:to-transparent pointer-events-none z-40 lg:hidden" />

      {/* Bottom Bar — Liquid Glass (shared CSS with PublicSite) */}
      <div className={`admin-bottom-nav booking-navbar ${navbarPlatformClass} lg:hidden`}>
        <div ref={containerRef} className="relative flex items-center justify-around w-full h-full">

          {/* Sliding Indicator */}
          {indicatorStyle && (
            <div
              className="absolute top-[7px] bottom-[7px] rounded-[26px] z-0"
              style={{
                left: indicatorStyle.left,
                width: indicatorStyle.width,
                backgroundColor: 'var(--color-primary, #10b981)',
                opacity: 0.12,
                transition: 'left 0.4s cubic-bezier(0.34, 1.56, 0.64, 1), width 0.4s cubic-bezier(0.34, 1.56, 0.64, 1)',
              }}
            />
          )}

          {/* Dynamically show sections based on permissions */}
          {filteredSections.slice(0, 5).map((section) => (
            <div
              key={section.id}
              ref={(el) => { buttonRefs.current[section.id] = el; }}
              className="flex-1 relative z-10"
            >
              <SectionButton section={section} />
            </div>
          ))}

        </div>
      </div>
    </>
  );
};
