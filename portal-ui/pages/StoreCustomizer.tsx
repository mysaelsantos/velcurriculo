import React, { useState, useCallback, useRef, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  useStoreCustomization,
  uploadStoreAsset,
  suggestPalette,
} from "../hooks/useStoreCustomization";

import { Input } from "../components/ui/Input";
import { Label } from "../components/ui/Label";
import { Textarea } from "../components/ui/Textarea";
import { Button } from "../components/ui/Button";
import { Switch } from "../components/ui/Switch";
import { Separator } from "../components/ui/Separator";
import { Select } from "../components/ui/Select";
import { Modal } from "../components/ui/Modal";
import { CustomDropdown } from "../components/CustomDropdown";
import { ResponsivePhonePreview, RESPONSIVE_PHONE_IFRAME_STYLE } from "../components/ResponsivePhonePreview";
import { buildHashAppUrl, copyTextToClipboard } from "../lib/appLinks";

import {
  ChecklistItem,
  CustomizerControlDefinition,
  FeatureToggleCard,
  ImpactBadges,
  PresetAction,
  PresetPicker,
  SeoPreview,
  SharePreview,
  SmartChecklist,
} from "../components/customizer/PracticalControls";
import { useToast } from "../components/Toast";
import {
  ArrowLeft,
  Save,
  Loader2,
  Upload,
  X,
  Eye,
  EyeOff,
  Sparkles,
  Palette,
  Image as ImageIcon,
  Type,
  MapPin,
  Star,
  Megaphone,
  Monitor,
  Navigation,
  Settings,
  Smartphone,
  ChevronRight,
  ChevronDown,
  GripVertical,
  Info,
  Bell,
  ToggleRight,
  Check,
  Copy,
  Trash2,
  Plus,
  Lock,
  Package,
  ShoppingBag,
  Calendar,
  Gift,
  Download,
  RefreshCw,
  Send,
  Instagram,
  AlertTriangle,
} from "lucide-react";

const DEFAULT_APP_DISPLAY_NAME = import.meta.env.VITE_APP_DISPLAY_NAME || "Vel Currículo";
const DEFAULT_APP_SHORT_NAME = import.meta.env.VITE_APP_SHORT_NAME || "Vel";

// ============================================================
// TYPES
// ============================================================

type SidebarView =
  | { level: "overview" }
  | { level: "sections" }
  | { level: "edit"; sectionKey: string }
  | { level: "theme-menu" }
  | { level: "theme-edit"; themeKey: string };

interface CategoryDef {
  key: string;
  label: string;
  icon: React.ElementType;
  items: { key: string; label: string; icon: React.ElementType; panelType: "section" | "theme" }[];
}

interface SectionDef {
  key: string;
  label: string;
  icon: React.ElementType;
  fixed?: "top" | "bottom";
  duplicable?: boolean;
}

// ============================================================
// Field Service SECTIONS
// ============================================================

const SECTIONS: SectionDef[] = [{ key: "loading", label: "Tela de Carregamento", icon: Loader2, fixed: "top" },
{ key: "hero", label: "Banner Principal", icon: ImageIcon, duplicable: true },
{ key: "navbar", label: "Barra de Navegação", icon: Navigation, fixed: "bottom" },
{ key: "footer", label: "Rodapé", icon: Type, fixed: "bottom" },
{ key: "pwa", label: "PWA / App", icon: Download, fixed: "bottom" },
{ key: "announcement", label: "Banner de Anúncios", icon: Bell, fixed: "bottom" }];

const FIXED_TOP = SECTIONS.filter((s) => s.fixed === "top");
const FIXED_BOTTOM = SECTIONS.filter((s) => s.fixed === "bottom");
const DEFAULT_REORDERABLE_KEYS = SECTIONS.filter((s) => !s.fixed).map((s) => s.key);
const DUPLICABLE_SECTIONS = SECTIONS.filter((s) => s.duplicable);

const SECTIONS_BY_KEY_LENGTH = [...SECTIONS].sort((a, b) => b.key.length - a.key.length);

function getBaseKey(key: string): string {
  for (const s of SECTIONS_BY_KEY_LENGTH) {
    if (key === s.key || key.startsWith(s.key + "_")) {
      if (key === s.key) return s.key;
      const rest = key.slice(s.key.length + 1);
      if (/^\d+$/.test(rest)) return s.key;
    }
  }
  return key;
}

function getSectionDef(key: string): SectionDef | undefined {
  const base = getBaseKey(key);
  const def = SECTIONS.find((s) => s.key === base);
  if (!def) return undefined;
  if (key === base) return def;
  const suffix = key.replace(base + "_", "#");
  return { ...def, key, label: `${def.label} ${suffix}` };
}

const THEME_ITEMS = [
  { key: "colors", label: "Cores", icon: Palette },
  { key: "typography", label: "Tipografia", icon: Type },
  { key: "buttons", label: "Visual e Botões", icon: ShoppingBag },
];

const CUSTOMIZER_TABS = [
  ...THEME_ITEMS.map((item) => ({ ...item, panelType: "theme" as const })),
  ...FIXED_TOP.map((item) => ({ ...item, panelType: "section" as const })),
  ...DEFAULT_REORDERABLE_KEYS
    .map((key) => getSectionDef(key))
    .filter((item): item is SectionDef => Boolean(item))
    .map((item) => ({ ...item, panelType: "section" as const })),
  ...FIXED_BOTTOM.map((item) => ({ ...item, panelType: "section" as const })),
];

const CATEGORIES: CategoryDef[] = [{
    key: "appearance", label: "Aparência", icon: Palette,
    items: [{ key: "colors", label: "Cores", icon: Palette, panelType: "theme" },
{ key: "typography", label: "Tipografia", icon: Type, panelType: "theme" },
{ key: "buttons", label: "Visual e Botões", icon: ShoppingBag, panelType: "theme" }],
  },
{
    key: "content", label: "Conteúdo", icon: ImageIcon,
    items: [{ key: "hero", label: "Banner Principal", icon: ImageIcon, panelType: "section" },
{ key: "loading", label: "Tela de Loading", icon: Loader2, panelType: "section" }],
  },
{
    key: "navigation", label: "Navegação", icon: Navigation,
    items: [{ key: "navbar", label: "Barra de Navegação", icon: Navigation, panelType: "section" },
{ key: "footer", label: "Rodapé", icon: MapPin, panelType: "section" }],
  },
{
    key: "marketing", label: "Marketing", icon: Megaphone,
    items: [{ key: "announcement", label: "Banner de Anúncios", icon: Bell, panelType: "section" }],
  },
{
    key: "advanced", label: "Avançado", icon: Settings,
    items: [{ key: "pwa", label: "PWA / App da Loja", icon: Download, panelType: "section" }],
  }];

const CLIENT_CONTROL_MAP: CustomizerControlDefinition[] = [
    {key:'hero.title',label:'Título principal',category:'hero',description:'Título da abertura do portal.',impact:['portal'],status:'connected'},
    {key:'navbar.show_labels',label:'Nomes das abas',category:'navbar',description:'Exibe os nomes na navegação.',impact:['navegação'],status:'connected'},
    {key:'pwa.install_prompt_enabled',label:'Instalar app',category:'pwa',description:'Permite instalar o portal pelo navegador.',impact:['PWA'],status:'connected'}
  ];

const CLIENT_PRESETS: PresetAction[] = [
    {id:'professional',label:'Painel profissional',description:'Uma apresentação direta para o Vel.',values:{'hero.title':'Seu painel profissional','hero.subtitle':'Currículos, site e oportunidades em um só lugar.','navbar.show_labels':'true'}},
    {id:'minimal',label:'Apresentação simples',description:'Uma abertura curta e objetiva.',values:{'hero.title':'Seu próximo passo','hero.subtitle':'Prepare seu currículo e encontre oportunidades.','navbar.show_labels':'true'}}
  ];


// ============================================================
// CSS NAMED COLORS
// ============================================================
const CSS_NAMED_COLORS: Record<string, string> = {
  black: "#000000", white: "#ffffff", red: "#ff0000", green: "#008000", blue: "#0000ff",
  orange: "#ffa500", yellow: "#ffff00", purple: "#800080", pink: "#ffc0cb", brown: "#a52a2a",
  gray: "#808080", grey: "#808080", gold: "#ffd700", silver: "#c0c0c0", navy: "#000080",
  coral: "#ff7f50", salmon: "#fa8072", tomato: "#ff6347", crimson: "#dc143c", maroon: "#800000",
  olive: "#808000", teal: "#008080", cyan: "#00ffff", lime: "#00ff00",
  indigo: "#4b0082", violet: "#ee82ee", magenta: "#ff00ff", beige: "#f5f5dc",
  lavender: "#e6e6fa", turquoise: "#40e0d0",
  preto: "#000000", branco: "#ffffff", vermelho: "#ff0000", verde: "#008000", azul: "#0000ff",
  laranja: "#ffa500", amarelo: "#ffff00", roxo: "#800080", rosa: "#ffc0cb", marrom: "#a52a2a",
  cinza: "#808080", dourado: "#ffd700", prata: "#c0c0c0", creme: "#fffdd0",
};

// ============================================================
// CURATED PALETTES
// ============================================================
const CURATED_PALETTES: { name: string; colors: { hex: string; name: string }[] }[] = [
  {
    name: "Tattoo",
    colors: [
      { hex: "#1A1A2E", name: "Midnight" }, { hex: "#16213E", name: "Navy" },
      { hex: "#C5A880", name: "Ouro Antigo" }, { hex: "#B8860B", name: "Dourado" },
      { hex: "#2C2C2C", name: "Carvão" }, { hex: "#8B4513", name: "Couro" },
      { hex: "#D4AF37", name: "Gold" }, { hex: "#F5F0E8", name: "Marfim" },
      { hex: "#00BF62", name: "Verde VINNX" }, { hex: "#FFFFFF", name: "Branco" },
    ],
  },
  {
    name: "Moderno",
    colors: [
      { hex: "#F97316", name: "Tangerina" }, { hex: "#EF4444", name: "Vermelho" },
      { hex: "#3B82F6", name: "Azul" }, { hex: "#10B981", name: "Verde" },
      { hex: "#8B5CF6", name: "Roxo" }, { hex: "#EC4899", name: "Rosa" },
      { hex: "#06B6D4", name: "Ciano" }, { hex: "#1F2937", name: "Cinza Lead" },
      { hex: "#F59E0B", name: "Amarelo" }, { hex: "#FFFFFF", name: "Branco" },
    ],
  },
  {
    name: "Clássico",
    colors: [
      { hex: "#0F3460", name: "Safira" }, { hex: "#E94560", name: "Ruby" },
      { hex: "#533483", name: "Ametista" }, { hex: "#A3B18A", name: "Sage" },
      { hex: "#588157", name: "Floresta" }, { hex: "#DAD7CD", name: "Areia" },
      { hex: "#B7B7A4", name: "Pedra" }, { hex: "#C99383", name: "Argila" },
      { hex: "#6B705C", name: "Musgo" }, { hex: "#F2E9E4", name: "Algodão" },
    ],
  },
  {
    name: "Neutro",
    colors: [
      { hex: "#FAFAFA", name: "Quase Branco" }, { hex: "#F5F5F5", name: "Cinza Claro" },
      { hex: "#E5E5E5", name: "Prata" }, { hex: "#D4D4D4", name: "Cinza Médio" },
      { hex: "#A3A3A3", name: "Cinza" }, { hex: "#737373", name: "Grafite" },
      { hex: "#525252", name: "Chumbo" }, { hex: "#404040", name: "Escuro" },
      { hex: "#262626", name: "Quase Preto" }, { hex: "#171717", name: "Noite" },
    ],
  },
];

// ============================================================
// REUSABLE FIELD COMPONENTS
// ============================================================

function ColorField({
  label, value, onChange, onSuggest, allSettings,
}: {
  label: string; value: string; onChange: (v: string) => void;
  onSuggest?: () => void; allSettings?: Record<string, string>;
}) {
  const [open, setOpen] = useState(false);
  const [nameSearch, setNameSearch] = useState("");
  const [paletteTab, setPaletteTab] = useState(0);
  const popRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [popPos, setPopPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  useEffect(() => {
    if (!open) return;
    function handleClick(e: MouseEvent) {
      if (popRef.current && !popRef.current.contains(e.target as Node) && triggerRef.current && !triggerRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open]);

  const documentColors = (() => {
    if (!allSettings) return [];
    const hexSet = new Set<string>();
    for (const v of Object.values(allSettings)) {
      if (v && /^#[0-9a-fA-F]{6}$/.test(v)) hexSet.add(v.toUpperCase());
    }
    return [...hexSet].slice(0, 12);
  })();

  const handleNameSearch = () => {
    const key = nameSearch.trim().toLowerCase();
    if (CSS_NAMED_COLORS[key]) {
      onChange(CSS_NAMED_COLORS[key]);
      setNameSearch("");
    }
  };

  return (
    <div className="relative px-4 py-3" ref={popRef}>
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-4">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        <div className="flex items-center gap-2 justify-start sm:justify-end">
          <Input
            value={value || ""} onChange={(e) => onChange(e.target.value)}
            placeholder="#000000" className="h-8 w-28 rounded-md border-input bg-transparent text-right font-mono text-[11px] focus-visible:ring-1 focus-visible:ring-ring"
          />
          <button
            ref={triggerRef}
            onClick={() => {
              if (!open && triggerRef.current) {
                const rect = triggerRef.current.getBoundingClientRect();
                const popW = 300;
                let left = rect.right - popW;
                if (left < 8) left = 8;
                let top = rect.bottom + 8;
                if (top + 420 > window.innerHeight) top = rect.top - 420 - 8;
                setPopPos({ top, left });
              }
              setOpen(!open);
            }}
            className="h-9 w-9 shrink-0 cursor-pointer rounded-md border border-border transition-all hover:ring-2 hover:ring-primary/30"
            style={{ backgroundColor: value || "#000000" }}
            title="Abrir seletor de cores"
          />
          {onSuggest && (
            <button onClick={onSuggest} className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-primary" title="Sugerir paleta">
              <Sparkles className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {open && (
        <div ref={popRef} className="fixed z-[9999] w-[300px] bg-[#1a1a1a] border border-white/[0.08] rounded-lg shadow-2xl p-4 space-y-3" style={{ top: popPos.top, left: popPos.left, animation: 'fadeZoomIn 150ms ease-out' }}>
          <input
            type="color" value={value || "#000000"} onChange={(e) => onChange(e.target.value)}
            className="w-full h-[140px] rounded-lg border border-border cursor-pointer bg-transparent p-0 block"
          />
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full shrink-0 border-2 border-border" style={{ backgroundColor: value || "#000000" }} />
            <Input value={value || ""} onChange={(e) => onChange(e.target.value)} placeholder="#000000" className="h-8 font-mono text-xs flex-1" />
            <button
              onClick={async () => {
                try {
                  if ("EyeDropper" in window) {
                    const dropper = new (window as any).EyeDropper();
                    const result = await dropper.open();
                    onChange(result.sRGBHex);
                  }
                } catch { /* user cancelled */ }
              }}
              className="w-8 h-8 rounded-lg border border-border bg-muted/50 flex items-center justify-center shrink-0 hover:bg-muted transition-colors cursor-pointer"
              title="Conta-gotas"
            >
              <svg viewBox="0 0 24 24" className="w-4 h-4 text-muted-foreground" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M2 22l1-1h3l9-9" />
                <path d="M3 21v-3l9-9" />
                <path d="M14.5 5.5l4-4a1.4 1.4 0 0 1 2 0l2 2a1.4 1.4 0 0 1 0 2l-4 4" />
                <path d="M12 8l4 4" />
              </svg>
            </button>
          </div>

          {documentColors.length > 0 && (
            <div>
              <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-1.5">Cores no documento</p>
              <div className="flex flex-wrap gap-2">
                {documentColors.map((hex) => (
                  <button key={hex} onClick={() => onChange(hex.toLowerCase())}
                    className={`w-7 h-7 rounded-full border-2 transition-all hover:scale-110 ${value?.toUpperCase() === hex ? "border-orange-400 ring-2 ring-orange-400/30" : "border-border/50"}`}
                    style={{ backgroundColor: hex }} title={hex}
                  />
                ))}
              </div>
            </div>
          )}

          <div>
            <div className="flex gap-0.5 mb-2 overflow-x-auto" style={{ scrollbarWidth: 'none' }}>
              {CURATED_PALETTES.map((p, i) => (
                <button key={p.name} onClick={() => setPaletteTab(i)}
                  className={`px-2 py-1 rounded-md text-[10px] font-medium whitespace-nowrap transition-colors ${paletteTab === i ? "bg-orange-500/20 text-orange-400" : "text-muted-foreground hover:text-foreground hover:bg-muted/50"}`}
                >{p.name}</button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2 justify-start">
              {CURATED_PALETTES[paletteTab].colors.map((c) => (
                <button key={c.hex + c.name} onClick={() => onChange(c.hex)} className="group flex flex-col items-center gap-0.5" title={`${c.name} (${c.hex})`}>
                  <div className={`w-8 h-8 rounded-full border-2 transition-all group-hover:scale-110 ${value?.toUpperCase() === c.hex.toUpperCase() ? "border-orange-400 ring-2 ring-orange-400/30" : "border-border/30"}`} style={{ backgroundColor: c.hex }} />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ImageUploadField({
  label, value, onChange, path,
}: {
  label: string; value: string; onChange: (url: string) => void; path: string;
}) {
  const [uploading, setUploading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  const handleUpload = async (file: File) => {
    setUploading(true);
    try {
      const url = await uploadStoreAsset(file, path);
      onChange(url);
      toast.success("Sucesso", "Imagem enviada");
    } catch (err: any) {
      toast.error("Erro", err.message);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="px-4 py-3">
      <Label className="mb-2 block text-xs font-medium text-muted-foreground">{label}</Label>
      <div className="flex items-start gap-3">
        {value ? (
          <div className="relative w-16 h-16 rounded-lg border border-border overflow-hidden bg-muted flex-shrink-0">
            <img src={value} alt="" className="w-full h-full object-contain" />
            <button onClick={() => onChange("")}
              className="absolute top-0.5 right-0.5 w-4 h-4 bg-black/60 rounded-full flex items-center justify-center hover:bg-black/80"
            ><X className="w-2.5 h-2.5 text-white" /></button>
          </div>
        ) : (
          <div onClick={() => inputRef.current?.click()}
            className="w-16 h-16 rounded-lg border-2 border-dashed border-border hover:border-orange-500/50 flex items-center justify-center cursor-pointer transition-colors bg-muted/30 flex-shrink-0"
          >
            {uploading ? <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" /> : <Upload className="w-4 h-4 text-muted-foreground" />}
          </div>
        )}
        <Input value={value || ""} onChange={(e) => onChange(e.target.value)} placeholder="URL ou clique para upload" className="h-9 flex-1 rounded-md border-input bg-transparent text-sm focus-visible:ring-1 focus-visible:ring-ring" />
        <input ref={inputRef} type="file" accept="image/*" className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) handleUpload(f); }}
        />
      </div>
    </div>
  );
}

function VideoUploadField({
  label, value, onChange, path,
}: {
  label: string; value: string; onChange: (url: string) => void; path: string;
}) {
  const [uploading, setUploading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  const handleUpload = async (file: File) => {
    setUploading(true);
    try {
      const url = await uploadStoreAsset(file, path);
      onChange(url);
      toast.success("Sucesso", "Vídeo enviado");
    } catch (err: any) {
      toast.error("Erro", err.message);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="px-4 py-3">
      <Label className="mb-2 block text-xs font-medium text-muted-foreground">{label}</Label>
      <div className="flex items-start gap-3">
        {value ? (
          <div className="relative w-24 h-16 rounded-lg border border-border overflow-hidden bg-black flex-shrink-0">
            <video src={value} className="w-full h-full object-cover" muted playsInline autoPlay loop />
            <button onClick={() => onChange("")}
              className="absolute top-0.5 right-0.5 w-4 h-4 bg-black/60 rounded-full flex items-center justify-center hover:bg-black/80"
            ><X className="w-2.5 h-2.5 text-white" /></button>
          </div>
        ) : (
          <div onClick={() => inputRef.current?.click()}
            className="w-24 h-16 rounded-lg border-2 border-dashed border-border hover:border-orange-500/50 flex items-center justify-center cursor-pointer transition-colors bg-muted/30 flex-shrink-0"
          >
            {uploading ? <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" /> : <Upload className="w-4 h-4 text-muted-foreground" />}
          </div>
        )}
        <Input value={value || ""} onChange={(e) => onChange(e.target.value)} placeholder="URL do vídeo ou clique para upload" className="h-9 flex-1 rounded-md border-input bg-transparent text-sm focus-visible:ring-1 focus-visible:ring-ring" />
        <input ref={inputRef} type="file" accept="video/mp4,video/webm" className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) handleUpload(f); }}
        />
      </div>
    </div>
  );
}

function TextField({
  label, value, onChange, placeholder, multiline, type,
}: {
  label: string; value: string; onChange: (v: string) => void;
  placeholder?: string; multiline?: boolean; type?: string;
}) {
  return (
    <div className="px-4 py-3">
      <Label className="mb-1.5 block text-xs font-medium text-muted-foreground">{label}</Label>
      {multiline ? (
        <Textarea value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} rows={3} className="rounded-md border-input bg-transparent text-sm focus-visible:ring-1 focus-visible:ring-ring" />
      ) : (
        <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="h-9 rounded-md border-input bg-transparent text-sm focus-visible:ring-1 focus-visible:ring-ring" type={type} />
      )}
    </div>
  );
}

function SectionHeader({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div className="px-5 py-4 border-b border-border bg-card sticky top-0 z-10">
      <button onClick={onBack} className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors mb-1">
        <ArrowLeft className="w-4 h-4" /> Voltar
      </button>
      <h3 className="font-semibold text-base">{title}</h3>
    </div>
  );
}

function CollapsibleGroup({ title, defaultOpen = false, children }: { title: string; defaultOpen?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-muted/20">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center justify-between px-4 py-3 text-left transition-colors hover:bg-muted/30">
        <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{title}</span>
        <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform duration-200 ${open ? "" : "-rotate-90"}`} />
      </button>
      {open && <div className="divide-y divide-border/60 border-t border-border/70 [&>*]:px-4 [&>*]:py-3">{children}</div>}
    </div>
  );
}

// ============================================================
type PanelProps = { get: (k: string, f?: string) => string; set: (k: string, v: string) => void; allSettings?: Record<string, string> };

// SECTION EDIT PANELS
// ============================================================

function LoadingPanel({ get, set, allSettings }: PanelProps) {
  return (
    <div className="space-y-3">
      <CollapsibleGroup title="Identidade" defaultOpen={true}>
        <ImageUploadField label="Logo" value={get("loading.logo")} onChange={(v) => set("loading.logo", v)} path="logos" />
        <TextField label="Nome da empresa" value={get("store_name", DEFAULT_APP_DISPLAY_NAME)} onChange={(v) => set("store_name", v)} />
      </CollapsibleGroup>
      <CollapsibleGroup title="Textos">
        <TextField label="Título" value={get("loading.title", "Preparando sua experiência")} onChange={(v) => set("loading.title", v)} />
        <TextField label="Subtítulo" value={get("loading.subtitle", "Preparando seu painel profissional.")} onChange={(v) => set("loading.subtitle", v)} />
      </CollapsibleGroup>
      <CollapsibleGroup title="Configuração">
        <ColorField label="Cor de fundo" value={get("loading.bg_color", "#000000")} onChange={(v) => set("loading.bg_color", v)} allSettings={allSettings} />
      </CollapsibleGroup>
    </div>
  );
}

function HeroPanel({ get, set, allSettings }: PanelProps) {
  return (
    <div className="space-y-3">
      <CollapsibleGroup title="Conteúdo" defaultOpen={true}>
        <TextField label="Título" value={get("hero.title", "Seu painel profissional")} onChange={(v) => set("hero.title", v)} />
        <TextField label="Subtítulo" value={get("hero.subtitle", "Currículos, site e oportunidades em um só lugar.")} onChange={(v) => set("hero.subtitle", v)} multiline />
      </CollapsibleGroup>
      <CollapsibleGroup title="Fundo">
        <ImageUploadField label="Imagem de fundo" value={get("hero.bg_image")} onChange={(v) => set("hero.bg_image", v)} path="hero" />
        <VideoUploadField label="Vídeo de fundo (mp4)" value={get("hero.bg_video", "")} onChange={(v) => set("hero.bg_video", v)} path="hero" />
        <ColorField label="Overlay (escurecimento)" value={get("hero.overlay_color", "rgba(0,0,0,0.7)")} onChange={(v) => set("hero.overlay_color", v)} allSettings={allSettings} />
      </CollapsibleGroup>
      <CollapsibleGroup title="Logo no Banner">
        <ImageUploadField label="Logo" value={get("hero.logo")} onChange={(v) => set("hero.logo", v)} path="logos" />
        <div className="flex items-center justify-between py-2">
          <span className="text-sm">Mostrar logo no banner</span>
          <Switch checked={get("hero.show_logo", "true") !== "false"} onCheckedChange={(v) => set("hero.show_logo", v ? "true" : "false")} />
        </div>
      </CollapsibleGroup>
    </div>
  );
}

function NavbarPanel({ get, set, allSettings }: PanelProps) {
  const TABS = [
    { key: "agendar", defaultLabel: "Currículos", icon: Calendar },
    { key: "historico", defaultLabel: "Site", icon: Navigation },
    { key: "feed", defaultLabel: "Vagas", icon: ImageIcon },
    { key: "planos", defaultLabel: "Avisos", icon: Star },
    { key: "perfil", defaultLabel: "Perfil", icon: Settings },
  ];

  return (
    <div className="space-y-3">
      <CollapsibleGroup title="Aparência" defaultOpen={true}>
        <ColorField label="Cor de fundo" value={get("navbar.bg_color", "")} onChange={(v) => set("navbar.bg_color", v)} allSettings={allSettings} />
        <ColorField label="Cor do item ativo" value={get("navbar.active_color", "")} onChange={(v) => set("navbar.active_color", v)} allSettings={allSettings} />
      </CollapsibleGroup>
      <CollapsibleGroup title="Opções">
        <div className="flex items-center justify-between py-2">
          <span className="text-sm">Mostrar labels</span>
          <Switch checked={get("navbar.show_labels", "true") !== "false"} onCheckedChange={(v) => set("navbar.show_labels", v ? "true" : "false")} />
        </div>
      </CollapsibleGroup>
      <CollapsibleGroup title="Abas da Navegação" defaultOpen={true}>
        {TABS.map((tab) => {
          const visKey = `navbar.tab_${tab.key}_visible`;
          const labelKey = `navbar.tab_${tab.key}_label`;
          const isVisible = get(visKey, "true") !== "false";
          return (
            <div key={tab.key} className="py-2 border-b border-border/30 last:border-0">
              <div className="flex items-center justify-between mb-1.5">
                <div className="flex items-center gap-2">
                  <tab.icon className="w-3.5 h-3.5 text-muted-foreground" />
                  <span className="text-sm font-medium">{tab.defaultLabel}</span>
                </div>
                <Switch checked={isVisible} onCheckedChange={(v) => set(visKey, v ? "true" : "false")} />
              </div>
              {isVisible && (
                <Input
                  value={get(labelKey, "")}
                  onChange={(e) => set(labelKey, e.target.value)}
                  placeholder={tab.defaultLabel}
                  className="h-7 text-xs mt-1"
                />
              )}
            </div>
          );
        })}
        <div className="py-2">
          <Label className="text-[13px] text-gray-400 mb-2 block font-medium">Aba padrão (abrir primeiro)</Label>
          <CustomDropdown value={get("navbar.default_tab", "agendar")} onChange={(v) => set("navbar.default_tab", v)} options={
            TABS.filter(t => get(`navbar.tab_${t.key}_visible`, "true") !== "false").map((t) => ({
              value: t.key, label: get(`navbar.tab_${t.key}_label`, "") || t.defaultLabel
            }))
          } />
        </div>
      </CollapsibleGroup>
    </div>
  );
}

function FooterPanel({ get, set, allSettings }: PanelProps) {
  return (
    <div className="space-y-3">
      <CollapsibleGroup title="Conteúdo" defaultOpen={true}>
        <TextField label="Texto do rodapé" value={get("footer.text", `© ${new Date().getFullYear()} ${DEFAULT_APP_DISPLAY_NAME}. Todos os direitos reservados.`)} onChange={(v) => set("footer.text", v)} />
        <ImageUploadField label="Logo do rodapé" value={get("footer.logo")} onChange={(v) => set("footer.logo", v)} path="logos" />
      </CollapsibleGroup>
      <CollapsibleGroup title="Redes Sociais">
        <TextField label="Instagram" value={get("footer.instagram", "")} onChange={(v) => set("footer.instagram", v)} placeholder="https://instagram.com/..." />
        <TextField label="Facebook" value={get("footer.facebook", "")} onChange={(v) => set("footer.facebook", v)} placeholder="https://facebook.com/..." />
        <TextField label="TikTok" value={get("footer.tiktok", "")} onChange={(v) => set("footer.tiktok", v)} placeholder="https://tiktok.com/..." />
        <TextField label="WhatsApp" value={get("footer.whatsapp", "")} onChange={(v) => set("footer.whatsapp", v)} placeholder="5511999999999" />
      </CollapsibleGroup>
      <CollapsibleGroup title="Aparência">
        <ColorField label="Cor de fundo" value={get("footer.bg_color", "")} onChange={(v) => set("footer.bg_color", v)} allSettings={allSettings} />
        <ColorField label="Cor do texto" value={get("footer.text_color", "")} onChange={(v) => set("footer.text_color", v)} allSettings={allSettings} />
      </CollapsibleGroup>
    </div>
  );
}

// ============================================================
// ENGAGEMENT & MARKETING PANELS
// ============================================================

function AnnouncementPanel({ get, set }: PanelProps) {
  return (
    <div className="space-y-3">
      <CollapsibleGroup title="Geral" defaultOpen={true}>
        <div className="flex items-center justify-between py-2">
          <div>
            <span className="text-sm">Ativar banner</span>
            <p className="text-[10px] text-muted-foreground mt-0.5">
              Exibe uma faixa de anúncio no topo do App do Cliente.
            </p>
          </div>
          <Switch checked={get("announcement.enabled", "false") === "true"} onCheckedChange={(v) => set("announcement.enabled", v ? "true" : "false")} />
        </div>
        <div className="flex items-center justify-between py-2">
          <span className="text-sm">Permitir fechar</span>
          <Switch checked={get("announcement.dismissible", "true") !== "false"} onCheckedChange={(v) => set("announcement.dismissible", v ? "true" : "false")} />
        </div>
      </CollapsibleGroup>
      <CollapsibleGroup title="Conteúdo">
        <TextField label="Texto do anúncio" value={get("announcement.text", "")} onChange={(v) => set("announcement.text", v)} multiline placeholder="🔥 Promoção especial esta semana!" />
        <TextField label="Texto do botão (opcional)" value={get("announcement.link_label", "")} onChange={(v) => set("announcement.link_label", v)} placeholder="Saiba mais" />
        <TextField label="URL do botão (opcional)" value={get("announcement.link_url", "")} onChange={(v) => set("announcement.link_url", v)} placeholder="https://..." />
      </CollapsibleGroup>
      <CollapsibleGroup title="Aparência">
        <div className="py-2">
          <Label className="text-[13px] text-gray-400 mb-2 block font-medium">Tipo</Label>
          <CustomDropdown value={get("announcement.type", "info")} onChange={(v) => set("announcement.type", v)} options={[
            { value: "info", label: "Informação" },
            { value: "promo", label: "Promoção" },
            { value: "alert", label: "Alerta" },
          ]} />
        </div>
        <ColorField label="Cor de fundo" value={get("announcement.bg_color", "")} onChange={(v) => set("announcement.bg_color", v)} />
        <ColorField label="Cor do texto" value={get("announcement.text_color", "")} onChange={(v) => set("announcement.text_color", v)} />
      </CollapsibleGroup>
    </div>
  );
}

// ============================================================
// THEME PANELS
// ============================================================

function ColorsPanel({ get, set, allSettings }: PanelProps) {
  const [suggestion, setSuggestion] = useState<ReturnType<typeof suggestPalette>>(null);
  return (
    <div className="space-y-3">
      <CollapsibleGroup title="Cores Principais" defaultOpen={true}>
        <ColorField label="Cor primária" value={get("theme.primary_color", "#00BF62")} onChange={(v) => set("theme.primary_color", v)} allSettings={allSettings}
          onSuggest={() => setSuggestion(suggestPalette(get("theme.primary_color", "#00BF62")))}
        />
        <ColorField label="Cor secundária" value={get("theme.secondary_color", "#1A1A2E")} onChange={(v) => set("theme.secondary_color", v)} allSettings={allSettings} />
        <ColorField label="Cor de destaque" value={get("theme.accent_color", "#D4AF37")} onChange={(v) => set("theme.accent_color", v)} allSettings={allSettings} />
      </CollapsibleGroup>

      {suggestion && (
        <CollapsibleGroup title="Sugestões de Paleta" defaultOpen={true}>
          <div className="grid grid-cols-4 gap-2">
            {Object.entries(suggestion).map(([name, hex]) => (
              <button key={name} onClick={() => { set("theme.secondary_color", hex as string); }}
                className="flex flex-col items-center gap-1 group" title={`${name}: ${hex}`}
              >
                <div className="w-10 h-10 rounded-lg border border-border transition-all group-hover:scale-110" style={{ backgroundColor: hex }} />
                <span className="text-[9px] text-muted-foreground truncate w-full text-center">{name}</span>
              </button>
            ))}
          </div>
        </CollapsibleGroup>
      )}

      <CollapsibleGroup title="Fundo do App do Cliente">
        <ColorField label="Cor de fundo" value={get("theme.bg_color", "#ffffff")} onChange={(v) => set("theme.bg_color", v)} allSettings={allSettings} />
        <ColorField label="Cor do texto" value={get("theme.text_color", "#1a1a1a")} onChange={(v) => set("theme.text_color", v)} allSettings={allSettings} />
      </CollapsibleGroup>
    </div>
  );
}

function TypographyPanel({ get, set }: PanelProps) {
  return (
    <div className="space-y-3">
      <CollapsibleGroup title="Fonte" defaultOpen={true}>
        <div className="py-2">
          <Label className="text-[13px] text-gray-400 mb-2 block font-medium">Família de fonte</Label>
          <CustomDropdown value={get("theme.font_family", "Inter")} onChange={(v) => set("theme.font_family", v)} options={[
            { value: "Inter", label: "Inter" },
            { value: "Poppins", label: "Poppins" },
            { value: "Roboto", label: "Roboto" },
            { value: "Montserrat", label: "Montserrat" },
            { value: "Playfair Display", label: "Playfair Display" },
            { value: "Oswald", label: "Oswald" },
            { value: "Bebas Neue", label: "Bebas Neue" },
          ]} />
        </div>
        <div className="py-2">
          <Label className="text-[13px] text-gray-400 mb-2 block font-medium">Fonte dos títulos</Label>
          <CustomDropdown value={get("theme.heading_font", "Inter")} onChange={(v) => set("theme.heading_font", v)} options={[
            { value: "Inter", label: "Inter" },
            { value: "Poppins", label: "Poppins" },
            { value: "Montserrat", label: "Montserrat" },
            { value: "Playfair Display", label: "Playfair Display" },
            { value: "Oswald", label: "Oswald" },
            { value: "Bebas Neue", label: "Bebas Neue" },
          ]} />
        </div>
      </CollapsibleGroup>
    </div>
  );
}

function ButtonsPanel({ get, set, allSettings }: PanelProps) {
  return (
    <div className="space-y-3">
      <CollapsibleGroup title="Estilo dos Botões" defaultOpen={true}>
        <div className="py-2">
          <Label className="text-[13px] text-gray-400 mb-2 block font-medium">Formato</Label>
          <CustomDropdown value={get("theme.btn_radius", "8")} onChange={(v) => set("theme.btn_radius", v)} options={[
            { value: "0", label: "Quadrado" },
            { value: "4", label: "Levemente arredondado" },
            { value: "8", label: "Arredondado" },
            { value: "16", label: "Muito arredondado" },
            { value: "9999", label: "Pílula" },
          ]} />
        </div>
        <ColorField label="Cor de fundo dos botões" value={get("theme.btn_bg_color", "")} onChange={(v) => set("theme.btn_bg_color", v)} allSettings={allSettings} />
        <ColorField label="Cor do texto dos botões" value={get("theme.btn_text_color", "#ffffff")} onChange={(v) => set("theme.btn_text_color", v)} allSettings={allSettings} />
      </CollapsibleGroup>
      <CollapsibleGroup title="Cards">
        <div className="py-2">
          <Label className="text-[13px] text-gray-400 mb-2 block font-medium">Borda dos cards</Label>
          <CustomDropdown value={get("theme.card_radius", "12")} onChange={(v) => set("theme.card_radius", v)} options={[
            { value: "0", label: "Quadrado" },
            { value: "8", label: "Arredondado" },
            { value: "12", label: "Mais arredondado" },
            { value: "16", label: "Bem arredondado" },
          ]} />
        </div>
        <div className="flex items-center justify-between py-2">
          <span className="text-sm">Sombra nos cards</span>
          <Switch checked={get("theme.card_shadow", "true") !== "false"} onCheckedChange={(v) => set("theme.card_shadow", v ? "true" : "false")} />
        </div>
      </CollapsibleGroup>
      <CollapsibleGroup title="Escala da Interface">
        <div className="py-2">
          <Label className="text-xs mb-2 block">Tamanho dos componentes</Label>
          <div className="flex items-center gap-3">
            <span className="text-xs text-muted-foreground w-8">70%</span>
            <input
              type="range"
              min="0.7"
              max="1.3"
              step="0.05"
              value={get("theme.ui_scale", "1")}
              onChange={(e) => set("theme.ui_scale", e.target.value)}
              className="flex-1 accent-primary h-1.5"
            />
            <span className="text-xs text-muted-foreground w-8">130%</span>
          </div>
          <div className="flex items-center justify-between mt-2">
            <span className="text-sm font-medium">{Math.round(parseFloat(get("theme.ui_scale", "1")) * 100)}%</span>
            <button
              onClick={() => set("theme.ui_scale", "1")}
              className="text-xs text-muted-foreground hover:text-foreground transition-colors"
            >Resetar</button>
          </div>
        </div>
      </CollapsibleGroup>
    </div>
  );
}

// ============================================================
// PWA PANEL
// ============================================================

function PWAPanel({ get, set, allSettings }: PanelProps) {
  const [generatingIcon, setGeneratingIcon] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  const currentIcon = get("pwa_store_icon", "");
  const bgColor = get("pwa_store_icon_bg", "#10b981");
  const defaultPasswordResetUrl = typeof window !== "undefined" ? window.location.origin : "/";

  const generateIconFromLogo = async () => {
    setGeneratingIcon(true);
    try {
      // Try loading logo, then hero logo, then company logo from settings
      const logoUrl = get("loading.logo", "") || get("hero.logo", "");
      if (!logoUrl) throw new Error("Nenhum logo encontrado. Configure um logo primeiro.");

      const canvas = canvasRef.current || document.createElement("canvas");
      canvas.width = 512;
      canvas.height = 512;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas não suportado");

      // Draw background
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, 512, 512);

      // Load logo
      const img = new Image();
      img.crossOrigin = "anonymous";
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("Erro ao carregar logo"));
        img.src = logoUrl;
      });

      // Draw logo centered with padding
      const pad = 64;
      const maxW = 512 - pad * 2;
      const maxH = 512 - pad * 2;
      const scale = Math.min(maxW / img.width, maxH / img.height);
      const w = img.width * scale;
      const h = img.height * scale;
      ctx.drawImage(img, (512 - w) / 2, (512 - h) / 2, w, h);

      // Convert to blob and upload
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Erro ao gerar imagem"))), "image/png");
      });

      const file = new File([blob], `pwa-store-icon-${Date.now()}.png`, { type: "image/png" });
      const url = await uploadStoreAsset(file, "pwa-icons");
      set("pwa_store_icon", url);
      toast.success("Sucesso", "Ícone da loja gerado com sucesso");
    } catch (err: any) {
      toast.error("Erro", err?.message || "Erro ao gerar ícone");
    } finally {
      setGeneratingIcon(false);
    }
  };

  const handleCustomUpload = async (file: File) => {
    try {
      const url = await uploadStoreAsset(file, "pwa-icons");
      set("pwa_store_icon", url);
      toast.success("Sucesso", "Ícone da loja enviado");
    } catch (err: any) {
      toast.error("Erro", err?.message || "Erro ao enviar");
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-[11px] text-gray-500 leading-relaxed">
        Configure o app instalável da loja. Quando o cliente instala o App do Cliente no celular,
        essas configurações definem o ícone, nome e cor tema.
      </p>

      {/* Name */}
      <CollapsibleGroup title="Identidade do App" defaultOpen={true}>
        <TextField label="Nome do App" value={get("pwa_store_name", DEFAULT_APP_DISPLAY_NAME)} onChange={(v) => set("pwa_store_name", v)} placeholder={DEFAULT_APP_DISPLAY_NAME} />
        <TextField label="Nome curto" value={get("pwa_store_short_name", DEFAULT_APP_SHORT_NAME)} onChange={(v) => set("pwa_store_short_name", v)} placeholder={DEFAULT_APP_SHORT_NAME} />
        <TextField
          label="Descrição do app"
          value={get("pwa_store_description", "Currículos, site e oportunidades em um só lugar.")}
          onChange={(v) => set("pwa_store_description", v)}
          placeholder="Currículos, site e oportunidades em um só lugar."
          multiline
        />
      </CollapsibleGroup>

      <CollapsibleGroup title="SEO e Busca" defaultOpen={true}>
        <TextField
          label="Título da página (Home)"
          value={get("seo.title", get("pwa_store_name", DEFAULT_APP_DISPLAY_NAME))}
          onChange={(v) => set("seo.title", v)}
          placeholder="Vel Currículo | Painel profissional"
        />
        <p className="text-[10px] text-muted-foreground">
          {get("seo.title", "").length}/60 caracteres - recomendado entre 50 e 60
        </p>
        <TextField
          label="Meta descrição"
          value={get("seo.description", get("pwa_store_description", ""))}
          onChange={(v) => set("seo.description", v)}
          placeholder="Gerencie seus currículos e seu site profissional."
          multiline
        />
        <p className="text-[10px] text-muted-foreground">
          {get("seo.description", "").length}/160 caracteres - recomendado entre 120 e 155
        </p>
        <TextField
          label="Palavras-chave"
          value={get("seo.keywords", "")}
          onChange={(v) => set("seo.keywords", v)}
          placeholder="currículo, oportunidades, perfil profissional"
        />
        <p className="text-[10px] text-muted-foreground">Separadas por vírgula. Usadas na meta tag keywords.</p>
        <div>
          <Label className="mb-1.5 block text-xs font-medium text-muted-foreground">Indexação (robots)</Label>
          <CustomDropdown
            value={get("seo.robots", "index,follow")}
            onChange={(v) => set("seo.robots", v)}
            options={[
              { value: "index,follow", label: "Indexar e seguir links (recomendado)" },
              { value: "noindex,nofollow", label: "Não indexar e não seguir links" },
              { value: "noindex,follow", label: "Não indexar, mas seguir links" },
            ]}
          />
          <p className="mt-1.5 text-[10px] text-muted-foreground">Use "não indexar" apenas durante testes ou páginas privadas.</p>
        </div>
        <TextField
          label="URL canônica"
          value={get("seo.canonical_url", "")}
          onChange={(v) => set("seo.canonical_url", v)}
          placeholder={typeof window !== "undefined" ? window.location.origin : "https://..."}
          type="url"
        />
      </CollapsibleGroup>

      <SeoPreview
        title={get("seo.title", get("pwa_store_name", DEFAULT_APP_DISPLAY_NAME))}
        description={get("seo.description", get("pwa_store_description", ""))}
        url={typeof window !== "undefined" ? window.location.origin : "https://seudominio.com"}
      />

      <CollapsibleGroup title="Imagem de Compartilhamento (OG Image)">
        <p className="text-[10px] text-muted-foreground">
          Aparece quando o link é compartilhado no WhatsApp, Facebook, X e afins. Recomendado: 1200x630px.
        </p>
        <TextField
          label="Título de compartilhamento"
          value={get("seo.og_title", get("seo.title", ""))}
          onChange={(v) => set("seo.og_title", v)}
          placeholder={DEFAULT_APP_DISPLAY_NAME}
        />
        <TextField
          label="Descrição de compartilhamento"
          value={get("seo.og_description", get("seo.description", ""))}
          onChange={(v) => set("seo.og_description", v)}
          placeholder="Seu painel profissional."
          multiline
        />
        <ImageUploadField
          label="Imagem OG"
          value={get("seo.og_image", "")}
          onChange={(v) => set("seo.og_image", v)}
          path="seo"
        />
        <ImageUploadField
          label="Favicon personalizado"
          value={get("seo.favicon", "")}
          onChange={(v) => set("seo.favicon", v)}
          path="seo"
        />
      </CollapsibleGroup>

      <SharePreview
        title={get("seo.og_title", get("seo.title", ""))}
        description={get("seo.og_description", get("seo.description", ""))}
        image={get("seo.og_image", "")}
      />

      <CollapsibleGroup title="Avançado: Manifest">
        <div>
          <Label className="mb-1.5 block text-xs font-medium text-muted-foreground">Modo de exibição</Label>
          <CustomDropdown
            value={get("pwa_store_display", "standalone")}
            onChange={(v) => set("pwa_store_display", v)}
            options={[
              { value: "standalone", label: "Standalone (app)" },
              { value: "fullscreen", label: "Tela cheia" },
              { value: "minimal-ui", label: "Interface mínima" },
              { value: "browser", label: "Navegador" },
            ]}
          />
        </div>
        <div>
          <Label className="mb-1.5 block text-xs font-medium text-muted-foreground">Orientação</Label>
          <CustomDropdown
            value={get("pwa_store_orientation", "portrait-primary")}
            onChange={(v) => set("pwa_store_orientation", v)}
            options={[
              { value: "portrait-primary", label: "Retrato" },
              { value: "portrait", label: "Retrato flexível" },
              { value: "any", label: "Qualquer orientação" },
            ]}
          />
        </div>
        <TextField
          label="Categorias"
          value={get("pwa_store_categories", "business,productivity")}
          onChange={(v) => set("pwa_store_categories", v)}
          placeholder="business,productivity"
        />
        <TextField
          label="URL inicial"
          value={get("pwa_store_start_url", "/#/site")}
          onChange={(v) => set("pwa_store_start_url", v)}
          placeholder="/#/site"
        />
      </CollapsibleGroup>

      {/* Icon */}
      <CollapsibleGroup title="Ícone do App" defaultOpen={true}>
        {/* Current icon preview */}
        <div className="flex items-center gap-4 py-3">
          <div
            className="w-16 h-16 rounded-lg border-2 border-white/10 overflow-hidden flex items-center justify-center shrink-0"
            style={{ backgroundColor: currentIcon ? "transparent" : bgColor }}
          >
            {currentIcon ? (
              <img src={currentIcon} alt="PWA Icon" className="w-full h-full object-cover" />
            ) : (
              <Download className="w-6 h-6 text-gray-500" />
            )}
          </div>
          <div className="flex-1 space-y-1.5">
            <p className="text-xs text-gray-400">
              {currentIcon ? "Ícone personalizado ativo" : "Nenhum ícone definido"}
            </p>
            <div className="flex gap-2">
              <Button
                onClick={() => fileInputRef.current?.click()}
                variant="outline"
                className="gap-1.5 h-7 text-[11px] px-2.5 border-white/10"
              >
                <Upload className="w-3 h-3" />
                Enviar
              </Button>
              {currentIcon && (
                <button
                  onClick={() => set("pwa_store_icon", "")}
                  className="h-7 px-2 text-[11px] text-red-400 hover:text-red-300 rounded-md hover:bg-red-500/10 transition-colors"
                >
                  Remover
                </button>
              )}
            </div>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleCustomUpload(f);
            e.target.value = "";
          }}
        />

        <p className="text-[10px] text-gray-500 pt-1">Recomendado: 512×512px, PNG com fundo sólido.</p>

        {/* Generate from logo — separated from nested card to avoid ColorField popup clipping */}
        <div className="border-t border-white/[0.04] mt-3 pt-3 space-y-2">
          <p className="text-xs font-medium text-gray-300">Gerar a partir do logo</p>
          <p className="text-[10px] text-gray-500">
            Usa o logo da tela de loading sobre a cor de fundo abaixo.
          </p>
          <ColorField
            label="Cor de fundo do ícone"
            value={bgColor}
            onChange={(v) => set("pwa_store_icon_bg", v)}
            allSettings={allSettings}
          />
          <Button
            onClick={generateIconFromLogo}
            disabled={generatingIcon}
            variant="outline"
            className="w-full gap-2 h-8 text-[11px] border-white/10 hover:border-orange-500/30"
          >
            {generatingIcon ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            {generatingIcon ? "Gerando..." : "Gerar ícone do logo"}
          </Button>
        </div>
      </CollapsibleGroup>

      {/* Browser Colors */}
      <CollapsibleGroup title="Prompt de Instalação">
        <div className="flex items-center justify-between py-2">
          <div>
            <span className="text-sm">Banner "Instalar App"</span>
            <p className="text-[10px] text-muted-foreground mt-0.5">
              Exibe um banner sugerindo a instalação do app.<br/>
              Aparece após 10s e some por 7 dias após fechar.
            </p>
          </div>
          <Switch checked={get("pwa.install_prompt_enabled", "true") !== "false"} onCheckedChange={(v) => set("pwa.install_prompt_enabled", v ? "true" : "false")} />
        </div>
      </CollapsibleGroup>

      <CollapsibleGroup title="Links de Autenticação">
        <p className="text-[10px] text-gray-500 mb-1">
          Domínio usado no e-mail de "Esqueceu a senha?". O retorno de recuperação é detectado automaticamente pelo app.
        </p>
        <TextField
          label="URL de recuperação de senha"
          value={get("auth.password_reset_redirect_url", "")}
          onChange={(v) => set("auth.password_reset_redirect_url", v)}
          placeholder={defaultPasswordResetUrl}
          type="url"
        />
        <p className="text-[10px] text-muted-foreground -mt-1">
          Deixe vazio para usar automaticamente o domínio atual: {defaultPasswordResetUrl}
        </p>
      </CollapsibleGroup>

      <CollapsibleGroup title="Cores do Navegador">
        <p className="text-[10px] text-gray-500 mb-1">
          A cor tema aparece na barra do navegador mobile e na splash screen ao abrir o app.
        </p>
        <ColorField
          label="Cor tema (barra do navegador)"
          value={get("pwa_store_theme_color", "#10b981")}
          onChange={(v) => set("pwa_store_theme_color", v)}
          allSettings={allSettings}
        />
        <ColorField
          label="Cor de fundo (splash screen)"
          value={get("pwa_store_bg_color", "#0f172a")}
          onChange={(v) => set("pwa_store_bg_color", v)}
          allSettings={allSettings}
        />
      </CollapsibleGroup>

      <CollapsibleGroup title="Preview no Google">
        <div className="rounded-lg border border-border bg-background/60 p-4">
          <p className="truncate text-[11px] text-emerald-400">
            {typeof window !== "undefined" ? window.location.origin : "https://seudominio.com"}
          </p>
          <p className="mt-1 text-sm font-semibold text-blue-400">
            {get("seo.title", get("pwa_store_name", DEFAULT_APP_DISPLAY_NAME)) || "Título da página"}
          </p>
          <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
            {get("seo.description", get("pwa_store_description", "Descrição que aparecerá nos resultados de busca."))}
          </p>
        </div>
      </CollapsibleGroup>

      <canvas ref={canvasRef} width={512} height={512} className="hidden" />
    </div>
  );
}

// ============================================================
// MAIN COMPONENT
// ============================================================

export function StoreCustomizer(_props: { currentUser?: any; [key: string]: unknown }) {
  const navigate = useNavigate();
  const toast = useToast();
  const { settings, getSetting, saveSettings, isLoading, isSaving, isError, retry } = useStoreCustomization();
  const [activeCategory, setActiveCategory] = useState("appearance");
  const [activePanel, setActivePanel] = useState<{ key: string; type: "section" | "theme" } | null>(null);
  const [sidebarView, setSidebarView] = useState<SidebarView>({ level: "overview" });
  const [draft, setDraft] = useState<Record<string, string>>({});
  const hasChanges = Object.entries(draft).some(([key,value])=>value!==settings[key]);
  const [linkCopied, setLinkCopied] = useState(false);
  const [initialized, setInitialized] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const appLink = useMemo(() => buildHashAppUrl('/portal'), []);

  // Section order state
  const [sectionOrder, setSectionOrder] = useState<string[]>(DEFAULT_REORDERABLE_KEYS);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const [showAddMenu, setShowAddMenu] = useState(false);
  const addMenuRef = useRef<HTMLDivElement>(null);

  // Close add menu on outside click
  useEffect(() => {
    if (!showAddMenu) return;
    function handleClick(e: MouseEvent) {
      if (addMenuRef.current && !addMenuRef.current.contains(e.target as Node)) {
        setShowAddMenu(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [showAddMenu]);

  useEffect(() => {
    if (!initialized && !isLoading && !isError) {
      // Initialize draft even if store_settings table is empty (first use)
      if (settings && Object.keys(settings).length > 0) {
        setDraft({ ...settings });
        if (settings["sections.order"]) {
          try {
            const saved = JSON.parse(settings["sections.order"]);
            if (Array.isArray(saved)) {
              const supported=saved.filter((key):key is string=>typeof key==='string'&&/^hero(?:_\d+)?$/.test(key));
              if(supported.length)setSectionOrder([...new Set(supported)].slice(0,12));
            }
          } catch { /* use default */ }
        }
      }
      setInitialized(true);
    }
  }, [settings, initialized, isLoading, isError]);

  const updateSectionOrder = useCallback((newOrder: string[]) => {
    setSectionOrder(newOrder);
    setDraft((prev) => ({ ...prev, "sections.order": JSON.stringify(newOrder) }));
  }, []);

  const handleDuplicateSection = useCallback((key: string) => {
    if(sectionOrder.length>=12)return;
    const base = getBaseKey(key);
    let maxNum = 1;
    for (const k of sectionOrder) {
      if (k === base) continue;
      if (k.startsWith(base + "_")) {
        const num = parseInt(k.slice(base.length + 1), 10);
        if (!isNaN(num) && num >= maxNum) maxNum = num;
      }
    }
    const newKey = `${base}_${maxNum + 1}`;
    setDraft((prev) => {
      const copy = { ...prev };
      const sourcePrefix = key + ".";
      for (const [k, v] of Object.entries(prev)) {
        if (k.startsWith(sourcePrefix)) {
          copy[newKey + "." + k.slice(sourcePrefix.length)] = v;
        }
      }
      return copy;
    });
    const idx = sectionOrder.indexOf(key);
    const newOrder = [...sectionOrder];
    newOrder.splice(idx + 1, 0, newKey);
    updateSectionOrder(newOrder);
    toast.success("Sucesso", `Seção duplicada: ${getSectionDef(newKey)?.label || newKey}`);
  }, [sectionOrder, updateSectionOrder, toast]);

  const handleRemoveSection = useCallback((key: string) => {
    const newOrder = sectionOrder.filter((k) => k !== key);
    updateSectionOrder(newOrder);
    setDraft((prev) => {
      const copy = { ...prev };
      const prefix = key + ".";
      for (const k of Object.keys(prev)) {
        if (k.startsWith(prefix) || k === `sections.${key}_visible`) {
          delete copy[k];
        }
      }
      return copy;
    });
    toast.info("Info", "Seção removida");
  }, [sectionOrder, updateSectionOrder, toast]);

  const handleAddSection = useCallback((baseKey: string) => {
    let maxNum = 1;
    for (const k of sectionOrder) {
      if (k === baseKey) continue;
      if (k.startsWith(baseKey + "_")) {
        const num = parseInt(k.slice(baseKey.length + 1), 10);
        if (!isNaN(num) && num >= maxNum) maxNum = num;
      }
    }
    const newKey = `${baseKey}_${maxNum + 1}`;
    setDraft((prev) => {
      const copy = { ...prev };
      const sourcePrefix = baseKey + ".";
      for (const [k, v] of Object.entries(prev)) {
        if (k.startsWith(sourcePrefix)) {
          copy[newKey + "." + k.slice(sourcePrefix.length)] = v;
        }
      }
      return copy;
    });
    const baseIdx = sectionOrder.indexOf(baseKey);
    const newOrder = [...sectionOrder];
    if (baseIdx >= 0) {
      newOrder.splice(baseIdx + 1, 0, newKey);
    } else {
      newOrder.push(newKey);
    }
    updateSectionOrder(newOrder);
    setShowAddMenu(false);
    setActivePanel({ key: newKey, type: "section" });
    setSidebarView({ level: "edit", sectionKey: newKey });
    toast.success("Sucesso", `Seção adicionada: ${getSectionDef(newKey)?.label || newKey}`);
  }, [sectionOrder, updateSectionOrder, toast]);

  // Send draft to iframe for live preview
  useEffect(() => {
    if (!initialized) return;
    const iframe = iframeRef.current;
    if (iframe?.contentWindow) {
      iframe.contentWindow.postMessage(
        { type: "store-customizer-preview", draft },
        window.location.origin
      );
    }
  }, [draft, initialized]);

  const get = useCallback(
    (key: string, fallback: string = ""): string => {
      if (key in draft) return draft[key];
      return getSetting(key, fallback);
    },
    [draft, getSetting]
  );

  const set = useCallback((key: string, value: string) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  }, []);

  const setMany = useCallback((values: Record<string, string>) => {
    setDraft((prev) => ({ ...prev, ...values }));
  }, []);

  const handleSave = async () => {
    const entries = Object.entries(draft)
      .filter(([key, v]) => v !== undefined && v !== settings[key])
      .map(([key, value]) => ({ key, value }));
    if (entries.length === 0) {
      toast.info("Info", "Nenhuma alteração.");
      return;
    }
    try {
      await saveSettings(entries);
      toast.success("Sucesso", `${entries.length} configuração(ões) salva(s)`);
    } catch (err: any) {
      toast.error("Erro", err.message);
    }
  };

  const copyAppLink = async () => {
    try {
      await copyTextToClipboard(appLink);
      setLinkCopied(true);
      toast.success("Link copiado", "Link do App do Cliente copiado.");
      window.setTimeout(() => setLinkCopied(false), 1800);
    } catch (err: any) {
      toast.error("Erro ao copiar", err.message || "Não foi possível copiar o link.");
    }
  };

  if (isError && !initialized) {
    return <div className="flex flex-col items-center justify-center gap-4 p-8">
      <p>Não foi possível carregar as configurações.</p>
      <button type="button" onClick={()=>void retry()} className="rounded-full bg-primary px-5 py-2 text-white">Tentar novamente</button>
    </div>;
  }

  if (isLoading) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-background z-50">
        <Loader2 className="w-8 h-8 animate-spin text-orange-500" />
      </div>
    );
  }

  // ============================================================
  // PANEL RENDERER
  // ============================================================
  const renderPanel = () => {
    if (activePanel) {
      const { key, type } = activePanel;
      const allItems = CATEGORIES.flatMap(c => c.items);
      const item = allItems.find(i => i.key === key);
      const panelProps = { get, set, allSettings: draft };

      return (
        <>
          <div className="h-14 border-b border-white/[0.06] flex items-center gap-3 px-4 flex-shrink-0">
            <button onClick={() => setActivePanel(null)}
              className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-white/[0.06] transition-colors text-gray-400 hover:text-white">
              <ArrowLeft className="w-4 h-4" />
            </button>
            <span className="text-[15px] font-semibold text-white">{item?.label || ""}</span>
          </div>
          <div className="flex-1 overflow-y-auto overflow-x-hidden" style={{ scrollbarWidth: "thin", scrollbarColor: "#333 transparent" }}>
            {type === "theme" && key === "colors" && <ColorsPanel {...panelProps} />}
            {type === "theme" && key === "typography" && <TypographyPanel {...panelProps} />}
            {type === "theme" && key === "buttons" && <ButtonsPanel {...panelProps} />}
            {type === "section" && key === "loading" && <LoadingPanel {...panelProps} />}
            {type === "section" && key === "hero" && <HeroPanel {...panelProps} />}
            {type === "section" && key === "navbar" && <NavbarPanel {...panelProps} />}
            {type === "section" && key === "footer" && <FooterPanel {...panelProps} />}
            {type === "section" && key === "announcement" && <AnnouncementPanel {...panelProps} />}
            {type === "section" && key === "pwa" && <PWAPanel {...panelProps} />}
          </div>
        </>
      );
    }

    // Category overview – show items as elegant cards
    const cat = CATEGORIES.find(c => c.key === activeCategory);
    if (!cat) return null;

    return (
      <>
        <div className="h-14 border-b border-white/[0.06] flex items-center px-5 flex-shrink-0">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-orange-500/20 to-amber-500/20 flex items-center justify-center mr-3">
            <cat.icon className="w-4 h-4 text-orange-400" />
          </div>
          <span className="text-[15px] font-semibold text-white">{cat.label}</span>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {cat.items.map(item => (
            <button key={item.key} onClick={() => setActivePanel({ key: item.key, type: item.panelType })}
              className="w-full flex items-center gap-4 p-4 rounded-lg border border-white/[0.04] hover:border-orange-500/20 bg-white/[0.02] hover:bg-white/[0.04] transition-all duration-200 group cursor-pointer"
            >
              <div className="w-10 h-10 rounded-lg bg-white/[0.04] border border-white/[0.04] flex items-center justify-center group-hover:bg-orange-500/[0.1] group-hover:border-orange-500/20 transition-all duration-200">
                <item.icon className="w-[18px] h-[18px] text-gray-500 group-hover:text-orange-400 transition-colors duration-200" />
              </div>
              <span className="flex-1 text-left text-sm font-medium text-gray-300 group-hover:text-white transition-colors">{item.label}</span>
              <ChevronRight className="w-4 h-4 text-gray-700 group-hover:text-gray-400 transition-colors" />
            </button>
          ))}
        </div>
      </>
    );
  };

  const renderSectionRow = (
    sectionKey: string,
    opts: { draggable?: boolean; index?: number; isDuplicate?: boolean } = {},
  ) => {
    const def = getSectionDef(sectionKey);
    if (!def) return null;
    const baseKey = getBaseKey(sectionKey);
    const isVisible = get(`sections.${sectionKey}_visible`, "true") !== "false";
    const canDuplicate = Boolean(def.duplicable);
    const isDup = opts.isDuplicate || sectionKey !== baseKey;
    const isDragTarget = opts.draggable && dragOver === opts.index && dragFrom !== opts.index;

    return (
      <div
        key={sectionKey}
        onClick={() => setSidebarView({ level: "edit", sectionKey })}
        className={`group flex items-center gap-3 px-4 py-3 border-b border-white/[0.04] hover:bg-white/[0.03] cursor-pointer transition-colors ${
          isDragTarget ? "bg-orange-500/10 border-orange-500/30" : ""
        }`}
        draggable={opts.draggable}
        onDragStart={opts.draggable && opts.index !== undefined ? (event) => {
          setDragFrom(opts.index!);
          event.dataTransfer.effectAllowed = "move";
        } : undefined}
        onDragOver={opts.draggable && opts.index !== undefined ? (event) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          setDragOver(opts.index!);
        } : undefined}
        onDragLeave={opts.draggable ? () => setDragOver(null) : undefined}
        onDrop={opts.draggable && opts.index !== undefined ? (event) => {
          event.preventDefault();
          const targetIndex=opts.index;
          if (dragFrom !== null && targetIndex!==undefined && dragFrom>=0 && dragFrom<sectionOrder.length && dragFrom !== targetIndex) {
            const newOrder = [...sectionOrder];
            const [moved] = newOrder.splice(dragFrom, 1);
            newOrder.splice(targetIndex, 0, moved);
            updateSectionOrder(newOrder);
          }
          setDragFrom(null);
          setDragOver(null);
        } : undefined}
        onDragEnd={opts.draggable ? () => {
          setDragFrom(null);
          setDragOver(null);
        } : undefined}
      >
        {opts.draggable ? (
          <GripVertical className="w-3.5 h-3.5 text-gray-600 shrink-0 cursor-grab" />
        ) : (
          <Lock className="w-3.5 h-3.5 text-gray-700 shrink-0" />
        )}
        <def.icon className="w-4 h-4 text-gray-500 shrink-0" />
        <span className="flex-1 truncate text-sm font-medium text-gray-300">{def.label}</span>
        <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
          {canDuplicate && (
            <button
              onClick={(event) => {
                event.stopPropagation();
                handleDuplicateSection(sectionKey);
              }}
              className="p-1 rounded hover:bg-white/[0.06] transition-colors"
              title="Duplicar seção"
            >
              <Copy className="w-3.5 h-3.5 text-gray-500" />
            </button>
          )}
          {isDup && (
            <button
              onClick={(event) => {
                event.stopPropagation();
                handleRemoveSection(sectionKey);
              }}
              className="p-1 rounded hover:bg-red-500/10 transition-colors"
              title="Remover seção"
            >
              <Trash2 className="w-3.5 h-3.5 text-red-400" />
            </button>
          )}
        </div>
        {baseKey !== "pwa" && baseKey !== "extras" && (
          <button
            onClick={(event) => {
              event.stopPropagation();
              set(`sections.${sectionKey}_visible`, isVisible ? "false" : "true");
            }}
            className="p-1 rounded hover:bg-white/[0.06] transition-colors"
            title={isVisible ? "Ocultar seção" : "Mostrar seção"}
          >
            {isVisible ? (
              <Eye className="w-3.5 h-3.5 text-gray-500" />
            ) : (
              <EyeOff className="w-3.5 h-3.5 text-red-400" />
            )}
          </button>
        )}
        <ChevronRight className="w-3.5 h-3.5 text-gray-700 opacity-0 group-hover:opacity-100 transition-opacity" />
      </div>
    );
  };

  const renderSidebar = () => {
    const panelProps = { get, set, allSettings: draft };

    if (sidebarView.level === "sections") {
      return (
        <>
          <div className="px-4 py-3 border-b border-white/[0.06]">
            <h3 className="font-semibold text-sm text-white">App do Cliente</h3>
          </div>
          <div className="flex-1 overflow-y-auto overflow-x-hidden">
            {FIXED_TOP.map((section) => renderSectionRow(section.key, { draggable: false }))}
            {sectionOrder.map((key, index) => renderSectionRow(key, {
              draggable: true,
              index,
              isDuplicate: key !== getBaseKey(key),
            }))}

            {DUPLICABLE_SECTIONS.length > 0 && (
              <div className="relative px-3 py-2" ref={addMenuRef}>
                <button
                  onClick={() => setShowAddMenu(!showAddMenu)}
                  className="flex items-center gap-2 w-full py-2 px-3 rounded-lg border border-dashed border-white/[0.08] hover:border-orange-500/40 hover:bg-white/[0.03] transition-colors text-sm text-gray-500 hover:text-white"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Adicionar seção
                </button>
                {showAddMenu && (
                  <div className="absolute left-3 right-3 top-full mt-1 z-50 bg-[#111] border border-white/[0.08] rounded-lg shadow-xl p-1">
                    {DUPLICABLE_SECTIONS.map((section) => (
                      <button
                        key={section.key}
                        onClick={() => handleAddSection(section.key)}
                        className="flex items-center gap-2 w-full px-3 py-2 rounded-md text-sm hover:bg-white/[0.05] transition-colors text-left text-gray-300"
                      >
                        <section.icon className="w-3.5 h-3.5 text-gray-500" />
                        {section.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {FIXED_BOTTOM.map((section) => renderSectionRow(section.key, { draggable: false }))}

            <div className="px-4 py-3 border-t border-white/[0.06]">
              <button
                onClick={() => setSidebarView({ level: "theme-menu" })}
                className="flex items-center gap-3 w-full text-left py-2 px-3 rounded-lg hover:bg-white/[0.04] transition-colors"
              >
                <Settings className="w-4 h-4 text-gray-500" />
                <span className="text-sm font-medium text-gray-300 flex-1">Configurações do Tema</span>
                <ChevronRight className="w-3.5 h-3.5 text-gray-600" />
              </button>
            </div>
          </div>
        </>
      );
    }

    if (sidebarView.level === "edit") {
      const sectionKey = sidebarView.sectionKey;
      const baseKey = getBaseKey(sectionKey);
      const def = getSectionDef(sectionKey);
      const scopedGet = sectionKey !== baseKey
        ? (key: string, fallback: string = "") => key.startsWith(baseKey + ".")
          ? get(sectionKey + key.slice(baseKey.length), fallback)
          : get(key, fallback)
        : get;
      const scopedSet = sectionKey !== baseKey
        ? (key: string, value: string) => {
          if (key.startsWith(baseKey + ".")) set(sectionKey + key.slice(baseKey.length), value);
          else set(key, value);
        }
        : set;
      const scopedPanelProps = { get: scopedGet, set: scopedSet, allSettings: draft };

      return (
        <>
          <SectionHeader title={def?.label || ""} onBack={() => setSidebarView({ level: "sections" })} />
          <div className="flex-1 overflow-y-auto overflow-x-hidden" style={{ scrollbarWidth: "thin", scrollbarColor: "#333 transparent" }}>
            {baseKey === "loading" && <LoadingPanel {...scopedPanelProps} />}
            {baseKey === "hero" && <HeroPanel {...scopedPanelProps} />}
            {baseKey === "navbar" && <NavbarPanel {...scopedPanelProps} />}
            {baseKey === "footer" && <FooterPanel {...scopedPanelProps} />}
            {baseKey === "announcement" && <AnnouncementPanel {...scopedPanelProps} />}
            {baseKey === "pwa" && <PWAPanel {...scopedPanelProps} />}
          </div>
        </>
      );
    }

    if (sidebarView.level === "theme-menu") {
      return (
        <>
          <SectionHeader title="Configurações do Tema" onBack={() => setSidebarView({ level: "sections" })} />
          <div className="flex-1 overflow-y-auto overflow-x-hidden">
            {THEME_ITEMS.map((item) => (
              <button
                key={item.key}
                onClick={() => setSidebarView({ level: "theme-edit", themeKey: item.key })}
                className="flex items-center gap-3 w-full text-left px-4 py-4 border-b border-white/[0.04] hover:bg-white/[0.03] transition-colors group"
              >
                <item.icon className="w-4 h-4 text-gray-500" />
                <span className="text-sm text-gray-300 flex-1">{item.label}</span>
                <ChevronRight className="w-3.5 h-3.5 text-gray-700 opacity-0 group-hover:opacity-100 transition-opacity" />
              </button>
            ))}
          </div>
        </>
      );
    }

    if (sidebarView.level === "theme-edit") {
      const item = THEME_ITEMS.find((theme) => theme.key === sidebarView.themeKey);
      return (
        <>
          <SectionHeader title={item?.label || ""} onBack={() => setSidebarView({ level: "theme-menu" })} />
          <div className="flex-1 overflow-y-auto overflow-x-hidden" style={{ scrollbarWidth: "thin", scrollbarColor: "#333 transparent" }}>
            {sidebarView.themeKey === "colors" && <ColorsPanel {...panelProps} />}
            {sidebarView.themeKey === "typography" && <TypographyPanel {...panelProps} />}
            {sidebarView.themeKey === "buttons" && <ButtonsPanel {...panelProps} />}
          </div>
        </>
      );
    }

    return null;
  };

  const renderCustomizerContent = () => {
    const panelProps = { get, set, allSettings: draft };

    if (sidebarView.level === "overview") {
      return (
        <div className="min-w-0 space-y-4">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-primary" />
            <h3 className="text-sm font-bold text-foreground">Pronto para publicar</h3>
          </div>
          <p className="text-xs text-muted-foreground -mt-2">
            Revise pendências e aplique presets sem ocupar espaço fixo na tela.
          </p>
          <SmartChecklist title="Checklist do App do Cliente" items={clientChecklist} onSelect={openChecklistTarget} />
          <PresetPicker title="Presets rápidos" presets={CLIENT_PRESETS} onApply={setMany} />
        </div>
      );
    }

    if (sidebarView.level === "theme-edit") {
      const item = THEME_ITEMS.find((theme) => theme.key === sidebarView.themeKey);
      const impactItems = CLIENT_CONTROL_MAP
        .filter((control) => control.category === (sidebarView.themeKey === "colors" ? "appearance" : sidebarView.themeKey))
        .flatMap((control) => control.impact)
        .slice(0, 4);
      return (
        <div className="min-w-0 space-y-4">
          <div className="flex items-center gap-2">
            {item && <item.icon className="w-4 h-4 text-primary" />}
            <h3 className="text-sm font-bold text-foreground">{item?.label || "Tema"}</h3>
          </div>
          <p className="text-xs text-muted-foreground -mt-2">
            Ajuste a aparência do App do Cliente e acompanhe o resultado no preview.
          </p>
          <ImpactBadges items={impactItems} />
          {sidebarView.themeKey === "colors" && <ColorsPanel {...panelProps} />}
          {sidebarView.themeKey === "typography" && <TypographyPanel {...panelProps} />}
          {sidebarView.themeKey === "buttons" && <ButtonsPanel {...panelProps} />}
        </div>
      );
    }

    const sectionKey = sidebarView.level === "edit" ? sidebarView.sectionKey : "hero";
    const baseKey = getBaseKey(sectionKey);
    const def = getSectionDef(sectionKey);
    const impactItems = CLIENT_CONTROL_MAP
      .filter((control) => control.category === baseKey)
      .flatMap((control) => control.impact)
      .slice(0, 4);
    const scopedGet = sectionKey !== baseKey
      ? (key: string, fallback: string = "") => key.startsWith(baseKey + ".")
        ? get(sectionKey + key.slice(baseKey.length), fallback)
        : get(key, fallback)
      : get;
    const scopedSet = sectionKey !== baseKey
      ? (key: string, value: string) => {
        if (key.startsWith(baseKey + ".")) set(sectionKey + key.slice(baseKey.length), value);
        else set(key, value);
      }
      : set;
    const scopedPanelProps = { get: scopedGet, set: scopedSet, allSettings: draft };

    return (
      <div className="min-w-0 space-y-4">
        <div className="flex items-center gap-2">
          {def && <def.icon className="w-4 h-4 text-primary" />}
          <h3 className="text-sm font-bold text-foreground">{def?.label || "Seção"}</h3>
        </div>
        <p className="text-xs text-muted-foreground -mt-2">
          Edite esta parte da interface e veja o App do Cliente no iframe ao lado.
        </p>
        <ImpactBadges items={impactItems} />
        {baseKey === "loading" && <LoadingPanel {...scopedPanelProps} />}
        {baseKey === "hero" && <HeroPanel {...scopedPanelProps} />}
        {baseKey === "navbar" && <NavbarPanel {...scopedPanelProps} />}
        {baseKey === "footer" && <FooterPanel {...scopedPanelProps} />}
        {baseKey === "announcement" && <AnnouncementPanel {...scopedPanelProps} />}
        {baseKey === "pwa" && <PWAPanel {...scopedPanelProps} />}
      </div>
    );
  };

  const customizerTabs = [
    { key: "overview", label: "Pronto", icon: Sparkles, panelType: "overview" as const },
    ...THEME_ITEMS.map((item) => ({ ...item, panelType: "theme" as const })),
    ...FIXED_TOP.map((item) => ({ ...item, panelType: "section" as const })),
    ...sectionOrder
      .map((key) => {
        const section = getSectionDef(key);
        return section ? { ...section, key, panelType: "section" as const } : null;
      })
      .filter((item): item is SectionDef & { panelType: "section" } => Boolean(item)),
    ...FIXED_BOTTOM.map((item) => ({ ...item, panelType: "section" as const })),
  ];

  // iframe src: public customer app route via hash
  const previewSrc = appLink;

  const clientChecklist: ChecklistItem[] = [{
      id: "identity",
      label: "Identidade visual",
      description: get("theme.primary_color", "") && get("store_name", get("pwa_store_name", ""))
        ? "Cores e nome principal configurados."
        : "Defina nome, cores e logo para o app.",
      done: Boolean(get("theme.primary_color", "") && get("store_name", get("pwa_store_name", ""))),
      actionLabel: "Ajustar cores",
      target: "colors",
    },
{
      id: "seo",
      label: "Aparecer no Google",
      description: get("seo.title", "").length >= 30 && get("seo.description", "").length >= 80
        ? "Título e descrição estão utilizáveis."
        : "Complete título e descrição de busca.",
      done: get("seo.title", "").length >= 30 && get("seo.description", "").length >= 80,
      actionLabel: "Configurar SEO",
      target: "pwa",
    },
{
      id: "share",
      label: "Compartilhamento",
      description: get("seo.og_image", "") ? "Imagem social configurada." : "Adicione imagem para WhatsApp e redes.",
      done: Boolean(get("seo.og_image", "")),
      actionLabel: "Enviar imagem",
      target: "pwa",
    },
{
      id: "pwa",
      label: "App instalável",
      description: get("pwa_store_name", "") && get("pwa_store_icon", "") ? "Nome e ícone do app prontos." : "Defina nome e ícone do PWA.",
      done: Boolean(get("pwa_store_name", "") && get("pwa_store_icon", "")),
      actionLabel: "Configurar PWA",
      target: "pwa",
    }];

  const openChecklistTarget = (target: string) => {
    if (THEME_ITEMS.some((item) => item.key === target)) {
      setSidebarView({ level: "theme-edit", themeKey: target });
      return;
    }
    const section = SECTIONS.find((item) => item.key === target);
    if (section) setSidebarView({ level: "edit", sectionKey: target });
  };

  return (
    <div className="animate-in fade-in duration-500 flex h-full min-h-0 flex-col pb-16 md:pb-0">
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">App do Cliente</h1>
          <p className="text-sm text-muted-foreground">Agendamento, aparência e experiência do cliente no aplicativo.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hasChanges && (
            <span className="inline-flex h-10 items-center gap-2 rounded-full border border-amber-500/25 bg-amber-500/15 px-3 text-xs font-bold text-amber-500">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
              Não salvo
            </span>
          )}
          <button
            type="button"
            onClick={copyAppLink}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-input bg-card px-4 text-sm font-bold text-foreground transition-colors hover:bg-muted"
            title={appLink}
          >
            {linkCopied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
            {linkCopied ? "Copiado" : "Copiar link"}
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving || !hasChanges}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-bold text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            {isSaving ? "Salvando..." : "Salvar"}
          </button>
        </div>
      </div>

      <div className="grid min-h-0 gap-4 xl:grid-cols-[220px_minmax(0,1fr)_450px]">
        <nav className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-card p-2 sm:grid-cols-3 xl:flex xl:flex-col">
          {customizerTabs.map((tab) => {
            const TabIcon = tab.icon;
            const isActive = tab.panelType === "overview"
              ? sidebarView.level === "overview"
              : tab.panelType === "theme"
                ? sidebarView.level === "theme-edit" && sidebarView.themeKey === tab.key
                : sidebarView.level === "edit" && sidebarView.sectionKey === tab.key;
            return (
              <button
                key={`${tab.panelType}-${tab.key}`}
                onClick={() => {
                  if (tab.panelType === "overview") setSidebarView({ level: "overview" });
                  else if (tab.panelType === "theme") setSidebarView({ level: "theme-edit", themeKey: tab.key });
                  else setSidebarView({ level: "edit", sectionKey: tab.key });
                }}
                className={`flex h-11 items-center gap-2.5 rounded-lg px-3 text-left text-sm font-bold transition-colors ${
                  isActive
                    ? "bg-muted text-foreground"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                }`}
              >
                <TabIcon className={`w-4 h-4 shrink-0 ${isActive ? "text-primary" : ""}`} />
                {tab.label}
              </button>
            );
          })}
        </nav>

        <div className="min-w-0 rounded-lg border border-border bg-card p-3 sm:p-4">
          {renderCustomizerContent()}
        </div>

        <ResponsivePhonePreview>
          <iframe
            ref={iframeRef}
            src={previewSrc}
            className="border-0 block bg-background"
            style={RESPONSIVE_PHONE_IFRAME_STYLE}
            title="Preview do App do Cliente"
            onLoad={() => {
              if (iframeRef.current?.contentWindow && Object.keys(draft).length > 0) {
                iframeRef.current.contentWindow.postMessage(
                  { type: "store-customizer-preview", draft },
                  window.location.origin
                );
              }
            }}
          />
        </ResponsivePhonePreview>
      </div>
    </div>
  );
}
