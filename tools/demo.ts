import { referencePlant } from '../src/sim/data/referencePlant.ts';
import { createSimulation, stepsPerSecond } from '../src/sim/simulation.ts';

const runS = 120;
const printEveryS = 5;
const loadStepAtS = 10;

const sim = createSimulation({ config: referencePlant, seed: 1, initialLoadFrac: 0.9 });
sim.send({ kind: 'setFeedValveMode', mode: 'manual' });
sim.send({ kind: 'setFeedPumpMode', mode: 'manual' });

console.log('Turbine load steps from 90% to 100% at 10 s. Nobody touches the feedwater.\n');
console.log('time s  level %  water t  steam MPa  steam kg/s  feed kg/s  riser void %');
for (let second = 0; second <= runS; second++) {
  if (second % printEveryS === 0) {
    const { plant } = sim.snapshot();
    const cells = [
      second.toFixed(0).padStart(6),
      (plant.narrowRangeLevelFrac * 100).toFixed(1).padStart(8),
      (plant.liquidMassKg / 1000).toFixed(2).padStart(8),
      (plant.steamPressurePa / 1e6).toFixed(3).padStart(10),
      plant.steamFlowKgS.toFixed(1).padStart(11),
      plant.feedFlowKgS.toFixed(1).padStart(10),
      (plant.riserVoidFrac * 100).toFixed(1).padStart(13),
    ];
    console.log(cells.join(' '));
  }
  if (second === loadStepAtS) sim.send({ kind: 'setTurbineLoad', loadFrac: 1 });
  for (let i = 0; i < stepsPerSecond; i++) sim.step();
}
