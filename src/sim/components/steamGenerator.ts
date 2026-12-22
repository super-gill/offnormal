import type { PlantConfig } from '../plantConfig.ts';
import {
  type SaturatedMixture,
  type SaturationProperties,
  solveSaturatedMixture,
} from '../steamTables.ts';

type SteamGeneratorConfig = PlantConfig['steamGenerator'];

/**
 * Total mass and energy are the integrated states, so both are conserved exactly.
 * Pressure and the liquid and steam masses follow from them.
 */
export interface SteamGeneratorState {
  massKg: number;
  energyJ: number;
  /** Steam share of the riser volume. */
  riserVoidFrac: number;
}

export interface SteamGeneratorFlows {
  heatW: number;
  feedFlowKgS: number;
  feedEnthalpyJKg: number;
  steamFlowKgS: number;
  steamEnthalpyJKg: number;
}

const evaporationProbeS = 0.1;

export function solveContents(
  config: SteamGeneratorConfig,
  state: SteamGeneratorState,
): SaturatedMixture {
  return solveSaturatedMixture(state.massKg, state.energyJ, config.volumeM3);
}

/**
 * Riser void the boiling rate would settle at, from a drift-flux balance.
 * Boiling builds up evenly along the riser, so the average steam flow is half the exit flow.
 */
export function settledVoidFrac(
  config: SteamGeneratorConfig,
  evaporationKgS: number,
  saturation: SaturationProperties,
): number {
  const averageSteamKgS = Math.max(evaporationKgS, 0) / 2;
  const steamVelocityMS = averageSteamKgS / (saturation.steamDensityKgM3 * config.riserFlowAreaM2);
  const waterVelocityMS =
    config.circulationKgS / (saturation.liquidDensityKgM3 * config.riserFlowAreaM2);
  return (
    steamVelocityMS /
    (config.driftDistributionCoefficient * (steamVelocityMS + waterVelocityMS) +
      config.driftVelocityMS)
  );
}

/** Rates of change per second. */
export function steamGeneratorDerivatives(
  config: SteamGeneratorConfig,
  state: SteamGeneratorState,
  contents: SaturatedMixture,
  flows: SteamGeneratorFlows,
): SteamGeneratorState {
  const massKg = flows.feedFlowKgS - flows.steamFlowKgS;
  const energyJ =
    flows.heatW +
    flows.feedFlowKgS * flows.feedEnthalpyJKg -
    flows.steamFlowKgS * flows.steamEnthalpyJKg;

  // Evaporation covers boiling, flashing as pressure falls, and condensing on cold feed.
  const ahead = solveSaturatedMixture(
    state.massKg + massKg * evaporationProbeS,
    state.energyJ + energyJ * evaporationProbeS,
    config.volumeM3,
  );
  const evaporationKgS =
    flows.steamFlowKgS + (ahead.steamMassKg - contents.steamMassKg) / evaporationProbeS;

  const targetVoidFrac = settledVoidFrac(config, evaporationKgS, contents.saturation);
  return {
    massKg,
    energyJ,
    riserVoidFrac: (targetVoidFrac - state.riserVoidFrac) / config.voidLagS,
  };
}

/**
 * Narrow-range level as a fraction of span, not clamped to the tap range.
 * Riser voids push water out into the downcomer, which is what makes level swell and shrink.
 */
export function narrowRangeLevelFrac(
  config: SteamGeneratorConfig,
  contents: SaturatedMixture,
  riserVoidFrac: number,
): number {
  const liquidVolumeM3 = contents.liquidMassKg / contents.saturation.liquidDensityKgM3;
  const downcomerVolumeM3 = liquidVolumeM3 - config.riserVolumeM3 * (1 - riserVoidFrac);
  return (
    (downcomerVolumeM3 - config.downcomerVolumeBelowTapM3) /
    (config.downcomerAreaM2 * config.narrowRangeSpanM)
  );
}

const gravityMS2 = 9.81;

export function narrowRangeDpPa(
  config: SteamGeneratorConfig,
  { saturation }: SaturatedMixture,
  levelFrac: number,
): number {
  const densityDifferenceKgM3 = saturation.liquidDensityKgM3 - saturation.steamDensityKgM3;
  return densityDifferenceKgM3 * gravityMS2 * config.narrowRangeSpanM * levelFrac;
}

/** Level over the whole downcomer, which is narrower below the narrow-range lower tap. */
export function wideRangeLevelFrac(config: SteamGeneratorConfig, levelFrac: number): number {
  const lowerHeightM = config.wideRangeBelowNarrowM;
  const lowerAreaM2 = config.downcomerVolumeBelowTapM3 / lowerHeightM;
  const aboveTapM = levelFrac * config.narrowRangeSpanM;
  const heightM =
    aboveTapM >= 0
      ? lowerHeightM + aboveTapM
      : lowerHeightM + (aboveTapM * config.downcomerAreaM2) / lowerAreaM2;
  return heightM / (lowerHeightM + config.narrowRangeSpanM);
}

/** Water volume that puts the narrow-range level at the given fraction of span. */
export function liquidVolumeAtLevelM3(
  config: SteamGeneratorConfig,
  levelFrac: number,
  riserVoidFrac: number,
): number {
  return (
    config.riserVolumeM3 * (1 - riserVoidFrac) +
    config.downcomerVolumeBelowTapM3 +
    levelFrac * config.downcomerAreaM2 * config.narrowRangeSpanM
  );
}
