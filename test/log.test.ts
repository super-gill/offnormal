import { describe, expect, it } from 'vitest';
import { decodeLog, encodeLog } from '../src/log/logFile.ts';
import { createRecordedRun } from '../src/log/recordedRun.ts';
import { firstDifference, replay } from '../src/log/replay.ts';
import type { RunLog } from '../src/log/runLog.ts';
import { type RunScript, runScript } from '../src/log/runScript.ts';
import { createSampleColumns } from '../src/log/sampleColumns.ts';
import { referencePlant } from '../src/sim/data/referencePlant.ts';

/** Ends in a trip, and uses every kind of event on the way. */
const script: RunScript = {
  id: 'test',
  seed: 11,
  initialLoadFrac: 1,
  durationS: 600,
  steps: [
    { atS: 5, by: 'scenario', command: { kind: 'injectFeedValveStiction', breakawayFrac: 0.05 } },
    {
      atS: 10,
      by: 'scenario',
      command: {
        kind: 'injectChannelFault',
        channel: 'narrowRangeLevel1',
        fault: { kind: 'drift', ratePerMinute: 0.05 },
      },
    },
    { atS: 60.3, by: 'player', command: { kind: 'setTurbineLoad', loadFrac: 0.85 } },
    { atS: 240, by: 'player', command: { kind: 'setFeedValveMode', mode: 'manual' } },
    { atS: 240, by: 'player', command: { kind: 'setFeedValve', demandFrac: 0.2 } },
  ],
};

const recorded: RunLog = runScript(script, referencePlant).log();

describe('run log', () => {
  it('keeps a sample for the start and for every step', () => {
    const run = createRecordedRun({
      config: referencePlant,
      seed: 1,
      initialLoadFrac: 1,
      scenario: { id: 'free play', hash: '' },
    });
    for (let i = 0; i < 25; i++) run.step();
    const { sampleCount, samples } = run.log();
    expect(sampleCount).toBe(26);
    expect(samples['true.narrowRangeLevelFrac']).toHaveLength(26);
    expect(samples['displayed.narrowRangeLevel3']?.[0]).toBeCloseTo(0.44, 6);
    expect(samples['demand.feedValveFrac']).toHaveLength(26);
  });

  it('records actions, scenario faults, alarms and the trip in time order', () => {
    const { events, sampleCount } = recorded;
    expect(new Set(events.map(({ kind }) => kind))).toEqual(
      new Set(['action', 'scenario', 'alarm', 'trip']),
    );
    expect(events.map(({ tick }) => tick)).toEqual(
      events.map(({ tick }) => tick).toSorted((a, b) => a - b),
    );
    expect(events).toContainEqual({
      kind: 'action',
      tick: 603,
      command: { kind: 'setTurbineLoad', loadFrac: 0.85 },
      view: 'script',
    });
    expect(events.at(-1)).toEqual({ kind: 'trip', tick: sampleCount - 1, trip: 'lowLowLevel' });
  });

  it('keeps values across chunk boundaries', () => {
    const columns = createSampleColumns(['a', 'b']);
    for (let i = 0; i < 10_000; i++) columns.append([i, -i]);
    expect(columns.column('a')).toEqual(Float32Array.from({ length: 10_000 }, (_, i) => i));
    expect(columns.column('b')[4096]).toBe(-4096);
  });
});

describe('log file', () => {
  it('reads back exactly what it wrote', () => {
    expect(decodeLog(encodeLog(recorded))).toEqual(recorded);
  });

  it('refuses other files and damaged logs', () => {
    expect(() => decodeLog('{}')).toThrow('schema missing');
    expect(() => decodeLog(encodeLog({ ...recorded, sampleCount: 5 }))).toThrow('expected 5');
  });
});

describe('replay', () => {
  it('is bit-identical from a saved file', () => {
    const loaded = decodeLog(encodeLog(recorded));
    expect(firstDifference(loaded, replay(loaded))).toBeNull();
  });

  it('names the first thing that differs', () => {
    const otherSeed = replay({ ...recorded, header: { ...recorded.header, seed: 12 } });
    expect(firstDifference(recorded, otherSeed)).toMatch(/^displayed\..* at tick \d+/);
    const lateEvents = recorded.events.with(0, { kind: 'trip', tick: 1, trip: 'lowLowLevel' });
    expect(firstDifference(recorded, { ...recorded, events: lateEvents })).toContain('event 0');
  });
});
