import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import ReactDOM from 'react-dom/client';
import {
    ArrowRight,
    BrainCircuit,
    CheckCircle2,
    ClipboardCheck,
    Download,
    Eye,
    FileText,
    PenLine,
    ShieldCheck,
    Sparkles,
    Users,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import ResumeForm from './components/ResumeForm';
import type { LiquidNavConfig } from './components/LiquidNavControls';
import ResumePreview from './components/ResumePreview';
import PixModal from './components/PixModal';
import MyResumesModal from './components/MyResumesModal';
import ContinueProgressModal from './components/ContinueProgressModal';
import ImportModal from './components/ImportModal';
import DescriptionEnhanceModal from './components/DescriptionEnhanceModal';
import SummaryEnhanceModal from './components/SummaryEnhanceModal';
import AiSuggestionsButton from './components/AiSuggestionsButton';
import AiSuggestionsModal from './components/AiSuggestionsModal';
import PreviewConversionSheet from './components/PreviewConversionSheet';
import type { Experience, ResumeData, PageData, PdfRenderResult, ResumeRenderEngine } from './types';
import {
    applyAiSuggestionToResume,
    getAiSuggestionContextFingerprint,
    getExperienceIdFromSuggestionField,
    isAiSuggestionPending,
    mergeAiSuggestions,
} from './services/aiSuggestionUtils';
// SERVIÇOS DO FIREBASE E TRACKER
import { trackVisitor, trackResumeGenerated } from './services/tracker';
import Hero3DCard from './components/Hero3DCard';
// IMPORTA O NOVO HEADER E CONTEXTO
import { FeedbackProvider, useFeedback } from './contexts/FeedbackContext';
import FeedbackHeader from './components/FeedbackHeader';
// HOOK DE NAVEGAÇÃO POR SWIPE
import useSwipeNavigation from './hooks/useSwipeNavigation';
import { useNativeViewportShell } from './hooks/useNativeViewportShell';
import { useIosSafariBrowserLab } from './hooks/useIosSafariBrowserLab';
// IMPORTA A PÁGINA DE AFILIADOS
import ErrorBoundary from './components/ErrorBoundary';
import BugReportModal from './components/BugReportModal';
import IosSafariBrowserLabPanel from './components/IosSafariBrowserLabPanel';
import ProfilePage, { storeProfileSetupContext } from './components/ProfilePage';
import { StableModalOverlay } from './components/StableModalOverlay';
import { useModalScrollLock } from './hooks/useModalScrollLock';
import { describePdfWarnings, downloadPdfResult, NEW_PDF_ENGINE_ENABLED, REAL_PDF_PREVIEW_ENABLED, renderCleanServerPdf, renderServerPdfPreview } from './services/pdfService';
import { MAX_PROFESSIONAL_EXPERIENCES } from './shared/resumeLimits';
import { montarRessalvasDaImportacao } from './shared/importWarnings';
import { resumeSnapshotKey } from './services/resumeSnapshot';
import { paginateLegacyPreview } from './services/legacyPreviewPaginator';
import { captureLegacyResumePages } from './services/legacyPdfCapture';
import { A4_HEIGHT_MM, A4_HEIGHT_PX, A4_WIDTH_MM, A4_WIDTH_PX, isSafariLikeBrowser, waitForResumeFonts } from './services/resumeLayout';
import type { PaymentProduct } from './types';
import type { CanvasDocument, CanvasLayoutDiagnostics } from './services/canvaDocument';
import type { CanvaDocumentExport } from './services/canvaExport';
import { getHeaderContrastColors } from './services/themeContrast';
import { buildCanvaResumeDocument, createPdfDataUrlFromCanvaExport, exportCanvaResumeDocument, formatCanvaExportDiagnostics, getCanvaPdfFileName, savePdfFromCanvaExport } from './services/canvaPdfDownload';
import { downloadCanvaResumeDocx } from './services/canvaDocxExport';
import { CANVA_RESERVED_HOSTS, CANVA_TEST_HOST, NAV_EXPERIMENT_HOST, canAccessCanvaLab, isCanvaTemplateSupported, isLocalDevHost, resolveMainRenderEngine } from './services/renderEngine';
import { enhanceText, reviewFullResume, type AiProfile, type AiSuggestion } from './services/aiTextService';

const MyCouponsPage = React.lazy(() => import('./components/MyCouponsPage'));
const AdminDashboard = React.lazy(() => import('./components/AdminDashboardV2'));
const PortalCustomizer = React.lazy(() => import('./components/portal/PortalCustomizer'));
const UserPortal = React.lazy(() => import('./components/portal/UserPortal'));
const PublicResumeSite = React.lazy(() => import('./components/PublicResumeSite'));
const ShowcasePage = React.lazy(() => import('./components/showcase/ShowcasePage'));
const PdfPreview = React.lazy(() => import('./components/PdfPreview'));
const CanvaLabPage = React.lazy(() => import('./components/CanvaLabPage'));
const CanvaEnginePreview = React.lazy(() => import('./components/CanvaEnginePreview'));

const PREVIEW_CONVERSION_SHOWN_KEY = '@velcurriculo:preview_conversion_shown_v1';
const PREVIEW_CONVERSION_DISMISSED_UNTIL_KEY = '@velcurriculo:preview_conversion_dismissed_until_v1';
const PREVIEW_CONVERSION_DISMISS_MS = 10 * 60 * 1000;
const PREVIEW_CONVERSION_RETURN_MIN_MS = 1200;
const PREVIEW_CAPTURE_SHIELD_MS = 700;

const RouteLoading = () => (
    <div className="app-safe-loading flex items-center justify-center bg-slate-50 text-slate-600 font-poppins">
        Carregando...
    </div>
);

const TestLabShortcut = ({ avoidDevButton = false }: { avoidDevButton?: boolean }) => (
    <button
        type="button"
        onClick={() => { window.location.hash = '/canva-lab'; }}
        style={{ bottom: avoidDevButton ? 'calc(5rem + var(--app-safe-bottom))' : undefined, right: 'calc(1.25rem + var(--app-safe-right))' }}
        className={`fixed z-[100] inline-flex items-center justify-center rounded-full bg-slate-950 px-5 py-3 text-sm font-bold text-white shadow-2xl shadow-slate-950/20 transition-all duration-300 hover:bg-blue-700 ${avoidDevButton ? '' : 'app-safe-floating-bottom'}`}
    >
        Canva Lab
    </button>
);

const NavExperimentDebugPanel = ({
    visible,
    navVisible,
    modalOpen,
    isLoading,
    isDemoMode,
    currentStep,
    isFinished,
}: {
    visible: boolean;
    navVisible: boolean;
    modalOpen: boolean;
    isLoading: boolean;
    isDemoMode: boolean;
    currentStep: number;
    isFinished: boolean;
}) => {
    if (!visible) return null;

    return (
        <aside className="fixed left-2 top-2 z-[10000] w-[min(92vw,320px)] rounded-xl border border-white/20 bg-slate-950/90 p-3 font-mono text-[11px] text-white shadow-2xl backdrop-blur-md">
            <div className="mb-2 flex items-center justify-between gap-2 font-sans">
                <strong className="text-[11px] uppercase tracking-[0.14em] text-blue-200">Nav Lab</strong>
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px]">nav-0527-0808</span>
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-slate-200">
                <span>nav {navVisible ? 'on' : 'off'}</span>
                <span>modal {modalOpen ? 'on' : 'off'}</span>
                <span>loading {isLoading ? '1' : '0'}</span>
                <span>demo {isDemoMode ? '1' : '0'}</span>
                <span>step {currentStep}</span>
                <span>done {isFinished ? '1' : '0'}</span>
            </div>
        </aside>
    );
};

const DevButton = ({
    label,
    title,
    loading,
    disabled,
    onClick,
    className = 'bg-slate-900 text-white hover:bg-slate-800',
}: {
    label: string;
    title: string;
    loading: boolean;
    disabled: boolean;
    onClick: () => void;
    className?: string;
}) => (
    <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        title={title}
        className={`inline-flex h-10 min-w-[68px] items-center justify-center gap-2 rounded-full px-3 text-xs font-bold shadow-sm transition-all duration-200 disabled:cursor-wait disabled:opacity-70 ${className}`}
    >
        {loading && (
            <svg className="h-3.5 w-3.5 animate-spin" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-80" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.37 0 0 5.37 0 12h4zm2 5.29A7.96 7.96 0 014 12H0c0 3.04 1.14 5.82 3 7.94l3-2.65z" />
            </svg>
        )}
        <span>{loading ? '...' : label}</span>
    </button>
);

const getCurrentRoutePath = (route: string) => route.split('?')[0].replace(/\/$/, '');

type LegacyTestExportKind = 'images' | 'pdf';
type LegacyTestExportResult = {
    filename: string;
    pages: Array<{ dataUrl: string; format: string }>;
    dataUrl?: string;
    summary: string;
};

type CanvaMainTestExportKind = 'png' | 'pdf';
type DevActionKind = 'json' | 'demo' | 'pdf' | 'docx' | 'png';
type CanvaMainTestExportResult = {
    filename: string;
    dataUrl: string;
    pages: Array<{ dataUrl: string; width: number; height: number }>;
    diagnostics: CanvaDocumentExport['diagnostics'];
    summary: string;
};

type CanvaUiError = {
    message: string;
    detail: string;
};

type PaidDownloadFormat = 'pdf' | 'docx';

const getErrorDetail = (error: unknown) => {
    if (error instanceof Error) return error.message || error.name;
    if (typeof error === 'string') return error;
    try {
        return JSON.stringify(error) || 'Erro desconhecido.';
    } catch {
        return 'Erro desconhecido.';
    }
};

const getResumeDownloadBaseName = (resume: ResumeData) => (
    `curriculo-${resume.personalInfo.name.replace(/\s+/g, '-').toLowerCase() || 'profissional'}`
);

const createAiSuggestionId = (source: AiSuggestion['source']) => (
    `${source}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
);

const formatExperienceLabel = (experience: Pick<Experience, 'jobTitle' | 'company'>) => {
    const title = experience.jobTitle?.trim() || 'Experiência';
    const company = experience.company?.trim();
    return company ? `${title} - ${company}` : title;
};

const dataUrlToBytes = (dataUrl: string) => {
    const match = /^data:[^;]+;base64,(.+)$/i.exec(dataUrl);
    if (!match) throw new Error('Imagem PNG invalida para download.');
    return Uint8Array.from(atob(match[1]), char => char.charCodeAt(0));
};

const downloadBlobFile = (blob: Blob, fileName: string) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
};

const createCanvaUiError = (
    error: unknown,
    fallbackMessage: string,
    revealDetail: boolean
): CanvaUiError => {
    const detail = getErrorDetail(error);
    return {
        detail,
        message: revealDetail && detail
            ? `${fallbackMessage} Detalhe: ${detail}`
            : fallbackMessage,
    };
};

const getImportFailureMessage = (error: unknown) => {
    const fallback = "Falha ao ler o arquivo. Tente um formato diferente ou preencha manualmente.";
    const detail = getErrorDetail(error).trim();

    if (!detail || detail === '{}' || detail === '[]' || detail === '[object Object]') return fallback;
    if (/unexpected token|json|html/i.test(detail)) {
        return 'Resposta inválida do servidor de análise. Verifique se o localhost está rodando com as funções de API.';
    }

    return detail;
};

declare global {
    interface Window {
        __velLegacyExportForTest?: (kind: LegacyTestExportKind) => Promise<LegacyTestExportResult>;
        __velCanvaMainExportForTest?: (kind: CanvaMainTestExportKind) => Promise<CanvaMainTestExportResult>;
    }
}

interface SavedResume extends ResumeData {
    savedAt: string;
}

// Chave para persistência da sessão PIX (Mesma usada no PixModal)
const PIX_SESSION_KEY = '@velcurriculo:pix_session_v1';

// DADOS DE DEMONSTRAÇÃO COMPLETOS
export const DEMO_DATA: ResumeData = {
    personalInfo: {
        name: "Marcos Mj Santos",
        jobTitle: "Desenvolvedor Full Stack & Criador de Soluções",
        email: "marcos@velcurriculo.com.br",
        phone: "(37) 9 8411-6034",
        address: "Nova Serrana, Romeu Duarte",
        age: "22",
        maritalStatus: "Casado(a)",
        cnh: "A+B",
        linkedin: "https://www.linkedin.com/in/marcos-mj-santos-aa696a233",
        profilePicture: "/perfil.png"
    },
    summary: "Desenvolvedor Full Stack. Transformo ideias em projetos que comunicam de verdade. Especialista no ecossistema React, TypeScript e arquitetura Serverless. Aos 22 anos, uno agilidade técnica e visão de produto, com foco em criar experiências de usuário fluidas, sistemas escaláveis e soluções que geram valor real para o usuário final.",
    experiences: [
        {
            id: "1767032047032",
            jobTitle: "Fundador & Desenvolvedor Lead",
            company: "Vel Currículo",
            location: "Nova Serrana, MG",
            startDate: "Jan 2023",
            endDate: "Atual",
            description: "Fundador e desenvolvedor responsável pela criação da plataforma VelCurrículo. Atuo do início ao fim do projeto, cuidando da estrutura do sistema, integrações externas e da experiência do usuário, com foco em soluções simples, funcionais e que resolvem problemas reais."
        },
        {
            id: "1767032148023",
            jobTitle: "Desenvolvedor Front-End Pleno",
            company: "Tech Solutions (Remoto)",
            location: "Divinópolis, MG",
            startDate: "Mar 2021",
            endDate: "Dez 2022",
            description: "Desenvolvedor Front-End atuando no desenvolvimento e manutenção de interfaces para sistemas de gestão (ERP), com foco em usabilidade e clareza. Participei da modernização de sistemas antigos, padronização visual dos projetos e trabalho colaborativo em equipe ágil."
        },
        {
            id: "1767032304188",
            jobTitle: "Freelancer Full Stack",
            company: "Autônomo ",
            location: "Minas Gerais",
            startDate: "Jan 2020",
            endDate: "Fev 2021",
            description: "Atuação como desenvolvedor freelancer, criando sites e lojas virtuais para pequenos negócios. Cuido desde a parte técnica até a entrega final, com atenção à performance, presença online e soluções simples para facilitar o contato com clientes."
        }
    ],
    education: [
        {
            id: "1767032767322",
            degree: "Análise e Desenvolvimento de Sistemas",
            institution: "Faculdade Tecnológica",
            startDate: "2020",
            endDate: "2024"
        }
    ],
    courses: [
        {
            id: "1767032486343",
            name: "Arquitetura de Software e Cloud Computing",
            institution: "AWS Training",
            completionDate: "2024"
        },
        {
            id: "1767102359574",
            name: "Domínio de React, Redux e Next.js",
            institution: "Code Academy",
            completionDate: "2023"
        },
        {
            id: "1767102374315",
            name: "Integrações de API e Microsserviços",
            institution: "Alura",
            completionDate: "2022"
        },
        {
            id: "1767102385192",
            name: "UX/UI Design para Desenvolvedores",
            institution: "Origamid",
            completionDate: "2021"
        }
    ],
    languages: [
        {
            id: "1767102453063",
            language: "Português",
            proficiency: "Fluente"
        },
        {
            id: "1767102464734",
            language: "Inglês",
            proficiency: "Avançado"
        }
    ],
    skills: [
        "Comunicação Efetiva",
        "Atendimento Ao Cliente",
        "Gestão De Tempo",
        "Proatividade",
        "Organização",
        "Liderança",
        "Pacote Office",
        "Excel Avançado"
    ],
    style: {
        template: "template-modern",
        color: "#002e9e",
        showQRCode: true,
        showLinkedinQr: true
    }
};

const INITIAL_DATA: ResumeData = {
    personalInfo: { name: '', jobTitle: '', email: '', phone: '', address: '', age: '', maritalStatus: '', cnh: '', linkedin: '', profilePicture: '' },
    summary: '',
    experiences: [],
    education: [],
    courses: [],
    languages: [],
    skills: [],
    style: { template: 'template-modern', color: '#002e9e', showQRCode: true, showLinkedinQr: true }
};

// ATUALIZADO: Traduções PT-PT para PT-BR nos depoimentos
const ALL_TESTIMONIALS = [
    { text: '"Ferramenta incrível! Consegui criar um currículo super profissional em 10 minutos. A ajuda da IA para o resumo foi a cereja no topo do bolo."', author: '- Mariana S. - Marketing Digital' },
    { text: '"Para quem está começando a carreira, como eu, este site é uma mão na roda. Templates limpos e muito fáceis de usar. 10/10!"', author: '- João P. - Estudante' },
    { text: '"Finalmente um gerador de currículos que não tenta me vender um plano premium a cada clique. Gratuito e de alta qualidade. Recomendo!"', author: '- Carlos F. - Desenvolvedor Jr.' },
    { text: '"O design minimalista era exatamente o que eu procurava. Consegui a minha primeira entrevista com o currículo que fiz aqui."', author: '- Ana L. - Designer Gráfica' },
    { text: '"A funcionalidade de IA para melhorar as descrições é fantástica. Economiza muito tempo e o resultado fica muito mais profissional."', author: '- Ricardo G. - Gerente de Projetos' },
    { text: '"Usei a ferramenta para atualizar o meu currículo antigo e a diferença é notória. A interface é super intuitiva e o resultado final é excelente."', author: '- Sofia B. - Advogada' },
    { text: '"Como assistente administrativo, precisava de algo rápido e profissional. Este site entregou tudo! A IA ajudou a organizar minhas tarefas de forma clara."', author: '- Lucas M. - Assistente Administrativo' },
    { text: '"Trabalho como caixa e não sabia como montar um currículo. Foi tudo muito fácil e o resultado ficou ótimo, bem mais do que eu esperava."', author: '- Camila R. - Operadora de Caixa' },
    { text: '"Simplesmente o melhor que já usei. Em poucos passos, meu currículo de \'ajudante geral\' ficou com cara de especialista. Muito obrigado!"', author: '- Fernando T. - Ajudante Geral' },
    { text: '"Estava procurando o meu primeiro emprego e não tinha experiência para listar. As sugestões de habilidades e o editor de resumo foram essenciais!"', author: '- Beatriz C. - Jovem Aprendiz' },
    { text: '"O QR Code para o WhatsApp é um diferencial genial. Moderno e prático, recebi elogios na entrevista por causa disso."', author: '- Tiago A. - Vendedor' },
    { text: '"A variedade de templates é ótima. Encontrei um que se encaixava perfeitamente com a minha área de atuação. Recomendo a todos os colegas."', author: '- Letícia N. - Recepcionista' }
];

const shuffleArray = <T,>(array: T[]) => {
    const newArray = [...array];
    for (let i = newArray.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [newArray[i], newArray[j]] = [newArray[j], newArray[i]];
    }
    return newArray;
};

// Componente de Animação de Digitação para o Mockup
const TypingAnimationMockup: React.FC = () => {
    const names = ['Maria Silva', 'João Santos', 'Ana Costa', 'Pedro Oliveira', 'Carla Mendes'];
    const [currentNameIndex, setCurrentNameIndex] = React.useState(0);
    const [displayedText, setDisplayedText] = React.useState('');
    const [isDeleting, setIsDeleting] = React.useState(false);
    const [showCursor, setShowCursor] = React.useState(true);

    React.useEffect(() => {
        const cursorInterval = setInterval(() => setShowCursor(prev => !prev), 530);
        return () => clearInterval(cursorInterval);
    }, []);

    React.useEffect(() => {
        const currentName = names[currentNameIndex];
        let timeout: NodeJS.Timeout;

        if (!isDeleting && displayedText === currentName) {
            timeout = setTimeout(() => setIsDeleting(true), 2000);
        } else if (isDeleting && displayedText === '') {
            setIsDeleting(false);
            setCurrentNameIndex((prev) => (prev + 1) % names.length);
        } else {
            const speed = isDeleting ? 50 : 100;
            timeout = setTimeout(() => {
                setDisplayedText(prev =>
                    isDeleting
                        ? prev.slice(0, -1)
                        : currentName.slice(0, prev.length + 1)
                );
            }, speed);
        }

        return () => clearTimeout(timeout);
    }, [displayedText, isDeleting, currentNameIndex]);

    return (
        <span className="text-sm text-gray-700 font-medium">
            {displayedText}
            <span className={`inline-block w-0.5 h-4 bg-blue-500 ml-0.5 align-middle ${showCursor ? 'opacity-100' : 'opacity-0'}`}></span>
        </span>
    );
};

// Componente de Destaques com Animação de Scroll Reveal
const HighlightsSection: React.FC = () => {
    const highlights = [
        {
            icon: (
                <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 5a1 1 0 011-1h14a1 1 0 011 1v2a1 1 0 01-1 1H5a1 1 0 01-1-1V5zM4 13a1 1 0 011-1h6a1 1 0 011 1v6a1 1 0 01-1 1H5a1 1 0 01-1-1v-6zM16 13a1 1 0 011-1h2a1 1 0 011 1v6a1 1 0 01-1 1h-2a1 1 0 01-1-1v-6z" />
                </svg>
            ),
            title: "3 Templates",
            subtitle: "Modelos Profissionais",
            color: "blue",
            animClass: "animate-fade-in-up"
        },
        {
            icon: (
                <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                </svg>
            ),
            title: "IA Integrada",
            subtitle: "Textos Otimizados",
            color: "green",
            animClass: "animate-fade-in-up-delay-1"
        },
        {
            icon: (
                <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
            ),
            title: "PDF Premium",
            subtitle: "Exportação em Alta Qualidade",
            color: "purple",
            animClass: "animate-fade-in-up-delay-2"
        }
    ];

    const colorClasses: Record<string, { bg: string; iconBg: string }> = {
        blue: { bg: 'bg-white', iconBg: 'bg-blue-50 text-blue-600' },
        green: { bg: 'bg-white', iconBg: 'bg-green-50 text-green-600' },
        purple: { bg: 'bg-white', iconBg: 'bg-purple-50 text-purple-600' }
    };

    return (
        <section className="highlights-section hidden lg:block py-20 mb-8">
            <div className="max-w-5xl mx-auto px-4">
                <div className="grid grid-cols-3 gap-10">
                    {highlights.map((item, index) => {
                        const colors = colorClasses[item.color];
                        return (
                            <div
                                key={index}
                                className={`${colors.bg} text-center group p-8 rounded-2xl shadow-lg border border-gray-100 hover:shadow-xl transition-all duration-500 hover:-translate-y-1 ${item.animClass}`}
                            >
                                <div className={`inline-flex items-center justify-center w-16 h-16 rounded-2xl ${colors.iconBg} mb-5 group-hover:scale-110 transition-transform duration-300`}>
                                    {item.icon}
                                </div>
                                <div className="text-3xl font-bold text-gray-800 mb-2">{item.title}</div>
                                <div className="text-gray-500 text-sm">{item.subtitle}</div>
                            </div>
                        );
                    })}
                </div>
            </div>
        </section>
    );
};

const shuffledTestimonials = shuffleArray(ALL_TESTIMONIALS);
const halfLength = Math.ceil(shuffledTestimonials.length / 2);
const TESTIMONIALS_1 = shuffledTestimonials.slice(0, halfLength);
const TESTIMONIALS_2 = shuffledTestimonials.slice(halfLength);

const calculateTodaysBase = () => {
    const date = new Date();
    const start = new Date(date.getFullYear(), 0, 0);
    const diff = (date as any) - (start as any);
    const oneDay = 1000 * 60 * 60 * 24;
    const dayOfYear = Math.floor(diff / oneDay);
    return 250 + (dayOfYear * 37 % 100);
};

const calculateCurrentGenerated = (base: number) => {
    const now = new Date();
    const hour = now.getHours();

    if (hour < 0) return base;

    const startOfDayCount = new Date();
    startOfDayCount.setHours(9, 0, 0, 0);

    const endOfDayCount = new Date();
    endOfDayCount.setHours(19, 0, 0, 0);

    if (hour < 9) return base;
    if (now > endOfDayCount) {
        const totalSecondsInWorkDay = (endOfDayCount.getTime() - startOfDayCount.getTime()) / 1000;
        return base + Math.floor(totalSecondsInWorkDay / 20);
    }

    const secondsElapsed = Math.floor((now.getTime() - startOfDayCount.getTime()) / 1000);
    return base + Math.floor(secondsElapsed / 20);
};

interface PixPaymentData {
    qrCodeUrl: string;
    copyPasteCode: string;
    paymentId: string;
    couponCode?: string | null;
    userEmail?: string | null;
    externalReference?: string | null;
    statusSecret?: string | null;
    renderToken?: string | null;
    resumeSnapshotKey?: string | null;
    profileSetupToken?: string | null;
    product?: PaymentProduct | 'pdf_plus_site';
    downloadFormat?: PaidDownloadFormat | null;
}

type HomeFeatureTone = 'blue' | 'green' | 'violet' | 'amber';

interface HomeFeatureItem {
    title: string;
    text: string;
    Icon: LucideIcon;
    tone: HomeFeatureTone;
}

interface HomeStepItem {
    title: string;
    text: string;
    Icon: LucideIcon;
}

const HOME_FEATURES: HomeFeatureItem[] = [
    {
        title: 'Escrita com IA',
        text: 'Nossa IA gera descrições de cargos impactantes, otimizadas para palavras-chave.',
        Icon: Sparkles,
        tone: 'blue',
    },
    {
        title: '100% ATS Friendly',
        text: 'Estrutura legível por qualquer sistema de recrutamento automático.',
        Icon: ShieldCheck,
        tone: 'green',
    },
    {
        title: 'Edição em Tempo Real',
        text: 'Veja as mudanças instantaneamente enquanto você digita.',
        Icon: Eye,
        tone: 'violet',
    },
    {
        title: 'Exportação PDF',
        text: 'Baixe em PDF de alta qualidade, pronto para impressão ou envio digital.',
        Icon: Download,
        tone: 'amber',
    },
];

const HOME_STEPS: HomeStepItem[] = [
    {
        title: 'Escolha um Modelo',
        text: 'Templates profissionais criados por especialistas em RH.',
        Icon: ClipboardCheck,
    },
    {
        title: 'Preencha seus Dados',
        text: 'Nossa IA sugere o que escrever em cada campo.',
        Icon: PenLine,
    },
    {
        title: 'Baixe e Aplique',
        text: 'Seu currículo pronto em menos de 10 minutos.',
        Icon: CheckCircle2,
    },
];

const TestimonialCard: React.FC<{ item: typeof ALL_TESTIMONIALS[0], ariaHidden?: boolean }> = ({ item, ariaHidden = false }) => {
    // Extrai nome e cargo do autor (formato: "- Nome S. - Cargo")
    const authorParts = item.author.replace(/^-\s*/, '').split(' - ');
    const authorName = authorParts[0] || 'Usuário';
    const authorRole = authorParts[1] || '';
    const initial = authorName.charAt(0).toUpperCase();

    // Remove aspas extras do texto se existirem
    const cleanText = item.text.replace(/^["'""]|["'""]$/g, '');

    return (
        <li
            className="home-testimonial-card"
            aria-hidden={ariaHidden}
        >
            {/* Ícone de Aspas */}
            <svg className="w-10 h-10 text-blue-500 mb-4 flex-shrink-0" viewBox="0 0 24 24" fill="currentColor">
                <path d="M4.583 17.321C3.553 16.227 3 15 3 13.011c0-3.5 2.457-6.637 6.03-8.188l.893 1.378c-3.335 1.804-3.987 4.145-4.247 5.621.537-.278 1.24-.375 1.929-.311 1.804.167 3.226 1.648 3.226 3.489a3.5 3.5 0 01-3.5 3.5c-1.073 0-2.099-.49-2.748-1.179zm10 0C13.553 16.227 13 15 13 13.011c0-3.5 2.457-6.637 6.03-8.188l.893 1.378c-3.335 1.804-3.987 4.145-4.247 5.621.537-.278 1.24-.375 1.929-.311 1.804.167 3.226 1.648 3.226 3.489a3.5 3.5 0 01-3.5 3.5c-1.073 0-2.099-.49-2.748-1.179z" />
            </svg>

            {/* Texto do Depoimento */}
            <div className="flex-grow mb-4">
                <p className="text-gray-600 leading-relaxed text-sm md:text-base">{cleanText}</p>
            </div>

            {/* Avatar + Autor */}
            <div className="flex items-center pt-4 border-t border-gray-100">
                <div className="w-10 h-10 rounded-full bg-gradient-to-br from-blue-500 to-blue-600 flex items-center justify-center flex-shrink-0 shadow-md overflow-hidden">
                    <span className="text-white font-bold text-sm">{initial}</span>
                </div>
                <div className="ml-3 min-w-0">
                    <p className="font-semibold text-gray-800 text-sm truncate">{authorName}</p>
                    {authorRole && <p className="text-xs text-gray-500 truncate">{authorRole}</p>}
                </div>
            </div>
        </li>
    );
};

const TestimonialsSection = React.memo(() => {
    return (
        <section id="avaliacoes" className="home-full-bleed home-section home-section--soft home-section-testimonials" data-page-theme="light" data-theme-color="#ffffff">
            <div className="home-section-inner">
                <div className="home-section-heading home-section-heading--center scroll-reveal reveal-up">
                    <h2 className="home-section-title">Feito para quem precisa de <span className="gradient-text">resultados</span></h2>
                    <p className="home-section-lead">Veja o que nossos usuários estão dizendo.</p>
                </div>

            </div>

            <div className="home-testimonial-rail">
                <div className="scroller home-scroller" data-animated="true">
                    <ul className="scroller__inner list-none p-0">
                        {TESTIMONIALS_1.map((item, index) => <TestimonialCard key={index} item={item} />)}
                        {TESTIMONIALS_1.map((item, index) => <TestimonialCard key={`dupe-${index}`} item={item} ariaHidden={true} />)}
                    </ul>
                </div>
                <div className="scroller home-scroller" data-direction="right" data-animated="true">
                    <ul className="scroller__inner list-none p-0">
                        {TESTIMONIALS_2.map((item, index) => <TestimonialCard key={index} item={item} />)}
                        {TESTIMONIALS_2.map((item, index) => <TestimonialCard key={`dupe-${index}`} item={item} ariaHidden={true} />)}
                    </ul>
                </div>
            </div>
        </section>
    );
});

const DEFAULT_LIQUID_NAV_CONFIG: LiquidNavConfig = {
  bgAlpha: 0.25,
  border: 0.35,
  highlight: 0.2,
  shadow: 0.35,
  blur: 2,
  saturation: 150,
  brightness: 100,
  contrast: 160,
  tint: 0.08,
  activeColor: '#0b43bd',
  
  // Customização do Botão Esquerdo (Anterior)
  prevBgColor: '#c2c2c2',
  prevBgAlpha: 0.65,
  prevColor: '#ffffff',
  prevBorderAlpha: 0.4,
  prevBlur: 10,
  
  // Customização do Botão Direito (Próximo)
  nextBgStart: '#0056d6',
  nextBgEnd: '#3b82f6',
  nextBgAlpha: 0.9,
  nextBorderAlpha: 0.35,
  nextBlur: 24,
  nextTextColor: '#ffffff',
  nextShadowOpacity: 0.05,
  nextUseGlass: true,
};

// COMPONENTE PRINCIPAL
type AppExperienceMode = 'default' | 'nav';
type FullReviewStatus = 'idle' | 'loading' | 'success' | 'failed';

export const AppContent: React.FC<{ experience?: AppExperienceMode }> = ({ experience = 'default' }) => {
    useNativeViewportShell();
    const iosSafariBrowserLab = useIosSafariBrowserLab();

    // --- Desativa blur do header quando input focado no mobile ---
    useEffect(() => {
        const isMobile = () => window.innerWidth < 640;
        const handleFocusIn = (e: FocusEvent) => {
            const target = e.target as HTMLElement;
            if (isMobile() && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
                document.documentElement.classList.add('vel-input-focused');
            }
        };
        const handleFocusOut = () => {
            document.documentElement.classList.remove('vel-input-focused');
        };
        document.addEventListener('focusin', handleFocusIn);
        document.addEventListener('focusout', handleFocusOut);
        return () => {
            document.removeEventListener('focusin', handleFocusIn);
            document.removeEventListener('focusout', handleFocusOut);
            document.documentElement.classList.remove('vel-input-focused');
        };
    }, []);

    // --- HOOK DE FEEDBACK ---
    const { triggerFeedback } = useFeedback();

    // --- CÓDIGO DO SITE NORMAL ABAIXO ---
    const isPixTestMode = false;

    const [resumeData, setResumeData] = useState<ResumeData>(DEMO_DATA);
    const resumeDataRef = useRef(resumeData);

    useEffect(() => {
        resumeDataRef.current = resumeData;
    }, [resumeData]);

    const commitResumeData = useCallback((updater: React.SetStateAction<ResumeData>) => {
        const current = resumeDataRef.current;
        const next = typeof updater === 'function'
            ? (updater as (value: ResumeData) => ResumeData)(current)
            : updater;
        resumeDataRef.current = next;
        setResumeData(next);
    }, []);

    // Dados para o Header
    const userData = {
        name: resumeData?.personalInfo?.name || '',
        email: resumeData?.personalInfo?.email || ''
    };

    const [paginatedData, setPaginatedData] = useState<PageData[]>([DEMO_DATA]);
    const [isDemoMode, setIsDemoMode] = useState(true);
    const [currentStep, setCurrentStep] = useState(0);
    const [isFinished, setIsFinished] = useState(false);
    const [isPaymentProcessing, setIsPaymentProcessing] = useState(false);
    const [deletionTarget, setDeletionTarget] = useState<{ id: string, type: 'experience' | 'education' | 'course' | 'language' } | null>(null);
    const [currentPage, setCurrentPage] = useState(1);
    const [resumesGenerated, setResumesGenerated] = useState(() => calculateCurrentGenerated(calculateTodaysBase()));
    const [isPixModalOpen, setIsPixModalOpen] = useState(false);
    const [pixPaymentData, setPixPaymentData] = useState<PixPaymentData | null>(null);
    const [paymentAmount, setPaymentAmount] = useState(5.00);
    const [savedResumes, setSavedResumes] = useState<SavedResume[]>([]);
    const [isMyResumesModalOpen, setIsMyResumesModalOpen] = useState(false);
    const [isBugReportModalOpen, setIsBugReportModalOpen] = useState(false);
    const [appRoute, setAppRoute] = useState(window.location.hash);
    const activeAppRoute = appRoute || window.location.hash;
    const activeRoutePath = getCurrentRoutePath(activeAppRoute);
    const isProfileRoute = activeRoutePath === '#/perfil' || activeRoutePath === '#perfil'
        || activeRoutePath === '#/perfil/site' || activeRoutePath === '#perfil/site';
    const profileRouteView = activeRoutePath.includes('/perfil/site') || activeRoutePath.includes('perfil/site') ? 'site' : 'profile';
    const currentHostname = window.location.hostname.toLowerCase();
    const isCanvaTestHost = currentHostname === CANVA_TEST_HOST;
    const hasCanvaLabAccess = canAccessCanvaLab(currentHostname, import.meta.env.DEV);
    const activeRenderEngine: ResumeRenderEngine = resolveMainRenderEngine({
        hostname: currentHostname,
        isDev: import.meta.env.DEV,
        template: resumeData.style?.template,
        routePath: activeRoutePath,
        isProfileRoute,
        canAccessLab: hasCanvaLabAccess,
    });
    const isCanvaMainEngineEnabled = activeRenderEngine === 'canva';
    const isCanvaDiagnosticsVisible = isCanvaMainEngineEnabled
        && hasCanvaLabAccess
        && (
            new URLSearchParams(window.location.search).get('canvaDebug') === '1'
            || activeAppRoute.includes('canvaDebug=1')
        );
    const isDevToolsAllowed = !currentHostname.startsWith('admin.');
    const isNavExperiment = experience === 'nav' || currentHostname === NAV_EXPERIMENT_HOST;
    const isNavDebugVisible = isNavExperiment && new URLSearchParams(window.location.search).get('debug') === '1';
    const [isFormPreviewInViewport, setIsFormPreviewInViewport] = useState(false);

    const [liquidNavConfig, setLiquidNavConfig] = useState<LiquidNavConfig>(() => {
        try {
            const saved = localStorage.getItem('@velcurriculo:liquid-nav-config');
            return saved ? JSON.parse(saved) : DEFAULT_LIQUID_NAV_CONFIG;
        } catch {
            return DEFAULT_LIQUID_NAV_CONFIG;
        }
    });

    useEffect(() => {
        try {
            localStorage.setItem('@velcurriculo:liquid-nav-config', JSON.stringify(liquidNavConfig));
        } catch {}
    }, [liquidNavConfig]);

    const handleResetLiquidNavConfig = () => {
        setLiquidNavConfig(DEFAULT_LIQUID_NAV_CONFIG);
        localStorage.removeItem('@velcurriculo:liquid-nav-config');
    };

    // --- NOVO: ESTADOS DO MODAL DE IMPORTAÇÃO ---
    const [isImportModalOpen, setIsImportModalOpen] = useState(false);
    const [isAnalyzingFile, setIsAnalyzingFile] = useState(false);

    // --- ESTADOS DOS MODAIS POS-IMPORTACAO ---
    const [descEnhanceModal, setDescEnhanceModal] = useState<{
        isOpen: boolean;
        mode: 'enhance' | 'generate';
        experiences: Experience[];
    } | null>(null);
    const [summaryEnhanceModal, setSummaryEnhanceModal] = useState<{
        isOpen: boolean;
        mode: 'enhance' | 'generate';
        currentSummary: string;
    } | null>(null);
    // Snapshot of imported data for modal context (jobTitle + experiences + summary after merge)
    const [importedSnapshot, setImportedSnapshot] = useState<{
        jobTitle: string;
        experiences: Experience[];
        summary: string;
    } | null>(null);
    const [aiSuggestions, setAiSuggestions] = useState<AiSuggestion[]>([]);
    const [aiProfile, setAiProfile] = useState<AiProfile | null>(null);
    const [showSuggestionsModal, setShowSuggestionsModal] = useState(false);
    const [showSuggestionsButton, setShowSuggestionsButton] = useState(false);
    const [fullReviewStatus, setFullReviewStatus] = useState<FullReviewStatus>('idle');
    const [fullReviewError, setFullReviewError] = useState<string | null>(null);
    const [reviewedSnapshotKey, setReviewedSnapshotKey] = useState<string | null>(null);
    const fullReviewInFlightSnapshotRef = useRef<string | null>(null);
    const isLoadingReview = fullReviewStatus === 'loading';
    const pendingAiSuggestionCount = useMemo(
        () => aiSuggestions.filter(isAiSuggestionPending).length,
        [aiSuggestions]
    );

    const [editingResumeId, setEditingResumeId] = useState<string | null>(null);
    const [hasPaidInSession, setHasPaidInSession] = useState(false);
    const [paymentRenderToken, setPaymentRenderToken] = useState<string | null>(null);
    const [paidPaymentId, setPaidPaymentId] = useState<string | null>(null);
    const [paidExternalReference, setPaidExternalReference] = useState<string | null>(null);
    const [paidStatusSecret, setPaidStatusSecret] = useState<string | null>(null);
    const [paidSnapshotKey, setPaidSnapshotKey] = useState<string | null>(null);
    const [pendingPaymentSnapshotKey, setPendingPaymentSnapshotKey] = useState<string | null>(null);
    const [pendingPaymentResume, setPendingPaymentResume] = useState<ResumeData | null>(null);
    const [pendingPaymentDownloadFormat, setPendingPaymentDownloadFormat] = useState<PaidDownloadFormat>('pdf');
    const currentSnapshotKey = useMemo(() => resumeSnapshotKey(resumeData), [resumeData]);
    const isPaidForCurrentResume = Boolean(paidSnapshotKey && paidSnapshotKey === currentSnapshotKey);

    // --- ESTADOS DO SISTEMA DE CUPONS ---
    const [couponCode, setCouponCode] = useState('');
    const [appliedCoupon, setAppliedCoupon] = useState<{ code: string, type: 'fixed' | 'percentage', value: number, discount: number } | null>(null);
    const [couponError, setCouponError] = useState('');
    const [isValidatingCoupon, setIsValidatingCoupon] = useState(false);

    // Controla o Loading Overlay
    const [isLoading, setIsLoading] = useState(true);
    const [fontsLoaded, setFontsLoaded] = useState(false);
    const [generatingStatus, setGeneratingStatus] = useState<string>('');

    // --- ESTADOS DE DESENVOLVEDOR ---
    const [isDevModeActive, setIsDevModeActive] = useState(false);
    const [devClickCount, setDevClickCount] = useState(0);
    const [showDevModal, setShowDevModal] = useState(false);
    const [devPassword, setDevPassword] = useState('');
    const [devActionLoading, setDevActionLoading] = useState<DevActionKind | null>(null);

    const [isContinueModalOpen, setIsContinueModalOpen] = useState(false);
    const [pendingSavedData, setPendingSavedData] = useState<any>(null);

    // CORREÇÃO: Usamos 'any' aqui pois ResumePreviewRef não é exportado no componente atualizado
    const previewRef = useRef<any>(null);
    const [toast, setToast] = useState<{ message: string, type: 'success' | 'error' | 'warning' } | null>(null);
    const [isPreviewConversionSheetOpen, setIsPreviewConversionSheetOpen] = useState(false);
    const [isPreviewCaptureShieldVisible, setIsPreviewCaptureShieldVisible] = useState(false);
    const previewHiddenAtRef = useRef<number | null>(null);
    const previewLongPressTimerRef = useRef<number | null>(null);
    const previewLongPressStartRef = useRef<{ x: number; y: number } | null>(null);
    const previewCaptureShieldTimerRef = useRef<number | null>(null);

    // --- NOVO STATE: Controle de Escala Inteligente (Smart Shrink) ---
    const [contentScale, setContentScale] = useState(1);

    // --- NOVO STATE: Controle de Fade-in Inteligente do Preview ---
    // Começa false para esconder o preview "cortado" até que a escala esteja calculada
    const [isPreviewReady, setIsPreviewReady] = useState(false);

    // --- NOVO STATE: Controle de Fade-out dos Placeholders ---
    // Após 5 segundos no passo 2+, os placeholders "(Vazio)" desaparecem com fade-out
    const [hidePlaceholders, setHidePlaceholders] = useState(false);
    const [realPdfPreview, setRealPdfPreview] = useState<PdfRenderResult | null>(null);
    const [isRealPdfPreviewLoading, setIsRealPdfPreviewLoading] = useState(false);
    const [canvaDocument, setCanvaDocument] = useState<CanvasDocument | null>(null);
    const [canvaLayoutDiagnostics, setCanvaLayoutDiagnostics] = useState<CanvasLayoutDiagnostics | null>(null);
    const [isCanvaDocumentLoading, setIsCanvaDocumentLoading] = useState(false);
    const [canvaLastRenderMs, setCanvaLastRenderMs] = useState<number | null>(null);
    const [canvaExportDiagnostics, setCanvaExportDiagnostics] = useState('Aguardando export.');
    const [canvaPreviewError, setCanvaPreviewError] = useState<CanvaUiError | null>(null);
    const lastCanvaPreviewToastRef = useRef<string | null>(null);

    // Flag para saber se o primeiro cálculo de escala já foi feito
    const isScaleCalculatedRef = useRef(false);
    const activePageCount = isCanvaMainEngineEnabled
        ? (canvaDocument?.pages.length || 1)
        : REAL_PDF_PREVIEW_ENABLED
            ? (realPdfPreview?.pageCount || 1)
            : paginatedData.length;
    const selectedCanvaTemplate = resumeData.style?.template || 'template-modern';
    const paginationTextColor = useMemo(
        () => getHeaderContrastColors(resumeData.style?.color).primary,
        [resumeData.style?.color]
    );
    const isCanvaTemplateTransitioning = isCanvaMainEngineEnabled
        && isCanvaDocumentLoading
        && Boolean(canvaDocument)
        && canvaDocument?.theme.template !== selectedCanvaTemplate;
    const showCanvaFillHints = isCanvaMainEngineEnabled
        && !isDemoMode
        && !isFinished
        && currentStep < 7;

    useEffect(() => {
        const handleHashRouteChange = () => setAppRoute(window.location.hash);
        window.addEventListener('hashchange', handleHashRouteChange);
        return () => window.removeEventListener('hashchange', handleHashRouteChange);
    }, []);

    useEffect(() => {
        if (!isCanvaMainEngineEnabled) {
            setCanvaDocument(null);
            setCanvaLayoutDiagnostics(null);
            setCanvaLastRenderMs(null);
            setCanvaPreviewError(null);
            lastCanvaPreviewToastRef.current = null;
            setIsCanvaDocumentLoading(false);
            return;
        }

        let cancelled = false;
        const timer = setTimeout(async () => {
            const startedAt = performance.now();
            setIsCanvaDocumentLoading(true);
            try {
                const result = await buildCanvaResumeDocument(resumeData);
                if (cancelled) return;
                setCanvaDocument(result.documentModel);
                setCanvaLayoutDiagnostics(result.diagnostics);
                setCanvaLastRenderMs(Math.round(performance.now() - startedAt));
                setCanvaPreviewError(null);
                lastCanvaPreviewToastRef.current = null;
                setRealPdfPreview(null);
                setCurrentPage(previous => Math.min(Math.max(1, previous), Math.max(1, result.documentModel.pages.length)));
                isScaleCalculatedRef.current = true;
                setIsPreviewReady(true);
            } catch (error) {
                console.error('[Canva Main] Falha ao montar documento:', error);
                if (!cancelled) {
                    const uiError = createCanvaUiError(
                        error,
                        'Não foi possível atualizar o preview agora. Continue preenchendo; vamos tentar novamente automaticamente.',
                        import.meta.env.DEV || isCanvaDiagnosticsVisible
                    );
                    setCanvaPreviewError(uiError);
                    if (lastCanvaPreviewToastRef.current !== uiError.message) {
                        showToast(uiError.message, 'error');
                        lastCanvaPreviewToastRef.current = uiError.message;
                    }
                }
            } finally {
                if (!cancelled) setIsCanvaDocumentLoading(false);
            }
        }, 80);

        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [isCanvaMainEngineEnabled, isCanvaDiagnosticsVisible, resumeData]);

    useEffect(() => {
        if (!import.meta.env.DEV) return;

        const applyTestResume = (nextResume: ResumeData) => {
            setResumeData(nextResume);
            setIsDemoMode(false);
            setCurrentStep(8);
            setIsFinished(true);
            setCurrentPage(1);
            setRealPdfPreview(null);
            setIsPreviewReady(true);
            isScaleCalculatedRef.current = true;
        };

        (window as any).__VEL_TEST_SET_RESUME = applyTestResume;

        const encodedResume = new URLSearchParams(window.location.search).get('velTestData');
        if (encodedResume) {
            try {
                const normalized = encodedResume.replace(/-/g, '+').replace(/_/g, '/');
                const binary = window.atob(normalized);
                const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
                applyTestResume(JSON.parse(new TextDecoder().decode(bytes)));
            } catch (error) {
                console.error('[VelCurriculo Test] Falha ao carregar curriculo de teste:', error);
            }
        }

        return () => {
            delete (window as any).__VEL_TEST_SET_RESUME;
        };
    }, []);

    // --- HOOK DE NAVEGAÇÃO POR SWIPE ---
    // Permite arrastar/swipe horizontal para navegar entre páginas do currículo
    const { handlers: swipeHandlers, swipeStyle } = useSwipeNavigation(
        activePageCount,
        currentPage,
        setCurrentPage
    );

    // --- LÓGICA DE OVERFLOW INTELIGENTE (Smart Shrink) ---
    // Monitora se o conteúdo + PhantomSpacer estourou a página e ajusta a escala
    const checkOverflow = useCallback(() => {
        // Tenta obter o elemento via método imperativo (se exposto) ou direto
        if (isCanvaMainEngineEnabled || REAL_PDF_PREVIEW_ENABLED) return;

        const getTarget = () => previewRef.current?.getElement ? previewRef.current.getElement() : previewRef.current;
        const element = getTarget();

        if (!element) return;

        const A4_HEIGHT = 1123; // Altura fixa A4 em pixels (96 DPI)

        // Verifica overflow com uma pequena tolerância de segurança (2px)
        // O scrollHeight aqui JÁ INCLUI a altura do PhantomSpacer inserido no ResumePreview
        const hasOverflow = element.scrollHeight > A4_HEIGHT + 2;

        if (hasOverflow) {
            // Reduz a escala suavemente (passos de 1%) até um limite mínimo de segurança (0.65)
            setContentScale(prev => Math.max(0.65, prev - 0.01));
        } else {
            // Lógica de recuperação suave (Histerese)
            // Só tenta aumentar a escala se tiver uma folga considerável (ex: 20px) para evitar o efeito "flicker"
            if (contentScale < 1 && element.scrollHeight < A4_HEIGHT - 20) {
                setContentScale(prev => Math.min(1, prev + 0.01));
            }
        }

        // CORREÇÃO: Marca que o primeiro checkOverflow rodou (movido para FORA do else)
        // Isso garante que o preview apareça mesmo quando há overflow inicial
        if (!isScaleCalculatedRef.current) {
            isScaleCalculatedRef.current = true;
            // Pequeno delay para garantir que a renderização está completa
            setTimeout(() => {
                setIsPreviewReady(true);
            }, 150);
        }
    }, [contentScale, isCanvaMainEngineEnabled]);

    // --- RESIZE OBSERVER PARA O PREVIEW ---
    // Monitora mudanças físicas no DOM do PREVIEW para acionar o ajuste de escala
    useEffect(() => {
        if (isCanvaMainEngineEnabled || REAL_PDF_PREVIEW_ENABLED) return;

        const getTarget = () => previewRef.current?.getElement ? previewRef.current.getElement() : previewRef.current;
        const element = getTarget();

        if (!element) return;

        const resizeObserver = new ResizeObserver(() => {
            // Usa requestAnimationFrame para sincronizar com a renderização do browser (Debounce nativo)
            window.requestAnimationFrame(checkOverflow);
        });

        // Observa o container principal
        resizeObserver.observe(element);

        // Observa também o primeiro filho para garantir detecção de mudanças internas de layout
        if (element.firstElementChild) {
            resizeObserver.observe(element.firstElementChild);
        }

        // Trigger inicial
        checkOverflow();

        return () => resizeObserver.disconnect();
    }, [checkOverflow, resumeData, currentPage, isCanvaMainEngineEnabled]); // Recalcula se dados ou página mudarem

    // --- FALLBACK: Se após 2 segundos ainda não tiver mostrado, força a exibição ---
    // Isso é um safety net para casos extremos onde o cálculo pode não completar
    useEffect(() => {
        if (!isLoading && !isPreviewReady) {
            const fallbackTimer = setTimeout(() => {
                if (!isPreviewReady) {
                    setIsPreviewReady(true);
                }
            }, 2000);
            return () => clearTimeout(fallbackTimer);
        }
    }, [isLoading, isPreviewReady]);

    // --- LÓGICA DE VISIBILIDADE DOS PLACEHOLDERS ---
    // Placeholders são escondidos em 2 cenários:
    // 1. IMEDIATO: Se isDemoMode é false (dados importados ou restaurados)
    // 2. COM TIMER: Se usuário está no passo 2+ por mais de 5 segundos
    useEffect(() => {
        // Se não está em modo demo (dados foram carregados/importados), esconde imediatamente
        if (!isDemoMode && !hidePlaceholders) {
            setHidePlaceholders(true);
            return;
        }

        // Se está no passo 2 ou além (ainda em demo mode), aguarda 5 segundos
        if (currentStep >= 1 && !hidePlaceholders) {
            const placeholderTimer = setTimeout(() => {
                setHidePlaceholders(true);
            }, 5000); // 5 segundos

            return () => clearTimeout(placeholderTimer);
        }
    }, [currentStep, hidePlaceholders, isDemoMode]);

    // INICIALIZAÇÃO E MONITORAMENTO
    useEffect(() => {
        trackVisitor();
    }, []);

    // --- LEITURA DE CUPOM DA URL ---
    // Extrai o cupom do hash: #/?cupom=CODIGO ou #/cupom=CODIGO
    useEffect(() => {
        try {
            const hash = window.location.hash;
            // Aceita formatos: #/?cupom=CODE ou #/cupom=CODE
            const match = hash.match(/[?&]cupom=([^&]+)/i);
            if (match && match[1]) {
                const couponFromUrl = decodeURIComponent(match[1]).toUpperCase().trim();
                if (couponFromUrl && !appliedCoupon) {
                    console.log("Cupom detectado na URL:", couponFromUrl);
                    setCouponCode(couponFromUrl);
                    // Limpa o parâmetro da URL para evitar reprocessamento
                    window.history.replaceState(null, '', '/#/');
                    // Mostra toast informando que o cupom foi preenchido
                    setTimeout(() => {
                        setToast({ message: `Cupom "${couponFromUrl}" preenchido! Complete seus dados para aplicar.`, type: 'success' });
                        setTimeout(() => setToast(null), 5000);
                    }, 2500); // Aguarda o loading inicial
                }
            }
        } catch (error) {
            console.error("Erro ao ler cupom da URL:", error);
        }
    }, []);

    // --- RESTAURAÇÃO INTELIGENTE DE SESSÃO PIX (COM HIERARQUIA) ---
    useEffect(() => {
        try {
            // VERIFICA SE EXISTE PROGRESSO PENDENTE (Hierarquia 1)
            const savedProgress = localStorage.getItem('inProgressResume');
            const hasPendingProgress = !!savedProgress;

            const savedSession = localStorage.getItem(PIX_SESSION_KEY);
            if (savedSession) {
                const parsedSession = JSON.parse(savedSession);
                const now = Date.now();

                // Janela de 15 minutos para tolerância
                if (now - parsedSession.timestamp < 900000) {
                    const restoredSnapshotKey = parsedSession.data?.resumeSnapshotKey || null;
                    const progressResume = hasPendingProgress ? JSON.parse(savedProgress).resumeData : null;
                    const resumeForRestore = progressResume || resumeData;
                    const expectedSnapshotKey = resumeSnapshotKey(resumeForRestore);
                    if (!restoredSnapshotKey || restoredSnapshotKey !== expectedSnapshotKey) {
                        localStorage.removeItem(PIX_SESSION_KEY);
                        console.warn("Sessão Pix descartada: snapshot atual diverge do Pix salvo.");
                        return;
                    }

                    setPixPaymentData(parsedSession.data);
                    setPendingPaymentResume(resumeForRestore);
                    setPendingPaymentSnapshotKey(restoredSnapshotKey);
                    setPendingPaymentDownloadFormat(parsedSession.data?.downloadFormat || 'pdf');

                    // INTELIGÊNCIA AQUI:
                    // Se existe um progresso pendente (modal de "Continuar"), NÃO abrimos o PIX agora.
                    // Deixamos ele carregado, mas invisível.
                    if (!hasPendingProgress) {
                        setIsPixModalOpen(true);
                        console.log("Sessão PIX restaurada automaticamente.");
                    } else {
                        console.log("Sessão PIX carregada em background (Aguardando decisão do usuário).");
                        setIsPixModalOpen(false);
                    }
                } else {
                    localStorage.removeItem(PIX_SESSION_KEY);
                }
            }
        } catch (error) {
            console.error("Falha ao restaurar sessão PIX:", error);
        }
    }, []);

    const showToast = (message: string, type: 'success' | 'error' | 'warning' = 'error') => {
        setToast({ message, type });
        setTimeout(() => {
            setToast(null);
        }, 5000);
    };

    const resetAiReviewState = () => {
        fullReviewInFlightSnapshotRef.current = null;
        setAiSuggestions([]);
        setAiProfile(null);
        setShowSuggestionsModal(false);
        setShowSuggestionsButton(false);
        setFullReviewStatus('idle');
        setFullReviewError(null);
        setReviewedSnapshotKey(null);
    };

    const isAnyModalOpen = isImportModalOpen
        || isContinueModalOpen
        || isMyResumesModalOpen
        || isBugReportModalOpen
        || isPixModalOpen
        || showSuggestionsModal
        || Boolean(descEnhanceModal)
        || Boolean(summaryEnhanceModal);
    const previewConversionPrice = Math.max(0.01, 5 - (appliedCoupon?.discount || 0));
    const previewConversionPriceLabel = `R$ ${previewConversionPrice.toFixed(2).replace('.', ',')}`;

    const requestPreviewConversionSheet = useCallback((signal: 'soft' | 'capture' = 'soft') => {
        if (isPreviewConversionSheetOpen) return;
        if (isPaidForCurrentResume || isLoading || isPaymentProcessing || isProfileRoute) return;
        if (isAnyModalOpen || showDevModal || Boolean(deletionTarget) || isAnalyzingFile) return;
        if (isDemoMode && currentStep === 0 && !isFinished) return;

        try {
            const shown = sessionStorage.getItem(PREVIEW_CONVERSION_SHOWN_KEY);
            const dismissedUntil = Number(sessionStorage.getItem(PREVIEW_CONVERSION_DISMISSED_UNTIL_KEY) || '0');
            const now = Date.now();

            if (signal === 'capture') {
                setIsPreviewConversionSheetOpen(true);
                return;
            } else {
                if (shown || (dismissedUntil && now < dismissedUntil)) return;
                sessionStorage.setItem(PREVIEW_CONVERSION_SHOWN_KEY, '1');
            }
        } catch {}

        setIsPreviewConversionSheetOpen(true);
    }, [
        currentStep,
        deletionTarget,
        isAnalyzingFile,
        isAnyModalOpen,
        isDemoMode,
        isFinished,
        isLoading,
        isPaidForCurrentResume,
        isPaymentProcessing,
        isPreviewConversionSheetOpen,
        isProfileRoute,
        showDevModal,
    ]);

    const dismissPreviewConversionSheet = useCallback(() => {
        try {
            sessionStorage.setItem(PREVIEW_CONVERSION_DISMISSED_UNTIL_KEY, String(Date.now() + PREVIEW_CONVERSION_DISMISS_MS));
        } catch {}
        setIsPreviewConversionSheetOpen(false);
    }, []);

    const pulsePreviewCaptureShield = useCallback(() => {
        if (isPaidForCurrentResume || isProfileRoute || isLoading || isAnyModalOpen) return;
        if (showDevModal || Boolean(deletionTarget) || isAnalyzingFile) return;

        if (previewCaptureShieldTimerRef.current) {
            window.clearTimeout(previewCaptureShieldTimerRef.current);
        }

        setIsPreviewCaptureShieldVisible(true);
        previewCaptureShieldTimerRef.current = window.setTimeout(() => {
            setIsPreviewCaptureShieldVisible(false);
            previewCaptureShieldTimerRef.current = null;
        }, PREVIEW_CAPTURE_SHIELD_MS);
    }, [deletionTarget, isAnalyzingFile, isAnyModalOpen, isLoading, isPaidForCurrentResume, isProfileRoute, showDevModal]);

    const handlePreviewCaptureIntent = useCallback(() => {
        pulsePreviewCaptureShield();
        requestPreviewConversionSheet('capture');
    }, [pulsePreviewCaptureShield, requestPreviewConversionSheet]);

    const clearPreviewLongPress = useCallback(() => {
        if (previewLongPressTimerRef.current) {
            window.clearTimeout(previewLongPressTimerRef.current);
            previewLongPressTimerRef.current = null;
        }
        previewLongPressStartRef.current = null;
    }, []);

    const handlePreviewTouchStart = useCallback((event: React.TouchEvent<HTMLDivElement>) => {
        swipeHandlers.onTouchStart(event);
        const touch = event.touches[0];
        if (!touch) return;

        previewLongPressStartRef.current = { x: touch.clientX, y: touch.clientY };
        if (previewLongPressTimerRef.current) window.clearTimeout(previewLongPressTimerRef.current);
        previewLongPressTimerRef.current = window.setTimeout(() => {
            previewLongPressTimerRef.current = null;
            previewLongPressStartRef.current = null;
            handlePreviewCaptureIntent();
        }, 900);
    }, [handlePreviewCaptureIntent, swipeHandlers]);

    const handlePreviewTouchMove = useCallback((event: React.TouchEvent<HTMLDivElement>) => {
        swipeHandlers.onTouchMove(event);
        const start = previewLongPressStartRef.current;
        const touch = event.touches[0];
        if (!start || !touch) return;

        const distance = Math.hypot(touch.clientX - start.x, touch.clientY - start.y);
        if (distance > 12) clearPreviewLongPress();
    }, [clearPreviewLongPress, swipeHandlers]);

    const handlePreviewTouchEnd = useCallback(() => {
        swipeHandlers.onTouchEnd();
        clearPreviewLongPress();
    }, [clearPreviewLongPress, swipeHandlers]);

    // --- CORREÇÃO DE PROPORÇÃO MOBILE: TROCA RÁPIDA DE TEMPLATE ---
    // Força um recálculo das dimensões do preview trocando temporariamente o template.
    // Isso resolve o problema de "corte" visual que ocorre devido ao delay no cálculo inicial.
    // IMPORTANTE: Recebe os dados como parâmetro para evitar dependência de resumeData (que causava loops)
    const performTemplateRefresh = useCallback(async (targetTemplate?: ResumeData['style']['template']) => {
        const currentTemplate: ResumeData['style']['template'] = targetTemplate || 'template-modern';
        if (isCanvaTemplateSupported(currentTemplate)) {
            isScaleCalculatedRef.current = true;
            setIsPreviewReady(true);
            return;
        }
        const tempTemplate: ResumeData['style']['template'] = currentTemplate === 'template-modern' ? 'template-classic' : 'template-modern';

        // Troca temporária para forçar recálculo
        setResumeData(prev => ({
            ...prev,
            style: { ...prev.style, template: tempTemplate }
        }));

        // Aguarda React processar a mudança (aumentado para celulares mais lentos)
        await new Promise(resolve => setTimeout(resolve, 150));

        // Volta para o template original
        setResumeData(prev => ({
            ...prev,
            style: { ...prev.style, template: currentTemplate }
        }));

        // Aguarda estabilização e recálculo de layout (aumentado para garantia)
        await new Promise(resolve => setTimeout(resolve, 200));

        // CORREÇÃO CRÍTICA: Marca que o cálculo foi feito e exibe o preview
        // Isso acontece DEPOIS de toda a troca de template, garantindo 100% de consistência
        isScaleCalculatedRef.current = true;
        setIsPreviewReady(true);
    }, []); // SEM dependências - função estável

    const previewWrapperRef = useRef<HTMLDivElement>(null);
    const measurementRootRef = useRef<any>(null);
    const measurementContainerRef = useRef<HTMLDivElement | null>(null);

    const isPreviewWrapperVisible = useCallback(() => {
        const previewElement = previewWrapperRef.current;
        if (!previewElement) return false;

        const rect = previewElement.getBoundingClientRect();
        const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
        const viewportWidth = window.innerWidth || document.documentElement.clientWidth;

        return (
            rect.width > 0 &&
            rect.height > 0 &&
            rect.bottom > 0 &&
            rect.right > 0 &&
            rect.top < viewportHeight &&
            rect.left < viewportWidth
        );
    }, []);

    const calculatePagination = useCallback(async (dataToPaginate: ResumeData) => {
        const container = measurementContainerRef.current;
        if (!container) {
            return;
        }

        const result = paginateLegacyPreview(dataToPaginate, container);
        if (import.meta.env.DEV) {
            document.documentElement.setAttribute('data-vel-pagination', JSON.stringify(result.diagnostics));
        }
        setPaginatedData(result.pages);
    }, []);

    // --- LÓGICA DE CARREGAMENTO INICIAL COM SOBREPOSIÇÃO ---
    useEffect(() => {
        const loadResources = async () => {
            await waitForResumeFonts();
            setFontsLoaded(true);
            await new Promise(resolve => setTimeout(resolve, 2000));

            // CORREÇÃO MOBILE: Força recálculo de proporção antes de mostrar
            // Usa o template padrão 'template-modern' (DEMO_DATA usa esse)
            if (isCanvaMainEngineEnabled) {
                isScaleCalculatedRef.current = true;
                setIsPreviewReady(true);
            } else {
                await performTemplateRefresh('template-modern');
            }

            setIsLoading(false);

            // INTELIGÊNCIA: Abre o modal de continuar progresso somente após a tela de loading sumir
            try {
                const savedProgress = localStorage.getItem('inProgressResume');
                if (savedProgress) {
                    const parsedProgress = JSON.parse(savedProgress);
                    setPendingSavedData(parsedProgress);
                    setIsContinueModalOpen(true);
                }
            } catch (err) {
                console.error("Failed to parse saved progress after loading:", err);
            }
        };
        loadResources();
    }, [isCanvaMainEngineEnabled, performTemplateRefresh]); // Executa apenas uma vez no mount com dependências seguras

    useEffect(() => {
        const interval = setInterval(() => {
            setResumesGenerated(calculateCurrentGenerated(calculateTodaysBase()));
        }, 5000);
        return () => clearInterval(interval);
    }, []);

    useEffect(() => {
        const measurementNode = document.createElement('div');
        measurementNode.style.position = 'absolute';
        measurementNode.style.left = '-9999px';
        measurementNode.style.top = '0px';
        measurementNode.style.zIndex = '-1';
        measurementNode.style.width = `${A4_WIDTH_PX}px`;
        measurementNode.className = "font-sans text-gray-900 antialiased leading-normal text-base";
        document.body.appendChild(measurementNode);

        measurementContainerRef.current = measurementNode;
        const measurementRoot = ReactDOM.createRoot(measurementNode);
        measurementRootRef.current = measurementRoot;

        return () => {
            if (measurementRootRef.current === measurementRoot) {
                measurementRootRef.current = null;
            }
            if (measurementContainerRef.current === measurementNode) {
                measurementContainerRef.current = null;
            }
            window.setTimeout(() => {
                measurementRoot.unmount();
                if (document.body.contains(measurementNode)) {
                    document.body.removeChild(measurementNode);
                }
            }, 0);
        };
    }, []);

    useEffect(() => {
        try {
            const storedResumes = localStorage.getItem('savedResumes');
            if (storedResumes) {
                setSavedResumes(JSON.parse(storedResumes));
            }
        } catch (error) {
            console.error("Failed to load data from localStorage:", error);
        }
    }, []);

    useEffect(() => {
        if (isDemoMode) return;
        try {
            const progress = { resumeData, currentStep, isFinished };
            localStorage.setItem('inProgressResume', JSON.stringify(progress));
        } catch (error) {
            console.error("Failed to save progress to localStorage:", error);
        }
    }, [resumeData, currentStep, isFinished, isDemoMode]);

    const handleContinueProgress = async () => {
        if (pendingSavedData) {
            const { resumeData: savedData, currentStep: savedStep, isFinished: savedIsFinished } = pendingSavedData;

            // CORREÇÃO MOBILE: Esconde preview durante recalculo para evitar "flash" de corte
            setIsPreviewReady(false);
            isScaleCalculatedRef.current = false;

            setResumeData(savedData);
            setCurrentStep(savedStep);
            setIsFinished(savedIsFinished);
            setIsDemoMode(false);
            resetAiReviewState();
            // Ao recarregar, reseta a escala
            setContentScale(1);

            // CORREÇÃO MOBILE: Força recálculo de proporção após carregar dados
            await performTemplateRefresh(savedData.style?.template);

            // INTELIGÊNCIA: Se o usuário confirmou continuar, E temos um PIX salvo, AGORA abrimos ele.
            if (pixPaymentData) {
                setIsPixModalOpen(true);
            }
        }
        setIsContinueModalOpen(false);
        setPendingSavedData(null);
    };

    const handleStartNew = async () => {
        try {
            localStorage.removeItem('inProgressResume');
            // INTELIGÊNCIA: Se o usuário quer começar do zero, o PIX antigo NÃO serve mais.
            localStorage.removeItem(PIX_SESSION_KEY);
        } catch (error) {
            console.error("Error removing localStorage item", error);
        }

        // CORREÇÃO CRÍTICA: Esconde preview PRIMEIRO antes de qualquer mudança
        setIsPreviewReady(false);
        isScaleCalculatedRef.current = false;

        setIsContinueModalOpen(false);
        setPendingSavedData(null);
        setPixPaymentData(null); // Limpa estado visual também
        setIsPixModalOpen(false);
        setContentScale(1); // Reseta escala
        resetAiReviewState();

        // CORREÇÃO MOBILE: Força recálculo de proporção ANTES de abrir o modal
        // O performTemplateRefresh agora define isPreviewReady = true ao final
        await performTemplateRefresh('template-modern');

        // Abre o modal de escolha APÓS o preview estar pronto
        setIsImportModalOpen(true);
    };

    // CORREÇÃO: Função modificada para preservar o estilo (template) ao reiniciar
    const handleStartEditing = async () => {
        // 1. Capturamos o estilo (template e cor) que o usuário escolheu visualmente na etapa 0
        const currentStyle = resumeData.style;
        const freshResumeData = {
            ...INITIAL_DATA,
            style: currentStyle
        };

        // CORREÇÃO CRÍTICA: Esconde preview PRIMEIRO
        setIsPreviewReady(false);
        isScaleCalculatedRef.current = false;

        setIsDemoMode(false);

        // 2. Ao resetar os dados, preservamos o 'style' capturado
        setResumeData(freshResumeData);
        setPaginatedData([freshResumeData]);

        setCurrentStep(1);
        setCurrentPage(1);
        setIsFinished(false);
        setRealPdfPreview(null);
        setHasPaidInSession(false);
        setPaymentRenderToken(null);
        setPaidPaymentId(null);
        setPaidExternalReference(null);
        setPaidStatusSecret(null);
        setPaidSnapshotKey(null);
        setPendingPaymentSnapshotKey(null);
        setPendingPaymentResume(null);
        setEditingResumeId(null);
        setPixPaymentData(null); // Limpa PIX antigo
        setIsPixModalOpen(false);
        setContentScale(1); // Reseta escala
        resetAiReviewState();
        // Fecha o modal de Importação se estiver aberto (caso venha do fluxo de Import)
        setIsImportModalOpen(false);

        try {
            localStorage.removeItem('inProgressResume');
            // INTELIGÊNCIA: Limpa PIX antigo também ao reiniciar no meio do processo
            localStorage.removeItem(PIX_SESSION_KEY);
        } catch (error) {
            console.error("Failed to remove in-progress resume from localStorage:", error);
        }

        // CORREÇÃO MOBILE: Força recálculo de proporção para evitar corte visual
        await performTemplateRefresh(currentStyle.template);

        // Scroll suave para o formulário
        document.getElementById('form-wizard')?.scrollIntoView({ behavior: 'smooth' });
    };

    // --- LÓGICA DE IMPORTAÇÃO COM IA ---
    const handleImportResume = async (file: File) => {
        setIsAnalyzingFile(true);
        resetAiReviewState();
        try {
            // Chama o serviço inteligente que detecta PDF/DOCX/Imagem
            const { analyzeResumePDF } = await import('./services/aiResumeService');
            const {
                resume: extractedData,
                droppedExperiences,
                warnings: avisosDaIA,
                droppedClicheSkills,
                strippedDescriptions,
            } = await analyzeResumePDF(file);

            // VALIDAÇÃO INTELIGENTE: Verifica se pelo menos dados básicos foram extraídos
            const hasName = extractedData.personalInfo?.name && extractedData.personalInfo.name.trim().length > 2;
            const hasExperiences = extractedData.experiences && extractedData.experiences.length > 0;
            const hasEducation = extractedData.education && extractedData.education.length > 0;
            const hasUsefulData = hasName || hasExperiences || hasEducation;

            const importedResumeData: ResumeData = {
                ...resumeDataRef.current,
                ...extractedData,
                style: resumeDataRef.current.style,
            };
            commitResumeData(importedResumeData);

            /**
             * Um unico aviso agregado.
             *
             * `showToast` mostra uma mensagem por vez: chamar duas vezes faria a segunda
             * apagar a primeira. Entao as ressalvas da importacao entram juntas, na ordem em
             * que interessam a quem acabou de importar: perda de experiencia, descricao
             * removida, habilidade generica descartada e campos pendentes de validacao.
             *
             * Antes so o limite de experiencias avisava; o resto vinha no `_meta` e morria
             * ali — o usuario descobria a falta conferindo o formulario.
             */
            const ressalvasDaImportacao = montarRessalvasDaImportacao(
                { droppedExperiences, strippedDescriptions, droppedClicheSkills, warnings: avisosDaIA },
                MAX_PROFESSIONAL_EXPERIENCES,
            );
            if (ressalvasDaImportacao.length > 0) {
                showToast(ressalvasDaImportacao.join(' '), 'warning');
            }

            // CORREÇÃO: Esconde preview durante recalculo para evitar "flash" de corte
            setIsPreviewReady(false);
            isScaleCalculatedRef.current = false;

            setIsDemoMode(false);
            setCurrentStep(0); // Vai para o passo de Dados Pessoais para revisão
            setIsImportModalOpen(false);
            setContentScale(1); // Reseta escala

            // CORREÇÃO: Força recálculo de proporção após importar dados
            await performTemplateRefresh(importedResumeData.style?.template || 'template-modern');

            // Mostra mensagem apropriada baseada nos dados extraídos
            if (hasUsefulData) {
                showToast("Currículo importado com sucesso! Revise os dados.", "success");
            } else {
                showToast("Não conseguimos extrair dados válidos. Preencha os campos manualmente.", "warning");
            }

            // --- ANALISA DADOS EXTRAIDOS PARA MODAIS POS-IMPORTACAO ---
            if (hasUsefulData && hasExperiences && extractedData.experiences) {
                const experiences = extractedData.experiences as Experience[];
                const expWithDesc = experiences.filter((e) => e.description?.trim());
                const expWithoutDesc = experiences.filter((e) => !e.description?.trim() && (e.jobTitle?.trim() || e.company?.trim()));
                const hasSummary = Boolean((extractedData.summary || '').trim());
                const summaryLength = (extractedData.summary || '').trim().length;
                const jobTitle = extractedData.personalInfo?.jobTitle || '';

                // Save snapshot for summary modal context
                setImportedSnapshot({ jobTitle, experiences, summary: extractedData.summary || '' });

                if (expWithDesc.length > 0) {
                    // Has descriptions -> suggest enhancement
                    setDescEnhanceModal({ isOpen: true, mode: 'enhance', experiences });
                } else if (expWithoutDesc.length > 0) {
                    // No descriptions but has context -> suggest generation
                    setDescEnhanceModal({ isOpen: true, mode: 'generate', experiences });
                } else if (!hasSummary || summaryLength < 50) {
                    // No actionable experiences, go straight to summary modal
                    const summaryMode = hasSummary ? 'enhance' : 'generate';
                    setSummaryEnhanceModal({ isOpen: true, mode: summaryMode, currentSummary: extractedData.summary || '' });
                } else {
                    // Nothing to do, clean snapshot
                    setImportedSnapshot(null);
                }
            } else if (hasUsefulData && !hasExperiences) {
                // Has useful data but no experiences - check if summary modal is needed
                const hasSummary = Boolean((extractedData.summary || '').trim());
                const summaryLength = (extractedData.summary || '').trim().length;
                const jobTitle = extractedData.personalInfo?.jobTitle || '';

                if (jobTitle.trim() && (!hasSummary || summaryLength < 50)) {
                    setImportedSnapshot({ jobTitle, experiences: [], summary: extractedData.summary || '' });
                    setSummaryEnhanceModal({
                        isOpen: true,
                        mode: hasSummary ? 'enhance' : 'generate',
                        currentSummary: extractedData.summary || '',
                    });
                }
            }

            // Scroll para o formulário
            setTimeout(() => {
                document.getElementById('form-wizard')?.scrollIntoView({ behavior: 'smooth' });
            }, 500);

        } catch (error) {
            const message = getImportFailureMessage(error);
            console.error("Erro na importacao:", message);
            showToast(message, "error");
        } finally {
            setIsAnalyzingFile(false);
        }
    };

    // --- CALLBACKS DOS MODAIS POS-IMPORTACAO ---
    const addAiSuggestions = (suggestions: AiSuggestion[], snapshotKey?: string) => {
        if (suggestions.length === 0) return;
        const sourceResume = resumeDataRef.current;
        const resolvedSnapshotKey = snapshotKey || resumeSnapshotKey(sourceResume);
        const suggestionsWithSnapshot = suggestions.map((suggestion) => ({
            ...suggestion,
            baseSnapshotKey: suggestion.baseSnapshotKey || resolvedSnapshotKey,
            contextFingerprint: suggestion.contextFingerprint || getAiSuggestionContextFingerprint(sourceResume, suggestion),
        }));
        setAiSuggestions((current) => mergeAiSuggestions(current, suggestionsWithSnapshot));
        setShowSuggestionsButton(true);
    };

    const buildSummaryAiContext = (data: ResumeData) => ({
        jobTitle: data.personalInfo.jobTitle,
        experiences: data.experiences.map((experience) => ({
            jobTitle: experience.jobTitle,
            company: experience.company,
            startDate: experience.startDate,
            endDate: experience.endDate,
            description: experience.description,
        })),
    });

    const resolveAiSuggestionValue = async (suggestion: AiSuggestion, sourceResume: ResumeData) => {
        if (suggestion.suggested.trim()) return suggestion.suggested;

        if (suggestion.field === 'summary') {
            return enhanceText({
                task: 'summary',
                text: sourceResume.summary,
                context: buildSummaryAiContext(sourceResume),
            });
        }

        const experienceId = getExperienceIdFromSuggestionField(suggestion.field, 'description');
        if (experienceId) {
            const experience = sourceResume.experiences.find((item) => item.id === experienceId);
            if (!experience) throw new Error('Experiência não encontrada para esta sugestão.');

            const context = {
                jobTitle: experience.jobTitle,
                company: experience.company,
                startDate: experience.startDate,
                endDate: experience.endDate,
            };

            if (experience.description.trim()) {
                return enhanceText({
                    task: 'experience_description',
                    text: experience.description,
                    context,
                });
            }

            return enhanceText({
                task: 'generate_experience_description',
                text: '',
                context,
            });
        }

        throw new Error('Esta sugestão não possui texto sugerido.');
    };

    const handleApplyAiSuggestion = async (suggestion: AiSuggestion) => {
        try {
            const needsLazyGeneration = !suggestion.suggested.trim();
            const generationResume = resumeDataRef.current;
            const generationFingerprint = getAiSuggestionContextFingerprint(generationResume, suggestion);
            const suggestedValue = await resolveAiSuggestionValue(suggestion, generationResume);
            const expectedFingerprint = needsLazyGeneration
                ? generationFingerprint
                : suggestion.contextFingerprint || generationFingerprint;
            const latestResume = resumeDataRef.current;
            const latestFingerprint = getAiSuggestionContextFingerprint(latestResume, suggestion);

            if (!latestFingerprint || latestFingerprint !== expectedFingerprint) {
                throw new Error('Este campo mudou desde que a sugestão foi gerada. Gere novamente antes de aplicar.');
            }

            const updatedResume = applyAiSuggestionToResume(latestResume, suggestion, suggestedValue);
            if (updatedResume === latestResume) {
                throw new Error('Campo da sugestão não encontrado no currículo.');
            }

            commitResumeData(updatedResume);
            setAiSuggestions((current) => current.map((item) => (
                item.id === suggestion.id
                    ? { ...item, suggested: suggestedValue, status: 'applied' }
                    : item
            )));
            showToast('Sugestão aplicada com sucesso!', 'success');
        } catch (error) {
            showToast((error as Error).message || 'Não foi possível aplicar a sugestão.', 'error');
            throw error;
        }
    };

    const handleDismissAiSuggestion = (suggestionId: string) => {
        setAiSuggestions((current) => current.map((suggestion) => (
            suggestion.id === suggestionId ? { ...suggestion, status: 'dismissed' } : suggestion
        )));
    };

    const maybeOpenSummaryModal = () => {
        const snapshotSummary = importedSnapshot?.summary || '';
        const hasSummary = snapshotSummary.trim().length > 0;
        const summaryLength = snapshotSummary.trim().length;
        const hasContext = Boolean(importedSnapshot?.jobTitle?.trim())
            || (importedSnapshot?.experiences || []).some((e) => e.jobTitle?.trim() || e.company?.trim());

        if (hasContext && (!hasSummary || summaryLength < 50)) {
            setSummaryEnhanceModal({
                isOpen: true,
                mode: hasSummary ? 'enhance' : 'generate',
                currentSummary: snapshotSummary,
            });
        } else {
            setImportedSnapshot(null);
        }
    };

    const handleDescriptionsEnhanced = (results: Array<{ id: string; description: string }>) => {
        commitResumeData((prev) => ({
            ...prev,
            experiences: prev.experiences.map((exp) => {
                const enhanced = results.find((r) => r.id === exp.id);
                return enhanced ? { ...exp, description: enhanced.description } : exp;
            }),
        }));
        setDescEnhanceModal(null);
        maybeOpenSummaryModal();
    };

    const handleDescriptionsSkipped = () => {
        if (descEnhanceModal) {
            const targetExperiences = descEnhanceModal.mode === 'enhance'
                ? descEnhanceModal.experiences.filter((experience) => experience.description?.trim())
                : descEnhanceModal.experiences.filter((experience) => (
                    !experience.description?.trim()
                    && (experience.jobTitle?.trim() || experience.company?.trim())
                ));

            addAiSuggestions(targetExperiences.map((experience) => ({
                id: createAiSuggestionId('import'),
                field: `experience_description:${experience.id}`,
                label: `Descrição - ${formatExperienceLabel(experience)}`,
                current: experience.description || '',
                suggested: '',
                reason: descEnhanceModal.mode === 'enhance'
                    ? 'A descrição pode ganhar uma versão mais objetiva e profissional.'
                    : 'Esta experiência ainda não tem descrição de atividades.',
                source: 'import',
                status: 'pending',
            })));
        }
        setDescEnhanceModal(null);
        maybeOpenSummaryModal();
    };

    const handleSummaryEnhanced = (newSummary: string) => {
        commitResumeData((prev) => ({ ...prev, summary: newSummary }));
        setSummaryEnhanceModal(null);
        setImportedSnapshot(null);
    };

    const handleSummarySkipped = () => {
        if (summaryEnhanceModal) {
            const hasContext = Boolean((importedSnapshot?.jobTitle || resumeData.personalInfo.jobTitle).trim())
                || (importedSnapshot?.experiences || resumeData.experiences).some((experience) => (
                    experience.jobTitle?.trim() || experience.company?.trim() || experience.description?.trim()
                ));

            if (hasContext) {
                addAiSuggestions([{
                    id: createAiSuggestionId('import'),
                    field: 'summary',
                    label: 'Resumo Profissional',
                    current: summaryEnhanceModal.currentSummary || '',
                    suggested: '',
                    reason: summaryEnhanceModal.mode === 'enhance'
                        ? 'O resumo pode ficar mais direto e alinhado ao perfil.'
                        : 'Um resumo profissional ajuda a apresentar melhor o currículo.',
                    source: 'import',
                    status: 'pending',
                }]);
            }
        }
        setSummaryEnhanceModal(null);
        setImportedSnapshot(null);
    };

    useEffect(() => {
        if (currentStep !== 7 || isDemoMode) return undefined;

        const reviewSnapshotKey = currentSnapshotKey;
        if (reviewedSnapshotKey === reviewSnapshotKey || fullReviewInFlightSnapshotRef.current === reviewSnapshotKey) {
            return undefined;
        }

        let cancelled = false;
        fullReviewInFlightSnapshotRef.current = reviewSnapshotKey;
        setFullReviewStatus('loading');
        setFullReviewError(null);
        setShowSuggestionsButton(true);

        reviewFullResume(resumeData)
            .then((result) => {
                if (cancelled) return;
                setAiProfile(result.profile);
                const suggestionsWithSnapshot = result.suggestions.map((suggestion) => ({
                    ...suggestion,
                    baseSnapshotKey: reviewSnapshotKey,
                    contextFingerprint: getAiSuggestionContextFingerprint(resumeData, suggestion),
                }));
                setAiSuggestions((current) => mergeAiSuggestions(current, suggestionsWithSnapshot));
                setReviewedSnapshotKey(reviewSnapshotKey);
                setFullReviewStatus('success');
                setShowSuggestionsButton(true);
                setShowSuggestionsModal(true);
            })
            .catch((error) => {
                console.error('[full-review]', error);
                if (cancelled) return;
                setFullReviewStatus('failed');
                setFullReviewError(getErrorDetail(error));
                showToast('Não foi possível revisar seu currículo agora. Você pode voltar para esta etapa e tentar novamente.', 'warning');
            })
            .finally(() => {
                if (cancelled) return;
                if (fullReviewInFlightSnapshotRef.current === reviewSnapshotKey) {
                    fullReviewInFlightSnapshotRef.current = null;
                }
            });

        return () => {
            cancelled = true;
            if (fullReviewInFlightSnapshotRef.current === reviewSnapshotKey) {
                fullReviewInFlightSnapshotRef.current = null;
            }
            setFullReviewStatus((status) => (status === 'loading' ? 'idle' : status));
        };
        // Intencional: capturamos resumeData/currentSnapshotKey ao entrar na etapa 7.
        // Incluir esses valores nas dependencias chamaria a IA a cada edicao dentro da etapa.
    }, [currentStep, reviewedSnapshotKey, isDemoMode]);

    const handleRequestDelete = (target: { id: string; type: 'experience' | 'education' | 'course' | 'language' }) => {
        setDeletionTarget(target);
    };

    const handleConfirmDelete = () => {
        if (!deletionTarget) return;
        const { type, id } = deletionTarget;

        const keyMap = {
            experience: 'experiences',
            education: 'education',
            course: 'courses',
            language: 'languages',
        } as const;

        const key = keyMap[type];

        setResumeData(prev => ({
            ...prev,
            [key]: prev[key].filter((item: any) => item.id !== id),
        }));

        setDeletionTarget(null);
    };

    useEffect(() => {
        if (currentPage > activePageCount) {
            setCurrentPage(activePageCount > 0 ? activePageCount : 1);
        }
    }, [activePageCount, currentPage]);

    useEffect(() => {
        if (isCanvaMainEngineEnabled || !REAL_PDF_PREVIEW_ENABLED) return;

        let cancelled = false;
        const timer = setTimeout(async () => {
            setIsRealPdfPreviewLoading(true);
            try {
                const result = await renderServerPdfPreview(resumeData);
                if (!cancelled) {
                    setRealPdfPreview(result);
                }
            } catch (error) {
                console.error('[PDF Preview] Falha no motor novo:', error);
                if (!cancelled) {
                    setRealPdfPreview(null);
                }
            } finally {
                if (!cancelled) setIsRealPdfPreviewLoading(false);
            }
        }, 900);

        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [isCanvaMainEngineEnabled, resumeData]);

    // --- CORREÇÃO CRÍTICA: RENDERIZAÇÃO DE MEDIÇÃO ---
    // Adicionamos uma 'key' baseada nos dados para forçar o React a recriar o componente
    // sempre que os dados mudarem (incluindo Drag & Drop). Isso garante que as alturas
    // medidas sejam sempre frescas e não baseadas em um estado anterior do DOM.
    useEffect(() => {
        if (measurementRootRef.current) {
            let paginationTimer: NodeJS.Timeout | undefined;
            const timer = setTimeout(() => {
                measurementRootRef.current.render(
                    <ResumePreview
                        // A CHAVE MESTRA: Força recriação do DOM de medição
                        key={JSON.stringify(resumeData)}
                        data={resumeData}
                        isDemoMode={isDemoMode}
                        isFirstPage={true}
                        isMeasurement={true}
                    />
                );
                paginationTimer = setTimeout(() => {
                    calculatePagination(resumeData);
                }, 250);
            }, 100); // Aumentado levemente para garantir que o Drag & Drop terminou
            return () => {
                clearTimeout(timer);
                if (paginationTimer) clearTimeout(paginationTimer);
            };
        }
    }, [resumeData, isDemoMode, calculatePagination]);

    useEffect(() => {
        if (!measurementContainerRef.current) return;

        let debounceTimer: NodeJS.Timeout;

        const handleResize = (entries: ResizeObserverEntry[]) => {
            clearTimeout(debounceTimer);
            debounceTimer = setTimeout(() => {
                calculatePagination(resumeData);
            }, 100);
        };

        const ro = new ResizeObserver(handleResize);
        ro.observe(measurementContainerRef.current);

        return () => {
            ro.disconnect();
            clearTimeout(debounceTimer);
        };
    }, [resumeData, calculatePagination]);

    useEffect(() => {
        if (isCanvaMainEngineEnabled || REAL_PDF_PREVIEW_ENABLED) return;

        const timers = [150, 450, 900, 1500].map(delay => (
            setTimeout(() => {
                calculatePagination(resumeData);
            }, delay)
        ));

        return () => {
            timers.forEach(timer => clearTimeout(timer));
        };
    }, [resumeData, calculatePagination, isCanvaMainEngineEnabled]);

    const scalePreview = useCallback(() => {
        const previewColumn = previewWrapperRef.current?.parentElement;
        const previewElement = previewRef.current?.getElement ? previewRef.current.getElement() : previewRef.current;

        if (!previewColumn || !previewElement) return;

        // Force A4 dimensions on the inner element to ensure layout is correct before scaling
        previewElement.style.width = `${A4_WIDTH_PX}px`;
        previewElement.style.minWidth = `${A4_WIDTH_PX}px`;
        previewElement.style.height = `${A4_HEIGHT_PX}px`;
        previewElement.style.minHeight = `${A4_HEIGHT_PX}px`;
        previewElement.style.transformOrigin = 'top left';

        const baseWidth = A4_WIDTH_PX;
        const baseHeight = A4_HEIGHT_PX;

        // Calculate available width
        let availableWidth = previewColumn.offsetWidth;

        // Mobile adjustment: Ensure we don't exceed screen width even if container says so
        if (window.innerWidth < 1024) {
            const screenPadding = 32; // 16px left + 16px right
            const maxMobileWidth = window.innerWidth - screenPadding;
            if (availableWidth > maxMobileWidth) {
                availableWidth = maxMobileWidth;
            }
        } else {
            // DESKTOP: Limitar altura máxima para caber na viewport
            const maxViewportHeight = window.innerHeight - 200; // 200px para header e margem
            const heightBasedScale = maxViewportHeight / baseHeight;
            const widthBasedScale = availableWidth / baseWidth;
            // Usar a MENOR escala para garantir que caiba tanto em largura quanto altura
            const scale = Math.min(widthBasedScale, heightBasedScale);

            previewElement.style.transform = `scale(${scale})`;

            if (previewWrapperRef.current) {
                previewWrapperRef.current.style.height = `${baseHeight * scale}px`;
                previewWrapperRef.current.style.width = `${baseWidth * scale}px`;
                previewWrapperRef.current.style.overflow = 'hidden';
            }
            return;
        }

        if (availableWidth <= 0) return;

        const scale = availableWidth / baseWidth;

        // Apply transform
        previewElement.style.transform = `scale(${scale})`;

        // Update wrapper height to match scaled height
        if (previewWrapperRef.current) {
            previewWrapperRef.current.style.height = `${baseHeight * scale}px`;
            // Also constraint the wrapper width to avoid horizontal scroll on the parent if needed
            previewWrapperRef.current.style.width = `${availableWidth}px`;
            previewWrapperRef.current.style.overflow = 'hidden';
        }
    }, [isDemoMode]);

    useEffect(() => {
        if (isCanvaMainEngineEnabled || REAL_PDF_PREVIEW_ENABLED) {
            setIsPreviewReady(true);
            return;
        }
        if (fontsLoaded) {
            scalePreview();
            window.addEventListener('resize', scalePreview);
            return () => window.removeEventListener('resize', scalePreview);
        }
    }, [scalePreview, paginatedData, fontsLoaded, isCanvaMainEngineEnabled]);

    // --- FUNÇÃO EXPORT TO PDF OTIMIZADA (COMPRESSÃO JPEG) ---
    const exportToPdf = useCallback(async (dataToExport: ResumeData, tokenOverride?: string | null, paymentIdOverride?: string | null, options: { forceLegacy?: boolean; forceCanva?: boolean } = {}) => {
        setIsPaymentProcessing(true);
        setGeneratingStatus('Preparando documento...');

        const canForceCanvaExport = options.forceCanva && isDevModeActive && isDevToolsAllowed;
        const shouldUseCanvaExport = !options.forceLegacy && (isCanvaMainEngineEnabled || canForceCanvaExport);

        if (shouldUseCanvaExport) {
            try {
                setGeneratingStatus('Montando PDF Canva...');
                const { documentModel } = await buildCanvaResumeDocument(dataToExport);
                setCanvaDocument(documentModel);
                setGeneratingStatus('Renderizando paginas A4...');
                const result = await exportCanvaResumeDocument(documentModel, 'image/jpeg');
                setCanvaExportDiagnostics(formatCanvaExportDiagnostics(result.diagnostics));
                setGeneratingStatus('Finalizando PDF...');
                await savePdfFromCanvaExport(result, getCanvaPdfFileName(dataToExport));
                triggerFeedback();
                trackResumeGenerated(dataToExport);
                setIsPaymentProcessing(false);
                setGeneratingStatus('');
                return;
            } catch (error) {
                console.error('[Canva Main] Erro ao gerar PDF:', error);
                const uiError = createCanvaUiError(
                    error,
                    'Não foi possível gerar o PDF agora. Tente novamente em instantes.',
                    import.meta.env.DEV || isCanvaDiagnosticsVisible
                );
                setCanvaExportDiagnostics(`Falha: ${uiError.detail}`);
                showToast(uiError.message, 'error');
                setIsPaymentProcessing(false);
                setGeneratingStatus('');
                return;
            }
        }

        if (NEW_PDF_ENGINE_ENABLED && !options.forceLegacy) {
            try {
                let effectiveToken = tokenOverride || paymentRenderToken;
                const effectivePaymentId = paymentIdOverride || paidPaymentId;
                if (!effectiveToken) {
                    if (!effectivePaymentId) throw new Error('Pagamento confirmado sem token de renderização.');
                    if (!paidExternalReference || !paidStatusSecret) throw new Error('Sessão de pagamento incompleta para renovar o token.');
                    const tokenResponse = await fetch('/api/get-payment-status', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            paymentId: effectivePaymentId,
                            externalReference: paidExternalReference,
                            statusSecret: paidStatusSecret
                        })
                    });
                    const tokenData = await tokenResponse.json();
                    if (!tokenResponse.ok || !tokenData.renderToken) {
                        throw new Error(tokenData.message || 'Não foi possível renovar o token do PDF.');
                    }
                    effectiveToken = tokenData.renderToken;
                    setPaymentRenderToken(effectiveToken);
                }
                setGeneratingStatus('Gerando PDF vetorial...');
                const result = await renderCleanServerPdf(dataToExport, effectiveToken as string);
                setRealPdfPreview(result);
                setGeneratingStatus('Finalizando PDF...');
                downloadPdfResult(result);
                const pdfWarning = describePdfWarnings(result);
                if (pdfWarning) showToast(pdfWarning, 'warning');
                setPaymentRenderToken(null);
                triggerFeedback();
                trackResumeGenerated(dataToExport);
                setIsPaymentProcessing(false);
                return;
            } catch (error) {
                console.error('Erro no novo motor PDF:', error);
                setPaymentRenderToken(null);
                showToast((error as Error).message || 'Não foi possível gerar o PDF pago.', 'error');
                setIsPaymentProcessing(false);
                setGeneratingStatus('');
                return;
            }
        }

        // Safari/iOS: Detecta para aplicar otimizações específicas
        const needsSafariOptimizations = isSafariLikeBrowser();

        // Garante que as fontes estão carregadas para evitar layout shift
        await waitForResumeFonts();

        const printArea = document.getElementById('print-area');
        if (!printArea) {
            console.error("Print area not found");
            setIsPaymentProcessing(false);
            return;
        }

        // Delay para garantir renderização do DOM (especialmente QR Codes e Imagens)
        // Safari/iOS precisa de mais tempo para estabilizar o layout
        try {
            setGeneratingStatus('Gerando imagens otimizadas...');
            const [{ jsPDF }, captures] = await Promise.all([
                import('jspdf'),
                captureLegacyResumePages(printArea)
            ]);
            const legacyCaptures = captures;

            if (legacyCaptures.length === 0) throw new Error("Nenhuma página encontrada.");

            // 1. Configuração do jsPDF com compressão ativada
            const pdf = new jsPDF({
                orientation: 'portrait',
                unit: 'mm',
                format: 'a4',
                compress: true // ATIVADO: Comprime a estrutura interna do PDF
            });

            const pdfWidth = A4_WIDTH_MM;
            const pdfHeight = A4_HEIGHT_MM;

            for (let i = 0; i < legacyCaptures.length; i++) {
                if (i > 0) pdf.addPage();
                pdf.addImage(legacyCaptures[i].dataUrl, legacyCaptures[i].format, 0, 0, pdfWidth, pdfHeight, undefined, 'FAST');
            }

            setGeneratingStatus('Finalizando PDF...');
            const fileName = `curriculo-${dataToExport.personalInfo.name.replace(/\s+/g, '-').toLowerCase() || 'profissional'}.pdf`;

            pdf.save(fileName);
            triggerFeedback();
            trackResumeGenerated(dataToExport);

        } catch (error) {
            console.error("Erro ao gerar PDF:", error);
            // Safari/iOS: Mensagem de erro mais específica e útil
            const errorMsg = needsSafariOptimizations
                ? "Erro ao gerar PDF no Safari. Tente fechar outras abas ou use o Chrome para melhor compatibilidade."
                : "Erro ao gerar PDF. Tente usar um computador se persistir.";
            showToast(errorMsg, "error");
        } finally {
            setIsPaymentProcessing(false);
            setGeneratingStatus('');
        }

    }, [triggerFeedback, paymentRenderToken, paidPaymentId, paidExternalReference, paidStatusSecret, isCanvaMainEngineEnabled, isDevModeActive, isDevToolsAllowed, isCanvaDiagnosticsVisible]);

    const exportToDocx = useCallback(async (dataToExport: ResumeData) => {
        setIsPaymentProcessing(true);
        setGeneratingStatus('Montando Word editavel...');

        try {
            const result = await downloadCanvaResumeDocx(dataToExport);
            setCanvaDocument(result.documentModel);
            setCanvaExportDiagnostics(`DOCX editável: ${result.pageCount} página(s) A4 com fundo Canva e textos editáveis.`);
            triggerFeedback();
            trackResumeGenerated(dataToExport);
        } catch (error) {
            console.error('[Canva DOCX] Erro ao gerar Word:', error);
            const uiError = createCanvaUiError(
                error,
                'Não foi possível gerar o Word agora. Tente novamente em instantes.',
                import.meta.env.DEV || isCanvaDiagnosticsVisible
            );
            setCanvaExportDiagnostics(`Falha DOCX: ${uiError.detail}`);
            showToast(uiError.message, 'error');
        } finally {
            setIsPaymentProcessing(false);
            setGeneratingStatus('');
        }
    }, [triggerFeedback, isCanvaDiagnosticsVisible]);

    const exportToPng = useCallback(async (dataToExport: ResumeData) => {
        setIsPaymentProcessing(true);
        setGeneratingStatus('Renderizando PNG...');

        try {
            const { documentModel } = await buildCanvaResumeDocument(dataToExport);
            setCanvaDocument(documentModel);
            const result = await exportCanvaResumeDocument(documentModel, 'image/png');
            setCanvaExportDiagnostics(formatCanvaExportDiagnostics(result.diagnostics));
            const baseName = getResumeDownloadBaseName(dataToExport);

            if (result.pages.length <= 1) {
                downloadBlobFile(new Blob([dataUrlToBytes(result.pages[0]?.dataUrl || '')], { type: 'image/png' }), `${baseName}.png`);
            } else {
                const { zipSync } = await import('fflate');
                const files = Object.fromEntries(result.pages.map((page, index) => [
                    `${baseName}-pagina-${index + 1}.png`,
                    dataUrlToBytes(page.dataUrl),
                ]));
                downloadBlobFile(new Blob([zipSync(files)], { type: 'application/zip' }), `${baseName}-png.zip`);
            }

            triggerFeedback();
            trackResumeGenerated(dataToExport);
        } catch (error) {
            console.error('[Canva PNG] Erro ao gerar PNG:', error);
            const uiError = createCanvaUiError(
                error,
                'Não foi possível gerar o PNG agora. Tente novamente em instantes.',
                import.meta.env.DEV || isCanvaDiagnosticsVisible
            );
            setCanvaExportDiagnostics(`Falha PNG: ${uiError.detail}`);
            showToast(uiError.message, 'error');
        } finally {
            setIsPaymentProcessing(false);
            setGeneratingStatus('');
        }
    }, [triggerFeedback, isCanvaDiagnosticsVisible]);

    useEffect(() => {
        const isLegacyExportTestHost = window.location.hostname === 'teste.velcurriculo.com.br'
            || window.location.hostname === 'localhost'
            || window.location.hostname === '127.0.0.1';

        if (!isLegacyExportTestHost) {
            delete window.__velLegacyExportForTest;
            return;
        }

        window.__velLegacyExportForTest = async kind => {
            await waitForResumeFonts();
            const printArea = document.getElementById('print-area');
            if (!printArea) throw new Error('Área de impressão legada não encontrada.');

            const captures = await captureLegacyResumePages(printArea);
            const pages = captures.map(capture => ({
                dataUrl: capture.dataUrl,
                format: capture.format,
            }));

            if (kind === 'pdf') {
                const { jsPDF } = await import('jspdf');
                const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
                captures.forEach((capture, index) => {
                    if (index > 0) pdf.addPage();
                    pdf.addImage(capture.dataUrl, capture.format, 0, 0, A4_WIDTH_MM, A4_HEIGHT_MM, undefined, 'FAST');
                });
                return {
                    filename: 'legacy-demo.pdf',
                    pages,
                    dataUrl: pdf.output('datauristring'),
                    summary: `${pages.length} página(s) legada(s) em PDF`,
                };
            }

            return {
                filename: 'legacy-demo-images',
                pages,
                summary: `${pages.length} página(s) legada(s) em imagem`,
            };
        };

        return () => {
            delete window.__velLegacyExportForTest;
        };
    }, [paginatedData]);

    useEffect(() => {
        if (!isCanvaMainEngineEnabled || !canvaDocument || !hasCanvaLabAccess) {
            delete window.__velCanvaMainExportForTest;
            return;
        }

        window.__velCanvaMainExportForTest = async kind => {
            if (kind === 'png') {
                const result = await exportCanvaResumeDocument(canvaDocument, 'image/png');
                return {
                    filename: 'canva-main-demo.png',
                    dataUrl: result.pages[0]?.dataUrl || '',
                    pages: result.pages,
                    diagnostics: result.diagnostics,
                    summary: formatCanvaExportDiagnostics(result.diagnostics),
                };
            }

            const result = await exportCanvaResumeDocument(canvaDocument, 'image/jpeg');
            const dataUrl = await createPdfDataUrlFromCanvaExport(result);
            return {
                filename: 'canva-main-demo.pdf',
                dataUrl,
                pages: result.pages,
                diagnostics: result.diagnostics,
                summary: formatCanvaExportDiagnostics(result.diagnostics),
            };
        };

        return () => {
            delete window.__velCanvaMainExportForTest;
        };
    }, [isCanvaMainEngineEnabled, canvaDocument, hasCanvaLabAccess]);

    // --- FUNÇÃO DE VALIDAÇÃO DE CUPOM ---
    const handleValidateCoupon = async (codeToValidate: string): Promise<boolean> => {
        const cleanCode = codeToValidate.trim().toUpperCase();
        if (!cleanCode) {
            setCouponError('Digite um código de cupom');
            return false;
        }

        setIsValidatingCoupon(true);
        setCouponError('');

        try {
            // Validacao e calculo do cupom acontecem no backend Vercel/Supabase.
            const response = await fetch('/api/coupons/validate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    code: cleanCode,
                    email: resumeData.personalInfo.email?.toLowerCase().trim()
                })
            });
            const validation = await response.json();
            const couponData = validation.coupon;
            const apiDiscount = parseFloat(Number(validation.discount || 0).toFixed(2));

            if (!response.ok || !validation.valid) {
                setCouponError('Cupom não encontrado');
                setAppliedCoupon(null);
                return false;
            }

            // Validation and discount calculation happen on the Vercel/Supabase API.

            // Verifica se está ativo
            if (!couponData.isActive) {
                setCouponError('Este cupom não está mais ativo');
                setAppliedCoupon(null);
                return false;
            }

            // Verifica limite de usos total
            if (couponData.usageCount >= couponData.maxUses) {
                setCouponError('Este cupom atingiu o limite de usos');
                setAppliedCoupon(null);
                return false;
            }

            // Verifica se o email já atingiu o limite de usos por usuário
            const userEmail = resumeData.personalInfo.email?.toLowerCase().trim();
            const maxUsesPerUser = couponData.maxUsesPerUser || 1; // Default: 1 uso por usuário

            if (userEmail && couponData.usedBy && Array.isArray(couponData.usedBy)) {
                // Conta quantas vezes este email aparece no array usedBy
                const userUsageCount = couponData.usedBy.filter((email: string) => email === userEmail).length;

                if (userUsageCount >= maxUsesPerUser) {
                    if (maxUsesPerUser === 1) {
                        setCouponError('Você já utilizou este cupom');
                    } else {
                        setCouponError(`Você já utilizou este cupom ${userUsageCount} vez(es). Limite: ${maxUsesPerUser}`);
                    }
                    setAppliedCoupon(null);
                    return false;
                }
            }

            // Cupom válido - calcula o desconto
            const basePrice = 5.00;
            let discountAmount = 0;

            if (couponData.type === 'fixed') {
                discountAmount = Math.min(couponData.value, basePrice - 0.01); // Mínimo 1 centavo
            } else if (couponData.type === 'percentage') {
                discountAmount = basePrice * (couponData.value / 100);
                discountAmount = Math.min(discountAmount, basePrice - 0.01);
            }

            const finalDiscount = apiDiscount || parseFloat(discountAmount.toFixed(2));

            setAppliedCoupon({
                code: cleanCode,
                type: couponData.type,
                value: couponData.value,
                discount: finalDiscount
            });

            showToast(`Cupom aplicado! Desconto de R$ ${finalDiscount.toFixed(2)}`, 'success');
            return true;

        } catch (error) {
            console.error('Erro ao validar cupom:', error);
            setCouponError('Erro ao validar cupom. Tente novamente.');
            setAppliedCoupon(null);
            return false;
        } finally {
            setIsValidatingCoupon(false);
        }
    };

    // --- FUNÇÃO PARA REMOVER CUPOM APLICADO ---
    const handleRemoveCoupon = () => {
        setAppliedCoupon(null);
        setCouponCode('');
        setCouponError('');
    };

    const handlePaymentRequest = async (targetResume: ResumeData = resumeData, product: PaymentProduct = 'pdf', downloadFormat: PaidDownloadFormat = 'pdf') => {
        // --- VALIDAÇÃO DE CAMPOS CRÍTICOS ---
        const { name, email } = targetResume.personalInfo;
        if (!name?.trim()) {
            showToast("Preencha seu nome antes de finalizar", "warning");
            return;
        }
        if (!email?.trim() || !email.includes('@')) {
            showToast("Preencha um email válido antes de finalizar", "warning");
            return;
        }
        // --- FIM DA VALIDAÇÃO ---

        const targetSnapshotKey = resumeSnapshotKey(targetResume);

        if (paidSnapshotKey && paidSnapshotKey === targetSnapshotKey) {
            if (downloadFormat === 'docx') {
                exportToDocx(targetResume);
            } else {
                exportToPdf(targetResume);
            }
            return;
        }

        if (hasPaidInSession || paidSnapshotKey) {
            showToast('Você editou o currículo depois do Pix. Gere um novo pagamento para baixar esta versão sem marca.', 'warning');
            setHasPaidInSession(false);
            setPaymentRenderToken(null);
            setPaidPaymentId(null);
            setPaidExternalReference(null);
            setPaidStatusSecret(null);
            setPaidSnapshotKey(null);
        }

        setPendingPaymentSnapshotKey(targetSnapshotKey);
        setPendingPaymentResume(targetResume);
        setPendingPaymentDownloadFormat(downloadFormat);
        setIsPaymentProcessing(true);

        // Calcula o preço final com base no cupom aplicado
        const basePrice = 5.00;
        const discountAmount = appliedCoupon?.discount || 0;
        const currentAmount = Math.max(0.01, basePrice - discountAmount) + (product === 'pdf_plus_site' ? 10 : 0);
        setPaymentAmount(currentAmount);

        if (isPixTestMode) {
            setTimeout(() => {
                setPixPaymentData({
                    qrCodeUrl: 'https://files.catbox.moe/5n52e5.png',
                    copyPasteCode: '00020126360014br.gov.bcb.pix0114+55119999999995204000053039865802BR5913Test_User_Name6009SAO_PAULO62070503***6304E2A4',
                    paymentId: `pi_test_${Date.now()}`,
                    externalReference: `test_${Date.now()}`,
                    statusSecret: 'test-mode',
                    resumeSnapshotKey: targetSnapshotKey,
                    product,
                    downloadFormat,
                });
                setIsPixModalOpen(true);
                setIsPaymentProcessing(false);
            }, 1000);
            return;
        }

        try {
            const backendUrl = '/api/create-pix-payment';

            // Envia o cupom aplicado para o backend validar novamente
            const payload = {
                coupon: appliedCoupon?.code || null,
                email: targetResume.personalInfo.email,
                firstName: targetResume.personalInfo.name.split(' ')[0],
                lastName: targetResume.personalInfo.name.split(' ').slice(1).join(' '),
                resume: targetResume,
                product
            };

            const response = await fetch(backendUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            const data = await response.json();
            if (!response.ok || !data.paymentId) {
                throw new Error(data.message || 'Falha ao iniciar o pagamento Pix.');
            }

            // Atualiza o valor real retornado pelo backend
            if (data.amount) {
                setPaymentAmount(data.amount);
            }

            setPixPaymentData({ ...data, resumeSnapshotKey: targetSnapshotKey, downloadFormat });
            setIsPixModalOpen(true);
        } catch (error) {
            console.error("Erro ao solicitar pagamento Pix:", error);
            alert((error as Error).message);
        } finally {
            setIsPaymentProcessing(false);
        }
    };

    const handlePreviewConversionPayment = () => {
        setIsPreviewConversionSheetOpen(false);
        handlePaymentRequest(resumeData, 'pdf');
    };

    const handlePaymentSuccess = (renderToken?: string | null, setupToken?: string | null) => {
        const resolvedRenderToken = renderToken || pixPaymentData?.renderToken || null;
        const resolvedSetupToken = setupToken || pixPaymentData?.profileSetupToken || null;
        const resolvedPaymentId = pixPaymentData?.paymentId || null;
        const paidResume = pendingPaymentResume || resumeData;
        const resolvedSnapshotKey = pixPaymentData?.resumeSnapshotKey || pendingPaymentSnapshotKey || resumeSnapshotKey(paidResume);
        setIsPixModalOpen(false);
        setPixPaymentData(null);
        setHasPaidInSession(true);
        setPaymentRenderToken(resolvedRenderToken);
        setPaidPaymentId(resolvedPaymentId);
        setPaidExternalReference(pixPaymentData?.externalReference || null);
        setPaidStatusSecret(pixPaymentData?.statusSecret || null);
        setPaidSnapshotKey(resolvedSnapshotKey);
        setPendingPaymentSnapshotKey(null);
        setPendingPaymentResume(null);
        const requestedDownloadFormat = pixPaymentData?.downloadFormat || pendingPaymentDownloadFormat;
        setPendingPaymentDownloadFormat('pdf');

        if (resolvedSnapshotKey !== currentSnapshotKey) {
            showToast('Pagamento confirmado para a versão do currículo enviada no Pix. Edições feitas depois continuam protegidas.', 'warning');
        }

        const newSavedResume: SavedResume = {
            ...paidResume,
            savedAt: new Date().toISOString()
        };

        setSavedResumes(prevResumes => {
            const updatedResumes = editingResumeId
                ? prevResumes.map(r => r.savedAt === editingResumeId ? newSavedResume : r)
                : [...prevResumes, newSavedResume];

            try {
                localStorage.setItem('savedResumes', JSON.stringify(updatedResumes));
            } catch (error) {
                console.error("Failed to save resumes to localStorage:", error);
            }
            return updatedResumes;
        });

        setEditingResumeId(null);

        try {
            localStorage.removeItem('inProgressResume');
        } catch (error) {
            console.error("Failed to remove in-progress resume from localStorage:", error);
        }

        setTimeout(() => {
            if (requestedDownloadFormat === 'docx') {
                exportToDocx(paidResume);
            } else {
                exportToPdf(paidResume, resolvedRenderToken, resolvedPaymentId);
            }
            if (resolvedSetupToken) {
                showToast('Seu site currículo foi liberado. Crie seu PIN no Meu Perfil para publicar.', 'success');
                storeProfileSetupContext({
                    email: paidResume.personalInfo.email,
                    setupToken: resolvedSetupToken
                });
                window.location.hash = '/perfil';
            }
        }, 300);
    };

    const handleSavedResumePaidDownload = (savedResume: ResumeData) => {
        setIsMyResumesModalOpen(false);

        if (paidSnapshotKey && paidSnapshotKey === resumeSnapshotKey(savedResume)) {
            exportToPdf(savedResume);
            return;
        }

        setResumeData(savedResume);
        setIsDemoMode(false);
        setHasPaidInSession(false);
        setPaymentRenderToken(null);
        setPaidPaymentId(null);
        setPaidExternalReference(null);
        setPaidStatusSecret(null);
        setPaidSnapshotKey(null);
        setPendingPaymentSnapshotKey(null);
        setPendingPaymentResume(null);
        setPendingPaymentDownloadFormat('pdf');
        resetAiReviewState();
        setTimeout(() => {
            handlePaymentRequest(savedResume);
        }, 0);
    };

    const handleSavedResumeWordDownload = (savedResume: ResumeData) => {
        setIsMyResumesModalOpen(false);

        if (paidSnapshotKey && paidSnapshotKey === resumeSnapshotKey(savedResume)) {
            exportToDocx(savedResume);
            return;
        }

        setResumeData(savedResume);
        setIsDemoMode(false);
        setHasPaidInSession(false);
        setPaymentRenderToken(null);
        setPaidPaymentId(null);
        setPaidExternalReference(null);
        setPaidStatusSecret(null);
        setPaidSnapshotKey(null);
        setPendingPaymentSnapshotKey(null);
        setPendingPaymentResume(null);
        setPendingPaymentDownloadFormat('docx');
        resetAiReviewState();
        setTimeout(() => {
            handlePaymentRequest(savedResume, 'pdf', 'docx');
        }, 0);
    };

    const handleEditResume = async (savedAt: string) => {
        const resumeToEdit = savedResumes.find(r => r.savedAt === savedAt);
        if (resumeToEdit) {
            // CORREÇÃO MOBILE: Esconde preview durante recalculo para evitar "flash" de corte
            setIsPreviewReady(false);
            isScaleCalculatedRef.current = false;

            setResumeData(resumeToEdit);
            setIsDemoMode(false);
            setIsMyResumesModalOpen(false);
            setEditingResumeId(savedAt);
            setHasPaidInSession(false);
            setPaymentRenderToken(null);
            setPaidPaymentId(null);
            setPaidExternalReference(null);
            setPaidStatusSecret(null);
            setPaidSnapshotKey(null);
            setPendingPaymentSnapshotKey(null);
            setPendingPaymentResume(null);
            setPendingPaymentDownloadFormat('pdf');
            setContentScale(1); // Reseta a escala ao editar
            resetAiReviewState();

            // CORREÇÃO MOBILE: Força recálculo de proporção após carregar dados
            await performTemplateRefresh(resumeToEdit.style?.template);
        }
    };

    const handleDeleteSavedResume = (savedAt: string) => {
        const updatedResumes = savedResumes.filter(r => r.savedAt !== savedAt);
        setSavedResumes(updatedResumes);
        try {
            localStorage.setItem('savedResumes', JSON.stringify(updatedResumes));
        } catch (error) {
            console.error("Failed to update saved resumes in localStorage:", error);
        }
    };

    const handleExportJson = async () => {
        const json = JSON.stringify(resumeData, null, 2);
        try {
            await navigator.clipboard.writeText(json);
            alert("JSON do currículo copiado para a área de transferência!");
        } catch {
            // Fallback para Safari e navegadores antigos
            const textArea = document.createElement('textarea');
            textArea.value = json;
            textArea.style.position = 'fixed';
            textArea.style.left = '-9999px';
            textArea.style.top = '0';
            document.body.appendChild(textArea);
            textArea.focus();
            textArea.select();
            const success = document.execCommand('copy');
            document.body.removeChild(textArea);
            if (success) {
                alert("JSON do currículo copiado para a área de transferência!");
            } else {
                alert("Erro ao copiar JSON. Tente selecionar manualmente.");
            }
        }
    };

    const handleFillDemoData = () => {
        const deepCopy = JSON.parse(JSON.stringify(DEMO_DATA));
        setResumeData(deepCopy);
        setIsDemoMode(false);
        setHasPaidInSession(false);
        setPaymentRenderToken(null);
        setPaidPaymentId(null);
        setPaidExternalReference(null);
        setPaidStatusSecret(null);
        setPaidSnapshotKey(null);
        setPendingPaymentSnapshotKey(null);
        setPendingPaymentResume(null);
        setEditingResumeId(null);
        setContentScale(1); // Reseta a escala
        resetAiReviewState();
        showToast("Dados de DEMO preenchidos com sucesso!", "success");
    };

    const runDevAction = async (kind: DevActionKind, action: () => void | Promise<void>) => {
        if (devActionLoading) return;
        setDevActionLoading(kind);
        try {
            await action();
        } finally {
            setDevActionLoading(null);
        }
    };

    const handleDevExportJson = () => runDevAction('json', handleExportJson);
    const handleDevFillDemoData = () => runDevAction('demo', async () => {
        handleFillDemoData();
        await new Promise(resolve => window.setTimeout(resolve, 250));
    });
    const handleDevDownloadPdf = () => runDevAction('pdf', () => exportToPdf(resumeData, null, null, { forceCanva: true }));
    const handleDevDownloadDocx = () => runDevAction('docx', () => exportToDocx(resumeData));
    const handleDevDownloadPng = () => runDevAction('png', () => exportToPng(resumeData));

    const handleFooterLogoClick = () => {
        if (!isDevToolsAllowed) return;
        if (isDevModeActive) return;
        setDevClickCount(previousCount => {
            const nextCount = previousCount + 1;
            if (nextCount >= 5) {
                setShowDevModal(true);
                return 0;
            }
            return nextCount;
        });
    };

    const handleDevLogin = () => {
        if (devPassword === '2707') {
            setIsDevModeActive(true);
            setShowDevModal(false);
            setDevPassword('');
            alert("Modo Desenvolvedor Ativado!");
        } else {
            alert("Senha incorreta.");
            setDevPassword('');
        }
    };

    useEffect(() => {
        const rootElement = document.getElementById('root') || document.body;
        const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
        let mutationObserver: MutationObserver | null = null;
        let intersectionObserver: IntersectionObserver | null = null;
        let revealPoll: number | undefined;
        let frame: number | undefined;
        const requestFrame = (callback: FrameRequestCallback) => (
            typeof window.requestAnimationFrame === 'function'
                ? window.requestAnimationFrame(callback)
                : window.setTimeout(() => callback(Date.now()), 16)
        );
        const cancelFrame = (handle: number) => {
            if (typeof window.cancelAnimationFrame === 'function') {
                window.cancelAnimationFrame(handle);
                return;
            }
            window.clearTimeout(handle);
        };

        const revealAll = () => {
            document.querySelectorAll<HTMLElement>('.scroll-reveal').forEach(element => {
                element.classList.add('revealed');
            });
        };

        const revealElement = (element: HTMLElement) => {
            element.classList.add('revealed');
            intersectionObserver?.unobserve(element);
        };

        const revealVisibleElements = () => {
            frame = undefined;

            if (reducedMotionQuery.matches) {
                revealAll();
                if (revealPoll) {
                    window.clearInterval(revealPoll);
                    revealPoll = undefined;
                }
                return;
            }

            const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
            const revealLine = viewportHeight * 0.88;
            const upperGuard = viewportHeight * 0.04;

            document.querySelectorAll<HTMLElement>('.scroll-reveal:not(.revealed)').forEach(element => {
                const rect = element.getBoundingClientRect();
                if (rect.top <= revealLine && rect.bottom >= upperGuard) {
                    revealElement(element);
                } else {
                    intersectionObserver?.observe(element);
                }
            });

            if (!document.querySelector('.scroll-reveal:not(.revealed)') && revealPoll) {
                window.clearInterval(revealPoll);
                revealPoll = undefined;
            }
        };

        const scheduleReveal = () => {
            if (frame) cancelFrame(frame);
            frame = requestFrame(revealVisibleElements);
        };

        scheduleReveal();

        if (typeof IntersectionObserver === 'function') {
            intersectionObserver = new IntersectionObserver(entries => {
                entries.forEach(entry => {
                    if (entry.isIntersecting || entry.intersectionRatio > 0) {
                        revealElement(entry.target as HTMLElement);
                    }
                });
            }, {
                root: null,
                rootMargin: '0px 0px -12% 0px',
                threshold: 0.12,
            });
        }

        scheduleReveal();

        revealPoll = window.setInterval(scheduleReveal, 300);

        mutationObserver = new MutationObserver(scheduleReveal);
        mutationObserver.observe(rootElement, { childList: true, subtree: true });

        window.addEventListener('scroll', scheduleReveal, { passive: true });
        window.addEventListener('resize', scheduleReveal);
        window.visualViewport?.addEventListener('scroll', scheduleReveal);
        window.visualViewport?.addEventListener('resize', scheduleReveal);
        reducedMotionQuery.addEventListener?.('change', scheduleReveal);
        reducedMotionQuery.addListener?.(scheduleReveal);

        return () => {
            if (revealPoll) window.clearInterval(revealPoll);
            if (frame) cancelFrame(frame);
            intersectionObserver?.disconnect();
            mutationObserver?.disconnect();
            window.removeEventListener('scroll', scheduleReveal);
            window.removeEventListener('resize', scheduleReveal);
            window.visualViewport?.removeEventListener('scroll', scheduleReveal);
            window.visualViewport?.removeEventListener('resize', scheduleReveal);
            reducedMotionQuery.removeEventListener?.('change', scheduleReveal);
            reducedMotionQuery.removeListener?.(scheduleReveal);
        };
    }, []);

    useEffect(() => {
        if (!isNavExperiment) {
            setIsFormPreviewInViewport(false);
            return undefined;
        }

        let frame = 0;

        const measureFormPreviewVisibility = () => {
            if (frame) window.cancelAnimationFrame(frame);

            frame = window.requestAnimationFrame(() => {
                frame = 0;

                const scrollY = window.scrollY || window.pageYOffset || 0;
                // Guard: Se o usuário estiver no topo da página (área de introdução), a barra não deve aparecer.
                if (scrollY < 500) {
                    setIsFormPreviewInViewport(false);
                    return;
                }

                const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
                const centerBandTop = viewportHeight * 0.16;
                const centerBandBottom = viewportHeight * 0.88;
                const targets = [
                    document.getElementById('form-layout'),
                    document.getElementById('form-wizard'),
                    document.getElementById('resume-preview'),
                ].filter(Boolean) as HTMLElement[];

                const isVisible = targets.some((target) => {
                    const rect = target.getBoundingClientRect();
                    return rect.bottom >= centerBandTop && rect.top <= centerBandBottom;
                });

                setIsFormPreviewInViewport(isVisible);
            });
        };

        measureFormPreviewVisibility();
        window.addEventListener('scroll', measureFormPreviewVisibility, { passive: true });
        window.addEventListener('resize', measureFormPreviewVisibility);
        window.visualViewport?.addEventListener('scroll', measureFormPreviewVisibility);
        window.visualViewport?.addEventListener('resize', measureFormPreviewVisibility);

        return () => {
            if (frame) window.cancelAnimationFrame(frame);
            window.removeEventListener('scroll', measureFormPreviewVisibility);
            window.removeEventListener('resize', measureFormPreviewVisibility);
            window.visualViewport?.removeEventListener('scroll', measureFormPreviewVisibility);
            window.visualViewport?.removeEventListener('resize', measureFormPreviewVisibility);
        };
    }, [isNavExperiment, isLoading, isProfileRoute]);

    // Atualização dinâmica da cor de fundo do body e html baseado na proximidade do rodapé e modais ativos (Safari iOS)
    useEffect(() => {
        if (!isFinished || isPaidForCurrentResume) return undefined;
        const timer = window.setTimeout(() => {
            requestPreviewConversionSheet();
        }, 2000);
        return () => window.clearTimeout(timer);
    }, [isFinished, isPaidForCurrentResume, requestPreviewConversionSheet]);

    useEffect(() => {
        const previewElement = previewWrapperRef.current;
        if (!previewElement || isPaidForCurrentResume) return undefined;

        const isMobileLike = window.matchMedia('(max-width: 767px), (pointer: coarse)').matches;
        if (!isMobileLike) return undefined;

        let timer: number | undefined;
        const observer = new IntersectionObserver(([entry]) => {
            if (timer) {
                window.clearTimeout(timer);
                timer = undefined;
            }

            if (entry?.isIntersecting && entry.intersectionRatio >= 0.45) {
                timer = window.setTimeout(() => {
                    requestPreviewConversionSheet();
                }, 8000);
            }
        }, { threshold: [0, 0.45, 0.75] });

        observer.observe(previewElement);
        return () => {
            if (timer) window.clearTimeout(timer);
            observer.disconnect();
        };
    }, [
        activeRenderEngine,
        currentPage,
        isPaidForCurrentResume,
        isPreviewReady,
        requestPreviewConversionSheet,
    ]);

    useEffect(() => {
        const handleVisibilityChange = () => {
            if (document.visibilityState === 'hidden') {
                previewHiddenAtRef.current = Date.now();
                return;
            }

            const hiddenAt = previewHiddenAtRef.current;
            previewHiddenAtRef.current = null;
            if (!hiddenAt || Date.now() - hiddenAt < PREVIEW_CONVERSION_RETURN_MIN_MS) return;
            if (!isFinished && !isPreviewWrapperVisible()) return;
            handlePreviewCaptureIntent();
        };

        const handlePrintIntent = () => {
            handlePreviewCaptureIntent();
        };

        const handleShortcutIntent = (event: KeyboardEvent) => {
            const key = event.key.toLowerCase();
            const isPrintShortcut = (event.ctrlKey || event.metaKey) && key === 'p';
            const isCaptureShortcut = event.key === 'PrintScreen'
                || (event.metaKey && event.shiftKey && (key === '3' || key === '4' || key === '5'))
                || (event.metaKey && event.shiftKey && key === 's');
            if (!isPrintShortcut && !isCaptureShortcut) return;

            window.setTimeout(() => {
                handlePreviewCaptureIntent();
            }, isPrintShortcut ? 900 : 300);
        };

        document.addEventListener('visibilitychange', handleVisibilityChange);
        window.addEventListener('beforeprint', handlePrintIntent);
        window.addEventListener('afterprint', handlePrintIntent);
        window.addEventListener('keydown', handleShortcutIntent);
        window.addEventListener('keyup', handleShortcutIntent);

        return () => {
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            window.removeEventListener('beforeprint', handlePrintIntent);
            window.removeEventListener('afterprint', handlePrintIntent);
            window.removeEventListener('keydown', handleShortcutIntent);
            window.removeEventListener('keyup', handleShortcutIntent);
        };
    }, [handlePreviewCaptureIntent, isFinished, isPreviewWrapperVisible]);

    useEffect(() => {
        return () => {
            if (previewCaptureShieldTimerRef.current) {
                window.clearTimeout(previewCaptureShieldTimerRef.current);
            }
        };
    }, []);

    // Scroll lock para modais inline do App.tsx (Safari iOS)
    useModalScrollLock(showDevModal, true);
    useModalScrollLock(!!deletionTarget, true);

    useEffect(() => {
        let frame = 0;
        let themeSyncTimer: number | undefined;
        const defaultLightTheme = '#ffffff';
        const defaultDarkTheme = '#111827';

        const applyChromeColor = (color: string) => {
            const metaThemeColor = document.querySelector('meta[name="theme-color"]');
            const rootElement = document.getElementById('root');
            const shellElement = document.querySelector('.app-safe-shell') as HTMLElement | null;

            document.documentElement.style.setProperty('--app-chrome-bg', color);
            document.body.style.setProperty('background-color', color, 'important');
            document.documentElement.style.setProperty('background-color', color, 'important');
            rootElement?.style.setProperty('background-color', color, 'important');
            shellElement?.style.setProperty('background-color', color, 'important');

            if (metaThemeColor && metaThemeColor.getAttribute('content') !== color) {
                metaThemeColor.setAttribute('content', color);
            }
        };

        const getHeaderChromeTheme = () => (
            getComputedStyle(document.documentElement)
                .getPropertyValue('--vel-header-chrome-theme')
                .trim() || defaultLightTheme
        );

        const getDominantPageTheme = () => {
            const sections = Array.from(document.querySelectorAll<HTMLElement>('[data-page-theme]'));
            const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 1;
            const viewportWidth = window.innerWidth || document.documentElement.clientWidth || 1;
            const topProbeY = Math.min(160, viewportHeight * 0.22);
            const centerProbeY = viewportHeight * 0.58;
            const footerSection = document.querySelector<HTMLElement>('footer[data-page-theme]');
            let topSection: HTMLElement | null = null;
            let bestSection: HTMLElement | null = null;
            let bestScore = 0;

            if (footerSection) {
                const footerRect = footerSection.getBoundingClientRect();
                const maxScroll = Math.max(0, document.documentElement.scrollHeight - viewportHeight);
                const isAtPageEnd = window.scrollY >= maxScroll - 2;
                if ((footerRect.top <= topProbeY && footerRect.bottom > topProbeY) || isAtPageEnd) {
                    const explicitColor = footerSection.dataset.themeColor;
                    if (explicitColor) return explicitColor;
                    return footerSection.dataset.pageTheme === 'dark' ? defaultDarkTheme : defaultLightTheme;
                }
            }

            sections.forEach(section => {
                const rect = section.getBoundingClientRect();
                const visibleHeight = Math.max(0, Math.min(rect.bottom, viewportHeight) - Math.max(rect.top, 0));
                const visibleWidth = Math.max(0, Math.min(rect.right, viewportWidth) - Math.max(rect.left, 0));
                if (!visibleHeight || !visibleWidth) return;

                let score = visibleHeight * visibleWidth;
                if (!topSection && rect.top <= topProbeY && rect.bottom >= topProbeY) topSection = section;
                if (rect.top <= centerProbeY && rect.bottom >= centerProbeY) score *= 1.45;

                if (score > bestScore) {
                    bestScore = score;
                    bestSection = section;
                }
            });

            const selectedSection = (topSection || bestSection) as HTMLElement | null;
            if (selectedSection) {
                const explicitColor = selectedSection.dataset.themeColor;
                if (explicitColor) return explicitColor;
                return selectedSection.dataset.pageTheme === 'dark' ? defaultDarkTheme : defaultLightTheme;
            }

            return document.documentElement.classList.contains('vel-header-chrome-active')
                ? getHeaderChromeTheme()
                : defaultLightTheme;
        };

        const updateBodyBackground = () => {
            if (frame) window.cancelAnimationFrame(frame);
            frame = window.requestAnimationFrame(() => {
                if (isProfileRoute) {
                    applyChromeColor('#ffffff');
                    return;
                }

                applyChromeColor(getDominantPageTheme());
            });
        };

        window.addEventListener('scroll', updateBodyBackground, { passive: true });
        document.addEventListener('scroll', updateBodyBackground, { passive: true });
        window.addEventListener('scrollend', updateBodyBackground);
        document.addEventListener('scrollend', updateBodyBackground);
        window.addEventListener('resize', updateBodyBackground);
        window.addEventListener('hashchange', updateBodyBackground);
        window.addEventListener('vel-header-chrome-change', updateBodyBackground);
        window.visualViewport?.addEventListener('scroll', updateBodyBackground);
        window.visualViewport?.addEventListener('resize', updateBodyBackground);

        updateBodyBackground();
        themeSyncTimer = window.setInterval(updateBodyBackground, 300);

        return () => {
            if (themeSyncTimer) window.clearInterval(themeSyncTimer);
            if (frame) window.cancelAnimationFrame(frame);
            window.removeEventListener('scroll', updateBodyBackground);
            document.removeEventListener('scroll', updateBodyBackground);
            window.removeEventListener('scrollend', updateBodyBackground);
            document.removeEventListener('scrollend', updateBodyBackground);
            window.removeEventListener('resize', updateBodyBackground);
            window.removeEventListener('hashchange', updateBodyBackground);
            window.removeEventListener('vel-header-chrome-change', updateBodyBackground);
            window.visualViewport?.removeEventListener('scroll', updateBodyBackground);
            window.visualViewport?.removeEventListener('resize', updateBodyBackground);
            document.documentElement.style.removeProperty('--app-chrome-bg');
            document.body.style.removeProperty('background-color');
            document.documentElement.style.removeProperty('background-color');
            document.getElementById('root')?.style.removeProperty('background-color');
            (document.querySelector('.app-safe-shell') as HTMLElement | null)?.style.removeProperty('background-color');

            const metaThemeColor = document.querySelector('meta[name="theme-color"]');
            if (metaThemeColor) {
                metaThemeColor.setAttribute('content', '#1e40af');
            }
        };
    }, [isProfileRoute]);

    const isInitialModalOpen = isImportModalOpen || isContinueModalOpen;
    const shouldUseAgendaWizardNav = isNavExperiment
        ? !isLoading
            && !isInitialModalOpen
            && !isProfileRoute
            && isFormPreviewInViewport
        : iosSafariBrowserLab.isActive && iosSafariBrowserLab.mode === 'wizard-runway';
    const showCanvaLabShortcut = hasCanvaLabAccess && !isNavExperiment;

    return (
        // CORREÇÃO: Usando 'clip' em vez de 'hidden' para não quebrar position: sticky
        <div className="app-safe-shell" style={{ overflowX: 'clip', width: '100%' }}>
            <div className="app-safe-bleed-bg" aria-hidden="true" />
            <IosSafariBrowserLabPanel
                isActive={iosSafariBrowserLab.isActive && (!isNavExperiment || isNavDebugVisible)}
                mode={iosSafariBrowserLab.mode}
                measurements={iosSafariBrowserLab.measurements}
                onModeChange={iosSafariBrowserLab.setMode}
            />
            <NavExperimentDebugPanel
                visible={isNavDebugVisible}
                navVisible={shouldUseAgendaWizardNav}
                modalOpen={isInitialModalOpen}
                isLoading={isLoading}
                isDemoMode={isDemoMode}
                currentStep={currentStep}
                isFinished={isFinished}
            />
            {/* LOADING OVERLAY - ATUALIZADO: h-screen -> h-[100dvh] para iPhone */}
            {isLoading && (
                <div className="app-vv-fixed app-safe-loading z-[200] bg-white flex items-center justify-center">
                    <div className="flex flex-col items-center justify-center m-auto animate-fade-in-scale px-4">
                        <img
                            src="/logo-azul.png"
                            alt="Vel Currículo"
                            className="w-48 md:w-56 mx-auto mb-2 object-contain"
                        />
                        <p className="text-gray-500 font-medium text-sm md:text-base text-center leading-relaxed">
                            Feito para quem precisa de <br /> resultados
                        </p>
                    </div>
                    <div className="absolute app-safe-loading-spinner left-0 right-0 flex flex-col items-center">
                        <svg className="animate-spin h-8 w-8 text-blue-600 mb-3" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                        <p className="text-gray-400 text-xs font-medium">Carregando editor...</p>
                    </div>
                </div>
            )}

            {/* MODAL DEV */}
            {showDevModal && isDevToolsAllowed && (
                <StableModalOverlay
                    enabled={true}
                    className="z-[9999] bg-black/70 backdrop-blur-sm"
                >
                    <div className="bg-white p-6 rounded-xl shadow-2xl w-full max-w-xs m-auto nav-experiment-modal-panel" data-modal-scroll-allowed>
                        <h3 className="text-lg font-bold text-gray-800 mb-4 text-center">Acesso Dev</h3>
                        <input
                            type="password"
                            placeholder="Senha"
                            value={devPassword}
                            onChange={(e) => setDevPassword(e.target.value)}
                            className="w-full border border-gray-300 rounded-lg p-2 mb-4 focus:ring-2 focus:ring-blue-500 outline-none"
                        />
                        <div className="flex gap-2">
                            <button onClick={() => setShowDevModal(false)} className="flex-1 bg-gray-200 text-gray-700 py-2 rounded-lg font-medium hover:bg-gray-300 transition">Cancelar</button>
                            <button onClick={handleDevLogin} className="flex-1 bg-blue-600 text-white py-2 rounded-lg font-medium hover:bg-blue-700 transition">Entrar</button>
                        </div>
                    </div>
                </StableModalOverlay>
            )}

            {/* PRINT CONTAINER (Hidden) */}
            {/* CORREÇÃO CRÍTICA: Força largura fixa para evitar colapso em mobile */}
            <div id="print-container" style={{ position: 'fixed', top: 0, left: '-9999px', width: `${A4_WIDTH_PX}px`, height: `${A4_HEIGHT_PX}px`, zIndex: -1, overflow: 'visible' }}>
                <div id="print-area" style={{ width: `${A4_WIDTH_PX}px`, minWidth: `${A4_WIDTH_PX}px` }}>
                    {paginatedData.map((pageData, index) => (
                        <div key={index} className="resume-page" style={{ height: `${A4_HEIGHT_PX}px`, minHeight: `${A4_HEIGHT_PX}px`, width: `${A4_WIDTH_PX}px`, minWidth: `${A4_WIDTH_PX}px` }}>
                            <ResumePreview
                                data={pageData}
                                isDemoMode={false}
                                isFirstPage={index === 0}
                                isMeasurement={false}
                                isPrint={true}
                                hideEmptySections={true}
                                enableProtection={!isPaidForCurrentResume} // Mantém proteção se o snapshot atual não foi pago
                                contentScale={1} // CORREÇÃO: Força escala 100% para o PDF, ignorando o zoom da tela
                            />
                        </div>
                    ))}
                </div>
            </div>

            {/* TOASTS - Modernizado */}
            {toast && (
                <div className="fixed app-safe-toast inset-x-0 z-[101] flex justify-center px-4 animate-fade-in-scale">
                    <div role="alert" className={`flex items-center gap-3 px-5 py-3 rounded-2xl shadow-2xl font-medium transition-all duration-300 backdrop-blur-lg border max-w-md text-center ${toast.type === 'success'
                        ? 'bg-emerald-500/95 text-white border-white/20 shadow-emerald-500/30'
                        : toast.type === 'error'
                            ? 'bg-red-500/95 text-white border-white/20 shadow-red-500/30'
                            : 'bg-amber-500/95 text-gray-900 border-amber-600/20 shadow-amber-500/30'
                        }`}>
                        {/* Ícone */}
                        <span className="shrink-0">
                            {toast.type === 'success' && (
                                <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>
                            )}
                            {toast.type === 'error' && (
                                <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>
                            )}
                            {toast.type === 'warning' && (
                                <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>
                            )}
                        </span>
                        {/* Mensagem */}
                        <span className="text-base font-semibold">{toast.message}</span>
                    </div>
                </div>
            )}

            {/* MODAIS DIVERSOS */}
            <PreviewConversionSheet
                isOpen={isPreviewConversionSheetOpen}
                priceLabel={previewConversionPriceLabel}
                isProcessing={isPaymentProcessing}
                onClose={dismissPreviewConversionSheet}
                onPayment={handlePreviewConversionPayment}
            />

            <ContinueProgressModal isOpen={isContinueModalOpen} onContinue={handleContinueProgress} onStartNew={handleStartNew} stableOverlay={isNavExperiment} />
            {isPixModalOpen && pixPaymentData && (
                <PixModal isOpen={isPixModalOpen} onClose={() => setIsPixModalOpen(false)} paymentData={pixPaymentData} onPaymentSuccess={handlePaymentSuccess} isTestMode={isPixTestMode} amount={paymentAmount} />
            )}

            <MyResumesModal isOpen={isMyResumesModalOpen} onClose={() => setIsMyResumesModalOpen(false)} resumes={savedResumes} onEdit={handleEditResume} onRequestPaidDownload={handleSavedResumePaidDownload} onRequestWordDownload={handleSavedResumeWordDownload} onDelete={handleDeleteSavedResume} />

            {/* MODAL DE REPORT DE BUG */}
            <BugReportModal
                isOpen={isBugReportModalOpen}
                onClose={() => setIsBugReportModalOpen(false)}
                userData={userData}
                showToast={showToast}
            />

            {/* NOVO: MODAL DE IMPORTAÇÃO */}
            <ImportModal
                isOpen={isImportModalOpen}
                onClose={() => setIsImportModalOpen(false)}
                onImport={handleImportResume}
                onStartFromScratch={handleStartEditing}
                isAnalyzing={isAnalyzingFile}
                stableOverlay={isNavExperiment}
            />

            {/* MODAIS PÓS-IMPORTAÇÃO: DESCRIÇÕES + RESUMO */}
            {descEnhanceModal && (
                <DescriptionEnhanceModal
                    isOpen={descEnhanceModal.isOpen}
                    mode={descEnhanceModal.mode}
                    experiences={descEnhanceModal.experiences}
                    onApply={handleDescriptionsEnhanced}
                    onSkip={handleDescriptionsSkipped}
                    stableOverlay={isNavExperiment}
                />
            )}
            {summaryEnhanceModal && (
                <SummaryEnhanceModal
                    isOpen={summaryEnhanceModal.isOpen}
                    mode={summaryEnhanceModal.mode}
                    currentSummary={summaryEnhanceModal.currentSummary}
                    jobTitle={importedSnapshot?.jobTitle || resumeData.personalInfo?.jobTitle || ''}
                    experiences={importedSnapshot?.experiences || resumeData.experiences || []}
                    onApply={handleSummaryEnhanced}
                    onSkip={handleSummarySkipped}
                    stableOverlay={isNavExperiment}
                />
            )}

            <AiSuggestionsModal
                isOpen={showSuggestionsModal}
                onClose={() => setShowSuggestionsModal(false)}
                suggestions={aiSuggestions}
                profile={aiProfile}
                isLoading={isLoadingReview}
                reviewError={fullReviewError}
                onApply={handleApplyAiSuggestion}
                onDismiss={handleDismissAiSuggestion}
                stableOverlay={isNavExperiment}
            />

            {deletionTarget && (
                <StableModalOverlay
                    enabled={true}
                    className="z-[9999]"
                >
                    <div className="nav-experiment-modal-backdrop" />
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm m-auto nav-experiment-modal-panel" data-modal-scroll-allowed>
                        <div className="px-6 pt-6 pb-5">
                            <div className="flex items-center gap-3 mb-3">
                                <div className="flex-shrink-0 w-10 h-10 rounded-full bg-red-50 flex items-center justify-center">
                                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                                </div>
                                <h3 className="text-lg font-bold text-gray-800">Confirmar exclusão</h3>
                            </div>
                            <p className="text-gray-500 text-sm leading-relaxed">Tem certeza que deseja remover este item? Esta ação não pode ser desfeita.</p>
                        </div>
                        <div className="flex gap-3 px-6 pb-6">
                            <button onClick={() => setDeletionTarget(null)} className="flex-1 py-2.5 px-4 rounded-full border border-gray-200 text-gray-700 font-semibold hover:bg-gray-50 transition-colors text-sm">Cancelar</button>
                            <button onClick={handleConfirmDelete} className="flex-1 py-2.5 px-4 rounded-full bg-red-600 text-white font-semibold hover:bg-red-700 transition-colors text-sm">Remover</button>
                        </div>
                    </div>
                </StableModalOverlay>
            )}


            {/* BOTÕES FLUTUANTES DEV */}
            {isDevModeActive && isDevToolsAllowed && (
                <div className="fixed app-safe-floating-bottom left-4 right-4 z-[100] mx-auto flex max-w-[560px] flex-wrap items-center justify-center gap-2 rounded-3xl border border-white/60 bg-white/90 p-2 shadow-2xl shadow-slate-950/15 backdrop-blur-xl md:left-5 md:right-auto md:mx-0 md:justify-start">
                    <span className="hidden px-2 text-xs font-black uppercase tracking-[0.18em] text-slate-500 sm:inline">Dev</span>
                    <DevButton label="JSON" title="Copiar JSON" loading={devActionLoading === 'json'} disabled={Boolean(devActionLoading)} onClick={handleDevExportJson} className="bg-slate-950 text-white hover:bg-slate-800" />
                    <DevButton label="Demo" title="Preencher dados demo" loading={devActionLoading === 'demo'} disabled={Boolean(devActionLoading)} onClick={handleDevFillDemoData} className="bg-blue-600 text-white hover:bg-blue-700" />
                    <DevButton label="PDF" title="Baixar PDF com Canva Engine" loading={devActionLoading === 'pdf'} disabled={Boolean(devActionLoading)} onClick={handleDevDownloadPdf} className="bg-orange-500 text-white hover:bg-orange-600" />
                    <DevButton label="DOCX" title="Baixar Word editavel" loading={devActionLoading === 'docx'} disabled={Boolean(devActionLoading)} onClick={handleDevDownloadDocx} className="bg-emerald-600 text-white hover:bg-emerald-700" />
                    <DevButton label="PNG" title="Baixar PNG A4" loading={devActionLoading === 'png'} disabled={Boolean(devActionLoading)} onClick={handleDevDownloadPng} className="bg-fuchsia-600 text-white hover:bg-fuchsia-700" />
                </div>
            )}
            {showSuggestionsButton && (
                <AiSuggestionsButton
                    count={pendingAiSuggestionCount}
                    isLoading={isLoadingReview}
                    hasError={Boolean(fullReviewError)}
                    onClick={() => setShowSuggestionsModal(true)}
                />
            )}
            {showCanvaLabShortcut && <TestLabShortcut avoidDevButton={isDevModeActive} />}

            {/* --- HEADER NOVO --- */}
            <FeedbackHeader
                userData={userData}
                onOpenMyResumes={() => setIsMyResumesModalOpen(true)}
                onOpenProfile={() => { window.location.hash = '/perfil'; }}
                onOpenBugReport={() => setIsBugReportModalOpen(true)}
                liquidNavConfig={liquidNavConfig}
            />

            {isProfileRoute ? (
                <div className="app-safe-profile-offset bg-white">
                    <ProfilePage initialView={profileRouteView} embedded />
                </div>
            ) : (
                <>
            <main id="main-content" className="container mx-auto p-4 lg:p-8 app-safe-main">
                {/* NOVA SEÇÃO HERO - Layout 2 colunas com Card 3D */}
                <section id="intro" className="mt-4 lg:mt-24 mb-16 lg:mb-24">
                    <div className="grid lg:grid-cols-2 gap-8 lg:gap-12 items-center">
                        {/* Coluna de Texto */}
                        <div className="text-center lg:text-left order-2 lg:order-1">
                            <h1 className="text-4xl lg:text-5xl xl:text-6xl font-bold leading-tight mb-4">
                                <span className="text-gray-800">Seu Futuro,</span>
                                <br />
                                <span className="gradient-text">Desenhado Hoje.</span>
                            </h1>

                            <p className="text-lg text-gray-600 mb-6 max-w-xl mx-auto lg:mx-0 leading-relaxed">
                                Não é apenas um currículo. É a sua história profissional em um formato premiado.
                            </p>

                            <div className="flex flex-col sm:flex-row gap-4 justify-center lg:justify-start mb-8 px-4 sm:px-0">
                                <button
                                    onClick={() => setIsImportModalOpen(true)}
                                    className="inline-flex items-center justify-center btn-primary text-white font-bold py-3 px-6 rounded-full shadow-lg transition-all duration-300 hover:scale-105"
                                >
                                    Começar agora
                                </button>
                                <a
                                    href="#como-funciona"
                                    className="inline-flex items-center justify-center px-6 py-3 rounded-full border-2 border-gray-200 bg-white text-gray-700 font-semibold hover:bg-gray-50 hover:border-gray-300 transition-all"
                                >
                                    Como funciona
                                </a>
                            </div>

                            {/* Prova Social */}
                            <div className="flex items-center justify-center lg:justify-start gap-3">
                                <div className="flex -space-x-3">
                                    <div className="w-10 h-10 rounded-full overflow-hidden border-2 border-white shadow-md">
                                        <img src="/p1.png" className="w-full h-full object-cover" alt="Usuário" />
                                    </div>
                                    <div className="w-10 h-10 rounded-full overflow-hidden border-2 border-white shadow-md">
                                        <img src="/p2.jpg" className="w-full h-full object-cover" alt="Usuário" />
                                    </div>
                                    <div className="w-10 h-10 rounded-full overflow-hidden border-2 border-white shadow-md">
                                        <img src="/p3.png" className="w-full h-full object-cover" alt="Usuário" />
                                    </div>
                                    <div className="w-10 h-10 rounded-full border-2 border-white bg-gradient-to-br from-blue-500 to-blue-600 flex items-center justify-center text-xs text-white font-bold shadow-md">
                                        +1200
                                    </div>
                                </div>
                                <p className="text-gray-500 text-sm">Profissionais contratados usam VelCurrículo.</p>
                            </div>
                        </div>

                        {/* Coluna do Card 3D */}
                        <div className="order-1 lg:order-2 flex justify-center lg:justify-end">
                            <Hero3DCard className="h-[380px] md:h-[460px] lg:h-[520px]" isLoaded={!isLoading} />
                        </div>
                    </div>
                </section>


                {/* SEÇÃO DE DESTAQUES - Apenas Desktop com Animação de Scroll Reveal */}
                <HighlightsSection />

                <section id="gerador" className="mb-16 scroll-mt-24">
                    {/* Container centralizado apenas para desktop */}
                    <div className="lg:flex lg:justify-center lg:px-6">
                        <div id="form-layout" className="flex flex-col lg:flex-row gap-6 lg:gap-6 lg:items-stretch lg:max-w-[1100px]">
                            <ResumeForm
                                data={resumeData}
                                setData={setResumeData}
                                isDemoMode={isDemoMode}
                                onStartEditing={handleStartEditing}
                                onRequestPayment={(product) => handlePaymentRequest(resumeData, product)}
                                onRequestWordDownload={() => exportToDocx(resumeData)}
                                onRequestImageDownload={() => exportToPng(resumeData)}
                                isPaymentProcessing={isPaymentProcessing}
                                onRequestDelete={handleRequestDelete}
                                hasPaidInSession={isPaidForCurrentResume}
                                isEditing={!!editingResumeId}
                                currentStep={currentStep}
                                setCurrentStep={setCurrentStep}
                                isFinished={isFinished}
                                setIsFinished={setIsFinished}
                                onRequestImport={() => setIsImportModalOpen(true)}
                                showToast={showToast}
                                // Props do sistema de cupom
                                couponCode={couponCode}
                                setCouponCode={setCouponCode}
                                appliedCoupon={appliedCoupon}
                                couponError={couponError}
                                isValidatingCoupon={isValidatingCoupon}
                                onValidateCoupon={handleValidateCoupon}
                                onRemoveCoupon={handleRemoveCoupon}
                                paymentAmount={paymentAmount}
                                useAgendaWizardNav={shouldUseAgendaWizardNav}
                                hasSeparatedNav={isNavExperiment}
                                liquidNavConfig={liquidNavConfig}
                            />
                            {/* Container do Preview + Paginação - posição relativa para paginação absoluta */}
                            <div className="preview-pagination-container w-full lg:w-auto">
                                {/* Preview */}
                                <div id="resume-preview" className="preview-wrapper w-full">
                                    <div
                                        ref={previewWrapperRef}
                                            className={`w-full h-full transition-opacity duration-500 ${(isCanvaMainEngineEnabled || REAL_PDF_PREVIEW_ENABLED || isPreviewReady) ? 'opacity-100' : 'opacity-0'}`}
                                        style={{
                                            boxShadow: '0 10px 40px -10px rgba(0, 46, 158, 0.15)',
                                            borderRadius: '8px',
                                            position: 'relative',
                                            touchAction: 'pan-y',
                                            userSelect: 'none',
                                            overflow: 'hidden',
                                            ...swipeStyle
                                        }}
                                        onTouchStart={handlePreviewTouchStart}
                                        onTouchMove={handlePreviewTouchMove}
                                        onTouchEnd={handlePreviewTouchEnd}
                                        onMouseDown={swipeHandlers.onMouseDown}
                                        onMouseMove={swipeHandlers.onMouseMove}
                                        onMouseUp={swipeHandlers.onMouseUp}
                                        onMouseLeave={swipeHandlers.onMouseLeave}
                                        onContextMenu={event => {
                                            if (isPaidForCurrentResume) return;
                                            event.preventDefault();
                                            handlePreviewCaptureIntent();
                                        }}
                                    >
                                        {isPreviewCaptureShieldVisible && (
                                            <div className="absolute inset-0 z-[120] flex flex-col items-center justify-center bg-white/95 p-6 text-center text-slate-700 backdrop-blur-sm">
                                                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-blue-50 text-blue-700">
                                                    <FileText className="h-6 w-6" />
                                                </div>
                                                <p className="text-sm font-bold">Versão limpa disponível</p>
                                                <p className="mt-1 max-w-[240px] text-xs leading-relaxed text-slate-500">
                                                    Baixe o PDF e o Word em alta qualidade para guardar sem cortes.
                                                </p>
                                            </div>
                                        )}

                                        {isCanvaMainEngineEnabled ? (
                                            <ErrorBoundary>
                                                <React.Suspense fallback={<div className="flex min-h-[420px] items-center justify-center text-sm text-gray-500">Carregando preview Canva...</div>}>
                                                    <div
                                                        className={`transition-all duration-300 ease-out ${isCanvaTemplateTransitioning ? 'opacity-0 scale-[0.985]' : 'opacity-100 scale-100'}`}
                                                    >
                                                        <CanvaEnginePreview
                                                            documentModel={canvaDocument}
                                                            currentPage={currentPage}
                                                            showFillHints={showCanvaFillHints}
                                                        />
                                                    </div>
                                                </React.Suspense>
                                            </ErrorBoundary>
                                        ) : REAL_PDF_PREVIEW_ENABLED ? (
                                            <ErrorBoundary>
                                                <React.Suspense fallback={<div className="flex min-h-[320px] items-center justify-center text-sm text-gray-500">Carregando preview...</div>}>
                                                    <PdfPreview
                                                        result={realPdfPreview}
                                                        currentPage={currentPage}
                                                        scale={1}
                                                    />
                                                </React.Suspense>
                                                {isRealPdfPreviewLoading && (
                                                    <div className="mt-3 text-center text-xs text-gray-500">
                                                        Sincronizando preview real do PDF...
                                                    </div>
                                                )}
                                            </ErrorBoundary>
                                        ) : (
                                            paginatedData.length > 0 && paginatedData[currentPage - 1] && (
                                                <ErrorBoundary>
                                                    <ResumePreview
                                                        ref={previewRef}
                                                        data={paginatedData[currentPage - 1]}
                                                        isDemoMode={isDemoMode}
                                                        isFirstPage={currentPage === 1}
                                                        hideEmptySections={paginatedData.length > 1}
                                                        enableProtection={!isPaidForCurrentResume}
                                                        contentScale={contentScale}
                                                        hidePlaceholders={hidePlaceholders}
                                                        onCaptureIntent={handlePreviewCaptureIntent}
                                                    />
                                                </ErrorBoundary>
                                            )
                                        )}
                                    </div>
                                </div>
                                {/* Paginação - posicionada via CSS no index.html */}
                                {isCanvaMainEngineEnabled && canvaPreviewError && (
                                    <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs leading-relaxed text-red-700 shadow-sm" role="status" aria-live="polite">
                                        {canvaDocument
                                            ? 'O preview anterior foi mantido enquanto tentamos atualizar de novo.'
                                            : canvaPreviewError.message}
                                    </div>
                                )}
                                {activePageCount > 1 && (
                                    <div className="pagination-controls">
                                        {Array.from({ length: activePageCount }).map((_, index) => (
                                            <button
                                                key={index}
                                                onClick={() => setCurrentPage(index + 1)}
                                                className={`pagination-btn ${currentPage === index + 1 ? 'active' : ''}`}
                                                style={currentPage === index + 1 ? {
                                                    backgroundColor: resumeData.style?.color || '#002e9e',
                                                    borderColor: resumeData.style?.color || '#002e9e',
                                                    color: paginationTextColor,
                                                } : undefined}
                                            >
                                                {index + 1}
                                            </button>
                                        ))}
                                    </div>
                                )}
                                {isCanvaDiagnosticsVisible && (
                                    <div className="mt-3 rounded-lg border border-slate-200 bg-white/90 px-3 py-2 text-[11px] leading-relaxed text-slate-500 shadow-sm">
                                        <span className="font-semibold text-slate-700">engine: {activeRenderEngine}</span>
                                        {' · '}
                                        {canvaDocument?.pages.length || 0} pag.
                                        {' · '}
                                        QR faltando: {canvaLayoutDiagnostics?.assets.qrMissingAssetIds.length || 0}
                                        {' · '}
                                        overflow: {canvaLayoutDiagnostics?.overflowNodeIds.length || 0}
                                        {' · '}
                                        render: {canvaLastRenderMs === null ? '-' : `${canvaLastRenderMs}ms`}
                                        {' · '}
                                        ultimo export: {canvaExportDiagnostics}
                                        {canvaPreviewError && (
                                            <>
                                                {' | '}
                                                preview: {canvaPreviewError.detail}
                                            </>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </section>

                {/* SEÇÃO DE FEATURES - Apple-inspired */}
                <section id="features" className="home-full-bleed home-section home-section--soft home-section-features" data-page-theme="light" data-theme-color="#ffffff">
                    <div className="home-section-inner">
                        <div className="home-section-heading home-section-heading--center scroll-reveal reveal-up">
                            <h2 className="home-section-title">
                                Poderoso. Simples. <span className="gradient-text">Inteligente.</span>
                            </h2>
                            <p className="home-section-lead">
                                Nossa tecnologia analisa padrões de currículos aprovados para garantir que o seu siga os formatos que recrutadores e sistemas (ATS) procuram.
                            </p>
                        </div>

                        <div className="home-feature-grid">
                            {HOME_FEATURES.map(({ title, text, Icon, tone }, index) => (
                                <article key={title} className={`home-apple-card home-feature-card scroll-reveal reveal-up reveal-delay-${index + 1}`} data-tone={tone}>
                                    <div className="home-feature-icon" aria-hidden="true">
                                        <Icon size={23} strokeWidth={2.2} />
                                    </div>
                                    <h3>{title}</h3>
                                    <p>{text}</p>
                                </article>
                            ))}
                        </div>
                    </div>
                </section>

                {/* SEÇÃO COMO FUNCIONA - Apple-inspired */}
                <section id="como-funciona" className="home-full-bleed home-section home-section--white home-section-steps" data-page-theme="light" data-theme-color="#ffffff">
                    <div className="home-section-inner">
                        <div className="home-split-layout">
                            <div className="home-section-heading home-section-heading--left scroll-reveal reveal-up">
                                <h2 className="home-section-title">
                                    Tão fácil quanto preencher um <span className="gradient-text">formulário</span>.
                                </h2>
                                <p className="home-section-lead">
                                    Você avança por etapas claras, acompanha o resultado e baixa quando estiver pronto.
                                </p>

                                <div className="home-step-list" aria-label="Como funciona">
                                    {HOME_STEPS.map(({ title, text, Icon }, index) => (
                                        <article key={title} className="home-step-item scroll-reveal reveal-up" style={{ transitionDelay: `${50 + (index * 40)}ms` }}>
                                            <div className="home-step-index" aria-hidden="true">
                                                <Icon size={18} strokeWidth={2.2} />
                                            </div>
                                            <div>
                                                <h3>{title}</h3>
                                                <p>{text}</p>
                                            </div>
                                        </article>
                                    ))}
                                </div>
                            </div>

                        </div>
                    </div>
                </section>

                <TestimonialsSection />

                {/* CTA FINAL - Apple-inspired */}
                <section id="final" className="home-full-bleed home-section home-section--white home-section-final" data-page-theme="light" data-theme-color="#ffffff">
                    <div className="home-section-inner home-final-inner">
                        <div className="home-final-content scroll-reveal reveal-up">
                            <div className="home-section-heading home-section-heading--center">
                                <h2 className="home-section-title">
                                    Pronto para o <span className="gradient-text">próximo nível</span>?
                                </h2>
                                <p className="home-section-lead">
                                    Junte-se a mais de <strong>1.000 profissionais</strong> que já criaram currículos de sucesso com o VelCurrículo.
                                </p>
                            </div>

                            <div className="home-social-proof" aria-label="Currículos gerados">
                                <div className="home-avatar-stack">
                                    <div><img src="/p1.png" alt="Usuário" /></div>
                                    <div><img src="/p2.jpg" alt="Usuário" /></div>
                                    <div><img src="/p3.png" alt="Usuário" /></div>
                                    <div className="home-avatar-count">+1200</div>
                                </div>
                                <span><Users size={17} strokeWidth={2.2} /> currículos gerados</span>
                            </div>

                            <button
                                onClick={() => setIsImportModalOpen(true)}
                                className="home-cta-button btn-primary"
                            >
                                Criar meu Currículo
                                <ArrowRight size={18} strokeWidth={2.4} />
                            </button>

                            <p className="home-final-note">Sem cartão de crédito necessário para começar.</p>
                        </div>
                    </div>
                </section>

            </main>

            {/* FOOTER ATUALIZADO: padding extra para home indicator (pb-12 -> pb-16 no mobile) */}
            <footer className="home-full-bleed home-footer app-footer-elastic" data-page-theme="dark" data-theme-color="#111827">
                <div className="home-footer-inner">
                    <div className="flex flex-col md:flex-row justify-between items-center">
                        <div className="mb-6 md:mb-0 text-center md:text-left">
                            <button type="button" aria-label="Vel Currículo" className="mb-4 mx-auto block cursor-pointer select-none border-0 bg-transparent p-0 md:mx-0" style={{ width: 'fit-content' }} onClick={handleFooterLogoClick}>
                                <img src="/logo-header.png" alt="Vel Currículo" className="footer-logo" />
                            </button>
                            <p className="text-gray-400 max-w-md">Currículos bem feitos para quem quer avançar com clareza, confiança e presença profissional.</p>
                        </div>
                        <div className="flex flex-col md:flex-row space-y-6 md:space-y-0 md:space-x-12 text-center md:text-left">
                            <div>
                                {/* ATUALIZADO: "Contacto" -> "Contato" */}
                                <h4 className="font-bold text-lg mb-4">Contato</h4>
                                <ul className="space-y-2">
                                    {/* ATUALIZADO: Telefone atualizado */}
                                    <li className="text-gray-400">(37) 98411-6034</li>
                                    <li className="text-gray-400">contato@velcurriculo.com.br</li>
                                </ul>
                            </div>
                            <div>
                                <h4 className="font-bold text-lg mb-4">Siga-nos</h4>
                                <div className="flex space-x-4 justify-center md:justify-start">
                                    <a href="https://www.instagram.com/velcurriculo/" target="_blank" rel="noopener noreferrer" className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center footer-social-icon">
                                        <svg className="w-5 h-5 text-white" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="20" height="20" x="2" y="2" rx="5" ry="5"></rect><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"></path><line x1="17.5" x2="17.51" y1="6.5" y2="6.5"></line></svg>
                                    </a>
                                </div>
                            </div>
                        </div>
                    </div>
                    <div className="mt-8 pt-6 border-t border-gray-700 text-center text-gray-400">
                        <p>&copy; {new Date().getFullYear()} Vel Currículo. Todos os direitos reservados.</p>
                    </div>
                </div>
            </footer>
                </>
            )}
        </div>
    );
};

const NavExperimentPage: React.FC = () => (
    <FeedbackProvider>
        <AppContent experience="nav" />
    </FeedbackProvider>
);

// === ROUTER: Sempre montado para capturar hashchange ===
const Router: React.FC = () => {
    const [currentRoute, setCurrentRoute] = useState(window.location.hash);
    const currentRoutePath = getCurrentRoutePath(currentRoute);
    const hostname = window.location.hostname.toLowerCase();
    const isAdminHost = hostname.startsWith('admin.');
    const hasCanvaLabAccess = canAccessCanvaLab(hostname, import.meta.env.DEV);
    const shouldUseMainSiteExperience = hostname === NAV_EXPERIMENT_HOST
        || (import.meta.env.DEV && isLocalDevHost(hostname));
    const publicSiteSlug = hostname.endsWith('.velcurriculo.com.br') && !CANVA_RESERVED_HOSTS.has(hostname)
        ? hostname.replace(/\.velcurriculo\.com\.br$/, '')
        : '';

    useEffect(() => {
        const handleHashChange = () => {
            console.log("Navegação detectada para:", window.location.hash);
            setCurrentRoute(window.location.hash);
        };
        window.addEventListener('hashchange', handleHashChange);
        return () => window.removeEventListener('hashchange', handleHashChange);
    }, []);

    // Se a rota for admin
    if (currentRoutePath === '#/admin/portal' || currentRoutePath === '#admin/portal') {
        return (
            <React.Suspense fallback={<RouteLoading />}>
                <PortalCustomizer />
            </React.Suspense>
        );
    }

    if (
        currentRoutePath === '#/portal' ||
        currentRoutePath === '#portal' ||
        currentRoutePath === '#/app' ||
        currentRoutePath === '#app'
    ) {
        return (
            <React.Suspense fallback={<RouteLoading />}>
                <UserPortal />
            </React.Suspense>
        );
    }

    if (isAdminHost || currentRoutePath === '#/admin' || currentRoutePath === '#admin') {
        return (
            <React.Suspense fallback={<RouteLoading />}>
                <AdminDashboard />
            </React.Suspense>
        );
    }

    if (hostname === NAV_EXPERIMENT_HOST) {
        return <NavExperimentPage />;
    }

    if (publicSiteSlug) {
        return (
            <React.Suspense fallback={<RouteLoading />}>
                <PublicResumeSite slug={publicSiteSlug} />
            </React.Suspense>
        );
    }

    if (hasCanvaLabAccess && (currentRoutePath === '#/canva-lab' || currentRoutePath === '#canva-lab')) {
        return (
            <React.Suspense fallback={<RouteLoading />}>
                <CanvaLabPage initialResume={DEMO_DATA} />
            </React.Suspense>
        );
    }

    if (currentRoutePath.startsWith('#/site/')) {
        return (
            <React.Suspense fallback={<RouteLoading />}>
                <PublicResumeSite slug={currentRoutePath.replace('#/site/', '')} />
            </React.Suspense>
        );
    }

    // Se a rota for meus-cupons
    if (currentRoutePath === '#/meus-cupons' || currentRoutePath === '#meus-cupons') {
        return (
            <React.Suspense fallback={<RouteLoading />}>
                <MyCouponsPage />
            </React.Suspense>
        );
    }

    // Se a rota for showcase (modo de gravação profissional)
    if (currentRoute === '#/showcase' || currentRoute === '#showcase' || currentRoute === '#/showcase/') {
        return (
            <React.Suspense fallback={<RouteLoading />}>
                <ShowcasePage onClose={() => window.location.hash = ''} />
            </React.Suspense>
        );
    }

    if (shouldUseMainSiteExperience) {
        return <NavExperimentPage />;
    }

    // Rota padrão: site principal (envolvido pelo FeedbackProvider)
    return (
        <FeedbackProvider>
            <AppContent />
        </FeedbackProvider>
    );
};

const App: React.FC = () => {
    return <Router />;
};

export default App;
