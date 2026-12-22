import type { RunScript } from '../log/runScript.ts';
import type { FaultCommand, SimCommand } from '../sim/controls.ts';
import type { LevelGoal, Scenario } from './scenario.ts';

const shiftS = 1800;
const targetFrac = 0.44;

const steadyAtTheEnd: LevelGoal = { targetFrac, bandFrac: 0.03, fromS: shiftS - 300 };
const steadyAtTheEndText =
  'Get to 30:00 without a trip, with water level between 41% and 47% for the last five minutes.';

type TimedCommand = [atS: number, command: SimCommand];

/** Every shift starts at full load. The seed is fixed, so a shift is the same each time. */
function shiftScript(id: string, seed: number, timeline: TimedCommand[]): RunScript {
  return {
    id,
    seed,
    initialLoadFrac: 1,
    durationS: shiftS,
    steps: timeline
      .toSorted(([a], [b]) => a - b)
      .map(([atS, command]) => ({ atS, by: 'scenario', command })),
  };
}

function stickingValve(fromS: number): TimedCommand[] {
  const command = (breakawayFrac: number): FaultCommand => ({
    kind: 'injectFeedValveStiction',
    breakawayFrac,
  });
  return [
    [fromS, command(0.1)],
    [fromS + 180, command(0.2)],
    [fromS + 360, command(0.3)],
  ];
}

// The outline had 0.5% a minute, which takes about 46 minutes to trip the plant.
const driftingLevelChannel: TimedCommand = [
  240,
  {
    kind: 'injectChannelFault',
    channel: 'narrowRangeLevel2',
    fault: { kind: 'drift', ratePerMinute: 0.012 },
  },
];

const loadTo = (atS: number, loadFrac: number): TimedCommand => [
  atS,
  { kind: 'setTurbineLoad', loadFrac },
];

export const scenarios: readonly Scenario[] = [
  {
    id: 'load-drop',
    title: 'Shift 0: Warm-up',
    handover: [
      'Everything is healthy and in Auto.',
      'The grid will drop turbine load from 100% to 80% at 5:00.',
    ],
    goal: 'Get to 30:00 without a trip, with water level between 39% and 49% all the way.',
    levelGoal: { targetFrac, bandFrac: 0.05, fromS: 0 },
    script: shiftScript('load-drop', 101, [loadTo(300, 0.8)]),
    answer: {
      cause: 'Nothing was wrong. The dip and rise in level came from the load drop.',
      evidence:
        'All three level readings moved together, and the feed valve went where it was told.',
      remedy: 'Leave it alone. Auto brings level back to 44% by itself.',
    },
  },
  {
    id: 'sticky-valve',
    title: 'Shift 1: Restless',
    handover: [
      'Quiet night. Everything is in Auto.',
      'The grid will drop turbine load from 100% to 90% at 14:00.',
    ],
    goal: steadyAtTheEndText,
    levelGoal: steadyAtTheEnd,
    script: shiftScript('sticky-valve', 102, [...stickingValve(360), loadTo(840, 0.9)]),
    answer: {
      cause:
        'The feed valve was sticking. It stayed put until Auto asked for a big change, then jumped too far, so level kept swinging.',
      evidence:
        'On the Feed valve tile, position moved in jumps while demand moved smoothly. All three level readings agreed, so the swing was real.',
      remedy:
        'Put the feed valve in Manual so it stays still, then put the feed pump in Manual and trim feed flow with pump speed.',
    },
  },
  {
    id: 'drifting-channel',
    title: 'Shift 2: Slow burn',
    handover: ['Nothing to report. Everything is in Auto.', 'No load changes are planned.'],
    goal: steadyAtTheEndText,
    levelGoal: steadyAtTheEnd,
    script: shiftScript('drifting-channel', 103, [driftingLevelChannel]),
    answer: {
      cause:
        'Level instrument 2 was slowly reading too high, and Auto was listening to it. Auto cut the feed to bring a false reading down, so the real level fell.',
      evidence:
        'Level 1 and level 3 fell together while level 2 stayed near 44%. When one disagrees with two, suspect the one. The local gauge would have agreed with the two.',
      remedy: 'Under Instruments the controllers use, switch Level from 2 to 1 or 3.',
    },
  },
  {
    id: 'both-faults',
    title: 'Shift 3: Long night',
    handover: [
      'Steam flow instrument 1 reads about 3% high. It has done so for weeks and is booked for repair.',
      'The grid will drop turbine load from 100% to 90% at 20:00.',
      'Otherwise quiet. Everything is in Auto.',
    ],
    goal: steadyAtTheEndText,
    levelGoal: steadyAtTheEnd,
    script: shiftScript('both-faults', 104, [
      [
        0,
        {
          kind: 'injectChannelFault',
          channel: 'steamFlow1',
          fault: { kind: 'offset', bias: 14 },
        },
      ],
      driftingLevelChannel,
      ...stickingValve(720),
      loadTo(1200, 0.9),
    ]),
    answer: {
      cause:
        'Two faults at once: level instrument 2 was reading higher and higher, and the feed valve was sticking. The steam flow reading was a known nuisance and did little harm.',
      evidence:
        'Level 2 pulled away from levels 1 and 3, and feed valve position moved in jumps while demand moved smoothly.',
      remedy:
        'Switch the Level instrument to 1 or 3. Then hold the feed valve still in Manual and trim feed flow with pump speed in Manual.',
    },
  },
];
