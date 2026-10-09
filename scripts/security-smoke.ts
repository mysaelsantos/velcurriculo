import createPixHandler, { requestOrigin } from '../api/create-pix-payment.js';
import paymentStatusHandler from '../api/get-payment-status.js';
import pdfPreviewHandler from '../api/pdf/preview.js';
import pdfRenderHandler from '../api/pdf/render.js';
import type { ResumeData } from '../types.js';
import fs from 'node:fs';

type Handler = (req: any, res: any) => Promise<unknown>;

const resume: ResumeData = {
  personalInfo: {
    name: 'Mariana Silva',
    jobTitle: 'Analista Administrativa',
    email: 'mariana@example.com',
    phone: '(11) 98888-7777',
    whatsappPhone: '',
    address: 'Sao Paulo, SP',
    age: '29',
    maritalStatus: 'Solteira',
    cnh: 'B',
    linkedin: '',
    profilePicture: ''
  },
  summary: 'Profissional com experiencia em rotinas administrativas.',
  experiences: [],
  education: [],
  courses: [],
  languages: [],
  skills: ['Excel', 'Atendimento'],
  style: {
    template: 'template-modern',
    color: '#002e9e',
    showQRCode: false,
    showLinkedinQr: false
  }
};

function responseRecorder() {
  const response = {
    statusCode: 200,
    body: undefined as unknown,
    headers: {} as Record<string, string>,
    setHeader(key: string, value: string) {
      this.headers[key] = value;
      return this;
    },
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(value: unknown) {
      this.body = value;
      return this;
    }
  };
  return response;
}

async function call(handler: Handler, req: Record<string, unknown>) {
  const res = responseRecorder();
  await handler(
    {
      headers: {},
      query: {},
      body: {},
      ...req
    },
    res
  );
  return res;
}

function assert(condition: unknown, message: string) {
  if (!condition) throw new Error(message);
}

const preview = await call(pdfPreviewHandler, {
  method: 'POST',
  body: { resume, options: { source: 'preview' } }
});
assert(preview.statusCode === 200, `Preview should return 200, got ${preview.statusCode}.`);
assert((preview.body as any).watermarked === true, 'Preview must always be watermarked.');

const renderWithoutToken = await call(pdfRenderHandler, {
  method: 'POST',
  body: { resume, options: { source: 'download' } }
});
assert(renderWithoutToken.statusCode === 403, `Render without token should return 403, got ${renderWithoutToken.statusCode}.`);

const statusWithoutSecret = await call(paymentStatusHandler, {
  method: 'POST',
  body: { paymentId: '123456' }
});
assert(statusWithoutSecret.statusCode === 401, `Payment status without statusSecret should return 401, got ${statusWithoutSecret.statusCode}.`);

const statusViaGet = await call(paymentStatusHandler, {
  method: 'GET',
  query: { paymentId: '123456' }
});
assert(statusViaGet.statusCode === 405, `Payment status via GET should return 405, got ${statusViaGet.statusCode}.`);

const pixWithoutSnapshot = await call(createPixHandler, {
  method: 'POST',
  body: { email: 'mariana@example.com', firstName: 'Mariana' }
});
assert(pixWithoutSnapshot.statusCode === 400, `Pix without resume snapshot should return 400, got ${pixWithoutSnapshot.statusCode}.`);

const pixEmailMismatch = await call(createPixHandler, {
  method: 'POST',
  body: { email: 'outro@example.com', firstName: 'Mariana', resume }
});
assert(pixEmailMismatch.statusCode === 400, `Pix with email mismatch should return 400, got ${pixEmailMismatch.statusCode}.`);

if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  const pixWithoutSupabase = await call(createPixHandler, {
    method: 'POST',
    body: { email: resume.personalInfo.email, firstName: 'Mariana', resume }
  });
  assert(pixWithoutSupabase.statusCode === 503, `Pix without Supabase server config should fail closed with 503, got ${pixWithoutSupabase.statusCode}.`);
}

const previousSupabaseUrl = process.env.SUPABASE_URL;
const previousSupabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const previousVercelEnv = process.env.VERCEL_ENV;
const previousNodeEnv = process.env.NODE_ENV;
const previousAppBaseUrl = process.env.APP_BASE_URL;
delete process.env.VERCEL_ENV;
delete process.env.NODE_ENV;
delete process.env.APP_BASE_URL;
assert(
  requestOrigin({ headers: { host: 'localhost:3000' } }) === 'http://localhost:3000',
  'Local Pix origin must use http for localhost fallback.'
);
assert(
  requestOrigin({ headers: { host: '127.0.0.1:3000' } }) === 'http://127.0.0.1:3000',
  'Local Pix origin must use http for 127.0.0.1 fallback.'
);
assert(
  requestOrigin({ headers: { 'x-forwarded-host': 'velcurriculo.com.br', 'x-forwarded-proto': 'https', host: 'internal' } }) === 'https://velcurriculo.com.br',
  'Forwarded production-like Pix origin must respect forwarded host/proto.'
);
process.env.APP_BASE_URL = 'https://velcurriculo.com.br/';
assert(
  requestOrigin({ headers: { host: 'localhost:3000' } }) === 'https://velcurriculo.com.br',
  'APP_BASE_URL must override inferred Pix origin and be normalized.'
);
process.env.SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role';
process.env.VERCEL_ENV = 'production';
delete process.env.APP_BASE_URL;
const previousConsoleError = console.error;
console.error = () => undefined;
const pixWithoutProductionBaseUrl = await call(createPixHandler, {
  method: 'POST',
  headers: { host: 'malicious.example' },
  body: { email: resume.personalInfo.email, firstName: 'Mariana', resume }
});
console.error = previousConsoleError;
assert(pixWithoutProductionBaseUrl.statusCode === 503, `Pix in production without APP_BASE_URL should fail with 503, got ${pixWithoutProductionBaseUrl.statusCode}.`);
if (previousSupabaseUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = previousSupabaseUrl;
if (previousSupabaseKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = previousSupabaseKey;
if (previousVercelEnv === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = previousVercelEnv;
if (previousNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previousNodeEnv;
if (previousAppBaseUrl === undefined) delete process.env.APP_BASE_URL; else process.env.APP_BASE_URL = previousAppBaseUrl;

const appSource = fs.readFileSync('App.tsx', 'utf8');
const adminSource = fs.readFileSync('components/AdminDashboardV2.tsx', 'utf8');
const myResumesSource = fs.readFileSync('components/MyResumesModal.tsx', 'utf8');
const couponsSource = fs.readFileSync('server/supabase/coupons.ts', 'utf8');
const pixModalSource = fs.readFileSync('components/PixModal.tsx', 'utf8');
const resumeFormSource = fs.readFileSync('components/ResumeForm.tsx', 'utf8');
const resumePreviewSource = fs.readFileSync('components/ResumePreview.tsx', 'utf8');
const legacyPaginatorSource = fs.readFileSync('services/legacyPreviewPaginator.ts', 'utf8');
const resumePdfSource = fs.readFileSync('server/pdf/resumePdf.ts', 'utf8');
const qrConfigSource = fs.readFileSync('config/qrConfig.ts', 'utf8');
const qrCodeSource = fs.readFileSync('components/QRCode.tsx', 'utf8');
const webhookSource = fs.readFileSync('api/mercadopago/webhook.ts', 'utf8');
const pdfPreviewSource = fs.readFileSync('components/PdfPreview.tsx', 'utf8');
const createPixSource = fs.readFileSync('api/create-pix-payment.ts', 'utf8');
const profileSource = fs.readFileSync('server/supabase/profiles.ts', 'utf8');
assert(!appSource.includes('onDownload={exportToPdf}'), 'MyResumesModal must not receive exportToPdf directly.');
assert(!fs.existsSync('components/AdminDashboard.tsx'), 'Legacy Firebase AdminDashboard must not stay in the compiled source tree.');
assert(!fs.existsSync('services/autoSetup.ts'), 'Legacy Firestore auto setup must not stay in the source tree.');
assert(!fs.existsSync('services/firebase.ts'), 'Firebase client service must not stay in the app after Supabase migration.');
assert(!adminSource.includes('../services/firebase') && !adminSource.includes('firebase/firestore') && !adminSource.includes('firebase/auth'), 'Active admin dashboard must not import Firebase.');
assert(!adminSource.includes('html-to-image') && !adminSource.includes('jspdf'), 'Active admin dashboard must not include browser PDF export dependencies.');
assert(!adminSource.includes('onSnapshot('), 'Active admin dashboard must not use Firestore realtime listeners.');
assert(!adminSource.includes('RefreshCcw') && !adminSource.includes('Atualizar'), 'Admin realtime sync must not expose manual refresh controls.');
assert(myResumesSource.includes('onRequestPaidDownload'), 'MyResumesModal must request paid download flow.');
assert(!appSource.includes('get-payment-status?'), 'Payment status must not send secrets in query string.');
assert(appSource.includes('pendingPaymentSnapshotKey'), 'App must preserve the Pix snapshot key while payment is pending.');
assert(!appSource.includes('resumeSnapshot: targetResume'), 'Pix session must not persist the full paid resume snapshot.');
assert(!pixModalSource.includes('resumeSnapshot?:'), 'PixModal storage type must stay metadata-only.');
assert(appSource.includes('setPendingPaymentResume(resumeForRestore)'), 'Pix restore must recover the paid resume from current/pending progress only after snapshot match.');
assert(appSource.includes("setPendingPaymentDownloadFormat(parsedSession.data?.downloadFormat || 'pdf')"), 'Pix restore must recover the requested paid download format.');
assert(appSource.includes('downloadFormat') && pixModalSource.includes('downloadFormat: data.downloadFormat ||'), 'Pix session must persist the requested paid download format.');
assert(appSource.includes("const requestedDownloadFormat = pixPaymentData?.downloadFormat || pendingPaymentDownloadFormat"), 'Payment success must prefer the restored Pix download format.');
assert(pixModalSource.includes('parsedSession.data?.paymentId !== paymentData.paymentId'), 'PixModal must not restore a different saved Pix over a newly created Pix.');
assert(pixModalSource.includes('!localStorage.getItem(STORAGE_KEY)'), 'PixModal must persist a new Pix after discarding an incompatible saved session.');
assert(appSource.includes('setPaidSnapshotKey(resolvedSnapshotKey)'), 'Payment success must authorize the Pix snapshot, not the mutable current resume.');
assert(appSource.includes('exportToPdf(paidResume, resolvedRenderToken, resolvedPaymentId)'), 'Payment success must download the paid snapshot.');
assert(!couponsSource.includes('falling back to non-atomic'), 'Coupon redemption must not fall back to non-atomic updates.');
assert(couponsSource.includes("status: 'failed'"), 'Coupon redemption failures must be surfaced to the transaction flow.');
assert(appSource.includes('setPaginatedData([freshResumeData])'), 'Starting edit mode must immediately replace demo paginated data.');
assert(appSource.includes('setCurrentStep(1)'), 'Starting edit mode must land on personal info instead of staying on the style/demo step.');
assert(!resumeFormSource.includes('onStartEditing();\n      setCurrentStep(currentStep + 1);'), 'ResumeForm must not race App state by advancing the step after starting edit mode.');
assert(appSource.includes('paginationTimer = setTimeout(() =>') && appSource.includes('calculatePagination(resumeData);'), 'Pagination must be recalculated after the measurement preview is rendered.');
assert(!appSource.includes('setPaginatedData([resumeData])'), 'Legacy preview must not publish an unpaginated full resume while measured pagination is pending.');
assert(appSource.includes('paginateLegacyPreview'), 'App legacy preview must use the shared measured paginator.');
assert(legacyPaginatorSource.includes('getBoundingClientRect') && legacyPaginatorSource.includes('measureQrSafeZone'), 'Legacy paginator must measure real DOM geometry and QR safe zone.');
assert(!appSource.includes('estimateCourseHeight') && !adminSource.includes('* 1.4') && !legacyPaginatorSource.includes('* 1.4'), 'Legacy pagination must not use rigid course estimates or artificial height multipliers.');
assert(!resumePreviewSource.includes('className="phantom-spacer"'), 'Phantom spacer must not influence legacy pagination.');
assert(qrConfigSource.includes("right: 40") && qrConfigSource.includes("bottom: 40"), 'Modern QR must stay inside the template content margins.');
assert(resumePreviewSource.includes('activeSafeSpacerWidth') && resumePreviewSource.includes('activeSpacer.width + qrHorizontalSafePadding'), 'QR side spacer must include horizontal safe-zone padding.');
assert(resumePreviewSource.includes('activeSafeSpacerHeight') && resumePreviewSource.includes('qrVerticalSafePadding * 2'), 'QR side spacer must include top and bottom safe-zone padding.');
assert((qrConfigSource.match(/verticalSafetyPadding: 14/g) || []).length === 3, 'QR vertical safe-zone padding must be standardized across templates.');
assert((qrConfigSource.match(/horizontalSafetyPadding: 18/g) || []).length === 3, 'QR horizontal safe-zone padding must be standardized across templates.');
assert(qrConfigSource.includes('spacer: { width: 178, height: 112 }'), 'QR spacer must match the visual card size instead of over-reserving vertical space.');
assert(resumePreviewSource.includes('activeQrCount === 1 ? 112'), 'Single-QR spacer must reserve a narrower side column.');
assert(resumePreviewSource.includes("display: 'grid'") && resumePreviewSource.includes('gridTemplateColumns') && !resumePreviewSource.includes('marginRight: `${activeSpacer.width + qrHorizontalSafePadding + qrFlexRowGap}px`'), 'Rows that reach the QR band must align dates with grid inside the float-constrained safe area, without double-reserving QR width.');
assert(qrCodeSource.includes("position: 'static'"), 'QRCode component must not override the outer safe-zone position with absolute CSS.');
assert(resumePdfSource.includes('horizontalSafetyPadding: 10.5') && resumePdfSource.includes('verticalSafetyPadding: 10.5'), 'New PDF engine must expose QR safe-zone padding converted from preview layout.');
assert(resumePdfSource.includes('cardWidth + QR_BOX.horizontalSafetyPadding') && resumePdfSource.includes('cardHeight + QR_BOX.verticalSafetyPadding'), 'New PDF engine diagnostics must distinguish the QR visual card from its protected safe zone.');
assert(resumePdfSource.includes('normalizeProfileImageBuffer') && resumePdfSource.includes("import sharp from 'sharp'"), 'New PDF engine must normalize profile images server-side instead of relying on browser rasterization.');
assert(resumePdfSource.includes('ALLOWED_ROOT_IMAGE_ASSETS') && resumePdfSource.includes("ALLOWED_ROOT_IMAGE_ASSETS.has(normalized.replace(/\\\\/g, '/'))"), 'Local profile images must be restricted to public assets or an explicit root allowlist.');
assert(!webhookSource.includes('return res.status(200).json({ ok: false })'), 'Webhook internal failures must be retryable instead of acknowledged as success.');
assert(!pdfPreviewSource.includes('1.35 * scale'), 'PDF.js preview must fit the A4 canvas width instead of rendering oversized and clipped.');
assert(pdfPreviewSource.includes('devicePixelRatio'), 'PDF.js preview should use devicePixelRatio for sharpness without changing CSS size.');
assert(resumePdfSource.includes('margin: [margins[0], 22, 0, 15]'), 'Modern pdfmake header must keep left/top padding instead of placing text at page origin.');
assert(resumePdfSource.includes('contactRows(resume)'), 'Modern pdfmake header contacts must use rows/columns instead of one overflowing line.');
assert(createPixSource.includes('normalizePaymentProduct(body.product)') && createPixSource.includes('SITE_ADDON_PRICE + validation.amount'), 'PDF + site price must be calculated by the backend, including coupon handling.');
assert(profileSource.includes("../security/pins.js") && fs.readFileSync('server/security/pins.ts','utf8').includes('timingSafeEqual'), 'Profile PIN must be hashed and verified with constant-time comparison.');
assert(profileSource.includes('RESERVED_SLUGS') && profileSource.includes('checkPublicSlugAvailability'), 'Public subdomain slugs must validate reserved names and uniqueness.');
assert(appSource.includes('publicSiteSlug') && appSource.includes('<PublicResumeSite slug={publicSiteSlug} />'), 'Wildcard subdomains must render the public resume site instead of the main app.');

console.log('security-smoke: preview watermark, render token, status secret and Pix snapshot checks passed');
