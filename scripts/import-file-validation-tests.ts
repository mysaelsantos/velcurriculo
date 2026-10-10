import {
  IMPORT_FILE_ACCEPT,
  getImportFileKind,
  getImportFileValidationError,
  getSupportedImageMimeType,
} from '../services/importFileValidation.js';
import { orderedPdfText } from '../shared/importPdfPages.js';

const ok = (condition: unknown, message: string) => {
  if (!condition) throw new Error(message);
};

const makeFile = (name: string, type = '', sizeBytes = 8) => (
  new File([new Uint8Array(sizeBytes)], name, { type })
);

const tests: Array<{ name: string; run: () => void | Promise<void> }> = [
  {
    name: 'aceita jpg por extensao mesmo sem MIME',
    run: () => {
      const file = makeFile('foto-curriculo.jpg');
      ok(getImportFileKind(file) === 'image', 'jpg sem MIME deveria ser imagem suportada');
      ok(getSupportedImageMimeType(file) === 'image/jpeg', 'jpg sem MIME deveria normalizar para image/jpeg');
      ok(getImportFileValidationError(file) === '', 'jpg sem MIME nao deveria falhar validacao');
    },
  },
  {
    name: 'bloqueia arquivo vazio',
    run: () => {
      const file = makeFile('curriculo.pdf', 'application/pdf', 0);
      ok(/Arquivo vazio/.test(getImportFileValidationError(file)), 'arquivo vazio deveria falhar cedo');
    },
  },
  {
    name: 'bloqueia .doc antigo com mensagem clara',
    run: () => {
      const file = makeFile('curriculo.doc', 'application/msword');
      ok(getImportFileKind(file) === 'legacy_doc', '.doc deveria ser classificado como legado');
      ok(/\.doc antigos/.test(getImportFileValidationError(file)), '.doc deveria orientar exportar como docx ou PDF');
    },
  },
  {
    name: 'bloqueia imagens nao suportadas',
    run: () => {
      const file = makeFile('carteira.heic', 'image/heic');
      ok(getImportFileKind(file) === 'unsupported_image', 'HEIC deveria ser imagem nao suportada');
      ok(/JPG, PNG ou WEBP/.test(getImportFileValidationError(file)), 'HEIC deveria sugerir formatos suportados');
    },
  },
  {
    name: 'aplica limite de tamanho',
    run: () => {
      const file = makeFile('curriculo.pdf', 'application/pdf', 11 * 1024 * 1024);
      ok(/ate 10 MB/.test(getImportFileValidationError(file)), 'arquivo acima de 10 MB deveria falhar cedo');
    },
  },
  {
    name: 'modo CTPS aceita somente PDF',
    run: () => {
      const file = makeFile('curriculo.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      ok(/PDF valido/.test(getImportFileValidationError(file, { pdfOnly: true })), 'modo pdfOnly deveria bloquear DOCX');
    },
  },
  {
    name: 'accept nao anuncia .doc nem image wildcard',
    run: () => {
      ok(!IMPORT_FILE_ACCEPT.includes('.doc,'), 'accept nao deveria incluir .doc antigo');
      ok(!IMPORT_FILE_ACCEPT.includes('image/*'), 'accept nao deveria aceitar qualquer imagem');
    },
  },
  {
    name: 'extracao textual de PDF cobre historicos maiores sem payload infinito',
    run: async () => {
      const pages:number[]=[];
      const text=await orderedPdfText({numPages:20,async getPage(page){pages.push(page);return {async getTextContent(){return {items:[{str:`Pagina ${page}`,width:60,transform:[1,0,0,1,0,0]}]};},cleanup(){}};}});
      ok(pages.length===12&&text.includes('Pagina 12')&&!text.includes('Pagina 13'),'PDF textual deveria processar ate 12 paginas');
      const long=await orderedPdfText({numPages:1,async getPage(){return {async getTextContent(){return {items:[{str:'a'.repeat(70000)}]};},cleanup(){}};}});
      ok(long.length===60000,'PDF textual deveria limitar texto extraido em 60000 caracteres');
      ok(text.startsWith('Pagina 1\n\nPagina 2\n\n'),'PDF textual deveria preservar layout e ordem por linhas');
    },
  },
];

for (const test of tests) {
  await test.run();
  console.log(`ok - ${test.name}`);
}

console.log(`Import file validation tests passed (${tests.length})`);
