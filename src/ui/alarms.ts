import type { RunEvent } from '../log/runLog.ts';
import type { AlarmId, Trip } from '../sim/protection.ts';
import { stepsPerSecond } from '../sim/simulation.ts';
import { element, formatClock } from './dom.ts';

export const alarmNames: Record<AlarmId, string> = {
  levelHigh: 'Level high',
  levelLow: 'Level low',
  flowMismatch: 'Steam and feed flow differ',
  feedValveAtLimit: 'Feed valve at its limit',
  levelChannelDeviation: 'Level instruments disagree',
};

export const tripMessages: Record<Trip, string> = {
  lowLowLevel: 'Reactor trip: two level instruments at or below 21%. The run is over.',
  highHighLevel: 'Turbine trip: two level instruments at or above 78%. The run is over.',
};

/** Alarms coming in and clearing, newest first. */
export function alarmHistory(events: readonly RunEvent[]): HTMLElement {
  const rows = events
    .filter((event) => event.kind === 'alarm')
    .toReversed()
    .map(({ tick, alarm, active }) =>
      element(
        'li',
        active ? 'in' : 'cleared',
        `${formatClock(tick / stepsPerSecond)}  ${alarmNames[alarm]}${active ? '' : ', cleared'}`,
      ),
    );
  return element('ul', 'alarm-history', ...(rows.length > 0 ? rows : ['No alarms so far.']));
}
