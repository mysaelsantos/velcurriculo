/**
 * Guardas de vivacidade para as auditorias.
 *
 * Um laco que nao itera nao testa nada, e sai verde. Foi assim que varias assercoes destas
 * suites viveram anos sem nunca poder falhar: o laco A3 "curto" do pdf-engine-audit roda
 * zero vezes num fixture de 2 paginas; o item 4 do A3-fuzz exige 3 paginas e nunca as tem;
 * a triagem de sobreposicao declara sucesso com zero pares analisados. Em todos, o sintoma
 * e o mesmo — verde sem evidencia.
 *
 * O padrao correto ja existia espalhado pelo repositorio (canva-split-audit.ts e
 * canva-docx-smoke.ts asseveram que o cenario de fato produziu o que iam medir). Este
 * modulo so lhe da um nome unico, para deixar de ser lembrado caso a caso.
 *
 * `registrarFalha` e o mecanismo de falha do script chamador — o `fail` que acumula ou um
 * `assert` que lanca —, entao o helper serve as duas convencoes que ja convivem aqui.
 */

export type RegistrarFalha = (mensagem: string) => void;

/**
 * Assevera que algo foi de fato exercitado `minimo` vezes.
 * Devolve `true` quando esta vivo, para o chamador poder encadear.
 */
export const exigirVivacidade = (
  registrarFalha: RegistrarFalha,
  oQueFoiExercitado: string,
  contagem: number,
  minimo = 1,
) => {
  if (contagem >= minimo) return true;
  registrarFalha(
    `vivacidade: ${oQueFoiExercitado} — ${contagem} ocorrencia(s), abaixo do minimo de ${minimo}.`
    + ' As assercoes que dependem disso nao rodaram, entao o verde nao significa nada.',
  );
  return false;
};

/**
 * Versao para laco: conta os itens, assevera vivacidade e devolve a propria lista, para
 * usar direto no `for`. Assim a guarda fica ao lado do laco que ela protege.
 */
export const vivo = <T>(
  registrarFalha: RegistrarFalha,
  oQueFoiExercitado: string,
  itens: T[],
  minimo = 1,
): T[] => {
  exigirVivacidade(registrarFalha, oQueFoiExercitado, itens.length, minimo);
  return itens;
};
