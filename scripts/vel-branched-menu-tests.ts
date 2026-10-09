import assert from 'node:assert/strict';
import { fitOpenSections } from '../features/vel/branchedMenuFit';

const heights = [278, 126, 88, 240];
// Não transforma o menu em acordeão quando há espaço para vários grupos.
assert.deepEqual(fitOpenSections([0, 2], heights, 366), [0, 2]);
// Ao abrir outro grupo, fecha o mais antigo e preserva os grupos que ainda cabem.
assert.deepEqual(fitOpenSections([0, 2, 3], heights, 400), [2, 3]);
// Redimensionar a janela pode exigir fechar mais de um grupo.
assert.deepEqual(fitOpenSections([0, 1, 2, 3], heights, 300), [3]);
// A prioridade é a ordem de abertura, e não a posição do grupo na lista.
assert.deepEqual(fitOpenSections([3, 1, 0], heights, 320), [0]);
// A seção recém-aberta permanece acessível; a geometria ajusta suas linhas.
assert.deepEqual(fitOpenSections([0], heights, 200), [0]);
assert.deepEqual(fitOpenSections([], heights, 200), []);
console.log('BranchedMenu: encaixe e prioridade de abertura passaram.');
