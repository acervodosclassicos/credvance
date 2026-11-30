import {
  detectDocumentMimeFromBytes,
  isDangerousPayload,
  isImageExtension,
} from '../server/documentMagic';
import type { DocumentCategory, LoanApplication } from '../shared/types';

export interface PreparedDocumentUpload {
  fileName: string;
  mimeType: string;
  blob: Blob;
  isImage: boolean;
}

const TARGET_COMPRESSED_BYTES = 950 * 1024;
const DIMENSION_STEPS = [1440, 1024, 800];
const QUALITY_STEPS = [0.84, 0.68, 0.5];

function replaceExtension(fileName: string, ext: string): string {
  const clean = (fileName || 'documento').trim() || 'documento';
  if (/\.[a-z0-9]{1,8}$/i.test(clean)) {
    return clean.replace(/\.[a-z0-9]{1,8}$/i, `.${ext}`);
  }
  return `${clean}.${ext}`;
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality);
    } catch {
      resolve(null);
    }
  });
}

async function loadImageSource(file: File): Promise<{
  width: number;
  height: number;
  source: CanvasImageSource;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        width: bitmap.width,
        height: bitmap.height,
        source: bitmap,
        cleanup: () => {
          if (typeof bitmap.close === 'function') bitmap.close();
        },
      };
    } catch {
      // Fall through to HTMLImageElement loader (handles SVG & older WebViews)
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('decode-failed'));
      el.src = objectUrl;
    });
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    return {
      width,
      height,
      source: img,
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

/**
 * Progressively downscales and compresses any browser-decodable image into a lightweight JPEG Blob.
 * Uses adaptive dimension/quality steps so low-RAM mobile WebViews and huge camera photos succeed cleanly.
 */
async function compressImageToJpegBlob(file: File): Promise<Blob | null> {
  const loaded = await loadImageSource(file);
  try {
    if (!loaded.width || !loaded.height) {
      return null;
    }

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    let bestBlob: Blob | null = null;

    for (const maxDim of DIMENSION_STEPS) {
      const scale = Math.min(1, maxDim / Math.max(loaded.width, loaded.height));
      const targetW = Math.max(1, Math.round(loaded.width * scale));
      const targetH = Math.max(1, Math.round(loaded.height * scale));
      canvas.width = targetW;
      canvas.height = targetH;

      // White backdrop removes alpha/transparency black artifacts on PNG/WebP/SVG
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(loaded.source, 0, 0, targetW, targetH);

      for (const quality of QUALITY_STEPS) {
        const blob = await canvasToJpegBlob(canvas, quality);
        if (!blob || blob.size === 0) continue;
        bestBlob = blob;
        if (blob.size <= TARGET_COMPRESSED_BYTES) {
          canvas.width = 0;
          canvas.height = 0;
          return blob;
        }
      }
    }

    canvas.width = 0;
    canvas.height = 0;
    return bestBlob;
  } finally {
    loaded.cleanup();
  }
}

export async function prepareDocumentForUpload(file: File): Promise<PreparedDocumentUpload> {
  if (file.size === 0) {
    throw new Error('O arquivo selecionado está vazio. Tente selecionar outra foto.');
  }

  const headBuf = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  const detectedFromBytes = detectDocumentMimeFromBytes(headBuf);
  const lowerName = (file.name || '').toLowerCase();
  const lowerType = (file.type || '').toLowerCase();

  // Check dangerous disguised HTML/executables immediately unless it's an SVG to rasterize safely
  const isSvgFile = lowerType === 'image/svg+xml' || lowerName.endsWith('.svg');
  if (!isSvgFile && !detectedFromBytes && isDangerousPayload(headBuf)) {
    throw new Error('Arquivo inválido. Selecione uma foto da câmera/galeria ou documento PDF.');
  }

  // 1. PDF upload: stream raw binary directly (no client size rejection)
  if (detectedFromBytes === 'application/pdf' || lowerType === 'application/pdf' || lowerName.endsWith('.pdf')) {
    if (detectedFromBytes && detectedFromBytes !== 'application/pdf') {
      // Misnamed image saved as .pdf — process as image below
    } else {
      return {
        fileName: replaceExtension(file.name, 'pdf'),
        mimeType: 'application/pdf',
        blob: file,
        isImage: false,
      };
    }
  }

  // 2. Any image format & any file size
  const isLikelyImage =
    Boolean(detectedFromBytes && detectedFromBytes.startsWith('image/')) ||
    lowerType.startsWith('image/') ||
    isImageExtension(lowerName) ||
    lowerType === '';

  if (!isLikelyImage) {
    throw new Error('Selecione uma imagem (foto da câmera ou galeria) ou documento PDF.');
  }

  // Try progressive client-side compression for fast, lightweight mobile upload
  try {
    const compressed = await compressImageToJpegBlob(file);
    if (compressed && compressed.size > 0) {
      return {
        fileName: replaceExtension(file.name || 'documento.jpg', 'jpg'),
        mimeType: 'image/jpeg',
        blob: compressed,
        isImage: true,
      };
    }
  } catch {
    // Graceful fallback below: device WebView couldn't decode (e.g., HEIC/RAW/TIFF/huge canvas)
  }

  // If SVG failed rasterization, do not upload raw SVG
  if (isSvgFile) {
    throw new Error('Não foi possível processar esta imagem SVG. Tente enviar em JPG ou PNG.');
  }

  // Raw binary fallback: upload the untouched image file of any format and size!
  const fallbackMime =
    detectedFromBytes ||
    (lowerType.startsWith('image/') && lowerType !== 'image/svg+xml' ? lowerType : 'application/octet-stream');

  return {
    fileName: file.name || 'documento',
    mimeType: fallbackMime,
    blob: file,
    isImage: true,
  };
}

export async function safeParseJsonResponse(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return { error: `Erro no servidor (${res.status}). Tente novamente.` };
  }
}

export async function uploadApplicationDocument(params: {
  applicationId: string;
  clientToken: string;
  category: DocumentCategory;
  file: File;
}): Promise<{ application: LoanApplication; previewUrl?: string }> {
  const prepared = await prepareDocumentForUpload(params.file);
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${params.clientToken}` };

  // Large/original camera files go directly to Supabase Storage, bypassing Vercel's request-body limit.
  const urlResponse = await fetch(`/api/client/applications/${params.applicationId}/documents/upload-url`, {
    method: 'POST', credentials: 'same-origin', headers,
    body: JSON.stringify({ category: params.category, fileName: prepared.fileName, mimeType: prepared.mimeType }),
  });
  const urlData = await safeParseJsonResponse(urlResponse);
  if (urlResponse.ok && typeof urlData.uploadUrl === 'string' && typeof urlData.storagePath === 'string') {
    const putResponse = await fetch(urlData.uploadUrl, {
      method: 'PUT', headers: { 'Content-Type': prepared.mimeType || 'application/octet-stream' }, body: prepared.blob,
    });
    if (!putResponse.ok) throw new Error('O Supabase Storage recusou o arquivo. Verifique a configuração CORS do bucket e tente novamente.');
    const confirmResponse = await fetch(`/api/client/applications/${params.applicationId}/documents/confirm`, {
      method: 'POST', credentials: 'same-origin', headers,
      body: JSON.stringify({ category: params.category, fileName: prepared.fileName, storagePath: urlData.storagePath }),
    });
    const confirmData = await safeParseJsonResponse(confirmResponse);
    if (!confirmResponse.ok || !confirmData.application) throw new Error(typeof confirmData.error === 'string' ? confirmData.error : 'Não foi possível registrar o documento enviado.');
    return { application: confirmData.application as LoanApplication, previewUrl: prepared.isImage ? URL.createObjectURL(prepared.blob) : undefined };
  }

  // Local development fallback; Vercel production must use direct Supabase Storage uploads.
  if (import.meta.env.DEV) {
    const rawResponse = await fetch(`/api/client/applications/${params.applicationId}/documents/raw`, {
      method: 'POST', credentials: 'same-origin',
      headers: {
        Authorization: `Bearer ${params.clientToken}`, 'Content-Type': 'application/octet-stream',
        'X-Doc-Category': encodeURIComponent(params.category), 'X-Doc-File-Name': encodeURIComponent(prepared.fileName),
        'X-Doc-Mime': encodeURIComponent(prepared.mimeType),
      }, body: prepared.blob,
    });
    const rawData = await safeParseJsonResponse(rawResponse);
    if (rawResponse.ok && rawData.application) return { application: rawData.application as LoanApplication, previewUrl: prepared.isImage ? URL.createObjectURL(prepared.blob) : undefined };
    throw new Error(typeof rawData.error === 'string' ? rawData.error : 'Não foi possível enviar o arquivo.');
  }
  throw new Error(typeof urlData.error === 'string' ? urlData.error : 'Não foi possível iniciar o envio ao Supabase Storage. Verifique as variáveis de ambiente do servidor.');
}
