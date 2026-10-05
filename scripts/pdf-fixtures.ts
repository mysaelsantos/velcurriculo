import { renderResumePdf } from '../server/pdf/resumePdf.js';
import type { ResumeData } from '../types.js';
import { readFileSync } from 'node:fs';

const base: ResumeData = {
  personalInfo: {
    name: 'Mariana Silva',
    jobTitle: 'Analista Administrativa',
    email: 'mariana@example.com',
    phone: '(11) 98888-7777',
    whatsappPhone: '(11) 97777-6666',
    address: 'São Paulo, SP',
    age: '29',
    maritalStatus: 'Solteira',
    cnh: 'B',
    linkedin: 'linkedin.com/in/mariana-silva',
    profilePicture: ''
  },
  summary: 'Profissional com experiência em rotinas administrativas, atendimento ao cliente, organização documental e apoio a equipes comerciais.',
  experiences: [
    {
      id: 'exp-1',
      jobTitle: 'Analista Administrativa',
      company: 'Empresa Exemplo',
      location: 'São Paulo',
      startDate: '01/2021',
      endDate: 'Atual',
      description: 'Atuação em controle de documentos, atendimento a clientes, elaboração de relatórios, conferência de dados e apoio ao fechamento mensal.'
    }
  ],
  education: [
    { id: 'edu-1', degree: 'Administração', institution: 'Universidade Exemplo', startDate: '2017', endDate: '2020' }
  ],
  courses: [
    { id: 'course-1', name: 'Excel Avançado', institution: 'Escola Exemplo', completionDate: '2022' }
  ],
  languages: [
    { id: 'lang-1', language: 'Inglês', proficiency: 'Intermediário' }
  ],
  skills: ['Excel', 'Atendimento ao Cliente', 'Organização', 'Relatórios', 'Comunicação'],
  style: {
    template: 'template-modern',
    color: '#002e9e',
    showQRCode: true,
    showLinkedinQr: true
  }
};

const longText = Array.from({ length: 18 }, (_, index) =>
  `Responsável por atividade ${index + 1}, com acompanhamento de indicadores, documentação de processos e comunicação com diferentes áreas da empresa.`
).join('\n');

const fixtures: Array<{
  name: string;
  resume: ResumeData;
  watermark?: boolean;
  expectExternalImageBlocked?: boolean;
  expectImageIncluded?: boolean;
  expectedImageSource?: 'none' | 'data-url' | 'local-asset';
  expectNoLanguageBlocks?: boolean;
  forbiddenBlockTypes?: string[];
  expectedQrRight?: number;
  expectedQrBottom?: number;
  expectedQrCount?: number;
  expectedQrWidthRange?: [number, number];
  expectedQrHeightRange?: [number, number];
}> = [
  {
    name: 'short-modern-two-qr',
    resume: base,
    expectedQrRight: 30,
    expectedQrBottom: 30,
    expectedQrCount: 2,
    // 144 = doubleSpacerWidth(133.5) + 10.5 de folga lateral. Quem manda aqui e o spacer: o
    // cartao desenhado tem 126 (2 * (54 + 9 de padding)), menos que ele. Antes a formula do
    // cartao declarava 137 por somar um `gap` que o desenho nao tem — ver `qrSafeZone`.
    expectedQrWidthRange: [144, 144],
    expectedQrHeightRange: [105, 105]
  },
  { name: 'preview-watermarked', resume: base, watermark: true },
  {
    name: 'profile-photo-normalized',
    resume: {
      ...base,
      personalInfo: { ...base.personalInfo, profilePicture: '/perfil.png' }
    },
    expectImageIncluded: true,
    expectedImageSource: 'local-asset'
  },
  {
    name: 'external-image-blocked',
    resume: {
      ...base,
      personalInfo: { ...base.personalInfo, profilePicture: 'https://example.com/avatar.png' }
    },
    expectExternalImageBlocked: true
  },
  {
    name: 'root-local-image-not-allowlisted',
    resume: {
      ...base,
      personalInfo: { ...base.personalInfo, profilePicture: '/not-allowlisted-admin-icon.png' }
    },
    expectImageIncluded: false,
    expectedImageSource: 'none'
  },
  {
    name: 'classic-no-photo-one-qr',
    resume: {
      ...base,
      style: { ...base.style, template: 'template-classic', showLinkedinQr: false },
      personalInfo: { ...base.personalInfo, profilePicture: '', linkedin: '' }
    },
    expectedQrRight: 45,
    expectedQrBottom: 37.5,
    expectedQrCount: 1,
    expectedQrWidthRange: [94, 95],
    expectedQrHeightRange: [105, 105]
  },
  {
    name: 'blank-language-does-not-render-section',
    resume: {
      ...base,
      languages: [{ id: 'blank-lang', language: '', proficiency: '' }]
    },
    expectNoLanguageBlocks: true
  },
  {
    name: 'compact-imported-empty-fields',
    resume: {
      ...base,
      summary: '',
      experiences: [
        {
          id: 'exp-no-description',
          jobTitle: 'Fundador & Desenvolvedor Lead',
          company: 'Vel Curriculo',
          location: 'Nova Serrana, MG',
          startDate: 'Jan 2023',
          endDate: 'Atual',
          description: ''
        },
        {
          id: 'exp-empty',
          jobTitle: '',
          company: '',
          location: '',
          startDate: '',
          endDate: '',
          description: ''
        }
      ],
      education: [
        { id: 'edu-institution-only', degree: '', institution: 'Faculdade Tecnologica', startDate: '2020', endDate: '2024' },
        { id: 'edu-empty', degree: '', institution: '', startDate: '', endDate: '' }
      ],
      courses: [
        { id: 'course-institution-only', name: '', institution: 'AWS Training', completionDate: '2024' },
        { id: 'course-empty', name: '', institution: '', completionDate: '' }
      ],
      languages: [{ id: 'blank-lang', language: '', proficiency: '' }],
      skills: [],
      style: { ...base.style, showQRCode: false, showLinkedinQr: false }
    },
    expectNoLanguageBlocks: true,
    forbiddenBlockTypes: ['summary', 'languages', 'skills']
  },
  {
    name: 'minimalist-long',
    resume: {
      ...base,
      style: { ...base.style, template: 'template-minimalist', showQRCode: false, showLinkedinQr: false },
      experiences: Array.from({ length: 8 }, (_, index) => ({
        ...base.experiences[0],
        id: `exp-long-${index}`,
        jobTitle: `Cargo ${index + 1}`,
        description: longText
      })),
      skills: Array.from({ length: 30 }, (_, index) => `Competência ${index + 1}`)
    }
  }
];

const pdfRendererSource = readFileSync('server/pdf/resumePdf.ts', 'utf8');
if (pdfRendererSource.includes("|| 'Cargo Desejado'") || pdfRendererSource.includes("|| 'Seu Nome'")) {
  throw new Error('PDF final nao deve renderizar placeholders de cabecalho quando nome/cargo estiverem vazios.');
}

for (const fixture of fixtures) {
  const result = await renderResumePdf({
    resume: fixture.resume,
    options: { source: 'fixture', includeDiagnostics: true, watermark: fixture.watermark }
  });

  if (result.byteLength <= 1000) {
    throw new Error(`Fixture ${fixture.name} generated a suspiciously small PDF.`);
  }

  if (result.diagnostics.qr.enabled && result.diagnostics.qr.safeZone.height <= 0) {
    throw new Error(`Fixture ${fixture.name} did not reserve a QR safe zone.`);
  }

  if (fixture.expectedQrRight && result.diagnostics.qr.safeZone.right !== fixture.expectedQrRight) {
    throw new Error(`Fixture ${fixture.name} reported QR right ${result.diagnostics.qr.safeZone.right}, expected ${fixture.expectedQrRight}.`);
  }

  if (fixture.expectedQrBottom && result.diagnostics.qr.safeZone.bottom !== fixture.expectedQrBottom) {
    throw new Error(`Fixture ${fixture.name} reported QR bottom ${result.diagnostics.qr.safeZone.bottom}, expected ${fixture.expectedQrBottom}.`);
  }

  if (fixture.expectedQrCount !== undefined && result.diagnostics.qr.count !== fixture.expectedQrCount) {
    throw new Error(`Fixture ${fixture.name} reported QR count ${result.diagnostics.qr.count}, expected ${fixture.expectedQrCount}.`);
  }

  if (fixture.expectedQrWidthRange) {
    const [min, max] = fixture.expectedQrWidthRange;
    const width = result.diagnostics.qr.safeZone.width;
    if (width < min || width > max) {
      throw new Error(`Fixture ${fixture.name} reported QR safe width ${width}, expected ${min}-${max}.`);
    }
  }

  if (fixture.expectedQrHeightRange) {
    const [min, max] = fixture.expectedQrHeightRange;
    const height = result.diagnostics.qr.safeZone.height;
    if (height < min || height > max) {
      throw new Error(`Fixture ${fixture.name} reported QR safe height ${height}, expected ${min}-${max}.`);
    }
  }

  if (result.diagnostics.qr.enabled) {
    const { cardWidth, width, horizontalPadding, verticalPadding } = result.diagnostics.qr.safeZone;
    if (!cardWidth || width <= cardWidth) {
      throw new Error(`Fixture ${fixture.name} did not expose a QR horizontal safe zone wider than the visual card.`);
    }
    if (horizontalPadding !== 10.5 || verticalPadding !== 10.5) {
      throw new Error(`Fixture ${fixture.name} has unexpected QR safe padding.`);
    }
  }

  if (fixture.expectNoLanguageBlocks && result.diagnostics.blocks.some(block => block.type === 'languages')) {
    throw new Error(`Fixture ${fixture.name} rendered an empty language section.`);
  }

  for (const blockType of fixture.forbiddenBlockTypes || []) {
    if (result.diagnostics.blocks.some(block => block.type === blockType)) {
      throw new Error(`Fixture ${fixture.name} rendered forbidden empty section ${blockType}.`);
    }
  }

  if (fixture.watermark && !result.watermarked) {
    throw new Error(`Fixture ${fixture.name} should be watermarked.`);
  }

  if (fixture.expectImageIncluded !== undefined && result.diagnostics.image.included !== fixture.expectImageIncluded) {
    throw new Error(`Fixture ${fixture.name} reported image included=${result.diagnostics.image.included}, expected ${fixture.expectImageIncluded}.`);
  }

  if (fixture.expectedImageSource && result.diagnostics.image.source !== fixture.expectedImageSource) {
    throw new Error(`Fixture ${fixture.name} reported image source ${result.diagnostics.image.source}, expected ${fixture.expectedImageSource}.`);
  }

  if (fixture.expectExternalImageBlocked && !result.diagnostics.warnings.some(warning => warning.code === 'external_image_blocked')) {
    throw new Error(`Fixture ${fixture.name} did not block the external image.`);
  }

  console.log(`${fixture.name}: ${result.pageCount} page(s), ${result.byteLength} bytes`);
}
