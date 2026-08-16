import React, { useState, useCallback, useRef, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  useStoreCustomization,
  uploadStoreAsset,
  suggestPalette,
} from "../hooks/useStoreCustomization";
import { supabase } from "../lib/supabase";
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
import { apiUrl } from "../lib/apiUrl";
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

const DEFAULT_APP_DISPLAY_NAME = import.meta.env.VITE_APP_DISPLAY_NAME || "Artefact Ink";
const DEFAULT_APP_SHORT_NAME = import.meta.env.VITE_APP_SHORT_NAME || "Artefact";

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

const SECTIONS: SectionDef[] = [
  { key: "loading", label: "Tela de Carregamento", icon: Loader2, fixed: "top" },
  { key: "hero", label: "Banner Principal", icon: ImageIcon },
  { key: "booking", label: "Fluxo de Agendamento", icon: Calendar },
  { key: "navbar", label: "Barra de Navegação", icon: Navigation, fixed: "bottom" },
  { key: "footer", label: "Rodapé", icon: Type, fixed: "bottom" },
  { key: "extras", label: "Funcionalidades Extras", icon: ToggleRight, fixed: "bottom" },
  { key: "pwa", label: "PWA / App", icon: Download, fixed: "bottom" },
  { key: "review", label: "Avaliações", icon: Star, fixed: "bottom" },
  { key: "referral", label: "Indicação e Cashback", icon: Gift, fixed: "bottom" },
  { key: "announcement", label: "Banner de Anúncios", icon: Bell, fixed: "bottom" },
  { key: "feed", label: "Feed / Instagram", icon: ImageIcon, fixed: "bottom" },
];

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

const CATEGORIES: CategoryDef[] = [
  {
    key: "appearance", label: "Aparência", icon: Palette,
    items: [
      { key: "colors", label: "Cores", icon: Palette, panelType: "theme" },
      { key: "typography", label: "Tipografia", icon: Type, panelType: "theme" },
      { key: "buttons", label: "Visual e Botões", icon: ShoppingBag, panelType: "theme" },
    ],
  },
  {
    key: "content", label: "Conteúdo", icon: ImageIcon,
    items: [
      { key: "hero", label: "Banner Principal", icon: ImageIcon, panelType: "section" },
      { key: "loading", label: "Tela de Loading", icon: Loader2, panelType: "section" },
    ],
  },
  {
    key: "scheduling", label: "Agendamento", icon: Calendar,
    items: [
      { key: "booking", label: "Fluxo e Mensagens", icon: Calendar, panelType: "section" },
    ],
  },
  {
    key: "navigation", label: "Navegação", icon: Navigation,
    items: [
      { key: "navbar", label: "Barra de Navegação", icon: Navigation, panelType: "section" },
      { key: "footer", label: "Rodapé", icon: MapPin, panelType: "section" },
    ],
  },
  {
    key: "engagement", label: "Engajamento", icon: Star,
    items: [
      { key: "review", label: "Avaliações", icon: Star, panelType: "section" },
      { key: "referral", label: "Indicação e Cashback", icon: Gift, panelType: "section" },
    ],
  },
  {
    key: "marketing", label: "Marketing", icon: Megaphone,
    items: [
      { key: "announcement", label: "Banner de Anúncios", icon: Bell, panelType: "section" },
      { key: "feed", label: "Feed / Instagram", icon: ImageIcon, panelType: "section" },
    ],
  },
  {
    key: "advanced", label: "Avançado", icon: Settings,
    items: [
      { key: "extras", label: "SEO e Configurações", icon: Settings, panelType: "section" },
      { key: "pwa", label: "PWA / App da Loja", icon: Download, panelType: "section" },
    ],
  },
];

const CLIENT_CONTROL_MAP: CustomizerControlDefinition[] = [
  { key: "theme.primary_color", label: "Cor primária", category: "appearance", description: "Afeta botões, destaques e seleção no App do Cliente.", impact: ["app", "agendamento"], status: "connected" },
  { key: "booking.max_advance_days", label: "Prazo máximo", category: "booking", description: "Limita até quando o cliente pode agendar.", impact: ["agendamento"], status: "connected" },
  { key: "booking.show_prices", label: "Mostrar preços", category: "booking", description: "Controla a exibição de valores no fluxo público.", impact: ["sessões"], status: "connected" },
  { key: "navbar.tab_order", label: "Ordem da navegação", category: "navbar", description: "Controla a navegação inferior do cliente.", impact: ["rodapé"], status: "connected" },
  { key: "seo.title", label: "Título SEO", category: "pwa", description: "Aparece no Google e no compartilhamento.", impact: ["google"], status: "connected" },
  { key: "seo.og_image", label: "Imagem social", category: "pwa", description: "Aparece ao compartilhar o link.", impact: ["whatsapp", "redes"], status: "connected" },
  { key: "pwa_store_icon", label: "Ícone PWA", category: "pwa", description: "Aparece quando o App do Cliente é instalado.", impact: ["app instalado"], status: "connected" },
];

const CLIENT_PRESETS: PresetAction[] = [
  {
    id: "ready-google",
    label: "App do Cliente pronto para Google",
    description: "Ativa indexação, SEO base, PWA e compartilhamento.",
    values: {
      "seo.robots": "index,follow",
      "pwa.install_prompt_enabled": "true",
      "booking.show_prices": "true",
      "booking.show_duration": "true",
      "booking.allow_no_preference": "true",
    },
  },
  {
    id: "simple-booking",
    label: "Agendamento simples",
    description: "Fluxo direto com preço, duração e até 30 dias de agenda.",
    values: {
      "booking.max_advance_days": "30",
      "booking.max_open_appointments": "2",
      "booking.slot_interval": "30",
      "booking.show_prices": "true",
      "booking.show_duration": "true",
    },
  },
  {
    id: "conversion",
    label: "Conversão forte",
    description: "Mantém avaliações, indicação, WhatsApp e banner disponíveis.",
    values: {
      "review.enabled": "true",
      "referral.enabled": "true",
      "extras.whatsapp_float": "true",
      "announcement.dismissible": "true",
    },
  },
  {
    id: "private-test",
    label: "Modo teste privado",
    description: "Oculta do Google enquanto ajusta conteúdo e identidade.",
    values: {
      "seo.robots": "noindex,nofollow",
      "announcement.enabled": "false",
      "pwa.install_prompt_enabled": "false",
    },
  },
];

const TIME_OPTIONS = Array.from({ length: 49 }, (_, index) => {
  const minutes = index * 30;
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  const value = `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
  return { value, label: value };
});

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
        <TextField label="Subtítulo" value={get("loading.subtitle", "Arte, cuidado e precisão em cada sessão.")} onChange={(v) => set("loading.subtitle", v)} />
      </CollapsibleGroup>
      <CollapsibleGroup title="Configuração">
        <TextField label="Duração (ms)" value={get("loading.duration", "2000")} onChange={(v) => set("loading.duration", v)} type="number" />
        <ColorField label="Cor de fundo" value={get("loading.bg_color", "#000000")} onChange={(v) => set("loading.bg_color", v)} allSettings={allSettings} />
      </CollapsibleGroup>
    </div>
  );
}

function HeroPanel({ get, set, allSettings }: PanelProps) {
  return (
    <div className="space-y-3">
      <CollapsibleGroup title="Conteúdo" defaultOpen={true}>
        <TextField label="Título" value={get("hero.title", "Envie sua ideia")} onChange={(v) => set("hero.title", v)} />
        <TextField label="Subtítulo" value={get("hero.subtitle", "Escolha artista, projeto e data para iniciar sua consulta.")} onChange={(v) => set("hero.subtitle", v)} multiline />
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

function BookingPanel({ get, set }: PanelProps) {
  return (
    <div className="space-y-3">
      <CollapsibleGroup title="Regras de Agendamento" defaultOpen={true}>
        <div className="py-2">
          <Label className="text-[13px] text-gray-400 mb-2 block font-medium">Dias máx. para agendar</Label>
          <CustomDropdown value={get("booking.max_advance_days", "30")} onChange={(v) => set("booking.max_advance_days", v)} options={[
            { value: "7", label: "7 dias" },
            { value: "14", label: "14 dias" },
            { value: "30", label: "30 dias" },
            { value: "60", label: "60 dias" },
          ]} />
        </div>
        <div className="py-2">
          <Label className="text-[13px] text-gray-400 mb-2 block font-medium">Máx. agendamentos abertos</Label>
          <CustomDropdown value={get("booking.max_open_appointments", "2")} onChange={(v) => set("booking.max_open_appointments", v)} options={[
            { value: "1", label: "1" },
            { value: "2", label: "2" },
            { value: "3", label: "3" },
            { value: "5", label: "5" },
          ]} />
        </div>
        <div className="py-2">
          <Label className="text-[13px] text-gray-400 mb-2 block font-medium">Intervalo entre slots (min)</Label>
          <CustomDropdown value={get("booking.slot_interval", "30")} onChange={(v) => set("booking.slot_interval", v)} options={[
            { value: "15", label: "15 min" },
            { value: "20", label: "20 min" },
            { value: "30", label: "30 min" },
            { value: "40", label: "40 min" },
            { value: "60", label: "60 min" },
          ]} />
        </div>
      </CollapsibleGroup>
      <CollapsibleGroup title="Opções">
        <FeatureToggleCard
          label="Mostrar preços"
          description="Exibe o valor das sessões antes da confirmação."
          checked={get("booking.show_prices", "true") !== "false"}
          onChange={(v) => set("booking.show_prices", v ? "true" : "false")}
          impact={["sessões", "checkout"]}
        />
        <FeatureToggleCard
          label="Mostrar duração"
          description="Mostra o tempo estimado de cada sessão no fluxo."
          checked={get("booking.show_duration", "true") !== "false"}
          onChange={(v) => set("booking.show_duration", v ? "true" : "false")}
          impact={["sessões"]}
        />
        <FeatureToggleCard
          label="Permitir sem preferência"
          description="Cliente pode escolher horário sem definir profissional específico."
          checked={get("booking.allow_no_preference", "true") !== "false"}
          onChange={(v) => set("booking.allow_no_preference", v ? "true" : "false")}
          impact={["profissional"]}
        />
      </CollapsibleGroup>
      <CollapsibleGroup title="Cancelamento e Remarcação">
        <TextField label="Antecedência mín. para cancelar (horas)" value={get("booking.cancellation_hours", "0")} onChange={(v) => set("booking.cancellation_hours", v)} type="number" />
        <TextField label="Antecedência mín. para remarcar (horas)" value={get("booking.reschedule_hours", "0")} onChange={(v) => set("booking.reschedule_hours", v)} type="number" />
      </CollapsibleGroup>
      <CollapsibleGroup title="Dias Fechados">
        {["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"].map((day, i) => (
          <div key={i} className="flex items-center justify-between py-1">
            <span className="text-sm">{day}</span>
            <Switch
              checked={!(get("booking.closed_days", "0")).split(",").includes(String(i))}
              onCheckedChange={(v) => {
                const current = get("booking.closed_days", "0").split(",").filter(Boolean);
                const updated = v ? current.filter((d) => d !== String(i)) : [...current, String(i)];
                set("booking.closed_days", updated.join(","));
              }}
            />
          </div>
        ))}
      </CollapsibleGroup>
      <CollapsibleGroup title="Horário de Funcionamento Padrão">
        <div className="flex items-center gap-2 py-1">
          <div className="flex-1">
            <Label className="text-[12px] text-gray-400 mb-1.5 block font-medium">Abertura</Label>
            <CustomDropdown value={get("booking.default_start_time", "08:00")} onChange={(v) => set("booking.default_start_time", v)} options={TIME_OPTIONS} />
          </div>
          <div className="flex-1">
            <Label className="text-[12px] text-gray-400 mb-1.5 block font-medium">Fechamento</Label>
            <CustomDropdown value={get("booking.default_end_time", "19:00")} onChange={(v) => set("booking.default_end_time", v)} options={TIME_OPTIONS} />
          </div>
        </div>
        <div className="flex items-center gap-2 py-1">
          <div className="flex-1">
            <Label className="text-[12px] text-gray-400 mb-1.5 block font-medium">Início Intervalo</Label>
            <CustomDropdown value={get("booking.default_break_start", "12:00")} onChange={(v) => set("booking.default_break_start", v)} options={TIME_OPTIONS} />
          </div>
          <div className="flex-1">
            <Label className="text-[12px] text-gray-400 mb-1.5 block font-medium">Fim Intervalo</Label>
            <CustomDropdown value={get("booking.default_break_end", "13:00")} onChange={(v) => set("booking.default_break_end", v)} options={TIME_OPTIONS} />
          </div>
        </div>
        <p className="text-[10px] text-muted-foreground mt-1 flex items-center gap-1"><Info className="w-3 h-3" /> Usado quando o artista não tem agenda individual.</p>
      </CollapsibleGroup>
      <CollapsibleGroup title="Restrições Avançadas">
        <TextField label="Antecedência mín. para agendar (horas)" value={get("booking.min_advance_hours", "0")} onChange={(v) => set("booking.min_advance_hours", v)} type="number" />
        <div className="flex items-center justify-between py-2">
          <span className="text-sm">Bloquear agendamento no mesmo dia</span>
          <Switch checked={get("booking.block_same_day", "false") === "true"} onCheckedChange={(v) => set("booking.block_same_day", v ? "true" : "false")} />
        </div>
        <TextField label="Máx. agendamentos por artista/dia (0 = ilimitado)" value={get("booking.max_per_barber_day", "0")} onChange={(v) => set("booking.max_per_barber_day", v)} type="number" />
      </CollapsibleGroup>
      <CollapsibleGroup title="Textos dos Botões">
        <p className="text-[10px] text-muted-foreground mb-2 flex items-center gap-1"><Info className="w-3 h-3" /> Textos exibidos nos botões de seleção em cascata quando nenhum item está selecionado.</p>
        <TextField label="Botão de unidade" value={get("booking.label_unit", "")} onChange={(v) => set("booking.label_unit", v)} placeholder="Selecionar unidade" />
        <TextField label="Botão de profissional" value={get("booking.label_barber", "")} onChange={(v) => set("booking.label_barber", v)} placeholder="Escolher artista" />
        <TextField label="Botão de projeto" value={get("booking.label_service", "")} onChange={(v) => set("booking.label_service", v)} placeholder="Selecionar tipo de projeto" />
        <TextField label="Botão de data/hora" value={get("booking.label_datetime", "")} onChange={(v) => set("booking.label_datetime", v)} placeholder="Selecionar data e hora" />
        <TextField label="Botão de agendar" value={get("booking.label_submit", "")} onChange={(v) => set("booking.label_submit", v)} placeholder="Enviar ideia" />
      </CollapsibleGroup>
      <CollapsibleGroup title="Títulos dos Modais">
        <p className="text-[10px] text-muted-foreground mb-2 flex items-center gap-1"><Info className="w-3 h-3" /> Títulos exibidos no topo de cada modal de seleção.</p>
        <TextField label="Modal de unidade" value={get("booking.modal_title_unit", "")} onChange={(v) => set("booking.modal_title_unit", v)} placeholder="Escolha uma unidade" />
        <TextField label="Modal de profissional" value={get("booking.modal_title_barber", "")} onChange={(v) => set("booking.modal_title_barber", v)} placeholder="Escolha um artista" />
        <TextField label="Modal de projeto" value={get("booking.modal_title_service", "")} onChange={(v) => set("booking.modal_title_service", v)} placeholder="Escolha o tipo de projeto" />
        <TextField label="Modal de calendário" value={get("booking.modal_title_calendar", "")} onChange={(v) => set("booking.modal_title_calendar", v)} placeholder="Data do agendamento" />
      </CollapsibleGroup>
      <CollapsibleGroup title="Mensagens Personalizadas">
        <TextField label="Mensagem de confirmação" value={get("booking.confirmation_message", "")} onChange={(v) => set("booking.confirmation_message", v)} multiline placeholder="Ex: Recebemos sua ideia! Chegue 10min antes da consulta." />
      </CollapsibleGroup>
      <CollapsibleGroup title="Contato">
        <TextField label="WhatsApp" value={get("contact.whatsapp", "")} onChange={(v) => set("contact.whatsapp", v)} placeholder="5511999999999" />
        <TextField label="Telefone" value={get("contact.phone", "")} onChange={(v) => set("contact.phone", v)} placeholder="(11) 3456-7890" />
        <TextField label="Instagram" value={get("contact.instagram", "")} onChange={(v) => set("contact.instagram", v)} placeholder="https://instagram.com/..." />
      </CollapsibleGroup>
      <CollapsibleGroup title="Confirmação e Sucesso">
        <TextField label="Título de sucesso" value={get("booking.success_title", "")} onChange={(v) => set("booking.success_title", v)} placeholder="Consulta Confirmada!" />
        <div className="flex items-center justify-between py-2">
          <div>
            <span className="text-sm">Lembrete de horário</span>
            <p className="text-[10px] text-muted-foreground mt-0.5">Aviso visual na tela de agendamento.</p>
          </div>
          <Switch checked={get("reminder.enabled", "true") !== "false"} onCheckedChange={(v) => set("reminder.enabled", v ? "true" : "false")} />
        </div>
        <TextField label="Texto do lembrete" value={get("reminder.title", "")} onChange={(v) => set("reminder.title", v)} placeholder="Lembrete: Você tem horário hoje!" />
        <ColorField label="Cor de fundo dos cards" value={get("theme.card_bg_color", "")} onChange={(v) => set("theme.card_bg_color", v)} />
      </CollapsibleGroup>
      <CollapsibleGroup title="Textos de Login">
        <TextField label="Prompt do Histórico" value={get("auth.historico_prompt", "")} onChange={(v) => set("auth.historico_prompt", v)} placeholder="Faça login para ver seu histórico" />
        <TextField label="Prompt do Perfil" value={get("auth.perfil_prompt", "")} onChange={(v) => set("auth.perfil_prompt", v)} placeholder="Faça login para acessar seu perfil" />
        <TextField label="Botão de login" value={get("auth.login_button", "")} onChange={(v) => set("auth.login_button", v)} placeholder="Entrar com Google" />
      </CollapsibleGroup>
    </div>
  );
}

function NavbarPanel({ get, set, allSettings }: PanelProps) {
  const TABS = [
    { key: "agendar", defaultLabel: "Agendar", icon: Calendar },
    { key: "historico", defaultLabel: "Histórico", icon: Navigation },
    { key: "feed", defaultLabel: "Feed", icon: ImageIcon },
    { key: "planos", defaultLabel: "Planos", icon: Star },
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

function ExtrasPanel({ get, set }: PanelProps) {
  return (
    <div className="space-y-3">
      <CollapsibleGroup title="WhatsApp Flutuante" defaultOpen={true}>
        <div className="flex items-center justify-between py-2">
          <span className="text-sm">Mostrar botão flutuante</span>
          <Switch checked={get("extras.whatsapp_float", "true") !== "false"} onCheckedChange={(v) => set("extras.whatsapp_float", v ? "true" : "false")} />
        </div>
        <TextField label="Número do WhatsApp" value={get("extras.whatsapp_number", "")} onChange={(v) => set("extras.whatsapp_number", v)} placeholder="5511999999999" />
        <TextField label="Mensagem padrão" value={get("extras.whatsapp_message", "Olá! Gostaria de agendar um horário.")} onChange={(v) => set("extras.whatsapp_message", v)} />
      </CollapsibleGroup>
      <CollapsibleGroup title="SEO">
        <TextField label="Título da página" value={get("seo.title", "")} onChange={(v) => set("seo.title", v)} placeholder={`${DEFAULT_APP_DISPLAY_NAME} — ERP`} />
        <TextField label="Meta description" value={get("seo.description", "")} onChange={(v) => set("seo.description", v)} multiline placeholder="Estúdio de tattoo autoral na região..." />
      </CollapsibleGroup>
      <CollapsibleGroup title="Migração de Clientes">
        <div className="flex items-center justify-between py-2">
          <div>
            <span className="text-sm">Migração de clientes legados</span>
            <p className="text-[10px] text-muted-foreground mt-0.5">
              Exibe "Já é cliente?" no login do App do Cliente.<br/>
              Desative quando a migração estiver concluída.
            </p>
          </div>
          <Switch checked={get("auth.legacy_migration_enabled", "true") !== "false"} onCheckedChange={(v) => set("auth.legacy_migration_enabled", v ? "true" : "false")} />
        </div>
      </CollapsibleGroup>
      <CollapsibleGroup title="Marca d'água">
        <div className="flex items-center justify-between py-2">
          <div>
            <span className="text-sm">Powered by VINNX</span>
            <p className="text-[10px] text-muted-foreground mt-0.5">
              Exibe a marca VINNX no rodapé do perfil do cliente.
            </p>
          </div>
          <Switch checked={get("branding.show_powered_by", "true") !== "false"} onCheckedChange={(v) => set("branding.show_powered_by", v ? "true" : "false")} />
        </div>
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

function FeedPanel({ get, set }: PanelProps) {
  const toast = useToast();
  const navigate = useNavigate();
  const [posts, setPosts] = useState<any[]>([]);
  const [media, setMedia] = useState<any[]>([]);
  const [mappings, setMappings] = useState<any[]>([]);
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [events, setEvents] = useState<any[]>([]);
  const [saved, setSaved] = useState<any[]>([]);
  const [feedAppointments, setFeedAppointments] = useState<any[]>([]);
  const [connection, setConnection] = useState<any>(null);
  const [services, setServices] = useState<any[]>([]);
  const [technicians, setBarbers] = useState<any[]>([]);
  const [units, setUnits] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [instagramModalOpen, setInstagramModalOpen] = useState(false);
  const [instagramConnectLoading, setInstagramConnectLoading] = useState(false);
  const [instagramConnectError, setInstagramConnectError] = useState("");
  const [form, setForm] = useState({
    id: "",
    caption: "",
    mediaUrl: "",
    type: "image",
    status: "published",
    category: "geral",
    ctaLabel: "Agendar esse estilo",
    serviceId: "",
    technicianId: "",
    unitId: "",
    pinned: false,
  });

  const loadFeedAdmin = useCallback(async () => {
    setLoading(true);
    try {
      const [postsRes, mediaRes, mappingsRes, campaignsRes, eventsRes, savedRes, appointmentsRes, connectionRes, servicesRes, barbersRes, unitsRes] = await Promise.all([
        supabase.from("feed_posts").select("*").order("pinned", { ascending: false }).order("publishedAt", { ascending: false }).limit(80),
        supabase.from("feed_post_media").select("*").order("position", { ascending: true }),
        supabase.from("feed_post_mappings").select("*"),
        supabase.from("feed_campaign_drafts").select("*").order("createdAt", { ascending: false }).limit(20),
        supabase.from("feed_events").select("*").order("createdAt", { ascending: false }).limit(1000),
        supabase.from("client_saved_inspirations").select("*").order("createdAt", { ascending: false }).limit(1000),
        supabase.from("calendar_events").select("id,feedPostId,feedSource,finalPrice,status,createdAt").not("feedPostId", "is", null).limit(1000),
        supabase.from("instagram_connections").select("id,username,status,lastSyncAt,lastError,updatedAt").order("updatedAt", { ascending: false }).limit(1),
        supabase.from("services").select("id,name,active").eq("active", true),
        supabase.from("users").select("id,name,role").eq("role", "BARBER"),
        supabase.from("units").select("id,name,status").eq("status", "active"),
      ]);
      const loadError = [postsRes, mediaRes, mappingsRes, campaignsRes, eventsRes, savedRes, appointmentsRes, connectionRes, servicesRes, barbersRes, unitsRes]
        .find((result) => result.error)?.error;
      if (loadError) throw loadError;
      setPosts(postsRes.data || []);
      setMedia(mediaRes.data || []);
      setMappings(mappingsRes.data || []);
      setCampaigns(campaignsRes.data || []);
      setEvents(eventsRes.data || []);
      setSaved(savedRes.data || []);
      setFeedAppointments(appointmentsRes.data || []);
      setConnection(connectionRes.data?.[0] || null);
      setServices(servicesRes.data || []);
      setBarbers(barbersRes.data || []);
      setUnits(unitsRes.data || []);
    } catch (err: any) {
      toast.error("Feed indisponível", err.message || "Execute a migração do Feed no Supabase.");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => { loadFeedAdmin(); }, [loadFeedAdmin]);

  const getAuthHeaders = async () => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ? { Authorization: `Bearer ${data.session.access_token}` } : {};
  };

  const resetForm = () => setForm({
    id: "",
    caption: "",
    mediaUrl: "",
    type: "image",
    status: "published",
    category: "geral",
    ctaLabel: "Agendar esse estilo",
    serviceId: "",
    technicianId: "",
    unitId: "",
    pinned: false,
  });

  const editPost = (post: any) => {
    const mapping = mappings.find((item) => item.postId === post.id);
    setForm({
      id: post.id,
      caption: post.caption || "",
      mediaUrl: post.mediaUrl || media.find((item) => item.postId === post.id)?.url || "",
      type: post.type || "image",
      status: post.status || "published",
      category: post.category || "geral",
      ctaLabel: post.ctaLabel || "Agendar esse estilo",
      serviceId: mapping?.serviceId || "",
      technicianId: mapping?.technicianId || mapping?.barberId || "",
      unitId: mapping?.unitId || "",
      pinned: !!post.pinned,
    });
  };

  const savePost = async () => {
    if (!form.caption.trim() && !form.mediaUrl.trim()) {
      toast.error("Post incompleto", "Adicione legenda ou mídia.");
      return;
    }
    setLoading(true);
    try {
      const payload = {
        source: "manual",
        type: form.type,
        status: form.status,
        caption: form.caption,
        shortCaption: form.caption.length > 150 ? `${form.caption.slice(0, 147)}...` : form.caption,
        mediaUrl: form.mediaUrl || null,
        thumbnailUrl: form.mediaUrl || null,
        category: form.category,
        ctaLabel: form.ctaLabel || "Agendar esse estilo",
        pinned: form.pinned,
        updatedAt: new Date().toISOString(),
      };
      const postRows = await supabase
        .from("feed_posts")
        .upsert(form.id ? { ...payload, id: form.id } : payload)
        .select("*");
      if (postRows.error) throw postRows.error;
      const postId = postRows.data?.[0]?.id || form.id;
      if (!postId) throw new Error("Não foi possível salvar o post.");

      const deleteMediaRes = await supabase.from("feed_post_media").delete().eq("postId", postId);
      if (deleteMediaRes.error) throw deleteMediaRes.error;
      if (form.mediaUrl) {
        const insertMediaRes = await supabase.from("feed_post_media").insert({
          postId,
          mediaType: form.type === "video" ? "video" : "image",
          url: form.mediaUrl,
          thumbnailUrl: form.type === "video" ? null : form.mediaUrl,
          position: 0,
        });
        if (insertMediaRes.error) throw insertMediaRes.error;
      }

      const deleteMappingRes = await supabase.from("feed_post_mappings").delete().eq("postId", postId);
      if (deleteMappingRes.error) throw deleteMappingRes.error;
      if (form.serviceId || form.technicianId || form.unitId) {
        const insertMappingRes = await supabase.from("feed_post_mappings").insert({
          postId,
          serviceId: form.serviceId || null,
          barberId: form.technicianId || null,
          unitId: form.unitId || null,
          confidence: 1,
          source: "manual",
        });
        if (insertMappingRes.error) throw insertMappingRes.error;
      }
      toast.success("Feed", "Post salvo.");
      resetForm();
      await loadFeedAdmin();
    } catch (err: any) {
      toast.error("Erro ao salvar", err.message);
    } finally {
      setLoading(false);
    }
  };

  const deletePost = async (id: string) => {
    if (!confirm("Remover este post do Feed?")) return;
    const { error } = await supabase.from("feed_posts").delete().eq("id", id);
    if (error) toast.error("Erro", error.message);
    else {
      toast.success("Feed", "Post removido.");
      loadFeedAdmin();
    }
  };

  const metricFor = (postId: string, type: string) => events.filter((item) => item.postId === postId && item.eventType === type).length;
  const savedFor = (postId: string) => saved.filter((item) => item.postId === postId).length;
  const totalScheduleComplete = events.filter((item) => item.eventType === "schedule_complete").length;
  const appointmentRevenueFor = (postId: string) =>
    feedAppointments
      .filter((item) => item.feedPostId === postId && item.status !== "cancelled")
      .reduce((sum, item) => sum + Number(item.finalPrice || 0), 0);
  const totalFeedRevenue = feedAppointments
    .filter((item) => item.status !== "cancelled")
    .reduce((sum, item) => sum + Number(item.finalPrice || 0), 0);

  const runAi = async (postId: string) => {
    setLoading(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(apiUrl("/api/feed?action=ai-suggest"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({ postId }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Falha ao gerar IA");
      toast.success("IA aplicada", "Categoria, CTA e rascunho foram atualizados.");
      loadFeedAdmin();
    } catch (err: any) {
      toast.error("Erro na IA", err.message);
    } finally {
      setLoading(false);
    }
  };

  const connectInstagram = async () => {
    setInstagramConnectLoading(true);
    setInstagramModalOpen(false);
    setInstagramConnectError("");
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(apiUrl("/api/feed?action=instagram-auth-url"), { headers });
      const contentType = res.headers.get("content-type") || "";
      const body = contentType.includes("application/json") ? await res.json().catch(() => ({})) : {};
      if (!res.ok) throw new Error(body.error || "Não foi possível iniciar conexão.");
      if (!body.url || typeof body.url !== "string") {
        throw new Error("A conexão com Instagram ainda não está ativa neste ambiente.");
      }
      window.location.assign(body.url);
    } catch (err: any) {
      const message = err.message || "Não foi possível iniciar conexão.";
      setInstagramConnectError(`${message} Use "Validar integração" para ver as variáveis e a URL de retorno esperada.`);
      setInstagramModalOpen(true);
      toast.error("Instagram", message);
    } finally {
      setInstagramConnectLoading(false);
    }
  };

  const syncInstagram = async () => {
    setLoading(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(apiUrl("/api/feed?action=instagram-sync"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Falha ao sincronizar Instagram.");
      toast.success("Instagram", `${body.synced || 0} post(s) sincronizados.`);
      loadFeedAdmin();
    } catch (err: any) {
      toast.error("Instagram", err.message);
    } finally {
      setLoading(false);
    }
  };

  const approveCampaign = async (campaignId: string) => {
    setLoading(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(apiUrl("/api/feed?action=approve-campaign"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({ campaignId }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Falha ao enviar push.");
      toast.success("Campanha enviada", `${body.push?.sent || 0} envio(s).`);
      loadFeedAdmin();
    } catch (err: any) {
      toast.error("Campanha", err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-3">
      <CollapsibleGroup title="Geral" defaultOpen={true}>
        <div className="flex items-center justify-between py-2">
          <div>
            <span className="text-sm">Mostrar aba Feed</span>
            <p className="text-[10px] text-muted-foreground mt-0.5">Controla a aba na navegação inferior do PWA público.</p>
          </div>
          <Switch checked={get("navbar.tab_feed_visible", "true") !== "false"} onCheckedChange={(v) => set("navbar.tab_feed_visible", v ? "true" : "false")} />
        </div>
        <TextField label="Nome da aba" value={get("navbar.tab_feed_label", "")} onChange={(v) => set("navbar.tab_feed_label", v)} placeholder="Feed" />
      </CollapsibleGroup>

      <CollapsibleGroup title="Instagram oficial" defaultOpen>
        <div className="rounded-lg border border-white/10 bg-white/[0.03] p-3 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-white">{connection?.username ? `@${connection.username}` : "Nenhuma conta conectada"}</p>
              <p className="text-[11px] text-muted-foreground">{connection?.status === "connected" ? "Conectada" : "Ainda não conectada"}{connection?.lastSyncAt ? ` • ${new Date(connection.lastSyncAt).toLocaleString("pt-BR")}` : ""}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" onClick={() => navigate("/integracoes/instagram-feed")} className="gap-1">
                <Check className="w-3.5 h-3.5" /> Validar integração
              </Button>
              <Button type="button" variant="secondary" size="sm" onClick={connectInstagram} disabled={instagramConnectLoading}>
                {instagramConnectLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : connection?.status === "connected" ? "Trocar conta" : "Conectar"}
              </Button>
              <Button type="button" variant="secondary" size="sm" onClick={syncInstagram} disabled={loading || connection?.status !== "connected"} className="gap-1">
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> Sincronizar
              </Button>
            </div>
          </div>
          {connection?.lastError && <p className="text-xs text-red-400">{connection.lastError}</p>}
        </div>
      </CollapsibleGroup>

      <Modal
        open={instagramModalOpen}
        onClose={() => setInstagramModalOpen(false)}
        title="Instagram indisponível"
        description="Não foi possível abrir a autorização do Instagram agora."
        icon={<Instagram className="h-5 w-5 text-pink-400" />}
        size="sm"
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setInstagramModalOpen(false)}>Fechar</Button>
            <Button type="button" onClick={connectInstagram} disabled={instagramConnectLoading} className="gap-2">
              {instagramConnectLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Tentar novamente
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 flex-shrink-0 text-amber-300" />
              <div>
                <p className="text-sm font-semibold text-amber-100">Conexão não iniciada</p>
                <p className="mt-1 text-xs leading-5 text-amber-100/80">{instagramConnectError || "O Instagram não retornou uma autorização válida."}</p>
              </div>
            </div>
          </div>
          <div className="rounded-lg border border-white/10 bg-white/[0.03] p-3 text-xs leading-5 text-muted-foreground">
            Quando a integração estiver ativa, clicar em <span className="font-semibold text-white">Conectar Instagram</span> abre diretamente a tela oficial de autorização.
          </div>
        </div>
      </Modal>

      <CollapsibleGroup title={form.id ? "Editar post" : "Criar post manual"} defaultOpen>
        <Textarea value={form.caption} onChange={(e) => setForm((f) => ({ ...f, caption: e.target.value }))} placeholder="Legenda do post..." className="min-h-[88px]" />
        <ImageUploadField label="Imagem do post" value={form.mediaUrl} onChange={(v) => setForm((f) => ({ ...f, mediaUrl: v }))} path="feed" />
        <div className="grid grid-cols-2 gap-2">
          <CustomDropdown value={form.type} onChange={(v) => setForm((f) => ({ ...f, type: v }))} options={[{ value: "image", label: "Imagem" }, { value: "video", label: "Vídeo" }, { value: "carousel", label: "Carrossel" }]} />
          <CustomDropdown value={form.status} onChange={(v) => setForm((f) => ({ ...f, status: v }))} options={[{ value: "published", label: "Publicado" }, { value: "draft", label: "Rascunho" }, { value: "hidden", label: "Oculto" }]} />
        </div>
        <CustomDropdown value={form.category} onChange={(v) => setForm((f) => ({ ...f, category: v }))} options={[
          { value: "geral", label: "Inspiração" }, { value: "corte", label: "Tattoo" }, { value: "barba", label: "Flash" },
          { value: "transformacao", label: "Projeto" }, { value: "promocao", label: "Promoção" }, { value: "plano", label: "Plano" },
          { value: "sobrancelha", label: "Fine line" }, { value: "quimica", label: "Colorida" },
        ]} />
        <Input value={form.ctaLabel} onChange={(e) => setForm((f) => ({ ...f, ctaLabel: e.target.value }))} placeholder="Texto do CTA" />
        <div className="grid grid-cols-1 gap-2">
          <CustomDropdown value={form.serviceId || "__none__"} onChange={(v) => setForm((f) => ({ ...f, serviceId: v === "__none__" ? "" : v }))} options={[{ value: "__none__", label: "Sem sessão vinculada" }, ...services.map((s) => ({ value: s.id, label: s.name }))]} />
          <CustomDropdown value={form.technicianId || "__none__"} onChange={(v) => setForm((f) => ({ ...f, technicianId: v === "__none__" ? "" : v }))} options={[{ value: "__none__", label: "Sem profissional vinculado" }, ...technicians.map((b) => ({ value: b.id, label: b.name }))]} />
          <CustomDropdown value={form.unitId || "__none__"} onChange={(v) => setForm((f) => ({ ...f, unitId: v === "__none__" ? "" : v }))} options={[{ value: "__none__", label: "Sem unidade vinculada" }, ...units.map((u) => ({ value: u.id, label: u.name }))]} />
        </div>
        <div className="flex items-center justify-between py-2">
          <span className="text-sm">Fixar no topo</span>
          <Switch checked={form.pinned} onCheckedChange={(v) => setForm((f) => ({ ...f, pinned: v }))} />
        </div>
        <div className="flex gap-2">
          <Button type="button" onClick={savePost} disabled={loading} className="flex-1 gap-2">{loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}Salvar post</Button>
          {form.id && <Button type="button" variant="secondary" onClick={resetForm}>Novo</Button>}
        </div>
      </CollapsibleGroup>

      <CollapsibleGroup title={`Posts (${posts.length})`}>
        <div className="space-y-2">
          <div className="grid grid-cols-4 gap-2">
            <div className="rounded-lg border border-white/10 bg-white/[0.03] p-2 text-center">
              <p className="text-base font-bold text-white">{events.filter((item) => item.eventType === "open").length}</p>
              <p className="text-[10px] text-muted-foreground">Aberturas</p>
            </div>
            <div className="rounded-lg border border-white/10 bg-white/[0.03] p-2 text-center">
              <p className="text-base font-bold text-white">{saved.length}</p>
              <p className="text-[10px] text-muted-foreground">Salvos</p>
            </div>
            <div className="rounded-lg border border-white/10 bg-white/[0.03] p-2 text-center">
              <p className="text-base font-bold text-white">{events.filter((item) => item.eventType === "schedule_start").length}</p>
              <p className="text-[10px] text-muted-foreground">Inícios</p>
            </div>
            <div className="rounded-lg border border-white/10 bg-white/[0.03] p-2 text-center">
              <p className="text-base font-bold text-white">R${totalFeedRevenue.toFixed(0)}</p>
              <p className="text-[10px] text-muted-foreground">Receita</p>
            </div>
          </div>
          {posts.map((post) => {
            const postMedia = media.find((item) => item.postId === post.id);
            const mapping = mappings.find((item) => item.postId === post.id);
            return (
              <div key={post.id} className="rounded-lg border border-white/10 bg-white/[0.03] p-3">
                <div className="flex gap-3">
                  {postMedia?.url || post.mediaUrl ? <img src={postMedia?.url || post.mediaUrl} alt="" className="w-16 h-16 rounded-lg object-cover" /> : <div className="w-16 h-16 rounded-lg bg-white/5 flex items-center justify-center"><ImageIcon className="w-5 h-5 text-gray-500" /></div>}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-white line-clamp-2">{post.shortCaption || post.caption || "Sem legenda"}</p>
                    <p className="text-[11px] text-muted-foreground mt-1">{post.source} • {post.status} • {post.category || "geral"}{mapping ? " • mapeado" : ""}</p>
                    <p className="text-[11px] text-muted-foreground mt-1">
                      {metricFor(post.id, "open")} abert. • {savedFor(post.id)} salvos • {metricFor(post.id, "schedule_complete")} agend. • R${appointmentRevenueFor(post.id).toFixed(0)}
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-2 mt-3">
                  <Button type="button" variant="secondary" size="sm" onClick={() => editPost(post)}>Editar</Button>
                  <Button type="button" variant="secondary" size="sm" onClick={() => runAi(post.id)}>IA</Button>
                  <Button type="button" variant="secondary" size="sm" onClick={() => deletePost(post.id)}><Trash2 className="w-3.5 h-3.5" /></Button>
                  {post.permalink && <Button type="button" variant="secondary" size="sm" onClick={() => window.open(post.permalink, "_blank")}>Abrir</Button>}
                </div>
              </div>
            );
          })}
          {posts.length === 0 && <p className="text-sm text-muted-foreground text-center py-6">Nenhum post cadastrado ainda.</p>}
        </div>
      </CollapsibleGroup>

      <CollapsibleGroup title={`Campanhas IA (${campaigns.filter((c) => c.status === "draft").length})`}>
        <div className="space-y-2">
          {campaigns.map((campaign) => (
            <div key={campaign.id} className="rounded-lg border border-white/10 bg-white/[0.03] p-3">
              <p className="text-sm font-semibold text-white">{campaign.title}</p>
              <p className="text-xs text-muted-foreground mt-1">{campaign.body}</p>
              <div className="flex items-center justify-between mt-3">
                <span className="text-[11px] text-muted-foreground">{campaign.status}</span>
                {campaign.status === "draft" && (
                  <Button type="button" size="sm" onClick={() => approveCampaign(campaign.id)} disabled={loading} className="gap-1">
                    <Send className="w-3.5 h-3.5" /> Aprovar push
                  </Button>
                )}
              </div>
            </div>
          ))}
          {campaigns.length === 0 && <p className="text-sm text-muted-foreground text-center py-6">A IA ainda não gerou campanhas.</p>}
        </div>
      </CollapsibleGroup>
    </div>
  );
}

function ReviewPanel({ get, set }: PanelProps) {
  return (
    <div className="space-y-3">
      <CollapsibleGroup title="Geral" defaultOpen={true}>
        <div className="flex items-center justify-between py-2">
          <div>
            <span className="text-sm">Ativar avaliações</span>
            <p className="text-[10px] text-muted-foreground mt-0.5">
              Permite que clientes avaliem após a sessão.
            </p>
          </div>
          <Switch checked={get("review.enabled", "true") !== "false"} onCheckedChange={(v) => set("review.enabled", v ? "true" : "false")} />
        </div>
        <div className="flex items-center justify-between py-2">
          <div>
            <span className="text-sm">Indicador no menu</span>
            <p className="text-[10px] text-muted-foreground mt-0.5">
              Bolinha vermelha no ícone Histórico quando há avaliação pendente.
            </p>
          </div>
          <Switch checked={get("review.show_badge", "true") !== "false"} onCheckedChange={(v) => set("review.show_badge", v ? "true" : "false")} />
        </div>
      </CollapsibleGroup>
      <CollapsibleGroup title="Textos do Modal">
        <TextField label="Título" value={get("review.modal_title", "")} onChange={(v) => set("review.modal_title", v)} placeholder="Avaliar atendimento" />
        <TextField label="Pergunta de avaliação" value={get("review.question_text", "")} onChange={(v) => set("review.question_text", v)} placeholder="Como foi sua experiência?" />
        <TextField label="Label comentário (positivo)" value={get("review.comment_label", "")} onChange={(v) => set("review.comment_label", v)} placeholder="O que você mais gostou?" />
        <TextField label="Label comentário (negativo)" value={get("review.comment_label_negative", "")} onChange={(v) => set("review.comment_label_negative", v)} placeholder="O que podemos melhorar?" />
        <TextField label="Botão de envio" value={get("review.submit_label", "")} onChange={(v) => set("review.submit_label", v)} placeholder="Enviar Avaliação" />
      </CollapsibleGroup>
      <CollapsibleGroup title="Mensagem de Sucesso">
        <TextField label="Título" value={get("review.success_title", "")} onChange={(v) => set("review.success_title", v)} placeholder="Obrigado!" />
        <TextField label="Mensagem" value={get("review.success_message", "")} onChange={(v) => set("review.success_message", v)} multiline placeholder="Sua avaliação foi enviada com sucesso." />
      </CollapsibleGroup>
    </div>
  );
}

function ReferralPanel({ get, set }: PanelProps) {
  return (
    <div className="space-y-3">
      <CollapsibleGroup title="Geral" defaultOpen={true}>
        <div className="flex items-center justify-between py-2">
          <div>
            <span className="text-sm">Ativar programa de indicação</span>
            <p className="text-[10px] text-muted-foreground mt-0.5">
              Mostra seção de indicação e cashback no perfil do cliente.
            </p>
          </div>
          <Switch checked={get("referral.enabled", "true") !== "false"} onCheckedChange={(v) => set("referral.enabled", v ? "true" : "false")} />
        </div>
        <TextField label="Valor mínimo para resgate (R$)" value={get("referral.min_redemption", "50")} onChange={(v) => set("referral.min_redemption", v)} type="number" />
      </CollapsibleGroup>
      <CollapsibleGroup title="Textos do Cashback">
        <TextField label="Título do programa" value={get("referral.cashback_title", "")} onChange={(v) => set("referral.cashback_title", v)} placeholder="Programa de Cashback" />
        <TextField label="Crédito por sessão (título)" value={get("referral.credit_per_service_label", "")} onChange={(v) => set("referral.credit_per_service_label", v)} placeholder="R$ 2 por Sessão" />
        <TextField label="Crédito por sessão (descrição)" value={get("referral.credit_per_service_desc", "")} onChange={(v) => set("referral.credit_per_service_desc", v)} placeholder="A cada sessão concluída, você ganha R$ 2,00 de cashback." />
        <TextField label="Crédito por indicação (título)" value={get("referral.credit_per_referral_label", "")} onChange={(v) => set("referral.credit_per_referral_label", v)} placeholder="R$ 10 por Indicação" />
        <TextField label="Crédito por indicação (descrição)" value={get("referral.credit_per_referral_desc", "")} onChange={(v) => set("referral.credit_per_referral_desc", v)} placeholder="Quando um amigo usa seu código, você ganha R$ 10,00." />
      </CollapsibleGroup>
      <CollapsibleGroup title="Convite por WhatsApp">
        <TextField label="Título do modal" value={get("referral.invite_title", "")} onChange={(v) => set("referral.invite_title", v)} placeholder="Indique e Ganhe!" />
        <TextField label="Desconto para o amigo" value={get("referral.friend_discount_text", "")} onChange={(v) => set("referral.friend_discount_text", v)} placeholder="20% OFF" />
        <TextField label="Crédito para quem indica" value={get("referral.referrer_credit_text", "")} onChange={(v) => set("referral.referrer_credit_text", v)} placeholder="R$10 de crédito" />
        <TextField label="Mensagem do WhatsApp" value={get("referral.invite_message", "")} onChange={(v) => set("referral.invite_message", v)} multiline placeholder="Use {code} para inserir o código. Ex: Use meu código {code} e ganhe desconto na primeira sessão!" />
      </CollapsibleGroup>
      <CollapsibleGroup title="Textos do Perfil">
        <TextField label="Título do card de créditos" value={get("referral.credits_title", "")} onChange={(v) => set("referral.credits_title", v)} placeholder="Créditos de Indicação" />
        <TextField label="Parabéns (meta atingida)" value={get("referral.congrats_title", "")} onChange={(v) => set("referral.congrats_title", v)} placeholder="Parabéns! Você conseguiu!" />
        <TextField label="Botão de resgate" value={get("referral.redeem_button", "")} onChange={(v) => set("referral.redeem_button", v)} placeholder="Resgatar Sessão" />
        <TextField label="Título das metas" value={get("referral.goals_title", "")} onChange={(v) => set("referral.goals_title", v)} placeholder="Metas de Indicação" />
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
          value={get("pwa_store_description", "Agende seu horário com praticidade.")}
          onChange={(v) => set("pwa_store_description", v)}
          placeholder="Agende seu horário com praticidade."
          multiline
        />
      </CollapsibleGroup>

      <CollapsibleGroup title="SEO e Busca" defaultOpen={true}>
        <TextField
          label="Título da página (Home)"
          value={get("seo.title", get("pwa_store_name", DEFAULT_APP_DISPLAY_NAME))}
          onChange={(v) => set("seo.title", v)}
          placeholder="Estúdio de Tattoo em São Paulo"
        />
        <p className="text-[10px] text-muted-foreground">
          {get("seo.title", "").length}/60 caracteres - recomendado entre 50 e 60
        </p>
        <TextField
          label="Meta descrição"
          value={get("seo.description", get("pwa_store_description", ""))}
          onChange={(v) => set("seo.description", v)}
          placeholder="Envie sua ideia, escolha um artista e agende sua consulta com poucos cliques."
          multiline
        />
        <p className="text-[10px] text-muted-foreground">
          {get("seo.description", "").length}/160 caracteres - recomendado entre 120 e 155
        </p>
        <TextField
          label="Palavras-chave"
          value={get("seo.keywords", "")}
          onChange={(v) => set("seo.keywords", v)}
          placeholder="tattoo, tatuagem, estúdio de tatuagem, agendamento"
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
          placeholder="Agende seu horário online."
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

      <CollapsibleGroup title="Avançado: Rastreamento e Análise">
        <TextField
          label="Google Analytics ID"
          value={get("tracking.google_analytics_id", "")}
          onChange={(v) => set("tracking.google_analytics_id", v)}
          placeholder="G-XXXXXXXXXX"
        />
        <TextField
          label="Google Tag Manager ID"
          value={get("tracking.google_tag_manager_id", "")}
          onChange={(v) => set("tracking.google_tag_manager_id", v)}
          placeholder="GTM-XXXXXXX"
        />
        <TextField
          label="Facebook Pixel ID"
          value={get("tracking.facebook_pixel_id", "")}
          onChange={(v) => set("tracking.facebook_pixel_id", v)}
          placeholder="123456789012345"
        />
      </CollapsibleGroup>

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
  const { settings, getSetting, saveSettings, isLoading, isSaving } = useStoreCustomization();
  const [activeCategory, setActiveCategory] = useState("appearance");
  const [activePanel, setActivePanel] = useState<{ key: string; type: "section" | "theme" } | null>(null);
  const [sidebarView, setSidebarView] = useState<SidebarView>({ level: "overview" });
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [hasChanges, setHasChanges] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [initialized, setInitialized] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const appLink = useMemo(() => buildHashAppUrl('/site'), []);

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
    if (!initialized && !isLoading) {
      // Initialize draft even if store_settings table is empty (first use)
      if (settings && Object.keys(settings).length > 0) {
        setDraft({ ...settings });
        if (settings["sections.order"]) {
          try {
            const saved = JSON.parse(settings["sections.order"]);
            if (Array.isArray(saved) && saved.length > 0) setSectionOrder(saved);
          } catch { /* use default */ }
        }
      }
      setInitialized(true);
    }
  }, [settings, initialized, isLoading]);

  const updateSectionOrder = useCallback((newOrder: string[]) => {
    setSectionOrder(newOrder);
    setDraft((prev) => ({ ...prev, "sections.order": JSON.stringify(newOrder) }));
    setHasChanges(true);
  }, []);

  const handleDuplicateSection = useCallback((key: string) => {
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
    setHasChanges(true);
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
    setHasChanges(true);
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
    setHasChanges(true);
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
    setHasChanges(true);
  }, []);

  const setMany = useCallback((values: Record<string, string>) => {
    setDraft((prev) => ({ ...prev, ...values }));
    setHasChanges(true);
  }, []);

  const handleSave = async () => {
    const entries = Object.entries(draft)
      .filter(([key, v]) => v !== undefined && v !== settings[key])
      .map(([key, value]) => ({ key, value }));
    if (entries.length === 0) {
      toast.info("Info", "Nenhuma alteração.");
      setHasChanges(false);
      return;
    }
    try {
      await saveSettings(entries);
      setHasChanges(false);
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
            {type === "section" && key === "booking" && <BookingPanel {...panelProps} />}
            {type === "section" && key === "navbar" && <NavbarPanel {...panelProps} />}
            {type === "section" && key === "footer" && <FooterPanel {...panelProps} />}
            {type === "section" && key === "extras" && <ExtrasPanel {...panelProps} />}
            {type === "section" && key === "announcement" && <AnnouncementPanel {...panelProps} />}
            {type === "section" && key === "feed" && <FeedPanel {...panelProps} />}
            {type === "section" && key === "review" && <ReviewPanel {...panelProps} />}
            {type === "section" && key === "referral" && <ReferralPanel {...panelProps} />}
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
          if (dragFrom !== null && dragFrom !== opts.index) {
            const newOrder = [...sectionOrder];
            const [moved] = newOrder.splice(dragFrom, 1);
            newOrder.splice(opts.index, 0, moved);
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
            {baseKey === "booking" && <BookingPanel {...scopedPanelProps} />}
            {baseKey === "navbar" && <NavbarPanel {...scopedPanelProps} />}
            {baseKey === "footer" && <FooterPanel {...scopedPanelProps} />}
            {baseKey === "extras" && <ExtrasPanel {...scopedPanelProps} />}
            {baseKey === "announcement" && <AnnouncementPanel {...scopedPanelProps} />}
            {baseKey === "feed" && <FeedPanel {...scopedPanelProps} />}
            {baseKey === "review" && <ReviewPanel {...scopedPanelProps} />}
            {baseKey === "referral" && <ReferralPanel {...scopedPanelProps} />}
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
        {baseKey === "booking" && <BookingPanel {...scopedPanelProps} />}
        {baseKey === "navbar" && <NavbarPanel {...scopedPanelProps} />}
        {baseKey === "footer" && <FooterPanel {...scopedPanelProps} />}
        {baseKey === "extras" && <ExtrasPanel {...scopedPanelProps} />}
        {baseKey === "announcement" && <AnnouncementPanel {...scopedPanelProps} />}
        {baseKey === "feed" && <FeedPanel {...scopedPanelProps} />}
        {baseKey === "review" && <ReviewPanel {...scopedPanelProps} />}
        {baseKey === "referral" && <ReferralPanel {...scopedPanelProps} />}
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

  const clientChecklist: ChecklistItem[] = [
    {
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
      id: "booking",
      label: "Agendamento online",
      description: get("booking.max_advance_days", "") && get("booking.slot_interval", "")
        ? "Regras principais de agenda preenchidas."
        : "Configure prazo, intervalo e limites de agendamento.",
      done: Boolean(get("booking.max_advance_days", "") && get("booking.slot_interval", "")),
      actionLabel: "Revisar fluxo",
      target: "booking",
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
    },
    {
      id: "conversion",
      label: "Conversão revisada",
      description: get("review.enabled", "true") !== "false" || get("referral.enabled", "true") !== "false"
        ? "Recursos de engajamento disponíveis."
        : "Avaliações e indicação estão desligadas.",
      done: get("review.enabled", "true") !== "false" || get("referral.enabled", "true") !== "false",
      actionLabel: "Revisar engajamento",
      target: "review",
    },
  ];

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
