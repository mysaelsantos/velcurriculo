/** Perfis fechados: a URL não pode escolher um modelo ou uma precisão arbitrários. */
export type LocalVoiceProfile = {
  model: string;
  revision: string;
  device: 'webgpu';
  precision: 'fp16' | 'mixed';
  label: string;
  weightBytes: number;
};

export const TINY_FP16: LocalVoiceProfile = Object.freeze({
  model: 'onnx-community/whisper-tiny',
  revision: 'ff4177021cc41f7db950912b73ea4fdf7d01d8e7',
  device: 'webgpu', precision: 'fp16', label: 'Tiny FP16', weightBytes: 76_113_088,
});

export const BASE_GPU: LocalVoiceProfile = Object.freeze({
  model: 'onnx-community/whisper-base',
  revision: '1846881b6b3a3024392c1eea3ad983695bc23925',
  device: 'webgpu', precision: 'mixed', label: 'Whisper Base', weightBytes: 206_070_497,
});
