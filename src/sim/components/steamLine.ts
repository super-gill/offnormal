import { interpolate } from '../numeric.ts';
import type { PlantConfig } from '../plantConfig.ts';
import { saturationAt } from '../steamTables.ts';

/** Coefficients fixed by the rated full-load point. */
export interface RatedCoefficients {
  heatTransferWPerK: number;
  turbineFlowKgSPerPa: number;
}

export function deriveRatedCoefficients(config: PlantConfig): RatedCoefficients {
  const { steamPressurePa, steamFlowKgS } = config.rated;
  const saturation = saturationAt(steamPressurePa);
  const heatW =
    steamFlowKgS *
    (saturation.steamEnthalpyJKg - interpolate(config.feedLine.enthalpyJKgByLoad, 1));
  const temperatureDropK = interpolate(config.primary.tempKByLoad, 1) - saturation.tempK;
  if (temperatureDropK <= 0) {
    throw new RangeError('Plant configuration: the primary must be hotter than rated steam');
  }
  return {
    heatTransferWPerK: heatW / temperatureDropK,
    turbineFlowKgSPerPa: steamFlowKgS / steamPressurePa,
  };
}

/** Heat from the primary into the steam generator. */
export function primaryHeatW(
  rated: RatedCoefficients,
  primaryTempK: number,
  steamTempK: number,
): number {
  return rated.heatTransferWPerK * (primaryTempK - steamTempK);
}

/** Choked flow through the turbine valve. */
export function turbineSteamFlowKgS(
  rated: RatedCoefficients,
  turbineValveFrac: number,
  steamPressurePa: number,
): number {
  return rated.turbineFlowKgSPerPa * turbineValveFrac * steamPressurePa;
}
