import React, { useState, useEffect } from 'react';
import { Building2, ChevronDown, Globe, Check, MapPin } from 'lucide-react';
import { useSelectedUnit } from '../context/UnitContext';

interface UnitSelectorProps {}

const STATUS_DOT: Record<string, string> = {
    active: 'bg-emerald-500',
    inactive: 'bg-red-500',
    opening: 'bg-blue-500',
};

export const UnitSelector: React.FC<UnitSelectorProps> = () => {
    const { selectedUnitId, setSelectedUnitId, units } = useSelectedUnit();
    const [open, setOpen] = useState(false);
    const [transitioning, setTransitioning] = useState(false);

    // Close dropdown on outside click
    useEffect(() => {
        if (!open) return;
        const handler = () => setOpen(false);
        document.addEventListener('click', handler);
        return () => document.removeEventListener('click', handler);
    }, [open]);

    // No units → don't render
    if (units.length === 0) return null;

    const handleSelect = (id: string) => {
        if (id === selectedUnitId) return;
        setTransitioning(true);
        setSelectedUnitId(id);
        setOpen(false);
        setTimeout(() => setTransitioning(false), 300);
    };

    const selectedLabel = selectedUnitId === 'all'
        ? 'Todas'
        : (units.find(u => u.id === selectedUnitId)?.tradeName || units.find(u => u.id === selectedUnitId)?.name || 'Unidade');

    return (
        <div className="relative" onClick={e => e.stopPropagation()}>
            {/* Shimmer overlay */}
            {transitioning && (
                <div className="absolute inset-0 z-10 overflow-hidden rounded-full">
                    <div className="absolute inset-0 bg-muted animate-pulse rounded-full" />
                </div>
            )}

            {/* Trigger */}
            <button
                onClick={() => setOpen(!open)}
                className={`admin-header-glass flex h-9 min-w-[132px] max-w-[170px] items-center gap-2 rounded-full px-3 text-xs font-bold transition-all sm:min-w-[164px] sm:max-w-[260px] ${open ? 'admin-header-glass-active' : ''}`}
                aria-haspopup="listbox"
                aria-expanded={open}
                aria-label={`Selecionar unidade. Atual: ${selectedLabel}`}
            >
                {selectedUnitId === 'all' ? (
                    <Globe size={14} className="text-foreground" />
                ) : (
                    <Building2 size={14} className="text-foreground" />
                )}
                {selectedUnitId !== 'all' && (
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${STATUS_DOT[units.find(u => u.id === selectedUnitId)?.status || ''] || 'bg-slate-400'}`} />
                )}
                <span className="min-w-0 flex-1 truncate text-left">{selectedLabel}</span>
                <ChevronDown size={13} className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>

            {/* Dropdown */}
            {open && (
                <div className="admin-popover absolute right-0 top-full z-50 mt-2 min-w-[280px] overflow-hidden py-1.5" role="listbox" aria-label="Unidades">
                    {/* "Todas" option */}
                    <button
                        onClick={() => handleSelect('all')}
                        className={`flex w-full items-center gap-3 px-3.5 py-2.5 text-xs transition-colors ${selectedUnitId === 'all'
                            ? 'bg-primary/10 text-foreground font-bold'
                            : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                            }`}
                        role="option"
                        aria-selected={selectedUnitId === 'all'}
                    >
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                            <Globe size={14} />
                        </span>
                        <span className="flex-1 text-left">Todas as Unidades</span>
                        {selectedUnitId === 'all' && <Check size={14} className="text-foreground" />}
                    </button>

                    <div className="my-1 h-px bg-border" />

                    {/* Unit options */}
                    {units.filter(u => u.status !== 'inactive').map(u => (
                        <button
                            key={u.id}
                            onClick={() => handleSelect(u.id)}
                            className={`flex w-full items-center gap-3 px-3.5 py-2.5 text-xs transition-colors ${selectedUnitId === u.id
                                ? 'bg-primary/10 text-foreground font-bold'
                                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                                }`}
                            role="option"
                            aria-selected={selectedUnitId === u.id}
                        >
                            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${STATUS_DOT[u.status] || 'bg-slate-400'}`} />
                            <span className="min-w-0 flex-1 text-left">
                                <span className="block truncate font-bold">{u.tradeName || u.name}</span>
                                {u.city && (
                                    <span className="mt-0.5 flex items-center gap-1 truncate text-[10px] font-medium text-muted-foreground">
                                        <MapPin size={10} />
                                        {u.city}
                                    </span>
                                )}
                            </span>
                            {selectedUnitId === u.id && <Check size={14} className="shrink-0 text-foreground" />}
                        </button>
                    ))}

                    {/* Inactive units (collapsed) */}
                    {units.filter(u => u.status === 'inactive').length > 0 && (
                        <>
                            <div className="my-1 h-px bg-border" />
                            <div className="px-3 py-1 text-[9px] uppercase font-bold tracking-wider text-muted-foreground">Inativas</div>
                            {units.filter(u => u.status === 'inactive').map(u => (
                                <button
                                    key={u.id}
                                    onClick={() => handleSelect(u.id)}
                                    className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-xs opacity-60 text-muted-foreground hover:bg-muted"
                                    role="option"
                                    aria-selected={selectedUnitId === u.id}
                                >
                                    <span className="h-2 w-2 rounded-full bg-red-500" />
                                    <span className="flex-1 text-left truncate">{u.tradeName || u.name}</span>
                                </button>
                            ))}
                        </>
                    )}
                </div>
            )}
        </div>
    );
};
