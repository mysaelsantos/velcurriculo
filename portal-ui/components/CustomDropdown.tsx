import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, CheckCircle2, Search } from 'lucide-react';

export interface DropdownOption {
    value: string;
    label: string;
    icon?: React.ReactNode;
    dot?: string;
}

interface CustomDropdownProps {
    value: string;
    onChange: (value: string) => void;
    options: DropdownOption[];
    placeholder?: string;
    icon?: React.ReactNode;
    className?: string;
    disabled?: boolean;
    searchable?: boolean;
}

export const CustomDropdown: React.FC<CustomDropdownProps> = ({
    value, onChange, options, placeholder, icon, className = '', disabled = false, searchable = false
}) => {
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState('');
    const triggerRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const searchRef = useRef<HTMLInputElement>(null);
    const selected = options.find(o => o.value === value);
    const [menuPos, setMenuPos] = useState({ top: 0, left: 0, width: 0 });

    // Close on outside click
    useEffect(() => {
        if (!open) return;
        const handler = (e: MouseEvent) => {
            const target = e.target as Node;
            if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
            setOpen(false);
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, [open]);

    // Focus search when opening
    useEffect(() => {
        if (open && searchable) {
            setTimeout(() => searchRef.current?.focus(), 50);
        }
        if (!open) setSearch('');
    }, [open, searchable]);

    // Calculate position when opening
    const handleToggle = () => {
        if (disabled) return;
        if (!open && triggerRef.current) {
            const rect = triggerRef.current.getBoundingClientRect();
            const spaceBelow = window.innerHeight - rect.bottom;
            const menuHeight = Math.min(options.length * 36 + 12 + (searchable ? 44 : 0), 280);
            const openAbove = spaceBelow < menuHeight + 8 && rect.top > menuHeight + 8;
            setMenuPos({
                top: openAbove ? rect.top - menuHeight - 6 : rect.bottom + 6,
                left: rect.left,
                width: rect.width,
            });
        }
        setOpen(prev => !prev);
    };

    const filteredOptions = searchable && search
        ? options.filter(o => o.label.toLowerCase().includes(search.toLowerCase()) || o.value === '')
        : options;

    return (
        <div className={`relative ${className}`}>
            <button
                ref={triggerRef}
                type="button"
                onClick={handleToggle}
                disabled={disabled}
                className={`h-10 w-full flex items-center gap-2 rounded-md border px-3 text-left text-sm font-semibold transition-all
          ${disabled ? 'opacity-60 cursor-not-allowed' : ''}
          ${open
                        ? 'border-primary/40 bg-primary/5 ring-2 ring-ring/25'
                        : 'border-input bg-background hover:border-primary/40'
                    }`}
            >
                {icon && <span className="text-muted-foreground">{icon}</span>}
                {selected?.dot && <div className={`w-2 h-2 rounded-full shrink-0 ${selected.dot}`} />}
                <span className="flex-1 truncate text-foreground">
                    {selected?.label || placeholder || 'Selecionar'}
                </span>
                <ChevronDown size={14} className={`shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>

            {open && (
                <div
                    ref={menuRef}
                    className="fixed z-[9999] flex max-h-[280px] flex-col overflow-hidden rounded-lg border border-border bg-popover py-1.5 text-popover-foreground shadow-lg"
                    style={{ top: `${menuPos.top}px`, left: `${menuPos.left}px`, width: `${menuPos.width}px` }}
                >
                    {searchable && (
                        <div className="border-b border-border px-2 pb-1.5 pt-0.5">
                            <div className="relative">
                                <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                                <input
                                    ref={searchRef}
                                    type="text"
                                    value={search}
                                    onChange={e => setSearch(e.target.value)}
                                    placeholder="Buscar..."
                                    className="h-9 w-full rounded-md border border-input bg-background pl-7 pr-2 text-xs text-foreground outline-none placeholder:text-muted-foreground focus:border-primary/40"
                                />
                            </div>
                        </div>
                    )}
                    <div className="overflow-y-auto custom-scrollbar flex-1">
                        {filteredOptions.length === 0 ? (
                            <div className="px-3 py-3 text-center text-xs text-muted-foreground">
                                Nenhum resultado
                            </div>
                        ) : filteredOptions.map(opt => (
                            <button
                                key={opt.value}
                                onClick={() => { onChange(opt.value); setOpen(false); }}
                                className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs font-semibold transition-colors
                ${opt.value === value
                                        ? 'bg-primary/10 text-primary'
                                        : 'text-foreground hover:bg-muted'
                                    }`}
                            >
                                {opt.dot && <div className={`w-2.5 h-2.5 rounded-full shrink-0 ${opt.dot}`} />}
                                {opt.icon && <span className="shrink-0">{opt.icon}</span>}
                                <span className="flex-1 truncate">{opt.label}</span>
                                {opt.value === value && <CheckCircle2 size={12} className="shrink-0 text-primary" />}
                            </button>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
};
