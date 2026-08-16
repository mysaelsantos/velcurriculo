import { escapeXml, stripInvalidXmlChars } from '../shared/xmlText.js';
import { resumeFileName, resumeFileSlug } from '../shared/resumeFileName.js';

const failures: string[] = [];
const fail = (message: string) => {
  failures.push(message);
  console.log(`  FALHA: ${message}`);
};

// A6 — caracteres de controle nao podem chegar ao word/document.xml.
console.log('A6: caracteres de controle no XML do DOCX');
{
  const controles = [0x00, 0x01, 0x07, 0x08, 0x0b, 0x0c, 0x0e, 0x1f];
  const preservar = ['\t', '\n', '\r'];

  for (const codigo of controles) {
    const entrada = `Maria${String.fromCharCode(codigo)}Souza`;
    const saida = escapeXml(entrada);
    if (saida.includes(String.fromCharCode(codigo))) {
      fail(`U+${codigo.toString(16).padStart(4, '0').toUpperCase()} sobreviveu ao escapeXml.`);
    }
    if (saida !== 'MariaSouza') fail(`U+${codigo.toString(16)} deveria sumir sem levar texto junto, veio "${saida}".`);
  }
  console.log(`  ${controles.length} controles ilegais removidos`);

  for (const char of preservar) {
    if (!stripInvalidXmlChars(`a${char}b`).includes(char)) {
      fail(`${JSON.stringify(char)} e valido em XML e nao pode ser removido.`);
    }
  }
  console.log('  tab, LF e CR preservados');

  // As cinco entidades continuam escapadas.
  const marcado = escapeXml('</w:t> & <tag attr="x" other=\'y\'>');
  const esperado = '&lt;/w:t&gt; &amp; &lt;tag attr=&quot;x&quot; other=&apos;y&apos;&gt;';
  if (marcado !== esperado) fail(`escape de markup mudou: "${marcado}"`);
  console.log('  injecao de markup segue escapada');
}

// A8 — nome de arquivo unico e valido nos tres pontos de download.
console.log('\nA8: nome de arquivo');
{
  const casos: Array<[unknown, string]> = [
    ['João Ávila', 'curriculo-joao-avila.pdf'],
    ['Ana / Maria: Souza', 'curriculo-ana-maria-souza.pdf'],
    ['  ', 'curriculo-profissional.pdf'],
    ['', 'curriculo-profissional.pdf'],
    [undefined, 'curriculo-profissional.pdf'],
    [null, 'curriculo-profissional.pdf'],
    ['Zoë Müller-Strauß', 'curriculo-zoe-muller-strauss.pdf'],
    ['...', 'curriculo-profissional.pdf'],
    ['CON', 'curriculo-con.pdf']
  ];

  for (const [entrada, esperado] of casos) {
    const saida = resumeFileName(entrada, 'pdf');
    const rotulo = entrada === undefined ? 'undefined' : JSON.stringify(entrada);
    console.log(`  ${rotulo.padEnd(22)} -> ${saida}`);
    if (saida !== esperado) fail(`${rotulo}: esperava ${esperado}, veio ${saida}.`);
  }

  // Caracteres proibidos em nome de arquivo no Windows.
  const proibidos = /[<>:"/\\|?*]/;
  for (const nome of ['Ana / Maria: Souza', 'a\\b|c?d*e', 'x<y>z"w']) {
    if (proibidos.test(resumeFileName(nome, 'docx'))) fail(`"${nome}" gerou nome com caractere invalido.`);
  }
  console.log('  nenhum caractere invalido para o sistema de arquivos');

  if (resumeFileSlug('Ana') === resumeFileSlug('')) fail('o slug de nome vazio colide com um nome real.');
  if (resumeFileName('Ana', 'docx') !== 'curriculo-ana.docx') fail('extensao docx incorreta.');
}

// A10 — todo shapetype referenciado precisa estar declarado no pacote.
console.log('\nA10: declaracao dos shapetypes VML');
{
  const { buildCanvasDocument } = await import('../services/canvaDocument.js');
  const { createCanvaDocxBlob } = await import('../services/canvaDocxExport.js');
  const { unzipSync, strFromU8 } = await import('fflate');
  const { loadDocxTestFontAssets } = await import('./canva-docx-test-fonts.js');
  const fontAssets = loadDocxTestFontAssets();

  const resume = {
    personalInfo: {
      name: 'Mariana Silva', jobTitle: 'Analista', email: 'm@e.com', phone: '(11) 98888-7777',
      whatsappPhone: '', address: 'SP', age: '', maritalStatus: '', cnh: '', linkedin: '', profilePicture: ''
    },
    summary: 'Resumo.',
    experiences: [{ id: 'e1', jobTitle: 'Analista', company: 'Empresa', location: 'SP', startDate: '2021', endDate: 'Atual', description: 'Descricao.' }],
    education: [], courses: [], languages: [], skills: [],
    style: { template: 'template-modern', color: '#002e9e', showQRCode: false, showLinkedinQr: false }
  } as never;

  const documentModel = buildCanvasDocument(resume);
  const fundos = documentModel.pages.map(() => 'data:image/png;base64,iVBORw0KGgo=');
  // `textLayer: false` remove a camada de texto: a imagem de fundo continua e o shapetype de
  // imagem precisa continuar declarado.
  const cenarios: Array<[string, boolean]> = [['com camada de texto', true], ['sem camada de texto', false]];

  for (const [nome, textLayer] of cenarios) {
    const blob = createCanvaDocxBlob(documentModel, fundos, { textLayer, fontAssets });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const xml = strFromU8(unzipSync(bytes)['word/document.xml']);

    for (const tipo of ['_x0000_t75', '_x0000_t202']) {
      const referencias = (xml.match(new RegExp(`type="#${tipo}"`, 'g')) || []).length;
      const declaracoes = (xml.match(new RegExp(`<v:shapetype id="${tipo}"`, 'g')) || []).length;
      console.log(`  ${nome.padEnd(22)} ${tipo}: ${referencias} referencia(s), ${declaracoes} declaracao(oes)`);
      if (referencias > 0 && declaracoes === 0) fail(`${nome}: ${tipo} e referenciado mas nunca declarado.`);
      if (declaracoes > 1) fail(`${nome}: ${tipo} declarado ${declaracoes} vezes.`);
    }
  }
}

console.log('');
if (failures.length) {
  console.error(`docx-text-audit: ${failures.length} falha(s).`);
  failures.forEach(message => console.error(`  - ${message}`));
  process.exit(1);
}
console.log('docx-text-audit: todas as assercoes passaram.');
