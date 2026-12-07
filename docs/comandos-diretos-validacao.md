# Comandos diretos: revisão de 21/10/2026

O pedido `Desativar o QR Code` caía em conversa porque a regra de visibilidade exigia WhatsApp ou LinkedIn no final da frase. A resposta genérica era uma proteção contra afirmar uma edição inexistente. Os testes anteriores só cobriam comandos com plataforma explícita e não detectavam essa lacuna.

Agora, o comando geral controla a exibição dos QR Codes configurados no currículo, incluindo links extras. Um pedido com plataforma altera apenas o alvo indicado; se houver links duplicados dessa plataforma, pede a escolha. Desativar não apaga contatos ou URLs. QRs extras guardam `enabled: false`; a ausência desse campo preserva o comportamento dos currículos antigos. O contrato compartilhado da prévia e dos arquivos ignora esses links ocultos. A ativação respeita os dados disponíveis e o limite de quatro QRs, sem aplicar um grupo pela metade. O card permite reativar um link oculto. Desfazer restaura inclusive a diferença entre campo ausente e campo preenchido.

A revisão também encontrou e corrigiu `Remova a foto de perfil`, `Deixe sem foto`, `Não quero foto no currículo`, `Adicionar habilidade Comunicação` e alterações de subcampos de experiência/formação com verbos no infinitivo, como `Alterar empresa da primeira experiência para Loja Nova`. Dados pessoais, cores, modelos, idiomas e exclusões de itens foram incluídos na regressão. Perguntas informativas, condições, terceiros, comandos negados e valores literais entre aspas mantêm suas proteções.

Validação:

- `npm run test:intent-direct-audit`: currículo final completo, persistência do formato aceito pela API, QR geral e específico, dados preservados, reativação, capacidade, Desfazer, foto, habilidades, infinitivos, contexto pendente, comandos combinados e recusas.
- `npm run audit:intent-all-fields`: 1.424 execuções cobrindo todos os campos, em diferentes contextos.
- `node scripts/intent-qr-command-browser.mjs`: interface real em 390 e 1440 pixels, comandos sem plataforma, QRs extras, habilidades, respostas, desfazer e persistência. API/conta são simuladas e o modelo está indisponível; comandos locais não chamam o provedor.
- Regressões de comandos diretos, pedidos simples, próximos, reportados, coordenação, engine, desfazer e plataformas QR; typecheck e build.
