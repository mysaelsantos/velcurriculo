# Chave independente para pedidos Pix

A proteção nativa contra senhas vazadas permanece adiada por decisão do usuário. A configuração de e-mail aguarda a automação que ele fornecerá. Esta etapa trata exclusivamente da cifra de segredos e respostas persistidos em payment_requests.

## Implementação

- Novos valores usam AES-256-GCM, IV aleatório de 12 bytes, envelope v1 e contexto autenticado. A escrita exige PAYMENT_REQUEST_ENCRYPTION_KEY; não reutiliza SUPABASE_SERVICE_ROLE_KEY.
- Valores antigos sem versão continuam legíveis com a chave dedicada anterior ou a chave de serviço atual. A chave de serviço é utilizada somente para leitura desse legado. Valores v1 usam exclusivamente a chave independente; retirar a versão não permite decifrá-los como legado.
- Chave ausente/curta, versão desconhecida, formato inválido ou autenticação criptográfica malsucedida retornam erro temporário genérico. Nenhuma resposta parcial ou segredo é registrado.
- Chave de produção gerada com fonte criptográfica e cadastrada como Secret na Vercel pelo stdin da CLI. Chave local independente gerada em .env.local, excluído do Git e do deploy. Nenhum valor foi incluído em relatórios ou código.
- Não há migração de tabela, recifra em massa ou consulta extra durante a edição. A leitura legada pode tentar duas chaves localmente; o checkout conserva o mesmo contrato, identidade do pedido e referência do pagamento.

## Validação

- payment-encryption-tests: escrita independente, IV novo, leitura das duas cifras antigas, adulteração, retirada/troca da versão, formato inválido, ausência de chave e independência da chave de serviço.
- pix-retry-tests: interrupção de persistência, retomada com oferta original, idempotência no provedor, cache novo e legado, ausência de chave antes de criar pedido e pedidos malformados. Chamadas ao provedor simuladas; nenhuma cobrança real.
- checkout-contract-tests: acordo entre Vel, editor clássico e API preservado.
- security-hardening-tests no PostgreSQL 17 descartável: dezesseis cenários aprovados, doze conexões independentes. Contêiner de teste removido ao concluir.
- Typecheck da API aprovado. Build de produção inclui a verificação de importações ESM das doze APIs.

## Operação e limites

Guardar a chave no gerenciador de segredos; não a substituir ou remover sem planejar a leitura dos valores v1 existentes. Também não rotacionar a chave de serviço enquanto houver valores legados que dependam dela, sem preparar sua migração. Uma reversão precisa preservar este leitor compatível e a configuração da chave; retornar diretamente a uma versão anterior que desconhece v1 pode impedir a retomada dos novos pedidos.

A mudança não demonstra pagamentos reais nem entrega de mensagens. Esses testes integrados continuam separados, com dados controlados. Não inclui configuração de e-mail nem ativação do recurso pago de senhas vazadas.
