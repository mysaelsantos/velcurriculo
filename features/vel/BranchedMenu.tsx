import React, { useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import './BranchedMenu.css';
import { fitOpenSections } from './branchedMenuFit';

export type BranchedMenuItem = { value: string; label: string; trailing?: ReactNode };
export type BranchedMenuSection = { label: string; children: BranchedMenuItem[] };

/** Linhas e animações do BranchedMenu (React Bits), com seleção controlada pelo fluxo Vel. */
export default function BranchedMenu({ items, open, active, onSelect, onToggle, onOpenChange }: {
  items: BranchedMenuSection[];
  open: number[];
  active?: string;
  onSelect(value: string): void;
  onToggle(index: number): void;
  onOpenChange(open: number[]): void;
}) {
  const id = useId();
  const navRef = useRef<HTMLElement>(null);
  const heads = useRef<(HTMLButtonElement | null)[]>([]);
  const markerRef = useRef<HTMLSpanElement>(null);
  const [rowHeight, setRowHeight] = useState(44);
  const activeSection = items.findIndex(section => section.children.some(item => item.value === active));
  const markerShown = activeSection >= 0 && open.includes(activeSection);

  useLayoutEffect(() => {
    const nav = navRef.current;
    const container = nav?.parentElement;
    if (!nav || !container) return;
    const fit = () => {
      const available = container.clientHeight;
      if (!available) return; // A conta oculta o editor; mantém os grupos ao voltar.
      const collapsedHeight = heads.current.reduce((total, head) => {
        if (!head) return total;
        const section = head.parentElement;
        return total + head.offsetHeight + (section ? parseFloat(getComputedStyle(section).marginBottom) || 0 : 0);
      }, 0);
      const maxRows = Math.max(1, ...items.map(section => section.children.length));
      // Até o maior grupo cabe sozinho em telas baixas; as pílulas continuam legíveis.
      const fittedRow = Math.min(44, Math.max(26, Math.floor((available - collapsedHeight - 12) / maxRows)));
      setRowHeight(previous => previous === fittedRow ? previous : fittedRow);
      const bodyHeights = items.map(section => 12 + section.children.length * fittedRow);
      const fitted = fitOpenSections(open, bodyHeights, available - collapsedHeight);
      if (fitted.length !== open.length) onOpenChange(fitted);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(container);
    observer.observe(nav);
    return () => observer.disconnect();
  }, [items, open, onOpenChange]);

  useLayoutEffect(() => {
    const place = (glide: boolean) => {
      const marker = markerRef.current;
      const head = heads.current[activeSection];
      if (!marker) return;
      if (!glide) marker.style.transition = 'none';
      if (markerShown && head) marker.style.top = `${head.offsetTop + (head.offsetHeight - 20) / 2}px`;
      marker.toggleAttribute('data-on', Boolean(markerShown && head));
      if (!glide) {
        void marker.offsetHeight;
        marker.style.transition = '';
      }
    };
    place(true);
    const observer = new ResizeObserver(() => place(false));
    if (navRef.current) observer.observe(navRef.current);
    return () => observer.disconnect();
  }, [activeSection, markerShown, items, rowHeight]);

  // A ponta redonda precisa ficar dentro da área recortada durante a abertura.
  const pad = 6, trunk = 14, indent = 34, radius = 10, startY = 3;
  const rowY = (index: number) => pad + index * rowHeight + rowHeight / 2;
  const branch = (index: number) => `M ${trunk} ${rowY(index) - radius} A ${radius} ${radius} 0 0 0 ${trunk + radius} ${rowY(index)} H ${indent - 8}`;
  const reach = (index: number) => `M ${trunk} ${startY} V ${rowY(index) - radius} A ${radius} ${radius} 0 0 0 ${trunk + radius} ${rowY(index)} H ${indent - 8}`;
  const length = (index: number) => rowY(index) - radius - startY + Math.PI * radius / 2 + indent - 8 - trunk - radius;

  return (
    <nav ref={navRef} className="vel-branched-menu" aria-label="Editar etapas" style={{ '--bm-row': `${rowHeight}px`, '--bm-indent': `${indent}px` } as CSSProperties}>
      <span ref={markerRef} className="vel-branched-menu__marker" aria-hidden="true" />
      {items.map((section, index) => {
        const expanded = open.includes(index);
        const bodyHeight = pad * 2 + section.children.length * rowHeight;
        return (
          <div key={section.label} className="vel-branched-menu__section" data-open={expanded}>
            <button
              ref={element => { heads.current[index] = element; }}
              type="button"
              className="vel-branched-menu__head"
              aria-expanded={expanded}
              aria-controls={`${id}-${index}`}
              onClick={() => onToggle(index)}
            >{section.label}</button>
            <div id={`${id}-${index}`} className="vel-branched-menu__body" aria-hidden={!expanded} {...(!expanded ? { inert: '' } : {})}>
              <div className="vel-branched-menu__fold">
                <div className="vel-branched-menu__tree" style={{ height: bodyHeight }}>
                  <svg className="vel-branched-menu__lines" width={indent} height={bodyHeight} aria-hidden="true">
                    {section.children.length > 0 && <path className="vel-branched-menu__base" d={`M ${trunk} ${startY} V ${rowY(section.children.length - 1) - radius}`} />}
                    {section.children.map((item, childIndex) => <path key={item.value} className="vel-branched-menu__base" d={branch(childIndex)} />)}
                    {section.children.map((item, childIndex) => (
                      <path key={item.value} className="vel-branched-menu__reach" data-active={item.value === active} d={reach(childIndex)} style={{ strokeDasharray: length(childIndex), strokeDashoffset: item.value === active ? 0 : length(childIndex) }} />
                    ))}
                  </svg>
                  {section.children.map(item => (
                    <button key={item.value} type="button" className="vel-branched-menu__item" aria-current={item.value === active ? 'step' : undefined} data-active={item.value === active} tabIndex={expanded ? 0 : -1} onClick={() => onSelect(item.value)}>
                      <span className="vel-branched-menu__label">{item.label}</span>
                      {item.trailing && <span className="vel-branched-menu__actions">{item.trailing}</span>}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </nav>
  );
}
