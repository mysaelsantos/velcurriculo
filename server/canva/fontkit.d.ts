declare module '@foliojs-fork/fontkit' {
  export interface Font {
    unitsPerEm: number;
    layout(text: string): { advanceWidth: number };
  }
  const fontkit: { create(bytes: Buffer): Font };
  export default fontkit;
}
