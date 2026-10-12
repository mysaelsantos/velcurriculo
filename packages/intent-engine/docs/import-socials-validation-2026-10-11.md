# Redes e QR Codes na importação — 11/10/2026

## Decisões e investigação

O usuário escolheu um card específico para `@` sem plataforma, incluindo a opção Outra plataforma. Também escolheu manter quatro QR Codes ativos e apresentar os demais para seleção. Não se presume Instagram nem se descartam redes excedentes em silêncio.

O catálogo atual possui 22 plataformas extras, além de LinkedIn e WhatsApp. Isso não permite prometer conversão universal de qualquer usuário: algumas redes precisam de um link, ID, convite ou domínio adicional.

A investigação reproduziu em arquivos sintéticos duas perdas: o texto do PDF/Word continha apenas “GitHub”, mas o destino permanecia nas anotações/relacionamentos. Também confirmou que a extração estruturada não preservava `qrLinks`, que `@` no LinkedIn produzia um domínio incorreto e que o construtor genérico podia aceitar um domínio de outra plataforma. Os contratos de QR antigos foram preservados; as regras novas são específicas da importação.

Fontes primárias consultadas:

- [PDF.js — getAnnotations](https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib-PDFPageProxy.html).
- [Mammoth — extractRawText e hyperlinks](https://github.com/mwilliamson/mammoth.js).
- [LinkedIn — URL público do perfil](https://www.linkedin.com/help/linkedin/answer/a542685/manage-your-public-profile-url).
- [YouTube — identificadores e URLs](https://support.google.com/youtube/answer/11585688?hl=pt-BR).
- [Meta — migração de Threads.net para Threads.com](https://about.fb.com/news/2025/04/new-features-threads-web-experience/).
- [Discord — códigos de convite](https://docs.discord.com/developers/resources/invite).
- [Mastodon — usuário e domínio](https://docs.joinmastodon.org/user/signup/).

## Comportamento implementado

O servidor detecta redes no texto original ou no OCR que já existia. A conversão é determinística, não pede outra inferência nem consulta o perfil na internet. Links presentes no PDF são recuperados pelas anotações; Word recupera os hyperlinks realmente usados no documento, cabeçalhos e rodapés, com limites de descompressão e sem carregar os destinos. PDFs que precisam de OCR enviam os hyperlinks locais separadamente para não perder esses dados.

Rótulos e domínios identificam a plataforma; e-mails não viram usuários. Valores por extenso, nomes próprios, produtos como GitHub Actions/Copilot e identificadores com sintaxe insuficiente não devem ser confundidos com perfis. O resultado inclui candidatos e pendências fora de `ResumeData`, em `_meta.socials`.

LinkedIn usa seu campo de contato e controle de exibição existentes. WhatsApp usa o número brasileiro e URL curta `wa.me`, com deduplicação entre as variantes de link. As demais redes usam `qrLinks`. Domínios de outra plataforma, credenciais na URL, esquemas não web, usuários inválidos e links maiores que o limite legível de QR exigem correção, sem recusar os demais dados do currículo.

Redes reconhecidas são ativadas dentro do limite atual. Cor e template continuam preservados. Redes excedentes e `@` ambíguos ficam em memória na sessão. Escolher uma plataforma compatível converte o usuário diretamente; Outra plataforma permite fornecer o link completo. A seleção de até quatro permite substituir os ativos e mantém as redes desmarcadas disponíveis para reativação, incluindo os IDs existentes. Troca de currículo invalida os callbacks e pendências anteriores.

O card é compartilhado pela Vel e pelo editor clássico. A transição da importação foi ajustada para que a animação agendada não substitua o card por outra etapa. Currículos antigos não são normalizados em segundo plano, e `qrLinks` ausente continua ausente quando nenhuma rede nova é aplicada.

## Validação

- 161 casos do resolvedor: plataformas, aliases, URLs, `@`, deduplicação, negativo, quatro ativos, seleção, IDs, valores manuais independentes, metadados inválidos e hyperlinks. Links de redes fora do catálogo são preservados como pendências; rótulo e domínio divergentes não autorizam um QR. LinkedIn só é preenchido quando existe evidência identificada na fonte, evitando converter o nome da pessoa em usuário sugerido pelo modelo.
- Contratos de IA: texto, imagem após OCR e PDF que precisa de OCR com hyperlinks locais; provedores simulados. A conversão não acrescenta chamadas ao provedor.
- Interface Vel em 390/1440 px: plataforma conhecida escolhida, Outra plataforma, links ativos e excedentes, troca dos quatro, reabertura das alternativas e sessão nova. Importação de arquivo real preparada no navegador; resposta do provedor simulada.
- Editor clássico: importação, ativação da rede conhecida e escolha da plataforma do `@`.
- Regressão da importação: dados válidos, datas invertidas/desconhecidas, IDs duplicados, edição manual concorrente e outra sessão.
- 2.424 verificações de QR, coleções, 600 casos de robustez, layout textual de PDF, validação de uploads, tipos e build.

## Limites

Estas evidências não certificam a leitura de todo arquivo ou reconhecimento de todo ícone pelo OCR. Um currículo com somente a imagem de um QR, sem URL/usuário textual ou hyperlink, exigiria uma etapa de decodificação ainda não incluída. Não se verifica se a conta existe ou pertence à pessoa. Um `@` de plataforma não catalogada precisa do link completo na opção Outra plataforma; não se inventa uma regra de URL para uma rede desconhecida.

## Revisão adicional e correções

A revisão reproduziu contra o commit `f251f37` quatro falhas: `Habilidades: GitHub Python` criava o perfil GitHub/Python; `Não tenho Instagram @marcos` ativava Instagram; dois links adjacentes separados por vírgula viravam um destino único; um telefone importado podia fazer surgir um quinto QR nativo, recusando a importação inteira. Também reproduziu a perda dos campos Word `fldSimple` e de instruções de hyperlink divididas em vários `instrText`.

As correções verificam o contexto do rótulo, bloqueiam as declarações negativas e preservam a ordem das evidências. Reconhecem contatos coordenados por `e`, espaços ou separadores. Vírgulas só dividem URLs quando introduzem outro URL explícito; caracteres finais de caminhos fornecidos não são removidos indiscriminadamente. `instagram.companion` permanece um usuário, em vez de ser confundido com domínio. Perfis de um único segmento passam pela mesma validação de grafia dos usuários; links de repositórios e conteúdo com vários segmentos permanecem links. Portas incomuns nas plataformas conhecidas exigem correção. Essas verificações não consultam existência ou propriedade de contas.

Durante a importação, o limite considera a quantidade completa de extras e contatos nativos. Contatos que só passam a ter QR depois da importação são apresentados para escolha quando não houver espaço, preservando os extras e IDs existentes. Os contatos continuam importados. Colisões de IDs não podem gerar duas redes com o mesmo identificador, inclusive no editor clássico. Nenhuma normalização em segundo plano de currículos antigos foi acrescentada.

Word lê os campos simples e agrupa instruções apenas dentro de cada campo complexo, respeitando início, separador, fim e campos aninhados. Instruções incompletas e esquemas não web não geram destinos. A documentação primária confirma essas duas representações: [SimpleField](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.simplefield?view=openxml-3.0.1) e [FieldChar](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.fieldchar?view=openxml-3.0.1).

Links auxiliares enviados após OCR não precedem mais o texto visível na janela de extração: recebem até 8.192 caracteres do espaço restante. A detecção local lê os destinos separadamente, dentro dos limites existentes, inclusive quando não cabem no prompt. Nenhuma chamada de IA adicional foi criada.

Validação da revisão: 203 casos de importação (42 novos), contratos de IA incluindo excesso de links, 600 casos de robustez, 35 frases de coleções, 2.424 verificações de QR, layout textual de PDF, oito casos de upload, tipos e build. Navegador Vel em 390/1440 px: ambiguidade, plataforma conhecida, excedentes, novo contato com quatro extras, troca da seleção e isolamento de sessão; editor clássico e seis cenários de regressão de importação. As respostas dos provedores foram simuladas; os testes não certificam OCR de arquivos arbitrários nem Android físico.

A checagem de repetição encontrou custo adicional em buscas por intervalos e contatos anteriores. A leitura agora usa um mapa de posições ocupadas e um conjunto dos finais de contatos. Uma entrada sintética de 64 mil caracteres (limitada a 60 mil pelo leitor), com quatro mil rótulos repetidos, manteve um único candidato e passou de aproximadamente 470 ms para 174 ms neste notebook, em medições pontuais. Essa comparação não certifica latência total, p95 nem desempenho Android.
