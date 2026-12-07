// types.ts

export interface PersonalInfo {
  name: string;
  jobTitle: string;
  email: string;
  phone: string;
  whatsappPhone?: string; // Segundo número (WhatsApp) - usado no QR Code quando preenchido
  address: string;
  age: string;
  maritalStatus: string;
  cnh: string;
  linkedin?: string;
  profilePicture: string;
}

export interface Experience {
  id: string;
  jobTitle: string;
  company: string;
  location: string;
  startDate: string;
  endDate: string;
  description: string;
}

export interface Education {
  id: string;
  degree: string;
  institution: string;
  startDate: string;
  endDate: string;
}

export interface Course {
  id: string;
  name: string;
  institution: string;
  completionDate: string;
}

export interface Language {
  id: string;
  language: string;
  proficiency: 'Básico' | 'Intermediário' | 'Avançado' | 'Fluente' | '';
}

export interface Style {
  template: 'template-modern' | 'template-classic' | 'template-minimalist';
  color: string;
  showQRCode: boolean;
  showLinkedinQr?: boolean;
  /** Ausente nos currículos antigos; foto e QR mantêm suas dimensões. */
  fitToOnePage?: boolean;
  /** Ajustes independentes; 1/ausente preserva o tamanho original. */
  fontScale?: number;
  spacingScale?: number;
}

/**
 * QR Code extra de uma plataforma (GitHub, Instagram, Behance...), alem do WhatsApp e do
 * LinkedIn. `platform` e o id do catalogo (`shared/qrPlatforms.ts`); `url` ja vem normalizada.
 */
export interface QrLink {
  id: string;
  platform: string;
  url: string;
  /** Ausente mantém a exibição dos currículos existentes. Ocultar preserva o link. */
  enabled?: boolean;
}

export interface ResumeData {
  personalInfo: PersonalInfo;
  summary: string;
  experiences: Experience[];
  education: Education[];
  courses: Course[];
  languages: Language[];
  skills: string[];
  style: Style;
  /**
   * Opcional DE PROPOSITO e fora do `emptyResume()`: a chave entra no hash de "mesma versao"
   * (`resumeSnapshotKey`), e `[]` e diferente de ausente — injetar `[]` num curriculo antigo
   * faria uma versao ja paga parecer nao paga. Quem remove o ultimo item apaga a chave.
   */
  qrLinks?: QrLink[];
}

// Interface estendida para a paginação
export interface PageData extends Partial<ResumeData> {
  // Distância exata do topo do <main> até onde o QR Code começa.
  // Isso posiciona o espaçador fantasma.
  qrSpacerMarginTop?: number;
  qrCodeOffsets?: Record<string, number>;
}

/** 'canva': o motor do site desenhado no servidor (server/canva) - usado pelo bot do WhatsApp. */
export type PdfEngine = 'legacy' | 'new' | 'canva';

/** Formatos que o motor Canva gera no servidor. */
export type CanvaFileFormat = 'pdf' | 'png' | 'docx';
export type ResumeRenderEngine = 'legacy' | 'pdfmake' | 'canva';
export type PdfRenderSource = 'preview' | 'download' | 'admin' | 'fixture';
export type PaymentProduct = 'pdf' | 'pdf_plus_site';

export interface PdfRenderRequest {
  resume: ResumeData;
  /** Render pago pelo motor Canva: quais arquivos gerar (num unico resgate do renderToken). */
  formats?: CanvaFileFormat[];
  options?: {
    engine?: PdfEngine;
    includeDiagnostics?: boolean;
    persist?: boolean;
    source?: PdfRenderSource;
    renderToken?: string;
    watermark?: boolean;
  };
}

export interface PdfLayoutWarning {
  code: string;
  message: string;
  blockId?: string;
  page?: number;
}

export interface PdfLayoutBlockDiagnostic {
  id: string;
  type: string;
  page?: number;
  breakBefore?: boolean;
  protectedFromQr?: boolean;
}

export interface PdfRenderDiagnostics {
  engine: 'pdfmake';
  template: Style['template'];
  pages: number;
  source?: PdfRenderSource;
  watermarked: boolean;
  image: {
    included: boolean;
    source: 'none' | 'data-url' | 'local-asset';
    byteLength?: number;
  };
  qr: {
    enabled: boolean;
    count: number;
    safeZone: {
      width: number;
      height: number;
      bottom: number;
      right: number;
      cardWidth?: number;
      cardHeight?: number;
      horizontalPadding?: number;
      verticalPadding?: number;
    };
  };
  /** Como o espaco do cartao de QR foi reservado: so na pagina 1 ou em todas. */
  qrStrategy?: 'page-1-only' | 'reserve-all-pages';
  blocks: PdfLayoutBlockDiagnostic[];
  warnings: PdfLayoutWarning[];
  generatedAt: string;
}

export interface PdfRenderResult {
  pdfBase64: string;
  fileName: string;
  pageCount: number;
  byteLength: number;
  diagnostics: PdfRenderDiagnostics;
  watermarked: boolean;
  storagePath?: string;
  signedUrl?: string;
}

export interface Coupon {
  code: string;
  type: 'fixed' | 'percentage';
  value: number;
  maxUses: number;
  usageCount: number;
  maxUsesPerUser?: number;
  usedBy?: string[];
  isActive: boolean;
  pin?: string;
  commissionPerUse?: number;
  totalWithdrawn?: number;
}

export interface PaymentSession {
  paymentId: string;
  status: 'pending' | 'succeeded' | 'failed';
  amount: number;
  copyPasteCode?: string;
  qrCodeUrl?: string;
  couponCode?: string | null;
  userEmail?: string | null;
  externalReference?: string | null;
  statusSecret?: string | null;
  renderToken?: string | null;
  profileSetupToken?: string | null;
  product?: PaymentProduct;
  createdAt?: string;
}

export interface PaymentTransaction {
  id?: string;
  paymentId?: string | null;
  externalReference: string;
  status: 'pending' | 'succeeded' | 'failed';
  amount: number;
  customerName?: string | null;
  customerEmail?: string | null;
  couponCode?: string | null;
  resumeHash?: string | null;
  resumeSnapshot?: ResumeData | null;
  paymentMethod?: 'pix' | string;
  product?: 'pdf_only' | 'pdf_plus_site';
  approvedAt?: string | null;
  createdAt?: string;
}

export interface UserProfile {
  id: string;
  email: string;
  name?: string | null;
  avatarUrl?: string | null;
  authUserId?: string | null;
  pinSet: boolean;
  createdAt?: string;
}

export interface UserResume {
  id: string;
  profileId: string;
  paymentId?: string | null;
  resumeHash: string;
  resumeSnapshot: ResumeData;
  product: 'pdf_only' | 'pdf_plus_site';
  createdAt?: string;
}

export interface PublicResumeSite {
  id: string;
  profileId: string;
  resumeId?: string | null;
  slug?: string | null;
  isPublished: boolean;
  title?: string | null;
  bio?: string | null;
  about?: string | null;
  portfolioUrl?: string | null;
  linkedinUrl?: string | null;
  whatsappUrl?: string | null;
  themeColor?: string | null;
  resumeSnapshot?: ResumeData | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface ProfileSession {
  token: string;
  expiresAt: string;
  profile: UserProfile;
}

export interface StoreSetting {
  id?: string;
  key: string;
  value: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export type PortalNotificationType = 'info' | 'success' | 'warning' | 'error';

export interface UserNotification {
  id: string;
  profileId?: string | null;
  authUserId?: string | null;
  type: PortalNotificationType;
  title: string;
  message?: string | null;
  actionLabel?: string | null;
  actionUrl?: string | null;
  category: string;
  read: boolean;
  readAt?: string | null;
  createdAt: string;
}

export interface JobBaseSalary {
  currency: string;
  unitText: 'HOUR' | 'DAY' | 'WEEK' | 'MONTH' | 'YEAR';
  value?: number;
  minValue?: number;
  maxValue?: number;
}

export interface JobPost {
  id: string;
  title: string;
  company?: string | null;
  location?: string | null;
  workMode?: string | null;
  salary?: string | null;
  /** Employer-supplied amount, currency and payment period; never an estimate. */
  baseSalary?: JobBaseSalary;
  description?: string | null;
  applyUrl?: string | null;
  tags: string[];
  status: 'draft' | 'published' | 'archived';
  featured: boolean;
  publishedAt?: string | null;
  createdAt: string;
  updatedAt?: string;
  sourceName?: string;
  originName?: string | null;
  fetchedAt?: string;
  descriptionIsSnippet?: boolean;
  publicUrl?: string;
  validThrough?: string;
  locationDetails?: {addressLocality:string;addressRegion?:string;addressCountry:string;streetAddress?:string;postalCode?:string};
  applicantCountries?: string[];
  employmentType?: string;
  externalId?: string;
  sourceUrl?: string;
  category?: string;
  publicationDateIsOriginal?: boolean;
  /** Explicit source setting for this posting; separate from date evidence. */
  googleJobsAllowed?: boolean;
  descriptionNeedsLoading?: boolean;
  /** Server-only immutable source snapshot; omitted from public API projections. */
  sourceSnapshot?: string;
  /** Server-only digest of the full description, used to detect content changes. */
  descriptionHash?: string;
}

export interface SavedJob {
  id: string;
  profileId: string;
  jobId: string;
  createdAt: string;
}

export interface JobApplication {
  id: string;
  profileId: string;
  jobId: string;
  resumeId?: string | null;
  status: 'started' | 'applied' | 'viewed' | 'rejected' | 'hired';
  coverNote?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface UserPortalDashboard {
  access: 'account' | 'purchase';
  profile: UserProfile;
  resumes: UserResume[];
  site: PublicResumeSite | null;
  suggestedSlug: string;
  notifications: UserNotification[];
  jobs: JobPost[];
  savedJobs: SavedJob[];
  applications: JobApplication[];
}

export interface Lead {
  id?: string;
  name: string;
  email: string;
  phone?: string;
  age?: string;
  city?: string;
  jobTitle?: string;
  template?: Style['template'];
  generatedAt?: string;
  fullDataBackup?: ResumeData;
}

export interface BugReport {
  id?: string;
  description: string;
  images?: string[];
  userName?: string;
  userEmail?: string;
  userAgent?: string;
  url?: string;
  status: 'pending' | 'in_progress' | 'resolved';
  createdAt?: string;
}
