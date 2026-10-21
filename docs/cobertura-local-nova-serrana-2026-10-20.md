# Cobertura local de Nova Serrana — 20/10/2026

## Diagnóstico e resultado

A consulta sem filtro de cargo encontrava somente um anúncio em Nova Serrana:
Consultor de Vendas, da Cellular.com, via Empregando Brasil. Não era o total de
vagas da cidade; era a cobertura incompleta do catálogo do VelCurrículo.

O catálogo nacional Jooble consultado tinha 822 anúncios armazenados e cinco
pesquisas nacionais de 100 resultados. A fonte informava 290.152 correspondências
nacionais. Uma amostra dessa dimensão não assegura cobertura por município.

Uma consulta adicional, específica para Nova Serrana, retornou 81 anúncios,
dos quais 78 indicavam Nova Serrana na localização. Os outros três mantiveram
sua localização original e não foram incluídos artificialmente na busca local.
Foram preservados os horários de confirmação dos anúncios nacionais e a
âncora da atualização diária nacional; importar a cidade não reconfirmou
os demais anúncios.

A integração direta de empregadores acrescentou outros cinco anúncios locais.
A interface publicada mostrou 84 anúncios para a cidade: 78 do Jooble, cinco
da Sólides e o anúncio anterior do Empregando Brasil. A contagem é de anúncios
na seleção das fontes integradas, não um censo das vagas existentes nem garantia
de posições únicas entre fontes diferentes.

Busca pública: https://velcurriculo.com.br/vagas?local=Nova%20Serrana.

## Mudanças publicadas

- A localização ignora diferenças de pontuação e acentuação. Nova Serrana,
  Nova Serrana MG, Nova Serrana/MG e Nova Serrana, MG encontram o mesmo conjunto.
  Os filtros de cargo, área e modalidade continuam sendo aplicados.
- A atualização Jooble mantém o orçamento automático máximo de cinco chamadas:
  quatro páginas nacionais e uma página específica para Nova Serrana.
  O cursor nacional avança três páginas de continuação, com a primeira página
  nacional renovada e a pesquisa municipal sempre executada, mesmo quando a
  travessia nacional chega ao fim. Isso não transforma a busca pública em
  consultas ilimitadas ao fornecedor.
- Foi adicionado um conector para as páginas públicas de empregadores Sólides,
  utilizando o mesmo endpoint público que as páginas de carreiras usam.
  Foram configurados Sicoob Credinova, Arc Consultoria / Conectamais, Locatelli
  e Open Contabilidade. A integração usa os workers e crons existentes.
- O conector percorre todas as páginas de cada empregador e confere contagem,
  IDs distintos, identidade da empresa, anúncio externo e visível, aceitação
  de currículos, localização no Brasil e prazo de candidatura. Respostas
  incompletas ou falhas preservam o estado anterior sem renovar sua confirmação.
- Apenas anúncios válidos são incorporados. A Open Contabilidade apresentava
  dez registros com prazo vencido: nenhum foi contado como oportunidade ativa.
  Bancos de talentos, vagas ocultas e processos encerrados também são excluídos.
- A data original para JobPosting é conferida no anúncio original, vinculando
  empresa, identificador da vaga e título. A configuração de Google Vagas do
  anúncio é mantida separada da evidência de data. A descrição inclui os campos
  adicionais de requisitos, benefícios e contratação fornecidos pela origem.
- A coleta tem limite de tamanho por página e por feed, prazo por execução,
  lotes de até oito verificações adicionais e intervalo de nova tentativa.
  Respostas 401/403/429 interrompem novas verificações do empregador e respeitam
  Retry-After. Nenhuma chave ou conta foi trocada para contornar limites.

## Carga inicial e produção

O novo conector incorporou 65 anúncios de empregadores em várias cidades;
54 tiveram os dados necessários para JobPosting conferidos na página original.
Os outros onze continuam acessíveis na busca comum sem JobPosting.

Deployment READY: `dpl_439t9FZwPudxTKmgXeWhC5oZMdFp`.
Domínio: https://velcurriculo.com.br.
Snapshot: `artifacts/intent-deploy-1792512548771`.
Hash: `60b29ad935947a2f1071357cf1130b26bc11c08fb800aef4ac745da21c122533`.
As 44 definições de cron estavam habilitadas nessa versão. Foram mantidas
as doze funções de API existentes, sem serviço pago adicional.

Typecheck, build, verificação dos imports nativos e testes de Sólides, Jooble,
empregadores, Lever, registro, publicação, automação e descoberta passaram.
A interface pública foi testada com Nova Serrana MG, sem vírgula, e mostrou
84 resultados. A verificação adicional das páginas, API e paginação fica em
`artifacts/nova-serrana-production-verification.json`.

## Limites e continuidade

Esta entrega corrige a cidade citada e acrescenta uma integração regional
reutilizável. A prioridade municipal do Jooble está configurada para Nova
Serrana; as demais cidades não ganharam consultas individuais automaticamente.
A cobertura nacional continua parcial e deve ser ampliada com outros
empregadores e fontes municipais, acompanhando contagens por cidade.

O Jooble continua sujeito à franquia gratuita total por chave, e os serviços
existentes continuam sujeitos às próprias franquias. A página de pesquisa
consulta o catálogo compartilhado; cada visitante não gera uma nova chamada
ao Jooble. Anúncios indisponíveis deixam de ser elegíveis conforme a
confirmação da fonte e os prazos do mecanismo de disponibilidade.

Quantidade no catálogo, elegibilidade de JobPosting, notificação aceita e
exibição no Google Vagas são medidas diferentes. Os 84 anúncios locais não
foram apresentados como 84 resultados já exibidos no Google Vagas.

## Evidências e fontes

- `artifacts/nova-serrana-coverage-audit.json`: diagnóstico anterior.
- `artifacts/jooble-nova-serrana-targeted-import.json`: consulta municipal.
- `artifacts/solides-initial-import-final.json`: importação dos empregadores.
- `artifacts/nova-serrana-production-verification.json`: verificação pública.
- `artifacts/nova-serrana-84-vagas-producao.png`: captura da interface publicada.

Páginas públicas dos empregadores:
https://sicoobcredinova.vagas.solides.com.br/,
https://arcconsultoria.vagas.solides.com.br/,
https://franquiairmaoslocatellioboticario.vagas.solides.com.br/ e
https://scaldinigarciacontabilidade.vagas.solides.com.br/.
