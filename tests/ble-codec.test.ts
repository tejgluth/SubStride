import { describe, expect, it } from 'vitest';
import {
  asciiToBase64,
  assembleChunks,
  base64ToAscii,
  base64ToBytes,
  bytesToBase64,
  parseFileChunkResponse,
  readU32LE,
  type FileChunk,
} from '../mobile-app/src/services/bleCodec';

function chunkResponse(offset: number, totalSize: number, payload: number[]): Uint8Array {
  const bytes = new Uint8Array(12 + payload.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, offset, true);
  view.setUint32(4, totalSize, true);
  view.setUint32(8, payload.length, true);
  bytes.set(payload, 12);
  return bytes;
}

describe('BLE codec (sync-critical, transport-agnostic)', () => {
  it('round-trips arbitrary bytes through base64 including padding and high bytes', () => {
    for (const sample of [[], [0], [255], [1, 2, 3], [0, 128, 255, 64, 32], [10, 20, 30, 40, 50, 60, 70]]) {
      const bytes = new Uint8Array(sample);
      const restored = base64ToBytes(bytesToBase64(bytes));
      expect([...restored]).toEqual(sample);
    }
  });

  it('round-trips ASCII control strings (pod commands/status)', () => {
    const value = 'chunk:SS-POD-0001-3-12345:480:480';
    expect(base64ToAscii(asciiToBase64(value))).toBe(value);
  });

  it('matches a known base64 vector', () => {
    expect(bytesToBase64(new Uint8Array([1, 2, 3]))).toBe('AQID');
    expect([...base64ToBytes('AQID')]).toEqual([1, 2, 3]);
  });

  it('accepts whitespace and unpadded base64 but rejects malformed payloads', () => {
    expect([...base64ToBytes('AQID\n')]).toEqual([1, 2, 3]);
    expect([...base64ToBytes('TQ')]).toEqual([77]);
    expect(() => base64ToBytes('not base64!')).toThrow(/Invalid base64/);
    expect(() => base64ToBytes('A')).toThrow(/Invalid base64/);
  });

  it('reads little-endian u32 the same way the firmware writes it', () => {
    expect(readU32LE(new Uint8Array([0x01, 0x00, 0x00, 0x00]), 0)).toBe(1);
    expect(readU32LE(new Uint8Array([0xff, 0xff, 0xff, 0xff]), 0)).toBe(0xffffffff);
  });

  it('parses a well-formed chunk header + payload', () => {
    const chunk = parseFileChunkResponse(chunkResponse(8, 1000, [9, 8, 7, 6]));
    expect(chunk.offset).toBe(8);
    expect(chunk.totalSize).toBe(1000);
    expect([...chunk.payload]).toEqual([9, 8, 7, 6]);
  });

  it('throws on an ERR: text payload from the pod', () => {
    const err = new TextEncoder().encode('ERR:no_such_session');
    expect(() => parseFileChunkResponse(err)).toThrow(/ERR:/);
  });

  it('throws on a truncated chunk response', () => {
    expect(() => parseFileChunkResponse(new Uint8Array([1, 2, 3]))).toThrow();
  });

  it('throws when a chunk payload range exceeds the reported file size', () => {
    expect(() => parseFileChunkResponse(chunkResponse(8, 10, [1, 2, 3]))).toThrow(/range exceeds/);
  });

  it('reassembles ordered chunks into the exact file', () => {
    const chunks: FileChunk[] = [
      { offset: 0, totalSize: 6, payload: new Uint8Array([1, 2, 3]) },
      { offset: 3, totalSize: 6, payload: new Uint8Array([4, 5, 6]) },
    ];
    const result = assembleChunks(chunks);
    expect([...result.bytes]).toEqual([1, 2, 3, 4, 5, 6]);
    expect(result.complete).toBe(true);
  });

  it('refuses to misassemble an out-of-order / gapped chunk (returns partial, not garbage)', () => {
    const chunks: FileChunk[] = [
      { offset: 0, totalSize: 9, payload: new Uint8Array([1, 2, 3]) },
      // pod skipped offset 3 and jumped to 6 -> must NOT be concatenated as if contiguous
      { offset: 6, totalSize: 9, payload: new Uint8Array([7, 8, 9]) },
    ];
    const result = assembleChunks(chunks);
    expect([...result.bytes]).toEqual([1, 2, 3]);
    expect(result.complete).toBe(false);
  });

  it('marks the file incomplete when fewer bytes than totalSize arrive', () => {
    const result = assembleChunks([{ offset: 0, totalSize: 10, payload: new Uint8Array([1, 2, 3]) }]);
    expect(result.complete).toBe(false);
    expect(result.bytes.length).toBe(3);
  });

  it('treats a duplicated first chunk as out-of-order rather than doubling bytes', () => {
    const chunks: FileChunk[] = [
      { offset: 0, totalSize: 6, payload: new Uint8Array([1, 2, 3]) },
      { offset: 0, totalSize: 6, payload: new Uint8Array([1, 2, 3]) },
    ];
    const result = assembleChunks(chunks);
    expect([...result.bytes]).toEqual([1, 2, 3]);
    expect(result.complete).toBe(false);
  });

  it('marks the file incomplete if chunks disagree on total size', () => {
    const chunks: FileChunk[] = [
      { offset: 0, totalSize: 6, payload: new Uint8Array([1, 2, 3]) },
      { offset: 3, totalSize: 9, payload: new Uint8Array([4, 5, 6]) },
    ];
    const result = assembleChunks(chunks);
    expect([...result.bytes]).toEqual([1, 2, 3]);
    expect(result.complete).toBe(false);
  });
});
