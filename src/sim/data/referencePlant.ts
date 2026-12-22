import type { PlantConfig } from '../plantConfig.ts';

/**
 * One steam generator of a generic Westinghouse four-loop plant.
 *
 * Sourced: rated steam flow (3.5 million lbm/h) from the NRC Westinghouse Technology Manual
 * section 3.2 (ML023040145); the level program from section 11.1 (ML023040213).
 * Everything else is a provisional estimate chosen to give realistic size and response.
 */
export const referencePlant: PlantConfig = {
  rated: {
    steamPressurePa: 6.9e6,
    steamFlowKgS: 441,
  },
  primary: {
    tempKByLoad: [
      [0, 564.8],
      [1, 582.3],
    ],
    tempLagS: 40,
  },
  steamGenerator: {
    volumeM3: 166,
    riserVolumeM3: 65,
    riserFlowAreaM2: 6,
    circulationKgS: 1100,
    voidLagS: 5,
    driftDistributionCoefficient: 1.13,
    driftVelocityMS: 0.3,
    downcomerAreaM2: 9,
    downcomerVolumeBelowTapM3: 18.5,
    narrowRangeSpanM: 3.66,
    levelProgramFracByLoad: [
      [0, 0.33],
      [0.2, 0.44],
    ],
  },
  turbine: {
    valveRatePerS: 0.1,
  },
  feedPump: {
    suctionPressurePa: 2.5e6,
    shutoffHeadPa: 7.2e6,
    headLossPaPerKgS2: 8.2,
    speedLagS: 5,
    maxSpeedFrac: 1.1,
    differentialPressurePaByLoad: [
      [0, 0.35e6],
      [1, 1.2e6],
    ],
  },
  feedValve: {
    ratePerS: 0.1,
    fullOpenLossPaPerKgS2: 2.31,
  },
  feedLine: {
    lossPaPerKgS2: 2.06,
    enthalpyJKgByLoad: [
      [0, 420e3],
      [0.5, 790e3],
      [1, 957e3],
    ],
  },
};
