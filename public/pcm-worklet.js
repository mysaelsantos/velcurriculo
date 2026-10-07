/**
 * AudioWorklet que entrega o áudio do microfone em blocos Float32.
 *
 * É a forma correta de capturar PCM no navegador hoje (o ScriptProcessorNode está
 * descontinuado). Como o AudioContext é criado pedindo 16 kHz, o navegador já
 * entrega as amostras na taxa que o Whisper espera.
 */
class PcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Float32Array(1024);
    this.offset = 0;
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel) return true;

    for (let i = 0; i < channel.length; i++) {
      this.block[this.offset++] = channel[i];
      if (this.offset === this.block.length) {
        // slice() copia: o buffer é reaproveitado no próximo ciclo.
        this.port.postMessage(this.block.slice(0));
        this.offset = 0;
      }
    }
    return true;
  }
}

registerProcessor('pcm-capture', PcmCapture);
