import { bisectRising, moveTowards } from '../numeric.ts';
import type { PlantConfig } from '../plantConfig.ts';

export interface FeedValveState {
  positionFrac: number;
  /** Demand must differ from position by more than this before a stuck stem moves. Zero is healthy. */
  breakawayFrac: number;
  moving: boolean;
}

/**
 * Stem travel at a limited rate. With stiction the stem holds until the demand error passes the
 * breakaway point, then slips all the way to demand and sticks again.
 */
export function stepFeedValve(
  config: PlantConfig['feedValve'],
  state: FeedValveState,
  demandFrac: number,
  stepS: number,
): FeedValveState {
  const errorFrac = Math.abs(demandFrac - state.positionFrac);
  if (!state.moving && errorFrac <= state.breakawayFrac) return state;
  const positionFrac = moveTowards(state.positionFrac, demandFrac, config.ratePerS * stepS);
  return { ...state, positionFrac, moving: positionFrac !== demandFrac };
}

export function pumpDischargePressurePa(
  config: PlantConfig['feedPump'],
  speedFrac: number,
  flowKgS: number,
): number {
  return (
    config.suctionPressurePa +
    config.shutoffHeadPa * speedFrac * speedFrac -
    config.headLossPaPerKgS2 * flowKgS * flowKgS
  );
}

function feedLossPa(config: PlantConfig, valveFrac: number, flowKgS: number): number {
  const valveLoss = config.feedValve.fullOpenLossPaPerKgS2 / (valveFrac * valveFrac);
  return (valveLoss + config.feedLine.lossPaPerKgS2) * flowKgS * flowKgS;
}

/** Flow at which pump discharge equals steam pressure plus losses. A check valve stops reverse flow. */
export function solveFeedFlowKgS(
  config: PlantConfig,
  speedFrac: number,
  valveFrac: number,
  steamPressurePa: number,
): number {
  const drivingPressurePa =
    pumpDischargePressurePa(config.feedPump, speedFrac, 0) - steamPressurePa;
  if (valveFrac <= 0 || drivingPressurePa <= 0) return 0;
  const pumpRunoutKgS = Math.sqrt(drivingPressurePa / config.feedPump.headLossPaPerKgS2);
  return bisectRising(
    (flowKgS) =>
      steamPressurePa +
      feedLossPa(config, valveFrac, flowKgS) -
      pumpDischargePressurePa(config.feedPump, speedFrac, flowKgS),
    0,
    pumpRunoutKgS,
  );
}

/** Pump speed and valve position that hold a flow at the programmed pump differential pressure. */
export function feedTrainForFlow(
  config: PlantConfig,
  flowKgS: number,
  steamPressurePa: number,
  differentialPressurePa: number,
): { speedFrac: number; valveFrac: number } {
  const { feedPump, feedLine, feedValve } = config;
  const flowSquared = flowKgS * flowKgS;
  const headPa =
    steamPressurePa +
    differentialPressurePa -
    feedPump.suctionPressurePa +
    feedPump.headLossPaPerKgS2 * flowSquared;
  const valveLossPa = differentialPressurePa - feedLine.lossPaPerKgS2 * flowSquared;
  const speedFrac = Math.sqrt(headPa / feedPump.shutoffHeadPa);
  const valveFrac = Math.sqrt((feedValve.fullOpenLossPaPerKgS2 * flowSquared) / valveLossPa);
  if (!(speedFrac <= feedPump.maxSpeedFrac && valveFrac <= 1)) {
    throw new RangeError(`The feed train cannot supply ${flowKgS} kg/s at ${steamPressurePa} Pa`);
  }
  return { speedFrac, valveFrac };
}
