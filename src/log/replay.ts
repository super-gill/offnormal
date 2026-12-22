import { createRecordedRun } from './recordedRun.ts';
import type { RunLog } from './runLog.ts';

/** Runs a log's seed, configuration and commands again from the start. */
export function replay({ header, events, sampleCount }: RunLog): RunLog {
  const { config, seed, initialLoadFrac, scenario } = header;
  const run = createRecordedRun({ config, seed, initialLoadFrac, scenario });
  const commands = events.filter((event) => event.kind === 'action' || event.kind === 'scenario');
  let next = 0;
  for (let tick = 0; tick < sampleCount - 1; tick++) {
    for (let event = commands[next]; event?.tick === tick; event = commands[++next]) {
      if (event.kind === 'action') run.act(event.command, event.view);
      else run.inject(event.command);
    }
    run.step();
  }
  return run.log();
}

/** Says where two runs first differ, or null when every sample and event is identical. */
export function firstDifference(a: RunLog, b: RunLog): string | null {
  const signals = Object.keys(a.samples);
  const missing = new Set(signals).symmetricDifference(new Set(Object.keys(b.samples)));
  if (missing.size > 0) return `only one run has ${[...missing].join(', ')}`;
  for (let tick = 0; tick < Math.min(a.sampleCount, b.sampleCount); tick++) {
    for (const signal of signals) {
      const first = a.samples[signal]?.[tick];
      const second = b.samples[signal]?.[tick];
      if (!Object.is(first, second)) return `${signal} at tick ${tick}: ${first} and ${second}`;
    }
  }
  if (a.sampleCount !== b.sampleCount) {
    return `one run has ${a.sampleCount} samples and the other ${b.sampleCount}`;
  }
  for (let i = 0; i < Math.max(a.events.length, b.events.length); i++) {
    const [first, second] = [JSON.stringify(a.events[i]), JSON.stringify(b.events[i])];
    if (first !== second) return `event ${i}: ${first} and ${second}`;
  }
  return null;
}
