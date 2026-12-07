# VelCurrículo

Gerador de currículos para quem busca emprego no Brasil, muitas vezes o
primeiro. A pessoa preenche um formulário guiado, vê o currículo montado em
tempo real e baixa o PDF pronto, compatível com sistemas de triagem (ATS).

*A resume builder for Brazilian job seekers: guided form, live preview,
ATS-friendly PDF export, AI-assisted writing. MIT licensed.*

## O que faz

- Formulário guiado com pré-visualização ao vivo do currículo
- Exportação em PDF com camada de texto legível por ATS
- Importação de currículo existente (PDF e Word) com leitura por IA
- Sugestões de texto e de habilidades com IA (Google Gemini)
- Currículos salvos e painel administrativo (Firebase)
- Pagamento por Pix (Mercado Pago) para liberar o download

## Tecnologias

React 18 + TypeScript + Vite no navegador; funções Netlify no servidor;
Firebase (Auth e Firestore); pdf.js, jsPDF e mammoth para documentos.

## Rodar localmente

Pré-requisito: Node.js 18 ou mais novo.

```bash
cd curriculo
npm install
npm run dev
```

Crie `curriculo/.env.local` (nunca faça commit desse arquivo) com:

| Variável | Para quê |
|---|---|
| `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_MEASUREMENT_ID` | Configuração web do Firebase |
| `GEMINI_API_KEY` | Funções de IA (servidor) |
| `MERCADO_PAGO_ACCESS_TOKEN` | Pagamento por Pix (servidor) |
| `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | Firebase Admin nas funções Netlify |

As variáveis sem `VITE_` só são lidas pelas funções Netlify; para testá-las
localmente use `netlify dev`.

## Estrutura

```
curriculo/
  components/          telas e modais (formulário, prévia, Pix, painel)
  services/            Firebase, Gemini, rastreio
  hooks/               rolagem, zoom, navegação por gesto
  netlify/functions/   IA, leitura de PDF e pagamento
```

## Contribuir

Issues e pull requests são bem-vindos. Para mudanças maiores, abra uma issue
antes para combinarmos o caminho.

## Licença

[MIT](LICENSE) © Marcos Santos
