# Páginas públicas da Vel — pesquisa e escopo

Data: 10/10/2026. Implementação local; não houve publicação.

## Endereços e conteúdo

- `/termos`: contratação, preço apresentado no checkout, pagamento único por versão, arquivos, suporte e direitos do consumidor.
- `/privacidade`: categorias de dados, finalidades, processamento local/remoto, fornecedores, propostas comerciais, conservação e direitos.
- `/cookies`: cookies, localStorage, sessionStorage, permissões, consequências da limpeza e distinção entre dados locais e registros do servidor.
- `/como-funciona`: criação/importação, edição com IA, pagamento/download, continuidade pelo WhatsApp, conta e produtos adicionais.

Fonte única: `shared/publicInformation.ts`, também consumida pelos termos de contratação dos editores Vel e clássico. O texto anterior com autorização indiscriminada de compartilhamento com recrutadores foi retirado. Abrir uma página não aceita os termos e não altera a compra.

## Referências de interface

Foi consultado, sem alterações, `C:/Users/User/Documents/vinnxbarber-erp`:

- `pages/PublicSite.tsx`: `PublicModalFrame`, `SubscriptionTermsBody` e `SubscriptionTermsModalFrame`; corpo rolável, ações fixas, texto dividido em cláusulas e versão.
- `lib/subscriptionTerms.ts`: resumo da contratação, identificação do fornecedor, distinção entre aceite contratual e outras autorizações, direitos do consumidor.

As páginas de políticas da OpenAI foram referência de organização documental (título, data, índice e seções), não de condições contratuais ou tratamento de dados: <https://openai.com/policies/row-privacy-policy/>.

O resultado utiliza logo, Poppins, azul, superfícies arredondadas sem divisórias e o mesmo `GradualBlur` dos cards da Vel. Navegação por History API, caminhos próprios, montagem preservada do editor, índice, foco e metadados por página.

## Fluxos constatados no repositório

| Fluxo | Evidência | Informação refletida nas páginas |
| --- | --- | --- |
| Etapas, conversa, importação e rascunho | `features/vel/useVelFlow.ts`, `features/vel/VelSteps.tsx` | Dados profissionais, documentos, mensagens e persistência local |
| Arquivos, histórico e Pix | `features/vel/velServices.ts`, `api/create-pix-payment.ts` | PDF/PNG/DOCX, versão paga, servidor e Mercado Pago |
| Registro de geração | `services/tracker.ts`, `server/supabase/analytics.ts` | Envio de currículo; contato/profissão em `leads_light`; currículo completo em `lead_snapshots` e backup em `leads` |
| IA de texto e importação | `server/ai/client.ts` | DeepSeek e Google Gemini; configuração não permite presumir processamento exclusivamente local |
| Transcrição de voz | `server/ai/transcribe.ts`, recursos de voz da Vel | Groq; recursos locais podem recorrer ao processamento remoto |
| Conta | `services/profileAccess.ts`, rotas de perfil e portal | Identificadores de sessão locais, compras e acesso a dados no servidor |
| Continuidade WhatsApp e comercial | `shared/commercialResume.ts`, `api/continuar.ts`, `features/vel/useVelFlow.ts` | Link temporário, revisão gratuita, proposta não equivale a contratação, dados públicos continuam protegidos |
| Publicação de site | fluxos de perfil/site e `components/portal` | Produto adicional, exposição dos dados escolhidos e condições da oferta |
| Endereços e recursos locais | integrações ViaCEP/BrasilAPI/IBGE e modelos locais | Conexões com terceiros, sem promessa de que todos os dados ficam no navegador |

Responsável encontrado no conteúdo comercial: Marcos Mysael de Jesus Santos. Contato público informado pelo usuário nesta tarefa: **(37) 99132-2707**, `https://wa.me/5537991322707`. Nenhum e-mail foi presumido.

## Pesquisa brasileira (fontes oficiais)

1. [LGPD — Lei nº 13.709/2018](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm): princípios, bases legais, dados públicos, legítimo interesse, crianças/adolescentes, direitos, acesso completo em até 15 dias, conservação e transferências internacionais.
2. [CDC — Lei nº 8.078/1990](https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm): informação clara, oferta, responsabilidade do serviço, arrependimento em sete dias, vedação de cláusulas abusivas e acesso à defesa do consumidor.
3. [Decreto nº 7.962/2013](https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2013/decreto/d7962.htm): identificação e endereço do fornecedor, oferta, resumo do contrato, atendimento e resposta em até cinco dias, arrependimento sem renúncia automática por download.
4. [Marco Civil da Internet — Lei nº 12.965/2014](https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2014/lei/l12965.htm): transparência e proteção de informações; obrigações de registros dependem do enquadramento e não foram convertidas em promessa de retenção automática implementada.
5. [ANPD — guia de legítimo interesse](https://www.gov.br/anpd/pt-br/assuntos/noticias/anpd-lanca-guia-orientativo-sobre-legitimo-interesse): finalidade, necessidade, balanceamento e salvaguardas; não se aplica a dados sensíveis.
6. [ANPD — cookies e proteção de dados](https://www.gov.br/anpd/pt-br/centrais-de-conteudo/materiais-educativos-e-publicacoes/guia_orientativo_cookies_e_protecao_de_dados_pessoais): transparência das tecnologias e escolhas, sem inventar um banner ou rastreador que não foi identificado no fluxo.
7. [ANPD — transferência internacional](https://www.gov.br/anpd/pt-br/assuntos/assuntos-internacionais/transferencia-internacional-de-dados/international-affairs): mecanismos regulamentados pela Resolução CD/ANPD nº 19/2024. Não foi presumida a adoção comprovada de cláusulas contratuais por cada prestador.

## Pendências factuais e operacionais antes da publicação

- **Identificação do fornecedor:** obter endereço físico e CPF/CNPJ aplicável; o artigo 2º do Decreto nº 7.962/2013 exige essas informações. O usuário informou apenas o telefone, portanto nenhum endereço ou número de registro foi inventado.
- **Conservação:** não foi localizada uma política operacional única com prazos de descarte de todas as tabelas, arquivos e backups. A página reconhece que não existe um prazo geral de exclusão automática; é necessário definir e executar essa política por finalidade.
- **Prospecção:** documentar origem dos dados, finalidade, necessidade, balanceamento e salvaguardas por processo, incluindo oposição e interrupção de contatos; a existência de dados públicos não demonstra base legal suficiente.
- **Prestadores e transferências:** conferir contratos, regiões, suboperadores, retenção e uso de dados dos serviços efetivamente configurados. O texto não afirma treinamento desativado ou armazenamento inexistente sem comprovação.
- **Atendimento:** operacionalizar confirmação de pedidos, respostas, direitos de titulares, cancelamentos, estornos e preservação da versão contratada. Uma página informativa não implementa esses processos automaticamente.

Essas pendências foram registradas para revisão factual e operacional. O texto não certifica conformidade jurídica da operação.

## Validação

`scripts/public-information-browser-tests.mjs` cobre URLs diretas, metadados, mobile 320/390 e desktop 1440, blur compartilhado, ausência de overflow horizontal, índice, ações fixas, links da abertura, navegação sem recarga, histórico, foco, preservação de rascunho e aceite no pagamento. APIs são simuladas; não há compras nem mensagens enviadas.
