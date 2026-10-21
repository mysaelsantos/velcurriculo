import ResumeLayoutCard from './ResumeLayoutCard';
import { withResumeScales } from '../shared/resumeLayoutSettings';
import React, { useState, useRef, useEffect } from 'react';
import type { ResumeData, Experience, Education, Course, Language, PaymentProduct } from '../types';
import { hexToRgb as hexToRgbCompartilhado, normalizeHexColor } from '../shared/hexColor';
import { enhanceText, suggestSkills } from '../services/aiTextService';
import CharacterCounter from './CharacterCounter';
import { TermsModal } from './TermsModal';
import { StableModalOverlay } from './StableModalOverlay';
import { useModalScrollLock } from '../hooks/useModalScrollLock';
// ADICIONADO: Import do ícone GripVertical para indicar área de arraste
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, FileText, GripVertical, ImageIcon, Plus, X } from 'lucide-react';
import type { LiquidNavConfig } from './LiquidNavControls';
import { JOB_SUGGESTIONS, COMPANY_SUGGESTIONS } from '../data/jobSuggestions';
import PhotoCropModal from './PhotoCropModal';
import { MAX_PROFESSIONAL_EXPERIENCES } from '../shared/resumeLimits';

interface ResumeFormProps {
  data: ResumeData;
  setData: React.Dispatch<React.SetStateAction<ResumeData>>;
  isDemoMode: boolean;
  onStartEditing: () => void;
  onRequestPayment: (product?: PaymentProduct) => void;
  onRequestWordDownload: () => void;
  onRequestImageDownload: () => void;
  isPaymentProcessing: boolean;
  onRequestDelete: (target: { id: string, type: 'experience' | 'education' | 'course' | 'language' }) => void;
  hasPaidInSession: boolean;
  isEditing: boolean;
  showToast: (message: string, type?: 'success' | 'error' | 'warning') => void;
  currentStep: number;
  setCurrentStep: React.Dispatch<React.SetStateAction<number>>;
  isFinished: boolean;
  setIsFinished: React.Dispatch<React.SetStateAction<boolean>>;
  onRequestImport: () => void;
  // Props do sistema de cupom
  couponCode: string;
  setCouponCode: (code: string) => void;
  appliedCoupon: { code: string, type: 'fixed' | 'percentage', value: number, discount: number } | null;
  couponError: string;
  isValidatingCoupon: boolean;
  onValidateCoupon: (code: string) => Promise<boolean>;
  onRemoveCoupon: () => void;
  paymentAmount: number;
  useAgendaWizardNav?: boolean;
  hasSeparatedNav?: boolean;
  liquidNavConfig?: LiquidNavConfig;
  layoutAdjustmentEnabled?: boolean;
  onComplete?: () => void;
}

const WIZARD_STEPS = [
  "Estilo e Design",
  "Informações Pessoais",
  "Resumo Profissional",
  "Experiência Profissional",
  "Formação Acadêmica",
  "Cursos Complementares",
  "Idiomas",
  "Habilidades e Competências",
];

const SKILL_SUGGESTIONS = [
  "Pacote Office", "Excel Básico", "Comunicação Efetiva", "Trabalho em Equipe",
  "Liderança", "Proatividade", "Organização", "Atendimento ao Cliente", "Gestão de Tempo"
];

const LANGUAGE_SUGGESTIONS = ['Inglês', 'Espanhol', 'Francês', 'Alemão', 'Italiano', 'Japonês'];

const COURSE_SUGGESTIONS = [
  "Informática Básica", "Excel Avançado", "Administração",
  "Recursos Humanos (RH)", "Marketing Digital", "Gestão Financeira",
  "Atendimento ao Cliente", "Liderança e Gestão", "Primeiros Socorros"
];

const EDUCATION_SHORTCUTS = [
  "Ensino Médio Completo", "Ensino Médio Incompleto", "Ensino Fundamental"
];

const MARITAL_STATUS_OPTIONS = ['Solteiro(a)', 'Casado(a)', 'Divorciado(a)', 'Viúvo(a)'];
const CNH_OPTIONS = ['Não possuo', 'A', 'B', 'A+B', 'C', 'D', 'E'];
const PROFICIENCY_LEVELS: Language['proficiency'][] = ['Básico', 'Intermediário', 'Avançado', 'Fluente'];
const PRESET_THEME_COLORS = ['#002e9e', '#0078e8', '#374151', '#065f46'];
const CUSTOM_COLOR_SUGGESTIONS = ['#002E9E', '#0078E8', '#36BB49', '#065F46', '#7C3AED', '#DB2777', '#DC2626', '#F97316', '#111827'];
const DEFAULT_CUSTOM_COLOR = '#36BB49';

type HsvColor = { h: number; s: number; v: number };
type WizardAgendaNavAction = 'prev' | 'next';

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

// Aqui o `null` importa: este e o campo onde o usuario digita a cor, e input invalido
// precisa ser distinguivel de cor valida em vez de virar silenciosamente um padrao.
const normalizeHex = normalizeHexColor;

const hexToRgb = (hex: string) => hexToRgbCompartilhado(hex, DEFAULT_CUSTOM_COLOR);

const rgbToHex = (r: number, g: number, b: number) => `#${[r, g, b]
  .map(channel => clamp(Math.round(channel), 0, 255).toString(16).padStart(2, '0'))
  .join('')
  .toUpperCase()}`;

const rgbToHsv = (r: number, g: number, b: number): HsvColor => {
  const nr = r / 255;
  const ng = g / 255;
  const nb = b / 255;
  const max = Math.max(nr, ng, nb);
  const min = Math.min(nr, ng, nb);
  const delta = max - min;
  let h = 0;

  if (delta !== 0) {
    if (max === nr) h = ((ng - nb) / delta) % 6;
    else if (max === ng) h = (nb - nr) / delta + 2;
    else h = (nr - ng) / delta + 4;
    h *= 60;
    if (h < 0) h += 360;
  }

  return {
    h: Math.round(h),
    s: max === 0 ? 0 : Math.round((delta / max) * 100),
    v: Math.round(max * 100),
  };
};

const hsvToRgb = ({ h, s, v }: HsvColor) => {
  const normalizedHue = ((h % 360) + 360) % 360;
  const saturation = clamp(s, 0, 100) / 100;
  const value = clamp(v, 0, 100) / 100;
  const chroma = value * saturation;
  const x = chroma * (1 - Math.abs((normalizedHue / 60) % 2 - 1));
  const match = value - chroma;
  let r = 0;
  let g = 0;
  let b = 0;

  if (normalizedHue < 60) [r, g, b] = [chroma, x, 0];
  else if (normalizedHue < 120) [r, g, b] = [x, chroma, 0];
  else if (normalizedHue < 180) [r, g, b] = [0, chroma, x];
  else if (normalizedHue < 240) [r, g, b] = [0, x, chroma];
  else if (normalizedHue < 300) [r, g, b] = [x, 0, chroma];
  else [r, g, b] = [chroma, 0, x];

  return {
    r: (r + match) * 255,
    g: (g + match) * 255,
    b: (b + match) * 255,
  };
};

const hexToHsv = (hex: string) => {
  const { r, g, b } = hexToRgb(hex);
  return rgbToHsv(r, g, b);
};

const hsvToHex = (hsv: HsvColor) => {
  const { r, g, b } = hsvToRgb(hsv);
  return rgbToHex(r, g, b);
};

const SUMMARY_SUGGESTIONS = [
  {
    title: "Para começar:",
    suggestions: [
      "Profissional dedicado e proativo com experiência em...",
      "Recém-formado em [Curso] buscando oportunidade para aplicar meus conhecimentos em...",
      "Com [X] anos de experiência na área de [Área], desenvolvi fortes habilidades em...",
    ],
  },
  {
    title: "Para destacar habilidades:",
    suggestions: [
      "Habilidade em liderar equipes e gerenciar projetos complexos.",
      "Experiência com as ferramentas [Ferramenta 1] e [Ferramenta 2].",
      "Foco em otimização de processos e melhoria contínua.",
      "Excelente comunicação interpessoal e capacidade de trabalhar em equipe.",
    ],
  },
  {
    title: "Para falar de objetivos:",
    suggestions: [
      "Busco uma posição desafiadora onde eu possa contribuir para o crescimento da empresa.",
      "Meu objetivo é desenvolver minha carreira em um ambiente dinâmico.",
      "Disponível para contribuir ativamente com os objetivos da equipe e da organização.",
    ],
  },
  {
    title: "Para o primeiro emprego:",
    suggestions: [
      "Em busca da minha primeira oportunidade profissional para aplicar minha dedicação e vontade de aprender.",
      "Jovem organizado, responsável e proativo em busca do primeiro emprego para crescer junto com a empresa.",
      "Busco ingressar no mercado de trabalho para desenvolver minhas habilidades e contribuir com os resultados da equipe.",
      "Com grande vontade de aprender e colaborar, busco minha primeira experiência profissional.",
    ],
  },
];

const CHAR_LIMITS = {
  personalInfo: {
    name: 70,
    jobTitle: 70,
    email: 100,
    address: 100,
  },
  summary: 1000,
  experience: {
    jobTitle: 70,
    company: 50,
    location: 50,
    date: 20,
    description: 1500,
  },
  education: {
    degree: 100,
    institution: 70,
  },
  course: {
    name: 100,
    institution: 70,
  },
  language: {
    language: 30,
  },
  skills: 500,
};

const formatPhoneNumber = (value: string) => {
  let v = value.replace(/\D/g, '').substring(0, 11);
  if (v.length > 10) {
    v = v.replace(/^(\d{2})(\d{1})(\d{4})(\d{4})$/, '($1) $2 $3-$4');
  } else if (v.length > 6) {
    v = v.replace(/^(\d{2})(\d{4})(\d{0,4})$/, '($1) $2-$3');
  } else if (v.length > 2) {
    v = v.replace(/^(\d{2})(\d{0,4})$/, '($1) $2');
  } else if (v.length > 0) {
    v = v.replace(/^(\d{0,2})$/, '($1');
  }
  return v;
};

const capitalizeName = (value: string): string => {
  if (!value) return '';
  const exceptions = ['da', 'do', 'de', 'das', 'dos'];
  return value
    .split(' ')
    .map(word => {
      const lower = word.toLowerCase();
      if (exceptions.includes(lower)) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
};

/** Score do curriculo (0-100) — calculo 100% local, sem API */
const calculateResumeScore = (data: ResumeData): number => {
  const experiences = data.experiences.slice(0, MAX_PROFESSIONAL_EXPERIENCES);
  let score = 0;
  if (data.personalInfo.profilePicture) score += 10;
  if (data.summary.length > 80) score += 15;
  if (experiences.some(e => e.description.length > 40)) score += 20;
  if (data.education.length > 0) score += 10;
  if (data.courses.length > 0) score += 5;
  if (data.languages.some(l => l.proficiency !== '')) score += 5;
  if (data.skills.length >= 3) score += 10;
  const pi = data.personalInfo;
  if (pi.name && pi.email && pi.phone) score += 15;
  if (pi.linkedin) score += 5;
  if (data.style.template !== 'template-modern') score += 5;
  return Math.min(100, score);
};

const getScoreColor = (score: number) => {
  if (score <= 40) return '#ef4444';
  if (score <= 70) return '#f59e0b';
  return '#22c55e';
};

const WIZARD_STEP_ICONS = ['🎨', '👤', '📝', '💼', '🎓', '📚', '🌐', '⚡'];

const getNextButtonText = (
  isFinished: boolean,
  hasPaidInSession: boolean,
  selectedProduct: PaymentProduct,
  isEditing: boolean,
  isDemoMode: boolean,
  currentStep: number
): string => {
  if (isFinished) {
    if (hasPaidInSession) return "Baixar PDF";
    if (selectedProduct === 'pdf_plus_site') return "Pagar e Criar Site";
    return "Pagar e baixar";
  }
  return (isDemoMode && currentStep === 0)
    ? 'Começar agora'
    : (currentStep === WIZARD_STEPS.length - 1 ? 'Concluir' : 'Próximo');
};

const ResumeForm: React.FC<ResumeFormProps> = ({
  data, setData, isDemoMode, onStartEditing, onRequestPayment, onRequestWordDownload, onRequestImageDownload, isPaymentProcessing,
  onRequestDelete, hasPaidInSession, isEditing, showToast, currentStep, setCurrentStep,
  isFinished, setIsFinished, onRequestImport,
  // Props do sistema de cupom
  couponCode, setCouponCode, appliedCoupon, couponError, isValidatingCoupon,
  onValidateCoupon, onRemoveCoupon, paymentAmount, useAgendaWizardNav = false, hasSeparatedNav = false,
  liquidNavConfig, layoutAdjustmentEnabled = false, onComplete
}) => {
  const [aiLoading, setAiLoading] = useState<Record<string, boolean>>({});
  const [openAccordion, setOpenAccordion] = useState<{ experience: string | null; education: string | null; course: string | null; language: string | null; }>({ experience: null, education: null, course: null, language: null });
  const [aiSkillSuggestions, setAiSkillSuggestions] = useState<string[]>([]);
  const [experiencePdf, setExperiencePdf] = useState<File | null>(null);
  const [isAnalyzingPdf, setIsAnalyzingPdf] = useState(false);
  const [isTutorialModalOpen, setIsTutorialModalOpen] = useState(false);

  const [isTermsAccepted, setIsTermsAccepted] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<PaymentProduct>('pdf');
  const [isTermsModalOpen, setIsTermsModalOpen] = useState(false);
  const [showTemplateSuggestion, setShowTemplateSuggestion] = useState(false);
  const [expandedSummaryGroup, setExpandedSummaryGroup] = useState<number | null>(null);
  const [currentSkillInput, setCurrentSkillInput] = useState('');
  const [showSecondPhone, setShowSecondPhone] = useState(!!data.personalInfo.whatsappPhone);
  const [isColorPickerOpen, setIsColorPickerOpen] = useState(false);
  const [colorPickerHsv, setColorPickerHsv] = useState<HsvColor>(() => hexToHsv(data.style.color || DEFAULT_CUSTOM_COLOR));
  const [colorHexInput, setColorHexInput] = useState(() => normalizeHex(data.style.color || '') || DEFAULT_CUSTOM_COLOR);
  const [autocompleteField, setAutocompleteField] = useState<string | null>(null);
  const [pendingCropImage, setPendingCropImage] = useState<string | null>(null);

  const stepsContainerRef = useRef<HTMLDivElement>(null);
  const stepRefs = useRef<(HTMLDivElement | null)[]>([]);

  // --- LÓGICA DE DRAG AND DROP (ARRASTAR E SOLTAR) ---
  // Refs para armazenar os índices durante o arraste
  const dragItem = useRef<number | null>(null);
  const dragOverItem = useRef<number | null>(null);
  const useSeparatedWizardNav = useAgendaWizardNav;

  const [displayedNextText, setDisplayedNextText] = useState(() =>
    getNextButtonText(isFinished, hasPaidInSession, 'pdf', isEditing, isDemoMode, currentStep)
  );

  // Função genérica para reordenar qualquer lista dentro de ResumeData
  const handleSort = (section: keyof ResumeData) => {
    // Copia a lista atual
    const list = [...(data[section] as any[])];

    // Validação de segurança
    if (dragItem.current === null || dragOverItem.current === null) return;
    if (dragItem.current === dragOverItem.current) return;

    // Remove o item da posição original
    const draggedItemContent = list.splice(dragItem.current, 1)[0];

    // Insere na nova posição
    list.splice(dragOverItem.current, 0, draggedItemContent);

    // Reseta os refs
    dragItem.current = null;
    dragOverItem.current = null;

    // Atualiza o estado
    handleDataChange(section, list);
  };

  // Handlers de eventos de Drag
  const onDragStart = (e: React.DragEvent<HTMLDivElement>, index: number) => {
    dragItem.current = index;
    // Efeito visual para indicar que está sendo arrastado
    e.currentTarget.classList.add('opacity-50');
    // Define o efeito de movimento
    e.dataTransfer.effectAllowed = "move";
    // Hack para esconder a "imagem fantasma" padrão se quiser customizar (opcional, aqui deixamos padrão)
  };

  const onDragEnter = (e: React.DragEvent<HTMLDivElement>, index: number) => {
    dragOverItem.current = index;
    e.preventDefault(); // Necessário para permitir o drop
  };

  const onDragEnd = (e: React.DragEvent<HTMLDivElement>, section: keyof ResumeData) => {
    e.currentTarget.classList.remove('opacity-50');
    handleSort(section);
  };

  const onDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault(); // Necessário para permitir o drop
  };
  // ---------------------------------------------------

  /** Move um item para cima (-1) ou para baixo (+1) na lista — alternativa touch ao drag */
  const moveItem = (section: 'experiences' | 'education' | 'courses' | 'languages', index: number, direction: -1 | 1) => {
    const list = [...(data[section] as any[])];
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= list.length) return;
    [list[index], list[targetIndex]] = [list[targetIndex], list[index]];
    handleDataChange(section, list);
  };

  useEffect(() => {
    if (!isFinished && stepsContainerRef.current) {
      const activeStepNode = stepRefs.current[currentStep];
      if (activeStepNode) {
        stepsContainerRef.current.style.height = `${activeStepNode.scrollHeight}px`;
      }
    }
  }, [currentStep, isFinished, data.experiences, data.education, data.courses, data.languages, openAccordion, aiSkillSuggestions, data.summary, data.skills, expandedSummaryGroup, showTemplateSuggestion, showSecondPhone]);

  useEffect(() => {
    if (data.experiences.length <= MAX_PROFESSIONAL_EXPERIENCES) return;
    setData(prev => ({
      ...prev,
      experiences: prev.experiences.slice(0, MAX_PROFESSIONAL_EXPERIENCES),
    }));
  }, [data.experiences.length, setData]);

  useEffect(() => {
    if (!isFinished) return;
    if (stepsContainerRef.current) {
      stepsContainerRef.current.style.height = '';
    }
    requestAnimationFrame(() => {
      document.getElementById('form-wizard')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, [isFinished]);

  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (currentStep === 7) {
      timer = setTimeout(() => {
        setShowTemplateSuggestion(true);
      }, 3000);
    } else {
      setShowTemplateSuggestion(false);
    }
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [currentStep]);

  // Scroll lock para modais internos do formulário (Safari iOS)
  useModalScrollLock(isColorPickerOpen, true);
  useModalScrollLock(isTutorialModalOpen, true);

  useEffect(() => {
    if (!isColorPickerOpen) return;

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsColorPickerOpen(false);
    };

    window.addEventListener('keydown', handleEscape);
    return () => {
      window.removeEventListener('keydown', handleEscape);
    };
  }, [isColorPickerOpen]);

  const addCourse = () => {
    const newId = Date.now().toString();
    const newCourse: Course = { id: newId, name: '', institution: '', completionDate: '' };
    handleDataChange('courses', [...data.courses, newCourse]);
    setOpenAccordion(prev => ({ ...prev, course: newId }));
  };

  const handleNext = () => {
    if (isDemoMode && currentStep === 0) {
      onStartEditing();
      return;
    }
    if (currentStep < WIZARD_STEPS.length - 1) {
      setCurrentStep(currentStep + 1);
    } else {
      setIsFinished(true);
      if (!isFinished) onComplete?.();
    }
  };

  const handlePrev = () => {
    if (isFinished) {
      setIsFinished(false);
      return;
    }
    if (currentStep > 0) {
      setCurrentStep(currentStep - 1);
    }
  };

  const handleDataChange = <T extends keyof ResumeData>(section: T, value: ResumeData[T]) => {
    const normalizedValue = section === 'experiences' && Array.isArray(value)
      ? value.slice(0, MAX_PROFESSIONAL_EXPERIENCES)
      : value;
    setData(prev => ({ ...prev, [section]: normalizedValue }));
  };

  const handlePersonalInfoChange = (field: keyof ResumeData['personalInfo'], value: string) => {
    handleDataChange('personalInfo', { ...data.personalInfo, [field]: value });
  };

  const handleStyleChange = (field: keyof ResumeData['style'], value: any) => {
    handleDataChange('style', { ...data.style, [field]: value });
  };

  const applyCustomColor = (hex: string) => {
    const normalized = normalizeHex(hex);
    if (!normalized) return;
    const hsv = hexToHsv(normalized);
    setColorPickerHsv(hsv);
    setColorHexInput(normalized);
    handleStyleChange('color', normalized);
  };

  const openCustomColorPicker = () => {
    const currentColor = normalizeHex(data.style.color || '') || DEFAULT_CUSTOM_COLOR;
    setColorPickerHsv(hexToHsv(currentColor));
    setColorHexInput(currentColor);
    setIsColorPickerOpen(true);
  };

  const updateColorFromHsv = (nextHsv: HsvColor) => {
    const normalizedHsv = {
      h: clamp(Math.round(nextHsv.h), 0, 360),
      s: clamp(nextHsv.s, 0, 100),
      v: clamp(nextHsv.v, 0, 100),
    };
    const nextHex = hsvToHex(normalizedHsv);
    setColorPickerHsv(normalizedHsv);
    setColorHexInput(nextHex);
    handleStyleChange('color', nextHex);
  };

  const handleColorAreaPointer = (event: React.PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const saturation = clamp(((event.clientX - rect.left) / rect.width) * 100, 0, 100);
    const value = clamp(100 - ((event.clientY - rect.top) / rect.height) * 100, 0, 100);
    updateColorFromHsv({ ...colorPickerHsv, s: saturation, v: value });
  };

  const handleHexColorInput = (value: string) => {
    const clean = value.replace(/[^#0-9a-fA-F]/g, '').slice(0, 7);
    const next = clean.startsWith('#') ? clean : `#${clean}`;
    setColorHexInput(next.toUpperCase());
    const normalized = normalizeHex(next);
    if (normalized) applyCustomColor(normalized);
  };

  const handleProfilePicUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        setPendingCropImage(event.target?.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleCropConfirm = (croppedBase64: string) => {
    handlePersonalInfoChange('profilePicture', croppedBase64);
    setPendingCropImage(null);
  };

  const handleRemoveProfilePic = () => {
    handlePersonalInfoChange('profilePicture', '');
  };

  const addExperience = () => {
    if (data.experiences.length >= MAX_PROFESSIONAL_EXPERIENCES) {
      showToast(`Você pode adicionar no máximo ${MAX_PROFESSIONAL_EXPERIENCES} experiências profissionais.`, 'warning');
      return;
    }

    const newId = Date.now().toString();
    const newExp: Experience = { id: newId, jobTitle: '', company: '', location: '', startDate: '', endDate: '', description: '' };
    handleDataChange('experiences', [...data.experiences, newExp]);
    setOpenAccordion(prev => ({ ...prev, experience: newId }));
  };

  const updateExperience = (id: string, field: keyof Experience, value: string) => {
    handleDataChange('experiences', data.experiences.map(exp => exp.id === id ? { ...exp, [field]: value } : exp));
  };

  const addEducation = () => {
    const newId = Date.now().toString();
    const newEdu: Education = { id: newId, degree: '', institution: '', startDate: '', endDate: '' };
    handleDataChange('education', [...data.education, newEdu]);
    setOpenAccordion(prev => ({ ...prev, education: newId }));
  };

  const updateEducation = (id: string, field: keyof Education, value: string) => {
    handleDataChange('education', data.education.map(edu => edu.id === id ? { ...edu, [field]: value } : edu));
  };

  const updateCourse = (id: string, field: keyof Course, value: string) => {
    handleDataChange('courses', data.courses.map(c => c.id === id ? { ...c, [field]: value } : c));
  };

  const handleAddCourseSuggestion = (courseName: string) => {
    const newId = Date.now().toString();
    const newCourse: Course = { id: newId, name: courseName, institution: '', completionDate: '' };
    handleDataChange('courses', [...data.courses, newCourse]);
    setOpenAccordion(prev => ({ ...prev, course: newId }));
  };

  const addLanguage = () => {
    const newId = Date.now().toString();
    const newLang: Language = { id: newId, language: '', proficiency: '' };
    handleDataChange('languages', [...data.languages, newLang]);
    setOpenAccordion(prev => ({ ...prev, language: newId }));
  };

  const updateLanguage = (id: string, field: keyof Language, value: string) => {
    handleDataChange('languages', data.languages.map(l => l.id === id ? { ...l, [field]: value } : l));
  };

  const handleEducationShortcut = (degree: string) => {
    const newId = Date.now().toString();
    const newEdu: Education = { id: newId, degree, institution: '', startDate: '', endDate: '' };
    handleDataChange('education', [...data.education, newEdu]);
    setOpenAccordion(prev => ({ ...prev, education: newId }));
  };

  const handleAddLanguageSuggestion = (languageName: string) => {
    if (data.languages.some(l => l.language.toLowerCase() === languageName.toLowerCase())) {
      return;
    }
    const newId = Date.now().toString();
    const newLang: Language = { id: newId, language: languageName, proficiency: '' };
    handleDataChange('languages', [...data.languages, newLang]);
    setOpenAccordion(prev => ({ ...prev, language: newId }));
  };

  const handleAccordionToggle = (type: 'experience' | 'education' | 'course' | 'language', id: string) => {
    setOpenAccordion(prev => ({
      ...prev,
      [type]: prev[type] === id ? null : id
    }));
  };

  const toTitleCase = (str: string) => {
    return str.replace(
      /\w\S*/g,
      (txt) => txt.charAt(0).toUpperCase() + txt.substr(1).toLowerCase()
    );
  };

  const addSkill = (skillName: string) => {
    const trimmedSkill = skillName.trim();
    if (!trimmedSkill) return;

    const formattedSkill = toTitleCase(trimmedSkill);

    if (!data.skills.some(s => s.toLowerCase() === formattedSkill.toLowerCase())) {
      const newSkills = [...data.skills, formattedSkill];
      handleDataChange('skills', newSkills);
    }
    setCurrentSkillInput('');
  };

  const handleSkillInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addSkill(currentSkillInput);
    }
  };

  const removeSkill = (skillToRemove: string) => {
    const newSkills = data.skills.filter(s => s !== skillToRemove);
    handleDataChange('skills', newSkills);
  };

  const handleAddSummarySuggestion = (suggestion: string) => {
    const textarea = document.getElementById('summary-textarea') as HTMLTextAreaElement;
    setData(prev => {
      const currentSummary = prev.summary.trim();
      const newSummary = currentSummary ? `${currentSummary} ${suggestion}` : `${suggestion}`;
      return { ...prev, summary: newSummary.substring(0, CHAR_LIMITS.summary) };
    });
    if (textarea) {
      textarea.focus();
      setTimeout(() => {
        textarea.scrollTop = textarea.scrollHeight;
      }, 0);
    }
  };

  const handleEnhanceSummary = async () => {
    const hasSummaryContext = Boolean(data.personalInfo.jobTitle.trim())
      || data.experiences.some((exp) => exp.jobTitle.trim() || exp.company.trim() || exp.description.trim());

    if (!data.summary.trim() && !hasSummaryContext) {
      showToast("Preencha o cargo desejado ou alguma experiência para gerar um resumo com IA.", 'warning');
      return;
    }

    setAiLoading(prev => ({ ...prev, summary: true }));
    try {
      const enhanced = await enhanceText({
        task: 'summary',
        text: data.summary,
        context: {
          jobTitle: data.personalInfo.jobTitle,
          experiences: data.experiences.map((exp) => ({
            jobTitle: exp.jobTitle,
            company: exp.company,
            startDate: exp.startDate,
            endDate: exp.endDate,
            description: exp.description,
          })),
        },
      });
      setData(prev => ({ ...prev, summary: enhanced.substring(0, CHAR_LIMITS.summary) }));
    } catch (e) {
      console.error(e);
      showToast((e as Error).message || "Ocorreu um erro ao aprimorar o texto.");
    } finally {
      setAiLoading(prev => ({ ...prev, summary: false }));
    }
  };

  const handleEnhanceExperience = async (exp: Experience) => {
    if (!exp.description.trim()) return;
    setAiLoading(prev => ({ ...prev, [exp.id]: true }));
    try {
      const enhanced = await enhanceText({
        task: 'experience_description',
        text: exp.description,
        context: {
          jobTitle: exp.jobTitle,
          company: exp.company,
          startDate: exp.startDate,
          endDate: exp.endDate,
        },
      });
      updateExperience(exp.id, 'description', enhanced.substring(0, CHAR_LIMITS.experience.description));
    } catch (e) {
      console.error(e);
      showToast((e as Error).message || "Ocorreu um erro ao aprimorar o texto.");
    } finally {
      setAiLoading(prev => ({ ...prev, [exp.id]: false }));
    }
  };

  const handleSuggestSkills = async () => {
    if (!data.personalInfo.jobTitle.trim()) {
      showToast("Preencha o seu 'Cargo Desejado' para receber sugestões.", 'warning');
      return;
    }
    setAiLoading(prev => ({ ...prev, skills: true }));
    setAiSkillSuggestions([]);
    try {
      const combinedExperience = data.experiences.map(exp => `${exp.jobTitle}: ${exp.description}`).join('\n');
      const suggestions = await suggestSkills(data.personalInfo.jobTitle, combinedExperience, data.skills);
      const newSuggestions = suggestions.filter(s =>
        !data.skills.map(ds => ds.toLowerCase()).includes(s.toLowerCase()) &&
        !SKILL_SUGGESTIONS.map(ss => ss.toLowerCase()).includes(s.toLowerCase())
      );
      setAiSkillSuggestions(newSuggestions);
    } catch (e) {
      console.error(e);
      showToast((e as Error).message || "Ocorreu um erro ao sugerir habilidades.");
    } finally {
      setAiLoading(prev => ({ ...prev, skills: false }));
    }
  };

  const handleAnalyzeExperiencePdf = async () => {
    if (!experiencePdf) {
      showToast("Por favor, selecione um arquivo PDF para analisar.", 'warning');
      return;
    }
    setIsAnalyzingPdf(true);
    try {
      const { analyzeWorkExperiencePDF } = await import('../services/aiResumeService');
      const extractedExperiences = await analyzeWorkExperiencePDF(experiencePdf);
      const remainingSlots = MAX_PROFESSIONAL_EXPERIENCES - data.experiences.length;

      if (remainingSlots <= 0) {
        showToast(`Você já atingiu o limite de ${MAX_PROFESSIONAL_EXPERIENCES} experiências profissionais.`, 'warning');
        return;
      }

      const newExperiences: Experience[] = extractedExperiences.slice(0, remainingSlots).map((exp) => ({
        ...exp,
        id: `${Date.now()}-${Math.random()}`,
        description: exp.description || "",
      }));

      if (newExperiences.length > 0) {
        handleDataChange("experiences", [...data.experiences, ...newExperiences]);
        setOpenAccordion((prev) => ({ ...prev, experience: newExperiences[0].id }));
        if (extractedExperiences.length > remainingSlots) {
          showToast(`Importamos ${remainingSlots} experiências para respeitar o limite de ${MAX_PROFESSIONAL_EXPERIENCES}.`, 'warning');
        }
      } else {
        showToast("Nenhuma experiência encontrada no PDF. Tente outro arquivo.", 'warning');
      }
    } catch (error) {
      console.error("Error analyzing experience PDF:", error);
      showToast((error as Error).message);
    } finally {
      setExperiencePdf(null);
      setIsAnalyzingPdf(false);
      const fileInput = document.getElementById('experience-pdf-upload') as HTMLInputElement;
      if (fileInput) fileInput.value = '';
    }
  };

  const handleTryOtherTemplates = () => {
    setCurrentStep(0);
    if (stepsContainerRef.current) {
      const wizardContainer = document.getElementById('form-wizard');
      if (wizardContainer) {
        wizardContainer.scrollIntoView({ behavior: 'smooth' });
      }
    }
  };

  const handlePaymentClick = () => {
    if (!hasPaidInSession && !isTermsAccepted) {
      showToast("Você precisa aceitar os Termos e Condições para continuar.", "warning");

      const checkbox = document.getElementById('terms-checkbox');
      if (checkbox) {
        checkbox.focus();
        checkbox.classList.add('ring-2', 'ring-red-500');
        setTimeout(() => checkbox.classList.remove('ring-2', 'ring-red-500'), 1000);
      }
      return;
    }
    onRequestPayment(selectedProduct);
  };

  const renderStepContent = () => {
    return WIZARD_STEPS.map((_, index) => {
      let content;
      switch (index) {
        case 0:
          content = (
            <>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Selecione o Template</label>
                <div id="template-selector" className="flex flex-col gap-3">
                  <div onClick={() => handleStyleChange('template', 'template-modern')} className={`template-option cursor-pointer border-2 rounded-xl p-2 flex items-center gap-4 ${data.style.template === 'template-modern' ? 'border-blue-600' : 'border-gray-300'}`}>
                    <svg viewBox="0 0 100 140" className="w-16 h-auto rounded-md pointer-events-none bg-gray-100 p-1 border"><rect x="10" y="10" width="25" height="120" rx="3" fill="#cbd5e1"></rect><rect x="45" y="10" width="45" height="15" rx="3" fill="#cbd5e1"></rect><rect x="45" y="35" width="45" height="5" rx="2" fill="#e2e8f0"></rect><rect x="45" y="45" width="35" height="5" rx="2" fill="#e2e8f0"></rect><rect x="45" y="65" width="45" height="8" rx="3" fill="#cbd5e1"></rect><rect x="45" y="80" width="40" height="5" rx="2" fill="#e2e8f0"></rect></svg>
                    <span className="font-semibold text-sm text-gray-800">Moderno</span>
                  </div>
                  <div onClick={() => handleStyleChange('template', 'template-classic')} className={`template-option cursor-pointer border-2 rounded-xl p-2 flex items-center gap-4 ${data.style.template === 'template-classic' ? 'border-blue-600' : 'border-gray-300'}`}>
                    <svg viewBox="0 0 100 140" className="w-16 h-auto rounded-md pointer-events-none bg-gray-100 p-1 border"><rect x="10" y="10" width="80" height="15" rx="3" fill="#cbd5e1"></rect><rect x="10" y="35" width="80" height="5" rx="2" fill="#e2e8f0"></rect><rect x="10" y="45" width="60" height="5" rx="2" fill="#e2e8f0"></rect><rect x="10" y="65" width="80" height="8" rx="3" fill="#cbd5e1"></rect><rect x="10" y="80" width="70" height="5" rx="2" fill="#e2e8f0"></rect><rect x="10" y="90" width="80" height="5" rx="2" fill="#e2e8f0"></rect><rect x="10" y="100" width="50" height="5" rx="2" fill="#e2e8f0"></rect></svg>
                    <span className="font-semibold text-sm text-gray-800">Clássico</span>
                  </div>
                  <div onClick={() => handleStyleChange('template', 'template-minimalist')} className={`template-option cursor-pointer border-2 rounded-xl p-2 flex items-center gap-4 ${data.style.template === 'template-minimalist' ? 'border-blue-600' : 'border-gray-300'}`}>
                    <svg viewBox="0 0 100 140" className="w-16 h-auto rounded-md pointer-events-none bg-gray-100 p-1 border"><rect x="10" y="10" width="80" height="10" rx="3" fill="#cbd5e1"></rect><rect x="10" y="30" width="40" height="5" rx="2" fill="#e2e8f0"></rect><line x1="10" y1="50" x2="90" y2="50" stroke="#e2e8f0" strokeWidth="2"></line><rect x="10" y="65" width="80" height="8" rx="3" fill="#cbd5e1"></rect><rect x="10" y="80" width="70" height="5" rx="2" fill="#e2e8f0"></rect></svg>
                    <span className="font-semibold text-sm text-gray-800">Minimalista</span>
                  </div>
                </div>
              </div>
              <div className="mt-4">
                <label className="block text-sm font-medium text-gray-700 mb-2">Escolha uma Cor de Destaque</label>
                <div id="color-palette" className="flex items-center gap-3">
                  {PRESET_THEME_COLORS.map(color => (
                    <button key={color}
                      type="button"
                      aria-label={`Selecionar cor ${color}`}
                      onClick={() => handleStyleChange('color', color)}
                      className={`color-option h-8 w-8 rounded-full border-4 shadow-sm transition-transform active:scale-95 ${data.style.color.toUpperCase() === color.toUpperCase() ? 'border-blue-600' : 'border-white'}`}
                      style={{ backgroundColor: color }}
                      data-color={color}></button>
                  ))}
                  <button
                    type="button"
                    aria-label="Selecionar cor personalizada"
                    onClick={openCustomColorPicker}
                    className={`relative h-8 w-8 rounded-full border-4 shadow-sm transition-transform active:scale-95 ${(!PRESET_THEME_COLORS.some(color => color.toUpperCase() === data.style.color.toUpperCase()) || isColorPickerOpen) ? 'border-blue-600' : 'border-white'}`}
                    style={{ background: 'conic-gradient(from 90deg, #ff0040, #ffcf00, #00d084, #00c2ff, #6347ff, #ff0040)' }}
                  >
                    <span className="absolute inset-[7px] flex items-center justify-center rounded-full bg-gray-900 text-white shadow">
                      <Plus size={11} strokeWidth={3} />
                    </span>
                  </button>
                </div>
              </div>
              {layoutAdjustmentEnabled && <div className="mt-4 rounded-xl border border-gray-200 p-4"><ResumeLayoutCard resume={data} onChange={scales => setData(prev => ({ ...prev, style: withResumeScales(prev.style, scales) }))} /></div>}
            </>
          );
          break;
        case 1:
          content = (
            <div className="space-y-4">
              <input type="text" name="name" placeholder="Nome Completo" className="w-full p-2 border rounded-md bg-white border-gray-300 text-gray-900"
                value={data.personalInfo.name}
                onChange={e => handlePersonalInfoChange('name', capitalizeName(e.target.value))}
                maxLength={CHAR_LIMITS.personalInfo.name} />
              <input type="text" name="jobTitle" placeholder="Cargo Desejado" className="w-full p-2 border rounded-md bg-white border-gray-300 text-gray-900"
                value={data.personalInfo.jobTitle}
                onChange={e => handlePersonalInfoChange('jobTitle', e.target.value)}
                maxLength={CHAR_LIMITS.personalInfo.jobTitle} />
              <input type="email" name="email" placeholder="E-mail" className="w-full p-2 border rounded-md bg-white border-gray-300 text-gray-900" value={data.personalInfo.email} onChange={e => handlePersonalInfoChange('email', e.target.value)} maxLength={CHAR_LIMITS.personalInfo.email} />

              {/* SEÇÃO DE TELEFONES EXPANSÍVEL */}
              <div className="space-y-3">
                {/* Campo Telefone Principal */}
                <div className="relative">
                  <input
                    type="tel"
                    name="phone"
                    placeholder={showSecondPhone || data.personalInfo.whatsappPhone ? "Telefone" : "Telefone"}
                    className="w-full p-2 border rounded-md bg-white border-gray-300 text-gray-900 pr-10"
                    value={data.personalInfo.phone}
                    onChange={e => handlePersonalInfoChange('phone', formatPhoneNumber(e.target.value))}
                    maxLength={15}
                  />
                  {/* Botão de adicionar segundo telefone */}
                  {!showSecondPhone && !data.personalInfo.whatsappPhone && (
                    <button
                      type="button"
                      onClick={() => setShowSecondPhone(true)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-indigo-600 hover:text-indigo-800 transition-colors"
                      title="Adicionar número de WhatsApp"
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="10" />
                        <line x1="12" y1="8" x2="12" y2="16" />
                        <line x1="8" y1="12" x2="16" y2="12" />
                      </svg>
                    </button>
                  )}
                </div>

                {/* Campo WhatsApp (expansível) */}
                {(showSecondPhone || data.personalInfo.whatsappPhone) && (
                  <div className="animate-fade-in">
                    <div className="relative">
                      <div className="absolute left-3 top-1/2 -translate-y-1/2 text-green-600">
                        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                          <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
                        </svg>
                      </div>
                      <input
                        type="tel"
                        placeholder="WhatsApp"
                        className="w-full p-2 pl-10 pr-10 border rounded-md bg-white border-gray-300 text-gray-900 border-green-200 focus:border-green-400 focus:ring-green-400"
                        value={data.personalInfo.whatsappPhone || ''}
                        onChange={e => handlePersonalInfoChange('whatsappPhone', formatPhoneNumber(e.target.value))}
                        maxLength={15}
                      />
                      {/* Botão de remover segundo telefone */}
                      <button
                        type="button"
                        onClick={() => {
                          handlePersonalInfoChange('whatsappPhone', '');
                          setShowSecondPhone(false);
                        }}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-red-500 transition-colors"
                        title="Remover WhatsApp"
                      >
                        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="12" cy="12" r="10" />
                          <line x1="8" y1="12" x2="16" y2="12" />
                        </svg>
                      </button>
                    </div>
                    <p className="text-xs text-green-600 mt-1 pl-1">Este número será usado no QR Code do currículo</p>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between mt-2">
                <label htmlFor="show-whatsapp-qr" className="text-sm font-medium text-gray-700 pl-1">Exibir QR Code WhatsApp</label>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input type="checkbox" id="show-whatsapp-qr" className="sr-only peer" checked={data.style.showQRCode} onChange={e => handleStyleChange('showQRCode', e.target.checked)} />
                  <div className="w-10 h-5 bg-gray-300 rounded-full peer-checked:bg-indigo-600 transition-colors duration-200"></div>
                  <div className="absolute left-0.5 top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform duration-200 peer-checked:translate-x-5"></div>
                </label>
              </div>
              <input type="text" placeholder="Link do LinkedIn (Opcional)" className="w-full p-2 border rounded-md bg-white border-gray-300 text-gray-900" value={data.personalInfo.linkedin || ''} onChange={e => handlePersonalInfoChange('linkedin', e.target.value)} />
              <div className="flex items-center justify-between mt-2">
                <label htmlFor="show-linkedin-qr" className="text-sm font-medium text-gray-700 pl-1">Exibir QR Code LinkedIn</label>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input type="checkbox" id="show-linkedin-qr" className="sr-only peer" checked={data.style.showLinkedinQr} onChange={e => handleStyleChange('showLinkedinQr', e.target.checked)} />
                  <div className="w-10 h-5 bg-gray-300 rounded-full peer-checked:bg-blue-700 transition-colors duration-200"></div>
                  <div className="absolute left-0.5 top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform duration-200 peer-checked:translate-x-5"></div>
                </label>
              </div>
              <input type="text" placeholder="Endereço (Ex: Cidade, Bairro)" className="w-full p-2 border rounded-md bg-white border-gray-300 text-gray-900" value={data.personalInfo.address} onChange={e => handlePersonalInfoChange('address', e.target.value)} maxLength={CHAR_LIMITS.personalInfo.address} />
              <input type="tel" placeholder="Idade" className="w-full p-2 border rounded-md bg-white border-gray-300 text-gray-900" value={data.personalInfo.age} onChange={e => handlePersonalInfoChange('age', e.target.value.replace(/\D/g, '').substring(0, 2))} maxLength={2} />
              <select className="w-full p-2 border rounded-md bg-white border-gray-300 text-gray-900" value={data.personalInfo.maritalStatus} onChange={e => handlePersonalInfoChange('maritalStatus', e.target.value)}>
                <option value="">Estado Civil</option>
                {MARITAL_STATUS_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
              </select>
              <select className="w-full p-2 border rounded-md bg-white border-gray-300 text-gray-900" value={data.personalInfo.cnh} onChange={e => handlePersonalInfoChange('cnh', e.target.value)}>
                <option value="">CNH</option>
                {CNH_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
              </select>
              <div className="mt-4">
                {!data.personalInfo.profilePicture ? (
                  <label htmlFor="profile-pic-upload" className="inline-flex items-center justify-center gap-2 w-full bg-indigo-100 text-indigo-700 font-medium py-2 px-4 rounded-xl cursor-pointer hover:bg-indigo-200 transition-all">
                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-upload"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" /></svg>
                    Carregar Foto
                  </label>
                ) : (
                  <div className="flex gap-3">
                    <label htmlFor="profile-pic-upload" className="flex-1 inline-flex items-center justify-center gap-2 w-full bg-indigo-100 text-indigo-700 font-medium py-2 px-4 rounded-xl cursor-pointer hover:bg-indigo-200 transition-all">
                      <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-repeat"><path d="m17 2 4 4-4 4" /><path d="M3 11v-1a4 4 0 0 1 4-4h14" /><path d="m7 22-4-4 4-4" /><path d="M21 13v1a4 4 0 0 1-4 4H3" /></svg>
                      Alterar
                    </label>
                    <button type="button" onClick={handleRemoveProfilePic} className="flex-1 inline-flex items-center justify-center gap-2 w-full bg-red-100 text-red-700 font-medium py-2 px-4 rounded-xl cursor-pointer hover:bg-red-200 transition-all">
                      <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-trash-2"><path d="M3 6h18" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /><line x1="10" y1="11" x2="10" y2="17" /><line x1="14" y1="11" x2="14" y2="17" /></svg>
                      Remover
                    </button>
                  </div>
                )}
                <input type="file" id="profile-pic-upload" accept="image/png, image/jpeg" onChange={handleProfilePicUpload} style={{ display: 'none' }} />
                <p className="text-xs text-gray-500 mt-1 text-center">PNG ou JPG (Recomendado: 1:1)</p>
              </div>
            </div>
          );
          break;
        case 2:
          content = (
            <>
              <textarea id="summary-textarea" placeholder="Fale sobre sua carreira, objetivos e qualificações..." className="w-full p-2 border rounded-md h-32 bg-white border-gray-300 text-gray-900"
                value={data.summary}
                onChange={e => setData(prev => ({ ...prev, summary: e.target.value.substring(0, CHAR_LIMITS.summary) }))}
                maxLength={CHAR_LIMITS.summary}></textarea>
              <CharacterCounter current={data.summary.length} max={CHAR_LIMITS.summary} />
              {data.summary.length > 0 && data.summary.length < 50 && (
                <p className="text-xs text-amber-600 mt-1 flex items-center gap-1">
                  <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                  Dica: um resumo mais completo destaca seu perfil profissional.
                </p>
              )}

              <div className="mt-4 space-y-2">
                <p className="text-sm text-gray-600 mb-2">Sugestões rápidas:</p>
                {SUMMARY_SUGGESTIONS.map((group, index) => (
                  <div key={index} className="border border-gray-200 rounded-xl overflow-hidden bg-white">
                    <button
                      type="button"
                      onClick={() => setExpandedSummaryGroup(expandedSummaryGroup === index ? null : index)}
                      className="w-full px-4 py-3 flex justify-between items-center text-left bg-gray-50 hover:bg-gray-100 transition-colors"
                    >
                      <span className="text-sm font-semibold text-gray-800">{group.title}</span>
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className={`text-gray-500 transition-transform duration-200 ${expandedSummaryGroup === index ? 'rotate-180' : ''}`}
                      >
                        <path d="m6 9 6 6 6-6" />
                      </svg>
                    </button>

                    {expandedSummaryGroup === index && (
                      <div className="p-3 bg-white border-t border-gray-100 flex flex-col gap-2 animate-fade-in">
                        {group.suggestions.map((suggestion, sIndex) => (
                          <button
                            key={sIndex}
                            type="button"
                            onClick={() => handleAddSummarySuggestion(suggestion)}
                            className="text-left text-xs p-2 rounded-md hover:bg-indigo-50 text-gray-700 hover:text-indigo-700 transition-colors border border-transparent hover:border-indigo-100 flex items-start gap-2 group"
                          >
                            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="flex-shrink-0 mt-0.5 text-gray-400 group-hover:text-indigo-500"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
                            <span>{suggestion}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <button type="button" onClick={handleEnhanceSummary} disabled={aiLoading.summary} className="mt-6 w-full flex items-center justify-center gap-2 bg-indigo-600 text-white font-semibold py-2 px-4 rounded-full hover:bg-indigo-700 transition-colors disabled:bg-indigo-400">
                {aiLoading.summary ? <svg className="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg> : <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-sparkles"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L12 3Z" /><path d="M5 3v4" /><path d="M19 17v4" /><path d="M3 5h4" /><path d="M17 19h4" /></svg>}
                <span>{aiLoading.summary ? 'Escrevendo...' : data.summary.trim() ? 'Aprimorar com IA' : 'Gerar com IA'}</span>
              </button>
              <p className="text-xs text-gray-500 mt-2 text-center">Escreva um pouco sobre você ou gere um resumo com base no cargo e nas experiências.</p>
            </>
          );
          break;
        case 3:
          content = (
            <>
              <div className="mb-6 p-4 border border-dashed rounded-xl bg-indigo-50/50">
                <h4 className="font-semibold text-gray-800 mb-2">Preenchimento Automático</h4>
                <p className="text-sm text-gray-600 mb-1">
                  Anexe o PDF da sua Carteira de Trabalho Digital para preencher suas experiências automaticamente.
                </p>
                <button type="button" onClick={() => setIsTutorialModalOpen(true)} className="text-xs font-semibold text-indigo-600 hover:underline mb-3">
                  Como baixar o PDF?
                </button>
                <div className="flex flex-col sm:flex-row gap-3">
                  <label htmlFor="experience-pdf-upload" className="flex-1 inline-flex items-center justify-center gap-2 w-full bg-indigo-100 text-indigo-700 font-medium py-2 px-4 rounded-xl cursor-pointer hover:bg-indigo-200 transition-all text-sm">
                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-paperclip"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.59a2 2 0 0 1-2.83-2.83l8.49-8.48" /></svg>
                    {experiencePdf ? experiencePdf.name : 'Selecionar PDF'}
                  </label>
                  <input
                    type="file"
                    id="experience-pdf-upload"
                    accept="application/pdf"
                    className="hidden"
                    onChange={e => {
                      if (e.target.files && e.target.files.length > 0) {
                        setExperiencePdf(e.target.files[0]);
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={handleAnalyzeExperiencePdf}
                    disabled={isAnalyzingPdf || !experiencePdf || data.experiences.length >= MAX_PROFESSIONAL_EXPERIENCES}
                    className="flex-1 inline-flex items-center justify-center gap-2 bg-indigo-600 text-white font-semibold py-2 px-4 rounded-xl hover:bg-indigo-700 transition-colors disabled:bg-indigo-400 disabled:cursor-not-allowed"
                  >
                    {isAnalyzingPdf ? <svg className="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg> : <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-scan-line"><path d="M3 7V5a2 2 0 0 1 2-2h2" /><path d="M17 3h2a2 2 0 0 1 2 2v2" /><path d="M21 17v2a2 2 0 0 1-2 2h-2" /><path d="M7 21H5a2 2 0 0 1-2-2v-2" /><path d="M7 12h10" /></svg>}
                    <span>{isAnalyzingPdf ? 'Analisando...' : 'Analisar PDF'}</span>
                  </button>
                </div>
              </div>
              <div id="experience-list" className="space-y-4">
                {data.experiences.map((exp, index) => {
                  const isOpen = openAccordion.experience === exp.id;
                  return (
                    <div
                      key={exp.id}
                      className="bg-white border rounded-xl shadow-sm overflow-hidden transition-all duration-200"
                      draggable
                      onDragStart={(e) => onDragStart(e, index)}
                      onDragEnter={(e) => onDragEnter(e, index)}
                      onDragEnd={(e) => onDragEnd(e, 'experiences')}
                      onDragOver={onDragOver}
                    >
                      <div className="p-4 flex justify-between items-center cursor-pointer bg-gray-50 hover:bg-gray-100 transition-colors group" onClick={() => handleAccordionToggle('experience', exp.id)}>
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="flex flex-col items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                            <button type="button" onClick={() => moveItem('experiences', index, -1)} disabled={index === 0} className="text-gray-400 hover:text-gray-600 disabled:opacity-30 p-0.5 rounded hover:bg-gray-200 transition-colors"><ChevronUp size={14} /></button>
                            <GripVertical size={16} className="text-gray-300 hidden sm:block" />
                            <button type="button" onClick={() => moveItem('experiences', index, 1)} disabled={index === data.experiences.length - 1} className="text-gray-400 hover:text-gray-600 disabled:opacity-30 p-0.5 rounded hover:bg-gray-200 transition-colors"><ChevronDown size={14} /></button>
                          </div>
                          <h4 className="font-semibold text-gray-800 truncate">{exp.jobTitle || 'Nova Experiência'}</h4>
                        </div>
                        <div className="flex items-center gap-2">
                          <button type="button" onClick={(e) => { e.stopPropagation(); onRequestDelete({ id: exp.id, type: 'experience' }); }} className="text-gray-400 hover:text-red-500"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /><line x1="10" y1="11" x2="10" y2="17" /><line x1="14" y1="11" x2="14" y2="17" /></svg></button>
                          <svg className={`w-5 h-5 text-gray-500 transition-transform ${isOpen ? 'rotate-180' : ''}`} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" clipRule="evenodd" /></svg>
                        </div>
                      </div>
                      {isOpen && (
                        <div className="p-4 border-t border-gray-200 space-y-3">
                          {/* Cargo com autocomplete */}
                          <div className="relative">
                            <input type="text" placeholder="Cargo" className="w-full p-2 border rounded-lg bg-white border-gray-300 text-gray-900" value={exp.jobTitle}
                              onChange={e => { updateExperience(exp.id, 'jobTitle', e.target.value); setAutocompleteField(`job-${exp.id}`); }}
                              onFocus={() => setAutocompleteField(`job-${exp.id}`)}
                              onBlur={() => setTimeout(() => setAutocompleteField(null), 150)}
                              maxLength={CHAR_LIMITS.experience.jobTitle} autoComplete="off" />
                            {autocompleteField === `job-${exp.id}` && exp.jobTitle.length >= 2 && (() => {
                              const filtered = JOB_SUGGESTIONS.filter(s => s.toLowerCase().includes(exp.jobTitle.toLowerCase())).slice(0, 5);
                              return filtered.length > 0 ? (
                                <div className="absolute z-20 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-xl shadow-lg max-h-40 overflow-y-auto">
                                  {filtered.map(s => (
                                    <button key={s} type="button" className="w-full text-left px-3 py-2 text-sm text-gray-700 hover:bg-blue-50 hover:text-blue-700 transition-colors"
                                      onMouseDown={() => { updateExperience(exp.id, 'jobTitle', s); setAutocompleteField(null); }}>{s}</button>
                                  ))}
                                </div>
                              ) : null;
                            })()}
                          </div>
                          {/* Empresa com autocomplete */}
                          <div className="relative">
                            <input type="text" placeholder="Empresa" className="w-full p-2 border rounded-lg bg-white border-gray-300 text-gray-900" value={exp.company}
                              onChange={e => { updateExperience(exp.id, 'company', e.target.value); setAutocompleteField(`company-${exp.id}`); }}
                              onFocus={() => setAutocompleteField(`company-${exp.id}`)}
                              onBlur={() => setTimeout(() => setAutocompleteField(null), 150)}
                              maxLength={CHAR_LIMITS.experience.company} autoComplete="off" />
                            {autocompleteField === `company-${exp.id}` && exp.company.length >= 2 && (() => {
                              const filtered = COMPANY_SUGGESTIONS.filter(s => s.toLowerCase().includes(exp.company.toLowerCase())).slice(0, 5);
                              return filtered.length > 0 ? (
                                <div className="absolute z-20 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-xl shadow-lg max-h-40 overflow-y-auto">
                                  {filtered.map(s => (
                                    <button key={s} type="button" className="w-full text-left px-3 py-2 text-sm text-gray-700 hover:bg-blue-50 hover:text-blue-700 transition-colors"
                                      onMouseDown={() => { updateExperience(exp.id, 'company', s); setAutocompleteField(null); }}>{s}</button>
                                  ))}
                                </div>
                              ) : null;
                            })()}
                          </div>
                          <input type="text" placeholder="Local (Ex: São Paulo, SP)" className="w-full p-2 border rounded-lg bg-white border-gray-300 text-gray-900" value={exp.location} onChange={e => updateExperience(exp.id, 'location', e.target.value)} maxLength={CHAR_LIMITS.experience.location} />
                          <div className="flex gap-3">
                            <input type="text" placeholder="Início (Ex: Jan 2020)" className="w-1/2 p-2 border rounded-lg bg-white border-gray-300 text-gray-900" value={exp.startDate} onChange={e => updateExperience(exp.id, 'startDate', e.target.value)} maxLength={CHAR_LIMITS.experience.date} />
                            <input type="text" placeholder="Fim (Ex: Atual)" className="w-1/2 p-2 border rounded-lg bg-white border-gray-300 text-gray-900" value={exp.endDate} onChange={e => updateExperience(exp.id, 'endDate', e.target.value)} maxLength={CHAR_LIMITS.experience.date} />
                          </div>
                          <div>
                            <textarea placeholder="Principais responsabilidades e conquistas..." className="w-full p-2 border rounded-lg h-24 bg-white border-gray-300 text-gray-900"
                              value={exp.description}
                              onChange={e => updateExperience(exp.id, 'description', e.target.value.substring(0, CHAR_LIMITS.experience.description))}
                              maxLength={CHAR_LIMITS.experience.description}></textarea>
                            <CharacterCounter current={exp.description.length} max={CHAR_LIMITS.experience.description} />
                          </div>
                          <button type="button" onClick={() => handleEnhanceExperience(exp)} disabled={aiLoading[exp.id]} className="mt-2 w-full flex items-center justify-center gap-2 bg-indigo-100 text-indigo-700 font-semibold py-2 px-4 rounded-full hover:bg-indigo-200 transition-colors text-sm disabled:bg-indigo-50">
                            {aiLoading[exp.id] ? '...' : 'Escrever com IA'}
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
              <button
                type="button"
                onClick={addExperience}
                disabled={data.experiences.length >= MAX_PROFESSIONAL_EXPERIENCES}
                className="mt-6 w-full bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold py-2 px-4 rounded-full transition-colors flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-gray-100"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="16" /><line x1="8" y1="12" x2="16" y2="12" /></svg>
                Adicionar mais ({data.experiences.length}/{MAX_PROFESSIONAL_EXPERIENCES})
              </button>
              {data.experiences.length > 0 && data.experiences.every(e => e.description.length === 0) && (
                <p className="text-xs text-amber-600 mt-2 flex items-center gap-1">
                  <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                  Descreva suas atividades em cada experiencia para um curriculo mais completo.
                </p>
              )}
            </>
          );
          break;
        case 4:
          content = (
            <>
              <label className="block text-sm font-medium text-gray-700 mb-2">Preenchimento Rápido</label>
              <div className="flex flex-wrap gap-2 mb-4">
                {EDUCATION_SHORTCUTS.map(degree => (
                  <button key={degree} type="button" onClick={() => handleEducationShortcut(degree)}
                    className={`py-2 px-3 rounded-lg text-sm font-medium transition-all bg-indigo-100 text-indigo-700 hover:bg-indigo-200`}>
                    {degree}
                  </button>
                ))}
              </div>
              <div id="education-list" className="space-y-4">
                {data.education.map((edu, index) => {
                  const isOpen = openAccordion.education === edu.id;
                  return (
                    <div
                      key={edu.id}
                      className="bg-white border rounded-xl shadow-sm overflow-hidden transition-all duration-200"
                      draggable
                      onDragStart={(e) => onDragStart(e, index)}
                      onDragEnter={(e) => onDragEnter(e, index)}
                      onDragEnd={(e) => onDragEnd(e, 'education')}
                      onDragOver={onDragOver}
                    >
                      <div className="p-4 flex justify-between items-center cursor-pointer bg-gray-50 hover:bg-gray-100 transition-colors group" onClick={() => handleAccordionToggle('education', edu.id)}>
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="flex flex-col items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                            <button type="button" onClick={() => moveItem('education', index, -1)} disabled={index === 0} className="text-gray-400 hover:text-gray-600 disabled:opacity-30 p-0.5 rounded hover:bg-gray-200 transition-colors"><ChevronUp size={14} /></button>
                            <GripVertical size={16} className="text-gray-300 hidden sm:block" />
                            <button type="button" onClick={() => moveItem('education', index, 1)} disabled={index === data.education.length - 1} className="text-gray-400 hover:text-gray-600 disabled:opacity-30 p-0.5 rounded hover:bg-gray-200 transition-colors"><ChevronDown size={14} /></button>
                          </div>
                          <h4 className="font-semibold text-gray-800 truncate">{edu.degree || 'Nova Formação'}</h4>
                        </div>
                        <div className="flex items-center gap-2">
                          <button type="button" onClick={(e) => { e.stopPropagation(); onRequestDelete({ id: edu.id, type: 'education' }); }} className="text-gray-400 hover:text-red-500"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /><line x1="10" y1="11" x2="10" y2="17" /><line x1="14" y1="11" x2="14" y2="17" /></svg></button>
                          <svg className={`w-5 h-5 text-gray-500 transition-transform ${isOpen ? 'rotate-180' : ''}`} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" clipRule="evenodd" /></svg>
                        </div>
                      </div>
                      {isOpen && (
                        <div className="p-4 border-t border-gray-200 space-y-3">
                          <input type="text" placeholder="Curso/Formação" className="w-full p-2 border rounded-lg bg-white border-gray-300 text-gray-900" value={edu.degree} onChange={e => updateEducation(edu.id, 'degree', e.target.value)} maxLength={CHAR_LIMITS.education.degree} />
                          <input type="text" placeholder="Instituição de Ensino" className="w-full p-2 border rounded-lg bg-white border-gray-300 text-gray-900" value={edu.institution} onChange={e => updateEducation(edu.id, 'institution', e.target.value)} maxLength={CHAR_LIMITS.education.institution} />
                          <div className="flex gap-3">
                            <input type="tel" placeholder="Início (Ex: 2016)" className="w-1/2 p-2 border rounded-lg bg-white border-gray-300 text-gray-900" value={edu.startDate} onChange={e => updateEducation(edu.id, 'startDate', e.target.value.replace(/\D/g, '').substring(0, 4))} maxLength={4} />
                            <div className="w-1/2 relative">
                              <input
                                type="text"
                                placeholder="Fim (Ex: 2020)"
                                className={`w-full p-2 border rounded-lg bg-white border-gray-300 text-gray-900 ${edu.endDate === 'Atualmente' ? 'bg-gray-100 text-gray-500' : ''}`}
                                value={edu.endDate}
                                onChange={e => {
                                  const val = e.target.value.replace(/\D/g, '').substring(0, 4);
                                  updateEducation(edu.id, 'endDate', val);
                                }}
                                maxLength={edu.endDate === 'Atualmente' ? 20 : 4}
                                disabled={edu.endDate === 'Atualmente'}
                              />
                            </div>
                          </div>
                          <div className="flex items-center gap-2 mt-1">
                            <input
                              id={`currently-studying-${edu.id}`}
                              type="checkbox"
                              checked={edu.endDate === 'Atualmente'}
                              onChange={(e) => {
                                updateEducation(edu.id, 'endDate', e.target.checked ? 'Atualmente' : '');
                              }}
                              className="w-4 h-4 text-indigo-600 border-gray-300 rounded focus:ring-indigo-500 cursor-pointer"
                            />
                            <label htmlFor={`currently-studying-${edu.id}`} className="text-sm text-gray-700 cursor-pointer select-none">
                              Cursando atualmente
                            </label>
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
              <button type="button" onClick={addEducation} className="mt-6 w-full bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold py-2 px-4 rounded-full transition-colors flex items-center justify-center gap-2">
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="16" /><line x1="8" y1="12" x2="16" y2="12" /></svg>
                Adicionar mais
              </button>
            </>
          );
          break;
        case 5:
          content = (
            <>
              <label className="block text-sm font-medium text-gray-700 mb-2">Sugestões (clique para adicionar):</label>
              <div className="flex flex-wrap gap-2 mb-4">
                {COURSE_SUGGESTIONS.map(courseName => (
                  <button key={courseName} type="button" onClick={() => handleAddCourseSuggestion(courseName)}
                    className={`py-2 px-3 rounded-lg text-sm font-medium transition-all bg-indigo-100 text-indigo-700 hover:bg-indigo-200`}>
                    {courseName}
                  </button>
                ))}
              </div>
              <div id="course-list" className="space-y-4">
                {data.courses.map((course, index) => {
                  const isOpen = openAccordion.course === course.id;
                  return (
                    <div
                      key={course.id}
                      className="bg-white border rounded-xl shadow-sm overflow-hidden transition-all duration-200"
                      draggable
                      onDragStart={(e) => onDragStart(e, index)}
                      onDragEnter={(e) => onDragEnter(e, index)}
                      onDragEnd={(e) => onDragEnd(e, 'courses')}
                      onDragOver={onDragOver}
                    >
                      <div className="p-4 flex justify-between items-center cursor-pointer bg-gray-50 hover:bg-gray-100 transition-colors group" onClick={() => handleAccordionToggle('course', course.id)}>
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="flex flex-col items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                            <button type="button" onClick={() => moveItem('courses', index, -1)} disabled={index === 0} className="text-gray-400 hover:text-gray-600 disabled:opacity-30 p-0.5 rounded hover:bg-gray-200 transition-colors"><ChevronUp size={14} /></button>
                            <GripVertical size={16} className="text-gray-300 hidden sm:block" />
                            <button type="button" onClick={() => moveItem('courses', index, 1)} disabled={index === data.courses.length - 1} className="text-gray-400 hover:text-gray-600 disabled:opacity-30 p-0.5 rounded hover:bg-gray-200 transition-colors"><ChevronDown size={14} /></button>
                          </div>
                          <h4 className="font-semibold text-gray-800 truncate">{course.name || 'Novo Curso'}</h4>
                        </div>
                        <div className="flex items-center gap-2">
                          <button type="button" onClick={(e) => { e.stopPropagation(); onRequestDelete({ id: course.id, type: 'course' }); }} className="text-gray-400 hover:text-red-500"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /><line x1="10" y1="11" x2="10" y2="17" /><line x1="14" y1="11" x2="14" y2="17" /><line x1="14" y1="11" x2="14" y2="17" /></svg></button>
                          <svg className={`w-5 h-5 text-gray-500 transition-transform ${isOpen ? 'rotate-180' : ''}`} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" clipRule="evenodd" /></svg>
                        </div>
                      </div>
                      {isOpen && (
                        <div className="p-4 border-t border-gray-200 space-y-3">
                          <input type="text" placeholder="Nome do Curso" className="w-full p-2 border rounded-lg bg-white border-gray-300 text-gray-900" value={course.name} onChange={e => updateCourse(course.id, 'name', e.target.value)} maxLength={CHAR_LIMITS.course.name} />
                          <input type="text" placeholder="Instituição" className="w-full p-2 border rounded-lg bg-white border-gray-300 text-gray-900" value={course.institution} onChange={e => updateCourse(course.id, 'institution', e.target.value)} maxLength={CHAR_LIMITS.course.institution} />
                          <input type="tel" placeholder="Conclusão (Ex: 2023)" className="w-full p-2 border rounded-lg bg-white border-gray-300 text-gray-900" value={course.completionDate} onChange={e => updateCourse(course.id, 'completionDate', e.target.value.replace(/\D/g, '').substring(0, 4))} maxLength={4} />
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
              <button type="button" onClick={addCourse} className="mt-6 w-full bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold py-2 px-4 rounded-full transition-colors flex items-center justify-center gap-2">
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="16" /><line x1="8" y1="12" x2="16" y2="12" /></svg>
                Adicionar mais
              </button>
            </>
          );
          break;
        case 6:
          content = (
            <>
              <label className="block text-sm font-medium text-gray-700 mb-2">Sugestões (clique para adicionar):</label>
              <div className="flex flex-wrap gap-2 mb-4">
                {LANGUAGE_SUGGESTIONS.map(lang => (
                  <button key={lang} type="button" onClick={() => handleAddLanguageSuggestion(lang)}
                    disabled={data.languages.some(l => l.language.toLowerCase() === lang.toLowerCase())}
                    className={`py-2 px-3 rounded-lg text-sm font-medium transition-all bg-indigo-100 text-indigo-700 hover:bg-indigo-200 disabled:opacity-50 disabled:cursor-not-allowed`}>
                    {lang}
                  </button>
                ))}
              </div>
              <div id="language-list" className="space-y-4">
                {data.languages.map((lang, index) => {
                  const isOpen = openAccordion.language === lang.id;
                  return (
                    <div
                      key={lang.id}
                      className="bg-white border rounded-xl shadow-sm overflow-hidden transition-all duration-200"
                      draggable
                      onDragStart={(e) => onDragStart(e, index)}
                      onDragEnter={(e) => onDragEnter(e, index)}
                      onDragEnd={(e) => onDragEnd(e, 'languages')}
                      onDragOver={onDragOver}
                    >
                      <div className="p-4 flex justify-between items-center cursor-pointer bg-gray-50 hover:bg-gray-100 transition-colors group" onClick={() => handleAccordionToggle('language', lang.id)}>
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="flex flex-col items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                            <button type="button" onClick={() => moveItem('languages', index, -1)} disabled={index === 0} className="text-gray-400 hover:text-gray-600 disabled:opacity-30 p-0.5 rounded hover:bg-gray-200 transition-colors"><ChevronUp size={14} /></button>
                            <GripVertical size={16} className="text-gray-300 hidden sm:block" />
                            <button type="button" onClick={() => moveItem('languages', index, 1)} disabled={index === data.languages.length - 1} className="text-gray-400 hover:text-gray-600 disabled:opacity-30 p-0.5 rounded hover:bg-gray-200 transition-colors"><ChevronDown size={14} /></button>
                          </div>
                          <h4 className="font-semibold text-gray-800 truncate">{lang.language || 'Novo Idioma'}</h4>
                        </div>
                        <div className="flex items-center gap-2">
                          <button type="button" onClick={(e) => { e.stopPropagation(); onRequestDelete({ id: lang.id, type: 'language' }); }} className="text-gray-400 hover:text-red-500"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /><line x1="10" y1="11" x2="10" y2="17" /><line x1="14" y1="11" x2="14" y2="17" /></svg></button>
                          <svg className={`w-5 h-5 text-gray-500 transition-transform ${isOpen ? 'rotate-180' : ''}`} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" clipRule="evenodd" /></svg>
                        </div>
                      </div>
                      {isOpen && (
                        <div className="p-4 border-t border-gray-200 space-y-3">
                          <input type="text" placeholder="Idioma (Ex: Inglês)" className="w-full p-2 border rounded-lg bg-white border-gray-300 text-gray-900" value={lang.language} onChange={e => updateLanguage(lang.id, 'language', e.target.value)} maxLength={CHAR_LIMITS.language.language} />
                          <select className="w-full p-2 border rounded-lg bg-white border-gray-300 text-gray-900" value={lang.proficiency} onChange={e => updateLanguage(lang.id, 'proficiency', e.target.value as Language['proficiency'])}>
                            <option value="">Nível de Proficiência</option>
                            {PROFICIENCY_LEVELS.map(level => <option key={level} value={level}>{level}</option>)}
                          </select>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
              <button type="button" onClick={addLanguage} className="mt-6 w-full bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold py-2 px-4 rounded-full transition-colors flex items-center justify-center gap-2">
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="16" /><line x1="8" y1="12" x2="16" y2="12" /></svg>
                Adicionar mais
              </button>
            </>
          );
          break;
        case 7:
          content = (
            <>
              {/* --- ÁREA DE INPUT COM FIX PARA MOBILE (min-w-0) --- */}
              <div className="flex gap-2 mb-2">
                <input
                  type="text"
                  placeholder="Ex: HTML, CSS, Liderança"
                  className="flex-1 min-w-0 p-2 border rounded-md bg-white border-gray-300 text-gray-900"
                  value={currentSkillInput}
                  onChange={(e) => setCurrentSkillInput(e.target.value)}
                  onKeyDown={handleSkillInputKeyDown}
                  maxLength={CHAR_LIMITS.skills}
                />
                <button
                  type="button"
                  onClick={() => addSkill(currentSkillInput)}
                  className="bg-indigo-600 text-white font-medium px-4 rounded-md hover:bg-indigo-700"
                >
                  Adicionar
                </button>
              </div>
              <p className="text-xs text-gray-500 mt-1 mb-4">Digite uma habilidade e clique em adicionar.</p>
              {data.skills.length === 0 && (
                <p className="text-xs text-amber-600 mb-3 flex items-center gap-1">
                  <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                  Adicione pelo menos 3 habilidades para destacar seu perfil.
                </p>
              )}

              {/* --- LISTA DE TAGS JÁ ADICIONADAS --- */}
              <div className="flex flex-wrap gap-2 mb-6">
                {data.skills.length > 0 ? (
                  data.skills.map((skill, index) => (
                    <span key={index} className="inline-flex items-center gap-1 bg-indigo-100 text-indigo-800 text-sm font-medium px-3 py-1 rounded-full">
                      {skill}
                      <button
                        type="button"
                        onClick={() => removeSkill(skill)}
                        className="text-indigo-600 hover:text-red-500 ml-1 focus:outline-none"
                        title="Remover habilidade"
                      >
                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                      </button>
                    </span>
                  ))
                ) : (
                  <p className="text-gray-400 italic text-sm w-full text-center">Nenhuma habilidade adicionada.</p>
                )}
              </div>

              {/* --- SUGESTÕES --- */}
              <div className="mb-2">
                <label className="block text-sm font-medium text-gray-700">Sugestões rápidas:</label>
              </div>

              <div className="flex flex-wrap gap-2">
                {SKILL_SUGGESTIONS.map(skill => (
                  <button key={skill} type="button"
                    onClick={() => addSkill(skill)}
                    disabled={data.skills.map(s => s.toLowerCase()).includes(skill.toLowerCase())}
                    className="py-1 px-3 rounded-full text-xs font-medium transition-all bg-gray-200 text-gray-800 hover:bg-gray-300 disabled:opacity-50 disabled:cursor-not-allowed">
                    {skill}
                  </button>
                ))}
              </div>

              {aiSkillSuggestions.length > 0 && (
                <>
                  <label className="block text-sm font-medium text-gray-700 mt-4 mb-2">Sugestões da IA:</label>
                  <div className="flex flex-wrap gap-2">
                    {aiSkillSuggestions.map(skill => (
                      <button key={skill} type="button"
                        onClick={() => addSkill(skill)}
                        disabled={data.skills.map(s => s.toLowerCase()).includes(skill.toLowerCase())}
                        className="py-1 px-3 rounded-full text-xs font-medium transition-all bg-indigo-100 text-indigo-700 hover:bg-indigo-200 disabled:opacity-50 disabled:cursor-not-allowed">
                        {skill}
                      </button>
                    ))}
                  </div>
                </>
              )}

              <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
                {aiSkillSuggestions.length > 0 && (
                  <button
                    type="button"
                    onClick={handleSuggestSkills}
                    disabled={aiLoading.skills || !data.personalInfo.jobTitle}
                    className="w-full sm:w-auto flex items-center justify-center gap-2 bg-gray-200 text-gray-800 font-semibold py-2 px-4 rounded-full hover:bg-gray-300 transition-colors disabled:opacity-50 text-sm"
                    title={!data.personalInfo.jobTitle ? "Preencha o seu Cargo Desejado primeiro" : "Buscar novas sugestões"}
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-refresh-cw"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" /><path d="M21 3v5h-5" /><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" /><path d="M3 21v-5h5" /></svg>
                    <span>Atualizar</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSuggestSkills}
                  disabled={aiLoading.skills || !data.personalInfo.jobTitle}
                  className="w-full sm:w-auto flex items-center justify-center gap-2 bg-indigo-600 text-white font-semibold py-2 px-6 rounded-full hover:bg-indigo-700 transition-colors disabled:bg-indigo-400"
                  title={!data.personalInfo.jobTitle ? "Preencha o seu Cargo Desejado primeiro" : "Sugerir habilidades com Inteligência Artificial"}
                >
                  {aiLoading.skills ? (
                    <svg className="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                  ) : (
                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-sparkles"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L12 3Z" /><path d="M5 3v4" /><path d="M19 17v4" /><path d="M3 5h4" /><path d="M17 19h4" /></svg>
                  )}
                  <span>{aiSkillSuggestions.length > 0 ? 'Sugerir Mais' : 'Sugerir com IA'}</span>
                </button>
              </div>

              {/* --- BOTÃO DE EXPERIMENTAR OUTROS TEMPLATES (DELAY 3s) --- */}
              {showTemplateSuggestion && (
                <div className="mt-8 pt-4 border-t border-gray-100 animate-fade-in">
                  <div className="bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-100 rounded-xl p-4 flex flex-col items-center text-center shadow-sm">
                    <div className="mb-2 p-2 bg-white rounded-full shadow-sm text-indigo-600">
                      <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-palette"><circle cx="13.5" cy="6.5" r=".5" /><circle cx="17.5" cy="10.5" r=".5" /><circle cx="8.5" cy="7.5" r=".5" /><circle cx="6.5" cy="12.5" r=".5" /><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" /></svg>
                    </div>
                    <h4 className="font-semibold text-gray-800 mb-1">Quer ver como fica em outro estilo?</h4>
                    <p className="text-xs text-gray-600 mb-3 max-w-xs">Seus dados já estão salvos. Experimente mudar o design antes de finalizar.</p>
                    <button
                      onClick={handleTryOtherTemplates}
                      className="text-sm font-semibold text-indigo-600 bg-white border border-indigo-200 hover:bg-indigo-50 hover:border-indigo-300 py-2 px-6 rounded-full transition-all shadow-sm hover:shadow"
                    >
                      Experimentar Templates
                    </button>
                  </div>
                </div>
              )}
            </>
          );
          break;
        default:
          content = null;
      }
      return <div key={index} ref={el => { if (el) stepRefs.current[index] = el }} className={`wizard-step p-4 ${currentStep === index ? 'step-active' : ''}`}>{content}</div>
    });
  };

  const getFinalButtonText = () => {
    if (hasPaidInSession) return "Baixar PDF";
    if (selectedProduct === 'pdf_plus_site') return "Pagar e Criar Site";
    if (isEditing) return "Pagar e baixar";
    return "Pagar e baixar";
  };

  const targetNextText = getNextButtonText(
    isFinished,
    hasPaidInSession,
    selectedProduct,
    isEditing,
    isDemoMode,
    currentStep
  );

  const isPaymentText = 
    displayedNextText === 'Pagar e baixar' || 
    displayedNextText === 'Pagar e Criar Site' || 
    displayedNextText === 'Baixar PDF' ||
    isPaymentProcessing;

  // Flag reativa: quando targetNextText muda, isTextTransitioning fica true
  // até o timeout atualizar displayedNextText (200ms depois).
  const isTextTransitioning = targetNextText !== displayedNextText;

  useEffect(() => {
    if (!displayedNextText) {
      setDisplayedNextText(targetNextText);
      return;
    }

    if (targetNextText !== displayedNextText) {
      // Aguarda a animação de saída Apple-style (200ms) completar,
      // depois troca o texto → key muda → botão remonta com animação de entrada.
      const timer = setTimeout(() => {
        setDisplayedNextText(targetNextText);
      }, 200);

      return () => clearTimeout(timer);
    }
  }, [targetNextText, displayedNextText]);

  /*
  const renderWizardNav = (className: string) => (
    <div id="wizard-nav" className={className}>
      <button type="button" onClick={handlePrev} disabled={currentStep === 0 && !isFinished} className="bg-gray-200 text-gray-800 font-semibold py-2 px-4 rounded-full hover:bg-gray-300 disabled:opacity-50 disabled:cursor-not-allowed transition-all">
        {isFinished ? 'Voltar' : 'Anterior'}
      </button>

      {isFinished ? (
        <div className="flex flex-grow flex-col gap-2 sm:flex-row">
          {hasPaidInSession && (
            <button type="button" onClick={onRequestWordDownload} disabled={isPaymentProcessing} className="flex items-center justify-center gap-2 rounded-full border border-blue-200 bg-white px-4 py-2 font-semibold text-blue-700 transition-all hover:bg-blue-50 disabled:opacity-60">
              <FileText size={18} />
              Baixar Word
            </button>
          )}
          <button type="button" onClick={handlePaymentClick} disabled={isPaymentProcessing} className={`btn-primary text-white font-semibold py-2 px-4 rounded-full transition-all flex-grow flex items-center justify-center gap-2 ${!isTermsAccepted && !hasPaidInSession ? 'opacity-70' : ''}`}>
            {isPaymentProcessing ? (
              <svg className="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
            ) : (
              hasPaidInSession
                ? <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
                : <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-dollar-sign"><line x1="12" x2="12" y1="2" y2="22" /><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" /></svg>
            )}
            {isPaymentProcessing ? 'Processando...' : getFinalButtonText()}
          </button>
        </div>
      ) : (
        <button type="button" onClick={handleNext} className="btn-primary text-white font-semibold py-2 px-4 rounded-full transition-all flex-grow">
          {(isDemoMode && currentStep === 0) ? 'Começar' : (currentStep === WIZARD_STEPS.length - 1 ? 'Concluir' : 'Próximo')}
        </button>
      )}
    </div>
  );
  */

  const handleWizardAgendaNavChange = (action: WizardAgendaNavAction) => {
    if (action === 'prev' && currentStep === 0 && !isFinished) return;
    if (action === 'prev') {
      handlePrev();
      return;
    }
    handleNext();
  };

  const pdfPrice = Math.max(0.01, 5 - (appliedCoupon?.discount || 0));
  const selectedPrice = selectedProduct === 'pdf_plus_site' ? pdfPrice + 10 : pdfPrice;
  const colorAreaBase = hsvToHex({ h: colorPickerHsv.h, s: 100, v: 100 });
  const colorPreviewHex = normalizeHex(data.style.color || '') || DEFAULT_CUSTOM_COLOR;

  const nextBtnClass = `vel-agenda-wizard-action vel-agenda-wizard-action-next ${liquidNavConfig?.nextUseGlass ? 'vel-btn-glass' : 'vel-btn-gradient'}`;

  return (
    <React.Fragment>

      {/* --- MODAL DE TERMOS --- */}
      <TermsModal isOpen={isTermsModalOpen} onClose={() => setIsTermsModalOpen(false)} />

      {/* --- MODAL DE RECORTE DE FOTO --- */}
      <PhotoCropModal
        isOpen={!!pendingCropImage}
        imageSrc={pendingCropImage || ''}
        onConfirm={handleCropConfirm}
        onCancel={() => setPendingCropImage(null)}
      />

      {isColorPickerOpen && (
        <StableModalOverlay
          enabled={true}
          className="z-[9999]"
        >
          <div className="nav-experiment-modal-backdrop" />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Selecionar cor personalizada"
            className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 relative m-auto nav-experiment-modal-panel"
            data-modal-scroll-allowed
            onClick={event => event.stopPropagation()}
          >
            <style>{`
              .vel-theme-hue {
                -webkit-appearance: none;
                appearance: none;
              }
              .vel-theme-hue::-webkit-slider-thumb {
                -webkit-appearance: none;
                appearance: none;
                width: 20px;
                height: 20px;
                border-radius: 999px;
                background: #ffffff;
                border: 3px solid currentColor;
                box-shadow: 0 1px 6px rgba(0,0,0,0.3);
                cursor: pointer;
              }
              .vel-theme-hue::-moz-range-thumb {
                width: 20px;
                height: 20px;
                border-radius: 999px;
                background: #ffffff;
                border: 3px solid currentColor;
                box-shadow: 0 1px 6px rgba(0,0,0,0.3);
                cursor: pointer;
              }
            `}</style>

            {/* Header */}
            <div className="flex items-center justify-between gap-3 mb-5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0" style={{ backgroundColor: colorPreviewHex + '18' }}>
                  <span className="block h-5 w-5 rounded-full shadow-sm" style={{ backgroundColor: colorPreviewHex }} />
                </div>
                <div>
                  <h3 className="text-xl font-bold text-gray-800">Escolha uma cor</h3>
                  <p className="text-sm text-gray-500">Ajuste o tom do currículo.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsColorPickerOpen(false)}
                className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
                aria-label="Fechar seletor de cor"
              >
                <X size={18} />
              </button>
            </div>

            {/* Area de cor (saturation/brightness) */}
            <div
              className="relative h-[140px] w-full cursor-crosshair overflow-hidden rounded-xl"
              style={{
                background: `linear-gradient(to top, #050505, rgba(5,5,5,0)), linear-gradient(to right, #ffffff, rgba(255,255,255,0)), ${colorAreaBase}`,
                touchAction: 'none',
              }}
              onPointerDown={event => {
                event.currentTarget.setPointerCapture(event.pointerId);
                handleColorAreaPointer(event);
              }}
              onPointerMove={event => {
                if (event.buttons !== 1) return;
                handleColorAreaPointer(event);
              }}
            >
              <span
                className="pointer-events-none absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white shadow-[0_1px_6px_rgba(0,0,0,0.45)]"
                style={{ left: `${colorPickerHsv.s}%`, top: `${100 - colorPickerHsv.v}%` }}
              />
            </div>

            {/* Slider de matiz */}
            <input
              type="range"
              min={0}
              max={360}
              value={colorPickerHsv.h}
              onChange={event => updateColorFromHsv({ ...colorPickerHsv, h: Number(event.target.value) })}
              className="vel-theme-hue mt-4 h-3 w-full rounded-full outline-none"
              style={{ background: 'linear-gradient(90deg, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)', touchAction: 'none', color: colorPreviewHex }}
              aria-label="Matiz da cor"
            />

            {/* Sugestões */}
            <div className="mt-5">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-400">Sugestões</p>
              <div className="flex items-center gap-2">
                {CUSTOM_COLOR_SUGGESTIONS.map(color => (
                  <button
                    key={color}
                    type="button"
                    aria-label={`Selecionar cor sugerida ${color}`}
                    onClick={() => applyCustomColor(color)}
                    className={`h-7 w-7 rounded-full border-[2.5px] shadow-sm transition-transform hover:scale-110 active:scale-95 ${colorPreviewHex.toUpperCase() === color.toUpperCase() ? 'border-blue-500 ring-2 ring-blue-500/30' : 'border-gray-200'}`}
                    style={{ backgroundColor: color }}
                  />
                ))}
              </div>
            </div>

            {/* Cor escolhida -- input hex */}
            <div className="mt-5 flex min-w-0 items-center gap-3 rounded-xl border border-gray-200 bg-gray-50 px-4 py-3">
              <span className="h-8 w-8 flex-shrink-0 rounded-full shadow-sm border border-gray-200" style={{ backgroundColor: colorPreviewHex }} />
              <div className="min-w-0 flex-1">
                <span className="block text-xs font-medium text-gray-400">Cor escolhida</span>
                <input
                  value={colorHexInput}
                  onChange={event => handleHexColorInput(event.target.value)}
                  className="w-full bg-transparent font-mono text-sm font-bold uppercase text-gray-800 outline-none"
                  maxLength={7}
                  spellCheck={false}
                  aria-label="Cor em hexadecimal"
                />
              </div>
            </div>
          </div>
        </StableModalOverlay>
      )}

      {/* --- MODAL DE TUTORIAL --- */}
      {isTutorialModalOpen && (
        <StableModalOverlay
          enabled={true}
          className="z-[9999]"
        >
          <div className="nav-experiment-modal-backdrop" />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="tutorial-title"
            className="bg-white rounded-2xl shadow-2xl w-full max-w-sm m-auto nav-experiment-modal-panel overflow-hidden"
            data-modal-scroll-allowed
            onClick={e => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex-shrink-0 w-9 h-9 rounded-full bg-blue-50 flex items-center justify-center">
                  <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
                </div>
                <div>
                  <h3 id="tutorial-title" className="text-base font-bold text-gray-800">Como Baixar seu Historico</h3>
                  <p className="text-xs text-gray-400">Carteira de Trabalho Digital</p>
                </div>
              </div>
              <button type="button" onClick={() => setIsTutorialModalOpen(false)} className="flex-shrink-0 w-8 h-8 flex items-center justify-center rounded-full text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors">
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>

            {/* Steps */}
            <div className="px-5 py-4 space-y-4">
              {[
                { icon: <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>, text: <>Abra o App <strong>"Carteira de Trabalho Digital"</strong>.</> },
                { icon: <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></svg>, text: <>Toque em <strong>"Enviar Carteira de Trabalho Digital"</strong>.</> },
                { icon: <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>, text: <>Selecione os contratos de trabalho que deseja usar.</> },
                { icon: <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>, text: <>Toque no icone de <strong>PDF</strong> no canto inferior direito.</> },
                { icon: <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>, text: <>Salve o arquivo PDF no seu celular ou computador.</> },
                { icon: <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.59a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>, text: <>Anexe o arquivo salvo aqui.</> },
              ].map((step, i) => (
                <div key={i} className="flex items-start gap-3">
                  <div className="flex-shrink-0 w-7 h-7 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center mt-0.5">
                    {step.icon}
                  </div>
                  <p className="text-sm text-gray-700 leading-relaxed pt-0.5">{step.text}</p>
                </div>
              ))}
            </div>

            {/* Footer */}
            <div className="px-5 py-4 border-t border-gray-100 bg-gray-50/60">
              <button
                type="button"
                onClick={() => setIsTutorialModalOpen(false)}
                className="btn-primary w-full text-white font-semibold py-2.5 rounded-full text-sm transition-all"
              >
                Entendi
              </button>
            </div>
          </div>
        </StableModalOverlay>
      )}


      <div id="form-wizard" style={{ scrollMarginTop: '9rem' }} className={`w-full lg:min-w-[350px] lg:max-w-[400px] lg:flex-shrink-0 lg:flex lg:flex-col bg-white p-6 rounded-xl shadow-md form-container ${isFinished ? 'min-h-[680px]' : ''}`}>
        {!isFinished && (() => {
          const score = calculateResumeScore(data);
          const scoreColor = getScoreColor(score);
          const circumference = 2 * Math.PI * 16;
          const offset = circumference - (score / 100) * circumference;
          return (
          <div id="wizard-header" className="mb-4">
            {/* Score ring + Step title */}
            <div className="flex items-center gap-3 mb-3">
              <div className="relative flex-shrink-0" style={{ width: 44, height: 44 }}>
                <svg width="44" height="44" viewBox="0 0 44 44">
                  <circle cx="22" cy="22" r="16" fill="none" stroke="#e5e7eb" strokeWidth="3" />
                  <circle cx="22" cy="22" r="16" fill="none" stroke={scoreColor} strokeWidth="3"
                    strokeDasharray={circumference} strokeDashoffset={offset}
                    strokeLinecap="round" transform="rotate(-90 22 22)"
                    style={{ transition: 'stroke-dashoffset 0.4s ease, stroke 0.3s ease' }} />
                </svg>
                <span className="absolute inset-0 flex items-center justify-center text-xs font-bold" style={{ color: scoreColor }}>{score}</span>
              </div>
              <div className="text-left min-w-0">
                <p className="text-xs font-medium text-gray-400">Passo {currentStep + 1} de {WIZARD_STEPS.length}</p>
                <h3 id="wizard-step-title" className="gradient-text text-lg font-bold truncate">{WIZARD_STEPS[currentStep]}</h3>
              </div>
            </div>

            {/* Dots clicaveis */}
            <div className="flex items-center gap-0 w-full">
              {WIZARD_STEPS.map((stepName, i) => {
                const isActive = i === currentStep;
                const isPast = i < currentStep;
                return (
                  <React.Fragment key={i}>
                    {i > 0 && <div className="flex-1 h-0.5 transition-colors duration-300" style={{ backgroundColor: isPast || isActive ? '#2563eb' : '#e5e7eb' }} />}
                    <button
                      type="button"
                      onClick={() => setCurrentStep(i)}
                      title={stepName}
                      className={`relative flex-shrink-0 flex items-center justify-center rounded-full transition-all duration-200 ${
                        isActive
                          ? 'w-8 h-8 bg-blue-600 text-white shadow-md shadow-blue-200'
                          : isPast
                            ? 'w-6 h-6 bg-green-500 text-white'
                            : 'w-6 h-6 bg-gray-200 text-gray-400 hover:bg-gray-300'
                      }`}
                    >
                      {isPast ? (
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
                      ) : (
                        <span className={`font-bold ${isActive ? 'text-xs' : 'text-[10px]'}`}>{i + 1}</span>
                      )}
                    </button>
                  </React.Fragment>
                );
              })}
            </div>
          </div>
          );
        })()}

        <div className="flex-grow flex flex-col">
          {isFinished ? (
            <div className="text-center px-8 pt-4 pb-8 flex flex-col items-center flex-grow min-h-[560px]">
              <svg className="w-20 h-20 sm:w-24 sm:h-24 text-green-500 mb-6 flex-shrink-0" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" /><polyline points="22 4 12 14.01 9 11.01" /></svg>
              <h3 className="text-2xl font-bold text-gray-800">Seu currículo está pronto!</h3>


              {/* --- ÁREA DE PREÇO COMPACTA --- */}
              <div className="mb-4">
                {appliedCoupon ? (
                  <div className="flex items-center justify-center gap-2">
                    <span className="text-gray-400 text-base line-through">R$ {selectedProduct === 'pdf_plus_site' ? '15,00' : '5,00'}</span>
                    <span className="text-2xl font-bold text-green-600">R$ {selectedPrice.toFixed(2).replace('.', ',')}</span>
                  </div>
                ) : (
                  <p className="text-2xl font-bold text-blue-700">R$ {selectedPrice.toFixed(2).replace('.', ',')}</p>
                )}
              </div>

              <div className="w-[calc(100%+1.5rem)] -mx-3">
              {!hasPaidInSession && (
                <div className="mb-4 grid gap-2 text-left">
                  <button
                    type="button"
                    onClick={() => setSelectedProduct('pdf')}
                    className={`w-full rounded-xl border p-3 text-left transition-all ${selectedProduct === 'pdf' ? 'border-blue-600 bg-blue-50 ring-2 ring-blue-100' : 'border-gray-200 bg-white hover:bg-gray-50'}`}
                  >
                    <div className="flex items-center justify-between gap-4">
                      <div className="min-w-0 flex-1 text-left">
                        <p className="font-bold text-gray-800">PDF profissional</p>
                        <p className="text-xs text-gray-500">Baixe seu curriculo pronto</p>
                      </div>
                      <span className="flex-shrink-0 whitespace-nowrap font-bold text-blue-700">R$ {pdfPrice.toFixed(2).replace('.', ',')}</span>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedProduct('pdf_plus_site')}
                    className={`w-full rounded-xl border p-3 text-left transition-all ${selectedProduct === 'pdf_plus_site' ? 'border-blue-600 bg-blue-50 ring-2 ring-blue-100' : 'border-gray-200 bg-white hover:bg-gray-50'}`}
                  >
                    <div className="flex items-center justify-between gap-4">
                      <div className="min-w-0 flex-1 text-left">
                        <p className="font-bold text-gray-800">PDF + site curriculo</p>
                        <p className="text-xs text-gray-500">Inclui subdominio personalizado</p>
                      </div>
                      <span className="flex-shrink-0 whitespace-nowrap font-bold text-blue-700">R$ {(pdfPrice + 10).toFixed(2).replace('.', ',')}</span>
                    </div>
                  </button>
                </div>
              )}

              {/* --- CONTAINER UNIFICADO PARA CUPOM E TERMOS --- */}
              <div className="space-y-3">
                {/* Campo de Cupom */}
                <div className="bg-gray-50 border border-gray-200 rounded-xl p-3 shadow-sm">
                  {appliedCoupon ? (
                    /* Cupom Aplicado - Novo Layout */
                    <div className="flex items-center justify-between bg-gradient-to-r from-green-50 to-emerald-50 border border-green-200 rounded-xl px-4 py-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 bg-green-500 rounded-full flex items-center justify-center flex-shrink-0">
                          <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                        </div>
                        <div className="min-w-0">
                          <p className="font-mono font-bold text-green-700 truncate">{appliedCoupon.code}</p>
                          <p className="text-green-600 text-sm">Cupom aplicado com sucesso!</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={onRemoveCoupon}
                        className="text-gray-400 hover:text-red-500 transition-colors p-2 flex-shrink-0"
                        title="Remover cupom"
                      >
                        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <line x1="18" y1="6" x2="6" y2="18" />
                          <line x1="6" y1="6" x2="18" y2="18" />
                        </svg>
                      </button>
                    </div>
                  ) : (
                    /* Campo para digitar cupom */
                    <>
                      <p className="text-xs font-medium text-gray-500 mb-2">Tem um cupom de desconto?</p>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          placeholder="CÓDIGO"
                          value={couponCode}
                          onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                          className="flex-1 min-w-0 px-3 py-2 border border-gray-300 rounded-lg text-sm font-mono uppercase tracking-wider focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none bg-white"
                          maxLength={20}
                          disabled={isValidatingCoupon}
                        />
                        <button
                          type="button"
                          onClick={() => onValidateCoupon(couponCode)}
                          disabled={isValidatingCoupon || !couponCode.trim()}
                          className="px-4 py-2 bg-indigo-600 text-white font-semibold text-sm rounded-lg hover:bg-indigo-700 disabled:bg-indigo-300 disabled:cursor-not-allowed transition-colors flex items-center justify-center min-w-[80px]"
                        >
                          {isValidatingCoupon ? (
                            <svg className="animate-spin h-4 w-4 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                            </svg>
                          ) : 'Aplicar'}
                        </button>
                      </div>
                      {/* Mensagem de erro */}
                      {couponError && (
                        <p className="text-red-500 text-xs mt-2 flex items-center gap-1">
                          <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <circle cx="12" cy="12" r="10" />
                            <line x1="12" y1="8" x2="12" y2="12" />
                            <line x1="12" y1="16" x2="12.01" y2="16" />
                          </svg>
                          {couponError}
                        </p>
                      )}
                    </>
                  )}
                </div>

                {/* Área de Aceite dos Termos - esticado além do container pai */}
                <div className="bg-gray-50 border border-gray-200 rounded-xl py-2 shadow-sm">
                  <div className="flex items-center gap-3 px-3">
                    <input
                      type="checkbox"
                      id="terms-checkbox"
                      checked={isTermsAccepted}
                      onChange={(e) => setIsTermsAccepted(e.target.checked)}
                      className="w-4 h-4 text-indigo-600 rounded border-gray-300 focus:ring-indigo-500 cursor-pointer flex-shrink-0"
                    />
                    <label htmlFor="terms-checkbox" className="text-sm text-gray-700 cursor-pointer select-none leading-snug text-left">
                      Li e concordo com os <button type="button" onClick={() => setIsTermsModalOpen(true)} className="text-indigo-600 font-semibold hover:underline">Termos e Condições de Uso</button>.
                    </label>
                  </div>
                </div>
              </div>
              </div>

            </div>
          ) : (
            <div id="wizard-steps-container" ref={stepsContainerRef}>
              {renderStepContent()}
            </div>
          )}
        </div>

        {!hasSeparatedNav && (
        <div id="wizard-nav" className="mt-auto flex justify-between gap-4 p-6">
          <button type="button" onClick={handlePrev} disabled={currentStep === 0 && !isFinished} className="bg-gray-200 text-gray-800 font-semibold py-2 px-4 rounded-full hover:bg-gray-300 disabled:opacity-50 disabled:cursor-not-allowed transition-all">
            {isFinished ? 'Voltar' : 'Anterior'}
          </button>

          {isFinished ? (
            <div className="flex flex-grow flex-col gap-2">
              {hasPaidInSession ? (
                /* --- 3 BOTOES DE DOWNLOAD POS-PAGAMENTO --- */
                <div className="grid grid-cols-3 gap-2">
                  <button type="button" onClick={handlePaymentClick} disabled={isPaymentProcessing} className="btn-primary text-white font-semibold py-2.5 px-3 rounded-full transition-all flex items-center justify-center gap-1.5 text-sm">
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
                    <span>PDF</span>
                  </button>
                  <button type="button" onClick={onRequestWordDownload} disabled={isPaymentProcessing} className="flex items-center justify-center gap-1.5 rounded-full border border-blue-200 bg-white px-3 py-2.5 font-semibold text-blue-700 transition-all hover:bg-blue-50 disabled:opacity-60 text-sm">
                    <FileText size={16} />
                    <span>Word</span>
                  </button>
                  <button type="button" onClick={onRequestImageDownload} disabled={isPaymentProcessing} className="flex items-center justify-center gap-1.5 rounded-full border border-blue-200 bg-white px-3 py-2.5 font-semibold text-blue-700 transition-all hover:bg-blue-50 disabled:opacity-60 text-sm">
                    <ImageIcon size={16} />
                    <span>PNG</span>
                  </button>
                </div>
              ) : (
                /* --- BOTAO DE PAGAMENTO --- */
                <button type="button" onClick={handlePaymentClick} disabled={isPaymentProcessing} className={`btn-primary text-white font-semibold py-2 px-4 rounded-full transition-all flex-grow flex items-center justify-center gap-2 ${!isTermsAccepted ? 'opacity-70' : ''}`}>
                  {isPaymentProcessing ? (
                    <svg className="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                  ) : (
                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-dollar-sign"><line x1="12" x2="12" y1="2" y2="22" /><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" /></svg>
                  )}
                  <span>{isPaymentProcessing ? 'Processando...' : getFinalButtonText()}</span>
                </button>
              )}
            </div>
          ) : (
            <button type="button" onClick={(isDemoMode && currentStep === 0) ? onRequestImport : handleNext} className="btn-primary text-white font-semibold py-2 px-4 rounded-full transition-all flex-grow">
              {(isDemoMode && currentStep === 0) ? 'Começar agora' : (currentStep === WIZARD_STEPS.length - 1 ? 'Concluir' : 'Próximo')}
            </button>
          )}
        </div>
        )}
      </div>
      <div
          id="vel-agenda-wizard-navbar"
          className={`vel-agenda-wizard-actions ${useSeparatedWizardNav ? 'vel-wizard-nav-visible' : 'vel-wizard-nav-hidden'}`}
          aria-label="Navegacao do formulario"
          aria-hidden={!useSeparatedWizardNav}
          style={liquidNavConfig ? {
            '--liquid-nav-bg-alpha': liquidNavConfig.bgAlpha,
            '--liquid-nav-border': liquidNavConfig.border,
            '--liquid-nav-highlight': liquidNavConfig.highlight,
            '--liquid-nav-shadow': liquidNavConfig.shadow,
            '--liquid-nav-blur': `${liquidNavConfig.blur}px`,
            '--liquid-nav-saturation': `${liquidNavConfig.saturation}%`,
            '--liquid-nav-brightness': `${liquidNavConfig.brightness}%`,
            '--liquid-nav-contrast': `${liquidNavConfig.contrast}%`,
            '--liquid-nav-tint': liquidNavConfig.tint,
            '--liquid-nav-active': liquidNavConfig.activeColor,
            
            // Botão Esquerdo (Anterior)
            '--liquid-btn-prev-bg-rgb': (() => { const rgb = hexToRgb(liquidNavConfig.prevBgColor ?? '#000000'); return `${rgb.r}, ${rgb.g}, ${rgb.b}`; })(),
            '--liquid-btn-prev-bg-alpha': liquidNavConfig.prevBgAlpha ?? 0.3,
            '--liquid-btn-prev-color': liquidNavConfig.prevColor ?? '#ffffff',
            '--liquid-btn-prev-border-alpha': liquidNavConfig.prevBorderAlpha ?? 0,
            '--liquid-btn-prev-blur': `${liquidNavConfig.prevBlur ?? 0}px`,
            
            // Botão Direito (Próximo)
            '--liquid-btn-next-bg-start': liquidNavConfig.nextBgStart ?? '#0b43bd',
            '--liquid-btn-next-bg-end': liquidNavConfig.nextBgEnd ?? '#3b82f6',
            '--liquid-btn-next-bg-alpha': liquidNavConfig.nextBgAlpha ?? 0.85,
            '--liquid-btn-next-border-alpha': liquidNavConfig.nextBorderAlpha ?? 0.15,
            '--liquid-btn-next-blur': `${liquidNavConfig.nextBlur ?? 0}px`,
            '--liquid-btn-next-text-color': liquidNavConfig.nextTextColor ?? '#ffffff',
            '--liquid-btn-next-shadow-opacity': liquidNavConfig.nextShadowOpacity ?? 0.3,
            '--liquid-btn-next-bg-rgb': (() => { const rgb = hexToRgb(liquidNavConfig.nextBgStart ?? '#0b43bd'); return `${rgb.r}, ${rgb.g}, ${rgb.b}`; })(),
            '--liquid-btn-next-use-glass': liquidNavConfig.nextUseGlass ? 1 : 0,
          } as React.CSSProperties : undefined}
        >
          {/* Botão Anterior / Voltar — key dinâmica força remontagem ao trocar texto */}
          <button
            key={`btn-wizard-prev-${isFinished ? 'fin' : 'wiz'}`}
            type="button"
            className={`vel-agenda-wizard-action vel-agenda-wizard-action-prev vel-wizard-text-enter ${
              currentStep === 0 && !isFinished ? 'vel-wizard-btn-collapsed' : 'vel-wizard-btn-expanded'
            }`}
            onClick={handlePrev}
            disabled={currentStep === 0 && !isFinished}
            tabIndex={useSeparatedWizardNav ? 0 : -1}
            translate="no"
          >
            {isFinished ? 'Voltar' : 'Anterior'}
          </button>

          {/* Botão Word (aparece opcionalmente ao lado do botão principal de ação) */}
          {isFinished && hasPaidInSession && (
            <button
              key="btn-wizard-word"
              type="button"
              onClick={onRequestWordDownload}
              disabled={isPaymentProcessing}
              className="vel-agenda-wizard-action vel-agenda-wizard-action-prev flex items-center justify-center gap-2"
              tabIndex={useSeparatedWizardNav ? 0 : -1}
              style={{ flex: '0 0 80px' }}
            >
              <FileText size={16} />
              <span>Word</span>
            </button>
          )}

          {/* Botão PNG (aparece opcionalmente ao lado do Word) */}
          {isFinished && hasPaidInSession && (
            <button
              key="btn-wizard-png"
              type="button"
              onClick={onRequestImageDownload}
              disabled={isPaymentProcessing}
              className="vel-agenda-wizard-action vel-agenda-wizard-action-prev flex items-center justify-center gap-2"
              tabIndex={useSeparatedWizardNav ? 0 : -1}
              style={{ flex: '0 0 80px' }}
            >
              <ImageIcon size={16} />
              <span>PNG</span>
            </button>
          )}

          {/* Botão Direito — key dinâmica baseada em displayedNextText.
              Quando displayedNextText muda (após 80ms de fade-out), a key muda,
              React desmonta o botão antigo (com DOM possivelmente corrompido
              pelo tradutor) e monta um novo com a animação vel-wizard-text-enter. */}
          <button
            key={`btn-wizard-right-${displayedNextText}`}
            type="button"
            onClick={isFinished ? handlePaymentClick : (isDemoMode && currentStep === 0) ? onRequestImport : handleNext}
            disabled={isPaymentProcessing}
            className={`${nextBtnClass} flex items-center justify-center gap-2 ${
              !isFinished 
                ? 'flex-grow' 
                : (!isTermsAccepted && !hasPaidInSession ? 'opacity-70' : '')
            }`}
            tabIndex={useSeparatedWizardNav ? 0 : -1}
            translate="no"
          >
            <span 
              className={`flex items-center justify-center gap-2 ${
                isTextTransitioning ? 'vel-wizard-text-exit' : 'vel-wizard-text-enter'
              }`}
            >
              {isPaymentText && (
                <span className="flex items-center justify-center flex-shrink-0">
                  {isPaymentProcessing ? (
                    <svg className="animate-spin h-4 w-4 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                  ) : (
                    hasPaidInSession ? (
                      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
                    ) : (
                      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-dollar-sign"><line x1="12" x2="12" y1="2" y2="22" /><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" /></svg>
                    )
                  )}
                </span>
              )}
              <span>{isPaymentProcessing ? 'Processando...' : displayedNextText}</span>
            </span>
          </button>
        </div>
    </React.Fragment>
  );
};

export default ResumeForm;
