import type { RunEvent } from '../log/runLog.ts';
import type { AlarmId, Trip } from '../sim/protection.ts';
import { stepsPerSecond } from '../sim/simulation.ts';
import { element, formatClock } from './dom.ts';
import { describeReport } from './fieldOperator.ts';

export const alarmNames: Record<AlarmId, string> = {
  levelHigh: 'Level high',
  levelLow: 'Level low',
  flowMismatch: 'Steam and feed flow differ',
  feedValveAtLimit: 'Feed valve at its limit',
  levelChannelDeviation: 'Level instruments disagree',
};

export const tripMessages: Record<Trip, string> = {
  lowLowLevel: 'Reactor trip: two level instruments at or below 21%. The plant is shut down.',
  highHighLevel: 'Turbine trip: two level instruments at or above 78%. The plant is shut down.',
};

/** Alarms coming in and clearing, and field reports, newest first. */
export function eventHistory(events: readonly RunEvent[]): HTMLElement {
  const rows = events.toReversed().flatMap((event) => {
    const time = formatClock(event.tick / stepsPerSecond);
    if (event.kind === 'fieldReport') {
      return [element('li', '', `${time}  ${describeReport(event)}`)];
    }
    if (event.kind !== 'alarm') return [];
    const name = alarmNames[event.alarm];
    return [
      event.active
        ? element('li', 'in', `${time}  ${name}`)
        : element('li', 'cleared', `${time}  ${name}, cleared`),
    ];
  });
  return element('ul', 'alarm-history', ...(rows.length > 0 ? rows : ['Nothing so far.']));
}
