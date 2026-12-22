import type { PanelSnapshot } from '../sim/simulation.ts';

export const historyS = 600;

/** One line on a trend: a colour slot, a name and where its value comes from. */
export interface Series {
  label: string;
  color: 1 | 2 | 3 | 4;
  read: (snapshot: PanelSnapshot) => number;
}

/** Panel snapshots at one a second for the last ten minutes. */
export type History = readonly PanelSnapshot[];
