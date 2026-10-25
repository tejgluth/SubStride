// Keep react-native-ble-plx out of this file, vitest can't load the native module.

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function asciiToBase64(value: string): string {
  const bytes = new Uint8Array(value.length);
  for (let i = 0; i < value.length; i += 1) bytes[i] = value.charCodeAt(i) & 0xff;
  return bytesToBase64(bytes);
}

export function base64ToAscii(value: string): string {
  return bytesToAscii(base64ToBytes(value));
}

export function bytesToBase64(bytes: Uint8Array): string {
  let output = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = bytes[i + 1] ?? 0;
    const c = bytes[i + 2] ?? 0;
    const triplet = (a << 16) | (b << 8) | c;
    output += ALPHABET[(triplet >> 18) & 63];
    output += ALPHABET[(triplet >> 12) & 63];
    output += i + 1 < bytes.length ? ALPHABET[(triplet >> 6) & 63] : '=';
    output += i + 2 < bytes.length ? ALPHABET[triplet & 63] : '=';
  }
  return output;
}

export function base64ToBytes(value: string): Uint8Array {
  const compact = value.replace(/\s/g, '');
  if (compact.length === 0) return new Uint8Array();
  if (/[^A-Za-z0-9+/=]/.test(compact) || !/^[A-Za-z0-9+/]*={0,2}$/.test(compact)) {
    throw new Error('Invalid base64 payload');
  }
  const remainder = compact.length % 4;
  if (remainder === 1) throw new Error('Invalid base64 payload length');
  const clean = remainder === 0 ? compact : `${compact}${'='.repeat(4 - remainder)}`;
  const output: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const a = ALPHABET.indexOf(clean[i]);
    const b = ALPHABET.indexOf(clean[i + 1]);
    const c = clean[i + 2] === '=' ? -1 : ALPHABET.indexOf(clean[i + 2]);
    const d = clean[i + 3] === '=' ? -1 : ALPHABET.indexOf(clean[i + 3]);
    if (a < 0 || b < 0 || (c < 0 && clean[i + 2] !== '=') || (d < 0 && clean[i + 3] !== '=')) {
      throw new Error('Invalid base64 payload');
    }
    const triplet = (a << 18) | (b << 12) | ((c < 0 ? 0 : c) << 6) | (d < 0 ? 0 : d);
    output.push((triplet >> 16) & 0xff);
    if (c >= 0) output.push((triplet >> 8) & 0xff);
    if (d >= 0) output.push(triplet & 0xff);
  }
  return new Uint8Array(output);
}

export function bytesToAscii(bytes: Uint8Array): string {
  let output = '';
  bytes.forEach((byte) => { output += String.fromCharCode(byte); });
  return output;
}

export function readU32LE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
}

export interface FileChunk {
  offset: number;
  totalSize: number;
  payload: Uint8Array;
}

// header: offset u32, totalSize u32, payloadLength u32 (all LE), then payload
export function parseFileChunkResponse(bytes: Uint8Array): FileChunk {
  const ascii = bytesToAscii(bytes);
  if (ascii.startsWith('ERR:')) throw new Error(ascii);
  if (bytes.length < 12) throw new Error('Invalid SubStride file chunk response');
  const offset = readU32LE(bytes, 0);
  const totalSize = readU32LE(bytes, 4);
  const payloadLength = readU32LE(bytes, 8);
  if (payloadLength > bytes.length - 12) {
    throw new Error('Chunk payload length exceeds frame size');
  }
  if (offset > totalSize || offset + payloadLength >= totalSize) {
    throw new Error('Chunk payload range exceeds total size');
  }
  return { offset, totalSize, payload: bytes.slice(12, 12 + payloadLength) };
}

export interface ChunkAssemblyResult {
  bytes: Uint8Array;
  complete: boolean;
}

export function assembleChunks(chunks: FileChunk[]): ChunkAssemblyResult {
  let nextOffset = 0;
  let totalSize = chunks[0]?.totalSize ?? 0;
  const ordered: Uint8Array[] = [];
  for (const chunk of chunks) {
    if (Number.isFinite(chunk.totalSize) && chunk.totalSize > 0) {
      if (totalSize > 0 && chunk.totalSize !== totalSize) {
        return { bytes: concat(ordered, nextOffset), complete: false };
      }
      totalSize = chunk.totalSize;
    }
    if (chunk.offset !== nextOffset) {
      return { bytes: concat(ordered, nextOffset), complete: false };
    }
    if (chunk.payload.length === 0) break;
    ordered.push(chunk.payload);
    nextOffset += chunk.payload.length;
  }
  const bytes = concat(ordered, nextOffset);
  const complete = totalSize > 0 ? bytes.length === totalSize : ordered.length > 0;
  return { bytes, complete };
}

function concat(chunks: Uint8Array[], totalLength: number): Uint8Array {
  const output = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    if (offset + chunk.length > totalLength) {
      output.set(chunk.slice(0, totalLength - offset), offset);
      break;
    }
    output.set(chunk, offset);
    offset += chunk.length;
  }
  return output;
}
