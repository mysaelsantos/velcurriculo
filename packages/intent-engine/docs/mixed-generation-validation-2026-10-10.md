# Revisão de texto com uso misto — 10/10/2026

O fluxo já separava edições locais de geração autorizada, mas a frase “Revise o meu resumo profissional e corrija erros” não chegava à geração do resumo. “o meu” era rejeitado pelo reconhecimento de geração e “corrija erros” era separado como edição sem campo.

## Correção

- Reconhecer artigos compostos “o meu” e “a minha” em pedidos de geração para resumo e descrição.
- Preservar instruções revisadas de correção de erros, português, ortografia, gramática, pontuação e concordância no pedido de revisão que identifica seu campo. Enviar a frase original completa ao provedor.
- Continuar separando comandos de outros campos. “Revise meu resumo e corrija minha idade para 24 anos” contém uma geração de resumo e uma edição local da idade.
- Interpretar negação de revisão/geração como pedido ignorado, sem chamada à IA. Preservar textos literais entre aspas e condições que exigem esclarecimento.
- Preservar as restrições já existentes no cliente e servidor: conversa não aplica edições; geração de resumo aceita apenas summary; geração de descrição aceita somente description da experiência selecionada. O contexto enviado ao provedor incorpora as alterações locais concluídas.
- Preservar o toggle de IA da sessão, desfazer e proteção contra edição manual concorrente. A resposta da IA não pode aplicar uma edição recebida após mudança de sessão/revisão.

## Validação

O teste do motor acrescenta 12 variantes de artigo/instrução e cenários de coordenação, negação, condição, aspas e escopo. As 600 mensagens de regressão, 39 cenários congelados, 161 casos naturais, 64 casos de QR, API, auditoria, bloqueio de IA e 33 contratos de chat continuam passando. Tipos e build passam. As 301 consultas do banco/calibração/teste mantêm compatibilidade; catálogo, consulta v4 e assets do modelo não mudam.

O navegador usa o editor real em 390 e 1440 px com provedor simulado. Valida a frase exata, uma única chamada com generation.target=summary, descarte de uma idade não solicitada devolvida pelo provedor, contexto atualizado após edição local, negação sem chamada, desfazer e edição manual durante a espera. Executar com INTENT_GENERATION_ONLY=1 e INTENT_TEST_ORIGIN apontando para a versão validada.

Estes testes validam interpretação, encaminhamento e aplicação. A qualidade editorial de uma resposta real do DeepSeek depende do texto e do provedor; o modelo local não produz o texto revisado. Com IA desligada na sessão, o pedido de geração é bloqueado e o usuário recebe orientação para editar pelo card.

O relatório de produção e os resultados do navegador ficam em artifacts/intent-engine/mixed-generation-*.
