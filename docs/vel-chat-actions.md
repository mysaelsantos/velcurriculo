# Ações do chat da Vel

O chat separa três intenções: abrir uma interface, executar uma alteração e responder uma dúvida. Atalhos de interface não enviam frases incompletas como mensagens nem precisam do provedor de IA.

## Navegação e sugestões

| Pedido ou botão | Destino |
| --- | --- |
| Meu nome é / Preencher nome | Nome completo |
| Meu cargo é / Escolher cargo | Cargo desejado |
| Primeiro emprego / Não tenho experiência | Já trabalhou? |
| Adicionar experiência | Nova experiência, respeitando o limite de 10 |
| Editar experiências | Experiência existente, ou formulário novo quando não há nenhuma |
| Preencher período | Datas da experiência |
| Adicionar formação | Nova formação |
| Editar formação | Formação existente, ou formulário novo quando não há nenhuma |
| Adicionar curso | Cursos |
| Editar contato / Telefone / WhatsApp / E-mail / LinkedIn | Contato |
| Endereço / Idade / Estado civil / CNH | Card correspondente |
| Mudar cor / Modelo / Visual, sem valor informado | Visual |
| Escolher foto | Envio e recorte de foto |
| Adicionar idioma | Idiomas |
| Escolher habilidades | Habilidades |
| Editar resumo | Resumo |
| Escrever ou melhorar resumo | IA, se há fatos; formulário, se ainda não há informação para escrever |
| Redes e QR Codes / Adicionar redes | Redes e QR Codes |
| Importar currículo / Enviar carteira | Envio do documento correspondente |
| Como começar / Começar do zero | Escolha inicial; preserva os dados existentes |
| Ver currículo / Ver conversa | Aba correspondente |
| Ver etapas | Lista de etapas |
| Próxima etapa | Primeira etapa pendente, ou finalização |
| Baixar currículo / Finalizar | Pagamento ou download, conforme o pagamento da versão atual |
| Desfazer | Última alteração executada pelo assistente; não sobrescreve edições manuais posteriores |

As sugestões são normalizadas, limitadas a três e deduplicadas. Fragmentos sem ação, como “Meu”, “Sim” ou “Mais”, são descartados. Perguntas e pedidos de geração continuam passando pela IA. Dados completos, como “Meu nome é Ana Silva”, não são tratados como atalhos vazios.

## Edições

Cor hexadecimal ou uma cor conhecida e escolha entre os três modelos são comandos locais. O restante usa operações validadas de `shared/velChatEdits.ts`: dados pessoais, WhatsApp alternativo, resumo, habilidades, idiomas, inclusão/edição/remoção de experiências, formação e cursos, remoção de foto, controles de QR e inclusão/edição/remoção de links de redes.

Uploads de foto e de documentos abrem a interface; o chat não inventa arquivos. Pagamento e download abrem o fluxo existente e mantêm a verificação de pagamento. IDs inexistentes, níveis de idioma não suportados, URLs inseguras e operações desconhecidas não são aplicados.

## Confirmação e falhas

- O aplicativo confirma somente as partes que realmente mudaram. O texto livre da IA não substitui o resultado da execução.
- Valores iguais, IDs inexistentes, duplicatas e limites atingidos não contam como alterações.
- Se a IA alegar que executou algo sem operações, o chat informa que nenhuma alteração foi aplicada.
- Na indisponibilidade do provedor, o chat oferece um card e não executa alterações por coincidência de palavras.
- Se houver edição manual durante a espera, a resposta não sobrescreve os novos dados. Reinício e troca de currículo invalidam respostas antigas.
- Botões antigos de desfazer não desfazem operações mais recentes. Edições manuais posteriores impedem restaurar um snapshot antigo por cima delas.

## Validação

`npm run test:vel:chat` cobre os atalhos de todas as seções, edição real, confirmação indevida, operações sem efeito, dados inválidos, limites, URLs de QR e o endpoint com provedor simulado. Não é necessário usar uma chave real nem enviar currículos reais nesses testes.
