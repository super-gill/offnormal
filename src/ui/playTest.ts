import { element } from './dom.ts';

interface PlayTest {
  title: string;
  steps: string[];
  expect: string;
}

const playTests: PlayTest[] = [
  {
    title: '1. Watch it look after itself',
    steps: [
      'Press Restart, then 4x. Leave everything in Auto.',
      'Press Turbine load \u22125 four times, so it reads 80%.',
      'Watch Water level until the clock reads about 4:00.',
    ],
    expect: 'Level dips to about 39%, climbs to about 48%, then settles near 44%. No trip.',
  },
  {
    title: '2. Catch the false rise',
    steps: [
      'Press Restart, then 4x. Press Turbine load \u22125 twice and wait until the clock reads 4:00.',
      'Press 1x. Set Feed valve to Manual, then press Turbine load +5 twice.',
      'Watch Water level, and Steam and feed flow, for the next minute.',
    ],
    expect:
      'Level rises by about 2% for ten seconds or so, even though feed is below steam and water is being lost. Then it falls. This is real: extra steam bubbles push the water up.',
  },
  {
    title: '3. Drive it yourself',
    steps: [
      'Press Restart, then 1x. Set Feed valve to Manual.',
      'Press Turbine load \u22125 twice.',
      'Use the Feed valve buttons to bring level back to between 40% and 48% and keep it there for two minutes.',
    ],
    expect:
      'Level reacts late, so small changes work best. It holds still when feed matches steam. A trip is a fair result; note what you were doing.',
  },
  {
    title: '4. Send someone to look',
    steps: ['Press Restart, then 4x. Press Read level gauge.', 'Wait until the clock reads 4:00.'],
    expect:
      'The operator reports close to 44%, matching the panel. Now and then they misread it by about 10%.',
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
      'which test, whether you saw what it says, and anything confusing, too fast, too slow or dull. If something looks wrong, press Save log and send the file.',
    ),
  );
}
