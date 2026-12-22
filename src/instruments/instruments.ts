import type { PlantDemands, PlantSnapshot } from '../sim/plant.ts';
import type { PlantConfig } from '../sim/plantConfig.ts';
import type { Rng } from '../sim/rng.ts';
import {
  type ChannelConfig,
  type ChannelFault,
  type ChannelState,
  settledChannel,
  stepChannel,
  withFault,
} from './channel.ts';

/** The kinds of reading, each configured once however many channels it has. */
export interface InstrumentConfig {
  narrowRangeLevelFrac: ChannelConfig;
  wideRangeLevelFrac: ChannelConfig;
  steamPressurePa: ChannelConfig;
  steamFlowKgS: ChannelConfig;
  feedFlowKgS: ChannelConfig;
  feedValveFrac: ChannelConfig;
  feedPumpSpeedFrac: ChannelConfig;
  feedPumpDischargePressurePa: ChannelConfig;
}

const channelKinds = {
  narrowRangeLevel1: 'narrowRangeLevelFrac',
  narrowRangeLevel2: 'narrowRangeLevelFrac',
  narrowRangeLevel3: 'narrowRangeLevelFrac',
  wideRangeLevel: 'wideRangeLevelFrac',
  steamPressure1: 'steamPressurePa',
  steamPressure2: 'steamPressurePa',
  steamPressure3: 'steamPressurePa',
  steamFlow1: 'steamFlowKgS',
  steamFlow2: 'steamFlowKgS',
  feedFlow1: 'feedFlowKgS',
  feedFlow2: 'feedFlowKgS',
  feedValvePosition: 'feedValveFrac',
  feedPumpSpeed: 'feedPumpSpeedFrac',
  feedPumpDischargePressure: 'feedPumpDischargePressurePa',
} as const satisfies Record<string, keyof InstrumentConfig>;

export type ChannelId = keyof typeof channelKinds;

/** What every channel is showing. This is all the panel, controllers and trips may read. */
export type DisplayedValues = Record<ChannelId, number>;

const channelIds = Object.keys(channelKinds) as ChannelId[];

function mapChannels<T>(value: (id: ChannelId) => T): Record<ChannelId, T> {
  return Object.fromEntries(channelIds.map((id) => [id, value(id)])) as Record<ChannelId, T>;
}

export interface Instruments {
  displayed(): DisplayedValues;
  injectFault(id: ChannelId, fault: ChannelFault): void;
  step(plant: PlantSnapshot, demands: PlantDemands, stepS: number): void;
}

export function createInstruments(
  config: PlantConfig,
  rng: Rng,
  plant: PlantSnapshot,
  demands: PlantDemands,
): Instruments {
  const configFor = (id: ChannelId): ChannelConfig => config.instruments[channelKinds[id]];

  const sense = (id: ChannelId, truth: PlantSnapshot, demanded: PlantDemands): number => {
    const kind = channelKinds[id];
    switch (kind) {
      case 'narrowRangeLevelFrac':
        return truth.narrowRangeDpPa / config.steamGenerator.narrowRangeFullDpPa;
      case 'feedValveFrac':
        return config.feedValvePositionReads === 'demand'
          ? demanded.feedValveFrac
          : truth.feedValveFrac;
      default:
        return truth[kind];
    }
  };

  let channels = mapChannels((id): ChannelState =>
    settledChannel(configFor(id), sense(id, plant, demands)),
  );

  return {
    displayed: () => mapChannels((id) => channels[id].displayed),
    injectFault(id, fault) {
      channels = { ...channels, [id]: withFault(channels[id], fault) };
    },
    step(truth, demanded, stepS) {
      channels = mapChannels((id) =>
        stepChannel(configFor(id), channels[id], sense(id, truth, demanded), rng, stepS),
      );
    },
  };
}
