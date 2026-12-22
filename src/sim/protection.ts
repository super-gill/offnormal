import type { DisplayedValues } from '../instruments/instruments.ts';
import type { SelectedReadings } from './controllers.ts';
import type { PlantConfig } from './plantConfig.ts';

export type Trip = 'lowLowLevel' | 'highHighLevel';

const channelsToTrip = 2;
/** Sets how far demand must come back off its limit to clear the alarm: a fifth of this. */
const feedValveLimitSpanFrac = 0.05;

function levelReadings(displayed: DisplayedValues): number[] {
  return [displayed.narrowRangeLevel1, displayed.narrowRangeLevel2, displayed.narrowRangeLevel3];
}

/** Two of the three level channels past a setpoint trip the plant, whatever the true level is. */
export function detectTrip(config: PlantConfig, displayed: DisplayedValues): Trip | null {
  const { lowLowLevelFrac, highHighLevelFrac } = config.protection;
  const levels = levelReadings(displayed);
  if (levels.filter((level) => level <= lowLowLevelFrac).length >= channelsToTrip) {
    return 'lowLowLevel';
  }
  if (levels.filter((level) => level >= highHighLevelFrac).length >= channelsToTrip) {
    return 'highHighLevel';
  }
  return null;
}

export const alarmIds = [
  'levelHigh',
  'levelLow',
  'flowMismatch',
  'feedValveAtLimit',
  'levelChannelDeviation',
] as const;

export type AlarmId = (typeof alarmIds)[number];

export interface AlarmEvent {
  tick: number;
  alarm: AlarmId;
  active: boolean;
}

/** How far each alarmed quantity is towards its limit. At 1 the alarm comes in. */
function alarmLoading(
  config: PlantConfig,
  displayed: DisplayedValues,
  readings: SelectedReadings,
  feedValveDemandFrac: number,
): Record<AlarmId, number> {
  const { alarms, rated } = config;
  const levels = levelReadings(displayed);
  const levelErrorFrac = readings.levelFrac - readings.programLevelFrac;
  const mismatchKgS = Math.abs(readings.steamFlowKgS - readings.feedFlowKgS);
  const travelToLimitFrac = Math.min(feedValveDemandFrac, 1 - feedValveDemandFrac);
  return {
    levelHigh: levelErrorFrac / alarms.levelDeviationFrac,
    levelLow: -levelErrorFrac / alarms.levelDeviationFrac,
    flowMismatch: mismatchKgS / (alarms.flowMismatchFrac * rated.steamFlowKgS),
    feedValveAtLimit: 1 - travelToLimitFrac / feedValveLimitSpanFrac,
    levelChannelDeviation:
      (Math.max(...levels) - Math.min(...levels)) / alarms.levelChannelDeviationFrac,
  };
}

/** The alarms now in. One stays in until its quantity falls well clear, so noise cannot chatter it. */
export function evaluateAlarms(
  config: PlantConfig,
  displayed: DisplayedValues,
  readings: SelectedReadings,
  feedValveDemandFrac: number,
  active: ReadonlySet<AlarmId>,
): Set<AlarmId> {
  const loading = alarmLoading(config, displayed, readings, feedValveDemandFrac);
  return new Set(
    alarmIds.filter((id) => loading[id] >= (active.has(id) ? config.alarms.resetFrac : 1)),
  );
}
