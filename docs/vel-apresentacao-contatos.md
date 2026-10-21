# Apresentação de texto e telefone — 19/10/2026

O seletor de cargos já capitalizava a inicial; a conversa usava diretamente o trecho extraído. A formatação compartilhada agora apresenta “analista” como “Analista” nas confirmações, no currículo e nos arquivos. A mesma regra alcança nomes, endereços, títulos de experiências, empresas, locais, instituições, cursos, idiomas, habilidades e o início de linhas em resumos/descrições. A grafia interna de marcas como iFood/eSocial, siglas já informadas, e-mails, URLs, IDs e datas é preservada. A regra não transforma todas as palavras em iniciais maiúsculas.

A apresentação é uma cópia: o texto extraído, o currículo original, o histórico e a identidade usada para autorizar downloads continuam intactos. A capitalização não altera campos sem relação com o pedido. Os renderizadores Canva, DOCX, PDF do servidor, prévia HTML e site público usam a mesma regra. O cache de arquivos recebe uma nova versão de renderizador para gerar os arquivos corrigidos no próximo download autorizado, sem mudar o hash do currículo pago.

## Telefones

- `37 999 74 57 23` já contém 11 dígitos; aparece como **37 9 9974-5723**.
- `37 9974-5723`, com DDD válido e oito dígitos iniciados em 9, recebe o 9 inicial na apresentação e no link gerado. O mesmo tratamento vale para o prefixo antigo 8.
- `37 3333-4444` permanece fixo. Prefixos ambíguos, número sem DDD, comprimento inválido e formatos estrangeiros não recebem dígitos inferidos.
- Um celular já completo não recebe outro 9. O código de país 55 é tratado somente quando o comprimento corresponde ao formato internacional; DDD 55 não é removido por engano.
- A máscara de digitação continua separada da apresentação final, evitando inserir um dígito enquanto a pessoa ainda está digitando.
- Links explícitos já fornecidos pelo usuário permanecem links. A normalização de número não consulta o WhatsApp nem comprova existência ou titularidade de conta.

O link gerado para o exemplo é `https://wa.me/5537999745723`. A [orientação oficial do WhatsApp](https://faq.whatsapp.com/5913398998672934/?locale=pt_BR) pede o número internacional completo, sem separadores. A [Anatel](https://www.gov.br/anatel/pt-br/regulado/numeracao/codigos-nacionais/nono-digito) descreve a migração dos celulares para nove dígitos, começando com 9; a [distinção de serviços](https://www.gov.br/anatel/pt-br/regulado/numeracao/perguntas-frequentes) explica os prefixos fixos e o caso do serviço especializado com 7. Não aplicamos uma remoção geral do nono dígito nos links.

## Validação

`npm run test:resume-presentation` verifica 43 casos/grupos, incluindo os exemplos reportados, preservação do original, reversão, países/DDD, capitalização técnica e texto efetivamente exportado em DOCX e PDF nos três modelos.

`npm run test:resume-presentation:browser` verifica o chat e o texto desenhado no currículo, em larguras 390 e 1440, com IA externa desligada. Testa telefone ditado, celular antigo, maiúscula, preservação de contatos e três reversões sucessivas. Capturas e relatórios ficam em `artifacts/resume-presentation`.
