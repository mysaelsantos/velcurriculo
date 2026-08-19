import React, { useEffect, forwardRef, useImperativeHandle, useRef, useMemo, useState } from 'react';
import type { PageData } from '../types';
import QRCodeComponent from './QRCode';
import ATSHiddenLayer from './ATSHiddenLayer';
import { QR_CONFIG } from '../config/qrConfig';
import { getHeaderContrastColors, getReadableAccentColor } from '../services/themeContrast';
import { MAX_PROFESSIONAL_EXPERIENCES } from '../shared/resumeLimits';

// CONFIGURAÇÃO DE POSIÇÃO E SEGURANÇAs
// Componente visual para secções vazias (Ocupa pouco espaço)
// Quando 'hidden' é true, não renderiza nada (remove do DOM)
const CollapsedPlaceholder = ({ label, hidden = false }: { label: string; hidden?: boolean }) => {
    // Se hidden, não renderiza o placeholder
    if (hidden) return null;

    return (
        <div className="w-full py-1.5 my-1 border border-dashed border-gray-300 rounded bg-gray-50/50 flex items-center justify-center select-none group hover:bg-gray-100 transition-colors">
            <span className="text-[10px] text-gray-400 font-medium uppercase tracking-wider group-hover:text-gray-500">
                {label} (Vazio)
            </span>
        </div>
    );
};

// Interface atualizada com enableProtection e hidePlaceholders
interface ResumePreviewProps {
    data: PageData;
    isDemoMode?: boolean;
    isFirstPage?: boolean;
    isMeasurement?: boolean;
    hideEmptySections?: boolean;
    isPrint?: boolean;
    enableProtection?: boolean;
    contentScale?: number; // Adicionado para receber a escala do App.tsx
    onCaptureIntent?: () => void;
    hidePlaceholders?: boolean; // Fade-out dos placeholders após 5s no passo 2+
}

const ResumePreview = forwardRef<any, ResumePreviewProps>(({ data, isDemoMode, isFirstPage, isMeasurement, hideEmptySections, isPrint, enableProtection = false, contentScale = 1, hidePlaceholders = false, onCaptureIntent }, ref) => {
    const safeData = data || {};
    const { personalInfo, summary, experiences, education, courses, languages, skills = [], style, qrCodeOffsets } = safeData;

    const previewRef = useRef<HTMLDivElement>(null);

    // --- INÍCIO DA EDIÇÃO: Estado para imagem segura ---
    const [safeProfilePic, setSafeProfilePic] = useState<string | null>(null);
    // --- FIM DA EDIÇÃO ---

    // Estados para controle de segurança
    const [isHidingContent, setIsHidingContent] = useState(false); // Para Key Logger (PrintScreen)
    const [isBlurred, setIsBlurred] = useState(false); // Para Anti-Snipping (Perda de foco)

    useImperativeHandle(ref, () => ({
        getElement: () => previewRef.current,
    }));

    useEffect(() => {
        if (style?.color) {
            document.documentElement.style.setProperty('--theme-color', style.color);
            const headerColors = getHeaderContrastColors(style.color);
            const readableAccentColor = getReadableAccentColor(style.color);
            document.documentElement.style.setProperty('--modern-header-text-color', headerColors.primary);
            document.documentElement.style.setProperty('--modern-header-muted-color', headerColors.secondary);
            document.documentElement.style.setProperty('--modern-header-rule-color', headerColors.rule);
            document.documentElement.style.setProperty('--theme-section-title-color', readableAccentColor);
        }
    }, [style?.color]);

    // --- INÍCIO DA EDIÇÃO: Processamento da Imagem para Base64 (Correção CORS) ---
    useEffect(() => {
        const processProfilePic = async () => {
            if (!personalInfo?.profilePicture) {
                setSafeProfilePic(null);
                return;
            }

            // Se já for base64 (começa com data:), usa direto
            if (personalInfo.profilePicture.startsWith('data:')) {
                setSafeProfilePic(personalInfo.profilePicture);
                return;
            }

            // Tenta converter URL externa para Base64 para evitar erro de CORS no PDF
            try {
                const response = await fetch(personalInfo.profilePicture);
                const blob = await response.blob();
                const reader = new FileReader();
                reader.onloadend = () => {
                    if (typeof reader.result === 'string') {
                        setSafeProfilePic(reader.result);
                    }
                };
                reader.readAsDataURL(blob);
            } catch (error) {
                console.warn("Não foi possível converter a imagem para Base64 (CORS restrito). Usando URL original.", error);
                // Fallback: usa a URL original se der erro no fetch (pelo menos tenta mostrar na tela)
                setSafeProfilePic(personalInfo.profilePicture);
            }
        };

        processProfilePic();
    }, [personalInfo?.profilePicture]);
    // --- FIM DA EDIÇÃO ---

    // --- IMPLEMENTAÇÃO DAS CAMADAS DE SEGURANÇA ---
    useEffect(() => {
        if (!enableProtection) return;

        // 1. Camada de Teclado (Key Logger para PrintScreen)
        const handleShortcutIntent = (e: KeyboardEvent) => {
            // Detecta PrintScreen e combinações comuns de captura (Win+Shift+S, Cmd+Shift+3/4)
            const key = e.key.toLowerCase();
            if (
                e.key === 'PrintScreen'
                || ((e.ctrlKey || e.metaKey) && key === 'p')
                || (e.metaKey && e.shiftKey && (key === '3' || key === '4' || key === '5' || key === 's'))
            ) {
                setIsHidingContent(true);
                onCaptureIntent?.();
                // Mantem escondido por um tempo curto e deixa o App conduzir a conversao.
                setTimeout(() => {
                    setIsHidingContent(false);
                }, 500);
            }
        };

        // 2. Camada de Foco (Anti-Snipping Tool)
        // Se a janela perder o foco (ex: usuário clicou na ferramenta de recorte), borra a tela.
        const handleBlur = () => {
            setIsBlurred(true);
        };

        const handleFocus = () => {
            setIsBlurred(false);
        };

        // Bloqueia menu de contexto (botão direito) para dificultar "Salvar Imagem"
        const handleContextMenu = (e: MouseEvent) => {
            e.preventDefault();
            return false;
        };

        window.addEventListener('keydown', handleShortcutIntent);
        window.addEventListener('keyup', handleShortcutIntent);
        window.addEventListener('blur', handleBlur);
        window.addEventListener('focus', handleFocus);
        // Adiciona listener no documento para garantir captura do context menu
        document.addEventListener('contextmenu', handleContextMenu);

        return () => {
            window.removeEventListener('keydown', handleShortcutIntent);
            window.removeEventListener('keyup', handleShortcutIntent);
            window.removeEventListener('blur', handleBlur);
            window.removeEventListener('focus', handleFocus);
            document.removeEventListener('contextmenu', handleContextMenu);
        };
    }, [enableProtection, onCaptureIntent]);

    const templateKey = style?.template || 'template-modern';
    // @ts-ignore
    const qrPosition = QR_CONFIG.positions[templateKey] || QR_CONFIG.positions['template-modern'];

    // --- INÍCIO DA LÓGICA DINÂMICA (OPÇÃO 1) ---

    // 1. Recupera as dimensões base do template (altura é a prioridade aqui)
    // @ts-ignore
    const configSpacer = qrPosition.overrideSpacer || QR_CONFIG.spacer;

    // 2. Verifica quantos QR Codes estão realmente ativos (têm dados E estão habilitados)
    // Prioriza whatsappPhone para o QR Code quando disponível
    const qrCodePhone = personalInfo?.whatsappPhone || personalInfo?.phone;
    const hasWhatsapp = !!qrCodePhone && !!style?.showQRCode;
    // LinkedIn é opcional no type, então assumimos true se undefined para manter compatibilidade, mas checamos se existe link
    const hasLinkedin = !!personalInfo?.linkedin && (style?.showLinkedinQr ?? true);

    const activeQrCount = (hasWhatsapp ? 1 : 0) + (hasLinkedin ? 1 : 0);

    // 3. Define a largura dinâmica:
    // Se tiver APENAS 1 QR Code, reduzimos para 130px.
    // Caso contrário (2 códigos ou nenhum), mantemos a largura original do template (230px).
    const dynamicWidth = activeQrCount === 1 ? 112 : configSpacer.width;

    // 4. Cria o objeto final de dimensões que será usado nos espaçadores
    const activeSpacer = {
        width: dynamicWidth,
        height: configSpacer.height
    };
    const qrVerticalSafePadding = qrPosition.verticalSafetyPadding ?? qrPosition.safetyPadding ?? 0;
    const qrHorizontalSafePadding = qrPosition.horizontalSafetyPadding ?? qrPosition.safetyPadding ?? 0;
    const qrFlexRowGap = 6;
    const activeSafeSpacerWidth = activeSpacer.width + qrHorizontalSafePadding;
    const activeSafeSpacerHeight = activeSpacer.height + (qrVerticalSafePadding * 2);

    // --- FIM DA LÓGICA DINÂMICA ---

    // Espaçador que empurra o texto para o lado
    const getQrAvoidanceStyle = (itemId: string): React.CSSProperties | undefined => {
        if (!qrCodeOffsets || qrCodeOffsets[itemId] === undefined) return undefined;
        return {
            maxWidth: `calc(100% - ${activeSafeSpacerWidth + 12}px)`,
            boxSizing: 'border-box',
        };
    };

    const getQrAwareBlockStyle = (itemId: string): React.CSSProperties | undefined => {
        if (!qrCodeOffsets || qrCodeOffsets[itemId] === undefined) return undefined;
        return {
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr) auto',
            columnGap: '12px',
            alignItems: 'baseline',
            boxSizing: 'border-box',
            maxWidth: `calc(100% - ${activeSafeSpacerWidth + 12}px)`,
        };
    };

    const processedSkills = useMemo(() => {
        if (!skills || !Array.isArray(skills)) return [];
        try {
            return skills
                .map(skill => {
                    if (typeof skill !== 'string') return '';
                    const trimmed = skill.trim();
                    if (!trimmed) return '';
                    return trimmed;
                })
                .filter(skill => skill.length > 0);
        } catch (e) {
            console.error("Erro ao processar skills:", e);
            return [];
        }
    }, [skills]);

    const clean = (value: unknown) => String(value || '').trim();
    const renderableExperiences = (experiences || [])
        .filter(exp => clean(exp.jobTitle) || clean(exp.company) || clean(exp.description))
        .slice(0, MAX_PROFESSIONAL_EXPERIENCES);
    const renderableEducation = (education || []).filter(edu => clean(edu.degree) || clean(edu.institution));
    const renderableCourses = (courses || []).filter(course => clean(course.name) || clean(course.institution));
    const renderableLanguages = (languages || []).filter(lang => clean(lang.language));

    const shouldShowSection = (content: any, isArray = false) => {
        const hasContent = isArray
            ? (Array.isArray(content) && content.length > 0)
            : (content && typeof content === 'string' && content.trim().length > 0);

        if (hideEmptySections) return hasContent;
        if (isMeasurement) return hasContent;
        if (!isFirstPage) return hasContent;
        return hasContent || Boolean(isDemoMode);
    };

    // Verificadores de conteúdo para decidir entre Renderizar Full vs Placeholder
    const hasSummary = summary && summary.trim().length > 0;
    const hasExperiences = renderableExperiences.length > 0;
    const hasEducation = renderableEducation.length > 0;
    const hasCourses = renderableCourses.length > 0;
    const hasLanguages = renderableLanguages.length > 0;
    const hasSkills = processedSkills && processedSkills.length > 0;

    const isModern = style?.template === 'template-modern';

    // --- INÍCIO DA EDIÇÃO: Uso de safeProfilePic na lógica visual ---
    // Usamos a presença de safeProfilePic (ou personalInfo.profilePicture como fallback lógico inicial)
    // Mas para o render da imagem, usaremos safeProfilePic
    const hasActivePhoto = !!safeProfilePic || !!personalInfo?.profilePicture;

    const headerNameWidthStyle = (hasActivePhoto && isModern)
        ? { maxWidth: 'calc(100% - 170px)' }
        : { maxWidth: '100%' };
    // --- FIM DA EDIÇÃO ---

    const getMainStyle = () => {
        if (isFirstPage) {
            if (style?.template === 'template-minimalist') {
                return { marginTop: '28px' };
            }
            return { marginTop: isModern ? '0' : '4px' };
        }
        if (isModern) return { paddingTop: '60px' };
        return { marginTop: '0px', paddingTop: '30px' };
    };

    const containerClasses = [
        'resume-preview bg-white text-gray-900',
        style?.template,
        (!isMeasurement || isPrint) ? 'h-[1123px] min-h-[1123px] overflow-hidden relative' : '',
        (!isMeasurement && !isPrint) ? 'rounded-xl shadow-[0_20px_60px_-15px_rgba(0,0,0,0.4)] shadow-blue-900/10' : '',
        // Aplica o filtro blur se a proteção estiver ativa e a janela perder o foco
        (isBlurred && enableProtection) ? 'blur-xl transition-all duration-300' : 'transition-all duration-300',
    ].filter(Boolean).join(' ');

    const showQR = activeQrCount > 0;

    return (
        <div
            id="resume-preview"
            ref={previewRef}
            className={containerClasses}
            // APLICAÇÃO DA ESCALA INTELIGENTE (Smart Shrink)
            // O transform-origin top left garante que o encolhimento aconteça a partir do topo
            style={{
                // CORREÇÃO: Só aplica transform se a escala for diferente de 1
                transform: contentScale !== 1 ? `scale(${contentScale})` : undefined,
                transformOrigin: contentScale !== 1 ? 'top left' : undefined,
                // Se estiver escalando, precisamos garantir que a altura do container compense
                // para não ficar espaço branco excessivo embaixo, embora o overflow hidden corte.
                height: isPrint ? '1123px' : undefined
            }}
        >

            {/* --- CAMADA 3: BLOQUEIO DE IMPRESSÃO (CSS) --- */}
            <style>{`
        @media print {
            ${enableProtection ? `
                body {
                    visibility: hidden !important;
                    background: white !important;
                }
                body:before {
                    content: "Visualização protegida. Para baixar o PDF, finalize o pagamento no site.";
                    visibility: visible !important;
                    position: fixed;
                    top: 50%;
                    left: 50%;
                    transform: translate(-50%, -50%);
                    font-size: 20px;
                    font-weight: bold;
                    color: #333;
                    text-align: center;
                    width: 100%;
                }
                .resume-preview {
                    display: none !important;
                }
            ` : ''}
        }
      `}</style>

            {/* --- CAMADA 1: BLOQUEIO VISUAL (KEY LOGGER) --- */}
            {isHidingContent && enableProtection && (
                <div className="absolute inset-0 z-[100] bg-gray-100 flex flex-col items-center justify-center text-center p-8">
                    <svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mb-4"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>
                    <h3 className="text-xl font-bold text-gray-800">Proteção Ativa</h3>
                    <p className="text-gray-600 mt-2">O recurso de captura de tela está desabilitado na versão de demonstração.</p>
                </div>
            )}

            {isFirstPage && personalInfo && (
                <>
                    <div id="profile-pic-container" className={hasActivePhoto ? 'visible' : ''}>
                        {/* --- INÍCIO DA EDIÇÃO: Uso do safeProfilePic no src --- */}
                        {hasActivePhoto && <img id="profile-pic-img" src={safeProfilePic || personalInfo.profilePicture || ''} alt="Foto de Perfil" />}
                        {/* --- FIM DA EDIÇÃO --- */}
                    </div>
                    <header className={`pb-4 ${(style?.template === 'template-minimalist' || style?.template === 'template-modern' || style?.template === 'template-classic') && hasActivePhoto ? 'has-photo' : ''}`}>
                        <div className="flex justify-between items-start">
                            <div className="pr-4" style={headerNameWidthStyle}>
                                <h1 id="resume-name" className="font-bold">{personalInfo.name || (isDemoMode ? '' : 'Seu Nome')}</h1>
                                <h2 id="resume-job-title" className="font-medium text-gray-600 mt-1">{personalInfo.jobTitle || (isDemoMode ? '' : 'Cargo Desejado')}</h2>
                            </div>
                        </div>

                        <div id="contact-info" className="mt-3">
                            {personalInfo.email && <a href={`mailto:${personalInfo.email}`} id="resume-email-container" className="text-gray-700 hover:text-blue-600 transition-colors flex items-center gap-2"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" /><polyline points="22,6 12,13 2,6" /></svg><span id="resume-email" className="leading-none pt-0.5">{personalInfo.email}</span></a>}
                            {personalInfo.phone && <a href={`tel:${personalInfo.phone}`} id="resume-phone-container" className="text-gray-700 hover:text-blue-600 transition-colors flex items-center gap-2"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" /></svg><span id="resume-phone" className="leading-none pt-0.5">{personalInfo.phone}</span></a>}
                            {personalInfo.whatsappPhone && <a href={`https://wa.me/55${personalInfo.whatsappPhone.replace(/\D/g, '')}`} id="resume-whatsapp-container" className="text-gray-700 hover:text-green-600 transition-colors flex items-center gap-2"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" /></svg><span id="resume-whatsapp" className="leading-none pt-0.5">{personalInfo.whatsappPhone}</span></a>}
                            {personalInfo.address && <div id="resume-address-container" className="text-gray-700 flex items-center gap-2"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg><span id="resume-address" className="leading-none pt-0.5">{personalInfo.address}</span></div>}
                            {personalInfo.age && <div id="resume-age-container" className="text-gray-700 flex items-center gap-2"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10z" /><path d="M12 6v6l4 2" /></svg><span id="resume-age" className="leading-none pt-0.5">{personalInfo.age} anos</span></div>}
                            {personalInfo.maritalStatus && <div id="resume-marital-status-container" className="text-gray-700 flex items-center gap-2"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></svg><span id="resume-marital-status" className="leading-none pt-0.5">{personalInfo.maritalStatus}</span></div>}
                            {personalInfo.cnh && personalInfo.cnh !== 'Não possuo' && <div id="resume-cnh-container" className="text-gray-700 flex items-center gap-2"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9L1 16v5c0 .6.4 1 1 1h3c.6 0 1-.4 1-1v-1h12v1c0 .6.4 1 1 1zM2 16l1.5-4.5h11L16 16H2zm13 1v-1H5v1h10zm-1-4h.5c.3 0 .5-.2.5-.5s-.2-.5-.5-.5H14v1z" /></svg><span id="resume-cnh" className="leading-none pt-0.5">CNH: {personalInfo.cnh}</span></div>}
                        </div>
                    </header>
                </>
            )}

            <main className="space-y-4" style={getMainStyle()}>
                {shouldShowSection(summary) && (
                    hasSummary ? (
                        <section id="summary-section">
                            <h3 className="section-title">Resumo Profissional</h3>
                            {/*
                              text-left, e nao text-justify: a tela era o UNICO render que justificava.
                              O PNG e o PDF baixados (Konva), o PDF do servidor (pdfmake) e o DOCX saem
                              todos com borda direita irregular, entao justificar aqui mostrava ao
                              usuario um documento diferente do que ele baixa no clique seguinte.
                            */}
                            <div className="relative block">
                                <div id="resume-summary" className="text-gray-700 leading-relaxed block text-left" style={getQrAvoidanceStyle('summary-text')}>
                                    {summary}
                                </div>
                            </div>
                        </section>
                    ) : (
                        <CollapsedPlaceholder label="Resumo Profissional" hidden={hidePlaceholders} />
                    )
                )}

                {shouldShowSection(renderableExperiences, true) && (
                    hasExperiences ? (
                        <section id="experience-section">
                            <h3 className="section-title">Experiência Profissional</h3>
                            <div id="resume-experience-list" className="space-y-4">
                                {renderableExperiences.map((exp, index) => {
                                    const title = clean(exp.jobTitle) || clean(exp.company);
                                    const companyLine = clean(exp.jobTitle)
                                        ? [clean(exp.company), clean(exp.location)].filter(Boolean).join(' • ')
                                        : clean(exp.location);
                                    const dateLine = [clean(exp.startDate), clean(exp.endDate)].filter(Boolean).join(' - ');
                                    const blockId = exp.id || `imported-experience-${index}`;

                                    return (
                                    <div key={blockId} className="w-full relative block">
                                        <div className="flex justify-between items-baseline flex-wrap" style={getQrAwareBlockStyle(blockId)}>
                                            <div className="pr-4 min-w-0 flex-1">
                                                <h4 className="font-semibold">{title}</h4>
                                                {companyLine && <p className="text-gray-700">{companyLine}</p>}
                                            </div>
                                            {dateLine && <p className="text-xs text-gray-500 text-right whitespace-nowrap">{dateLine}</p>}
                                        </div>

                                        {clean(exp.description) && (
                                            <div className="relative block" style={getQrAvoidanceStyle(blockId)}>
                                                <p className="mt-1 text-gray-600 leading-relaxed text-left whitespace-pre-line">
                                                    {clean(exp.description)}
                                                </p>
                                            </div>
                                        )}
                                    </div>
                                    );
                                })}
                            </div>
                        </section>
                    ) : (
                        <CollapsedPlaceholder label="Experiência Profissional" hidden={hidePlaceholders} />
                    )
                )}

                {shouldShowSection(renderableEducation, true) && (
                    hasEducation ? (
                        <section id="education-section">
                            <h3 className="section-title">Formação Acadêmica</h3>
                            <div id="resume-education-list" className="space-y-2">
                                {renderableEducation.map((edu, index) => {
                                    const primary = clean(edu.degree) || clean(edu.institution);
                                    const secondary = clean(edu.degree) ? clean(edu.institution) : '';
                                    const dateLine = [clean(edu.startDate), clean(edu.endDate)].filter(Boolean).join(' - ');
                                    const blockId = edu.id || `imported-education-${index}`;

                                    return (
                                    <div key={blockId} className="w-full relative block">
                                        <div className="flex justify-between items-baseline flex-wrap" style={getQrAwareBlockStyle(blockId)}>
                                            <div className="pr-4 min-w-0 flex-1">
                                                <h4 className="font-semibold">{primary}</h4>
                                                {secondary && (
                                                    <p className="text-gray-700">{secondary}</p>
                                                )}
                                            </div>
                                            {dateLine && <p className="text-xs text-gray-500 text-right whitespace-nowrap">{dateLine}</p>}
                                        </div>
                                    </div>
                                    );
                                })}
                            </div>
                        </section>
                    ) : (
                        <CollapsedPlaceholder label="Formação Acadêmica" hidden={hidePlaceholders} />
                    )
                )}

                {shouldShowSection(renderableCourses, true) && (
                    hasCourses ? (
                        <section id="courses-section" className="w-full">
                            <h3 className="section-title">Cursos Complementares</h3>
                            <div id="resume-courses-list" className="space-y-2">
                                {renderableCourses.map((course, index) => {
                                    const primary = clean(course.name) || clean(course.institution);
                                    const secondary = clean(course.name) ? clean(course.institution) : '';
                                    const completionDate = clean(course.completionDate);
                                    const blockId = course.id || `imported-course-${index}`;

                                    return (
                                    <div key={blockId} className="w-full relative block">
                                        <div className="flex justify-between items-baseline flex-wrap" style={getQrAwareBlockStyle(blockId)}>
                                            <div className="pr-4 min-w-0 flex-1">
                                                <h4 className="font-semibold">{primary}</h4>
                                                {secondary && (
                                                    <p className="text-gray-700">{secondary}</p>
                                                )}
                                            </div>
                                            {completionDate && <p className="text-xs text-gray-500 text-right whitespace-nowrap">{completionDate}</p>}
                                        </div>
                                    </div>
                                    );
                                })}
                            </div>
                        </section>
                    ) : (
                        <CollapsedPlaceholder label="Cursos Complementares" hidden={hidePlaceholders} />
                    )
                )}

                {shouldShowSection(renderableLanguages, true) && (
                    hasLanguages ? (
                        <section id="languages-section">
                            <h3 className="section-title">Idiomas</h3>
                            <div id="resume-languages-list" className="w-full relative block" style={getQrAvoidanceStyle('languages-block')}>
                                {renderableLanguages.map(lang => (
                                    <div key={lang.id} className="inline-block mr-4 mb-2">
                                        <span className="font-semibold">{clean(lang.language)}{clean(lang.proficiency) ? ': ' : ''}</span>
                                        {clean(lang.proficiency) && <span className="text-gray-700">{clean(lang.proficiency)}</span>}
                                    </div>
                                ))}
                            </div>
                        </section>
                    ) : (
                        <CollapsedPlaceholder label="Idiomas" hidden={hidePlaceholders} />
                    )
                )}

                {shouldShowSection(processedSkills, true) && (
                    hasSkills ? (
                        <section id="skills-section">
                            <h3 className="section-title">Habilidades e Competências</h3>
                            <div id="resume-skills" className="w-full relative block" style={getQrAvoidanceStyle('skills-block')}>
                                {(style?.template === 'template-classic' || style?.template === 'template-minimalist') ? (
                                    <div className="text-gray-700 text-sm leading-relaxed">
                                        {processedSkills.map((skill, index) => (
                                            <span key={index} className="inline-block">
                                                {skill}
                                                {index < processedSkills.length - 1 && (
                                                    <span className="mx-2 font-bold text-gray-400">•</span>
                                                )}
                                            </span>
                                        ))}
                                    </div>
                                ) : (
                                    <div className="block">
                                        {processedSkills.map((skill, index) => (
                                            <span
                                                key={index}
                                                className="bg-gray-200 text-gray-800 text-sm font-semibold px-4 py-1 rounded-full inline-block mb-1 mr-2"
                                            >
                                                {skill}
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </section>
                    ) : (
                        <CollapsedPlaceholder label="Habilidades e Competências" hidden={hidePlaceholders} />
                    )
                )}

                {/* --- ESPAÇADOR DE SEGURANÇA INFERIOR --- */}
                {/* Só mostra quando NÃO há QR Code para evitar duplicação de espaçamento */}
                {!(isFirstPage && showQR) && (
                    <div
                        className="bottom-safety-spacer"
                        style={{
                            width: '100%',
                            height: '30px', // Margem de segurança menor quando não há QR
                            visibility: 'hidden',
                            pointerEvents: 'none',
                            display: 'block'
                        }}
                    />
                )}

                {/* --- PHANTOM SPACER (ESPAÇADOR FANTASMA) --- */}
                {/* Este bloco invisível garante que o texto "sinta" a presença do QR Code no fluxo do documento. */}
                {/* Se o texto crescer demais, ele empurra este bloco para baixo, estourando a altura da página */}
                {/* e acionando a lógica de "Smart Shrink" no App.tsx. */}
                {false && (
                    <div
                        className="legacy-disabled-spacer"
                        style={{
                            width: '100%',
                            // Altura = Altura do QR + Posição Bottom + Padding de Segurança
                            height: `${(qrPosition.bottom || 0) + qrVerticalSafePadding}px`,
                            clear: 'both', // Garante que fique abaixo de qualquer float
                            visibility: 'hidden', // Invisível visualmente
                            pointerEvents: 'none', // Não interfere em cliques
                            display: 'block' // Ocupa espaço físico
                        }}
                    />
                )}

            </main>

            {/* POSICIONAMENTO ABSOLUTO DO QR CODE (VISUAL) */}
            {isFirstPage && personalInfo && showQR && (
                <div style={{
                    position: 'absolute',
                    bottom: `${qrPosition.bottom}px`,
                    right: `${qrPosition.right}px`,
                    // USO DA LARGURA DINÂMICA
                    width: `${activeSpacer.width}px`,
                    zIndex: 50,
                    pointerEvents: 'none',
                    display: 'flex',
                    justifyContent: 'flex-end',
                    alignItems: 'flex-end',
                    backgroundColor: 'white',
                    padding: '0',
                    borderTopLeftRadius: '8px'
                }}>
                    <QRCodeComponent phone={qrCodePhone || ''} show={style?.showQRCode ?? false} linkedin={personalInfo.linkedin} showLinkedin={style?.showLinkedinQr ?? true} />
                </div>
            )}

            {/* CAMADA ATS INVISÍVEL - Texto estruturado para robôs ATS */}
            {isFirstPage && (
                <ATSHiddenLayer data={data} />
            )}
        </div>
    );
});

export default ResumePreview;
