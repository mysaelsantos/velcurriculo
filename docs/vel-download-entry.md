# Download com o currículo em andamento

O botão do cabeçalho, o da lista de etapas e o da navegação no desktop ficam disponíveis quando a prévia e o seletor Currículo/Conversa aparecem. Não dependem da conclusão das 17 etapas. Abrir esses cards não conclui etapas, altera dados, envia mensagens, cria pagamentos nem gera arquivos.

As três entradas usam `openDownload` em `useVelFlow.ts`. Ao clicar, ele consulta a versão atual do currículo e os marcadores de pagamento mais recentes. Uma versão paga abre os formatos PDF, Word e PNG; uma versão não paga abre o pagamento. Um Pix válido da mesma versão é reaberto. A autorização dos arquivos continua sendo verificada no servidor; um marcador local não concede acesso ao download.

O botão fica temporariamente desabilitado durante importação, recorte de foto, criação do Pix ou uso do workspace. Começar um currículo novo recolhe a pílula novamente. A expansão não desloca o logo nem o botão de adicionar; cada ação tem uma área de toque de 44 × 44 pixels. A preferência por movimento reduzido remove a expansão e a animação do ícone.

O realce de hover é restrito a dispositivos com mouse. No toque, os botões da pílula mudam de cor somente enquanto pressionados, preservando o foco de teclado. O seletor tem 232 px de largura e, no celular, uma folga adicional de 10 px abaixo da linha de botões; prévia, blur, conversa e teto do painel acompanham essa folga.

No checkout, “Como usamos seus dados” abre um card com as mesmas seções de `shared/publicInformation.ts`. Voltar preserva cupom, currículo e aceite dos termos. Ler a privacidade não aceita os termos. As URLs públicas continuam disponíveis no menu e para navegação em outra aba.

## Validação

- `npm run test:vel:download-entry`: interface real em 320, 390 e 1440 pixels, prévia restaurada, animação, currículo incompleto, entradas, formatos, versão alterada, Pix existente, teclado, movimento reduzido e novo currículo. Usa rascunhos e marcadores sintéticos; não realiza compras nem downloads.
- `npm run test:public-information:browser`: páginas públicas, navegação e retorno do checkout com e sem aceite, preservando cupom e dados.
- `npm run test:checkout-contract`, `test:download-auth` e `test:download-proofs`: contratos e autorização, com serviços simulados.

Os testes de navegador aceitam `PLAYWRIGHT_MODULE_PATH`. A origem do teste de download é configurada por `DOWNLOAD_TEST_ORIGIN`; a das informações públicas, por `PROFILE_TEST_ORIGIN`.
