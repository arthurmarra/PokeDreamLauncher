'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createMatchupIndex } = require('../pokemon-effectiveness');
const { parsePokemonCombatSnapshot } = require('../community');
const combatSnapshot = require('../assets/pokemon-combat.json');
const {
  TASK_RUNNER_MODES,
  buildEquipPokemonScript,
  buildGoToTaskHuntScript,
  collectAccountPokemon,
  normalizeTaskRunnerMode,
  pickBestPokemonForTask,
  planTaskSequence,
  rankActiveXpTasks,
  resolveTrackTabAliases,
  scoreTaskForActiveXp,
} = require('../task-runner');

const combat = parsePokemonCombatSnapshot(combatSnapshot).combat;
const matchupIndex = createMatchupIndex(combat.matchups);

test('collectAccountPokemon une party, box e depot, deduplica e ignora workers', () => {
  const list = collectAccountPokemon({
    party: [10, 20],
    activeUid: 10,
    box: {
      10: { uid: 10, species: 'Graveler', level: 57, hp: 100 },
      20: { uid: 20, species: 'Butterfree', level: 30, hp: 0 },
      30: { uid: 30, species: 'Squirtle', level: 40 },
      40: { uid: 40, species: 'Machop', level: 50, workerProfession: 'miner' },
    },
    depot: {
      30: { uid: 30, species: 'Squirtle', level: 40 },
      50: { uid: 50, species: 'Blastoise', level: 80 },
    },
  });

  assert.equal(list.length, 4);
  assert.equal(list.find((p) => p.uid === 10).isActive, true);
  assert.equal(list.find((p) => p.uid === 10).location, 'party');
  assert.equal(list.find((p) => p.uid === 20).partyIndex, 1);
  assert.equal(list.find((p) => p.uid === 30).location, 'box');
  assert.equal(list.find((p) => p.uid === 50).location, 'depot');
  assert.equal(list.find((p) => p.uid === 40), undefined);
});

test('pickBestPokemonForTask prioriza vantagem de tipo, elegibilidade de nível e inclui depot', () => {
  const mons = collectAccountPokemon({
    party: [1],
    activeUid: 1,
    box: {
      1: { uid: 1, species: 'Graveler', level: 50, hp: 100 },
      2: { uid: 2, species: 'Squirtle', level: 5, hp: 100 },
    },
    depot: {
      3: { uid: 3, species: 'Blastoise', level: 60, hp: 100 },
    },
  });

  const geodudeTask = { id: 'rock_geodude', species: 'Geodude', requiredLevel: 1, target: 500 };
  const bestGeo = pickBestPokemonForTask(geodudeTask, mons, combat, matchupIndex);
  assert.equal(bestGeo.pokemon.species, 'Blastoise');
  assert.equal(bestGeo.pokemon.location, 'depot');
  assert.ok(bestGeo.multiplier > 1);

  const highReqTask = { id: 'rock_golem', species: 'Golem', requiredLevel: 55, target: 4000 };
  const bestGolem = pickBestPokemonForTask(highReqTask, mons, combat, matchupIndex);
  assert.equal(bestGolem.pokemon.species, 'Blastoise');
  assert.equal(bestGolem.meetsLevel, true);
});

test('planTaskSequence prioriza vantagem, mantém hunt atual em empate, respeita skip e allowSwitchPokemon', () => {
  const mons = collectAccountPokemon({
    party: [1, 2],
    activeUid: 1,
    box: {
      1: { uid: 1, species: 'Squirtle', level: 40, hp: 100 }, // water attacker
      2: { uid: 2, species: 'Pikachu', level: 40, hp: 100 }, // electric attacker
    },
  });

  const tracks = {
    normal: {
      id: 'normal', label: 'Normal', icon: '◉',
      activeTask: { id: 'normal_rattata', species: 'Rattata', displayName: 'Rattata', huntId: 'rattata', requiredLevel: 1, progress: 0, target: 500, remaining: 500, status: 'active' },
    },
    rock: {
      id: 'rock', label: 'Pedra', icon: '◆',
      activeTask: { id: 'rock_geodude', species: 'Geodude', displayName: 'Geodude', huntId: 'geodude', requiredLevel: 1, progress: 100, target: 500, remaining: 400, status: 'active' },
    },
    fire: {
      id: 'fire', label: 'Fogo', icon: '🔥',
      activeTask: { id: 'fire_charmander', species: 'Charmander', displayName: 'Charmander', huntId: 'charmander', requiredLevel: 10, progress: 600, target: 750, remaining: 150, status: 'active' },
    },
  };

  const plan = planTaskSequence({ tracks, pokemonList: mons, currentHunt: 'rattata', combat, matchupIndex });
  // Both Geodude (water vs rock/ground) and Charmander (water vs fire) are 1.75x in PokeDream.
  // Tie-breaker prefers fewer remaining kills (Charmander: 150 < Geodude: 400).
  assert.equal(plan.next.task.id, 'fire_charmander');
  assert.equal(plan.next.pokemon.species, 'Squirtle');
  assert.equal(plan.next.needsSwitch, false);
  assert.equal(plan.queue[1].task.id, 'rock_geodude');
  assert.equal(plan.queue[2].task.id, 'normal_rattata');

  // If already hunting Geodude and both are tied at 1.75x, keeps current hunt (Geodude)
  const stayCurrent = planTaskSequence({ tracks, pokemonList: mons, currentHunt: 'geodude', combat, matchupIndex });
  assert.equal(stayCurrent.next.task.id, 'rock_geodude');

  // With skipped fire_charmander, moves to rock_geodude
  const skipped = planTaskSequence({
    tracks, pokemonList: mons, currentHunt: 'rattata', combat, matchupIndex,
    skippedTasks: new Map([['fire_charmander', Infinity]]),
  });
  assert.equal(skipped.next.task.id, 'rock_geodude');

  // With allowSwitchPokemon: false, only uses active Squirtle
  const noSwitch = planTaskSequence({
    tracks: {
      water: {
        id: 'water', label: 'Água', icon: '💧',
        activeTask: { id: 'water_magikarp', species: 'Magikarp', displayName: 'Magikarp', huntId: 'magikarp', requiredLevel: 1, progress: 0, target: 500, remaining: 500, status: 'active' },
      },
    },
    pokemonList: mons, currentHunt: null, combat, matchupIndex, allowSwitchPokemon: false,
  });
  assert.equal(noSwitch.next.pokemon.species, 'Squirtle');
});

test('buildEquipPokemonScript e buildGoToTaskHuntScript geram JS sintaticamente válido', () => {
  for (const location of ['party', 'box', 'depot']) {
    const script = buildEquipPokemonScript({
      species: 'Squirtle',
      displayName: 'Squirtle',
      level: 27,
      shiny: false,
      location,
      partyIndex: location === 'party' ? 0 : -1,
      partySize: 6,
    });
    assert.doesNotThrow(() => new Function(`return (${script});`), `script inválido para ${location}`);
  }
  const goScript = buildGoToTaskHuntScript({
    trackLabel: 'Veneno',
    species: 'NidoranF',
    displayName: 'Nidoran♀',
  });
  assert.doesNotThrow(() => new Function(`return (${goScript});`));
  assert.match(goScript, /task-goto-hunt/);
});

test('normalizeTaskRunnerMode normaliza valores válidos e fallback para advantage', () => {
  assert.equal(normalizeTaskRunnerMode('xp'), TASK_RUNNER_MODES.XP);
  assert.equal(normalizeTaskRunnerMode('advantage'), TASK_RUNNER_MODES.ADVANTAGE);
  assert.equal(normalizeTaskRunnerMode('unknown'), TASK_RUNNER_MODES.ADVANTAGE);
  assert.equal(normalizeTaskRunnerMode(null), TASK_RUNNER_MODES.ADVANTAGE);
});

test('rankActiveXpTasks equilibra faixa de XP, dano causado e segurança para Wartortle Lv 35', () => {
  const tracks = {
    fire: {
      id: 'fire', label: 'Fogo', icon: '🔥',
      activeTask: { id: 'fire_growlithe', species: 'Growlithe', displayName: 'Growlithe', huntId: 'growlithe', requiredLevel: 30, progress: 0, target: 1250, remaining: 1250, status: 'active' },
    },
    ground: {
      id: 'ground', label: 'Terra', icon: '⛰',
      activeTask: { id: 'ground_rhyhorn', species: 'Rhyhorn', displayName: 'Rhyhorn', huntId: 'rhyhorn', requiredLevel: 30, progress: 0, target: 1250, remaining: 1250, status: 'active' },
    },
    lowfire: {
      id: 'lowfire', label: 'Fogo Baixo', icon: '🔥',
      activeTask: { id: 'fire_charmander', species: 'Charmander', displayName: 'Charmander', huntId: 'charmander', requiredLevel: 10, progress: 0, target: 750, remaining: 750, status: 'active' },
    },
    grass: {
      id: 'grass', label: 'Planta', icon: '🌿',
      activeTask: { id: 'grass_weepinbell', species: 'Weepinbell', displayName: 'Weepinbell', huntId: 'weepinbell', requiredLevel: 30, progress: 0, target: 1250, remaining: 1250, status: 'active' },
    },
    locked: {
      id: 'locked', label: 'Fogo Alto', icon: '🔥',
      activeTask: { id: 'fire_charmeleon', species: 'Charmeleon', displayName: 'Charmeleon', huntId: 'charmeleon', requiredLevel: 40, progress: 0, target: 1500, remaining: 1500, status: 'active' },
    },
  };

  const ranked = rankActiveXpTasks({
    tracks,
    activePokemon: { species: 'Wartortle', level: 35, shiny: false },
    combat,
    matchupIndex,
  });

  assert.equal(ranked.best.task.id, 'fire_growlithe');
  assert.equal(ranked.recommendations[0].task.id, 'fire_growlithe');
  assert.equal(ranked.recommendations[0].offenseMultiplier, 1.75);
  assert.equal(ranked.recommendations[0].defenseMultiplier, 0.5);
  assert.equal(ranked.recommendations[0].safety, 'very_safe');
  assert.equal(ranked.recommendations[0].scorePct, 100);

  assert.equal(ranked.recommendations[1].task.id, 'ground_rhyhorn');
  assert.equal(ranked.recommendations[1].offenseMultiplier, 1.75);
  assert.equal(ranked.recommendations[1].defenseMultiplier, 1);

  const charmander = ranked.recommendations.find((r) => r.task.id === 'fire_charmander');
  const weepinbell = ranked.recommendations.find((r) => r.task.id === 'grass_weepinbell');
  const charmeleon = ranked.recommendations.find((r) => r.task.id === 'fire_charmeleon');

  assert.ok(ranked.recommendations[1].rawScore > charmander.rawScore, 'Rhyhorn Lv 30 deve ficar acima de Charmander Lv 10');
  assert.ok(charmander.rawScore > weepinbell.rawScore, 'Charmander seguro deve ficar acima de Weepinbell arriscado');
  assert.equal(weepinbell.safety, 'risky');
  assert.equal(charmeleon.meetsLevel, false);
  assert.equal(charmeleon.safety, 'locked');
  assert.equal(charmeleon.scorePct, 0);
});

test('rankActiveXpTasks prioriza segurança sobre vantagem arriscada para Graveler Lv 57', () => {
  const tracks = {
    flying: {
      id: 'flying', label: 'Voador', icon: '✈',
      activeTask: { id: 'flying_fearow', species: 'Fearow', displayName: 'Fearow', huntId: 'fearow', requiredLevel: 50, progress: 0, target: 1800, remaining: 1800, status: 'active' },
    },
    ice: {
      id: 'ice', label: 'Gelo', icon: '❄',
      activeTask: { id: 'ice_delibird', species: 'Delibird', displayName: 'Delibird', huntId: 'delibird', requiredLevel: 50, progress: 0, target: 1800, remaining: 1800, status: 'active' },
    },
    bug: {
      id: 'bug', label: 'Inseto', icon: '🐛',
      activeTask: { id: 'bug_caterpie', species: 'Caterpie', displayName: 'Caterpie', huntId: 'caterpie', requiredLevel: 1, progress: 0, target: 500, remaining: 500, status: 'active' },
    },
  };

  const ranked = rankActiveXpTasks({
    tracks,
    activePokemon: { species: 'Graveler', level: 57, shiny: false },
    combat,
    matchupIndex,
  });

  assert.equal(ranked.best.task.id, 'flying_fearow');
  const fearow = ranked.recommendations.find((r) => r.task.id === 'flying_fearow');
  const delibird = ranked.recommendations.find((r) => r.task.id === 'ice_delibird');
  const caterpie = ranked.recommendations.find((r) => r.task.id === 'bug_caterpie');
  assert.ok(fearow.rawScore > delibird.rawScore);
  assert.ok(fearow.rawScore > caterpie.rawScore);
  assert.equal(delibird.safety, 'risky');
  assert.ok(delibird.defenseMultiplier > 1);
});

test('scoreTaskForActiveXp usa localXpPerHour como reforço suave sem sobrepor segurança', () => {
  const safeBase = scoreTaskForActiveXp({
    task: { species: 'Growlithe', requiredLevel: 30 },
    activePokemon: { species: 'Wartortle', level: 35 },
    combat,
    matchupIndex,
    localXpPerHour: 100000,
    maxLocalXpPerHour: 500000,
  });
  const safeHigh = scoreTaskForActiveXp({
    task: { species: 'Growlithe', requiredLevel: 30 },
    activePokemon: { species: 'Wartortle', level: 35 },
    combat,
    matchupIndex,
    localXpPerHour: 500000,
    maxLocalXpPerHour: 500000,
  });
  const riskyHigh = scoreTaskForActiveXp({
    task: { species: 'Weepinbell', requiredLevel: 30 },
    activePokemon: { species: 'Wartortle', level: 35 },
    combat,
    matchupIndex,
    localXpPerHour: 9999999,
    maxLocalXpPerHour: 9999999,
  });

  assert.ok(safeHigh.rawScore > safeBase.rawScore);
  assert.ok(safeBase.rawScore > riskyHigh.rawScore);
});

test('planTaskSequence em modo xp nunca troca Pokémon, respeita skip e aplica tolerância da hunt atual', () => {
  const mons = collectAccountPokemon({
    party: [1, 2],
    activeUid: 1,
    box: {
      1: { uid: 1, species: 'Wartortle', level: 35, hp: 100 },
      2: { uid: 2, species: 'Charizard', level: 80, hp: 100 },
    },
  });

  const tracks = {
    fire: {
      id: 'fire', label: 'Fogo', icon: '🔥',
      activeTask: { id: 'fire_growlithe', species: 'Growlithe', displayName: 'Growlithe', huntId: 'growlithe', requiredLevel: 30, progress: 0, target: 1250, remaining: 1250, status: 'active' },
    },
    ground: {
      id: 'ground', label: 'Terra', icon: '⛰',
      activeTask: { id: 'ground_rhyhorn', species: 'Rhyhorn', displayName: 'Rhyhorn', huntId: 'rhyhorn', requiredLevel: 30, progress: 0, target: 1250, remaining: 1250, status: 'active' },
    },
  };

  const plan = planTaskSequence({
    tracks,
    pokemonList: mons,
    currentHunt: 'rhyhorn',
    combat,
    matchupIndex,
    mode: TASK_RUNNER_MODES.XP,
    allowSwitchPokemon: true,
    localXpBySpecies: { Growlithe: 400000, Rhyhorn: 400000 },
  });

  assert.equal(plan.next.pokemon.species, 'Wartortle');
  assert.equal(plan.next.needsSwitch, false);
  assert.equal(plan.next.task.id, 'fire_growlithe');

  // When difference is within 8% tolerance (same tier, same offense/defense via local XP), keeps current hunt
  const stayTracks = {
    fireA: {
      id: 'fireA', label: 'Fogo', icon: '🔥',
      activeTask: { id: 'fire_growlithe', species: 'Growlithe', displayName: 'Growlithe', huntId: 'growlithe', requiredLevel: 30, progress: 0, target: 1250, remaining: 1250, status: 'active' },
    },
    fireB: {
      id: 'fireB', label: 'Fogo 2', icon: '🔥',
      activeTask: { id: 'fire_vulpix', species: 'Vulpix', displayName: 'Vulpix', huntId: 'vulpix', requiredLevel: 30, progress: 0, target: 1250, remaining: 1250, status: 'active' },
    },
  };
  const stayPlan = planTaskSequence({
    tracks: stayTracks,
    pokemonList: mons,
    currentHunt: 'vulpix',
    combat,
    matchupIndex,
    mode: TASK_RUNNER_MODES.XP,
    localXpBySpecies: { Growlithe: 500000, Vulpix: 480000 },
  });
  assert.equal(stayPlan.next.task.id, 'fire_vulpix');
  assert.equal(stayPlan.next.needsSwitch, false);

  const skippedPlan = planTaskSequence({
    tracks,
    pokemonList: mons,
    currentHunt: null,
    combat,
    matchupIndex,
    mode: TASK_RUNNER_MODES.XP,
    skippedTasks: new Map([['fire_growlithe', Infinity]]),
  });
  assert.equal(skippedPlan.next.task.id, 'ground_rhyhorn');
});

test('resolveTrackTabAliases e buildGoToTaskHuntScript suportam PT-BR e EN', () => {
  assert.deepEqual(resolveTrackTabAliases('fire', 'Fogo'), ['fogo', 'fire']);
  assert.deepEqual(resolveTrackTabAliases(undefined, 'Fogo'), ['fogo', 'fire']);
  assert.deepEqual(resolveTrackTabAliases('electric', ''), ['eletrico', 'electric']);
  assert.deepEqual(resolveTrackTabAliases(undefined, 'Água'), ['agua', 'water']);

  const goScript = buildGoToTaskHuntScript({
    trackId: 'fire',
    trackLabel: 'Fogo',
    taskId: 'fire_arcanine',
    species: 'Arcanine',
    displayName: 'Arcanine',
  });
  assert.doesNotThrow(() => new Function(`return (${goScript});`));
  assert.match(goScript, /"fogo"/);
  assert.match(goScript, /"fire"/);
  assert.match(goScript, /"taskId":"fire_arcanine"/);
  assert.match(goScript, /\.tsk-win/);
  assert.match(goScript, /data-element/);
  assert.match(goScript, /data-task/);
  assert.match(goScript, /\.tsk-fi/);
  assert.match(goScript, /data-act="hunt"/);
  assert.match(goScript, /\.tsk-hr/);

  const equipScript = buildEquipPokemonScript({ species: 'Squirtle', displayName: 'Squirtle', level: 27, location: 'party', partyIndex: 0, partySize: 1 });
  assert.doesNotThrow(() => new Function(`return (${equipScript});`));
  assert.match(equipScript, /\.sellmon-scrim:not\(\.msf-scrim\)/);
});
