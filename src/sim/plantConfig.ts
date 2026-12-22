import { type Curve, interpolate } from './numeric.ts';
import { maxPressurePa, minPressurePa } from './steamTables.ts';

/** Every plant number the sim uses. Fractions run from 0 to 1, where 1 is rated load or full travel. */
export interface PlantConfig {
  /** The full-load point that the heat transfer and turbine valve coefficients are derived from. */
  rated: {
    steamPressurePa: number;
    steamFlowKgS: number;
  };
  primary: {
    /** Programmed coolant average temperature. */
    tempKByLoad: Curve;
    /** How slowly the coolant follows its program after a load change. */
    tempLagS: number;
  };
  steamGenerator: {
    volumeM3: number;
    riserVolumeM3: number;
    riserFlowAreaM2: number;
    /** Water circulating through the riser, taken as constant. */
    circulationKgS: number;
    voidLagS: number;
    /** Drift-flux constants: how much faster steam moves than the water around it. */
    driftDistributionCoefficient: number;
    driftVelocityMS: number;
    downcomerAreaM2: number;
    /** Downcomer water volume below the narrow-range lower tap. */
    downcomerVolumeBelowTapM3: number;
    narrowRangeSpanM: number;
    levelProgramFracByLoad: Curve;
  };
  turbine: {
    valveRatePerS: number;
  };
  feedPump: {
    suctionPressurePa: number;
    shutoffHeadPa: number;
    /** Head lost per (kg/s) squared. */
    headLossPaPerKgS2: number;
    speedLagS: number;
    maxSpeedFrac: number;
    /** Pump discharge pressure minus steam pressure, against load. */
    differentialPressurePaByLoad: Curve;
  };
  feedValve: {
    ratePerS: number;
    /** Pressure loss per (kg/s) squared with the valve fully open. */
    fullOpenLossPaPerKgS2: number;
  };
  feedLine: {
    lossPaPerKgS2: number;
    enthalpyJKgByLoad: Curve;
  };
}

function* numericLeaves(value: unknown, path: string): Generator<[string, unknown]> {
  if (typeof value === 'object' && value !== null) {
    for (const [key, child] of Object.entries(value)) {
      yield* numericLeaves(child, path === '' ? key : `${path}.${key}`);
    }
  } else {
    yield [path, value];
  }
}

function requireThat(condition: boolean, message: string): void {
  if (!condition) throw new RangeError(`Plant configuration: ${message}`);
}

/** Throws a RangeError naming the first value that cannot describe a working plant. */
export function validatePlantConfig(config: PlantConfig): void {
  for (const [path, value] of numericLeaves(config, '')) {
    requireThat(typeof value === 'number' && Number.isFinite(value), `${path} must be a number`);
  }
  const { rated, primary, steamGenerator, turbine, feedPump, feedValve, feedLine } = config;
  for (const [name, group] of Object.entries({
    rated,
    primary,
    steamGenerator,
    turbine,
    feedPump,
    feedValve,
    feedLine,
  })) {
    for (const [key, value] of Object.entries(group)) {
      if (typeof value === 'number') requireThat(value > 0, `${name}.${key} must be above zero`);
    }
  }
  const curves: Record<string, Curve> = {
    tempKByLoad: primary.tempKByLoad,
    levelProgramFracByLoad: steamGenerator.levelProgramFracByLoad,
    differentialPressurePaByLoad: feedPump.differentialPressurePaByLoad,
    enthalpyJKgByLoad: feedLine.enthalpyJKgByLoad,
  };
  for (const [name, curve] of Object.entries(curves)) {
    requireThat(curve.length > 0, `${name} needs at least one point`);
    let previousX = -Infinity;
    for (const [x] of curve) {
      requireThat(x > previousX, `${name} must be in rising order of load`);
      previousX = x;
    }
  }
  requireThat(
    rated.steamPressurePa > minPressurePa && rated.steamPressurePa < maxPressurePa,
    'rated.steamPressurePa must be inside the steam table',
  );
  requireThat(
    steamGenerator.riserVolumeM3 + steamGenerator.downcomerVolumeBelowTapM3 <
      steamGenerator.volumeM3,
    'the riser and downcomer must fit inside steamGenerator.volumeM3',
  );
  requireThat(
    steamGenerator.levelProgramFracByLoad.every(([, level]) => level >= 0 && level <= 1),
    'levelProgramFracByLoad must stay between 0 and 1',
  );
  requireThat(
    feedPump.suctionPressurePa + feedPump.shutoffHeadPa >
      rated.steamPressurePa + interpolate(feedPump.differentialPressurePaByLoad, 1),
    'the feed pump cannot reach rated discharge pressure',
  );
}
