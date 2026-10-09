# Patches locais de dependências

Não são versões oficiais dos mantenedores. Os pacotes são usados pelo lockfile por caminhos locais, com suas licenças preservadas.

- `sprintf-js`: limite de 10.000 para tamanho do formato, largura e precisão antes da alocação. Mantém os formatos normais usados por `argparse`.
- `braces` 3.0.3: rejeita mais de 64 níveis de aninhamento na entrada, antes dos caminhadores recursivos da AST. Mitiga GHSA-vfj7-8cjw-p6xm, para o qual não havia versão corrigida no upstream na consulta de 08/10/2026. Não aceita ASTs externos confiáveis como evidência de segurança: o aplicativo utiliza apenas padrões de arquivos locais.

As regressões e entradas abusivas são verificadas em `npm run test:security:hardening`. O build Tailwind também precisa passar antes de atualizar esses patches. Substituir por releases oficiais compatíveis quando os mantenedores publicarem correções; o resultado do npm audit sozinho não valida um patch local.
