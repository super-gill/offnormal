import { describe, expect, it } from 'vitest';
import {
  liquidInternalEnergyJKg,
  maxPressurePa,
  minPressurePa,
  saturationAt,
  solveSaturatedMixture,
  steamInternalEnergyJKg,
} from '../src/sim/steamTables.ts';

describe('steam tables', () => {
  it('matches published saturation values at 7 MPa', () => {
    const p = saturationAt(7e6);
    expect(p.tempK).toBeCloseTo(558.98, 1);
    expect(1 / p.liquidDensityKgM3).toBeCloseTo(0.0013519, 6);
    expect(1 / p.steamDensityKgM3).toBeCloseTo(0.02738, 4);
    expect(p.liquidEnthalpyJKg / 1000).toBeCloseTo(1267.4, 0);
    expect(p.steamEnthalpyJKg / 1000).toBeCloseTo(2772.6, 0);
  });

  it('covers both ends of the range and refuses anything outside it', () => {
    expect(() => saturationAt(minPressurePa)).not.toThrow();
    expect(() => saturationAt(maxPressurePa)).not.toThrow();
    expect(() => saturationAt(minPressurePa - 1)).toThrow(RangeError);
    expect(() => saturationAt(maxPressurePa + 1)).toThrow(RangeError);
    expect(() => saturationAt(NaN)).toThrow(RangeError);
  });

  it('recovers a known mixture from its mass and energy', () => {
    const pressurePa = 6.43e6;
    const p = saturationAt(pressurePa);
    const liquidMassKg = 45_000;
    const steamMassKg = 3_500;
    const energyJ =
      liquidMassKg * liquidInternalEnergyJKg(p, pressurePa) +
      steamMassKg * steamInternalEnergyJKg(p, pressurePa);
    const volumeM3 = liquidMassKg / p.liquidDensityKgM3 + steamMassKg / p.steamDensityKgM3;

    const mixture = solveSaturatedMixture(liquidMassKg + steamMassKg, energyJ, volumeM3);

    expect(mixture.pressurePa).toBeCloseTo(pressurePa, 2);
    expect(mixture.liquidMassKg).toBeCloseTo(liquidMassKg, 3);
    expect(mixture.steamMassKg).toBeCloseTo(steamMassKg, 3);
  });
});
