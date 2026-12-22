import type { RunScript } from '../log/runScript.ts';
import type { Scenario } from '../scenario/scenario.ts';
import { scenarios } from '../scenario/scenarios.ts';
import { button, element } from './dom.ts';

/** What the player is running: a shift, or free play when there is no scenario. */
export interface Assignment {
  title: string;
  script: RunScript;
  scenario: Scenario | null;
}

function freePlay(): Assignment {
  return {
    title: 'Free play',
    scenario: null,
    script: {
      id: 'free-play',
      seed: crypto.getRandomValues(new Uint32Array(1))[0] ?? 0,
      initialLoadFrac: 1,
      durationS: Infinity,
      steps: [],
    },
  };
}

function handoverNote({ handover, goal }: Scenario): HTMLElement[] {
  return [
    element('ul', '', ...handover.map((line) => element('li', '', line))),
    element('p', '', element('strong', '', 'Goal: '), goal),
  ];
}

const freePlayText =
  'No faults, no goal and no time limit. Turbine load changes at once, so it is the best place to learn how level behaves.';

/** The handover note again, for reading in the middle of a shift. */
export function handoverView({ title, scenario }: Assignment): HTMLElement {
  return element(
    'div',
    'handover',
    element('h2', '', title),
    ...(scenario ? handoverNote(scenario) : [element('p', '', freePlayText)]),
  );
}

/** The opening screen: every shift with its handover note, and a way to start it. */
export function createShiftList(start: (assignment: Assignment) => void): HTMLElement {
  const card = (
    title: string,
    body: HTMLElement[],
    label: string,
    assignment: () => Assignment,
  ): HTMLElement => {
    const startButton = button(label, 'raised', () => {
      start(assignment());
    });
    startButton.setAttribute('aria-label', `${label}: ${title}`);
    return element('section', 'card handover', element('h2', '', title), ...body, startButton);
  };
  return element(
    'section',
    'shifts',
    element(
      'p',
      'about',
      'You are taking over the control room for 30 minutes. Read the handover note, watch the panel, and remember that a reading can be wrong. The clock starts when you do, and you can pause it or run it at up to 4x.',
    ),
    ...scenarios.map((scenario) =>
      card(scenario.title, handoverNote(scenario), 'Start shift', () => ({
        title: scenario.title,
        script: scenario.script,
        scenario,
      })),
    ),
    card('Free play', [element('p', '', freePlayText)], 'Start free play', freePlay),
  );
}
