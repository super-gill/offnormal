import type { RunEvent } from '../log/runLog.ts';
import type { SimCommand } from '../sim/controls.ts';
import { stepsPerSecond } from '../sim/simulation.ts';
import type { ChannelFault } from '../instruments/channel.ts';
import type { ChannelId } from '../instruments/instruments.ts';
import { alarmNames, tripMessages } from './alarms.ts';
import { describeReport } from './fieldOperator.ts';
import { percent } from './format.ts';

export interface EventLine {
  timeS: number;
  kind: 'fault' | 'plan' | 'alarm' | 'cleared' | 'action' | 'report' | 'trip';
  text: string;
}

const channelNames: Record<ChannelId, string> = {
  narrowRangeLevel1: 'level instrument 1',
  narrowRangeLevel2: 'level instrument 2',
  narrowRangeLevel3: 'level instrument 3',
  wideRangeLevel: 'wide range level',
  steamPressure1: 'pressure instrument 1',
  steamPressure2: 'pressure instrument 2',
  steamPressure3: 'pressure instrument 3',
  steamFlow1: 'steam flow instrument 1',
  steamFlow2: 'steam flow instrument 2',
  feedFlow1: 'feed flow instrument 1',
  feedFlow2: 'feed flow instrument 2',
  feedValvePosition: 'feed valve position',
  feedPumpSpeed: 'feed pump speed',
  feedPumpDischargePressure: 'pump discharge pressure',
};

function describeFault(fault: ChannelFault): string {
  switch (fault.kind) {
    case 'healthy':
      return 'works again';
    case 'drift':
      return `starts drifting ${fault.ratePerMinute > 0 ? 'high' : 'low'}`;
    case 'offset':
      return `reads too ${fault.bias > 0 ? 'high' : 'low'} by a fixed amount`;
    case 'stuck':
      return 'sticks at its last reading';
    case 'failHigh':
      return 'fails to the top of its scale';
    case 'failLow':
      return 'fails to the bottom of its scale';
    case 'stale':
      return 'updates only now and then';
  }
}

function describeCommand(command: SimCommand): string {
  switch (command.kind) {
    case 'setTurbineLoad':
      return `turbine load to ${percent(command.loadFrac)}%`;
    case 'setFeedValveMode':
      return `feed valve to ${command.mode}`;
    case 'setFeedValve':
      return `feed valve demand to ${percent(command.demandFrac)}%`;
    case 'setFeedPumpMode':
      return `feed pump to ${command.mode}`;
    case 'setFeedPumpSpeed':
      return `feed pump speed to ${percent(command.speedFrac)}%`;
    case 'selectLevelChannel':
      return `controllers use level ${command.channel}`;
    case 'selectSteamFlowChannel':
      return `controllers use steam flow ${command.channel}`;
    case 'selectFeedFlowChannel':
      return `controllers use feed flow ${command.channel}`;
    case 'sendFieldOperator':
      return command.task === 'checkFeedValve'
        ? 'sent the operator to the feed valve'
        : 'sent the operator to the level gauge';
    case 'injectFeedValveStiction':
      return `feed valve sticks until told to move more than ${percent(command.breakawayFrac)}%`;
    case 'injectChannelFault':
      return `${channelNames[command.channel]} ${describeFault(command.fault)}`;
  }
}

function describe(event: RunEvent): Omit<EventLine, 'timeS'> {
  switch (event.kind) {
    case 'action':
      return { kind: 'action', text: `You: ${describeCommand(event.command)}` };
    case 'scenario':
      return event.command.kind === 'setTurbineLoad'
        ? { kind: 'plan', text: `Grid: ${describeCommand(event.command)}` }
        : { kind: 'fault', text: `Fault: ${describeCommand(event.command)}` };
    case 'alarm':
      return event.active
        ? { kind: 'alarm', text: `Alarm: ${alarmNames[event.alarm]}` }
        : { kind: 'cleared', text: `Cleared: ${alarmNames[event.alarm]}` };
    case 'fieldReport': {
      const truth = event.misread ? ` (misread, it was ${percent(event.trueFrac)}%)` : '';
      return { kind: 'report', text: `${describeReport(event)}${truth}` };
    }
    case 'trip':
      return { kind: 'trip', text: tripMessages[event.trip] };
  }
}

const repeatGapS = 30;

/** Presses of one adjuster in quick succession read as one line, ending at the last value set. */
function repeats(previous: RunEvent | undefined, event: RunEvent): boolean {
  return (
    previous?.kind === 'action' &&
    event.kind === 'action' &&
    previous.command.kind === event.command.kind &&
    event.tick - previous.tick < repeatGapS * stepsPerSecond &&
    ['setTurbineLoad', 'setFeedValve', 'setFeedPumpSpeed'].includes(event.command.kind)
  );
}

/** The whole run in plain words, oldest first. */
export function eventLines(events: readonly RunEvent[]): EventLine[] {
  const lines: (EventLine & { presses: number })[] = [];
  events.forEach((event, i) => {
    const last = lines.at(-1);
    if (last && repeats(events[i - 1], event)) {
      last.text = describe(event).text;
      last.presses += 1;
    } else {
      lines.push({ timeS: event.tick / stepsPerSecond, ...describe(event), presses: 1 });
    }
  });
  return lines.map(({ presses, text, ...line }) => ({
    ...line,
    text: presses > 1 ? `${text} (${presses} presses)` : text,
  }));
}
