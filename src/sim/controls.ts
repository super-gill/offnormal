import type { ChannelFault } from '../instruments/channel.ts';
import type { ChannelId } from '../instruments/instruments.ts';
import { clamp } from './numeric.ts';
import { type PlantDemands, maxLoadFrac } from './plant.ts';
import type { PlantConfig } from './plantConfig.ts';

export type ControlMode = 'auto' | 'manual';

export interface ControlSettings {
  feedValveMode: ControlMode;
  feedPumpMode: ControlMode;
  /** Which channel of each reading the level controller listens to. */
  levelChannel: 1 | 2 | 3;
  steamFlowChannel: 1 | 2;
  feedFlowChannel: 1 | 2;
}

export const initialControlSettings: ControlSettings = {
  feedValveMode: 'auto',
  feedPumpMode: 'auto',
  levelChannel: 2,
  steamFlowChannel: 1,
  feedFlowChannel: 1,
};

/** What a field operator can be sent to look at. */
export type FieldTask = 'checkFeedValve' | 'readLevelGauge';

export type OperatorCommand =
  | { kind: 'setTurbineLoad'; loadFrac: number }
  | { kind: 'setFeedValveMode'; mode: ControlMode }
  /** Ignored while the feed valve is in auto. */
  | { kind: 'setFeedValve'; demandFrac: number }
  | { kind: 'setFeedPumpMode'; mode: ControlMode }
  /** Ignored while the feed pump is in auto. */
  | { kind: 'setFeedPumpSpeed'; speedFrac: number }
  | { kind: 'selectLevelChannel'; channel: ControlSettings['levelChannel'] }
  | { kind: 'selectSteamFlowChannel'; channel: ControlSettings['steamFlowChannel'] }
  | { kind: 'selectFeedFlowChannel'; channel: ControlSettings['feedFlowChannel'] }
  /** Ignored while the operator is already out. */
  | { kind: 'sendFieldOperator'; task: FieldTask };

export type FaultCommand =
  | { kind: 'injectFeedValveStiction'; breakawayFrac: number }
  | { kind: 'injectChannelFault'; channel: ChannelId; fault: ChannelFault };

export type SimCommand = OperatorCommand | FaultCommand;

export interface ControlState {
  demands: PlantDemands;
  settings: ControlSettings;
}

/** The control state after a command. Faults and field errands leave it alone. */
export function applyToControls(
  config: PlantConfig,
  state: ControlState,
  command: SimCommand,
): ControlState {
  const { demands, settings } = state;
  switch (command.kind) {
    case 'setTurbineLoad': {
      const turbineLoadFrac = clamp(command.loadFrac, 0, maxLoadFrac);
      return { settings, demands: { ...demands, turbineLoadFrac } };
    }
    case 'setFeedValve': {
      if (settings.feedValveMode === 'auto') return state;
      return { settings, demands: { ...demands, feedValveFrac: clamp(command.demandFrac, 0, 1) } };
    }
    case 'setFeedPumpSpeed': {
      if (settings.feedPumpMode === 'auto') return state;
      const feedPumpSpeedFrac = clamp(command.speedFrac, 0, config.feedPump.maxSpeedFrac);
      return { settings, demands: { ...demands, feedPumpSpeedFrac } };
    }
    case 'setFeedValveMode':
      return { demands, settings: { ...settings, feedValveMode: command.mode } };
    case 'setFeedPumpMode':
      return { demands, settings: { ...settings, feedPumpMode: command.mode } };
    case 'selectLevelChannel':
      return { demands, settings: { ...settings, levelChannel: command.channel } };
    case 'selectSteamFlowChannel':
      return { demands, settings: { ...settings, steamFlowChannel: command.channel } };
    case 'selectFeedFlowChannel':
      return { demands, settings: { ...settings, feedFlowChannel: command.channel } };
    case 'sendFieldOperator':
    case 'injectFeedValveStiction':
    case 'injectChannelFault':
      return state;
  }
}
