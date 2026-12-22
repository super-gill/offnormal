import { describe, expect, it } from 'vitest';
import { decodeLog, encodeLog } from '../src/log/logFile.ts';
import { firstDifference, replay } from '../src/log/replay.ts';
import { type RunScript, type ScriptedRun, createScriptedRun } from '../src/log/runScript.ts';
import { type Scenario, judgeOutcome } from '../src/scenario/scenario.ts';
import { scenarios } from '../src/scenario/scenarios.ts';
import type { OperatorCommand } from '../src/sim/controls.ts';
import { referencePlant } from '../src/sim/data/referencePlant.ts';
import { stepsPerSecond } from '../src/sim/simulation.ts';

type Player = (run: ScriptedRun, second: number) => void;

function shift(id: string): Scenario {
  const scenario = scenarios.find((candidate) => candidate.id === id);
  if (!scenario) throw new Error(`No shift called ${id}`);
  return scenario;
}

/** Plays a shift, giving the player a turn every second. */
function play(id: string, ...players: Player[]): ScriptedRun {
  const run = createScriptedRun(shift(id).script, referencePlant);
  while (!run.finished) {
    const { tick } = run.panel();
    if (tick % stepsPerSecond === 0) for (const turn of players) turn(run, tick / stepsPerSecond);
    run.step();
  }
  return run;
}

const at =
  (atS: number, ...commands: OperatorCommand[]): Player =>
  (run, second) => {
    if (second === atS) for (const command of commands) run.act(command, 'test');
  };

const useLevel1 = at(600, { kind: 'selectLevelChannel', channel: 1 });

/** Holds the valve still and trims with whole percents of pump speed, reading only the panel. */
const trimWithPump: Player = (run, second) => {
  if (second === 1230) {
    run.act({ kind: 'setFeedValveMode', mode: 'manual' }, 'test');
    run.act({ kind: 'setFeedPumpMode', mode: 'manual' }, 'test');
  }
  if (second <= 1230 || second % 20 !== 0) return;
  const { displayed, demands } = run.panel();
  const wantedKgS = displayed.steamFlow2 + (0.44 - displayed.narrowRangeLevel1) * 400;
  const presses = Math.round((wantedKgS - displayed.feedFlow1) / 12);
  const speedFrac = demands.feedPumpSpeedFrac + Math.min(Math.max(presses, -5), 5) / 100;
  if (presses !== 0) run.act({ kind: 'setFeedPumpSpeed', speedFrac }, 'test');
};

describe('shifts', () => {
  it.each([
    ['load-drop', true, null],
    ['sticky-valve', false, null],
    ['drifting-channel', false, 'lowLowLevel'],
    ['both-faults', false, 'lowLowLevel'],
  ])('%s left alone: goal met is %s, trip is %s', (id, goalMet, trip) => {
    expect(judgeOutcome(shift(id), play(id).log())).toMatchObject({ goalMet, trip });
  });

  it.each([
    ['sticky-valve', [trimWithPump]],
    ['drifting-channel', [useLevel1]],
    ['both-faults', [useLevel1, trimWithPump]],
  ])('%s can be won from the panel alone', (id, players) => {
    expect(judgeOutcome(shift(id), play(id, ...players).log()).goalMet).toBe(true);
  });

  it('needs both faults dealt with in the last shift', () => {
    const id = 'both-faults';
    expect(judgeOutcome(shift(id), play(id, useLevel1).log()).goalMet).toBe(false);
    expect(judgeOutcome(shift(id), play(id, trimWithPump).log()).goalMet).toBe(false);
  });

  it('does not count a shift ended early as a win', () => {
    const run = createScriptedRun(shift('load-drop').script, referencePlant);
    for (let i = 0; i < 100; i++) run.step();
    expect(judgeOutcome(shift('load-drop'), run.log())).toMatchObject({
      ranFullTime: false,
      goalMet: false,
      trip: null,
    });
  });

  it('replays exactly from a saved log, player and all', () => {
    const log = decodeLog(encodeLog(play('both-faults', useLevel1, trimWithPump).log()));
    expect(firstDifference(log, replay(log))).toBeNull();
  });

  it('stops at the end of its time', () => {
    const script: RunScript = { ...shift('load-drop').script, durationS: 3 };
    const run = createScriptedRun(script, referencePlant);
    for (let i = 0; i < 50; i++) run.step();
    expect(run.panel().tick).toBe(30);
  });
});

describe('turbine load ramp', () => {
  it('moves load at the rate asked for, then stops', () => {
    const run = createScriptedRun(
      { ...shift('drifting-channel').script, steps: [] },
      referencePlant,
    );
    run.act({ kind: 'setTurbineLoad', loadFrac: 0.98, ratePerMinute: 0.01 }, 'test');
    for (let i = 0; i < 600; i++) run.step();
    expect(run.panel().demands.turbineLoadFrac).toBeCloseTo(0.99, 6);
    expect(run.panel().loadRamp?.targetFrac).toBe(0.98);
    for (let i = 0; i < 660; i++) run.step();
    expect(run.panel().demands.turbineLoadFrac).toBe(0.98);
    expect(run.panel().loadRamp).toBeNull();
  });
});
