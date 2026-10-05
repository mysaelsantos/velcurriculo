/**
 * Prova que um erro do watcher nao mata o servidor de dev.
 *
 * O defeito que isto guarda: `fs.watch` emite `EBUSY` ao vigiar um arquivo travado — perfil
 * do Chromium criado pelas suites visuais, diretorio temporario de ferramentas de edicao,
 * lock do LibreOffice — e o Vite nao tratava o evento. O Node promove 'error' sem tratador a
 * excecao, e o servidor de dev morria no meio do desenvolvimento, sem relacao aparente com o
 * trabalho em curso. Aconteceu tres vezes nesta base antes do plugin `watcherResilience`.
 *
 * O teste sobe o Vite com o config DO PROJETO, confere que existe tratador de 'error', emite
 * um erro sintetico e verifica que ele vira aviso logado em vez de derrubar o processo. Sem o
 * plugin em `vite.config.ts`, a assercao de tratador falha — e, sem tratador, o proprio
 * `emit` lanca, o que tambem reprova o teste.
 */
import path from 'node:path';
import { createServer } from 'vite';

const falhas: string[] = [];
const ok = (condicao: unknown, mensagem: string) => {
  if (!condicao) falhas.push(mensagem);
};

const servidor = await createServer({
  configFile: path.resolve('vite.config.ts'),
  logLevel: 'silent',
  // Nao chama `listen()`: a porta e irrelevante e nao colide com o dev server em uso.
  server: { port: 0, host: '127.0.0.1' },
});

try {
  const ouvintes = servidor.watcher.listenerCount('error');
  ok(ouvintes >= 1, `o watcher precisa de tratador de 'error' (encontrado ${ouvintes}) — o plugin watcherResilience sumiu de vite.config.ts?`);

  const capturados: string[] = [];
  const logger = servidor.config.logger as unknown as { warn: (mensagem: string) => void };
  const warnOriginal = logger.warn.bind(logger);
  logger.warn = (mensagem: string) => { capturados.push(String(mensagem)); };

  let derrubou = false;
  try {
    servidor.watcher.emit('error', new Error('EBUSY: resource busy or locked, watch (simulado)'));
  } catch (erro) {
    derrubou = true;
    ok(false, `o erro do watcher propagou como excecao: ${(erro as Error).message}`);
  } finally {
    logger.warn = warnOriginal;
  }

  ok(!derrubou, 'erro do watcher nao pode derrubar o processo');
  ok(
    capturados.some((mensagem) => mensagem.includes('watcher')),
    `o erro precisa virar aviso logado (capturado: ${JSON.stringify(capturados)})`,
  );
} finally {
  await servidor.close();
}

if (falhas.length) {
  falhas.forEach((falha) => console.error(`FAIL ${falha}`));
  process.exit(1);
}

console.log('vite-watcher-resilience: erro do watcher vira aviso e o servidor continua de pe');
