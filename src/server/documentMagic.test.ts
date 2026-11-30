import assert from 'node:assert/strict';
import test from 'node:test';
import {
  detectDocumentMimeFromBytes,
  isHeicBytes,
  resolveAcceptedDocumentMime,
} from './documentMagic';

test('detectDocumentMimeFromBytes detects JPEG, PNG, WebP, GIF, BMP, TIFF, ICO, AVIF, HEIC, HEIF, and PDF', () => {
  assert.equal(detectDocumentMimeFromBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00])), 'image/jpeg');
  assert.equal(detectDocumentMimeFromBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])), 'image/png');
  assert.equal(
    detectDocumentMimeFromBytes(Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'binary')),
    'image/webp',
  );
  assert.equal(detectDocumentMimeFromBytes(Buffer.from('GIF89a\x01\x00\x01\x00', 'binary')), 'image/gif');
  assert.equal(
    detectDocumentMimeFromBytes(Buffer.from('BM\x36\x00\x00\x00\x00\x00\x00\x00\x36\x00\x00\x00', 'binary')),
    'image/bmp',
  );
  assert.equal(detectDocumentMimeFromBytes(new Uint8Array([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00])), 'image/tiff');
  assert.equal(detectDocumentMimeFromBytes(new Uint8Array([0x00, 0x00, 0x01, 0x00, 0x01, 0x00])), 'image/x-icon');
  assert.equal(
    detectDocumentMimeFromBytes(Buffer.from('\x00\x00\x00\x18ftypavif\x00\x00\x00\x00', 'binary')),
    'image/avif',
  );
  const heicHeader = Buffer.from('\x00\x00\x00\x18ftypheic\x00\x00\x00\x00', 'binary');
  assert.equal(detectDocumentMimeFromBytes(heicHeader), 'image/heic');
  assert.equal(isHeicBytes(heicHeader), true);
  assert.equal(
    detectDocumentMimeFromBytes(Buffer.from('\x00\x00\x00\x18ftypmif1\x00\x00\x00\x00', 'binary')),
    'image/heif',
  );
  assert.equal(detectDocumentMimeFromBytes(Buffer.from('%PDF-1.7\n...')), 'application/pdf');
  assert.equal(detectDocumentMimeFromBytes(Buffer.from('\xef\xbb\xbf  %PDF-1.4\n')), 'application/pdf');
});

test('resolveAcceptedDocumentMime accepts declared/extension image containers while blocking HTML/scripts/executables', () => {
  const opaqueRawPhoto = new Uint8Array([0x00, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77]);
  assert.equal(resolveAcceptedDocumentMime(opaqueRawPhoto, 'image/x-canon-cr2', 'IMG_1234.CR2'), 'image/x-canon-cr2');
  assert.equal(resolveAcceptedDocumentMime(opaqueRawPhoto, '', 'foto_documento.dng'), 'application/octet-stream');

  // Dangerous payloads disguised as image files MUST be rejected
  assert.equal(resolveAcceptedDocumentMime(Buffer.from('<html><script>alert(1)</script></html>'), 'image/jpeg', 'fake.jpg'), null);
  assert.equal(resolveAcceptedDocumentMime(Buffer.from('<svg onload=alert(1)>'), 'image/svg+xml', 'xss.svg'), null);
  assert.equal(resolveAcceptedDocumentMime(Buffer.from('MZ\x90\x00\x03\x00'), 'image/png', 'malware.png'), null);
  assert.equal(resolveAcceptedDocumentMime(Buffer.from('\x7fELF\x02\x01\x01\x00'), 'image/jpeg', 'bin.jpg'), null);
  assert.equal(resolveAcceptedDocumentMime(Buffer.from('#!/bin/sh\nid\n'), 'image/jpeg', 'run.jpg'), null);
});
