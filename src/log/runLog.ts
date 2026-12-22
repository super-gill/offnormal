import type { SimCommand } from '../sim/controls.ts';
import type { FieldReportRecord } from '../sim/fieldOperator.ts';
import type { PlantConfig } from '../sim/plantConfig.ts';
import type { AlarmId, Trip } from '../sim/protection.ts';

export const logSchemaVersion = 1;

export interface RunHeader {
  schemaVersion: number;
  simVersion: string;
  /** What was run, such as a scenario id, and a hash of its contents. */
  scenario: { id: string; hash: string };
  seed: number;
  initialLoadFrac: number;
  stepsPerSecond: number;
  config: PlantConfig;
}

export type RunEvent =
  /** A player action, with the view they had open when they made it. */
  | { kind: 'action'; tick: number; command: SimCommand; view: string }
  /** Something the scenario did, such as starting a fault. */
  | { kind: 'scenario'; tick: number; command: SimCommand }
  | { kind: 'alarm'; tick: number; alarm: AlarmId; active: boolean }
  | ({ kind: 'fieldReport' } & FieldReportRecord)
  | { kind: 'trip'; tick: number; trip: Trip };

/** The full record of a run. Sample i is the state at tick i. */
export interface RunLog {
  header: RunHeader;
  events: RunEvent[];
  sampleCount: number;
  samples: Record<string, Float32Array<ArrayBuffer>>;
}

/** FNV-1a. Tells two scenario versions apart; it is not a security hash. */
export function hashText(text: string): string {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(text)) {
    hash = Math.imul(hash ^ byte, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
