import type { FieldTask, OperatorCommand } from '../sim/controls.ts';
import type { FieldReport } from '../sim/fieldOperator.ts';
import { type PanelSnapshot, stepsPerSecond } from '../sim/simulation.ts';
import { button, element, formatClock } from './dom.ts';
import { percent } from './format.ts';

const tasks: { task: FieldTask; label: string; key: string }[] = [
  { task: 'checkFeedValve', label: 'Check feed valve', key: 'v' },
  { task: 'readLevelGauge', label: 'Read level gauge', key: 'g' },
];

export function describeReport({ task, reportedFrac }: FieldReport): string {
  const value = `${percent(reportedFrac)}%`;
  return task === 'checkFeedValve'
    ? `Operator: feed valve is ${value} open`
    : `Operator: local gauge reads ${value} level`;
}

export interface FieldOperatorPanel {
  root: HTMLElement;
  update(snapshot: PanelSnapshot): void;
}

/** Sending someone to look at the real equipment, and what they last said. */
export function createFieldOperatorPanel(
  operate: (command: OperatorCommand) => void,
): FieldOperatorPanel {
  const send = (task: FieldTask): void => {
    operate({ kind: 'sendFieldOperator', task });
  };
  const buttons = tasks.map(({ task, label, key }) => {
    const node = button(label, 'raised', () => {
      send(task);
    });
    node.title = `Keyboard: ${key.toUpperCase()}`;
    return node;
  });
  const status = element('p', 'field-status');
  status.setAttribute('role', 'status');

  let away = false;
  document.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || away) return;
    const chosen = tasks.find(({ key }) => key === event.key.toLowerCase());
    if (chosen) send(chosen.task);
  });

  return {
    root: element(
      'div',
      'field-operator',
      element('h2', '', 'Send an operator to look'),
      element('div', 'field-tasks', ...buttons),
      status,
    ),
    update({ tick, fieldErrand, fieldReports, trip }) {
      away = fieldErrand !== null || trip !== null;
      for (const node of buttons) node.disabled = away;
      const last = fieldReports.at(-1);
      if (fieldErrand !== null) {
        const remaining = formatClock((fieldErrand.dueTick - tick) / stepsPerSecond);
        status.textContent = `On the way. Reports back in ${remaining}.`;
      } else if (last) {
        status.textContent = `${formatClock(last.tick / stepsPerSecond)}  ${describeReport(last)}`;
      } else {
        status.textContent = 'Takes 4 minutes. They can misread a gauge.';
      }
    },
  };
}
