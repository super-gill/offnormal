const chunkLength = 4096;

/** One growing Float32 column per signal, filled a row at a time. */
export interface SampleColumns {
  readonly signals: readonly string[];
  readonly length: number;
  append(row: readonly number[]): void;
  /** A signal's values so far, as one array. */
  column(signal: string): Float32Array<ArrayBuffer>;
}

export function createSampleColumns(signals: readonly string[]): SampleColumns {
  const chunks = signals.map((): Float32Array[] => []);
  let length = 0;
  return {
    signals,
    get length() {
      return length;
    },
    append(row) {
      if (row.length !== signals.length) {
        throw new RangeError(`Expected ${signals.length} values in a row, got ${row.length}`);
      }
      const offset = length % chunkLength;
      chunks.forEach((column, i) => {
        if (offset === 0) column.push(new Float32Array(chunkLength));
        column.at(-1)?.set([row[i] ?? NaN], offset);
      });
      length += 1;
    },
    column(signal) {
      const column = chunks[signals.indexOf(signal)];
      if (!column) throw new RangeError(`No signal called ${signal}`);
      const joined = new Float32Array(length);
      column.forEach((chunk, i) => {
        const start = i * chunkLength;
        joined.set(chunk.subarray(0, length - start), start);
      });
      return joined;
    },
  };
}
