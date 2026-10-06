import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { AGE_DEFAULT, AGE_MAX, AGE_MIN, STATES, ageOf, cleanAge, joinAddress, normCity, splitAddress, stepAge, ufFrom } from '../features/vel/velModel.js';
import { exigirVivacidade } from './audit-liveness.js';

/**
 * Endereço (estado, cidade, bairro) e idade da interface Vel.
 * Os valores esperados são escritos à mão: nada aqui recalcula a resposta com a função testada.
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

// splitAddress: o que a pessoa digita e o que a importação com IA devolve.
const enderecos: Array<[string, { district: string; city: string; uf: string }]> = [
  ['Centro, Nova Serrana - MG', { district: 'Centro', city: 'Nova Serrana', uf: 'MG' }],
  ['Nova Serrana - MG', { district: '', city: 'Nova Serrana', uf: 'MG' }],
  ['Belo Horizonte, MG', { district: '', city: 'Belo Horizonte', uf: 'MG' }],
  ['Belo Horizonte/MG', { district: '', city: 'Belo Horizonte', uf: 'MG' }],
  ['Belo Horizonte – mg', { district: '', city: 'Belo Horizonte', uf: 'MG' }],
  ['Belo Horizonte - Minas Gerais', { district: '', city: 'Belo Horizonte', uf: 'MG' }],
  ['Savassi, Belo Horizonte, Minas Gerais', { district: 'Savassi', city: 'Belo Horizonte', uf: 'MG' }],
  ['Centro - Nova Serrana - MG', { district: 'Centro', city: 'Nova Serrana', uf: 'MG' }],
  ['Xique-Xique - BA', { district: '', city: 'Xique-Xique', uf: 'BA' }],
  ['Olhos-d\'Água/MG', { district: '', city: 'Olhos-d\'Água', uf: 'MG' }],
  ['Rua das Flores, 12 - Centro', { district: 'Rua das Flores, 12 - Centro', city: '', uf: '' }],
  ['Xique-Xique', { district: 'Xique-Xique', city: '', uf: '' }],
  ['Centro', { district: 'Centro', city: '', uf: '' }],
  ['', { district: '', city: '', uf: '' }],
];
for (const [texto, esperado] of enderecos) igual(`splitAddress(${JSON.stringify(texto)})`, splitAddress(texto), esperado);

// joinAddress: o formato impresso no topo do currículo.
igual('joinAddress completo', joinAddress({ district: 'Centro', city: 'Nova Serrana', uf: 'MG' }), 'Centro, Nova Serrana - MG');
igual('joinAddress sem bairro', joinAddress({ district: '', city: 'Nova Serrana', uf: 'MG' }), 'Nova Serrana - MG');
igual('joinAddress sem estado', joinAddress({ district: '', city: 'Nova Serrana', uf: '' }), 'Nova Serrana');
igual('joinAddress só bairro', joinAddress({ district: ' Centro ', city: '', uf: 'MG' }), 'Centro');
igual('joinAddress respeita o limite', joinAddress({ district: 'x'.repeat(80), city: 'y'.repeat(40), uf: 'MG' }, 100).length, 100);

// ida e volta: o que o card grava, ele relê igual.
for (const [texto] of enderecos.slice(0, 2)) igual(`ida e volta ${texto}`, joinAddress(splitAddress(texto)), texto);

// busca de cidade: sem acento, caixa, hífen nem apóstrofo.
igual('normCity acento e caixa', normCity('São Paulo'), normCity('sao paulo'));
igual('normCity hífen', normCity('Xique-Xique'), normCity('xique xique'));
igual('normCity apóstrofo', normCity('Olho d\'Água'), normCity('olho dagua'));
igual('normCity distingue cidades', normCity('Santa Rita') === normCity('Santa Rita do Sapucaí'), false);
igual('normCity literal', normCity('Olhos-d\'Água'), 'olhos dagua');

// estados por sigla e por extenso.
igual('ufFrom sigla', ufFrom('mg'), 'MG');
igual('ufFrom nome', ufFrom('Minas Gerais'), 'MG');
igual('ufFrom nome sem acento', ufFrom('sao paulo'), 'SP');
igual('ufFrom desconhecido', ufFrom('Centro'), '');
igual('ufFrom XX', ufFrom('XX'), '');

// idade: parte do 20, nunca sai de 14 a 99.
igual('constantes', [AGE_MIN, AGE_MAX, AGE_DEFAULT], [14, 99, 20]);
igual('stepAge sobe do padrão', stepAge('', 1), '21');
igual('stepAge desce do padrão', stepAge('', -1), '19');
igual('stepAge sobe', stepAge('32', 3), '35');
igual('stepAge piso', stepAge('15', -5), '14');
igual('stepAge teto', stepAge('98', 5), '99');
igual('stepAge de valor inválido', stepAge('0', 1), '21');

// idade que chega como texto da importação com IA ("32 anos"): lida, não vira NaN.
igual('ageOf dígitos', ageOf('32'), 32);
igual('ageOf com texto', ageOf('32 anos'), 32);
igual('ageOf com zero à esquerda', ageOf('032'), 32);
igual('ageOf sem número', ageOf('abc'), null);
igual('ageOf vazio', ageOf(''), null);
igual('ageOf ano de nascimento', ageOf('1990'), null);
igual('cleanAge tira o texto', cleanAge('32 anos'), '32');
igual('cleanAge tira o zero', cleanAge('032'), '32');
igual('cleanAge deixa o ilegível', cleanAge('abc'), 'abc');
igual('cleanAge não mexe no que já está certo', cleanAge('24'), '24');
igual('cleanAge vazio', cleanAge(''), '');
igual('stepAge parte da idade importada, não do padrão', stepAge('32 anos', 1), '33');
igual('stepAge de ano de nascimento começa do padrão', stepAge('1990', 1), '21');

// dados reais: um arquivo por estado, todos os 27, nenhum vazio.
const dir = join(process.cwd(), 'public', 'vel', 'municipios');
const arquivos = readdirSync(dir).filter(f => f.endsWith('.json'));
exigirVivacidade(registrarFalha, 'arquivos de municípios', arquivos.length, 27);
igual('um arquivo por estado', arquivos.map(f => f.slice(0, 2)).sort(), STATES.map(([uf]) => uf).sort());
let cidades = 0;
for (const f of arquivos) {
  const lista = JSON.parse(readFileSync(join(dir, f), 'utf8')) as string[];
  cidades += lista.length;
  if (!lista.length) registrarFalha(`${f} está vazio`);
}
exigirVivacidade(registrarFalha, 'cidades lidas', cidades, 5000);
const mg = JSON.parse(readFileSync(join(dir, 'MG.json'), 'utf8')) as string[];
igual('Nova Serrana existe em MG', mg.includes('Nova Serrana'), true);
const ba = JSON.parse(readFileSync(join(dir, 'BA.json'), 'utf8')) as string[];
igual('Xique-Xique é achado digitando com espaço', ba.filter(c => normCity(c).startsWith(normCity('xique xi'))), ['Xique-Xique']);

exigirVivacidade(registrarFalha, 'verificações executadas', verificacoes, 40);

if (falhas.length) {
  console.log(`vel-address: ${falhas.length} FALHA(S)`);
  for (const f of falhas) console.log(`  FAIL ${f}`);
  process.exit(1);
}
console.log(`vel-address: ${verificacoes} verificações PASS`);
