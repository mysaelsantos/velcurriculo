# Validação cruzada de cupons

Implementada no servidor, com migração 202610090004. O histórico existente dos pagamentos com cupom recebeu sinais derivados dos snapshots privados. Não depende de flags do navegador nem de fingerprints enviados pelo cliente.

## Critérios e privacidade

E-mail continua sendo um sinal, mas não define sozinho a elegibilidade. A comparação também considera combinações de nome com telefone, nome com idade/cidade, nome com experiência específica, telefone com experiência e idade/cidade com experiência específica. Acentos, caixa, pontuação e prefixo brasileiro do telefone são normalizados. Bairro e IDs/reordenação das experiências não determinam a identidade.

Idade, cidade ou telefone compartilhado isolados não causam bloqueio. Experiências vazias, descrições curtas e biografias genéricas não identificam pessoas. A normalização das experiências exige empresa, cargo e uma descrição com pelo menos oitenta caracteres normalizados. A regra respeita max_uses_per_user; não impõe um uso se o administrador permite mais.

Os sinais são hashes SHA-256 de combinações, armazenados na tabela privada de transações e recalculados por trigger. Não são enviados ao navegador. São pseudônimos, não anonimização irreversível de dados de baixa entropia; os snapshots originais continuam protegidos pelas permissões existentes. Funções de decisão e inserção são executáveis somente pelo serviço. Resposta de inelegibilidade: "Este cupom não está disponível para este currículo." Não informa qual critério coincidiu.

Vel e editor clássico enviam os dados do currículo na validação, sem a foto. Chamadas antigas sem snapshot continuam recebendo uma cotação compatível; a criação do Pix exige o snapshot real e sempre executa a decisão definitiva antes do provedor.

## Concorrência e retomada

A inserção do pedido com desconto ocorre sob lock do cupom. Pagamentos anteriores e pedidos pendentes recentes entram nos limites global e de identidade; duas requisições não conseguem simultaneamente reservar o último uso. Repetição da mesma referência preserva a transação e a oferta original; as referências novas recebem validação nova. Nenhuma comissão é antecipada por reserva.

Um pedido pendente reserva durante doze minutos, comparado com a validade normal do Pix de dez minutos. Depois desse período, um pedido abandonado deixa de ocupar vaga; pagamentos efetivamente confirmados permanecem no histórico. Pedidos anteriores e pagamentos com confirmação tardia continuam sendo honrados: não há negativa de arquivo já pago. Uma falha prolongada de conciliação que atravesse a expiração ainda pode causar excesso de desconto por confirmação tardia. Essa borda exige reconciliação de expiração com o provedor antes de tratar o limite como absoluto; não foi prometido bloqueio universal.

## Validação e impacto

- PostgreSQL 17 com doze conexões independentes: troca de e-mail, acentos, telefone formatado, bairro e IDs; dados genéricos; telefone de família; coincidência de idade/cidade; histórico pago, expiração, mesma referência e disputas por limite global e identidade.
- API: identidade recusada retorna mensagem genérica; recusa da reserva não chama Mercado Pago. Testes de retomada, contrato dos editores, cifragem legada e entradas malformadas preservados.
- Cadeia completa com dezessete migrações passou em PostgreSQL descartável. Ensaio remoto com rollback aprovado antes da aplicação real; hashes dos arquivos aplicados são preservados.
- Não há consultas por alteração de campo, durante digitação ou atualização da prévia. O custo fica na validação explícita de cupom e na criação do pagamento; índices e sinais persistidos evitam recalcular snapshots antigos a cada consulta.

Não exige login, CPF, CAPTCHA ou verificação adicional de telefone. Os dados do currículo ainda são declarados pelo usuário e podem ser alterados; trata-se de detecção de reutilização com sinais combinados, não prova de identidade. Semelhanças podem produzir falsos positivos, especialmente homônimos com idade/cidade iguais; monitorar recusas sem registrar os dados comparados. O cupom GLEYSE e seu desconto não foram alterados.
