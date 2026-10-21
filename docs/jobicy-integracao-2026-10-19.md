# Jobicy: primeira fonte com dados completos

O bloqueio anterior vinha dos dados: Jooble fornece resumo e atualização, mas não a descrição integral nem a data original. A integração Google e a credencial já estavam prontas.

Adicionamos Jobicy como segunda fonte. Sua [documentação oficial](https://jobicy.com/jobs-rss-feed) permite armazenamento e redistribuição em portais, exige atribuição e preservação do endereço de candidatura Jobicy. Utilizamos a API pública sem chave, carteira ou cobrança. Não usamos o acesso comercial que vende links diretos ao ATS. A atribuição aparece nos cards, modal e página pública.

## Comportamento implementado

- Busca diária com `geo=brazil`, páginas de 200 registros, cursor opaco e limite de execução. O relatório informa se a travessia terminou. O servidor confere novamente a elegibilidade geográfica, aceitando Brasil e regiões que o incluem, como LATAM e Worldwide; USA ou Europe isoladamente não passam.
- Texto completo convertido de HTML para texto seguro, com parágrafos e listas preservados. Scripts e estilos são descartados; não truncamos a descrição para transformá-la em resumo.
- Data de publicação recebida da fonte, empregador, remuneração quando declarada, tipo de contrato, link original e identidade externa estável. Não completamos campos com IA ou com a data de importação.
- O schema remoto declara Brasil entre os países elegíveis; isso representa o recorte brasileiro que exibimos, sem afirmar que o empregador contrata exclusivamente no Brasil. As demais condições continuam na descrição integral.
- Registro persistente separado do Jooble para evitar que a sincronização de uma fonte sobrescreva a outra. Falha de um provedor permite usar o outro. O horário de uma fonte não renova artificialmente a confirmação da outra.
- Cache de 24 horas e tolerância de até 48 horas. A rotina diária consulta estados oficiais em lotes de 100 e respeita intervalo mínimo de uma hora entre tentativas de status para o mesmo anúncio.
- `active` confirma disponibilidade; `closed` encerra com HTTP 410; `unknown` suspende candidatura e indexação até confirmação. Sair da janela de descoberta não encerra o anúncio. Uma vaga antiga ainda ativa pode continuar publicada por meio dessa confirmação.
- Páginas completas recebem `JobPosting` e entram no sitemap de vagas. A fila Google usa notificações de atualização e remoção, mantém histórico e retenta falhas. O comando de operador limita os lotes a 20. Aceitação da notificação não comprova indexação ou exibição nos resultados.
- O estado mutável é lido com nonce de cache e `no-store`, e gravado com `cacheControl: 0`. A validação real detectou que o CDN do Storage podia devolver um histórico anterior mesmo depois de um upload bem-sucedido; essa correção protege o controle de envios e de disponibilidade.

## Primeira carga

O teste local de 19/10/2026 recebeu 92 anúncios na seleção brasileira em uma página. Todas as 92 consultas de status retornaram ativas, e as 92 passaram pela validação técnica. Esses números são um retrato dessa fonte e não representam todas as vagas do Brasil. As 143 vagas da seleção Jooble continuam disponíveis com seus próprios links e atribuição, sem receber dados inventados.

Relatórios operacionais ficam em `artifacts/jobicy-probe.json`, `artifacts/jobicy-initial-sync.json` e nos relatórios de publicação/notificações. A carga reutilizou a amostra obtida durante o teste, evitando repetir a descoberta desnecessariamente.

## Operação

```powershell
node --env-file=.env.local --import tsx scripts/jobs-admin.ts status
node --env-file=.env.local --import tsx scripts/jobs-admin.ts maintain
node --env-file=.env.local --import tsx scripts/jobs-admin.ts notify 20
node --env-file=.env.local --import tsx scripts/seed-jobicy-catalog.ts
```

`maintain` respeita a trava diária e inclui a fila Google. `notify` é uma operação do administrador local com a credencial privada, para processar uma carga inicial depois de conferir que as páginas estão publicadas e válidas. A chave Google fica somente em `.env.local`, `.secrets/` e segredo de servidor da Vercel, sem prefixo `VITE_`.

Validação automatizada: `jobicy-integration-tests.ts`, `jobs-registry-tests.ts`, `jobs-publication-tests.ts`, regressão Jooble, API do portal, filtros da interface, typecheck e build. Os testes de contrato usam provedores simulados; as contagens da primeira carga vieram da API real.
