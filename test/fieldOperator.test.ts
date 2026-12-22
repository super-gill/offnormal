import { describe, expect, it } from 'vitest';
import { createRecordedRun } from '../src/log/recordedRun.ts';
import { firstDifference, replay } from '../src/log/replay.ts';
import { referencePlant } from '../src/sim/data/referencePlant.ts';
import { createFieldOperator } from '../src/sim/fieldOperator.ts';
import { createSimulation, stepsPerSecond } from '../src/sim/simulation.ts';

const { delayS } = referencePlant.fieldOperator;

function startSim(seed = 2) {
  return createSimulation({ config: referencePlant, seed, initialLoadFrac: 1 });
}

function run(sim: { step(): void }, seconds: number): void {
  for (let i = 0; i < seconds * stepsPerSecond; i++) sim.step();
}

describe('field operator', () => {
  it('reports back after the delay, and only then', () => {
    const sim = startSim();
    sim.send({ kind: 'sendFieldOperator', task: 'readLevelGauge' });
    run(sim, delayS - 1);
    expect(sim.panel().fieldErrand?.task).toBe('readLevelGauge');
    expect(sim.panel().fieldReports).toEqual([]);
    run(sim, 1);
    expect(sim.panel().fieldErrand).toBeNull();
    expect(sim.panel().fieldReports).toEqual([
      { tick: delayS * stepsPerSecond, task: 'readLevelGauge', reportedFrac: 0.44 },
    ]);
  });

  it('does one errand at a time', () => {
    const sim = startSim();
    sim.send({ kind: 'sendFieldOperator', task: 'readLevelGauge' });
    sim.send({ kind: 'sendFieldOperator', task: 'checkFeedValve' });
    run(sim, delayS * 2 + 1);
    expect(sim.panel().fieldReports.map(({ task }) => task)).toEqual(['readLevelGauge']);
  });

  it('sees where a stuck valve really is', () => {
    const sim = startSim();
    sim.send({ kind: 'injectFeedValveStiction', breakawayFrac: 1 });
    sim.send({ kind: 'setFeedValveMode', mode: 'manual' });
    sim.send({ kind: 'setFeedValve', demandFrac: 0.6 });
    sim.send({ kind: 'sendFieldOperator', task: 'checkFeedValve' });
    run(sim, delayS);
    expect(sim.panel().fieldReports[0]?.reportedFrac).toBeCloseTo(0.75, 1);
  });

  it('misreads about as often as configured, and says so only in the record', () => {
    const operator = createFieldOperator(referencePlant.fieldOperator, 3, stepsPerSecond);
    const truth = startSim().snapshot().plant;
    const errands = 4000;
    for (let i = 0; i < errands; i++) {
      const tick = i * delayS * stepsPerSecond;
      operator.send('readLevelGauge', tick);
      operator.step(truth, tick + delayS * stepsPerSecond);
    }
    const misreads = operator.records.filter(({ misread }) => misread);
    expect(misreads.length / errands).toBeCloseTo(referencePlant.fieldOperator.misreadChance, 2);
    expect(misreads.length).toBeGreaterThan(0);
    expect(
      misreads.every(({ reportedFrac, trueFrac }) => Math.abs(reportedFrac - trueFrac) > 0.08),
    ).toBe(true);
  });

  it('never disturbs the instruments', () => {
    const [quiet, busy] = [startSim(), startSim()];
    busy.send({ kind: 'sendFieldOperator', task: 'checkFeedValve' });
    run(quiet, delayS + 10);
    run(busy, delayS + 10);
    expect(busy.panel().displayed).toEqual(quiet.panel().displayed);
  });

  it('is logged with the truth, and replays', () => {
    const recorded = createRecordedRun({
      config: referencePlant,
      seed: 9,
      initialLoadFrac: 1,
      scenario: { id: 'test', hash: '' },
    });
    recorded.act({ kind: 'sendFieldOperator', task: 'checkFeedValve' }, 'plant');
    run(recorded, delayS + 1);
    const log = recorded.log();
    expect(log.events.at(-1)).toMatchObject({ kind: 'fieldReport', task: 'checkFeedValve' });
    expect(log.events.at(-1)).toHaveProperty('trueFrac');
    expect(firstDifference(log, replay(log))).toBeNull();
  });
});
