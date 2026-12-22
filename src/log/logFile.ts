import { type RunLog, logSchemaVersion } from './runLog.ts';

const bytesPerSample = Float32Array.BYTES_PER_ELEMENT;
const encodeChunkBytes = 0x8000;

function toBase64(values: Float32Array<ArrayBuffer>): string {
  const bytes = new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
  let binary = '';
  for (let i = 0; i < bytes.length; i += encodeChunkBytes) {
    binary += String.fromCharCode(...bytes.subarray(i, i + encodeChunkBytes));
  }
  return btoa(binary);
}

function fromBase64(text: string): Float32Array<ArrayBuffer> {
  const bytes = Uint8Array.from(atob(text), (character) => character.charCodeAt(0));
  if (bytes.length % bytesPerSample !== 0) throw new Error('A sample column is cut short');
  return new Float32Array(bytes.buffer);
}

/** One JSON file: header and events as they are, sample columns as base64 little-endian Float32. */
export function encodeLog(log: RunLog): string {
  const samples = Object.fromEntries(
    Object.entries(log.samples).map(([name, values]) => [name, toBase64(values)]),
  );
  return JSON.stringify({ ...log, samples });
}

export function decodeLog(text: string): RunLog {
  const parsed = JSON.parse(text) as { header?: { schemaVersion?: number } };
  const version = parsed.header?.schemaVersion;
  if (version !== logSchemaVersion) {
    throw new Error(
      `This is not a run log this version can read (schema ${version ?? 'missing'}, expected ${logSchemaVersion})`,
    );
  }
  const file = parsed as Omit<RunLog, 'samples'> & { samples: Record<string, string> };
  const samples = Object.fromEntries(
    Object.entries(file.samples).map(([name, encoded]) => [name, fromBase64(encoded)]),
  );
  for (const [name, values] of Object.entries(samples)) {
    if (values.length !== file.sampleCount) {
      throw new Error(`${name} has ${values.length} samples, expected ${file.sampleCount}`);
    }
  }
  return { ...file, samples };
}
