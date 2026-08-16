import sharp from 'sharp';
import { MAX_JSON_BODY_BYTES } from '../server/http/guards.js';

/**
 * Replica o pipeline do `PhotoCropModal` (recorte quadrado de ate 512px) fora do navegador,
 * para medir o peso que a foto adiciona ao payload enviado a `/api/pdf/*`.
 */
const CROP_SIZE = 512;
const JPEG_QUALITY = 85;

const failures: string[] = [];
const fail = (message: string) => {
  failures.push(message);
  console.log(`  FALHA: ${message}`);
};

const base64Bytes = (bytes: number) => Math.ceil(bytes / 3) * 4;

console.log('A7: peso da foto de perfil no payload');

const origem = sharp('perfil.png').resize(CROP_SIZE, CROP_SIZE, { fit: 'cover', position: 'centre' });
const png = await origem.clone().png({ compressionLevel: 0 }).toBuffer();
const jpeg = await origem.clone().jpeg({ quality: JPEG_QUALITY }).toBuffer();

const linhas: Array<[string, Buffer]> = [['PNG sem compressao (era o padrao)', png], [`JPEG q${JPEG_QUALITY} (atual)`, jpeg]];
for (const [nome, buffer] of linhas) {
  const emBase64 = base64Bytes(buffer.byteLength);
  const fatia = (emBase64 / MAX_JSON_BODY_BYTES) * 100;
  console.log(`  ${nome.padEnd(34)} ${(buffer.byteLength / 1024).toFixed(0).padStart(4)} KB  -> base64 ${(emBase64 / 1024).toFixed(0).padStart(4)} KB  = ${fatia.toFixed(1).padStart(5)}% do limite de payload`);
}

const reducao = png.byteLength / jpeg.byteLength;
console.log(`  reducao: ${reducao.toFixed(1)}x`);

const fatiaJpeg = (base64Bytes(jpeg.byteLength) / MAX_JSON_BODY_BYTES) * 100;
// Acima de ~25% a foto sozinha ja ameaca o payload de um curriculo longo.
if (fatiaJpeg > 25) fail(`a foto ocupa ${fatiaJpeg.toFixed(1)}% do payload; o texto do curriculo nao cabe com folga.`);
if (reducao < 5) fail(`a reducao de ${reducao.toFixed(1)}x e menor que a esperada; confira a qualidade do JPEG.`);

// O modal precisa continuar produzindo JPEG sem o recorte circular.
console.log('\nA7b: contrato do modal de recorte');
{
  const fonte = await import('node:fs').then(fs => fs.readFileSync('components/PhotoCropModal.tsx', 'utf8'));
  if (!fonte.includes("toDataURL('image/jpeg'")) fail('PhotoCropModal deixou de exportar JPEG.');
  if (/ctx\.clip\(\)/.test(fonte)) fail('o recorte circular voltou ao modal; os renderizadores ja fazem a mascara e o alfa forca PNG.');
  if (!/fillRect/.test(fonte)) fail('sem fundo opaco, area transparente da origem vira preta no JPEG.');
  console.log('  exporta JPEG, sem clip circular, com fundo opaco');
}

console.log('');
if (failures.length) {
  console.error(`photo-payload-audit: ${failures.length} falha(s).`);
  failures.forEach(message => console.error(`  - ${message}`));
  process.exit(1);
}
console.log('photo-payload-audit: todas as assercoes passaram.');
