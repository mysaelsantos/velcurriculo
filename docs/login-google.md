# Login Google da Vel

O perfil do editor, o portal e o admin usam o mesmo cliente Supabase Auth. A entrada é feita por Google OAuth com PKCE, solicitando apenas `openid email profile`. A conta é criada no primeiro acesso, com nome, e-mail e foto retornados pelo Google. A sessão é persistida e renovada pelo SDK.

O backend verifica o token com `auth.getUser`, exige e-mail confirmado, provedor Google nos metadados controlados pelo Supabase e método `oauth` nas declarações do token já verificado. Uma conta vinculada ao Google que ainda tenha uma sessão de senha/OTP não recebe acesso. Permissões administrativas continuam dependendo dos registros de admin. O vínculo dos currículos usa a RPC existente `resolve_verified_profile`, sem transferir um perfil já vinculado a outra identidade.

As rotas públicas `/api/profile/login` e `/api/profile/setup-pin` retornam 410. Os comprovantes de compras continuam autorizando os respectivos downloads, mas uma sessão de compra não entra no portal. A área de afiliados também exige uma sessão Google; o PIN do cupom continua sendo uma autorização específica para consultar a comissão e solicitar saque, sem criar uma sessão de usuário.

## Configuração externa

Projeto Supabase: `bfvfuffwbkgncbcwcvjc` (Vel Currículo). Cliente Google: `710890324185-i5g32lpms0jkbjponjj3e4eiakuve4rm.apps.googleusercontent.com`, projeto `vel-512201`.

1. No cliente Web do Google Cloud, adicionar a URI de redirecionamento `https://bfvfuffwbkgncbcwcvjc.supabase.co/auth/v1/callback`. A origem JavaScript da Vel já existe. O fluxo de redirecionamento implementado não depende do SDK Google One Tap no navegador.
2. No Supabase → Authentication → Sign In / Providers → Google, cadastrar esse Client ID e a chave secreta fornecida pelo usuário, ativar Google e salvar. Manter a validação de nonce e a exigência de e-mail.
3. Em Authentication → URL Configuration, permitir o callback de cada domínio utilizado. Além do callback simples, registrar as variantes de retorno utilizadas:

   ```text
   https://velcurriculo.com.br/auth/callback
   https://velcurriculo.com.br/auth/callback?next=profile
   https://velcurriculo.com.br/auth/callback?next=admin
   https://velcurriculo.com.br/auth/callback?next=affiliate
   https://app.velcurriculo.com.br/auth/callback
   https://app.velcurriculo.com.br/auth/callback?next=profile
   https://app.velcurriculo.com.br/auth/callback?next=admin
   https://app.velcurriculo.com.br/auth/callback?next=affiliate
   http://localhost:5173/auth/callback
   http://localhost:5173/auth/callback?next=profile
   http://localhost:5173/auth/callback?next=admin
   http://localhost:5173/auth/callback?next=affiliate
   http://127.0.0.1:3005/auth/callback
   http://127.0.0.1:3005/auth/callback?next=profile
   http://127.0.0.1:3005/auth/callback?next=admin
   http://127.0.0.1:3005/auth/callback?next=affiliate
   ```

   Acrescentar a porta/origem exata se outro endereço local ou domínio administrativo for utilizado. O código aceita apenas destinos internos conhecidos; `next` não permite URLs externas.
4. Conferir o público-alvo da aplicação no Google Auth Platform: a configuração de teste precisa permitir a conta usada na validação. Para disponibilizar a todos, revisar a publicação do aplicativo OAuth.
5. Para futuras publicações, manter frontend e APIs juntos. A migração para Google já está publicada, com Email desativado no Supabase. Validar uma conta comum e uma administrativa já autorizada.

A chave secreta fica no provedor do Supabase. Não inserir o JSON de credenciais em `public`, no Git, nem em uma variável `VITE_*`. O frontend precisa somente da URL e da chave pública já existentes do Supabase.

Em 21/10/2026, após a autorização do usuário, a URI de retorno foi salva no Google Cloud, o provedor Google foi ativado com as credenciais fornecidas e 24 variantes de retorno com `next` foram adicionadas aos oito endereços já permitidos no Supabase (40 entradas no total). A API pública de configuração confirmou `google: true`. O teste real do portal local foi concluído com a conta indicada pelo usuário: o Google retornou ao portal com nome, e-mail e foto; o currículo da conta já existente foi recuperado corretamente e a sessão continuou ativa após recarregar a página. A versão com frontend e APIs foi publicada em produção em 21/10/2026 (`dpl_GmM23NVHFHErVh1fPzJPu1JLAsfp`), com fingerprint `e4473edd441b099555389310be10c8b09a39e1461e9139c95bf1a32a1408aafb`. O teste real no domínio `velcurriculo.com.br` confirmou nome, e-mail, foto e recuperação do currículo existente. Depois da validação, o provedor Email foi desativado; `/auth/v1/settings` confirmou somente `google` habilitado. Foram acrescentados também os dois callbacks exatos do subdomínio `admin.velcurriculo.com.br`, totalizando 42 retornos permitidos.

## Validação

- `npm run typecheck` e `npm run build`.
- `npm run test:google-auth`: verificação da origem da sessão, dados de perfil, contas vinculadas e recusas antes de consultar dados privados.
- `npm run test:google-auth:browser`: fluxo PKCE com o SDK e roteador reais, interceptando os provedores. Cobre portal, perfil do editor, admin e afiliados, foto, recarga, renovação, logout, cancelamento e código inválido.
- Regressões: `test:admin-auth`, `test:profile-binding`, `test:portal:api`, `test:portal:auth`, `test:profile-capabilities`, `test:download-auth` e `scripts/portal-browser-tests.mjs`.

Os testes de navegador usam Playwright existente no ambiente. Quando necessário, definir `PLAYWRIGHT_MODULE_PATH` com o caminho absoluto de `playwright/index.mjs`, conforme os outros scripts de navegador do projeto. Os testes automatizados não autenticam uma conta real no Google. Após a configuração externa, também foi feito um teste real no navegador com a conta indicada pelo usuário, confirmando retorno OAuth, dados do perfil e acesso ao currículo existente.

Referências: [Google no Supabase](https://supabase.com/docs/guides/auth/social-login/auth-google), [URLs de retorno](https://supabase.com/docs/guides/auth/redirect-urls).

Validação final em produção: a sessão Google sobreviveu à recarga após desligar Email. O retorno OAuth em `admin.velcurriculo.com.br` também foi confirmado. A conta de teste não possui registro em `admin_users` e foi corretamente recusada pelo painel administrativo; nenhuma permissão nova foi concedida. A varredura dos 62 recursos públicos não encontrou segredos expostos. Evidências locais em `artifacts/google-oauth/production-checks.json` e `production-auth-settings.json`.
