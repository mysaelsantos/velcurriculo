import { supabase } from './supabase';

// Storage bucket name
export const DEFAULT_PUBLIC_BUCKET = 'avatars';
const BUCKET_NAME = DEFAULT_PUBLIC_BUCKET;

type StorageVisibility = 'public' | 'private';

export interface UploadImageFileOptions {
    bucket?: string;
    folder?: string;
    fileName?: string;
    visibility?: StorageVisibility;
    contentType?: string;
}

export interface PreparedImageUpload {
    file: File | Blob;
    contentType: string;
    extension: string;
    convertedFromSvg: boolean;
}

const EXTENSION_BY_TYPE: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/svg+xml': 'svg',
};

const isSvgMimeOrName = (file: File | Blob, contentType?: string) =>
    contentType === 'image/svg+xml' ||
    (typeof File !== 'undefined' && file instanceof File && file.name.toLowerCase().endsWith('.svg'));

const getImageExtension = (contentType?: string, fallback = 'png') =>
    EXTENSION_BY_TYPE[contentType || ''] || fallback;

const stripImageExtension = (fileName: string) =>
    fileName.replace(/\.(jpe?g|png|webp|gif|svg)$/i, '');

const safeFileName = (value: string) =>
    value.replace(/[^a-zA-Z0-9_-]/g, '_');

const rasterizeSvgToPng = async (file: File | Blob): Promise<Blob | null> => {
    if (typeof window === 'undefined' || typeof Image === 'undefined') return null;

    const svgText = await file.text();
    const svgBlob = new Blob([svgText], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(svgBlob);

    try {
        const image = await new Promise<HTMLImageElement>((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error('SVG invalido para conversao.'));
            img.src = url;
        });

        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth || 512;
        canvas.height = image.naturalHeight || 512;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

        return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    } catch (err) {
        console.warn('Falha ao converter SVG para PNG, usando SVG original:', err);
        return null;
    } finally {
        URL.revokeObjectURL(url);
    }
};

export async function prepareImageForStorage(file: File | Blob, contentTypeOverride?: string): Promise<PreparedImageUpload> {
    const originalType = contentTypeOverride || file.type || (isSvgMimeOrName(file) ? 'image/svg+xml' : 'image/png');

    if (isSvgMimeOrName(file, originalType)) {
        const png = await rasterizeSvgToPng(file);
        if (png) {
            return {
                file: png,
                contentType: 'image/png',
                extension: 'png',
                convertedFromSvg: true,
            };
        }
    }

    return {
        file,
        contentType: originalType,
        extension: getImageExtension(originalType),
        convertedFromSvg: false,
    };
}

export async function uploadImageFileToStorage(
    file: File | Blob,
    options: UploadImageFileOptions = {}
): Promise<{ publicUrl: string | null; path: string; convertedFromSvg: boolean } | null> {
    try {
        const bucket = options.bucket || DEFAULT_PUBLIC_BUCKET;
        const folder = options.folder || 'general';
        const prepared = await prepareImageForStorage(file, options.contentType);
        const rawName = options.fileName || (typeof File !== 'undefined' && file instanceof File ? file.name : `${Date.now()}`);
        const finalFileName = `${safeFileName(stripImageExtension(rawName))}.${prepared.extension}`;
        const filePath = `${folder}/${finalFileName}`;

        const { data, error } = await supabase.storage
            .from(bucket)
            .upload(filePath, prepared.file, {
                contentType: prepared.contentType,
                cacheControl: '3600',
                upsert: true,
            });

        if (error) {
            console.error('Erro no upload:', error);
            return null;
        }

        if (options.visibility === 'private') {
            return { publicUrl: null, path: data.path, convertedFromSvg: prepared.convertedFromSvg };
        }

        const { data: publicUrl } = supabase.storage
            .from(bucket)
            .getPublicUrl(data.path);

        return {
            publicUrl: publicUrl.publicUrl,
            path: data.path,
            convertedFromSvg: prepared.convertedFromSvg,
        };
    } catch (err) {
        console.error('Erro no upload:', err);
        return null;
    }
}

/**
 * Upload de imagem para Supabase Storage
 * @param file - Arquivo da imagem
 * @param folder - Pasta dentro do bucket (ex: 'team', 'clients')
 * @param fileName - Nome do arquivo (opcional, usa timestamp se não fornecido)
 * @returns URL pública da imagem ou null se falhar
 */
export async function uploadImage(
    file: File,
    folder: string = 'general',
    fileName?: string
): Promise<string | null> {
    const uploaded = await uploadImageFileToStorage(file, {
        folder,
        fileName: fileName || `${Date.now()}_${file.name}`,
        contentType: file.type || (file.name.toLowerCase().endsWith('.svg') ? 'image/svg+xml' : undefined),
    });
    return uploaded?.publicUrl || null;
}

/**
 * Upload de imagem a partir de base64
 * @param base64 - String base64 da imagem (data:image/...;base64,...)
 * @param folder - Pasta dentro do bucket
 * @param fileName - Nome do arquivo
 * @returns URL pública da imagem ou null se falhar
 */
export async function uploadBase64Image(
    base64: string,
    folder: string = 'general',
    fileName?: string
): Promise<string | null> {
    try {
        // Extrai tipo e dados do base64
        const matches = base64.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
        if (!matches || matches.length !== 3) {
            console.error('Formato base64 inválido');
            return null;
        }

        const mimeType = matches[1];
        const base64Data = matches[2];

        // Converte base64 para Blob
        const byteCharacters = atob(base64Data);
        const byteNumbers = new Array(byteCharacters.length);
        for (let i = 0; i < byteCharacters.length; i++) {
            byteNumbers[i] = byteCharacters.charCodeAt(i);
        }
        const byteArray = new Uint8Array(byteNumbers);
        const blob = new Blob([byteArray], { type: mimeType });

        const uploaded = await uploadImageFileToStorage(blob, {
            folder,
            fileName: fileName || `${Date.now()}`,
            contentType: mimeType,
        });

        return uploaded?.publicUrl || null;
    } catch (err) {
        console.error('Erro no upload base64:', err);
        return null;
    }
}

/**
 * Deleta imagem do Storage
 * @param url - URL pública da imagem
 * @returns true se deletou, false se falhou
 */
export async function deleteImage(url: string): Promise<boolean> {
    try {
        // Extrai path da URL
        const bucketPath = url.split(`${BUCKET_NAME}/`)[1];
        if (!bucketPath) return false;

        const { error } = await supabase.storage
            .from(BUCKET_NAME)
            .remove([bucketPath]);

        return !error;
    } catch (err) {
        console.error('Erro ao deletar imagem:', err);
        return false;
    }
}

/**
 * Verifica se a string é uma URL (não base64)
 */
export function isUrl(str: string): boolean {
    return str.startsWith('http://') || str.startsWith('https://');
}

/**
 * Verifica se a string é base64
 */
export function isBase64(str: string): boolean {
    return str.startsWith('data:image/');
}
