import React, { useState, useCallback } from 'react';
import Cropper from 'react-easy-crop';
import type { Area } from 'react-easy-crop';
import { StableModalOverlay } from './StableModalOverlay';

interface PhotoCropModalProps {
  isOpen: boolean;
  imageSrc: string;
  onConfirm: (croppedBase64: string) => void;
  onCancel: () => void;
}

/**
 * Qualidade do JPEG do recorte. Medido com uma foto real recortada a 512x512:
 * PNG sem compressao = 663 KB (~884 KB em base64) contra 53 KB neste JPEG.
 *
 * O PNG existia so pelo canal alfa do recorte circular, mas o alfa e redundante: preview
 * (`clip-path`), site publico (`rounded-full`), motor Canva (`arc`) e motor servidor (mascara
 * no sharp) recortam o circulo por conta propria. Guardar o PNG consumia 59% do
 * `MAX_JSON_BODY_BYTES` de 1,5 MB antes de qualquer texto, o que levava a 413 em
 * `/api/pdf/preview` e `/api/pdf/render` — e acompanhava cada snapshot e cada gravacao local.
 */
const JPEG_QUALITY = 0.85;

/** Recorta a imagem em um canvas quadrado e retorna base64 JPEG */
const createCroppedImage = async (imageSrc: string, croppedAreaPixels: Area): Promise<string> => {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = reject;
    image.src = imageSrc;
  });

  const canvas = document.createElement('canvas');
  const size = Math.min(croppedAreaPixels.width, croppedAreaPixels.height, 512);
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  // JPEG nao tem canal alfa: sem um fundo opaco, area transparente da origem viraria preto.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);

  ctx.drawImage(
    image,
    croppedAreaPixels.x,
    croppedAreaPixels.y,
    croppedAreaPixels.width,
    croppedAreaPixels.height,
    0,
    0,
    size,
    size
  );

  return canvas.toDataURL('image/jpeg', JPEG_QUALITY);
};

const PhotoCropModal: React.FC<PhotoCropModalProps> = ({ isOpen, imageSrc, onConfirm, onCancel }) => {
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);

  const onCropComplete = useCallback((_croppedArea: Area, croppedPixels: Area) => {
    setCroppedAreaPixels(croppedPixels);
  }, []);

  const handleConfirm = async () => {
    if (!croppedAreaPixels) return;
    setIsProcessing(true);
    try {
      const result = await createCroppedImage(imageSrc, croppedAreaPixels);
      onConfirm(result);
    } catch (e) {
      console.error('Erro ao recortar imagem:', e);
    } finally {
      setIsProcessing(false);
    }
  };

  if (!isOpen) return null;

  return (
    <StableModalOverlay
      enabled={true}
      className="z-[9999]"
    >
      {/* Backdrop idêntico ao color picker modal */}
      <div className="nav-experiment-modal-backdrop" />

      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-md mx-4 overflow-hidden nav-experiment-modal-panel"
        data-modal-scroll-allowed
        onClick={e => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-gray-100">
          <h3 className="text-lg font-bold text-gray-800">Recortar foto de perfil</h3>
          <p className="text-sm text-gray-500 mt-1">Ajuste a área de recorte circular.</p>
        </div>

        <div className="relative w-full" style={{ height: 320 }}>
          <Cropper
            image={imageSrc}
            crop={crop}
            zoom={zoom}
            aspect={1}
            cropShape="round"
            showGrid={false}
            onCropChange={setCrop}
            onZoomChange={setZoom}
            onCropComplete={onCropComplete}
          />
        </div>

        <div className="px-5 py-3 border-t border-gray-100">
          <label className="flex items-center gap-3 text-sm text-gray-600">
            <span className="flex-shrink-0">Zoom</span>
            <input
              type="range"
              min={1}
              max={3}
              step={0.05}
              value={zoom}
              onChange={e => setZoom(Number(e.target.value))}
              className="flex-1 h-1.5 bg-gray-200 rounded-full appearance-none cursor-pointer accent-blue-600"
            />
          </label>
        </div>

        <div className="flex gap-3 px-5 py-4 border-t border-gray-100">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 py-2.5 px-4 rounded-full border border-gray-200 text-gray-700 font-semibold hover:bg-gray-50 transition-colors"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={isProcessing}
            className="flex-1 py-2.5 px-4 rounded-full bg-blue-600 text-white font-semibold hover:bg-blue-700 transition-colors disabled:opacity-60"
          >
            {isProcessing ? 'Processando...' : 'Confirmar'}
          </button>
        </div>
      </div>
    </StableModalOverlay>
  );
};

export default PhotoCropModal;
