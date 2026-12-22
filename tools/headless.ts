import { readFileSync, writeFileSync } from 'node:fs';
import { decodeLog, encodeLog } from '../src/log/logFile.ts';
import { firstDifference, replay } from '../src/log/replay.ts';
import type { RunEvent, RunLog } from '../src/log/runLog.ts';
import { type RunScript, runScript } from '../src/log/runScript.ts';
import { scenarios } from '../src/scenario/scenarios.ts';
import { referencePlant } from '../src/sim/data/referencePlant.ts';
import { stepsPerSecond } from '../src/sim/simulation.ts';

const usage = `Usage:
  npm run headless -- run <script.json> [log.json]   run a script, and save its log if asked
  npm run headless -- shift <id> [log.json]          run a shift with nobody at the controls
  npm run headless -- replay <log.json>              run a log again and check it matches`;

function describeEvent(event: RunEvent): string {
  switch (event.kind) {
    case 'action':
    case 'scenario':
      return `${event.kind} ${JSON.stringify(event.command)}`;
    case 'alarm':
      return `alarm ${event.alarm} ${event.active ? 'in' : 'cleared'}`;
    case 'fieldReport':
      return `field report ${event.task}: ${(event.reportedFrac * 100).toFixed(0)}%${event.misread ? ' (misread)' : ''}, really ${(event.trueFrac * 100).toFixed(1)}%`;
    case 'trip':
      return `trip ${event.trip}`;
  }
}

function summarise({ header, events, sampleCount, samples }: RunLog): void {
  const level = samples['true.narrowRangeLevelFrac'] ?? new Float32Array();
  const percent = (frac: number | undefined): string => `${((frac ?? NaN) * 100).toFixed(1)}%`;
  const lowest = level.reduce((a, b) => Math.min(a, b), Infinity);
  const highest = level.reduce((a, b) => Math.max(a, b), -Infinity);
  console.log(`${header.scenario.id}, seed ${header.seed}, sim ${header.simVersion}`);
  console.log(`Ran ${((sampleCount - 1) / stepsPerSecond).toFixed(0)} s`);
  console.log(
    `True level: ${percent(lowest)} to ${percent(highest)}, ended at ${percent(level.at(-1))}`,
  );
  for (const event of events) {
    console.log(
      `${(event.tick / stepsPerSecond).toFixed(1).padStart(8)} s  ${describeEvent(event)}`,
    );
  }
}

const [command, inputPath, outputPath] = process.argv.slice(2);

function runAndSave(script: RunScript): void {
  const log = runScript(script, referencePlant).log();
  summarise(log);
  if (outputPath !== undefined) writeFileSync(outputPath, encodeLog(log));
}

if (command === 'run' && inputPath !== undefined) {
  runAndSave(JSON.parse(readFileSync(inputPath, 'utf8')) as RunScript);
} else if (command === 'shift' && inputPath !== undefined) {
  const scenario = scenarios.find(({ id }) => id === inputPath);
  if (!scenario) {
    throw new Error(
      `No shift called ${inputPath}. Try ${scenarios.map(({ id }) => id).join(', ')}`,
    );
  }
  runAndSave(scenario.script);
} else if (command === 'replay' && inputPath !== undefined) {
  const recorded = decodeLog(readFileSync(inputPath, 'utf8'));
  const repeated = replay(recorded);
  const difference = firstDifference(recorded, repeated);
  if (difference === null) {
    console.log(`Identical: ${recorded.sampleCount} samples, ${recorded.events.length} events`);
  } else {
    console.error(
      `Different. The log is from sim ${recorded.header.simVersion}, this is ${repeated.header.simVersion}.\nFirst difference: ${difference}`,
    );
    process.exitCode = 1;
  }
} else {
  console.error(usage);
  process.exitCode = 2;
}
