# Aviso de origem de currículos comerciais

Pesquisa realizada em 09/10/2026 nos avisos publicados pelas próprias empresas.

| Referência | Prática descrita no aviso | Aplicação ao card da Vel |
| --- | --- | --- |
| [Ramper](https://ramper.com.br/politica-de-privacidade/) | Identifica a controladora, as categorias e fontes dos dados, a finalidade de prospecção B2B, a avaliação do legítimo interesse e os canais de oposição. Inclui informações sobre IA e fornecedores. | Identificar o responsável e explicar a finalidade comercial e os direitos. Não presumir que a avaliação B2B serve para consumidores buscando emprego. |
| [Apollo](https://www.apollo.io/privacy-policy) e [central de privacidade](https://www.apollo.io/company/privacy-center) | Descreve coleta de fontes públicas e fornecedores; oferece pedidos de acesso e remoção. A central informa manutenção de uma lista de supressão para evitar reinclusão. | Origem, finalidade e meios de contato devem ser explícitos. A Vel não deve anunciar uma lista automática de bloqueio antes de implementá-la. |
| [Lusha](https://www.lusha.com/legal/privacy-notice/) | Apresenta fontes, finalidades, bases legais, retenção, compartilhamentos e opções para acesso, correção e remoção. | Estruturar o aviso por assuntos, com acesso aos detalhes. O aviso da Lusha não constitui autorização jurídica para a Vel. |
| [Gupy](https://www.gupy.io/aviso-de-privacidade-candidatos) | Distingue bases legais conforme a finalidade e informa como o candidato exerce seus direitos. | Não declarar uma única base legal para todos os usos dos currículos. O contexto da plataforma de recrutamento difere da preparação de propostas comerciais. |

## Alteração local

O card de informações mantém a explicação da origem pública e acrescenta a finalidade de apresentar o serviço. A seção expansível “LGPD e seus direitos” explica os arts. 6º, 7º, 9º, 10 e 18, com links oficiais para a [LGPD](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm) e as [orientações da ANPD](https://www.gov.br/anpd/pt-br/acesso-a-informacao/perguntas-frequentes/perguntas-frequentes).

O responsável informado pelo usuário é Marcos Mysael de Jesus Santos, sob a marca Vel Currículos. O card não menciona ausência de CNPJ nem declara pessoa jurídica registrada. Na auditoria posterior, não foram encontrados registros MX públicos para o domínio do e-mail anteriormente presumido no aviso. Isso não comprova a existência ou o funcionamento daquela caixa. O usuário confirmou que os pedidos devem ser recebidos pelo mesmo canal em que envia o link; essa é a orientação agora exibida. Nenhuma mensagem foi enviada.

## Limites e pendências operacionais

As políticas pesquisadas são referências de transparência, não comprovação de legalidade deste fluxo. A prospecção da Vel dirige-se a pessoas físicas e demanda avaliação própria antes da coleta e do envio à IA. O texto explica condições legais sem afirmar que um teste de balanceamento já foi realizado ou que todo dado público pode ser usado comercialmente.

A identidade e o canal no card não implementam por si sós exclusão, oposição, bloqueio de novos contatos, documentação da origem ou uma política de retenção. Esses processos precisam funcionar na operação. O aviso não coleta consentimento e não deve ser usado como autorização retroativa.

A validade de sete dias descreve o link de revisão. Não equivale à eliminação automática de todas as cópias, arquivos locais, currículos importados e dados processados por fornecedores. Retenção, compartilhamento e eventual transferência internacional devem ser descritos com base nos serviços efetivamente usados e suas configurações verificadas.

Validar juridicamente o fluxo concreto antes de afirmar uma base legal definitiva para prospecção. Nenhuma publicação em produção foi feita nesta alteração.

## Revisão técnica e correções

- Reproduzida a perda da última edição ao recarregar antes do debounce de 400 ms. O rascunho agora é gravado também ao sair da página ou ocultar a aba, sem requisições por edição.
- Reproduzidos foco inicial ausente, Tab escapando para trás do card e Escape sem retorno. As transições agora posicionam o foco, mantêm a navegação dentro do card e permitem voltar das informações pelo teclado.
- Reproduzida a extensão do prazo ao copiar novamente. A gravação agora ignora duplicatas e lê o prazo original; um link expirado não é reativado por outra cópia. Concorrência e expiração foram verificadas com uma fixture controlada no banco real, removida após o teste.
- Reproduzida a aceitação de uma URL de compartilhamento fora da plataforma pelo cliente. A resposta agora exige a origem de produção ou a origem local atual, rota e parâmetros esperados, sem credenciais embutidas. O servidor já usava origem de produção fixa.
- A expiração da sessão desenvolvedor agora desativa os controles por um único temporizador local, sem consultas periódicas. A API continua sendo a autoridade para qualquer operação.
- Reproduzida a substituição de um novo currículo por uma resposta atrasada do link. A leitura é cancelada ao reiniciar o currículo ou abrir outro salvo.
- O início da leitura é adiado até depois da limpeza do efeito, evitando duas chamadas no StrictMode sem perder o cancelamento. Os testes confirmam uma leitura por abertura e nenhuma consulta por edição.
- O card esclarece que as edições do cliente são locais e que o fim da validade do link não equivale a apagar todas as cópias dos dados. O responsável e a orientação de contato ficam visíveis sem expandir o texto legal.

As correções não implementam atendimento automático de solicitações, eliminação geral de dados ou bloqueio de campanhas externas. O atendimento pelo canal de envio depende da operação do responsável, conforme confirmado pelo usuário.
