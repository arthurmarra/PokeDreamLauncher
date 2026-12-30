'use strict';

const { effectivenessFor } = require('./pokemon-effectiveness');

const TASK_RUNNER_INTERVAL_MS = 4000;
const TASK_RUNNER_SWITCH_COOLDOWN_MS = 5000;
const TASK_RUNNER_NAV_COOLDOWN_MS = 10000;
const TASK_RUNNER_RETRY_COOLDOWN_MS = 20000;
const MAX_PARTY_SIZE = 6;
const TASK_RUNNER_MODES = Object.freeze({ ADVANTAGE: 'advantage', XP: 'xp' });

const TRACK_LABEL_ALIASES = Object.freeze({
  poison: Object.freeze(['veneno', 'poison']),
  water: Object.freeze(['agua', 'water']),
  flying: Object.freeze(['voador', 'flying']),
  normal: Object.freeze(['normal']),
  ground: Object.freeze(['terra', 'ground']),
  grass: Object.freeze(['planta', 'grass']),
  bug: Object.freeze(['inseto', 'bug']),
  psychic: Object.freeze(['psiquico', 'psychic']),
  fire: Object.freeze(['fogo', 'fire']),
  rock: Object.freeze(['pedra', 'rock']),
  electric: Object.freeze(['eletrico', 'electric']),
  fairy: Object.freeze(['fada', 'fairy']),
  fighting: Object.freeze(['lutador', 'fighting']),
  ice: Object.freeze(['gelo', 'ice']),
  steel: Object.freeze(['metal', 'steel']),
  dark: Object.freeze(['sombrio', 'dark']),
  ghost: Object.freeze(['fantasma', 'ghost']),
  dragon: Object.freeze(['dragao', 'dragon']),
});

function normTrackText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function resolveTrackTabAliases(trackId, trackLabel) {
  const idNorm = normTrackText(trackId);
  const labelNorm = normTrackText(trackLabel);
  const result = [];
  const add = (val) => {
    const n = normTrackText(val);
    if (n && !result.includes(n)) result.push(n);
  };

  if (idNorm && Object.prototype.hasOwnProperty.call(TRACK_LABEL_ALIASES, idNorm)) {
    for (const alias of TRACK_LABEL_ALIASES[idNorm]) add(alias);
  }
  if (labelNorm) {
    for (const aliases of Object.values(TRACK_LABEL_ALIASES)) {
      if (aliases.includes(labelNorm)) {
        for (const alias of aliases) add(alias);
      }
    }
  }
  add(labelNorm);
  add(idNorm);
  return result;
}

function normalizeTaskRunnerMode(mode) {
  return mode === TASK_RUNNER_MODES.XP ? TASK_RUNNER_MODES.XP : TASK_RUNNER_MODES.ADVANTAGE;
}

const COMBAT_ALIASES = Object.freeze({
  "Farfetch'd": 'Farfetchd',
  'Mr. Mime': 'MrMime',
  'Nidoran♀': 'NidoranF',
  'Nidoran♂': 'NidoranM',
  'Nidoran (F)': 'NidoranF',
  'Nidoran (M)': 'NidoranM',
  NidoranFemale: 'NidoranF',
  NidoranMale: 'NidoranM',
});

function canonicalCombatSpecies(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  return COMBAT_ALIASES[name] || name;
}

function collectAccountPokemon({ box, depot, party, activeUid } = {}) {
  const result = [];
  const seen = new Set();
  const boxMap = box && typeof box === 'object' ? box : {};
  const depotMap = depot && typeof depot === 'object' ? depot : {};
  const partyList = Array.isArray(party) ? party : [];
  const activeKey = activeUid != null ? String(activeUid) : null;

  const pushEntry = (raw, location, partyIndex) => {
    if (!raw || raw.uid == null || !raw.species) return;
    if (raw.workerProfession) return;
    const key = String(raw.uid);
    if (seen.has(key)) return;
    seen.add(key);
    const inParty = partyIndex >= 0;
    const isActive = activeKey != null && key === activeKey;
    result.push({
      uid: raw.uid,
      species: String(raw.species),
      combatSpecies: canonicalCombatSpecies(raw.species),
      level: Math.max(1, Number(raw.level) || 1),
      hp: raw.hp == null ? null : Number(raw.hp),
      shiny: raw.shiny === true,
      potential: Math.max(0, Number(raw.potential) || 0),
      essence: raw.essence || null,
      location: inParty ? 'party' : location,
      inParty,
      partyIndex,
      isActive,
    });
  };

  for (let i = 0; i < partyList.length; i++) {
    const uid = partyList[i];
    if (uid == null) continue;
    const raw = boxMap[uid] || depotMap[uid];
    if (raw) pushEntry(raw, 'party', i);
  }
  for (const raw of Object.values(boxMap)) {
    pushEntry(raw, 'box', -1);
  }
  for (const raw of Object.values(depotMap)) {
    pushEntry(raw, 'depot', -1);
  }

  return result;
}

const LOCATION_RANK = Object.freeze({ active: 4, party: 3, box: 2, depot: 1 });

function locationRank(mon) {
  if (!mon) return 0;
  if (mon.isActive) return LOCATION_RANK.active;
  return LOCATION_RANK[mon.location] || 0;
}

function pokemonCombatInfo(species, combat) {
  if (!combat || !combat.pokemon || typeof combat.pokemon !== 'object') return null;
  const key = canonicalCombatSpecies(species);
  return combat.pokemon[key] || null;
}

function pickBestPokemonForTask(task, pokemonList, combat, matchupIndex) {
  const list = Array.isArray(pokemonList) ? pokemonList : [];
  if (!task || !list.length) return null;

  const defender = pokemonCombatInfo(task.species, combat);
  const scored = list.map((mon) => {
    const attacker = pokemonCombatInfo(mon.combatSpecies || mon.species, combat);
    let multiplier = 1;
    let attackType = attacker ? attacker.attackType : null;
    if (attacker && defender && matchupIndex && typeof effectivenessFor === 'function') {
      const eff = effectivenessFor(attacker.attackType, defender.types, matchupIndex);
      if (eff && Number.isFinite(Number(eff.multiplier))) multiplier = Number(eff.multiplier);
    }
    const meetsLevel = task.requiredLevel == null || mon.level >= Number(task.requiredLevel);
    const isAlive = !mon.inParty || mon.hp == null || mon.hp > 0;
    const hasAdvantage = multiplier > 1;
    return {
      pokemon: mon,
      multiplier,
      hasAdvantage,
      meetsLevel,
      isAlive,
      attackType,
    };
  });

  scored.sort((a, b) => {
    if (a.meetsLevel !== b.meetsLevel) return a.meetsLevel ? -1 : 1;
    if (a.isAlive !== b.isAlive) return a.isAlive ? -1 : 1;
    if (a.hasAdvantage !== b.hasAdvantage) return a.hasAdvantage ? -1 : 1;
    if (a.multiplier !== b.multiplier) return b.multiplier - a.multiplier;
    const levelDiff = Math.abs(a.pokemon.level - b.pokemon.level);
    if (levelDiff <= 2) {
      const locDiff = locationRank(b.pokemon) - locationRank(a.pokemon);
      if (locDiff !== 0) return locDiff;
    }
    if (a.pokemon.level !== b.pokemon.level) return b.pokemon.level - a.pokemon.level;
    const locDiff = locationRank(b.pokemon) - locationRank(a.pokemon);
    if (locDiff !== 0) return locDiff;
    if (a.pokemon.potential !== b.pokemon.potential) return b.pokemon.potential - a.pokemon.potential;
    if (a.pokemon.shiny !== b.pokemon.shiny) return a.pokemon.shiny ? -1 : 1;
    return 0;
  });

  return scored[0] || null;
}

function isTaskSkipped(skippedTasks, taskId, monLevel) {
  if (!skippedTasks || !taskId) return false;
  let lockedAt = undefined;
  if (skippedTasks instanceof Map) {
    if (!skippedTasks.has(taskId)) return false;
    lockedAt = skippedTasks.get(taskId);
  } else if (typeof skippedTasks === 'object') {
    if (!Object.prototype.hasOwnProperty.call(skippedTasks, taskId)) return false;
    lockedAt = skippedTasks[taskId];
  } else {
    return false;
  }
  if (lockedAt === Infinity || lockedAt === true || lockedAt == null) return true;
  return Number(monLevel) <= Number(lockedAt);
}

function computeDefenseMultiplier(defenderCombat, attackerCombat, matchupIndex) {
  const wildAttackType = defenderCombat
    && (defenderCombat.attackType || (Array.isArray(defenderCombat.types) ? defenderCombat.types[0] : null));
  if (!wildAttackType || !attackerCombat || !Array.isArray(attackerCombat.types) || !attackerCombat.types.length) {
    return 1;
  }
  if (!matchupIndex || typeof effectivenessFor !== 'function') return 1;
  const eff = effectivenessFor(wildAttackType, attackerCombat.types, matchupIndex);
  return eff && Number.isFinite(Number(eff.multiplier)) ? Number(eff.multiplier) : 1;
}

function offenseFactorFor(mult) {
  if (mult >= 1.75) return 1.75;
  if (mult >= 1.5) return 1.50;
  if (mult >= 1.0) return 1.00;
  if (mult >= 0.75) return 0.65;
  if (mult >= 0.5) return 0.40;
  return 0.20;
}

function defenseFactorFor(mult) {
  if (mult <= 0.25) return 1.22;
  if (mult <= 0.5) return 1.16;
  if (mult <= 0.75) return 1.08;
  if (mult <= 1.0) return 1.00;
  if (mult <= 1.5) return 0.62;
  return 0.42;
}

function scoreTaskForActiveXp({
  task,
  activePokemon,
  combat = null,
  matchupIndex = null,
  localXpPerHour = null,
  maxLocalXpPerHour = 0,
} = {}) {
  const attacker = activePokemon
    ? pokemonCombatInfo(activePokemon.combatSpecies || activePokemon.species, combat)
    : null;
  const defender = task ? pokemonCombatInfo(task.species, combat) : null;

  let offenseMultiplier = 1;
  const attackType = attacker ? attacker.attackType : null;
  if (attacker && defender && matchupIndex && typeof effectivenessFor === 'function') {
    const eff = effectivenessFor(attacker.attackType, defender.types, matchupIndex);
    if (eff && Number.isFinite(Number(eff.multiplier))) offenseMultiplier = Number(eff.multiplier);
  }
  const defenseMultiplier = computeDefenseMultiplier(defender, attacker, matchupIndex);

  const requiredLevel = task && task.requiredLevel != null ? Number(task.requiredLevel) : 1;
  const activeLevel = Math.max(1, Number(activePokemon && activePokemon.level) || 1);
  const levelDelta = activeLevel - requiredLevel;
  const meetsLevel = !task || task.requiredLevel == null || activeLevel >= Number(task.requiredLevel);

  const offenseFactor = offenseFactorFor(offenseMultiplier);
  const defenseFactor = defenseFactorFor(defenseMultiplier);
  const tierXp = 15 + requiredLevel * 2.2 + (requiredLevel * requiredLevel) * 0.015;

  let comfortFactor = 1.0;
  if (!meetsLevel) {
    comfortFactor = 0;
  } else if (levelDelta < 5 && defenseMultiplier >= 1.5) {
    comfortFactor = 0.65;
  } else if (levelDelta < 3 && defenseMultiplier >= 1.0 && offenseMultiplier <= 1.0) {
    comfortFactor = 0.85;
  } else if (levelDelta >= 5 && levelDelta <= 18) {
    comfortFactor = 1.06;
  } else if (levelDelta > 25) {
    comfortFactor = 0.90;
  }

  let localXpFactor = 1;
  const safeLocalXp = Number(localXpPerHour);
  const safeMaxLocalXp = Number(maxLocalXpPerHour);
  if (safeLocalXp > 0 && safeMaxLocalXp > 0 && offenseMultiplier >= 1 && defenseMultiplier <= 1) {
    localXpFactor = 1 + Math.min(0.12, (safeLocalXp / safeMaxLocalXp) * 0.12);
  }

  const rawScore = meetsLevel
    ? Math.round(tierXp * offenseFactor * defenseFactor * comfortFactor * localXpFactor * 100) / 100
    : 0;

  let safety = 'slow';
  if (!meetsLevel) {
    safety = 'locked';
  } else if (defenseMultiplier > 1 || (levelDelta < 3 && defenseMultiplier >= 1 && offenseMultiplier < 1)) {
    safety = 'risky';
  } else if (defenseMultiplier < 1 && offenseMultiplier >= 1.5) {
    safety = 'very_safe';
  } else if (defenseMultiplier <= 1 && offenseMultiplier >= 1) {
    safety = 'safe';
  }

  let verdict = 'Equilibrado';
  if (!meetsLevel) {
    verdict = 'Nível insuficiente';
  } else if (offenseMultiplier >= 1.5 && defenseMultiplier < 1 && levelDelta <= 22) {
    verdict = 'Ideal · Rápido e seguro';
  } else if (offenseMultiplier >= 1.5 && defenseMultiplier <= 1 && levelDelta <= 22) {
    verdict = 'Ótima XP · Seguro';
  } else if (offenseMultiplier >= 1.5 && defenseMultiplier <= 1 && levelDelta > 22) {
    verdict = 'Fácil · XP menor';
  } else if (offenseMultiplier >= 1 && defenseMultiplier < 1 && levelDelta <= 22) {
    verdict = 'Estável · Resiste bem';
  } else if (defenseMultiplier > 1) {
    verdict = `Arriscado · Apanha ${defenseMultiplier}×`;
  } else if (offenseMultiplier < 1) {
    verdict = 'Lento · Dano reduzido';
  }

  return {
    offenseMultiplier,
    defenseMultiplier,
    attackType,
    requiredLevel,
    activeLevel,
    levelDelta,
    meetsLevel,
    rawScore,
    safety,
    verdict,
  };
}

function rankActiveXpTasks({
  tracks,
  activePokemon,
  currentHunt = null,
  combat = null,
  matchupIndex = null,
  localXpBySpecies = null,
  skippedTasks = null,
  preferCurrentTolerance = 0,
} = {}) {
  if (!activePokemon || !activePokemon.species) {
    return { activePokemon: null, best: null, recommendations: [] };
  }

  const active = {
    ...activePokemon,
    combatSpecies: canonicalCombatSpecies(activePokemon.species),
    level: Math.max(1, Number(activePokemon.level) || 1),
    isActive: true,
  };

  const trackList = tracks && typeof tracks === 'object' ? Object.values(tracks) : [];
  const currentHuntNorm = currentHunt == null ? '' : String(currentHunt).toLowerCase();
  const xpMap = localXpBySpecies && typeof localXpBySpecies === 'object' ? localXpBySpecies : null;

  const entries = [];
  let maxLocalXpPerHour = 0;

  trackList.forEach((track, order) => {
    const activeTask = track && track.activeTask
      ? track.activeTask
      : (track && Array.isArray(track.tasks) ? track.tasks.find((entry) => entry.status === 'active') : null);
    if (!activeTask) return;
    if (isTaskSkipped(skippedTasks, activeTask.id, active.level)) return;

    const canonical = canonicalCombatSpecies(activeTask.species);
    const rawXp = xpMap ? (Number(xpMap[canonical]) || Number(xpMap[activeTask.species]) || 0) : 0;
    const localXpPerHour = rawXp > 0 ? Math.round(rawXp) : null;
    const meetsLevel = activeTask.requiredLevel == null || active.level >= Number(activeTask.requiredLevel);
    if (meetsLevel && localXpPerHour && localXpPerHour > maxLocalXpPerHour) {
      maxLocalXpPerHour = localXpPerHour;
    }

    const remaining = activeTask.remaining != null
      ? Math.max(0, Number(activeTask.remaining))
      : Math.max(0, (Number(activeTask.target) || 0) - (Number(activeTask.progress) || 0));
    const isCurrentHunt = currentHuntNorm !== ''
      && String(activeTask.huntId || '').toLowerCase() === currentHuntNorm;

    entries.push({
      order,
      trackId: track.id,
      trackLabel: track.label,
      trackIcon: track.icon,
      task: activeTask,
      remaining,
      isCurrentHunt,
      localXpPerHour,
    });
  });

  const scored = entries.map((entry) => {
    const score = scoreTaskForActiveXp({
      task: entry.task,
      activePokemon: active,
      combat,
      matchupIndex,
      localXpPerHour: entry.localXpPerHour,
      maxLocalXpPerHour,
    });
    return {
      ...entry,
      ...score,
    };
  });

  scored.sort((a, b) => {
    if (a.meetsLevel !== b.meetsLevel) return a.meetsLevel ? -1 : 1;
    const maxScore = Math.max(a.rawScore, b.rawScore, 1);
    const relDiff = Math.abs(b.rawScore - a.rawScore) / maxScore;
    if (relDiff > 0.005) return b.rawScore - a.rawScore;
    if (a.isCurrentHunt !== b.isCurrentHunt) return a.isCurrentHunt ? -1 : 1;
    if (a.offenseMultiplier !== b.offenseMultiplier) return b.offenseMultiplier - a.offenseMultiplier;
    if (a.defenseMultiplier !== b.defenseMultiplier) return a.defenseMultiplier - b.defenseMultiplier;
    if (a.remaining !== b.remaining) return a.remaining - b.remaining;
    return a.order - b.order;
  });

  const topEligible = scored.find((item) => item.meetsLevel) || null;
  if (preferCurrentTolerance > 0 && topEligible && !topEligible.isCurrentHunt) {
    const currentIdx = scored.findIndex(
      (item) => item.isCurrentHunt && item.meetsLevel && item.safety !== 'risky'
    );
    if (currentIdx > 0 && scored[currentIdx].rawScore >= topEligible.rawScore * (1 - preferCurrentTolerance)) {
      const [currentItem] = scored.splice(currentIdx, 1);
      scored.unshift(currentItem);
    }
  }

  const topRaw = topEligible ? topEligible.rawScore : 0;
  const recommendations = scored.map(({ order: _o, ...item }) => ({
    ...item,
    scorePct: topRaw > 0 && item.meetsLevel
      ? Math.max(1, Math.min(100, Math.round((item.rawScore / topRaw) * 100)))
      : 0,
  }));

  return {
    activePokemon: active,
    best: recommendations.find((item) => item.meetsLevel) || null,
    recommendations,
  };
}

function planTaskSequence({
  tracks,
  pokemonList,
  currentHunt = null,
  combat = null,
  matchupIndex = null,
  skippedTasks = null,
  allowSwitchPokemon = true,
  mode = TASK_RUNNER_MODES.ADVANTAGE,
  localXpBySpecies = null,
} = {}) {
  const allPokemon = Array.isArray(pokemonList) ? pokemonList : [];

  if (normalizeTaskRunnerMode(mode) === TASK_RUNNER_MODES.XP) {
    const activeMon = allPokemon.find((mon) => mon.isActive) || allPokemon[0] || null;
    if (!activeMon) return { next: null, queue: [] };
    const ranked = rankActiveXpTasks({
      tracks,
      activePokemon: activeMon,
      currentHunt,
      combat,
      matchupIndex,
      localXpBySpecies,
      skippedTasks,
      preferCurrentTolerance: 0.08,
    });
    const queue = ranked.recommendations.map((item) => ({
      trackId: item.trackId,
      trackLabel: item.trackLabel,
      trackIcon: item.trackIcon,
      task: item.task,
      remaining: item.remaining,
      pokemon: activeMon,
      multiplier: item.offenseMultiplier,
      offenseMultiplier: item.offenseMultiplier,
      defenseMultiplier: item.defenseMultiplier,
      attackType: item.attackType,
      hasAdvantage: item.offenseMultiplier > 1,
      meetsLevel: item.meetsLevel,
      isCurrentHunt: item.isCurrentHunt,
      needsSwitch: false,
      rawScore: item.rawScore,
      scorePct: item.scorePct,
      safety: item.safety,
      verdict: item.verdict,
      levelDelta: item.levelDelta,
      localXpPerHour: item.localXpPerHour,
    }));
    return {
      next: queue[0] || null,
      queue,
    };
  }

  const trackList = tracks && typeof tracks === 'object' ? Object.values(tracks) : [];
  const activeOnly = allPokemon.filter((mon) => mon.isActive);
  const candidatePool = allowSwitchPokemon
    ? allPokemon
    : (activeOnly.length ? activeOnly : allPokemon.slice(0, 1));
  const currentHuntNorm = currentHunt == null ? '' : String(currentHunt).toLowerCase();

  const queue = [];
  trackList.forEach((track, order) => {
    const activeTask = track && track.activeTask
      ? track.activeTask
      : (track && Array.isArray(track.tasks) ? track.tasks.find((entry) => entry.status === 'active') : null);
    if (!activeTask) return;

    const best = pickBestPokemonForTask(activeTask, candidatePool, combat, matchupIndex);
    const chosenLevel = best && best.pokemon ? best.pokemon.level : 0;
    if (isTaskSkipped(skippedTasks, activeTask.id, chosenLevel)) return;

    const remaining = activeTask.remaining != null
      ? Math.max(0, Number(activeTask.remaining))
      : Math.max(0, (Number(activeTask.target) || 0) - (Number(activeTask.progress) || 0));
    const isCurrentHunt = currentHuntNorm !== ''
      && String(activeTask.huntId || '').toLowerCase() === currentHuntNorm;

    queue.push({
      order,
      trackId: track.id,
      trackLabel: track.label,
      trackIcon: track.icon,
      task: activeTask,
      remaining,
      pokemon: best ? best.pokemon : null,
      multiplier: best ? best.multiplier : 1,
      attackType: best ? best.attackType : null,
      hasAdvantage: best ? best.hasAdvantage : false,
      meetsLevel: best ? best.meetsLevel : false,
      isCurrentHunt,
      needsSwitch: !!(best && best.pokemon && !best.pokemon.isActive),
    });
  });

  queue.sort((a, b) => {
    if (a.meetsLevel !== b.meetsLevel) return a.meetsLevel ? -1 : 1;
    if (a.hasAdvantage !== b.hasAdvantage) return a.hasAdvantage ? -1 : 1;
    if (a.multiplier !== b.multiplier) return b.multiplier - a.multiplier;
    if (a.isCurrentHunt !== b.isCurrentHunt) return a.isCurrentHunt ? -1 : 1;
    if (a.remaining !== b.remaining) return a.remaining - b.remaining;
    const reqA = Number(a.task.requiredLevel) || 0;
    const reqB = Number(b.task.requiredLevel) || 0;
    if (reqA !== reqB) return reqA - reqB;
    return a.order - b.order;
  });

  return {
    next: queue[0] || null,
    queue: queue.map(({ order: _o, ...item }) => item),
  };
}

function buildEquipPokemonScript({ species, displayName, level, shiny, location, partyIndex, partySize } = {}) {
  const cfg = {
    species: String(species || ''),
    displayName: String(displayName || species || ''),
    level: Math.max(1, Number(level) || 1),
    shiny: shiny === true,
    location: location || 'box',
    partyIndex: Number.isInteger(partyIndex) ? partyIndex : -1,
    partySize: Math.max(0, Number(partySize) || 0),
    maxParty: MAX_PARTY_SIZE,
  };

  return `(async () => {
    const cfg = ${JSON.stringify(cfg)};
    const norm = (s) => String(s || '').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/\\s+/g, ' ').trim().toLowerCase();
    const normName = (s) => norm(s)
      .replace(/^\\+\\d+\\s*/, '')
      .replace(/\\(f\\)/g, '♀')
      .replace(/\\(m\\)/g, '♂')
      .replace(/[^a-z0-9♀♂]/g, '');
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const waitFor = async (fn, timeoutMs, stepMs = 60) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const value = fn();
        if (value) return value;
        await sleep(stepMs);
      }
      return null;
    };
    const isVisible = (el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const setInputVal = (el, val) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      if (setter) setter.call(el, String(val));
      else el.value = String(val);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const triggerContextMenu = (el) => {
      const r = el.getBoundingClientRect();
      const ev = new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        button: 2,
        clientX: Math.round(r.left + r.width / 2),
        clientY: Math.round(r.top + r.height / 2),
      });
      el.dispatchEvent(ev);
    };
    const parseLevel = (slotEl) => {
      const lvlEl = slotEl && slotEl.querySelector('.box-slot-level');
      if (!lvlEl) return 0;
      const digits = String(lvlEl.textContent || '').replace(/\\D+/g, '');
      return digits ? parseInt(digits, 10) : 0;
    };
    const slotName = (slotEl) => {
      if (!slotEl) return '';
      const nameEl = slotEl.querySelector('.box-slot-name');
      if (nameEl) return normName(nameEl.textContent);
      const img = slotEl.querySelector('img.mon-slot-img');
      return normName(img ? img.getAttribute('alt') : '');
    };
    const targetNames = [normName(cfg.species), normName(cfg.displayName)].filter(Boolean);
    const matchesTarget = (name) => targetNames.some((t) => name === t || (t.length >= 4 && name.includes(t)));
    const partyCells = () => Array.from(document.querySelectorAll('.spellbar-party .spellbar-party-cell:not(.spellbar-party-presets)'));
    const boxPartyFilled = () => Array.from(document.querySelectorAll('.box-win [data-party-slot].mon-slot.filled'));
    const closeMenu = () => {
      if (document.querySelector('.slot-menu')) {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      }
    };
    const openToolWindow = async (toolId, winSel) => {
      if (document.querySelector(winSel)) return true;
      const direct = Array.from(document.querySelectorAll('button[data-tool-id="' + toolId + '"]')).find(isVisible);
      if (direct) {
        direct.click();
      } else {
        const menuBtn = Array.from(document.querySelectorAll('button[data-menu-id="pokemon"], button[data-tour-members~="' + toolId + '"]')).find(isVisible);
        if (!menuBtn) return false;
        menuBtn.click();
        const item = await waitFor(
          () => Array.from(document.querySelectorAll('.toolbar-menu-item[data-tool-id="' + toolId + '"], button[data-tool-id="' + toolId + '"]')).find(isVisible),
          1500
        );
        if (!item) return false;
        item.click();
      }
      return !!(await waitFor(() => document.querySelector(winSel), 2200));
    };
    const closeToolWindow = async (winSel) => {
      const win = document.querySelector(winSel);
      if (!win) return;
      const closeBtn = win.querySelector('.float-close, .modal-close');
      if (closeBtn) {
        closeBtn.click();
        await sleep(80);
      }
    };
    const clickMenuAction = async (matcher) => {
      const menu = await waitFor(() => document.querySelector('.slot-menu.pokemon, .slot-menu'), 1200);
      if (!menu) return false;
      const btn = Array.from(menu.querySelectorAll('.slot-menu-item:not(:disabled)')).find((el) => matcher(norm(el.textContent)));
      if (!btn) { closeMenu(); return false; }
      btn.click();
      await sleep(180);
      return true;
    };
    const scoreSlot = (el) => {
      let s = 0;
      const nm = slotName(el);
      if (targetNames.includes(nm)) s += 1000;
      else if (matchesTarget(nm)) s += 400;
      else return -1;
      const lv = parseLevel(el);
      if (lv === cfg.level) s += 500;
      else s -= Math.min(200, Math.abs(lv - cfg.level));
      if (el.classList.contains('shiny') === cfg.shiny) s += 100;
      return s;
    };
    const pickBestSlot = (slots) => {
      let best = null;
      let bestScore = -1;
      for (const el of slots) {
        const sc = scoreSlot(el);
        if (sc > bestScore) { bestScore = sc; best = el; }
      }
      return best;
    };

    if (!document.querySelector('.toolbar')) return { ok: false, reason: 'not_in_game' };
    if (document.querySelector('.sellmon-scrim:not(.msf-scrim), .confirm-dialog-card')) return { ok: false, reason: 'busy_dialog' };

    const wasBoxOpen = !!document.querySelector('.box-win');
    const wasDepotOpen = !!document.querySelector('.depot-win');
    let openedBox = false;
    let openedDepot = false;

    try {
      // Path 1: already in party
      if (cfg.location === 'party') {
        const cells = partyCells();
        const cell = cfg.partyIndex >= 0 && cfg.partyIndex < cells.length
          ? cells[cfg.partyIndex]
          : cells.find((el) => matchesTarget(normName(el.getAttribute('aria-label'))));
        if (cell) {
          if (cell.classList.contains('active')) return { ok: true, alreadyActive: true, method: 'spellbar' };
          if (cell.getAttribute('aria-disabled') !== 'true') {
            cell.click();
            const activated = await waitFor(() => cell.classList.contains('active'), 1600);
            if (activated) return { ok: true, method: 'spellbar' };
          }
        }
        // Fallback through Box window party row
        if (!wasBoxOpen) {
          if (!(await openToolWindow('box', '.box-win'))) return { ok: false, reason: 'box_open_timeout' };
          openedBox = true;
        }
        const slotEl = await waitFor(() => {
          const all = boxPartyFilled();
          return cfg.partyIndex >= 0
            ? all.find((el) => Number(el.getAttribute('data-party-slot')) === cfg.partyIndex)
            : pickBestSlot(all);
        }, 1200);
        if (!slotEl) return { ok: false, reason: 'party_slot_not_found' };
        if (slotEl.classList.contains('active')) return { ok: true, alreadyActive: true, method: 'box' };
        triggerContextMenu(slotEl);
        const putOk = await clickMenuAction((t) => (t.includes('campo') || t.includes('put in field')));
        if (!putOk) {
          slotEl.click();
          await sleep(250);
        }
        const okActive = await waitFor(() => slotEl.classList.contains('active'), 1400);
        return okActive ? { ok: true, method: 'box_party' } : { ok: false, reason: 'switch_failed' };
      }

      // Path 2: in box or depot -> ensure party has a free slot first
      const ensurePartyRoom = async () => {
        const count = Math.max(cfg.partySize, partyCells().length);
        if (count < cfg.maxParty) return true;
        if (!document.querySelector('.box-win')) {
          if (!(await openToolWindow('box', '.box-win'))) return false;
          openedBox = true;
        }
        const filled = boxPartyFilled().filter((el) => !el.classList.contains('active'));
        const victim = filled[filled.length - 1];
        if (!victim) return false;
        const beforeCount = boxPartyFilled().length;
        triggerContextMenu(victim);
        const removed = await clickMenuAction(
          (t) => ((t.includes('remover') && t.includes('equipe')) || (t.includes('remove') && t.includes('party')))
            && !t.includes('armazenar') && !t.includes('depositar') && !t.includes('vender')
        );
        if (!removed) return false;
        return !!(await waitFor(() => boxPartyFilled().length < beforeCount, 1800));
      };

      const hasRoom = await ensurePartyRoom();
      if (!hasRoom) return { ok: false, reason: 'party_full' };

      if (cfg.location === 'box') {
        if (!document.querySelector('.box-win')) {
          if (!(await openToolWindow('box', '.box-win'))) return { ok: false, reason: 'box_open_timeout' };
          openedBox = true;
        }
        const boxWin = document.querySelector('.box-win');
        if (boxWin && boxWin.classList.contains('box-win-team')) {
          const expandBtn = Array.from(boxWin.querySelectorAll('button')).find((b) => /mostrar|exibir|mochila|grid|show|bag/i.test(norm(b.textContent)));
          if (expandBtn) { expandBtn.click(); await sleep(180); }
        }
        const searchInput = document.querySelector('.box-win input.box-find-input');
        if (searchInput) {
          setInputVal(searchInput, cfg.displayName || cfg.species);
          await sleep(180);
        }
        const beforeParty = boxPartyFilled().length;
        const candidate = await waitFor(() => {
          const pool = Array.from(document.querySelectorAll('.box-win .box-pool .mon-slot.filled'));
          return pickBestSlot(pool);
        }, 1200);
        if (!candidate) return { ok: false, reason: 'box_mon_not_found' };
        triggerContextMenu(candidate);
        const added = await clickMenuAction(
          (t) => (t.includes('adicionar') && t.includes('equipe')) || (t.includes('add') && t.includes('party'))
        );
        if (!added) return { ok: false, reason: 'add_to_party_failed' };
        await waitFor(() => boxPartyFilled().length > beforeParty, 1800);
        if (searchInput) { setInputVal(searchInput, ''); await sleep(100); }

        const partyTarget = await waitFor(() => {
          const candidates = boxPartyFilled().filter((el) => !el.classList.contains('active'));
          return pickBestSlot(candidates) || candidates[candidates.length - 1] || null;
        }, 1400);
        if (!partyTarget) return { ok: false, reason: 'party_target_missing' };
        partyTarget.click();
        const activeNow = await waitFor(() => partyTarget.classList.contains('active'), 1500);
        if (!activeNow) {
          triggerContextMenu(partyTarget);
          await clickMenuAction((t) => t.includes('campo') || t.includes('put in field'));
        }
        return { ok: true, method: 'box_equip' };
      }

      if (cfg.location === 'depot') {
        if (openedBox) { await closeToolWindow('.box-win'); openedBox = false; }
        if (!document.querySelector('.depot-win')) {
          if (!(await openToolWindow('depot', '.depot-win'))) return { ok: false, reason: 'depot_open_timeout' };
          openedDepot = true;
        }
        const searchInput = document.querySelector('.depot-win input.box-find-input');
        if (searchInput) {
          setInputVal(searchInput, cfg.displayName || cfg.species);
          await sleep(200);
        }
        const beforeSpellbar = partyCells().length;
        const candidate = await waitFor(() => {
          const slots = Array.from(document.querySelectorAll('.depot-win .depot-slot.filled'));
          return pickBestSlot(slots);
        }, 1400);
        if (!candidate) return { ok: false, reason: 'depot_mon_not_found' };
        triggerContextMenu(candidate);
        const added = await clickMenuAction(
          (t) => (t.includes('adicionar') && t.includes('equipe')) || (t.includes('add') && t.includes('party'))
        );
        if (!added) return { ok: false, reason: 'depot_add_failed' };
        await waitFor(() => partyCells().length > beforeSpellbar, 1800);
        if (searchInput) { setInputVal(searchInput, ''); await sleep(100); }
        if (openedDepot && !wasDepotOpen) { await closeToolWindow('.depot-win'); openedDepot = false; }

        const cell = await waitFor(() => {
          const cells = partyCells().filter((el) => !el.classList.contains('active'));
          return cells.find((el) => matchesTarget(normName(el.getAttribute('aria-label')))) || null;
        }, 1500);
        if (cell && cell.getAttribute('aria-disabled') !== 'true') {
          cell.click();
          await waitFor(() => cell.classList.contains('active'), 1500);
        }
        return { ok: true, method: 'depot_equip' };
      }

      return { ok: false, reason: 'unknown_location' };
    } catch (err) {
      return { ok: false, reason: 'script_error', error: err && err.message ? err.message : String(err) };
    } finally {
      try { closeMenu(); } catch {}
      try { if (openedDepot && !wasDepotOpen) await closeToolWindow('.depot-win'); } catch {}
      try { if (openedBox && !wasBoxOpen) await closeToolWindow('.box-win'); } catch {}
    }
  })()`;
}

function buildGoToTaskHuntScript({ trackId, trackLabel, taskId, species, displayName } = {}) {
  const trackLabels = resolveTrackTabAliases(trackId, trackLabel);
  let resolvedTrackId = normTrackText(trackId);
  if (!resolvedTrackId) {
    const labelNorm = normTrackText(trackLabel);
    if (labelNorm) {
      for (const [id, aliases] of Object.entries(TRACK_LABEL_ALIASES)) {
        if (aliases.includes(labelNorm)) {
          resolvedTrackId = id;
          break;
        }
      }
    }
  }
  const cfg = {
    trackId: resolvedTrackId,
    trackLabel: String(trackLabel || ''),
    trackLabels,
    taskId: String(taskId || ''),
    species: String(species || ''),
    displayName: String(displayName || species || ''),
  };

  return `(async () => {
    const cfg = ${JSON.stringify(cfg)};
    const norm = (s) => String(s || '').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/\\s+/g, ' ').trim().toLowerCase();
    const normName = (s) => norm(s)
      .replace(/\\(f\\)/g, '♀')
      .replace(/\\(m\\)/g, '♂')
      .replace(/[^a-z0-9♀♂]/g, '');
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const waitFor = async (fn, timeoutMs, stepMs = 55) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const value = fn();
        if (value) return value;
        await sleep(stepMs);
      }
      return null;
    };
    const isVisible = (el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };

    if (!document.querySelector('.toolbar') && !document.querySelector('.tsk-win, .task-modal')) {
      return { ok: false, reason: 'not_in_game' };
    }

    const wasOpen = !!document.querySelector('.tsk-win, .task-modal');
    let menuOpenedByUs = false;
    const targetTracks = Array.from(new Set(
      (Array.isArray(cfg.trackLabels) ? cfg.trackLabels : [])
        .concat([cfg.trackLabel, cfg.trackId])
        .map(norm)
        .filter(Boolean)
    ));
    const targetNames = [normName(cfg.species), normName(cfg.displayName)].filter(Boolean);

    try {
      if (!wasOpen) {
        const directBtn = Array.from(document.querySelectorAll('button[data-tool-id="tasks"]')).find(isVisible);
        if (directBtn) {
          directBtn.click();
        } else {
          const moreBtn = Array.from(document.querySelectorAll('button.toolbar-btn-more, button[aria-label="Menu"]')).find(isVisible);
          if (!moreBtn) return { ok: false, reason: 'menu_button_not_found' };
          moreBtn.click();
          menuOpenedByUs = true;
          const tasksBtn = await waitFor(
            () => Array.from(document.querySelectorAll('[data-tool-id="tasks"], button')).find((el) => {
              if (!isVisible(el)) return false;
              if (el.getAttribute('data-tool-id') === 'tasks') return true;
              return norm(el.textContent).includes('linked tasks');
            }),
            1500
          );
          if (!tasksBtn) return { ok: false, reason: 'tasks_menu_item_not_found' };
          tasksBtn.click();
          menuOpenedByUs = false;
        }
        const modal = await waitFor(() => document.querySelector('.tsk-win, .task-modal'), 2500);
        if (!modal) return { ok: false, reason: 'tasks_open_timeout' };
      }

      const tskWin = document.querySelector('.tsk-win');
      if (tskWin) {
        const layerClose = tskWin.querySelector('.tsk-box[data-layer] .msf-x');
        if (layerClose) {
          layerClose.click();
          await sleep(80);
        }

        const allTab = await waitFor(() => tskWin.querySelector('.msf-tabs .msf-tab[data-tab="all"]'), 1500);
        if (allTab && allTab.getAttribute('aria-pressed') !== 'true') {
          allTab.click();
          await waitFor(() => tskWin.querySelector('.tsk-ls[data-tab="all"] .tsk-els .tsk-eb'), 1200);
          await sleep(50);
        }

        const elBtn = await waitFor(() => {
          const btns = Array.from(tskWin.querySelectorAll('.tsk-els .tsk-eb'));
          if (cfg.trackId) {
            const byId = btns.find((el) => norm(el.getAttribute('data-element') || '') === norm(cfg.trackId));
            if (byId) return byId;
          }
          return btns.find((el) => targetTracks.includes(norm((el.querySelector('b') || el).textContent))) || null;
        }, 1500);
        if (!elBtn) return { ok: false, reason: 'track_tab_not_found' };

        if (elBtn.getAttribute('aria-pressed') !== 'true') {
          elBtn.click();
          await waitFor(() => elBtn.getAttribute('aria-pressed') === 'true', 1000, 35);
          await sleep(60);
        }

        const matchExactNode = (el) => {
          if (cfg.taskId && el.getAttribute('data-task') === cfg.taskId) return true;
          const b = el.querySelector('b');
          const n = normName(b ? b.textContent : el.textContent);
          return targetNames.includes(n);
        };
        const findExactOnPage = () => Array.from(tskWin.querySelectorAll('.tsk-tr .tsk-nd')).find(matchExactNode) || null;

        let node = await waitFor(findExactOnPage, 500);
        if (!node && tskWin.querySelector('.tsk-ch .msf-pager')) {
          for (let back = 0; back < 10; back++) {
            const pagerBtns = tskWin.querySelectorAll('.tsk-ch .msf-pager button');
            if (pagerBtns.length < 2 || pagerBtns[0].disabled) break;
            const prevSpan = (tskWin.querySelector('.tsk-ch .msf-pager span') || {}).textContent || '';
            pagerBtns[0].click();
            await waitFor(() => {
              const cur = (tskWin.querySelector('.tsk-ch .msf-pager span') || {}).textContent || '';
              return cur !== prevSpan;
            }, 600, 35);
            await sleep(30);
          }
          for (let page = 0; page < 12; page++) {
            node = findExactOnPage();
            if (node) break;
            const pagerBtns = tskWin.querySelectorAll('.tsk-ch .msf-pager button');
            const nextBtn = pagerBtns.length >= 2 ? pagerBtns[pagerBtns.length - 1] : null;
            if (!nextBtn || nextBtn.disabled) break;
            const prevSpan = (tskWin.querySelector('.tsk-ch .msf-pager span') || {}).textContent || '';
            nextBtn.click();
            const moved = await waitFor(() => {
              const cur = (tskWin.querySelector('.tsk-ch .msf-pager span') || {}).textContent || '';
              return cur !== prevSpan;
            }, 600, 35);
            if (!moved) await sleep(80);
          }
        }
        if (!node) {
          node = tskWin.querySelector('.tsk-tr .tsk-nd.active');
        }
        if (!node) return { ok: false, reason: 'task_node_not_found' };

        node.click();
        await sleep(90);

        const sheet = await waitFor(() => {
          const fi = tskWin.querySelector('.tsk-fi');
          if (!fi) return null;
          const label = normName(fi.getAttribute('aria-label') || '');
          if (!targetNames.length || !label || targetNames.includes(label) || node.classList.contains('on')) return fi;
          return null;
        }, 1400);
        if (!sheet) return { ok: false, reason: 'task_sheet_not_found' };

        const goRow = await waitFor(() => sheet.querySelector('.tsk-go'), 1200);
        if (!goRow) return { ok: false, reason: 'goto_button_not_found' };

        const huntBtn = goRow.querySelector('button[data-act="hunt"]');
        if (huntBtn) {
          huntBtn.click();
          await waitFor(() => {
            const toast = document.querySelector('.tsk-win .tsk-toast');
            return !document.querySelector('.tsk-win') || (toast && String(toast.textContent || '').trim());
          }, 2200);
          const toastEl = document.querySelector('.tsk-win .tsk-toast');
          const toastText = toastEl ? String(toastEl.textContent || '').trim() : '';
          if (document.querySelector('.tsk-win') && toastText) {
            return { ok: false, reason: 'goto_error', message: toastText };
          }
          return { ok: true };
        }

        const hereBtn = goRow.querySelector('button.tsk-hr');
        if (hereBtn) {
          return { ok: true, alreadyThere: true };
        }

        const seeBtn = goRow.querySelector('button[data-act="see"]');
        if (seeBtn) {
          return { ok: false, reason: 'task_locked', message: String(seeBtn.textContent || '').trim() };
        }

        const disabledPrimary = goRow.querySelector('button.msf-btn:disabled:not(.task-card-track):not(.tsk-auto-add)');
        if (disabledPrimary) {
          const tip = String(disabledPrimary.getAttribute('data-tip') || disabledPrimary.textContent || '').trim();
          const isLocked = /nivel|level|elite|\\blv\\b/.test(norm(tip));
          return { ok: false, reason: isLocked ? 'hunt_locked' : 'no_hunt', message: tip };
        }

        return { ok: false, reason: 'goto_button_not_found' };
      }

      const tab = await waitFor(() => {
        const tabs = Array.from(document.querySelectorAll('.task-modal .task-tabs .task-tab'));
        return tabs.find((el) => targetTracks.includes(norm((el.querySelector('.task-tab-name') || el).textContent))) || null;
      }, 1500);
      if (!tab) return { ok: false, reason: 'track_tab_not_found' };

      const tabText = norm((tab.querySelector('.task-tab-name') || tab).textContent);
      if (tab.getAttribute('aria-selected') !== 'true') {
        tab.click();
        await waitFor(() => {
          if (tab.getAttribute('aria-selected') !== 'true') return false;
          const titleEl = document.querySelector('.task-modal .task-route-title');
          if (!titleEl) return false;
          const titleNorm = norm(titleEl.textContent);
          return (tabText && titleNorm.includes(tabText)) || targetTracks.some((t) => titleNorm.includes(t));
        }, 1000, 35);
        await sleep(60);
      }

      const nodeCell = await waitFor(() => {
        const cells = Array.from(document.querySelectorAll('.task-modal .task-trail .task-node-cell'));
        const exact = cells.find((c) => {
          const n = normName((c.querySelector('.task-node-name') || {}).textContent);
          return targetNames.includes(n);
        });
        return exact || cells.find((c) => c.classList.contains('active')) || null;
      }, 1200);
      if (!nodeCell) return { ok: false, reason: 'task_node_not_found' };

      const nodeBtn = nodeCell.querySelector('.task-node');
      if (nodeBtn && !nodeBtn.classList.contains('sel')) {
        nodeBtn.click();
        await sleep(100);
      }

      const goBtn = await waitFor(() => document.querySelector('.task-modal .task-detail-pane .task-goto-hunt'), 1200);
      if (!goBtn) return { ok: false, reason: 'goto_button_not_found' };
      if (goBtn.classList.contains('locked')) {
        return { ok: false, reason: 'hunt_locked', message: String(goBtn.textContent || '').trim() };
      }
      if (goBtn.disabled) {
        return { ok: false, reason: 'no_hunt' };
      }

      goBtn.click();
      await waitFor(
        () => !document.querySelector('.task-modal') || document.querySelector('.task-modal .task-goto-msg'),
        2200
      );
      const errMsg = document.querySelector('.task-modal .task-goto-msg');
      if (errMsg && String(errMsg.textContent || '').trim()) {
        return { ok: false, reason: 'goto_error', message: String(errMsg.textContent || '').trim() };
      }

      return { ok: true };
    } catch (err) {
      return { ok: false, reason: 'script_error', error: err && err.message ? err.message : String(err) };
    } finally {
      try {
        if (menuOpenedByUs) {
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        }
      } catch {}
      try {
        if (!wasOpen && document.querySelector('.tsk-win, .task-modal')) {
          await sleep(80);
          const layerClose = document.querySelector('.tsk-win .tsk-box[data-layer] .msf-x');
          if (layerClose) {
            layerClose.click();
            await sleep(60);
          }
          const closeBtn = document.querySelector('.tsk-win > .msf-head > .msf-x, .task-modal .modal-close');
          if (closeBtn) closeBtn.click();
        }
      } catch {}
    }
  })()`;
}

module.exports = {
  MAX_PARTY_SIZE,
  TASK_RUNNER_INTERVAL_MS,
  TASK_RUNNER_MODES,
  TASK_RUNNER_NAV_COOLDOWN_MS,
  TASK_RUNNER_RETRY_COOLDOWN_MS,
  TASK_RUNNER_SWITCH_COOLDOWN_MS,
  buildEquipPokemonScript,
  buildGoToTaskHuntScript,
  canonicalCombatSpecies,
  collectAccountPokemon,
  computeDefenseMultiplier,
  normalizeTaskRunnerMode,
  pickBestPokemonForTask,
  planTaskSequence,
  rankActiveXpTasks,
  resolveTrackTabAliases,
  scoreTaskForActiveXp,
};
