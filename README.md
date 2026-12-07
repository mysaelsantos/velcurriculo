# VelCurrículo

Gerador de currículos para quem busca emprego no Brasil, muitas vezes o
primeiro. A pessoa monta o currículo conversando com a **Vel**, uma assistente
que entende texto e voz, vê o resultado em tempo real e baixa o arquivo pronto,
compatível com sistemas de triagem (ATS). O site também reúne vagas de emprego
de várias fontes.

*A resume builder for Brazilian job seekers: a chat and voice assistant (Vel),
live preview, ATS-friendly PDF and Word export, and a job board. MIT licensed.*

Em produção: <https://velcurriculo.vercel.app>

## O que faz

- **Vel, a assistente:** monta e edita o currículo por conversa, digitada ou
  falada ("troque meu telefone", "tire a última experiência"), com desfazer.
- **Pré-visualização ao vivo** e exportação em **PDF** (com camada de texto
  legível por ATS) e em **Word (.docx)**, com QR Code opcional.
- **Importação** de currículo existente (PDF, Word ou foto), com leitura por IA.
- **Sugestões de texto e de habilidades** com IA.
- **Login com Google** e histórico dos currículos e conversas na nuvem.
- **Vagas de emprego** em `/vagas`, coletadas de várias fontes e atualizadas
  todo dia, com páginas indexáveis pelo Google Vagas.
- **Pagamento por Pix** (Mercado Pago) para liberar o download, com cupons.
- **Painel administrativo** com estatísticas, avaliações e relatos de erro.

## Tecnologias

- **Navegador:** React 18, TypeScript, Vite, Tailwind, Framer Motion.
- **Servidor:** Vercel Functions (pasta `api/`) e Vercel Cron para as vagas.
- **Dados e login:** Supabase (Postgres, Auth com Google, Storage).
- **IA:** DeepSeek para leitura e escrita; Gemini só para OCR de imagens e PDFs
  escaneados; Groq (Whisper) para o ditado por voz.
- **Documentos:** motor próprio de diagramação com pdfmake, jsPDF, pdf.js e
  mammoth.

## Rodar localmente

Pré-requisito: Node.js 22.

```bash
npm install
cp .env.example .env.local   # depois preencha as chaves
npm run dev
```

O site abre em <http://localhost:3000>. O `npm run dev` também atende as rotas
`/api/*` (um plugin do Vite executa as funções localmente), então não é preciso
a CLI da Vercel para desenvolver. Para testar em outro aparelho da rede, use
`npm run dev:lan`; para reproduzir exatamente o ambiente da Vercel,
`npm run dev:vercel`.

### Variáveis de ambiente

O [`.env.example`](.env.example) lista todas, com comentários. As essenciais:

| Variável | Para quê |
|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase no navegador |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_PDF_BUCKET` | Supabase no servidor |
| `DEEPSEEK_API_KEY`, `DEEPSEEK_MODEL` | Leitura, escrita e habilidades com IA |
| `GEMINI_API_KEY` | OCR de imagens e PDFs escaneados |
| `GROQ_API_KEY` | Ditado por voz da Vel |
| `MERCADO_PAGO_ACCESS_TOKEN`, `MERCADO_PAGO_WEBHOOK_SECRET` | Pagamento por Pix |
| `APP_BASE_URL` | Endereço público, usado no webhook do Mercado Pago |
| `VITE_PDF_ENGINE=new` | Liga o motor novo de PDF |

Só as variáveis com prefixo `VITE_` vão para o navegador. Chaves secretas
(`SUPABASE_SERVICE_ROLE_KEY`, chaves de IA, tokens) **nunca** levam esse
prefixo, e o `.env.local` nunca entra no repositório.

### Banco de dados

Rode `supabase/schema.sql` no SQL Editor do Supabase, ou pelo terminal, com
`DATABASE_URL` apontando para o pooler:

```bash
npm run db:apply:supabase
```

O passo a passo completo está em
[`docs/setup-supabase-vercel.md`](docs/setup-supabase-vercel.md); o login com
Google, em [`docs/login-google.md`](docs/login-google.md).

## Verificar

```bash
npm run typecheck
npm run build
npm run test:security
```

Há também suítes específicas (`npm run test:pdf`, `test:intent-*`, `test:vel:*`,
`test:voice`, entre outras): veja os scripts em `package.json`.

## Estrutura

```
features/vel/        a Vel: conversa, painel, prévia, vagas, voz
components/          telas e modais do editor clássico e do painel admin
services/            motor de documentos (PDF/Word), IA, Supabase
shared/              regras e contratos usados no navegador e no servidor
api/                 Vercel Functions (IA, PDF, Pix, perfil, vagas)
server/              lógica do servidor: IA, PDF, vagas, segurança, Supabase
packages/            motor de intenções da Vel e servidor de voz opcional
supabase/            schema e migrações do banco
scripts/             testes, auditorias e ferramentas
docs/                estudos, planos e registros de validação
```

## Contribuir

Issues e pull requests são bem-vindos. Para mudanças maiores, abra uma issue
antes para combinarmos o caminho.

## Licença

[MIT](LICENSE) © Marcos Santos
