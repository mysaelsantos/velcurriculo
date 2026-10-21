# Vagas na interface Vel

Implementação local de 19/10/2026.

Atualização: a interface foi conectada ao Jooble e publicada posteriormente no mesmo dia. Consulte `jooble-producao-2026-10-19.md` para o estado atual. As observações abaixo registram a primeira etapa da interface.

## Comportamento

- A abertura mantém a introdução existente. O seletor não aparece durante a introdução nem na fase 1.
- Na fase 2, o mesmo seletor passa a ter Currículo, Conversa e Vagas, com o realce azul medido sobre a opção ativa, inclusive com o contador da conversa.
- A tela de vagas tem estado próprio e não modifica o objeto do currículo nem a etapa de edição salva. As camadas de currículo e conversa permanecem montadas.
- O painel de edição e a barra lateral ficam ocultos ao navegar pelas vagas; voltam ao retornar. Escolher um currículo salvo no menu também retorna ao editor.
- O gesto horizontal segue Currículo → Conversa → Vagas. Os limites não dão a volta. Mantêm-se as proteções para inputs, modais e gestos internos da prévia.

## Desenho

Referências estudadas: VelViewToggle, VelApp, vel.css, StepTitle/OptionCard em VelSteps, ConfirmProvider em VelSortable, StableModalOverlay, VelWorkspaceCard e o portal de vagas existente.

Mesma Poppins, azul `#0056d6`, fundo `#eef0f4`, branco, pílulas de vidro, cantos de 20–28 px, ícones finos, sombras leves e animações do fluxo. Cards em duas colunas no desktop e uma no celular. Modal branco com fundo desfocado, detalhe rolável e ações fixas; no celular, ancorado na parte inferior.

Busca por cargo/empresa e cidade/estado; filtros Todas/Presencial/Híbrido/Remoto; favoritos locais; estados de carregamento, erro com nova tentativa, nenhum resultado e nenhuma vaga publicada. A busca filtra o catálogo carregado, sem consultas à API a cada tecla.

Detalhes mostram empresa, cargo, modalidade quando informada, localização, salário ou ausência dele, descrição, tags e domínio de candidatura. Links de candidatura usam a validação de URLs já existente. HTML de descrição não é executado.

O modal recebe foco, bloqueia interação com o fundo, mantém Tab dentro dele, fecha com Escape e restaura o foco ao card. Favoritos são deste aparelho e não são candidaturas nem sincronização com a conta.

## Dados e alcance

A interface consulta `/api/portal/jobs`, endpoint público existente de vagas publicadas (atualmente até 50 anúncios). O carregamento ocorre apenas ao abrir Vagas. Não houve migração, publicação de dados de demonstração, alteração do banco ou chamada ao Jooble por esta interface. Nenhuma chave de API foi colocada no frontend.

A sincronização do Jooble é uma próxima implementação independente. A busca atual é local e não representa uma pesquisa em todas as vagas do Brasil. Recomenda-se conectar o importador e evoluir a API para paginação/filtros no servidor quando o catálogo crescer.

Prévia local: `http://127.0.0.1:5189/scripts/vel-jobs-preview.html`. Contém quatro anúncios explicitamente de demonstração e seletor de estados; os dados de demonstração estão somente em `scripts/` e não são importados pelo aplicativo nem incluídos como página no build de produção.

## Validação

- `npm run typecheck`: passou.
- `npm run build`: passou, incluindo verificações de importações ESM do servidor.
- `node --import tsx scripts/vel-jobs-tests.ts`: busca com e sem acentos, filtros combinados, modalidade desconhecida, URLs inválidas, navegação entre as três telas, favoritos corrompidos e armazenamento indisponível.
- Revisão visual no Chrome: composição desktop, cards no layout móvel, filtro Remoto, salvar/remover favorito, detalhes, botão externo e Escape com retorno do foco ao card.
- A introdução real foi aberta e não mostrou o seletor. A revisão interativa completa das transições do editor e dos gestos não foi concluída: a navegação local foi desativada nas configurações do Work durante a verificação. O teste de navegador do seletor foi atualizado para três opções, mas não executado nesta etapa.

Não publicado em produção.
