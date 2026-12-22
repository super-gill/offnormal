import { describe, expect, it } from 'vitest';
import { deriveRatedCoefficients } from '../src/sim/components/steamLine.ts';
import { referencePlant } from '../src/sim/data/referencePlant.ts';
import { type PlantSnapshot, steadyPlant } from '../src/sim/plant.ts';
import { type Simulation, createSimulation, stepS, stepsPerSecond } from '../src/sim/simulation.ts';
import {
  liquidInternalEnergyJKg,
  saturationAt,
  steamInternalEnergyJKg,
} from '../src/sim/steamTables.ts';

const hourS = 3600;

/** A plant with both controllers in manual, so only the physics is under test. */
function simAt(initialLoadFrac: number): Simulation {
  const sim = createSimulation({ config: referencePlant, seed: 1, initialLoadFrac });
  sim.send({ kind: 'setFeedValveMode', mode: 'manual' });
  sim.send({ kind: 'setFeedPumpMode', mode: 'manual' });
  return sim;
}

function run(sim: Simulation, seconds: number, onStep?: (before: PlantSnapshot) => void): void {
  for (let i = 0; i < Math.round(seconds * stepsPerSecond); i++) {
    if (onStep) onStep(sim.snapshot().plant);
    sim.step();
  }
}

/** Moves load, valve and pump together to the balanced settings for a new load. */
function sendBalancedLoad(sim: Simulation, loadFrac: number): void {
  const { demands } = steadyPlant(
    referencePlant,
    deriveRatedCoefficients(referencePlant),
    loadFrac,
  );
  sim.send({ kind: 'setTurbineLoad', loadFrac });
  sim.send({ kind: 'setFeedValve', demandFrac: demands.feedValveFrac });
  sim.send({ kind: 'setFeedPumpSpeed', speedFrac: demands.feedPumpSpeedFrac });
}

describe('steady state', () => {
  it.each([1, 0.5])('holds for an hour at load %f with nobody touching it', (loadFrac) => {
    const sim = simAt(loadFrac);
    const start = sim.snapshot().plant;
    run(sim, hourS);
    const end = sim.snapshot().plant;
    expect(end.narrowRangeLevelFrac).toBeCloseTo(start.narrowRangeLevelFrac, 5);
    expect(end.steamPressurePa / start.steamPressurePa).toBeCloseTo(1, 6);
    expect(end.massKg / start.massKg).toBeCloseTo(1, 6);
  });

  it('sits on the rated point and the level program at full load', () => {
    const { plant } = simAt(1).snapshot();
    expect(plant.steamPressurePa).toBeCloseTo(referencePlant.rated.steamPressurePa, 1);
    expect(plant.steamFlowKgS).toBeCloseTo(referencePlant.rated.steamFlowKgS, 6);
    expect(plant.feedFlowKgS).toBeCloseTo(plant.steamFlowKgS, 6);
    expect(plant.narrowRangeLevelFrac).toBeCloseTo(0.44, 9);
  });
});

describe('mass and energy balance', () => {
  it('closes within 0.1% over an hour of load changes', () => {
    const sim = simAt(1);
    const start = sim.snapshot().plant;
    let netMassKg = 0;
    let netEnergyJ = 0;
    let lowestPressurePa = Infinity;
    let highestPressurePa = 0;
    const account = (p: PlantSnapshot): void => {
      netMassKg += (p.feedFlowKgS - p.steamFlowKgS) * stepS;
      netEnergyJ +=
        (p.heatW + p.feedFlowKgS * p.feedEnthalpyJKg - p.steamFlowKgS * p.steamEnthalpyJKg) * stepS;
      lowestPressurePa = Math.min(lowestPressurePa, p.steamPressurePa);
      highestPressurePa = Math.max(highestPressurePa, p.steamPressurePa);
    };
    for (const loadFrac of [0.8, 1, 0.9, 1]) {
      sendBalancedLoad(sim, loadFrac);
      run(sim, hourS / 4, account);
    }
    const end = sim.snapshot().plant;

    // Rebuilt from pressure and phase masses, so the check does not lean on the integrated states.
    const p = saturationAt(end.steamPressurePa);
    const contentsMassKg = end.liquidMassKg + end.steamMassKg;
    const contentsEnergyJ =
      end.liquidMassKg * liquidInternalEnergyJKg(p, end.steamPressurePa) +
      end.steamMassKg * steamInternalEnergyJKg(p, end.steamPressurePa);
    const contentsVolumeM3 =
      end.liquidMassKg / p.liquidDensityKgM3 + end.steamMassKg / p.steamDensityKgM3;

    expect(highestPressurePa - lowestPressurePa).toBeGreaterThan(5e4);
    expect(Math.abs(contentsMassKg - start.massKg - netMassKg) / start.massKg).toBeLessThan(1e-3);
    expect(Math.abs(contentsEnergyJ - start.energyJ - netEnergyJ) / start.energyJ).toBeLessThan(
      1e-3,
    );
    expect(contentsVolumeM3 / referencePlant.steamGenerator.volumeM3).toBeCloseTo(1, 6);
  });
});

describe('shrink and swell', () => {
  it('swells on a load increase while water is being lost, then falls', () => {
    const sim = simAt(0.9);
    const start = sim.snapshot().plant;
    sim.send({ kind: 'setTurbineLoad', loadFrac: 1 });
    run(sim, 10);
    const swollen = sim.snapshot().plant;
    expect(swollen.narrowRangeLevelFrac).toBeGreaterThan(start.narrowRangeLevelFrac + 0.01);
    expect(swollen.massKg).toBeLessThan(start.massKg);
    expect(swollen.steamPressurePa).toBeLessThan(start.steamPressurePa);
    run(sim, 110);
    expect(sim.snapshot().plant.narrowRangeLevelFrac).toBeLessThan(start.narrowRangeLevelFrac);
  });

  it('shrinks on a load decrease while water is being gained, then rises', () => {
    const sim = simAt(1);
    const start = sim.snapshot().plant;
    sim.send({ kind: 'setTurbineLoad', loadFrac: 0.9 });
    run(sim, 10);
    const shrunk = sim.snapshot().plant;
    expect(shrunk.narrowRangeLevelFrac).toBeLessThan(start.narrowRangeLevelFrac - 0.01);
    expect(shrunk.massKg).toBeGreaterThan(start.massKg);
    expect(shrunk.steamPressurePa).toBeGreaterThan(start.steamPressurePa);
    run(sim, 110);
    expect(sim.snapshot().plant.narrowRangeLevelFrac).toBeGreaterThan(start.narrowRangeLevelFrac);
  });
});
