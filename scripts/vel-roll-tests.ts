import { MAX_ROLL, digitAt, hasDigit, retarget, rollDeltas, settled, springStep, wrap10, type Spring } from '../features/vel/velRoll.js';
import { exigirVivacidade } from './audit-liveness.js';

/**
 * Transição de número da Vel (numericText da Apple / `continuous` do NumberFlow): quanto cada
 * casa gira e como a mola se comporta. Valores esperados escritos à mão; os limites da mola vêm
 * de medir a mola real (43 quadros a 60 fps, sem repique, 2,42 de 5 no 6º quadro) com folga.
 */

const falhas: string[] = [];
const registrarFalha = (m: string) => falhas.push(m);
let verificacoes = 0;
const igual = (nome: string, obtido: unknown, esperado: unknown) => {
  verificacoes++;
  const a = JSON.stringify(obtido);
  const b = JSON.stringify(esperado);
  if (a !== b) registrarFalha(`${nome}: esperado ${b}, veio ${a}`);
};
const entre = (nome: string, valor: number, min: number, max: number) => {
  verificacoes++;
  if (!(valor >= min && valor <= max)) registrarFalha(`${nome}: ${valor} fora de [${min}, ${max}]`);
};

// Quanto cada casa gira (dezenas, unidades): cada uma, quantas vezes o próprio valor mudou.
igual('29→30 vira a dezena junto', rollDeltas(29, 30), [1, 1]);
igual('20→35 passa pelos números do meio', rollDeltas(20, 35), [1, 15]);
igual('35→20 gira para baixo', rollDeltas(35, 20), [-1, -15]);
igual('14→15 só as unidades', rollDeltas(14, 15), [0, 1]);
igual('19→20', rollDeltas(19, 20), [1, 1]);
igual('9→14 a dezena nasce', rollDeltas(9, 14), [1, 5]);
igual('sem mudança', rollDeltas(20, 20), [0, 0]);

igual('digitAt unidades', digitAt(35, 0), 5);
igual('digitAt dezenas', digitAt(35, 1), 3);
igual('digitAt dezena de 7', digitAt(7, 1), 0);
igual('hasDigit dezena de 7', hasDigit(7, 1), false);
igual('hasDigit dezena de 10', hasDigit(10, 1), true);
igual('hasDigit unidade de 0', hasDigit(0, 0), true);
igual('wrap10 negativo', wrap10(-3), 7);
igual('wrap10 grande', wrap10(12), 2);
igual('wrap10 exato', wrap10(10), 0);
igual('MAX_ROLL', MAX_ROLL, 12);

// A mola: sai do repouso, não repica, chega, e se move de verdade pelo caminho.
let s: Spring = { pos: 0, vel: 0, target: 5 };
let quadros = 0;
let maior = 0;
let sempreSobe = true;
let anterior = 0;
let noSexto = 0;
while (!settled(s) && quadros < 600) {
  s = springStep(s, 1 / 60);
  quadros++;
  maior = Math.max(maior, s.pos);
  if (s.pos < anterior - 1e-9) sempreSobe = false;
  anterior = s.pos;
  if (quadros === 6) noSexto = s.pos;
}
entre('quadros até assentar (medido: 43)', quadros, 20, 90);
entre('não passa do alvo (medido: 4,9985)', maior, 0, 5 + 1e-9);
igual('só avança, sem voltar', sempreSobe, true);
entre('no 6º quadro ainda está a caminho (medido: 2,42)', noSexto, 1, 4);

// Continuidade: trocar o alvo no meio do giro não zera a velocidade.
let m: Spring = { pos: 0, vel: 0, target: 5 };
for (let i = 0; i < 15; i++) m = springStep(m, 1 / 60);
const r = retarget(m, 7);
igual('retarget mantém a velocidade', r.vel, m.vel);
igual('retarget só troca o alvo', [r.pos, r.target], [m.pos, 7]);
verificacoes++;
if (!(m.vel > 1)) registrarFalha(`a mola não estava em movimento antes do retarget: vel ${m.vel}`);
verificacoes++;
if (!(springStep(r, 1 / 60).vel > m.vel)) registrarFalha('depois de trocar para um alvo mais longe a mola deveria acelerar');

exigirVivacidade(registrarFalha, 'quadros simulados', quadros, 20);
exigirVivacidade(registrarFalha, 'verificações executadas', verificacoes, 25);

if (falhas.length) {
  console.log(`vel-roll: ${falhas.length} FALHA(S)`);
  for (const f of falhas) console.log(`  FAIL ${f}`);
  process.exit(1);
}
console.log(`vel-roll: ${verificacoes} verificações PASS`);
