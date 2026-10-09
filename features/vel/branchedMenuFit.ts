/** Fecha os grupos mais antigos até caber, preservando o último grupo aberto. */
export function fitOpenSections(open: number[], bodyHeights: number[], availableHeight: number): number[] {
  const fitted = [...open];
  const height = () => fitted.reduce((total, index) => total + (bodyHeights[index] || 0), 0);
  while (fitted.length > 1 && height() > availableHeight) fitted.shift();
  return fitted;
}
