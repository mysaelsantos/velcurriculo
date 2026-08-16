import React, { useState, useEffect, useRef } from 'react';
import { User, Settings, Moon, Sun, LogOut, ChevronRight, Edit3, Shield, Bell, Palette } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { TeamMember } from '../types';

interface ProfileDropdownProps {
    user: TeamMember | null;
    onToggleTheme: () => void;
    onLogout: () => void;
}

export const ProfileDropdown: React.FC<ProfileDropdownProps> = ({
    user,
    onToggleTheme,
    onLogout
}) => {
    const navigate = useNavigate();
    const dropdownRef = useRef<HTMLDivElement>(null);
    const [isOpen, setIsOpen] = useState(false);
    const isDarkMode = document.documentElement.classList.contains('dark');

    // Close on outside click
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
                setIsOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const getInitials = (name: string) => {
        return name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase();
    };

    const displayName = user?.name?.trim().split(/\s+/)[0] || 'Usuário';

    const handleNavigate = (path: string) => {
        navigate(path);
        setIsOpen(false);
    };

    const menuItems = [
        {
            icon: Edit3,
            label: 'Editar Perfil',
            action: () => handleNavigate('/team'),
            description: 'Alterar suas informações',
        },
        {
            icon: Palette,
            label: isDarkMode ? 'Modo Claro' : 'Modo Escuro',
            action: onToggleTheme,
            description: 'Alterar tema do sistema',
            toggle: true,
        },
        {
            icon: Settings,
            label: 'Configurações',
            action: () => handleNavigate('/settings'),
            description: 'Preferências do sistema',
        },
    ];

    return (
        <div className="relative" ref={dropdownRef}>
            {/* Profile Button */}
            <button
                onClick={() => setIsOpen(!isOpen)}
                className="admin-header-glass flex h-9 w-auto cursor-pointer items-center justify-end gap-2 rounded-full py-0.5 pl-3 pr-0.5 transition-transform active:scale-[0.98]"
                aria-label="Perfil"
            >
                <div className="hidden min-w-[68px] text-right sm:block">
                    <p className="max-w-[112px] truncate text-xs font-semibold leading-4 text-foreground">
                        {displayName}
                    </p>
                    <p className="text-[10px] leading-3 text-muted-foreground">
                        {user?.role || 'Membro'}
                    </p>
                </div>
                <div className="h-8 w-8 overflow-hidden rounded-full border flex items-center justify-center border-border bg-muted
                    ">
                    {user?.image ? (
                        <img src={user.image} className="w-full h-full object-cover" alt="Avatar" />
                    ) : (
                        <span className="text-xs font-bold text-primary">
                            {user ? getInitials(user.name) : 'U'}
                        </span>
                    )}
                </div>
            </button>

            {/* Dropdown */}
            {isOpen && (
                <div className="absolute right-0 top-full mt-2 w-72 bg-card border-border border rounded-xl shadow-xl z-50 animate-in fade-in slide-in-from-top-2 duration-200 overflow-hidden">
                    {/* User Info Header */}
                    <div className="p-4 bg-muted/50">
                        <div className="flex items-center gap-3">
                            <div className="w-12 h-12 rounded-full border-2 overflow-hidden flex items-center justify-center border-primary/30 bg-card
                                ">
                                {user?.image ? (
                                    <img src={user.image} className="w-full h-full object-cover" alt="Avatar" />
                                ) : (
                                    <span className="text-lg font-bold text-primary">
                                        {user ? getInitials(user.name) : 'U'}
                                    </span>
                                )}
                            </div>
                            <div className="flex-1 min-w-0">
                                <p className="font-bold truncate text-foreground">
                                    {user?.name || 'Usuário'}
                                </p>
                                <p className="text-xs truncate text-muted-foreground">
                                    {user?.email || 'email@exemplo.com'}
                                </p>
                                <span className="inline-block mt-1 px-2 py-0.5 text-[10px] font-bold rounded-full bg-primary/15 text-primary
                                    ">
                                    {user?.role || 'Membro'}
                                </span>
                            </div>
                        </div>
                    </div>

                    {/* Menu Items */}
                    <div className="p-2">
                        {menuItems.map((item, index) => (
                            <button
                                key={index}
                                onClick={item.action}
                                className="w-full flex items-center gap-3 p-3 rounded-lg transition-colors hover:bg-muted text-muted-foreground hover:text-foreground"
                            >
                                <div className="p-2 rounded-lg bg-muted">
                                    <item.icon size={16} />
                                </div>
                                <div className="flex-1 text-left">
                                    <p className="text-sm font-medium">{item.label}</p>
                                    <p className="text-xs text-muted-foreground">
                                        {item.description}
                                    </p>
                                </div>
                                {item.toggle ? (
                                    <div className={`w-8 h-5 rounded-full flex items-center px-0.5 transition-colors ${isDarkMode ? 'bg-primary justify-end' : 'bg-muted-foreground/30 justify-start'
                                        }`}>
                                        <div className="w-4 h-4 rounded-full bg-white shadow" />
                                    </div>
                                ) : (
                                    <ChevronRight size={16} className="text-muted-foreground" />
                                )}
                            </button>
                        ))}
                    </div>

                    {/* Logout Button */}
                    <div className="p-2 border-t border-border">
                        <button
                            onClick={() => { onLogout(); setIsOpen(false); }}
                            className="w-full flex items-center gap-3 p-3 rounded-lg transition-colors hover:bg-red-500/10 text-red-500"
                        >
                            <div className="p-2 rounded-lg bg-red-500/10">
                                <LogOut size={16} />
                            </div>
                            <div className="flex-1 text-left">
                                <p className="text-sm font-medium">Sair</p>
                                <p className="text-xs text-red-400/70">
                                    Encerrar sessão
                                </p>
                            </div>
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
};
