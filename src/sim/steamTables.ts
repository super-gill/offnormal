import { steamTableMinPressurePa, steamTableRows, steamTableStepPa } from './data/steamTable.ts';
import { bisectRising } from './numeric.ts';

export interface SaturationProperties {
  tempK: number;
  liquidDensityKgM3: number;
  steamDensityKgM3: number;
  liquidEnthalpyJKg: number;
  steamEnthalpyJKg: number;
}

export interface SaturatedMixture {
  pressurePa: number;
  liquidMassKg: number;
  steamMassKg: number;
  saturation: SaturationProperties;
}

export const minPressurePa = steamTableMinPressurePa;
export const maxPressurePa =
  steamTableMinPressurePa + (steamTableRows.length - 1) * steamTableStepPa;

/** Water and steam properties at saturation, interpolated from the IAPWS-IF97 table. */
export function saturationAt(pressurePa: number): SaturationProperties {
  if (!(pressurePa >= minPressurePa && pressurePa <= maxPressurePa)) {
    throw new RangeError(
      `Pressure ${pressurePa} Pa is outside the steam table (${minPressurePa} to ${maxPressurePa} Pa)`,
    );
  }
  const position = (pressurePa - minPressurePa) / steamTableStepPa;
  const index = Math.min(Math.floor(position), steamTableRows.length - 2);
  const lower = steamTableRows[index];
  const upper = steamTableRows[index + 1];
  if (lower === undefined || upper === undefined) throw new RangeError('Steam table is incomplete');
  const weight = position - index;
  return {
    tempK: lower[0] + weight * (upper[0] - lower[0]),
    liquidDensityKgM3: lower[1] + weight * (upper[1] - lower[1]),
    steamDensityKgM3: lower[2] + weight * (upper[2] - lower[2]),
    liquidEnthalpyJKg: lower[3] + weight * (upper[3] - lower[3]),
    steamEnthalpyJKg: lower[4] + weight * (upper[4] - lower[4]),
  };
}

export function liquidInternalEnergyJKg(p: SaturationProperties, pressurePa: number): number {
  return p.liquidEnthalpyJKg - pressurePa / p.liquidDensityKgM3;
}

export function steamInternalEnergyJKg(p: SaturationProperties, pressurePa: number): number {
  return p.steamEnthalpyJKg - pressurePa / p.steamDensityKgM3;
}

function steamQuality(p: SaturationProperties, volumePerMassM3Kg: number): number {
  const liquidVolume = 1 / p.liquidDensityKgM3;
  const steamVolume = 1 / p.steamDensityKgM3;
  return (volumePerMassM3Kg - liquidVolume) / (steamVolume - liquidVolume);
}

/** Pressure and phase split of saturated water and steam filling a fixed volume. */
export function solveSaturatedMixture(
  massKg: number,
  energyJ: number,
  volumeM3: number,
): SaturatedMixture {
  const volumePerMass = volumeM3 / massKg;
  const energyPerMass = energyJ / massKg;
  const energyExcess = (pressurePa: number): number => {
    const p = saturationAt(pressurePa);
    const quality = steamQuality(p, volumePerMass);
    const liquidEnergy = liquidInternalEnergyJKg(p, pressurePa);
    const steamEnergy = steamInternalEnergyJKg(p, pressurePa);
    return liquidEnergy + quality * (steamEnergy - liquidEnergy) - energyPerMass;
  };
  // Written so that NaN also fails.
  if (!(energyExcess(minPressurePa) <= 0 && energyExcess(maxPressurePa) >= 0)) {
    throw new RangeError(
      `No saturated state between ${minPressurePa} and ${maxPressurePa} Pa for ${massKg} kg and ${energyJ} J in ${volumeM3} m3`,
    );
  }
  const pressurePa = bisectRising(energyExcess, minPressurePa, maxPressurePa);
  const saturation = saturationAt(pressurePa);
  const quality = steamQuality(saturation, volumePerMass);
  if (quality < 0 || quality > 1) {
    throw new RangeError(`The vessel is no longer a steam and water mixture (quality ${quality})`);
  }
  return {
    pressurePa,
    liquidMassKg: massKg * (1 - quality),
    steamMassKg: massKg * quality,
    saturation,
  };
}
