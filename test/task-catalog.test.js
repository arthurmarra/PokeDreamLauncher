'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  TASK_LEVEL_BY_SPECIES,
  TASK_TRACKS,
  TOTAL_TASK_COUNT,
  applyTaskDelta,
  buildReadLinkedTasksScript,
  completedTaskTrackCount,
  mergeDomTaskSnapshot,
  taskEntriesForTrack,
  taskMapFromState,
} = require('../task-catalog');

test('catálogo reflete exatamente as 232 Linked Tasks atuais e 18 trilhas', () => {
  const expectedCounts = {
    poison: 17, water: 24, flying: 12, normal: 19, ground: 16, grass: 21,
    bug: 20, psychic: 12, fire: 17, rock: 13, electric: 13, fairy: 13,
    fighting: 10, ice: 8, steel: 4, dark: 5, ghost: 4, dragon: 4,
  };
  assert.equal(TOTAL_TASK_COUNT, 232);
  assert.equal(Object.keys(TASK_TRACKS).length, 18);
  for (const [id, count] of Object.entries(expectedCounts)) {
    assert.equal(TASK_TRACKS[id].tasks.length, count, `trilha ${id} diverge`);
  }
  assert.equal(TASK_LEVEL_BY_SPECIES.Blissey, 70);
  assert.equal(TASK_LEVEL_BY_SPECIES.Smeargle, 80);
  assert.ok(TASK_TRACKS.dragon.tasks.some((t) => t.species === 'Kingdra'));
  assert.equal(TASK_TRACKS.poison.tasks.find((entry) => entry.species === 'NidoranF').huntId, 'nidoran_female');
  assert.equal(TASK_TRACKS.poison.tasks.find((entry) => entry.species === 'NidoranF').displayName, 'Nidoran♀');
  assert.equal(TASK_TRACKS.fairy.tasks.find((entry) => entry.species === 'Mr. Mime').huntId, 'mrmime');
});

test('estado completo e deltas mantêm o progresso observado', () => {
  const tasks = taskMapFromState([{ id:'poison_nidoranf', p:286, c:0 }]);
  const result = applyTaskDelta(tasks, { u:[{ id:'poison_nidoranf', c:1, p:null }] });
  assert.equal(result.changed, true);
  assert.deepEqual(result.completions, [{ id:'poison_nidoranf', previousCompleted:0, completed:1 }]);
  assert.deepEqual(tasks.poison_nidoranf, { id:'poison_nidoranf', progress:null, completed:1 });
});

test('cadeia sequencial distingue concluída, ativa com 0 kills/faltam e bloqueada', () => {
  const emptyEntries = taskEntriesForTrack('water', {});
  assert.equal(emptyEntries[0].status, 'active');
  assert.equal(emptyEntries[0].progress, 0);
  assert.equal(emptyEntries[0].remaining, 500);
  assert.equal(emptyEntries[1].status, 'locked');

  const partialPoison = taskEntriesForTrack('poison', {
    poison_ekans: { id:'poison_ekans', progress:750, completed:1 },
    poison_grimer: { id:'poison_grimer', progress:750, completed:1 },
    poison_koffing: { id:'poison_koffing', progress:750, completed:1 },
    poison_nidoranf: { id:'poison_nidoranf', progress:286, completed:0 },
  });
  assert.equal(partialPoison[0].status, 'completed');
  assert.equal(partialPoison[0].remaining, 0);
  assert.equal(partialPoison[3].status, 'active');
  assert.equal(partialPoison[3].progress, 286);
  assert.equal(partialPoison[3].remaining, 464);
  assert.equal(partialPoison[4].status, 'locked');

  const afterFirst = taskEntriesForTrack('fire', {
    fire_charmander: { id:'fire_charmander', progress:null, completed:1 },
  });
  assert.equal(afterFirst[0].status, 'completed');
  assert.equal(afterFirst[1].status, 'active');
  assert.equal(afterFirst[1].progress, 0);
  assert.equal(afterFirst[1].remaining, 750);
  assert.equal(afterFirst[2].status, 'locked');
});

test('bônus conta somente trilhas de tipo inteiramente concluídas', () => {
  const states = {};
  for (const definition of TASK_TRACKS.water.tasks) states[definition.id] = { completed:1 };
  for (const definition of TASK_TRACKS.fire.tasks) states[definition.id] = { completed:1 };
  states[TASK_TRACKS.grass.tasks[0].id] = { completed:1 };
  assert.equal(completedTaskTrackCount(states), 2);
  delete states[TASK_TRACKS.water.tasks.at(-1).id];
  assert.equal(completedTaskTrackCount(states), 1);
});

test('buildReadLinkedTasksScript gera JS válido e mergeDomTaskSnapshot mescla corretamente', () => {
  const script = buildReadLinkedTasksScript();
  assert.doesNotThrow(() => new Function(`return (${script});`));
  assert.match(script, /\.tsk-win/);
  assert.match(script, /data-tab="all"/);
  assert.match(script, /data-element/);
  assert.match(script, /data-task/);
  assert.match(script, /\.msf-pager/);
  assert.match(script, /task-modal/);
  assert.match(script, /task-node-cell/);
  assert.match(script, /"aliases":\["Fogo","fire"\]/);
  const merged = mergeDomTaskSnapshot(
    { poison_ekans: { id:'poison_ekans', progress:750, completed:1 } },
    { poison_nidoranf: { id:'poison_nidoranf', progress:286, completed:0 } }
  );
  assert.equal(merged.poison_ekans.completed, 1);
  assert.equal(merged.poison_nidoranf.progress, 286);
});
