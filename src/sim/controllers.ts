import type { DisplayedValues } from '../instruments/instruments.ts';
import type { ControlSettings, ControlState } from './controls.ts';
import { clamp, interpolate } from './numeric.ts';
import type { PlantConfig } from './plantConfig.ts';

export interface PiGains {
  gain: number;
  integralTimeS: number;
}

/** The readings the level controller is listening to, after the channel selectors. */
export interface SelectedReadings {
  levelFrac: number;
  steamFlowKgS: number;
  feedFlowKgS: number;
  programLevelFrac: number;
}

const levelChannels = {
  1: 'narrowRangeLevel1',
  2: 'narrowRangeLevel2',
  3: 'narrowRangeLevel3',
} as const;
const steamFlowChannels = { 1: 'steamFlow1', 2: 'steamFlow2' } as const;
const feedFlowChannels = { 1: 'feedFlow1', 2: 'feedFlow2' } as const;

export function selectedReadings(
  config: PlantConfig,
  displayed: DisplayedValues,
  settings: ControlSettings,
): SelectedReadings {
  const steamFlowKgS = displayed[steamFlowChannels[settings.steamFlowChannel]];
  return {
    levelFrac: displayed[levelChannels[settings.levelChannel]],
    steamFlowKgS,
    feedFlowKgS: displayed[feedFlowChannels[settings.feedFlowChannel]],
    programLevelFrac: interpolate(
      config.steamGenerator.levelProgramFracByLoad,
      steamFlowKgS / config.rated.steamFlowKgS,
    ),
  };
}

function median(a: number, b: number, c: number): number {
  return Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
}

interface PiController {
  /** The next output, held within its limits without winding up. */
  next(error: number): number;
  /** Follows an output set by hand, so the change back to auto has no bump. */
  track(output: number, error: number): void;
}

function createPi(
  gains: PiGains,
  high: number,
  stepS: number,
  initialOutput: number,
): PiController {
  let integral = initialOutput;
  return {
    next(error) {
      const proportional = gains.gain * error;
      const nextIntegral = integral + (proportional * stepS) / gains.integralTimeS;
      const wanted = nextIntegral + proportional;
      const output = clamp(wanted, 0, high);
      // At a limit, only take in error that pulls the output back off it.
      if (wanted === output || wanted > output !== error > 0) integral = nextIntegral;
      return output;
    },
    track(output, error) {
      integral = output - gains.gain * error;
    },
  };
}

export interface Controllers {
  /** Works out the demands for the next step. A control in manual keeps its demand. */
  step(displayed: DisplayedValues, control: ControlState): ControlState;
}

export function createControllers(
  config: PlantConfig,
  initial: ControlState,
  stepS: number,
): Controllers {
  const { levelControl, pumpControl, feedPump, rated } = config;
  const valve = createPi(levelControl, 1, stepS, initial.demands.feedValveFrac);
  const pump = createPi(
    pumpControl,
    feedPump.maxSpeedFrac,
    stepS,
    initial.demands.feedPumpSpeedFrac,
  );

  return {
    step(displayed, control) {
      const { settings } = control;
      const demands = { ...control.demands };
      const readings = selectedReadings(config, displayed, settings);

      // Three elements: level, and steam flow against feed flow to act before level moves.
      const valveError =
        levelControl.levelWeight * (readings.programLevelFrac - readings.levelFrac) +
        (readings.steamFlowKgS - readings.feedFlowKgS) / rated.steamFlowKgS;
      if (settings.feedValveMode === 'auto') demands.feedValveFrac = valve.next(valveError);
      else valve.track(demands.feedValveFrac, valveError);

      const steamPressurePa = median(
        displayed.steamPressure1,
        displayed.steamPressure2,
        displayed.steamPressure3,
      );
      const programPa = interpolate(
        feedPump.differentialPressurePaByLoad,
        readings.steamFlowKgS / rated.steamFlowKgS,
      );
      const pumpError =
        (programPa - (displayed.feedPumpDischargePressure - steamPressurePa)) /
        feedPump.shutoffHeadPa;
      if (settings.feedPumpMode === 'auto') demands.feedPumpSpeedFrac = pump.next(pumpError);
      else pump.track(demands.feedPumpSpeedFrac, pumpError);

      return { ...control, demands };
    },
  };
}
