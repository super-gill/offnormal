import type { PlantConfig } from '../plantConfig.ts';

/**
 * One steam generator of a generic Westinghouse four-loop plant.
 *
 * Sourced: rated steam flow (3.5 million lbm/h) from the NRC Westinghouse Technology Manual
 * section 3.2 (ML023040145); the level program and
 * the two level trips from section 11.1 (ML023040213).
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
    wideRangeBelowNarrowM: 10.5,
    // 3.66 m of water less the same height of steam, both saturated at 6.9 MPa.
    narrowRangeFullDpPa: 25_333,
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
  instruments: {
    narrowRangeLevelFrac: {
      lagS: 1,
      noiseSigma: 0.001,
      resolution: 0.001,
      refreshS: 0.5,
      rangeLow: 0,
      rangeHigh: 1,
    },
    wideRangeLevelFrac: {
      lagS: 2,
      noiseSigma: 0.001,
      resolution: 0.001,
      refreshS: 1,
      rangeLow: 0,
      rangeHigh: 1,
    },
    steamPressurePa: {
      lagS: 0.5,
      noiseSigma: 4e3,
      resolution: 1e4,
      refreshS: 0.5,
      rangeLow: 0,
      rangeHigh: 9e6,
    },
    steamFlowKgS: {
      lagS: 1,
      noiseSigma: 1.5,
      resolution: 1,
      refreshS: 0.5,
      rangeLow: 0,
      rangeHigh: 550,
    },
    feedFlowKgS: {
      lagS: 1,
      noiseSigma: 1.5,
      resolution: 1,
      refreshS: 0.5,
      rangeLow: 0,
      rangeHigh: 550,
    },
    feedValveFrac: {
      lagS: 0.5,
      noiseSigma: 0.001,
      resolution: 0.001,
      refreshS: 0.5,
      rangeLow: 0,
      rangeHigh: 1,
    },
    feedPumpSpeedFrac: {
      lagS: 0.5,
      noiseSigma: 0.0005,
      resolution: 0.001,
      refreshS: 0.5,
      rangeLow: 0,
      rangeHigh: 1.2,
    },
    feedPumpDischargePressurePa: {
      lagS: 0.5,
      noiseSigma: 4e3,
      resolution: 1e4,
      refreshS: 0.5,
      rangeLow: 0,
      rangeHigh: 12e6,
    },
  },
  feedValvePositionReads: 'actual',
  levelControl: {
    gain: 0.8,
    integralTimeS: 60,
    levelWeight: 3,
  },
  pumpControl: {
    gain: 0.3,
    integralTimeS: 15,
  },
  protection: {
    lowLowLevelFrac: 0.21,
    highHighLevelFrac: 0.78,
  },
  alarms: {
    levelDeviationFrac: 0.05,
    flowMismatchFrac: 0.1,
    levelChannelDeviationFrac: 0.04,
    resetFrac: 0.8,
  },
  fieldOperator: {
    delayS: 240,
    gaugeMarkFrac: 0.02,
    misreadChance: 0.05,
    misreadFrac: 0.1,
  },
};
