import { element } from './dom.ts';

interface PlayTest {
  title: string;
  steps: string[];
  expect: string;
}

const playTests: PlayTest[] = [
  {
    title: '1. Catch the false rise',
    steps: [
      'Start Free play and press 4x. Press Turbine load \u22125 twice and wait until the clock reads 4:00.',
      'Press 1x. Set Feed valve to Manual, then press Turbine load +5 twice.',
      'Watch Water level for the next minute.',
    ],
    expect:
      'Level rises by about 2% for ten seconds or so, even though water is being lost. Then it falls. This is real: extra steam bubbles push the water up.',
  },
  {
    title: '2. Watch Shift 0',
    steps: ['Start Shift 0 and press 4x. Touch nothing until the debrief opens.'],
    expect:
      'After 5:00, level dips to about 39%, climbs to about 48%, then settles near 44%. The debrief says Goal met.',
  },
  {
    title: '3. Play Shifts 1, 2 and 3',
    steps: [
      'Take them in order. Press Pause whenever you want to think; the controls still take orders.',
      'Open the tiles and look for readings that disagree. Send the operator if you do not trust one.',
      'When the debrief opens, check your idea of the fault against the black or white Really line.',
    ],
    expect:
      'Doing nothing never meets the goal. The right move gets level back in the band before 25:00.',
  },
  {
    title: 'If Auto is not coping',
    steps: [
      'Manual freezes the valve or the pump where it is, and then only you move it.',
      'Feed valve and Feed pump are separate. You can use either, or both.',
      'Pump speed is a fine adjustment: 1% changes feed by about 10 kg/s.',
    ],
    expect: 'level holding still when feed matches steam. It answers late, so make small changes.',
  },
];

/** Plain-language steps for trying out what this version can do. */
export function playTestGuide(): HTMLElement {
  return element(
    'div',
    'play-test',
    element(
      'p',
      '',
      'You need no reactor knowledge. A steam generator is a big kettle: steam leaves to drive the turbine, and feed water replaces it. Your job is to keep the water level steady.',
    ),
    element(
      'div',
      'play-tests',
      ...playTests.map(({ title, steps, expect }) =>
        element(
          'section',
          '',
          element('h3', '', title),
          element('ol', '', ...steps.map((step) => element('li', '', step))),
          element('p', '', element('strong', '', 'You should see: '), expect),
        ),
      ),
    ),
    element(
      'p',
      '',
      element('strong', '', 'Tell me: '),
      'whether you could work out each fault before the debrief told you, what gave it away, and whether you want another go. If something looks wrong, press Save log in the debrief and send the file.',
    ),
  );
}
