/**
 * Reamostrador linear CONTÍNUO (mantém o estado entre blocos), para levar o microfone à taxa de
 * 16 kHz que o Whisper espera quando o navegador não aceita um AudioContext a 16 kHz.
 *
 * Linear basta para fala (o Whisper usa ≤ 8 kHz de banda) e é barato no celular. Processar em
 * blocos dá exatamente o mesmo resultado que processar tudo de uma vez.
 */
export class LinearResampler {
  private position = 0; // onde cai a próxima amostra de saída, em amostras de entrada
  private previous = 0; // última amostra do bloco anterior (vizinho esquerdo da posição -1)

  constructor(private readonly fromRate: number, private readonly toRate: number) {}

  process(input: Float32Array): Float32Array {
    if (this.fromRate === this.toRate || input.length === 0) return input;
    const ratio = this.fromRate / this.toRate;
    const capacity = Math.ceil((input.length - this.position) / ratio) + 1;
    const out = new Float32Array(Math.max(0, capacity));
    let written = 0;
    let p = this.position;
    while (p < input.length - 1) {
      const i = Math.floor(p);
      const frac = p - i;
      const left = i < 0 ? this.previous : input[i];
      out[written] = left * (1 - frac) + input[i + 1] * frac;
      written += 1;
      p += ratio;
    }
    this.position = p - input.length;
    this.previous = input[input.length - 1];
    return out.subarray(0, written);
  }
}
