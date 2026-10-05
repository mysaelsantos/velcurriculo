/**
 * Avisos que a importacao com IA devolve para a interface.
 *
 * Vive fora de `services/aiResumeService.ts` de proposito: aquele modulo importa
 * `pdfjs-dist` e um `?url` (especifico do Vite), entao nao pode ser carregado em teste de
 * Node. Aqui a leitura do `_meta` e logica pura e fica coberta por teste.
 */

export type ImportWarnings = {
  /** Avisos de validacao da IA: campos que ficaram pendentes na extracao. */
  warnings: string[];
  /** Habilidades genericas descartadas pelo extrator, nomeadas. */
  droppedClicheSkills: string[];
  /** Descricoes removidas por o documento parecer contrato sem atividades descritas. */
  strippedDescriptions: number;
};

/**
 * Le os avisos do `_meta` sem confiar no formato.
 *
 * O `_meta` vem de um endpoint que pode evoluir: campo ausente, tipo trocado, `null` ou
 * numero negativo nao podem virar `undefined` na interface nem quebrar a importacao.
 */
export const extrairAvisosDeMeta = (meta: unknown): ImportWarnings => {
  const registro = (meta && typeof meta === 'object' ? meta : {}) as Record<string, unknown>;
  const textos = (valor: unknown): string[] => (
    Array.isArray(valor)
      ? valor.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      : []
  );

  return {
    warnings: textos(registro.warnings),
    droppedClicheSkills: textos(registro.droppedClicheSkills),
    strippedDescriptions: typeof registro.strippedDescriptions === 'number' && Number.isFinite(registro.strippedDescriptions)
      ? Math.max(0, registro.strippedDescriptions)
      : 0,
  };
};

export type EntradaDasRessalvas = ImportWarnings & {
  /** Experiencias descartadas por exceder o limite profissional. */
  droppedExperiences: number;
};

/**
 * Monta as ressalvas da importacao, na ordem em que interessam a quem acabou de importar.
 *
 * Vive aqui, e nao dentro do `App.tsx`, porque `showToast` mostra UMA mensagem por vez: as
 * ressalvas precisam sair juntas, ordenadas e sem repeticao — e isso e regra de conteudo,
 * nao de renderizacao, entao da para testar sem browser.
 */
export const montarRessalvasDaImportacao = (
  entrada: EntradaDasRessalvas,
  limiteDeExperiencias: number,
): string[] => {
  const ressalvas: string[] = [];

  if (entrada.droppedExperiences > 0) {
    ressalvas.push(
      `Seu currículo tinha mais experiências do que o limite de ${limiteDeExperiencias}. As ${entrada.droppedExperiences} mais antigas não foram importadas.`
    );
  }

  if (entrada.strippedDescriptions > 0) {
    ressalvas.push(entrada.strippedDescriptions === 1
      ? 'Uma descrição de experiência não pôde ser aproveitada (o documento parecia contrato, sem atividades descritas).'
      : `${entrada.strippedDescriptions} descrições de experiência não puderam ser aproveitadas (o documento parecia contrato, sem atividades descritas).`);
  }

  if (entrada.droppedClicheSkills.length > 0) {
    ressalvas.push(
      `Habilidades genéricas foram deixadas de fora: ${entrada.droppedClicheSkills.join(', ')}. Adicione de volta se quiser mantê-las.`
    );
  }

  if (entrada.warnings.length > 0) {
    ressalvas.push('Alguns campos podem ter ficado incompletos — revise o formulário antes de salvar.');
  }

  return ressalvas;
};
