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
