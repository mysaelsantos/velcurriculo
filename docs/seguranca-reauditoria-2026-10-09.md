# Reauditoria de segurança e cupons

Auditoria executada em 9 de outubro de 2026 sobre o commit de produção 8a2cc2d, com consultas administrativas pelo terminal, sondagens limitadas de produção e bancos PostgreSQL descartáveis. Não foram geradas cobranças, consumidos cupons reais, enviadas mensagens nem criados usuários remotos. Não é uma garantia de ausência de vulnerabilidades.

## Achados

1. **Prioridade alta: desconto pode ultrapassar os limites por checkout antecipado.** Reproduzido com dados controlados: duas intenções de compra abertas antes da liquidação recebem o preço com desconto; depois, os dois pagamentos são aprovados, embora somente um uso seja registrado. A função de consumo impede exceder o contador, mas reconcile_resume_payment aprova o pagamento com coupon_redemption.status=failed. O problema ocorre tanto no limite global de um uso quanto no limite de um uso por e-mail. Há pagamento em ambos os casos; não foi demonstrado download gratuito. A auditoria remota agregada encontrou zero pagamentos aprovados com essa falha até a consulta.
2. **Decisão comercial: cupom ativo com preço de R$ 0,01.** Uma validação real de cupom ativo respondeu desconto 4,99 e valor 0,01, sem expor campos privados. Isso segue a configuração e a regra de preço mínimo, mas exige confirmar se um cupom tão amplo deve permanecer ativo em produção. Não foram alterados códigos nem desativados links.
3. **Limite por endereço, não por pessoa.** O e-mail informado no checkout pode ser trocado. Mesmo corrigindo reservas, limitar por e-mail não impede uso por endereços diferentes ou aliases. Identificação mais forte exige uma decisão sobre experiência e privacidade; não foi imposto login ou outro passo.
4. **Prioridade baixa: e-mail malformado causava 500.** Produção devolveu erro genérico, sem stack ou credenciais, quando email era objeto. Corrigido no código: tipos, comprimento e formato são validados antes do banco; código não é mais coercionado indiscriminadamente pelo roteador. Testes da função e da API confirmam 400 sem consulta em entradas inválidas.

## Evidências de controles funcionando

- Nenhum segredo encontrado em código/histórico/arquivos da aplicação (515 arquivos versionados) e do bot (99 arquivos), incluindo comparação com chaves API configuradas. O scanner passou a examinar também variáveis API_KEY e ler o histórico em fluxo, sem depender do tamanho total do buffer.
- Varredura dos 46 recursos alcançáveis JS/CSS/páginas da versão pública e caminhos privados selecionados: nenhum segredo privado identificado. Chaves publishable/anon do Supabase e identificadores de cliente do Firebase não equivalem à service role.
- npm audit dos dois projetos: zero avisos conhecidos, incluindo dependências de desenvolvimento. Isso não cobre todas as falhas possíveis nem garante cadeia de fornecimento.
- Supabase real: dezesseis migrações com checksums corretos; credenciais de cupons, sessões e transações negadas ao papel anônimo; bucket de arquivos oficiais privado; escrita direta nas tabelas da aplicação negada. Apenas is_public_portal_setting(text) permanece executável como RPC público.
- Permanecem concessões internas TRUNCATE/TRIGGER/REFERENCES em storage. Não foram declaradas revogadas. O schema storage não é exposto pela Data API (406/PGRST106); essas concessões isoladas não demonstram exploração pelo navegador.
- PostgreSQL 17: dezesseis cenários de hardening, dez de conciliação e cadeia completa de schema aprovados; testes com doze/doze/oito conexões independentes. Cobertura inclui limites compartilhados, consumo idempotente, reserva de saque, papéis, rollback e acesso cruzado.
- Download e autorização: estado local falsificado, credenciais de terceiros, snapshot alterado, pagamento pendente/reembolsado, falhas de serviços, papel viewer e links reutilizáveis do WhatsApp tratados pelos testes.
- API do portal e autenticação administrativa: identidades vinculadas, e-mail não confirmado, metadados falsificados, dados de outros proprietários e operações administrativas negadas nos cenários controlados. Sondagens reais negaram dashboard administrativo e portal privado com token inválido.
- Bot: quarenta testes de pagamento, fila, links de retomada, documentos e health aprovados; fornecedores simulados.
- Validação de cupons: desconto fixo/percentual, inativo, inexistente, limite global, limite por e-mail normalizado, projeção pública e entradas malformadas cobertos. Pix mantém a oferta original e identidade do pagamento em novas tentativas.

## Correção recomendada para o achado principal

Reservar o uso do cupom atomicamente **antes de abrir o Pix**, vinculando a reserva à identidade idempotente do pedido e à oferta validada. Reservas pendentes entram nos limites global/por e-mail, mas não geram comissão nem uso liquidado. Na aprovação, converter a reserva uma única vez; liberar em cancelamento/expiração, com tratamento explícito de aprovação tardia e reenvio de webhook. Preservar a oferta de pedidos existentes e a leitura dos formatos antigos do bot.

Não negar um arquivo já pago nem refazer cobranças como remendo para a falta de reserva. Esta auditoria não implementou a mudança de liquidação/reserva nem desativou o cupom ativo. A regra precisa de migração, testes de concorrência e compatibilidade com o bot antes de publicação.

## Evidências externas ao Git

Em ../artifacts/security-validation/: re-audit-verification.json, re-audit-sql.json, remote-readonly.json, public-bundle-audit.json, coupon-settlement-audit.json, re-audit-npm.json, re-audit-bot-npm.json, re-audit-bot-tests.log e postgres-concurrency.json. O código dos cenários reproduzíveis está em scripts/coupon-validation-tests.ts, scripts/coupon-settlement-audit.ts e scripts/security-public-bundle-audit.ts.

Configuração de e-mail continua aguardando a automação do usuário. A proteção paga contra senhas vazadas permanece adiada por sua decisão. Entrega real de e-mails, pagamento real e envio de mensagens a clientes não foram provados por estes testes.
