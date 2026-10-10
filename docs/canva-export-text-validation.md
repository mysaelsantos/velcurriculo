# Validação do texto exportado pelo motor Canva

## Defeitos reproduzidos e abordagem

- PNG/PDF: a posição vertical precisa considerar a altura de todo o bloco de linhas,
  inclusive linhas vazias, dentro da caixa. As pílulas reservam espaço para padding.
- Espaçamento: Konva 9.3.22 desenha caracteres separados quando há `letterSpacing`
  ou alinhamento `justify`. Emitir uma linha SVG única aplicava kerning/ligaduras
  diferentes. O servidor agora posiciona esses caracteres com métricas das mesmas
  fontes TTF. Outros textos continuam em uma linha SVG única.
- Acentos decompostos: Fontkit 1.9.2 conta alguns sinais combinantes da Poppins como
  glifos ausentes. Apenas a medição usa NFC; os dados e o texto emitido são preservados.
  Caracteres combinantes seguem o agrupamento do Konva instalado.
- DOCX: LibreOffice e Word interpretavam o anchor vertical VML de maneira diferente.
  A posição do bloco passa a incluir o deslocamento vertical calculado, usando anchor
  `top`. A calibração existente do Word é preservada.
- Cache pago: alterações no renderer exigem outro `PAID_ENGINE_VERSION`. O hash do
  currículo e a autorização da compra continuam iguais. A próxima solicitação cria
  arquivos corrigidos; as entradas anteriores permanecem intactas.

Não atualizar fontes, Konva ou o renderer junto com uma correção de posição sem
repetir a comparação visual. Fontkit é uma dependência direta fixa, já presente
no projeto via pdfmake; os objetos e avanços de caracteres são armazenados em cache
com limite, sem downloads adicionais de fontes.

## Testes

`npm run test:canva:alignment` usa Chromium e o renderer real do servidor, com os
mesmos arquivos de fonte e geometria. `PLAYWRIGHT_MODULE_PATH` permite selecionar
um runtime instalado fora do projeto. A suíte inclui os três templates, habilidades
reportadas, pílulas com várias linhas, múltiplas páginas, grupos e matrizes de
alinhamento, pesos, acentos, ligaduras e caracteres XML.

São medidos altura, posição, largura, quantidade de tinta e faixas de linhas por
campo. Um caso remove deliberadamente a linha intermediária: a caixa delimitadora
mantém o mesmo centro, mas o detector de linhas deve acusar a perda. O PDF gerado
é rasterizado por PDF.js e comparado com o PNG do mesmo pedido.

`npm run test:docx:server:visual` gera o DOCX pelo servidor e o abre no Microsoft
Word e no LibreOffice, usando Poppler para comparar as páginas com o preview.
Verifica fontes, corpo, QR, largura dos parágrafos e alinhamento das pílulas.
Exige as ferramentas instaladas; ausência não conta como aprovação. Cada execução
usa seu próprio perfil LibreOffice, sem depender de uma janela já aberta.
`npm run test:docx:visual` preserva a validação da geração pelo navegador.

A tolerância de largura do DOCX considera a conversão independente para meios
pontos inteiros, além de diferenças pequenas de rasterização. Isso não permite
encolher arbitrariamente fontes nem deslocar as pílulas. A unidade `w:sz` é
documentada pela [Microsoft](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.fontsize?view=openxml-3.0.1).

Executar também `test:docx`, `test:docx:stress`, `test:canva:server`,
`test:canva:routes`, `typecheck` e `build`. O teste das rotas simula banco,
armazenamento e autorização; confirma renovação do cache para o mesmo hash pago,
reuso posterior dos arquivos e preservação das entradas antigas.
O prebuild também compila isoladamente a API de renderização, pois a Vercel não
carrega todas as declarações ambientes de `tsconfig.api.json`. A declaração do
Fontkit precisa estar alcançável pela referência explícita no grafo da função.

## Limites da evidência

Artefatos e relatórios ficam em `artifacts/`, fora do Git. As verificações de pixels
são realizadas no desktop, com as fontes do projeto. Não certificam todos os
visualizadores de PDF/DOCX ou versões móveis do Word. A validação no Android físico
continua sendo uma verificação distinta. Downloads com compra real em produção não
são necessários para esses testes controlados de renderer e cache.
