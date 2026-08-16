import type { PageData, ResumeData } from '../types';
import { QR_CONFIG } from '../config/qrConfig';
import { A4_HEIGHT_PX, A4_WIDTH_PX } from './resumeLayout';
import { MAX_PROFESSIONAL_EXPERIENCES } from '../shared/resumeLimits';

type ListSection = 'experiences' | 'education' | 'courses';
type WholeSection = 'summary' | 'languages' | 'skills';
type SectionKey = ListSection | WholeSection;

interface Unit {
    id: string;
    section: SectionKey;
    data: any;
    sectionTop: number;
    titleExtra: number;
    contentTop: number;
    contentBottom: number;
    contentHeight: number;
    flowHeight: number;
}

interface SafeZone {
    left: number;
    right: number;
    top: number;
    bottom: number;
}

export interface LegacyPaginationDiagnostics {
    measuredBlocks: Array<{
        id: string;
        section: SectionKey;
        top: number;
        bottom: number;
        flowHeight: number;
    }>;
    pageCount: number;
    breaks: Array<{ before: string; reason: string }>;
    qrSafeZone?: SafeZone;
}

export interface LegacyPaginationResult {
    pages: PageData[];
    diagnostics: LegacyPaginationDiagnostics;
}

const A4_HEIGHT = A4_HEIGHT_PX;
const DEFAULT_PAGE_BOTTOM_PADDING = 50;
const QR_VERTICAL_NEAR_MISS_PADDING = 8;
const QR_RESTRICTED_FLOW_EXTRA_PADDING = 32;

const CONTINUATION_TOP_BY_TEMPLATE: Record<ResumeData['style']['template'], number> = {
    'template-modern': 60,
    'template-classic': 70,
    'template-minimalist': 70,
};

const emptyPage = (resume: ResumeData, isFirstPage: boolean): PageData => ({
    personalInfo: isFirstPage ? resume.personalInfo : undefined,
    style: resume.style,
    summary: '',
    experiences: [],
    education: [],
    courses: [],
    languages: [],
    skills: [],
    qrCodeOffsets: {},
});

const pageHasContent = (page: PageData) => Boolean(
    page.summary ||
    (page.experiences && page.experiences.length > 0) ||
    (page.education && page.education.length > 0) ||
    (page.courses && page.courses.length > 0) ||
    (page.languages && page.languages.length > 0) ||
    (page.skills && page.skills.length > 0)
);

const pageHasSection = (page: PageData, section: SectionKey) => {
    const value = page[section] as any;
    return Array.isArray(value) ? value.length > 0 : Boolean(value);
};

const relativeRect = (rootRect: DOMRect, element?: Element | null) => {
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    return {
        left: rect.left - rootRect.left,
        right: rect.right - rootRect.left,
        top: rect.top - rootRect.top,
        bottom: rect.bottom - rootRect.top,
        width: rect.width,
        height: rect.height,
    };
};

const pushUnitToPage = (page: PageData, unit: Unit) => {
    if (unit.section === 'summary') {
        page.summary = unit.data;
        return;
    }
    if (unit.section === 'languages' || unit.section === 'skills') {
        (page[unit.section] as any) = unit.data;
        return;
    }
    ((page[unit.section] as any[]) || []).push(unit.data);
};

const extractUnits = (previewEl: HTMLElement, resume: ResumeData): Unit[] => {
    const rootRect = previewEl.getBoundingClientRect();
    const pending: Omit<Unit, 'flowHeight'>[] = [];

    const addUnit = (section: SectionKey, id: string, data: any, sectionEl: Element, contentEl: Element) => {
        const sectionRect = relativeRect(rootRect, sectionEl);
        const contentRect = relativeRect(rootRect, contentEl);
        if (!sectionRect || !contentRect) return;

        const titleExtra = Math.max(0, contentRect.top - sectionRect.top);
        pending.push({
            id,
            section,
            data,
            sectionTop: sectionRect.top,
            titleExtra,
            contentTop: contentRect.top,
            contentBottom: contentRect.bottom,
            contentHeight: contentRect.height,
        });
    };

    const summarySection = previewEl.querySelector('#summary-section');
    const summaryContent = previewEl.querySelector('#resume-summary');
    if (resume.summary && summarySection && summaryContent) {
        addUnit('summary', 'summary-text', resume.summary, summarySection, summaryContent);
    }

    const addList = <K extends ListSection>(section: K, sectionId: string, listId: string, items: ResumeData[K]) => {
        const sectionEl = previewEl.querySelector(`#${sectionId}`);
        const listEl = previewEl.querySelector(`#${listId}`);
        if (!sectionEl || !listEl || !items || items.length === 0) return;
        Array.from(listEl.children).forEach((child, index) => {
            const data = items[index];
            if (!data) return;
            addUnit(section, (data as any).id, data, sectionEl, child);
        });
    };

    addList('experiences', 'experience-section', 'resume-experience-list', resume.experiences.slice(0, MAX_PROFESSIONAL_EXPERIENCES));
    addList('education', 'education-section', 'resume-education-list', resume.education);
    addList('courses', 'courses-section', 'resume-courses-list', resume.courses);

    const languageSection = previewEl.querySelector('#languages-section');
    const languageContent = previewEl.querySelector('#resume-languages-list');
    if (resume.languages?.length && languageSection && languageContent) {
        addUnit('languages', 'languages-block', resume.languages, languageSection, languageContent);
    }

    const skillsSection = previewEl.querySelector('#skills-section');
    const skillsContent = previewEl.querySelector('#resume-skills');
    if (resume.skills?.length && skillsSection && skillsContent) {
        addUnit('skills', 'skills-block', resume.skills, skillsSection, skillsContent);
    }

    return pending.map((unit, index) => {
        const next = pending[index + 1];
        const flowEnd = next
            ? (next.section === unit.section ? next.contentTop : next.sectionTop)
            : unit.contentBottom;
        return {
            ...unit,
            flowHeight: Math.max(unit.contentHeight, flowEnd - unit.contentTop),
        };
    });
};

const measureQrSafeZone = (previewEl: HTMLElement, resume: ResumeData): SafeZone | undefined => {
    const qrPhone = resume.personalInfo?.whatsappPhone || resume.personalInfo?.phone;
    const hasWhatsappQr = Boolean(qrPhone && resume.style.showQRCode);
    const hasLinkedinQr = Boolean(resume.personalInfo?.linkedin && (resume.style.showLinkedinQr ?? true));
    if (!hasWhatsappQr && !hasLinkedinQr) return undefined;

    const templateKey = resume.style.template || 'template-modern';
    const qrConfig = QR_CONFIG.positions[templateKey] || QR_CONFIG.positions['template-modern'];
    const fallbackSpacer = qrConfig.overrideSpacer || QR_CONFIG.spacer;
    const activeQrCount = (hasWhatsappQr ? 1 : 0) + (hasLinkedinQr ? 1 : 0);
    const cardWidth = activeQrCount === 1 ? 112 : fallbackSpacer.width;

    // Do not depend on the rendered QR card height here. During measurement,
    // QR/icon images may still be decoding, which shifts the measured card by
    // a few pixels and causes intermittent safe-zone misses.
    const card = {
        left: A4_WIDTH_PX - qrConfig.right - cardWidth,
        right: A4_WIDTH_PX - qrConfig.right,
        top: A4_HEIGHT - qrConfig.bottom - fallbackSpacer.height,
        bottom: A4_HEIGHT - qrConfig.bottom,
    };
    const horizontalPadding = qrConfig.horizontalSafetyPadding ?? qrConfig.safetyPadding ?? 0;
    const verticalPadding = qrConfig.verticalSafetyPadding ?? qrConfig.safetyPadding ?? 0;

    return {
        left: card.left - horizontalPadding,
        right: card.right + horizontalPadding,
        top: card.top - verticalPadding,
        bottom: card.bottom + verticalPadding,
    };
};

export const paginateLegacyPreview = (resume: ResumeData, measurementContainer: HTMLElement): LegacyPaginationResult => {
    const previewEl = measurementContainer.querySelector('.resume-preview') as HTMLElement | null;
    if (!previewEl) {
        return {
            pages: [resume],
            diagnostics: { measuredBlocks: [], pageCount: 1, breaks: [] },
        };
    }

    const units = extractUnits(previewEl, resume);
    if (units.length === 0) {
        return {
            pages: [resume],
            diagnostics: { measuredBlocks: [], pageCount: 1, breaks: [] },
        };
    }

    const templateKey = resume.style.template || 'template-modern';
    const continuationTop = CONTINUATION_TOP_BY_TEMPLATE[templateKey] ?? 70;
    const pageBottomLimit = A4_HEIGHT - DEFAULT_PAGE_BOTTOM_PADDING;
    const qrSafeZone = measureQrSafeZone(previewEl, resume);
    const pages: PageData[] = [];
    const breaks: LegacyPaginationDiagnostics['breaks'] = [];
    let currentPageIndex = 0;
    let currentPage = emptyPage(resume, true);
    let currentY = units[0].sectionTop;

    const startNewPage = (before: string, reason: string) => {
        if (currentPageIndex === 0 || pageHasContent(currentPage)) {
            pages.push(currentPage);
        }
        breaks.push({ before, reason });
        currentPageIndex += 1;
        currentPage = emptyPage(resume, false);
        currentY = continuationTop;
    };

    for (const unit of units) {
        const needsSectionTitle = !pageHasSection(currentPage, unit.section);
        let requiredHeight = unit.flowHeight + (needsSectionTitle ? unit.titleExtra : 0);
        const projectedContentTopBeforeBreak = currentY + (needsSectionTitle ? unit.titleExtra : 0);
        const projectedFlowBottomBeforeBreak = projectedContentTopBeforeBreak + unit.flowHeight;
        const willUseQrRestrictedWidth = currentPageIndex === 0 &&
            qrSafeZone &&
            projectedContentTopBeforeBreak < qrSafeZone.bottom &&
            projectedFlowBottomBeforeBreak > qrSafeZone.top - QR_VERTICAL_NEAR_MISS_PADDING;
        const restrictedWidthCouldOverflowBottom = Boolean(
            willUseQrRestrictedWidth &&
            projectedFlowBottomBeforeBreak + QR_RESTRICTED_FLOW_EXTRA_PADDING > pageBottomLimit
        );

        const exceedsFirstPageMeasuredBottom = currentPageIndex === 0 &&
            pageHasContent(currentPage) &&
            unit.contentBottom > pageBottomLimit;

        if ((currentY + requiredHeight > pageBottomLimit || exceedsFirstPageMeasuredBottom || restrictedWidthCouldOverflowBottom) && pageHasContent(currentPage)) {
            startNewPage(unit.id, 'page-bottom');
            requiredHeight = unit.flowHeight + unit.titleExtra;
        }

        const projectedContentTop = currentY + (!pageHasSection(currentPage, unit.section) ? unit.titleExtra : 0);
        const projectedContentBottom = projectedContentTop + unit.contentHeight;
        const projectedFlowBottom = projectedContentTop + unit.flowHeight;
        const projectedOverlapsQrY = currentPageIndex === 0 &&
            qrSafeZone &&
            projectedContentTop < qrSafeZone.bottom &&
            Math.max(projectedContentBottom, projectedFlowBottom) > qrSafeZone.top - QR_VERTICAL_NEAR_MISS_PADDING;
        const measuredOverlapsQrY = currentPageIndex === 0 &&
            qrSafeZone &&
            unit.contentTop < qrSafeZone.bottom &&
            Math.max(unit.contentBottom, unit.contentTop + unit.flowHeight) > qrSafeZone.top - QR_VERTICAL_NEAR_MISS_PADDING;

        if ((projectedOverlapsQrY || measuredOverlapsQrY) && qrSafeZone) {
            currentPage.qrCodeOffsets = currentPage.qrCodeOffsets || {};
            currentPage.qrCodeOffsets[unit.id] = Math.max(0, qrSafeZone.top - projectedContentTop);
        }

        pushUnitToPage(currentPage, unit);
        currentY += requiredHeight;
    }

    if (currentPageIndex === 0 || pageHasContent(currentPage)) {
        pages.push(currentPage);
    }

    const finalPages = pages.filter((page, index) => index === 0 || pageHasContent(page));

    return {
        pages: finalPages.length > 0 ? finalPages : [resume],
        diagnostics: {
            measuredBlocks: units.map(unit => ({
                id: unit.id,
                section: unit.section,
                top: Math.round(unit.contentTop),
                bottom: Math.round(unit.contentBottom),
                flowHeight: Math.round(unit.flowHeight),
            })),
            pageCount: finalPages.length || 1,
            breaks,
            qrSafeZone,
        },
    };
};
