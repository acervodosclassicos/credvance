export type KnownDocumentMime =
  | 'application/pdf'
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'image/gif'
  | 'image/bmp'
  | 'image/tiff'
  | 'image/x-icon'
  | 'image/avif'
  | 'image/heic'
  | 'image/heif';

export type AllowedDocumentMime = KnownDocumentMime | (string & {});

function asciiSlice(bytes: Uint8Array, start: number, end: number): string {
  let out = '';
  for (let i = start; i < end && i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis']);
const HEIF_BRANDS = new Set(['mif1', 'msf1', 'heif']);
const AVIF_BRANDS = new Set(['avif', 'avis']);

const SAFE_IMAGE_EXTENSIONS =
  /\.(jpe?g|jfif|pjpeg|pjp|png|webp|gif|bmp|dib|heic|heif|hif|avif|tiff?|ico|cur|dng|cr2|cr3|nef|arw|orf|rw2|pef|srw|raw|svg)$/i;

export function detectDocumentMimeFromBytes(bytes: Uint8Array): KnownDocumentMime | null {
  if (bytes.length < 2) return null;

  // BMP: 'BM' (minimum valid BMP header is 14 bytes, but 2-byte signature starts with BM)
  if (bytes.length >= 14 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return 'image/bmp';
  }

  if (bytes.length < 4) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png';
  }

  // GIF: GIF87a or GIF89a
  if (bytes.length >= 6) {
    const gifSig = asciiSlice(bytes, 0, 6);
    if (gifSig === 'GIF87a' || gifSig === 'GIF89a') {
      return 'image/gif';
    }
  }

  // TIFF: II*\0 or MM\0*
  if (
    (bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) ||
    (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a)
  ) {
    return 'image/tiff';
  }

  // ICO / CUR: 00 00 01 00 or 00 00 02 00
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x00 &&
    bytes[1] === 0x00 &&
    (bytes[2] === 0x01 || bytes[2] === 0x02) &&
    bytes[3] === 0x00
  ) {
    return 'image/x-icon';
  }

  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    asciiSlice(bytes, 0, 4) === 'RIFF' &&
    asciiSlice(bytes, 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }

  // ISO Base Media File Format: ftyp (HEIC / HEIF / AVIF)
  if (bytes.length >= 12 && asciiSlice(bytes, 4, 8) === 'ftyp') {
    const brand = asciiSlice(bytes, 8, 12).toLowerCase();
    if (AVIF_BRANDS.has(brand)) return 'image/avif';
    if (HEIC_BRANDS.has(brand)) return 'image/heic';
    if (HEIF_BRANDS.has(brand)) return 'image/heif';
  }

  // PDF: %PDF- within first 1024 bytes (allows UTF-8 BOM or leading whitespace)
  const searchLimit = Math.min(bytes.length, 1024);
  const headerAscii = asciiSlice(bytes, 0, searchLimit);
  if (headerAscii.includes('%PDF-')) {
    return 'application/pdf';
  }

  return null;
}

export function isHeicBytes(bytes: Uint8Array): boolean {
  const detected = detectDocumentMimeFromBytes(bytes);
  return detected === 'image/heic' || detected === 'image/heif';
}

export function isDangerousPayload(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return true;

  // Executables: Windows PE ('MZ'), Linux ELF ('\x7fELF'), Mach-O, shebang scripts ('#!')
  if (bytes[0] === 0x4d && bytes[1] === 0x5a) return true;
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x7f &&
    bytes[1] === 0x45 &&
    bytes[2] === 0x4c &&
    bytes[3] === 0x46
  ) {
    return true;
  }
  if (bytes[0] === 0x23 && bytes[1] === 0x21) return true;

  // Mach-O binary headers
  if (bytes.length >= 4) {
    const b0 = bytes[0];
    const b1 = bytes[1];
    const b2 = bytes[2];
    const b3 = bytes[3];
    const isMachO =
      (b0 === 0xfe && b1 === 0xed && b2 === 0xfa && (b3 === 0xce || b3 === 0xcf)) ||
      ((b0 === 0xce || b0 === 0xcf) && b1 === 0xfa && b2 === 0xed && b3 === 0xfe);
    if (isMachO) return true;
  }

  // Textual active web payloads disguised as images (HTML / Script / PHP / XML+SVG)
  const headText = asciiSlice(bytes, 0, Math.min(bytes.length, 1024))
    .replace(/^\u00ef\u00bb\u00bf/, '')
    .trimStart()
    .toLowerCase();

  if (
    headText.startsWith('<!doctype') ||
    headText.startsWith('<html') ||
    headText.startsWith('<script') ||
    headText.startsWith('<?php') ||
    headText.includes('<script') ||
    headText.startsWith('<svg') ||
    headText.startsWith('<?xml')
  ) {
    return true;
  }

  return false;
}

export function isImageExtension(fileName?: string): boolean {
  return Boolean(fileName && SAFE_IMAGE_EXTENSIONS.test(fileName.trim()));
}

/**
 * Resolves the safe stored MIME type for any uploaded photo/image or PDF.
 * Rejects HTML/scripts/executables while supporting any image format & container.
 */
export function resolveAcceptedDocumentMime(
  bytes: Uint8Array,
  declaredMime?: string,
  fileName?: string,
): string | null {
  if (bytes.length === 0) return null;

  const detected = detectDocumentMimeFromBytes(bytes);
  if (detected) {
    return detected;
  }

  if (isDangerousPayload(bytes)) {
    return null;
  }

  const normalizedDeclared = (declaredMime || '').split(';')[0].trim().toLowerCase();
  if (
    normalizedDeclared.startsWith('image/') &&
    normalizedDeclared !== 'image/svg+xml' &&
    /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(normalizedDeclared)
  ) {
    return normalizedDeclared;
  }

  if (isImageExtension(fileName)) {
    return 'application/octet-stream';
  }

  return null;
}
