import { formatPdfTextItems } from '../services/pdfTextLayout';

const assert = (condition: unknown, message: string) => {
  if (!condition) throw new Error(message);
};

const makeItem = (str: string, x: number, y: number, width = str.length * 6) => ({
  str,
  width,
  transform: [1, 0, 0, 1, x, y],
});

const demoResumeLines = formatPdfTextItems([
  makeItem('Jan 2023 - Atual', 430, 650, 90),
  makeItem('EXPERIENCIA PROFISSIONAL', 40, 690, 150),
  makeItem('Fundador & Desenvolvedor Lead', 40, 650, 180),
  makeItem('Vel Curriculo - Nova Serrana, MG', 40, 632, 185),
  makeItem('Fundador e desenvolvedor responsavel pela criacao da plataforma.', 40, 614, 360),
  makeItem('FORMACAO ACADEMICA', 40, 560, 130),
  makeItem('Analise e Desenvolvimento de Sistemas', 40, 540, 210),
  makeItem('2020 - 2024', 430, 540, 75),
  makeItem('Faculdade Tecnologica', 40, 522, 140),
]);

assert(
  demoResumeLines.includes('EXPERIENCIA PROFISSIONAL\nFundador & Desenvolvedor Lead  Jan 2023 - Atual\nVel Curriculo - Nova Serrana, MG\nFundador e desenvolvedor responsavel pela criacao da plataforma.'),
  'texto extraido do PDF deve preservar secao, cargo, data e descricao em linhas separadas',
);
assert(
  demoResumeLines.includes('FORMACAO ACADEMICA\nAnalise e Desenvolvimento de Sistemas  2020 - 2024\nFaculdade Tecnologica'),
  'formacao deve manter curso, data e instituicao em linhas separadas',
);

const sameLineWithMinorYOffset = formatPdfTextItems([
  makeItem('Cargo', 40, 100),
  makeItem('Atual', 160, 101.5),
]);
assert(sameLineWithMinorYOffset === 'Cargo  Atual', 'itens com pequena variacao vertical devem ficar na mesma linha');

const unpositioned = formatPdfTextItems([
  { str: 'Linha sem coordenada' },
  makeItem('Linha posicionada', 40, 100),
]);
assert(unpositioned === 'Linha posicionada\nLinha sem coordenada', 'itens sem coordenada devem ser preservados ao final');

console.log('PDF text layout tests passed');
