import { deriveRatedCoefficients } from './components/steamLine.ts';
import { clamp } from './numeric.ts';
import {
  type PlantDemands,
  type PlantSnapshot,
  maxLoadFrac,
  plantSnapshot,
  steadyPlant,
  stepPlant,
} from './plant.ts';
import { type PlantConfig, validatePlantConfig } from './plantConfig.ts';
import { type Rng, createRng } from './rng.ts';

export const stepsPerSecond = 10;
export const stepS = 1 / stepsPerSecond;

export type SimCommand =
  | { kind: 'setTurbineLoad'; loadFrac: number }
  | { kind: 'setFeedValve'; demandFrac: number }
  | { kind: 'setFeedPumpSpeed'; speedFrac: number }
  | { kind: 'injectFeedValveStiction'; breakawayFrac: number };

export interface AppliedCommand {
  tick: number;
  command: SimCommand;
}

export interface SimSnapshot {
  tick: number;
  timeS: number;
  plant: PlantSnapshot;
  /** What the plant has been told to do, including commands still queued. */
  demands: PlantDemands;
}

export interface SimOptions {
  config: PlantConfig;
  seed: number;
  initialLoadFrac: number;
}

export interface Simulation {
  /** The only source of randomness in a run. */
  readonly rng: Rng;
  /** Every command so far, stamped with the tick it took effect on. */
  readonly appliedCommands: readonly AppliedCommand[];
  /** Queues a command for the start of the next step. */
  send(command: SimCommand): void;
  step(): void;
  snapshot(): SimSnapshot;
}

function commandValue(command: SimCommand): number {
  switch (command.kind) {
    case 'setTurbineLoad':
      return command.loadFrac;
    case 'setFeedValve':
      return command.demandFrac;
    case 'setFeedPumpSpeed':
      return command.speedFrac;
    case 'injectFeedValveStiction':
      return command.breakawayFrac;
  }
}

export function createSimulation({ config, seed, initialLoadFrac }: SimOptions): Simulation {
  validatePlantConfig(config);
  const plantConfig = structuredClone(config);
  const rated = deriveRatedCoefficients(plantConfig);
  const initial = steadyPlant(plantConfig, rated, initialLoadFrac);
  let state = initial.state;
  let demands: PlantDemands = initial.demands;
  let tick = 0;
  let queue: SimCommand[] = [];
  const appliedCommands: AppliedCommand[] = [];

  const withCommand = (current: PlantDemands, command: SimCommand): PlantDemands => {
    switch (command.kind) {
      case 'setTurbineLoad':
        return { ...current, turbineLoadFrac: clamp(command.loadFrac, 0, maxLoadFrac) };
      case 'setFeedValve':
        return { ...current, feedValveFrac: clamp(command.demandFrac, 0, 1) };
      case 'setFeedPumpSpeed':
        return {
          ...current,
          feedPumpSpeedFrac: clamp(command.speedFrac, 0, plantConfig.feedPump.maxSpeedFrac),
        };
      case 'injectFeedValveStiction':
        return current;
    }
  };

  const apply = (command: SimCommand): void => {
    demands = withCommand(demands, command);
    if (command.kind === 'injectFeedValveStiction') {
      const breakawayFrac = clamp(command.breakawayFrac, 0, 1);
      state = { ...state, feedValve: { ...state.feedValve, breakawayFrac } };
    }
    appliedCommands.push({ tick, command });
  };

  return {
    rng: createRng(seed),
    appliedCommands,
    send(command) {
      if (!Number.isFinite(commandValue(command))) {
        throw new RangeError(`${command.kind} needs a finite value`);
      }
      queue.push({ ...command });
    },
    step() {
      const commands = queue;
      queue = [];
      commands.forEach(apply);
      state = stepPlant(plantConfig, rated, state, demands, stepS);
      tick += 1;
    },
    snapshot() {
      return {
        tick,
        timeS: tick / stepsPerSecond,
        plant: plantSnapshot(plantConfig, rated, state),
        demands: queue.reduce(withCommand, demands),
      };
    },
  };
}
