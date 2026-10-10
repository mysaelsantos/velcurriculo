import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import type { LucideIcon } from 'lucide-react';
import './bottom-nav-bar.css';

export type BottomNavItem<Id extends string> = {
  id: Id;
  label: string;
  icon: LucideIcon;
  href: string;
  labelWidth: number;
};
type BottomNavBarProps<Id extends string> = {
  items: readonly BottomNavItem<Id>[];
  activeId: Id;
  onNavigate: (id: Id) => void;
  className?: string;
  ariaLabel?: string;
};

/** Animated icon navigation from the supplied reference, controlled by the actual route. */
export function BottomNavBar<Id extends string>({ items, activeId, onNavigate, className = '', ariaLabel = 'Navegação' }: BottomNavBarProps<Id>) {
  const reducedMotion = useReducedMotion();
  return <motion.nav
    initial={reducedMotion ? false : { scale: .9, opacity: 0 }}
    animate={{ scale: 1, opacity: 1 }}
    transition={reducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 300, damping: 26 }}
    aria-label={ariaLabel}
    className={`vel-bottom-nav ${className}`}
  >
    {items.map(item => {
      const Icon = item.icon;
      const active = item.id === activeId;
      return <motion.a
        key={item.id}
        href={item.href}
        className="vel-bottom-nav-item"
        whileTap={reducedMotion ? undefined : { scale: .97 }}
        aria-label={item.label}
        aria-current={active ? 'page' : undefined}
        onClick={event => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.defaultPrevented) return;
          event.preventDefault();
          onNavigate(item.id);
        }}
      >
        <Icon size={22} strokeWidth={2} aria-hidden="true" />
        <motion.span
          className="vel-bottom-nav-label"
          initial={false}
          animate={{ width: active ? item.labelWidth : 0, opacity: active ? 1 : 0, marginLeft: active ? 6 : 0 }}
          transition={reducedMotion ? { duration: 0 } : {
            width: { type: 'spring', stiffness: 350, damping: 32 },
            opacity: { duration: .19 },
            marginLeft: { duration: .19 },
          }}
          aria-hidden="true"
        ><span>{item.label}</span></motion.span>
      </motion.a>;
    })}
  </motion.nav>;
}
export default BottomNavBar;
