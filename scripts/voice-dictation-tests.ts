import enhanceHandler from '../api/enhance-text.js';
import { cleanTranscript, composeDictation, fixDomainWords, holdPartial, looksLikeSubtitleJunk } from '../shared/voiceText.js';
import { LinearResampler } from '../shared/voiceResample.js';
import { bytesToBase64, encodeWavPcm16, wavStats } from '../shared/voiceWav.js';
import { Segmenter, type SegmenterEvent } from '../shared/voiceSegmenter.js';
import { acousticRms } from '../shared/voiceActivity.js';
import { MAX_AUDIO_BASE64, handleTranscribeAudio, segmentoSuspeito, transcribeAudio } from '../server/ai/transcribe.js';
import { exigirVivacidade } from './audit-liveness.js';
import { dictationChange, dictationWordDelay } from '../shared/voiceReveal.js';
import { DictationSession } from '../services/voice/dictationSession.js';
import { RemoteBackend } from '../services/voice/remoteBackend.js';
import { LocalBackend } from '../services/voice/localBackend.js';
import { VoiceError, type DictationCallbacks, type DictationView, type TranscriptionBackend } from '../services/voice/types.js';

/**
 * Contrato do ditado por voz: o que o texto ditado vira na barra, o que NÃO pode ir ao provedor
 * (silêncio) e como cada falha do provedor chega ao usuário. O provedor (Groq) é simulado —
 * nenhum teste aqui chama a rede de verdade.
 *
 * Os casos de texto vêm de saídas REAIS medidas no whisper-lab (VERIFICACAO-2026-10-07.md):
 * o parcial que encolhe a cada passada e as grafias "corrículo"/"corrícolo".
 */

process.env.TRANSCRIBE_RATE_LIMIT_PER_HOUR = '0';
process.env.GROQ_API_KEY = 'test-key-nao-e-segredo';

const ok = (condition: unknown, message: string) => { if (!condition) throw new Error(message); };
const tests: Array<{ name: string; run: () => Promise<void> | void }> = [];
const test = (name: string, run: () => Promise<void> | void) => tests.push({ name, run });
const viva = (o: string, n: number, min = 1) => exigirVivacidade((m) => { throw new Error(m); }, o, n, min);

const tone = (seconds: number, amplitude = 0.3) => Float32Array.from({ length: Math.round(16000 * seconds) }, (_, i) => amplitude * Math.sin((2 * Math.PI * 220 * i) / 16000));
const silence = (seconds: number) => new Float32Array(Math.round(16000 * seconds));
// Flat sine waves exercise energy/short words. Long speech needs a changing envelope;
// a 20 s constant sine is a hum, not a recording of a sentence.
const voiced = (seconds: number, amplitude = .3) => Float32Array.from({ length: Math.round(16000 * seconds) }, (_, i) => {
  const t = i / 16000;
  return amplitude * (.65 + .3 * Math.sin(2 * Math.PI * 3 * t)) * Math.sin(2 * Math.PI * 220 * t);
});
const staticNoise = (seconds: number, amplitude = .04) => {
  let seed = 12345;
  return Float32Array.from({ length: Math.round(16000 * seconds) }, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return amplitude * (seed / 0xffffffff * 2 - 1);
  });
};
const wavB64 = (samples: Float32Array) => bytesToBase64(encodeWavPcm16(samples));

/* ------------------------------------------------------------------ texto */

test('parcial nunca encolhe no meio da passada (sequência real do whisper-lab)', () => {
  // Visto em 'probe-run1.log': o texto crescia e voltava para "Olá," a cada nova passada (~2 s).
  const raw = [
    'Olá, meu nome é Maria da Silva.', 'Olá,', 'Olá, meu nome é Maria da', 'Olá, meu nome é Maria da Silva.',
    'Olá, meu nome', 'Olá, meu nome é Maria da Silva.', 'Olá, meu nome é Maria da Silva. Trabalho há cinco anos como',
    'Olá, meu nome é', 'Olá, meu nome é Maria da Silva. Trabalho há cinco anos como auxiliar administrativa em São Paulo e',
  ];
  let shown = '';
  let encolhimentosCrus = 0;
  let encolhimentosMostrados = 0;
  let previousRaw = '';
  for (const item of raw) {
    if (item.length < previousRaw.length) encolhimentosCrus += 1;
    previousRaw = item;
    const next = holdPartial(shown, item);
    if (next.length < shown.length) encolhimentosMostrados += 1;
    shown = next;
  }
  viva('encolhimentos na sequência crua', encolhimentosCrus, 3);
  ok(encolhimentosMostrados === 0, `o texto mostrado encolheu ${encolhimentosMostrados} vez(es)`);
  ok(shown.endsWith('em São Paulo e'), `a versão mais longa deveria prevalecer: "${shown}"`);
});

test('resultado final da passada vale mesmo menor; delta vazio não apaga', () => {
  ok(holdPartial('Olá, meu nome é Maria da Silva. Obrigado', 'Olá, meu nome é Maria da Silva.', true) === 'Olá, meu nome é Maria da Silva.', 'final não substituiu');
  ok(holdPartial('Olá', '') === 'Olá', 'delta vazio apagou o texto');
  ok(holdPartial('', 'Oi') === 'Oi', 'primeiro texto não apareceu');
});

test('vocabulário: "currículo" corrigido em todas as grafias que o modelo produziu', () => {
  const casos: Array<[string, string]> = [
    ['corrículo', 'currículo'], ['corrícolo', 'currículo'], ['corrícolgo', 'currículo'], ['curriculo', 'currículo'], ['Curriculo', 'Currículo'],
    ['currículos', 'currículos'], ['curriculos', 'currículos'], ['CURRICULO', 'CURRÍCULO'],
  ];
  for (const [entrada, esperado] of casos) ok(fixDomainWords(entrada) === esperado, `"${entrada}" → "${fixDomainWords(entrada)}" (esperado "${esperado}")`);
  const real = 'Trabalho há cinco anos como auxiliar administrativa em São Paulo e que era o fazer o meu corrícolo. Seio usar a excel, atendimento ao cliente e emissão de notas fiscais.';
  const corrigido = fixDomainWords(real);
  ok(corrigido.includes('meu currículo.') && corrigido.includes('usar a Excel,'), `frase real mal corrigida: ${corrigido}`);
  viva('grafias de currículo testadas', casos.length, 8);
});

test('vocabulário: não mexe em palavras parecidas nem em frases comuns', () => {
  // "curricular" é palavra legítima de currículo ("estágio curricular"): nunca pode virar "currículo".
  for (const intocada of ['círculo', 'circuito', 'carrossel', 'currículo vitae', 'curriculum vitae', 'Curriculum Vitae', 'particular', 'calculadora', 'Cadastro de clientes', 'estágio curricular', 'atividades curriculares', 'extracurricular', 'correção', 'correndo', 'criativo']) {
    ok(fixDomainWords(intocada) === intocada, `"${intocada}" foi alterada para "${fixDomainWords(intocada)}"`);
  }
  // O whisper-base escreve "curriculum" ao ditar em português (visto no teste ponta a ponta em produção).
  ok(fixDomainWords('quero fazer o meu curriculum.') === 'quero fazer o meu currículo.', `"curriculum" sozinho: ${fixDomainWords('quero fazer o meu curriculum.')}`);
  ok(fixDomainWords('Curriculums') === 'Currículos', 'plural de curriculum');
  ok(fixDomainWords('whatsapp e linkedin, cnh B') === 'WhatsApp e LinkedIn, CNH B', 'marcas não normalizadas');
});

test('créditos de legenda inventados são lixo; palavras comuns não', () => {
  for (const lixo of ['Legendas pela comunidade Amara.org', 'Subtitles by the Amara.org community', 'Inscreva-se no canal e ative o sininho', 'Tradução e legendas por João']) {
    ok(looksLikeSubtitleJunk(lixo), `não pegou: "${lixo}"`);
  }
  for (const fala of ['Obrigado.', 'E aí', 'Sim.', 'Tchau, até amanhã', 'Trabalhei com legendas de filmes na empresa X']) {
    ok(!looksLikeSubtitleJunk(fala), `descartou fala legítima: "${fala}"`);
  }
});

test('barra: ditado entra no cursor com espaço e maiúscula certos', () => {
  const c1 = composeDictation({ before: '', after: '' }, ['trabalho há cinco anos'], 'como auxiliar');
  ok(c1.value === 'Trabalho há cinco anos como auxiliar' && c1.caret === c1.value.length, `vazio: ${JSON.stringify(c1)}`);
  const c2 = composeDictation({ before: 'Sou vendedora', after: '' }, ['e gosto de atender'], '');
  ok(c2.value === 'Sou vendedora e gosto de atender', `continuação: ${c2.value}`);
  const c3 = composeDictation({ before: 'Sou vendedora.', after: '' }, ['trabalhei na Loja X'], '');
  ok(c3.value === 'Sou vendedora. Trabalhei na Loja X', `nova frase: ${c3.value}`);
  const c4 = composeDictation({ before: 'Atuo como ', after: ' em São Paulo' }, ['vendedora'], '');
  ok(c4.value === 'Atuo como vendedora em São Paulo' && c4.caret === 'Atuo como vendedora'.length, `meio do texto: ${JSON.stringify(c4)}`);
  const c5 = composeDictation({ before: 'Oi', after: '!' }, ['tudo bem'], '');
  ok(c5.value === 'Oi tudo bem!', `pontuação depois: ${c5.value}`);
  const c6 = composeDictation({ before: 'abc', after: 'def' }, [], '   ');
  ok(c6.value === 'abcdef' && c6.caret === 3, `sem ditado não pode mexer no texto: ${JSON.stringify(c6)}`);
});

/* -------------------------------------------------------------------- WAV */

test('animação: preserva os dois lados do cursor e identifica refinamentos e remoções', () => {
  const cases: Array<[string, string, string]> = [
    ['Atuo em São Paulo', 'Atuo como vendedora em São Paulo', 'como vendedora '],
    ['Sei usar Exel.', 'Sei usar Excel.', 'c'],
    ['Olá, obrigado', 'Olá,', ''],
    ['', 'Olá 👩🏽‍💻, sou Júlia.', 'Olá 👩🏽‍💻, sou Júlia.'],
    ['Texto igual', 'Texto igual', ''],
  ];
  for (const [before, after, changed] of cases) {
    const { start, end } = dictationChange(before, after);
    ok(after.slice(start, end) === changed, `trecho alterado incorreto: ${after.slice(start, end)}`);
  }
  ok(dictationWordDelay(99, 100) <= .25, 'frase longa criou espera maior que 250 ms');
  ok(dictationWordDelay(0, 1) === 0, 'uma palavra ficou esperando');
});

test('WAV: codifica, mede energia e distingue fala de silêncio', () => {
  const fala = encodeWavPcm16(tone(1.5));
  const fa = wavStats(fala, 0.008);
  ok(fa !== null && Math.abs(fa.durationS - 1.5) < 0.01 && fa.sampleRate === 16000, `fala: ${JSON.stringify(fa)}`);
  ok(fa !== null && fa.activeRatio > 0.95 && fa.rms > 0.15, `fala deveria ser ativa: ${JSON.stringify(fa)}`);
  const mudo = wavStats(encodeWavPcm16(silence(2)), 0.008);
  ok(mudo !== null && mudo.activeRatio === 0 && mudo.rms === 0, `silêncio deveria ser inativo: ${JSON.stringify(mudo)}`);
  const ruido = wavStats(encodeWavPcm16(tone(1, 0.004)), 0.008);
  ok(ruido !== null && ruido.activeRatio === 0, `ruído de fundo baixo não é fala: ${JSON.stringify(ruido)}`);
  ok(wavStats(new Uint8Array([1, 2, 3])) === null && wavStats(new TextEncoder().encode('OggS'.repeat(30))) === null, 'lixo/Ogg virou WAV');
});

test('base64: ida e volta bate com o Buffer, inclusive acima do bloco de 32 KB', () => {
  const bytes = encodeWavPcm16(tone(3)); // ~96 KB
  viva('bytes acima de 32 KB', bytes.length > 0x8000 ? 1 : 0);
  ok(bytesToBase64(bytes) === Buffer.from(bytes).toString('base64'), 'base64 divergente do Buffer');
});

test('limpeza: anotações do modelo saem, o texto e o vocabulário ficam', () => {
  ok(cleanTranscript('[Música] Olá, meu nome é Ana. (risos)') === 'Olá, meu nome é Ana.', `anotações: "${cleanTranscript('[Música] Olá, meu nome é Ana. (risos)')}"`);
  ok(cleanTranscript('[BLANK_AUDIO]') === '' && cleanTranscript('♪♪') === '', 'só anotação deveria virar vazio');
  ok(cleanTranscript('Legendas pela comunidade Amara.org') === '', 'crédito de legenda passou');
  ok(cleanTranscript('Sou formada (em 2019) e sei usar excel.') === 'Sou formada (em 2019) e sei usar Excel.', 'parênteses legítimos foram apagados');
  ok(cleanTranscript('  Quero   meu corrículo ') === 'Quero meu currículo', 'espaços/vocabulário');
});

/* --------------------------------------------------------- reamostragem */

const sine = (seconds: number, rate: number, hz = 440) => Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / rate));

test('reamostragem 48 kHz → 16 kHz: duração e amplitude se mantêm', () => {
  const out = new LinearResampler(48000, 16000).process(sine(1, 48000));
  ok(Math.abs(out.length - 16000) <= 2, `1 s deveria dar ~16000 amostras, deu ${out.length}`);
  const peak = out.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  ok(peak > 0.48 && peak < 0.52, `amplitude alterada: ${peak.toFixed(3)}`);
  ok(new LinearResampler(16000, 16000).process(sine(0.1, 16000)).length === 1600, 'mesma taxa deveria passar direto');
});

test('reamostragem em blocos é idêntica à de uma vez só (sem estalo na emenda)', () => {
  const whole = sine(0.5, 44100);
  const um = new LinearResampler(44100, 16000).process(whole);
  const resampler = new LinearResampler(44100, 16000);
  const partes: Float32Array[] = [];
  const tamanhos = [1024, 1000, 777, 4096, 1];
  let at = 0;
  let k = 0;
  while (at < whole.length) {
    const n = tamanhos[k++ % tamanhos.length];
    partes.push(resampler.process(whole.subarray(at, Math.min(at + n, whole.length)).slice()));
    at += n;
  }
  const junto = cat(...partes);
  viva('blocos processados', partes.length, 5);
  ok(Math.abs(junto.length - um.length) <= 1, `comprimentos: ${junto.length} × ${um.length}`);
  let maior = 0;
  for (let i = 0; i < Math.min(junto.length, um.length); i += 1) maior = Math.max(maior, Math.abs(junto[i] - um[i]));
  ok(maior < 1e-5, `diferença máxima ${maior}`);
});

/* ------------------------------------------------------------ segmentador */

/** Alimenta o segmentador em blocos de 1024 amostras (o tamanho que o AudioWorklet entrega). */
const feed = (seg: Segmenter, samples: Float32Array) => {
  const events: SegmenterEvent[] = [];
  for (let i = 0; i < samples.length; i += 1024) events.push(...seg.push(samples.subarray(i, Math.min(i + 1024, samples.length))));
  return events;
};
const cat = (...parts: Float32Array[]) => {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};
const phrases = (events: SegmenterEvent[]) => events.filter((e): e is Extract<SegmenterEvent, { type: 'phrase' }> => e.type === 'phrase');

test('segmentador: "Sim." (0,45 s de fala) vira frase — o streamer antigo descartava em silêncio', () => {
  const seg = new Segmenter();
  const events = feed(seg, cat(silence(1), tone(0.45), silence(1.5)));
  const frases = phrases(events);
  ok(frases.length === 1, `esperada 1 frase, vieram ${frases.length}: ${events.map((e) => e.type).join(',')}`);
  ok(frases[0].speechMs >= 350 && frases[0].speechMs <= 520, `tempo de fala: ${frases[0].speechMs}`);
  const duracao = frases[0].audio.length / 16000;
  ok(duracao >= 0.5 && duracao <= 1.1, `frase deveria ter fala + margens (~0,9 s), tem ${duracao.toFixed(2)} s`);
  ok(!events.some((e) => e.type === 'discarded'), 'a fala curta foi tratada como ruído');
});

test('segmentador: estalo de 0,1 s é descartado de forma explícita, sem frase', () => {
  const seg = new Segmenter();
  const events = feed(seg, cat(silence(1), tone(0.1), silence(1.5)));
  ok(phrases(events).length === 0, 'ruído virou frase');
  ok(events.some((e) => e.type === 'discarded'), 'o descarte não deixou rastro');
});

test('segmentador: duas frases separadas por 1 s de silêncio saem separadas e em ordem', () => {
  const seg = new Segmenter();
  const events = feed(seg, cat(silence(0.5), tone(1.2), silence(1), tone(0.8), silence(1.2)));
  const frases = phrases(events);
  ok(frases.length === 2, `esperadas 2 frases, vieram ${frases.length}`);
  ok(frases[0].reason === 'silencio' && frases[1].reason === 'silencio', 'motivo do fechamento errado');
  ok(frases[0].audio.length > frases[1].audio.length, 'a 1ª frase (1,2 s) deveria ser mais longa que a 2ª (0,8 s)');
  viva('frases separadas', frases.length, 2);
});

test('segmentador: fecha em 500 ms, mantém pausas internas menores e margens da palavra', () => {
  for (const pause of [.2, .35, .45]) {
    const seg = new Segmenter();
    const events = feed(seg, cat(silence(.5), voiced(.6), silence(pause), voiced(.6), silence(.6)));
    const closed = phrases(events);
    ok(closed.length === 1, `pausa interna de ${pause}s dividiu o pedido`);
    ok(closed[0].speechMs > 1000, 'a segunda parte da fala foi perdida');
  }
  const seg = new Segmenter();
  feed(seg, cat(silence(.5), voiced(.6)));
  ok(phrases(feed(seg, silence(.49))).length === 0, 'encerrou antes da pausa mínima');
  const closed = phrases(feed(seg, silence(.08)));
  ok(closed.length === 1, 'não encerrou em 500 ms mais um bloco de captura');
  ok(closed[0].audio.length / 16000 >= .95, 'cortou as margens da fala');
});

test('segmentador: fala contínua é cortada no limite e o resto sai no flush', () => {
  const seg = new Segmenter();
  const events = feed(seg, voiced(20));
  const limite = phrases(events);
  ok(limite.length === 1 && limite[0].reason === 'limite', `corte por limite: ${JSON.stringify(limite.map((p) => p.reason))}`);
  const duracao = limite[0].audio.length / 16000;
  ok(duracao >= 14.5 && duracao <= 15.9, `1º corte deveria ter ~15 s, tem ${duracao.toFixed(2)} s`);
  const resto = phrases(seg.flush());
  ok(resto.length === 1 && resto[0].reason === 'fim' && resto[0].audio.length / 16000 > 4, `resto no flush: ${JSON.stringify(resto.map((p) => p.audio.length / 16000))}`);
});

test('segmentador: ruído de fundo estável abaixo do limiar não dispara nada', () => {
  const seg = new Segmenter();
  const events = feed(seg, tone(6, 0.004));
  ok(events.length === 0 && seg.snapshot() === null, `eventos com só ruído: ${JSON.stringify(events.map((e) => e.type))}`);
});

test('segmentador: pré-roll mantém o início da palavra e o silêncio longo não vira memória', () => {
  const seg = new Segmenter();
  const events = feed(seg, cat(silence(30), tone(1), silence(1.2)));
  const frases = phrases(events);
  ok(frases.length === 1, `frases: ${frases.length}`);
  const duracao = frases[0].audio.length / 16000;
  ok(duracao >= 1.2 && duracao <= 1.6, `fala de 1 s + margens (~1,45 s), tem ${duracao.toFixed(2)} s — 30 s de silêncio vazaram para a frase?`);
});

test('segmentador: snapshot dá a frase em andamento (para o texto parcial) e some ao fechar', () => {
  const seg = new Segmenter();
  feed(seg, cat(silence(0.5), tone(2)));
  const parcial = seg.snapshot();
  ok(parcial !== null && parcial.length / 16000 > 1.8 && seg.speaking, 'sem snapshot durante a fala');
  feed(seg, silence(1.2));
  ok(seg.snapshot() === null && !seg.speaking, 'snapshot sobrou depois de fechar');
});

test('áudio: offset contínuo, buffer travado e valores inválidos não são voz', () => {
  for (const audio of [new Float32Array(16000).fill(.08), new Float32Array(16000).fill(NaN), new Float32Array(16000).fill(Infinity)]) {
    ok(acousticRms(audio) === 0, 'buffer sem sinal acústico tem energia de fala');
    const seg = new Segmenter();
    ok(phrases([...feed(seg, audio), ...seg.flush()]).length === 0, 'buffer travado virou frase');
  }
  ok(acousticRms(voiced(.45)) > .1, 'sinal com voz perdeu a energia');
});

test('segmentador: 45 s de silêncio, zumbido e ruído estático não geram transcrições repetidas', () => {
  const cases = [silence(45), tone(45, .04), staticNoise(45), new Float32Array(16000 * 45).fill(.06)];
  for (const audio of cases) {
    const seg = new Segmenter();
    ok(phrases([...feed(seg, audio), ...seg.flush()]).length === 0, 'ruído contínuo gerou requisições de transcrição');
    ok(seg.snapshot() === null, 'ruído conservou hipótese parcial');
    const next = phrases(feed(seg, cat(silence(1), voiced(.45), silence(1))));
    ok(next.length === 1, 'a proteção contra ruído impediu a próxima palavra curta');
  }
});

test('segmentador: a fala com offset e fundo estático continua reconhecida', () => {
  const audio = voiced(6, .12), background = staticNoise(6, .005);
  for (let i = 0; i < audio.length; i++) audio[i] += background[i] + .06;
  const seg = new Segmenter();
  const result = phrases(feed(seg, cat(silence(1), audio, silence(1))));
  ok(result.length === 1 && result[0].speechMs > 5000, 'offset/fundo provocou descarte da fala');
});

/* ---------------------------------------------------------------- servidor */

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
const fakeSession = (settleTimeoutMs = 100, onUtterance?: (text: string) => void) => {
  const views: DictationView[] = [];
  const notices: string[] = [];
  const finals: ReturnType<typeof deferred<string>>[] = [];
  let capture!: (audio: Float32Array) => void;
  let interrupted: (() => void) | undefined;
  let releases = 0;
  const mutes: boolean[] = [];
  const backend: TranscriptionBackend = {
    kind: 'server', prepare: async () => undefined, dispose: () => undefined,
    final: async () => { const task = deferred<string>(); finals.push(task); return task.promise; },
  };
  const callbacks: DictationCallbacks = {
    onUtterance,
    onText: view => views.push(view), onState: () => undefined, onProgress: () => undefined,
    onMode: () => undefined, onLevel: () => undefined, onError: text => notices.push(text), onNotice: text => notices.push(text),
  };
  const session = new DictationSession({
    mode: 'server', callbacks, createBackend: async () => backend, settleTimeoutMs,
    startCapture: async (callback, _url, onInterrupted) => { capture = callback; interrupted = onInterrupted; return { contextRate: 16000, setMuted: muted => mutes.push(muted), stop: async () => { releases++; } }; },
  });
  const phrase = (seconds = 0.6, pause = 1) => {
    const audio = cat(voiced(seconds), silence(pause));
    for (let i = 0; i < audio.length; i += 1024) capture(audio.subarray(i, i + 1024));
  };
  const pcm = (audio: Float32Array) => { for (let i = 0; i < audio.length; i += 1024) capture(audio.subarray(i, i + 1024)); };
  return { session, phrase, pcm, views, notices, finals, mutes, released: () => releases, interrupt: () => interrupted?.() };
};

test('sessão: respostas de rede invertidas preservam a ordem das frases na barra', async () => {
  const f = fakeSession();
  await f.session.start();
  try {
    f.phrase(); f.phrase();
    ok(f.finals.length === 2, `esperadas duas requisições: ${f.finals.length}`);
    f.finals[1].resolve('Segunda frase.');
    await settle();
    ok(f.views.every(view => !view.phrases.includes('Segunda frase.')), 'a segunda frase ultrapassou a primeira');
    f.finals[0].resolve('Primeira frase.');
    await settle();
    ok(f.views.at(-1)?.phrases.join(' ') === 'Primeira frase. Segunda frase.', 'ordem final incorreta');
  } finally { f.session.cancel(); }
});

test('sessão: cancelar libera microfone e ignora texto e erro atrasados', async () => {
  const f = fakeSession();
  await f.session.start();
  f.phrase(); f.phrase();
  f.session.cancel();
  const count = f.views.length;
  f.finals[0].resolve('Não pode voltar ao campo.');
  f.finals[1].reject(new Error('rede atrasada'));
  await settle();
  ok(f.released() === 1, 'microfone não foi liberado');
  ok(f.views.length === count && f.notices.length === 0, 'callback escapou após cancelamento');
});

test('sessão: resposta após timeout de parada não altera o texto', async () => {
  const f = fakeSession(1);
  await f.session.start();
  f.phrase();
  await f.session.stop();
  const count = f.views.length;
  f.finals[0].resolve('Texto muito atrasado.');
  await settle();
  ok(f.views.length === count && f.released() === 1, 'resultado escapou após timeout');
});

test('conversa: entrega cada fala uma vez, em ordem, e segue capturando', async () => {
  const delivered: string[] = [];
  const f = fakeSession(100, text => delivered.push(text));
  await f.session.start();
  try {
    f.phrase(); f.phrase();
    f.finals[1].resolve('Segunda fala.'); await settle();
    ok(delivered.length === 0, 'segunda fala ultrapassou a primeira');
    f.finals[0].resolve('Primeira fala.'); await settle();
    ok(delivered.join('|') === 'Primeira fala.|Segunda fala.', 'ordem ou quantidade incorreta');
    ok(f.views.at(-1)?.phrases.length === 0 && f.released() === 0, 'sessão encerrou ou acumulou texto já entregue');
    f.phrase(); f.finals[2].resolve('Segunda fala.'); await settle();
    ok(delivered.length === 3, 'uma nova fala idêntica foi indevidamente deduplicada');
  } finally { f.session.cancel(); }
});

test('conversa: microfone aberto sem fala não chama backend nem envia mensagens; falas iguais continuam válidas', async () => {
  const delivered: string[] = [], f = fakeSession(100, text => delivered.push(text));
  await f.session.start();
  try {
    f.pcm(silence(90)); f.pcm(staticNoise(45)); f.pcm(silence(1));
    ok(f.finals.length === 0 && delivered.length === 0, 'silêncio/estática entrou na fila de ações');
    f.phrase(.45); f.finals[0].resolve('Sim.'); await settle();
    f.pcm(silence(30)); f.phrase(.45); f.finals[1].resolve('Sim.'); await settle();
    ok(delivered.join('|') === 'Sim.|Sim.', 'deduplicação apagou uma resposta realmente repetida');
    f.pcm(silence(45)); ok(f.finals.length === 2, 'silêncio após uma fala reutilizou a transcrição anterior');
  } finally { f.session.cancel(); }
});

test('conversa: corte de áudio longo espera a pausa e concatena todos os fragmentos', async () => {
  const delivered: string[] = [];
  const f = fakeSession(100, text => delivered.push(text));
  await f.session.start();
  try {
    f.phrase(16, 0);
    f.finals[0].resolve('Altere o meu cargo'); await settle();
    ok(delivered.length === 0, 'executou um comando antes do fim da fala');
    f.phrase(0, 1);
    ok(f.finals.length === 2, 'continuação não foi transcrita');
    f.finals[1].resolve('para auxiliar administrativo.'); await settle();
    ok(delivered.join('|') === 'Altere o meu cargo para auxiliar administrativo.', 'fala longa foi separada em ações');
  } finally { f.session.cancel(); }
});

test('conversa: ruído depois do corte longo não autoriza o prefixo incompleto do comando', async () => {
  const delivered: string[] = [], f = fakeSession(100, text => delivered.push(text));
  await f.session.start();
  try {
    f.phrase(16, 0); ok(f.finals.length === 1, 'corte longo não abriu a transcrição');
    f.pcm(staticNoise(5, .08)); f.finals[0].resolve('Remova o'); await settle();
    ok(delivered.length === 0, 'ruído autorizou um comando incompleto');
    f.pcm(silence(1)); f.phrase(); ok(f.finals.length === 2, 'ruído abriu uma transcrição adicional');
    f.finals[1].resolve('Minha idade é 24.'); await settle();
    ok(delivered.join('|') === 'Minha idade é 24.', 'fala seguinte ficou bloqueada pelo ruído');
  } finally { f.session.cancel(); }
});

test('conversa: pausa logo depois do limite técnico encerra a fala anterior', async () => {
  const delivered: string[] = [];
  const f = fakeSession(100, text => delivered.push(text));
  await f.session.start();
  try {
    f.phrase(15.04, 1);
    ok(f.finals.length === 1, `fragmentos inesperados: ${f.finals.length}`);
    f.finals[0].resolve('Fala completa no limite.'); await settle();
    ok(delivered[0] === 'Fala completa no limite.', 'ficou esperando outra fala para encerrar');
  } finally { f.session.cancel(); }
});

test('conversa: falha em um fragmento invalida o comando inteiro e não bloqueia a próxima fala', async () => {
  const delivered: string[] = [];
  const f = fakeSession(100, text => delivered.push(text));
  await f.session.start();
  try {
    f.phrase(16); f.phrase();
    f.finals[0].resolve('Remova'); f.finals[1].reject(new Error('falhou'));
    f.finals[2].resolve('Mude a cor para azul.'); await settle();
    ok(delivered.join('|') === 'Mude a cor para azul.', 'executou parte de um comando que falhou');
  } finally { f.session.cancel(); }
});

test('conversa: cancelamento ignora ações atrasadas e fila de transcrição tem limite', async () => {
  const delivered: string[] = [];
  const f = fakeSession(100, text => delivered.push(text));
  await f.session.start();
  for (let i = 0; i < 9; i++) f.phrase();
  ok(f.released() === 1 && f.notices.length === 1, 'fila cresceu sem limite ou não avisou');
  f.finals.forEach(task => task.resolve('Não executar.')); await settle();
  ok(delivered.length === 0, 'ação escapou depois de encerrar por sobrecarga');
});

test('chamada: silenciar desativa a trilha, descarta fala incompleta e retoma sem reabrir microfone', async () => {
  const delivered: string[] = [];
  const f = fakeSession(100, text => delivered.push(text));
  await f.session.start();
  try {
    f.phrase(16, 0);
    f.session.setMuted(true);
    f.finals[0].resolve('Comando incompleto'); await settle();
    f.phrase();
    ok(delivered.length === 0 && f.finals.length === 1, 'silenciado recebeu fala ou executou fragmento incompleto');
    f.session.setMuted(false); f.phrase();
    f.finals[1].resolve('Fala após reativar.'); await settle();
    ok(delivered.join('|') === 'Fala após reativar.' && f.released() === 0, 'retomada misturou fala antiga ou reabriu microfone');
    ok(f.mutes.join('|') === 'false|true|false', 'trilha não acompanhou o mute');
  } finally { f.session.cancel(); }
});

test('conversa: desconectar microfone encerra captura e ignora ações pendentes', async () => {
  const delivered: string[] = [];
  const f = fakeSession(100, text => delivered.push(text));
  await f.session.start(); f.phrase(); f.interrupt();
  f.finals[0].resolve('Não executar.'); await settle();
  ok(f.released() === 1 && f.notices[0]?.includes('desconectado') && delivered.length === 0, 'desconexão deixou sessão ativa');
});

test('voz local: worker sem resposta tem timeout e ignora resultados tardios', async () => {
  let message: { id: number } | undefined;
  let terminated = false;
  const worker = { onmessage: null as ((event: MessageEvent) => void) | null, onerror: null, postMessage: (next: { id: number }) => { message = next; }, terminate: () => { terminated = true; } };
  const backend = new LocalBackend({ workerFactory: () => worker as unknown as Worker, transcriptionTimeoutMs: 1 });
  let failed = false;
  try { await backend.final(tone(0.6)); } catch { failed = true; }
  worker.onmessage?.({ data: { id: message!.id, type: 'result', text: 'Atrasado' } } as MessageEvent);
  backend.dispose();
  ok(failed && terminated, 'worker travado não foi encerrado');
});

test('rede: timeout aborta a transcrição e dispose aborta todas as requisições', async () => {
  const signals: AbortSignal[] = [];
  const fakeFetch = (async (_url: unknown, init: RequestInit) => {
    const signal = init.signal as AbortSignal; signals.push(signal);
    return new Promise<Response>((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('abort')), { once: true }));
  }) as typeof fetch;
  const backend = new RemoteBackend({ fetchImpl: fakeFetch, requestTimeoutMs: 2, retryDelayMs: 0 });
  let failed = false;
  try { await backend.final(tone(0.6)); } catch { failed = true; }
  ok(failed && signals.length === 1 && signals.every(signal => signal.aborted), 'timeout duplicou o pedido abandonado');
  const next = new RemoteBackend({ fetchImpl: fakeFetch });
  const tasks = [next.final(tone(0.6)), next.final(tone(0.6))];
  await new Promise(resolve=>setTimeout(resolve,0));
  next.dispose();
  const results = await Promise.allSettled(tasks);
  ok(results.every(result => result.status === 'rejected') && signals.length === 3 && signals.every(signal => signal.aborted), 'dispose deixou requisição ativa ou repetiu após encerrar');
});

const makeRes = () => {
  const res: any = { statusCode: 200, body: undefined, headers:{} };
  res.status = (c: number) => { res.statusCode = c; return res; };
  res.json = (b: unknown) => { res.body = b; return res; };
  res.setHeader = (key:string,value:string) => {res.headers[key]=value;return res;};
  return res;
};
const req = (body: Record<string, unknown>) => ({ method: 'POST', headers: {}, body: { task: 'transcribe_audio', mimeType: 'audio/wav', ...body } }) as any;
const groqOk = (payload: object) => new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } });

test('rede: repete somente HTTP 5xx concluído; não repete falha de rede', async () => {
  let calls=0;
  const backend=new RemoteBackend({retryDelayMs:0,fetchImpl:(async()=>++calls===1?new Response('{}',{status:502}):groqOk({text:'Marcos Santos'})) as typeof fetch});
  ok(await backend.final(tone(.6))==='Marcos Santos'&&calls===2,'5xx concluído não foi recuperado');backend.dispose();
  calls=0;
  const offline=new RemoteBackend({retryDelayMs:0,fetchImpl:(async()=>{calls++;throw new Error('network');}) as typeof fetch});
  try{await offline.final(tone(.6));throw new Error('esperava falha');}catch(error){ok(error instanceof VoiceError&&calls===1,'falha de rede duplicou o pedido');}finally{offline.dispose();}
});

test('rede: dispose cancela imediatamente a espera antes de repetir',async()=>{
  let calls=0;
  const backend=new RemoteBackend({retryDelayMs:5000,fetchImpl:(async()=>{calls++;return new Response('{}',{status:502});}) as typeof fetch});
  const task=backend.final(tone(.6));
  await new Promise(resolve=>setTimeout(resolve,10));backend.dispose();
  const result=await Promise.race([task.then(()=>false,()=>true),new Promise(resolve=>setTimeout(()=>resolve(false),100))]);
  ok(result&&calls===1,'cancelamento deixou uma repetição agendada');
});

test('servidor: silêncio e áudio curtíssimo NÃO chamam o provedor', async () => {
  let chamadas = 0;
  const spy = (async () => { chamadas += 1; return groqOk({ text: 'E aí' }); }) as unknown as typeof fetch;
  const mudo = makeRes();
  await handleTranscribeAudio(req({ audio: wavB64(silence(3)) }), mudo, { fetch: spy });
  ok(mudo.statusCode === 200 && mudo.body.text === '' && mudo.body.skipped === 'silencio', `silêncio: ${JSON.stringify(mudo.body)}`);
  const curto = makeRes();
  await handleTranscribeAudio(req({ audio: wavB64(tone(0.1)) }), curto, { fetch: spy });
  ok(curto.body.skipped === 'curto', `curto: ${JSON.stringify(curto.body)}`);
  ok(chamadas === 0, `o provedor foi chamado ${chamadas} vez(es) para áudio sem fala (o Groq inventa "E aí" em silêncio)`);
});

test('servidor: energia DC, zumbido/estática fortes não acionam Whisper mesmo que ele inventasse a frase da imagem', async () => {
  let calls = 0;
  const spy = (async () => { calls++; return groqOk({ text: 'Excel, atendimento ao cliente, notas fiscais, CNH, LinkedIn, WhatsApp.', segments: [{ text: 'Excel, atendimento ao cliente, notas fiscais, CNH, LinkedIn, WhatsApp.', no_speech_prob: 0, avg_logprob: 0 }] }); }) as typeof fetch;
  for (const audio of [new Float32Array(64000).fill(.1), tone(4, .04), staticNoise(4)]) {
    const result = await transcribeAudio({ audio: encodeWavPcm16(audio), mimeType: 'audio/wav' }, { apiKey: 'test', fetch: spy });
    ok(result.text === '' && result.skipped === 'silencio', 'ruído virou texto enviado pelo provedor');
  }
  ok(calls === 0, `foram pagas ${calls} chamadas para ruído`);
});

test('servidor: a frase da imagem não está numa lista proibida quando há fala válida', async () => {
  const expected = 'Excel, atendimento ao cliente, notas fiscais, CNH, LinkedIn, WhatsApp.';
  let prompt: FormDataEntryValue | null | undefined;
  const spy = (async (_url, init) => { prompt = (init?.body as FormData).get('prompt'); return groqOk({ text: expected, segments: [{ text: expected, no_speech_prob: .01, avg_logprob: -.2 }] }); }) as typeof fetch;
  const result = await transcribeAudio({ audio: encodeWavPcm16(voiced(5)), mimeType: 'audio/wav' }, { apiKey: 'test', fetch: spy });
  ok(result.text === expected && prompt === null, 'frase legítima foi apagada ou a dica de vocabulário ainda foi enviada');
});

test('servidor: dica explícita somente do chamador interno; rota pública ignora prompt do cliente', async () => {
  const prompts: Array<FormDataEntryValue | null> = [];
  const spy = (async (_url, init) => { prompts.push((init?.body as FormData).get('prompt')); return groqOk({ text: 'Gleyse.' }); }) as typeof fetch;
  await transcribeAudio({ audio: encodeWavPcm16(voiced(.6)), mimeType: 'audio/wav', prompt: ' Gleyse ' }, { apiKey: 'test', fetch: spy });
  const res = makeRes(); await handleTranscribeAudio(req({ audio: wavB64(voiced(.6)), prompt: 'Inventar Excel WhatsApp' }), res, { fetch: spy });
  ok(prompts[0] === 'Gleyse' && prompts[1] === null, 'rota aceitou um prompt do cliente ou dica interna foi alterada');
});

test('servidor: fala vai ao Groq com os parâmetros certos e a resposta é limpa', async () => {
  let url = '';
  let headers: Record<string, string> = {};
  let form: FormData | null = null;
  const fake = (async (u: string, init: any) => {
    url = u; headers = init.headers; form = init.body;
    return groqOk({
      duration: 2.5,
      text: ' corrículo inventado obrigado',
      segments: [
        { text: ' Quero fazer o meu corrículo.', avg_logprob: -0.2, no_speech_prob: 0.01, compression_ratio: 1.2 },
        { text: ' Obrigado por assistir.', avg_logprob: -1.8, no_speech_prob: 0.9, compression_ratio: 1.1 },
        { text: ' blá blá blá blá blá blá', avg_logprob: -0.3, no_speech_prob: 0.0, compression_ratio: 3.4 },
        { text: ' Sei usar excel.', avg_logprob: -0.3, no_speech_prob: 0.02, compression_ratio: 1.3 },
      ],
    });
  }) as unknown as typeof fetch;
  const res = makeRes();
  await handleTranscribeAudio(req({ audio: wavB64(tone(2.5)) }), res, { fetch: fake });
  const f = form as unknown as FormData;
  ok(res.statusCode === 200, `status ${res.statusCode}`);
  ok(/^guard;dur=[\d.]+, provider;dur=[\d.]+$/.test(res.headers['Server-Timing']||''),'transcrição deve medir a etapa do servidor sem áudio/texto');
  ok(res.body.text === 'Quero fazer o meu currículo. Sei usar Excel.', `texto: "${res.body.text}"`);
  ok(url === 'https://api.groq.com/openai/v1/audio/transcriptions', `URL: ${url}`);
  ok(headers.Authorization === 'Bearer test-key-nao-e-segredo', 'cabeçalho de autorização ausente');
  ok(f.get('model') === 'whisper-large-v3-turbo' && f.get('language') === 'pt' && f.get('response_format') === 'verbose_json', 'parâmetros do Groq errados');
  ok(!f.has('prompt'), 'lista de vocabulário pode ser inventada como transcrição no ruído');
  ok(!JSON.stringify(res.body).includes('test-key'), 'a chave vazou na resposta');
  ok(segmentoSuspeito({ no_speech_prob: 0.9, avg_logprob: -1.8 }) && segmentoSuspeito({ compression_ratio: 3 }) && !segmentoSuspeito({ no_speech_prob: 0.9, avg_logprob: -0.2 }), 'regra de segmento suspeito errada');
});

test('servidor: crédito de legenda inventado é descartado', async () => {
  const fake = (async () => groqOk({ text: 'Legendas pela comunidade Amara.org', segments: [{ text: 'Legendas pela comunidade Amara.org', avg_logprob: -0.3, no_speech_prob: 0, compression_ratio: 1 }] })) as unknown as typeof fetch;
  const res = makeRes();
  await handleTranscribeAudio(req({ audio: wavB64(tone(2)) }), res, { fetch: fake });
  ok(res.body.text === '' && res.body.skipped === 'lixo', `lixo passou: ${JSON.stringify(res.body)}`);
});

test('servidor: cada falha do provedor vira a resposta HTTP certa', async () => {
  const casos: Array<[string, () => Promise<Response>, number]> = [
    ['429 do Groq', async () => new Response('{}', { status: 429 }), 429],
    ['401 do Groq (chave inválida)', async () => new Response('{}', { status: 401 }), 503],
    ['400 do Groq (áudio ilegível)', async () => new Response('{}', { status: 400 }), 422],
    ['500 do Groq', async () => new Response('{}', { status: 500 }), 502],
    ['rede caiu', async () => { throw new TypeError('fetch failed'); }, 502],
  ];
  for (const [nome, resposta, esperado] of casos) {
    const res = makeRes();
    await handleTranscribeAudio(req({ audio: wavB64(tone(2)) }), res, { fetch: (async () => resposta()) as unknown as typeof fetch });
    ok(res.statusCode === esperado, `${nome}: esperado ${esperado}, veio ${res.statusCode}`);
    ok(typeof res.body?.message === 'string' && !/test-key|gsk_/.test(JSON.stringify(res.body)), `${nome}: mensagem ausente ou vazando segredo`);
  }
  viva('falhas de provedor simuladas', casos.length, 5);
});

test('servidor: entrada inválida é recusada antes de qualquer chamada externa', async () => {
  let chamadas = 0;
  const spy = (async () => { chamadas += 1; return groqOk({ text: 'x' }); }) as unknown as typeof fetch;
  const run = async (body: Record<string, unknown>, deps: object = { fetch: spy }) => { const r = makeRes(); await handleTranscribeAudio(req(body), r, deps as any); return r; };
  ok((await run({})).statusCode === 400, 'áudio ausente não foi 400');
  ok((await run({ audio: 'AAAA', mimeType: 'application/pdf' })).statusCode === 415, 'tipo inválido não foi 415');
  ok((await run({ audio: 'A'.repeat(MAX_AUDIO_BASE64 + 100) })).statusCode === 413, 'áudio enorme não foi 413');
  ok((await run({ audio: wavB64(tone(2)) }, { fetch: spy, apiKey: '' })).statusCode === 503, 'sem chave não foi 503');
  ok(chamadas === 0, `${chamadas} chamada(s) externa(s) para entrada inválida`);
});

test('rota: enhance-text encaminha a tarefa transcribe_audio e não confunde com as outras', async () => {
  const original = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (u: string) => { urls.push(String(u)); return groqOk({ text: 'Sei usar excel', duration: 2, segments: [{ text: 'Sei usar excel', avg_logprob: -0.2, no_speech_prob: 0, compression_ratio: 1 }] }); }) as unknown as typeof fetch;
  try {
    const res = makeRes();
    await enhanceHandler(req({ audio: wavB64(tone(2)) }), res);
    ok(res.statusCode === 200 && res.body.text === 'Sei usar Excel', `rota: ${res.statusCode} ${JSON.stringify(res.body)}`);
    ok(urls.length === 1 && urls[0].includes('api.groq.com'), `chamadas: ${urls.join(',')}`);
  } finally {
    globalThis.fetch = original;
  }
});

test('transcribeAudio: áudio não-WAV (OGG do WhatsApp) segue para o provedor sem medir energia', async () => {
  let chamou = false;
  const fake = (async () => { chamou = true; return groqOk({ text: 'Bom dia', duration: 1.2 }); }) as unknown as typeof fetch;
  const r = await transcribeAudio({ audio: new TextEncoder().encode('OggS-conteudo-qualquer'), mimeType: 'audio/ogg' }, { fetch: fake, apiKey: 'k' });
  ok(chamou && r.text === 'Bom dia', `OGG não chegou ao provedor: ${JSON.stringify(r)}`);
});

test('servidor: resposta JSON quebrada não vira transcrição vazia bem-sucedida',async()=>{
  const res=makeRes();await handleTranscribeAudio(req({audio:wavB64(tone(.6))}),res,{fetch:(async()=>new Response('invalid-json',{status:200})) as typeof fetch});
  ok(res.statusCode===502&&!Object.hasOwn(res.body,'text'),'resposta inválida foi tratada como silêncio');
});

test('rede: sucesso com JSON inválido ou sem texto não apaga o ditado nem repete',async()=>{
  for(const body of ['not-json','{}','null']){
    let calls=0;const backend=new RemoteBackend({fetchImpl:(async()=>{calls++;return new Response(body,{status:200});}) as typeof fetch});
    let failed=false;try{await backend.final(tone(.6));}catch(error){failed=error instanceof VoiceError;}
    ok(failed&&calls===1,`resposta ${body} foi aceita ou repetida`);backend.dispose();
  }
});

let failed = 0;
for (const t of tests) {
  try { await t.run(); console.log(`PASS ${t.name}`); } catch (e) { failed++; console.log(`FAIL ${t.name}: ${(e as Error).message}`); }
}
console.log(`\nvoice: ${tests.length - failed} PASS / ${failed} FAIL`);
if (failed) process.exit(1);
