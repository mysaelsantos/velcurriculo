import assert from 'node:assert/strict';
import { JOKE_NAMES, isJokeName, jokeNameFromMessage, jokeNameReply, JOKE_NAME_CARD_DELAY_MS } from '../shared/velJokeNames';
for (const name of JOKE_NAMES) {
  assert.ok(isJokeName(name), name);
  assert.ok(isJokeName(name.toUpperCase()), name);
  assert.ok(isJokeName(name.replace(/ /g, '.')), name);
  assert.equal(jokeNameFromMessage(`Meu nome é ${name}`), name, name);
}
for (const name of ['CucaBeludo', 'C.U.C.A B.E.L.U.D.O', 'CUCA   BELUDO', 'Cuc4 Belud0', 'porra', 'João Caralho', 'vai se foder']) assert.ok(isJokeName(name), name);
for (const name of ['Irineu Voce Nao Sabe Nem Eu', 'Batman Sudre', 'Batman da Silva', 'João Batman Silva', 'Pedro Cuca Beludo Santos', 'Carlos Nome Falso Silva', 'Ana Teste Souza', 'Homem-Aranha Silva', 'José Harry Potter', 'Maria Sei Lá Souza', 'João Porra Silva']) {
  assert.ok(isJokeName(name), name);
  assert.equal(jokeNameFromMessage(name), name, name);
  assert.equal(jokeNameFromMessage(`Meu nome é ${name}`), name, name);
}
for (const name of ['Ana Silva', 'João Pinto', 'Jacinto Silva', 'Maria do Rego', 'Paula Souza', 'Carolina Carvalho', 'Shota Nakama', 'Paulo Carvalho', 'Cupertino Silva', 'Pinto', 'Reginaldo', 'Irineu Sudre', 'Bruce Silva', 'Harry Santos', 'Maria Rosa Feliz', 'José Amado da Paz', 'Batmani Silva']) assert.equal(isJokeName(name), false, name);
for (const message of ['Quero colocar Cuca Beludo no resumo', 'Meu nome é Cuca Beludo, mas troque a cor', 'Sou vendedor', 'Não gostei', 'Me dá desconto', 'Quem é Batman?', 'Você conhece Harry Potter?', 'Sou fã do Batman', 'Adicione o curso de Batman no currículo']) assert.equal(jokeNameFromMessage(message), undefined, message);
assert.equal(JOKE_NAME_CARD_DELAY_MS, 7000);
assert.equal(jokeNameReply('Cuca Beludo'), 'Prazer, Cuca! ... pera aí, kkkkkk 😬 É esse nome mesmo ou você tá me testando? 😂');
assert.ok(jokeNameReply('Simas Turbo').startsWith('Prazer, Simas! ... pera aí, kkkkkk'));
assert.ok(jokeNameReply('Cuca Beludo', 'Cuquinha').startsWith('Prazer, Cuquinha! ...'));
console.log(`Name reactions: ${JOKE_NAMES.length} entries, normalization, normal names and mixed requests passed.`);
