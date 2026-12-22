import {
  type FeedValveState,
  feedTrainForFlow,
  pumpDischargePressurePa,
  solveFeedFlowKgS,
  stepFeedValve,
} from './components/feedTrain.ts';
import {
  type SteamGeneratorState,
  liquidVolumeAtLevelM3,
  narrowRangeDpPa,
  narrowRangeLevelFrac,
  settledVoidFrac,
  solveContents,
  steamGeneratorDerivatives,
  wideRangeLevelFrac,
} from './components/steamGenerator.ts';
import {
  type RatedCoefficients,
  primaryHeatW,
  turbineSteamFlowKgS,
} from './components/steamLine.ts';
import { bisectRising, interpolate, moveTowards } from './numeric.ts';
import type { PlantConfig } from './plantConfig.ts';
import {
  liquidInternalEnergyJKg,
  maxPressurePa,
  minPressurePa,
  saturationAt,
  steamInternalEnergyJKg,
} from './steamTables.ts';

export const maxLoadFrac = 1.1;

export interface PlantDemands {
  turbineLoadFrac: number;
  feedValveFrac: number;
  feedPumpSpeedFrac: number;
}

export interface PlantState {
  steamGenerator: SteamGeneratorState;
  primaryTempK: number;
  turbineValveFrac: number;
  feedPumpSpeedFrac: number;
  feedValve: FeedValveState;
}

/** True values, before any instrument. Flows and heat are the ones the next step will apply. */
export interface PlantSnapshot {
  steamPressurePa: number;
  narrowRangeLevelFrac: number;
  /** Pressure difference between the narrow-range taps, which is what the level channels sense. */
  narrowRangeDpPa: number;
  wideRangeLevelFrac: number;
  riserVoidFrac: number;
  liquidMassKg: number;
  steamMassKg: number;
  massKg: number;
  energyJ: number;
  primaryTempK: number;
  heatW: number;
  steamFlowKgS: number;
  steamEnthalpyJKg: number;
  feedFlowKgS: number;
  feedEnthalpyJKg: number;
  feedPumpDischargePressurePa: number;
  feedPumpSpeedFrac: number;
  feedValveFrac: number;
  turbineValveFrac: number;
}

function evaluate(config: PlantConfig, rated: RatedCoefficients, state: PlantState) {
  const contents = solveContents(config.steamGenerator, state.steamGenerator);
  const { pressurePa, saturation } = contents;
  const feedFlowKgS = solveFeedFlowKgS(
    config,
    state.feedPumpSpeedFrac,
    state.feedValve.positionFrac,
    pressurePa,
  );
  const flows = {
    heatW: primaryHeatW(rated, state.primaryTempK, saturation.tempK),
    feedFlowKgS,
    feedEnthalpyJKg: interpolate(config.feedLine.enthalpyJKgByLoad, state.turbineValveFrac),
    steamFlowKgS: turbineSteamFlowKgS(rated, state.turbineValveFrac, pressurePa),
    steamEnthalpyJKg: saturation.steamEnthalpyJKg,
  };
  return { contents, flows };
}

export function plantSnapshot(
  config: PlantConfig,
  rated: RatedCoefficients,
  state: PlantState,
): PlantSnapshot {
  const { contents, flows } = evaluate(config, rated, state);
  const { massKg, energyJ, riserVoidFrac } = state.steamGenerator;
  const levelFrac = narrowRangeLevelFrac(config.steamGenerator, contents, riserVoidFrac);
  return {
    steamPressurePa: contents.pressurePa,
    narrowRangeLevelFrac: levelFrac,
    narrowRangeDpPa: narrowRangeDpPa(config.steamGenerator, contents, levelFrac),
    wideRangeLevelFrac: wideRangeLevelFrac(config.steamGenerator, levelFrac),
    riserVoidFrac,
    liquidMassKg: contents.liquidMassKg,
    steamMassKg: contents.steamMassKg,
    massKg,
    energyJ,
    primaryTempK: state.primaryTempK,
    ...flows,
    feedPumpDischargePressurePa: pumpDischargePressurePa(
      config.feedPump,
      state.feedPumpSpeedFrac,
      flows.feedFlowKgS,
    ),
    feedPumpSpeedFrac: state.feedPumpSpeedFrac,
    feedValveFrac: state.feedValve.positionFrac,
    turbineValveFrac: state.turbineValveFrac,
  };
}

/** Advances the whole plant by one explicit Euler step. */
export function stepPlant(
  config: PlantConfig,
  rated: RatedCoefficients,
  state: PlantState,
  demands: PlantDemands,
  stepS: number,
): PlantState {
  const { contents, flows } = evaluate(config, rated, state);
  const vessel = state.steamGenerator;
  const rates = steamGeneratorDerivatives(config.steamGenerator, vessel, contents, flows);
  const programTempK = interpolate(config.primary.tempKByLoad, state.turbineValveFrac);
  return {
    steamGenerator: {
      massKg: vessel.massKg + rates.massKg * stepS,
      energyJ: vessel.energyJ + rates.energyJ * stepS,
      riserVoidFrac: vessel.riserVoidFrac + rates.riserVoidFrac * stepS,
    },
    primaryTempK:
      state.primaryTempK + ((programTempK - state.primaryTempK) / config.primary.tempLagS) * stepS,
    turbineValveFrac: moveTowards(
      state.turbineValveFrac,
      demands.turbineLoadFrac,
      config.turbine.valveRatePerS * stepS,
    ),
    feedPumpSpeedFrac:
      state.feedPumpSpeedFrac +
      ((demands.feedPumpSpeedFrac - state.feedPumpSpeedFrac) / config.feedPump.speedLagS) * stepS,
    feedValve: stepFeedValve(config.feedValve, state.feedValve, demands.feedValveFrac, stepS),
  };
}

/** The balanced plant at a constant load, with level on program and demands matching positions. */
export function steadyPlant(
  config: PlantConfig,
  rated: RatedCoefficients,
  loadFrac: number,
): { state: PlantState; demands: PlantDemands } {
  if (!(loadFrac > 0 && loadFrac <= maxLoadFrac)) {
    throw new RangeError(`Load must be above 0 and at most ${maxLoadFrac}, got ${loadFrac}`);
  }
  const feedEnthalpyJKg = interpolate(config.feedLine.enthalpyJKgByLoad, loadFrac);
  const primaryTempK = interpolate(config.primary.tempKByLoad, loadFrac);
  const heatShortfallW = (pressurePa: number): number => {
    const p = saturationAt(pressurePa);
    const steamFlowKgS = turbineSteamFlowKgS(rated, loadFrac, pressurePa);
    return (
      steamFlowKgS * (p.steamEnthalpyJKg - feedEnthalpyJKg) -
      primaryHeatW(rated, primaryTempK, p.tempK)
    );
  };
  if (heatShortfallW(minPressurePa) > 0 || heatShortfallW(maxPressurePa) < 0) {
    throw new RangeError(`No steady steam pressure inside the steam table at load ${loadFrac}`);
  }
  const pressurePa = bisectRising(heatShortfallW, minPressurePa, maxPressurePa);
  const saturation = saturationAt(pressurePa);
  const flowKgS = turbineSteamFlowKgS(rated, loadFrac, pressurePa);

  const sg = config.steamGenerator;
  const riserVoidFrac = settledVoidFrac(sg, flowKgS, saturation);
  const levelFrac = interpolate(sg.levelProgramFracByLoad, loadFrac);
  const liquidVolumeM3 = liquidVolumeAtLevelM3(sg, levelFrac, riserVoidFrac);
  const liquidMassKg = liquidVolumeM3 * saturation.liquidDensityKgM3;
  const steamMassKg = (sg.volumeM3 - liquidVolumeM3) * saturation.steamDensityKgM3;

  const { speedFrac, valveFrac } = feedTrainForFlow(
    config,
    flowKgS,
    pressurePa,
    interpolate(config.feedPump.differentialPressurePaByLoad, loadFrac),
  );
  return {
    state: {
      steamGenerator: {
        massKg: liquidMassKg + steamMassKg,
        energyJ:
          liquidMassKg * liquidInternalEnergyJKg(saturation, pressurePa) +
          steamMassKg * steamInternalEnergyJKg(saturation, pressurePa),
        riserVoidFrac,
      },
      primaryTempK,
      turbineValveFrac: loadFrac,
      feedPumpSpeedFrac: speedFrac,
      feedValve: { positionFrac: valveFrac, breakawayFrac: 0, moving: false },
    },
    demands: {
      turbineLoadFrac: loadFrac,
      feedValveFrac: valveFrac,
      feedPumpSpeedFrac: speedFrac,
    },
  };
}
