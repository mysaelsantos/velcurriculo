import { writeFileSync, mkdirSync } from 'node:fs';
import { renderizarResumo, cssDasFontes } from './canva-svg-preview.js';
import { PERFIS } from './resume-showcase-profiles.js';
import { renderResumePdf } from '../server/pdf/resumePdf.js';

const escapar = (valor: string) => valor
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

mkdirSync('artifacts/showcase', { recursive: true });

const cartoes: string[] = [];
const resumo: Array<{ nome: string; canva: number; servidor: number; arquivo: string; estrategia: string }> = [];

for (const perfil of PERFIS) {
  const { paginas } = await renderizarResumo(perfil.resume);

  const pdf = await renderResumePdf({ resume: perfil.resume, options: { source: 'fixture', includeDiagnostics: true } });
  writeFileSync(`artifacts/showcase/${perfil.slug}.pdf`, Buffer.from(pdf.pdfBase64, 'base64'));

  resumo.push({
    nome: perfil.nome,
    canva: paginas.length,
    servidor: pdf.pageCount,
    arquivo: pdf.fileName,
    estrategia: pdf.diagnostics.qrStrategy || '—',
  });

  cartoes.push(`
<article class="prova">
  <div class="identificacao">
    <span class="ordem">${perfil.slug.slice(0, 2)}</span>
    <h2>${escapar(perfil.nome)}</h2>
  </div>
  <p class="nota">${escapar(perfil.observacao)}</p>
  <dl class="medidas">
    <div><dt>Motor Canva</dt><dd>${paginas.length} pág.</dd></div>
    <div><dt>PDF servidor</dt><dd>${pdf.pageCount} pág.</dd></div>
    <div><dt>Reserva do QR</dt><dd>${escapar(pdf.diagnostics.qrStrategy || 'sem QR')}</dd></div>
    <div><dt>Arquivo</dt><dd class="mono">${escapar(pdf.fileName)}</dd></div>
  </dl>
  <div class="folhas">
    ${paginas.map((svg, i) => `<figure><div class="folha">${svg}</div><figcaption>página ${i + 1}</figcaption></figure>`).join('')}
  </div>
</article>`);
}

const linhasTabela = resumo.map(item => `
  <tr>
    <td>${escapar(item.nome)}</td>
    <td class="num">${item.canva}</td>
    <td class="num">${item.servidor}</td>
    <td>${escapar(item.estrategia === '—' ? 'sem QR' : item.estrategia)}</td>
    <td class="mono">${escapar(item.arquivo)}</td>
  </tr>`).join('');

const html = `<title>Prova de Impressão</title>
<style>
${cssDasFontes()}

/* Tinta derivada do azul do proprio produto (#002e9e); os neutros puxam para o mesmo azul
   em vez de cinza puro, e o papel tem a leve frieza de folha sulfite. */
:root{
  --papel:#eceef2;
  --folha:#ffffff;
  --placa:#f7f8fa;
  --regua:#d3d8e2;
  --tinta:#141a26;
  --tinta-fraca:#5d6678;
  --azul:#002e9e;
  --marca:#8a94a8;
  --relevo:0 1px 1px rgba(20,26,38,.05), 0 10px 28px rgba(20,26,38,.09);
}
@media (prefers-color-scheme: dark){
  :root:not([data-theme="light"]){
    --papel:#0d1017;
    --folha:#ffffff;
    --placa:#151a24;
    --regua:#2a3140;
    --tinta:#e6e9f0;
    --tinta-fraca:#98a1b5;
    --azul:#8fabff;
    --marca:#6d7789;
    --relevo:0 1px 1px rgba(0,0,0,.5), 0 10px 28px rgba(0,0,0,.45);
  }
}
:root[data-theme="dark"]{
  --papel:#0d1017;
  --folha:#ffffff;
  --placa:#151a24;
  --regua:#2a3140;
  --tinta:#e6e9f0;
  --tinta-fraca:#98a1b5;
  --azul:#8fabff;
  --marca:#6d7789;
  --relevo:0 1px 1px rgba(0,0,0,.5), 0 10px 28px rgba(0,0,0,.45);
}

*{box-sizing:border-box;}
body{
  background:var(--papel);
  color:var(--tinta);
  margin:0;
  padding:40px 20px 72px;
  font-family:'Lato',ui-sans-serif,system-ui,sans-serif;
  font-size:15px;
  line-height:1.6;
}
.folha-de-prova{max-width:1160px;margin:0 auto;}

.cabecalho{border-bottom:2px solid var(--tinta);padding-bottom:18px;margin-bottom:10px;}
.etiqueta{
  font-family:'Poppins',sans-serif;font-weight:600;font-size:.7rem;
  letter-spacing:.14em;text-transform:uppercase;color:var(--marca);margin:0 0 8px;
}
h1{
  font-family:'Poppins',sans-serif;font-weight:700;font-size:2.1rem;
  letter-spacing:-.025em;margin:0;text-wrap:balance;
}
.abertura{color:var(--tinta-fraca);margin:14px 0 34px;max-width:68ch;}
.abertura code{
  font-family:ui-monospace,"SF Mono",Menlo,monospace;font-size:.85em;
  background:var(--placa);border:1px solid var(--regua);border-radius:4px;padding:1px 5px;
}

.rolagem{overflow-x:auto;margin-bottom:44px;border:1px solid var(--regua);background:var(--placa);}
table{width:100%;border-collapse:collapse;font-size:.86rem;min-width:640px;}
caption{
  text-align:left;font-family:'Poppins',sans-serif;font-weight:600;font-size:.72rem;
  letter-spacing:.12em;text-transform:uppercase;color:var(--marca);
  padding:12px 14px;border-bottom:1px solid var(--regua);
}
th,td{padding:9px 14px;text-align:left;border-bottom:1px solid var(--regua);}
th{
  font-family:'Poppins',sans-serif;font-weight:600;font-size:.72rem;
  letter-spacing:.08em;text-transform:uppercase;color:var(--tinta-fraca);
}
tbody tr:last-child td{border-bottom:none;}
.num{text-align:right;font-variant-numeric:tabular-nums;}
.mono{font-family:ui-monospace,"SF Mono",Menlo,monospace;font-size:.8rem;color:var(--tinta-fraca);}

.prova{margin-bottom:46px;}
.identificacao{
  display:flex;align-items:baseline;gap:12px;
  border-bottom:1px solid var(--regua);padding-bottom:9px;margin-bottom:12px;
}
.ordem{
  font-family:'Poppins',sans-serif;font-weight:700;font-size:.78rem;
  color:var(--azul);font-variant-numeric:tabular-nums;flex:0 0 auto;
}
.prova h2{
  font-family:'Poppins',sans-serif;font-weight:600;font-size:1.02rem;
  letter-spacing:-.01em;margin:0;flex:1 1 auto;text-wrap:balance;
}
.nota{color:var(--tinta-fraca);font-size:.88rem;margin:0 0 14px;max-width:70ch;}
.medidas{display:flex;flex-wrap:wrap;gap:16px;margin:0 0 18px;padding:0;list-style:none;}
.medidas div{display:flex;flex-direction:column;gap:1px;}
.medidas dt{
  font-family:'Poppins',sans-serif;font-size:.66rem;font-weight:600;
  letter-spacing:.1em;text-transform:uppercase;color:var(--marca);
}
.medidas dd{margin:0;font-size:.85rem;font-variant-numeric:tabular-nums;}

.folhas{display:flex;gap:22px;overflow-x:auto;padding:2px 2px 8px;}
figure{margin:0;flex:0 0 auto;}
figcaption{
  text-align:center;color:var(--marca);font-size:.7rem;margin-top:9px;
  font-family:'Poppins',sans-serif;letter-spacing:.08em;text-transform:uppercase;
}
.folha{
  width:min(410px,76vw);aspect-ratio:794/1123;background:var(--folha);
  border:1px solid var(--regua);overflow:hidden;box-shadow:var(--relevo);
}
.folha svg{display:block;width:100%;height:100%;}
</style>

<div class="folha-de-prova">
  <header class="cabecalho">
    <p class="etiqueta">Motor de currículo · verificação visual</p>
    <h1>Prova de Impressão</h1>
  </header>

  <p class="abertura">
    Dez currículos passados pelos dois motores. As folhas são o modelo do motor Canva convertido
    em SVG: mesma geometria e mesmas quebras de linha que o Konva desenha no download, com as
    fontes reais embutidas. Os PDFs equivalentes do motor servidor saíram junto, em
    <code>artifacts/showcase/</code>.
  </p>

  <div class="rolagem">
    <table>
      <caption>Comparativo dos dois motores</caption>
      <thead>
        <tr>
          <th scope="col">Currículo</th>
          <th scope="col" class="num">Canva</th>
          <th scope="col" class="num">PDF</th>
          <th scope="col">Reserva do QR</th>
          <th scope="col">Arquivo gerado</th>
        </tr>
      </thead>
      <tbody>${linhasTabela}</tbody>
    </table>
  </div>

  ${cartoes.join('')}
</div>`;

writeFileSync('artifacts/showcase/galeria.html', html);
console.log(`galeria.html: ${(html.length / 1024 / 1024).toFixed(2)} MB`);
console.table(resumo);
