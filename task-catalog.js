'use strict';

const HUNT_OVERRIDES = Object.freeze({
  'Clefable': 'clefabe',
  "Farfetch'd": 'farfetchd',
  'Mr. Mime': 'mrmime',
  'NidoranF': 'nidoran_female',
  'NidoranM': 'nidoran_male',
  'Qwilfish': 'qwillfish',
});

const DISPLAY_SPECIES = Object.freeze({
  NidoranF: 'Nidoran♀',
  NidoranM: 'Nidoran♂',
});

const KILL_ALIASES = Object.freeze({
  NidoranF: Object.freeze(['Nidoran♀', 'Nidoran (F)']),
  NidoranM: Object.freeze(['Nidoran♂', 'Nidoran (M)']),
  Qwilfish: Object.freeze(['Qwillfish']),
});

function createTaskLevelMap(groups) {
  const levels = {};
  for (const [level, speciesList] of groups) {
    for (const species of speciesList) {
      if (levels[species]) throw new Error(`Nível duplicado para ${species}`);
      levels[species] = level;
    }
  }
  return Object.freeze(levels);
}

const TASK_LEVEL_BY_SPECIES = createTaskLevelMap([
  [1, [
    'Bellsprout','Caterpie','Geodude','Hoothoot','Hoppip','Magikarp','Oddish','Paras','Pidgey','Poliwag','Rattata',
    'Sunkern','Togepi','Weedle',
  ]],
  [10, [
    'Abra','Bulbasaur','Charmander','Chinchou','Diglett','Doduo','Ekans','Exeggcute','Goldeen','Grimer','Horsea','Kakuna',
    'Koffing','Krabby','Ledyba','Magnemite','Mankey','Metapod','NidoranF','NidoranM','Pineco','Remoraid','Sentret',
    'Shellder','Slowpoke','Slugma','Spearow','Spinarak','Squirtle','Swinub','Tentacool','Voltorb','Zubat',
  ]],
  [20, [
    'Chikorita','Cleffa','Cubone','Cyndaquil','Eevee','Gastly','Houndour','Igglybuff','Kabuto','Machop','Mareep','Marill',
    'Meowth','Omanyte','Phanpy','Pichu','Pidgeotto','Ponyta','Psyduck','Sandshrew','Seel','Staryu','Totodile','Venonat',
    'Vulpix','Wooper',
  ]],
  [30, [
    'Beedrill','Butterfree','Dratini','Drowzee','Dunsparce','Elekid','Gloom','Growlithe','Larvitar','Magby','Natu',
    'Nidorina','Nidorino','Poliwhirl','Raticate','Rhyhorn','Skiploom','Smoochum','Snubbull','Teddiursa','Tyrogue','Weepinbell',
  ]],
  [40, [
    'Aipom','Arbok','Ariados','Bayleef','Charmeleon','Clefairy','Croconaw','Dugtrio','Electrode','Flaaffy','Furret','Gligar',
    'Golbat','Graveler','Ivysaur','Jigglypuff','Ledian','Machoke','Porygon','Quilava','Shuckle','Sunflora','Wartortle',
  ]],
  [50, [
    'Corsola','Delibird',"Farfetch'd",'Fearow','Haunter','Jumpluff','Kadabra','Marowak','Murkrow','Parasect','Persian',
    'Primeape','Qwilfish','Seadra','Seaking','Sneasel','Stantler','Tangela','Yanma',
  ]],
  [60, [
    'Bellossom','Chansey','Cloyster','Dewgong','Dodrio','Hitmonchan','Hitmonlee','Hitmontop','Hypno','Kingler','Lickitung',
    'Noctowl','Octillery','Onix','Pikachu','Politoed','Pupitar','Quagsire','Rapidash','Sandslash','Slowbro','Tauros','Venomoth','Victreebel',
    'Vileplume','Weezing',
  ]],
  [70, [
    'Ampharos','Azumarill','Blastoise','Blissey','Charizard','Clefable','Crobat','Donphan','Dragonair','Espeon','Feraligatr','Flareon',
    'Forretress','Girafarig','Golduck','Golem','Granbull','Jolteon','Jynx','Kabutops','Kangaskhan','Lanturn','Machamp',
    'Magcargo','Magneton','Meganium','Miltank','Mr. Mime','Muk','Nidoking','Nidoqueen','Omastar','Pidgeot','Piloswine',
    'Poliwrath','Raichu','Rhydon','Starmie','Tentacruel','Togetic','Typhlosion','Umbreon','Vaporeon','Venusaur','Wigglytuff','Xatu',
  ]],
  [80, [
    'Aerodactyl','Alakazam','Arcanine','Dragonite','Electabuzz','Exeggutor','Gengar','Gyarados','Heracross','Houndoom',
    'Kingdra','Lapras','Magmar','Mantine','Misdreavus','Ninetales','Pinsir','Scizor','Scyther','Skarmory','Slowking','Smeargle',
    'Snorlax','Steelix','Sudowoodo','Tyranitar','Ursaring','Wobbuffet',
  ]],
]);

function task(trackId, species, target) {
  const slug = species.toLowerCase().replace(/[^a-z0-9]/g, '');
  const huntId = HUNT_OVERRIDES[species] || species.toLowerCase();
  const aliases = KILL_ALIASES[species] || [];
  const displayName = DISPLAY_SPECIES[species] || species;
  return Object.freeze({
    id: `${trackId}_${slug}`,
    species,
    displayName,
    huntId,
    target,
    requiredLevel: TASK_LEVEL_BY_SPECIES[species],
    killSpecies: Object.freeze([species, ...aliases]),
  });
}

function track(id, label, icon, entries) {
  return Object.freeze({
    id,
    label,
    icon,
    tasks: Object.freeze(entries.map(([species, target]) => task(id, species, target))),
  });
}

// Exatamente as 18 trilhas e 232 Linked Tasks atuais do PokeDream (DFbMKWvP.js).
const TASK_TRACKS = Object.freeze({
  poison: track('poison', 'Veneno', '🧪', [
    ['Ekans',750],['Grimer',750],['Koffing',750],['NidoranF',750],['NidoranM',750],['Tentacool',750],['Zubat',750],
    ['Nidorina',1250],['Nidorino',1250],['Arbok',1500],['Golbat',1500],['Qwilfish',1800],['Weezing',2500],
    ['Crobat',4000],['Tentacruel',4000],['Muk',5000],['Nidoking',5000],
  ]),
  water: track('water', 'Água', '💧', [
    ['Magikarp',500],['Poliwag',500],['Goldeen',750],['Horsea',750],['Krabby',750],['Shellder',750],['Squirtle',750],
    ['Psyduck',1000],['Seel',1000],['Staryu',1000],['Totodile',1000],['Poliwhirl',1250],['Croconaw',1500],
    ['Wartortle',1500],['Seadra',1800],['Seaking',1800],['Kingler',2500],['Politoed',2500],['Feraligatr',4000],
    ['Golduck',4000],['Starmie',4000],['Vaporeon',4000],['Blastoise',5000],['Gyarados',5000],
  ]),
  flying: track('flying', 'Voador', '✈', [
    ['Hoothoot',500],['Pidgey',500],['Doduo',750],['Spearow',750],['Pidgeotto',1000],["Farfetch'd",1800],
    ['Fearow',1800],['Dodrio',2500],['Noctowl',2500],['Pidgeot',5000],['Mantine',5000],['Skarmory',5000],
  ]),
  normal: track('normal', 'Normal', '◉', [
    ['Rattata',500],['Sentret',750],['Meowth',1000],['Raticate',1250],['Teddiursa',1250],['Aipom',1500],['Furret',1500],
    ['Persian',1800],['Stantler',1800],['Chansey',2500],['Lickitung',2500],['Girafarig',4000],['Kangaskhan',4000],
    ['Miltank',4000],['Blissey',4000],['Smeargle',5000],['Tauros',5000],['Ursaring',5000],['Snorlax',5000],
  ]),
  ground: track('ground', 'Terra', '⛰️', [
    ['Diglett',750],['Cubone',1000],['Phanpy',1000],['Sandshrew',1000],['Wooper',1000],['Rhyhorn',1250],['Dugtrio',1500],
    ['Gligar',1500],['Marowak',1800],['Onix',2500],['Quagsire',2500],['Sandslash',2500],['Donphan',4000],
    ['Rhydon',4000],['Nidoqueen',5000],['Steelix',5000],
  ]),
  grass: track('grass', 'Planta', '🌿', [
    ['Bellsprout',500],['Hoppip',500],['Oddish',500],['Sunkern',500],['Bulbasaur',750],['Exeggcute',750],['Chikorita',1000],
    ['Gloom',1250],['Skiploom',1250],['Weepinbell',1250],['Bayleef',1500],['Ivysaur',1500],['Sunflora',1500],
    ['Jumpluff',1800],['Tangela',1800],['Bellossom',2500],['Victreebel',2500],['Vileplume',2500],
    ['Meganium',4000],['Venusaur',5000],['Exeggutor',5000],
  ]),
  bug: track('bug', 'Inseto', '🐛', [
    ['Caterpie',500],['Paras',500],['Weedle',500],['Kakuna',750],['Ledyba',750],['Metapod',750],['Pineco',750],
    ['Spinarak',750],['Venonat',1000],['Beedrill',1250],['Butterfree',1250],['Ariados',1500],['Ledian',1500],
    ['Shuckle',1500],['Parasect',1800],['Yanma',1800],['Venomoth',2500],['Heracross',5000],['Pinsir',5000],['Scyther',5000],
  ]),
  psychic: track('psychic', 'Psíquico', '🔮', [
    ['Abra',750],['Slowpoke',750],['Drowzee',1250],['Natu',1250],['Kadabra',1800],['Hypno',2500],
    ['Slowbro',2500],['Espeon',4000],['Xatu',4000],['Slowking',5000],['Wobbuffet',5000],['Alakazam',5000],
  ]),
  fire: track('fire', 'Fogo', '🔥', [
    ['Charmander',750],['Slugma',750],['Cyndaquil',1000],['Ponyta',1000],['Vulpix',1000],['Growlithe',1250],['Magby',1250],
    ['Charmeleon',1500],['Quilava',1500],['Rapidash',2500],['Flareon',4000],['Magcargo',4000],['Typhlosion',4000],
    ['Ninetales',4000],['Charizard',5000],['Arcanine',5000],['Magmar',5000],
  ]),
  rock: track('rock', 'Pedra', '◆', [
    ['Geodude',500],['Kabuto',1000],['Omanyte',1000],['Larvitar',1250],['Graveler',1500],['Corsola',1800],
    ['Pupitar',2500],['Golem',4000],['Kabutops',4000],['Omastar',4000],['Sudowoodo',5000],['Aerodactyl',5000],['Tyranitar',5000],
  ]),
  electric: track('electric', 'Elétrico', '⚡', [
    ['Chinchou',750],['Voltorb',750],['Mareep',1000],['Pichu',1000],['Elekid',1250],['Electrode',1500],['Flaaffy',1500],
    ['Pikachu',2500],['Ampharos',4000],['Jolteon',4000],['Lanturn',4000],['Raichu',5000],['Electabuzz',5000],
  ]),
  fairy: track('fairy', 'Fada', '✨', [
    ['Togepi',500],['Cleffa',1000],['Igglybuff',1000],['Marill',1000],['Snubbull',1250],['Clefairy',1500],['Jigglypuff',1500],
    ['Azumarill',4000],['Granbull',4000],['Togetic',4000],['Wigglytuff',4000],['Clefable',5000],['Mr. Mime',5000],
  ]),
  fighting: track('fighting', 'Lutador', '🥊', [
    ['Mankey',750],['Machop',1000],['Tyrogue',1250],['Machoke',1500],['Primeape',1800],
    ['Hitmonchan',4000],['Hitmontop',4000],['Hitmonlee',5000],['Machamp',5000],['Poliwrath',5000],
  ]),
  ice: track('ice', 'Gelo', '❄️', [
    ['Swinub',750],['Smoochum',1250],['Delibird',1800],['Cloyster',2500],['Dewgong',2500],['Piloswine',4000],['Jynx',5000],['Lapras',5000],
  ]),
  steel: track('steel', 'Metal', '⚙️', [
    ['Magnemite',750],['Forretress',4000],['Magneton',4000],['Scizor',5000],
  ]),
  dark: track('dark', 'Sombrio', '🌑', [
    ['Houndour',1000],['Murkrow',1800],['Sneasel',1800],['Umbreon',4000],['Houndoom',5000],
  ]),
  ghost: track('ghost', 'Fantasma', '👻', [
    ['Gastly',1000],['Haunter',1800],['Gengar',5000],['Misdreavus',5000],
  ]),
  dragon: track('dragon', 'Dragão', '🐉', [
    ['Dratini',1250],['Dragonair',2500],['Kingdra',5000],['Dragonite',5000],
  ]),
});

const TOTAL_TASK_COUNT = Object.values(TASK_TRACKS).reduce((sum, entry) => sum + entry.tasks.length, 0);

function numberOr(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.round(number)) : fallback;
}

function normalizedTaskRecord(record, id) {
  const source = record && typeof record === 'object' ? record : {};
  const hasShortProgress = Object.prototype.hasOwnProperty.call(source, 'p');
  const hasProgress = hasShortProgress || Object.prototype.hasOwnProperty.call(source, 'progress');
  const rawProgress = hasShortProgress ? source.p : source.progress;
  const rawCompleted = Object.prototype.hasOwnProperty.call(source, 'c') ? source.c : source.completed;
  return {
    id,
    progress: hasProgress && rawProgress != null ? numberOr(rawProgress, null) : null,
    completed: numberOr(rawCompleted, 0),
  };
}

function taskMapFromState(value) {
  const result = {};
  if (Array.isArray(value)) {
    for (const entry of value) {
      if (!entry || typeof entry.id !== 'string' || !entry.id) continue;
      result[entry.id] = normalizedTaskRecord(entry, entry.id);
    }
    return result;
  }
  if (!value || typeof value !== 'object') return result;
  for (const [id, entry] of Object.entries(value)) result[id] = normalizedTaskRecord(entry, id);
  return result;
}

function applyTaskDelta(current, delta) {
  const tasks = current && typeof current === 'object' ? current : {};
  const completions = [];
  if (!delta || typeof delta !== 'object') return { tasks, completions, changed: false };
  let changed = false;
  for (const collection of [delta.a, delta.u]) {
    if (!Array.isArray(collection)) continue;
    for (const patch of collection) {
      if (!patch || typeof patch.id !== 'string' || !patch.id) continue;
      const previous = tasks[patch.id];
      const next = normalizedTaskRecord(Object.assign({}, previous || {}, patch), patch.id);
      tasks[patch.id] = next;
      changed = true;
      if (previous && next.completed > previous.completed) {
        completions.push({ id: patch.id, previousCompleted: previous.completed, completed: next.completed });
      }
    }
  }
  if (Array.isArray(delta.r)) {
    for (const entry of delta.r) {
      const id = typeof entry === 'string' ? entry : entry && entry.id;
      if (id && Object.prototype.hasOwnProperty.call(tasks, id)) { delete tasks[id]; changed = true; }
    }
  }
  return { tasks, completions, changed };
}

function taskEntriesForTrack(trackId, states) {
  const trackEntry = TASK_TRACKS[trackId];
  if (!trackEntry) return [];
  const tasks = states && typeof states === 'object' ? states : {};
  let previousCompleted = true;
  return trackEntry.tasks.map((definition) => {
    const state = tasks[definition.id];
    const completed = state ? numberOr(state.completed, 0) : 0;
    const rawProgress = state && state.progress != null ? numberOr(state.progress, 0) : 0;
    let status = 'locked';
    let progress = rawProgress;
    let remaining = Math.max(0, definition.target - rawProgress);
    if (completed >= 1) {
      status = 'completed';
      progress = definition.target;
      remaining = 0;
    } else if (previousCompleted) {
      status = 'active';
      progress = Math.min(definition.target, rawProgress);
      remaining = Math.max(0, definition.target - progress);
    }
    previousCompleted = completed >= 1;
    return Object.assign({}, definition, {
      progress,
      remaining,
      completed,
      status,
    });
  });
}

function completedTaskTrackCount(states) {
  const tasks = states && typeof states === 'object' ? states : {};
  return Object.values(TASK_TRACKS).filter((trackEntry) => trackEntry.tasks.every((definition) => {
    const state = tasks[definition.id];
    return state && Number(state.completed) > 0;
  })).length;
}

function mergeDomTaskSnapshot(current, scraped) {
  const next = Object.assign({}, current && typeof current === 'object' ? current : {});
  if (!scraped || typeof scraped !== 'object') return next;
  for (const [id, entry] of Object.entries(scraped)) {
    if (!entry || typeof entry !== 'object') continue;
    next[id] = normalizedTaskRecord(entry, id);
  }
  return next;
}

function buildReadLinkedTasksScript() {
  const catalogMeta = Object.values(TASK_TRACKS).map((trackEntry) => ({
    id: trackEntry.id,
    label: trackEntry.label,
    aliases: [trackEntry.label, trackEntry.id],
    tasks: trackEntry.tasks.map((t) => ({
      id: t.id,
      species: t.species,
      displayName: t.displayName,
      aliases: t.killSpecies,
      target: t.target,
    })),
  }));

  return `(async () => {
    const tracksMeta = ${JSON.stringify(catalogMeta)};
    const norm = (s) => String(s || '').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/\\s+/g, ' ').trim().toLowerCase();
    const normName = (s) => norm(s)
      .replace(/\\(f\\)/g, '♀')
      .replace(/\\(m\\)/g, '♂')
      .replace(/[^a-z0-9♀♂]/g, '');
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const waitFor = async (fn, timeoutMs, stepMs = 50) => {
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

    const trackByLabel = new Map();
    const trackById = new Map();
    const defById = new Map();
    for (const t of tracksMeta) {
      trackById.set(t.id, t);
      for (const alias of (Array.isArray(t.aliases) ? t.aliases : [t.label, t.id])) {
        const key = norm(alias);
        if (key) trackByLabel.set(key, t);
      }
      for (const task of t.tasks) {
        if (task && task.id) defById.set(task.id, task);
      }
    }
    const taskLookup = new Map();
    for (const tr of tracksMeta) {
      const m = new Map();
      for (const task of tr.tasks) {
        m.set(normName(task.species), task);
        m.set(normName(task.displayName), task);
        for (const alias of (task.aliases || [])) m.set(normName(alias), task);
      }
      taskLookup.set(tr.id, m);
    }

    if (!document.querySelector('.toolbar') && !document.querySelector('.tsk-win, .task-modal')) {
      return { ok: false, reason: 'not_in_game' };
    }

    const wasOpen = !!document.querySelector('.tsk-win, .task-modal');
    let menuOpenedByUs = false;
    const tasks = {};
    let totalRead = 0;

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

        const prevTab = tskWin.querySelector('.msf-tabs .msf-tab[aria-pressed="true"]');
        const allTab = await waitFor(() => tskWin.querySelector('.msf-tabs .msf-tab[data-tab="all"]'), 1500);
        if (allTab && allTab.getAttribute('aria-pressed') !== 'true') {
          allTab.click();
          await waitFor(() => tskWin.querySelector('.tsk-ls[data-tab="all"] .tsk-els .tsk-eb'), 1200);
          await sleep(50);
        }

        const elBtns = await waitFor(() => {
          const list = Array.from(tskWin.querySelectorAll('.tsk-els .tsk-eb'));
          return list.length > 0 ? list : null;
        }, 1500);
        if (!elBtns) return { ok: false, reason: 'tasks_tabs_not_found' };

        const parseActiveProgress = (node, def) => {
          const aria = String(node.getAttribute('aria-label') || '');
          const afterColon = aria.includes(':') ? aria.split(':').slice(1).join(':') : '';
          const ariaMatch = afterColon.match(/([\\d.,]+)/);
          if (ariaMatch) {
            const digits = ariaMatch[1].replace(/\\D+/g, '');
            if (digits) return Math.max(0, parseInt(digits, 10));
          }
          const smallEl = node.querySelector('small');
          const smallText = smallEl ? String(smallEl.textContent || '') : '';
          if (smallText.includes('/') || /\\b(?:de|of)\\b/i.test(smallText)) {
            const sm = smallText.match(/([\\d.,]+)/);
            if (sm) {
              const digits = sm[1].replace(/\\D+/g, '');
              if (digits) return Math.max(0, parseInt(digits, 10));
            }
          }
          const pctMatch = smallText.match(/(\\d+)\\s*%/);
          if (pctMatch && def && def.target > 0) {
            const pct = Math.max(0, Math.min(100, parseInt(pctMatch[1], 10)));
            return Math.round((pct / 100) * def.target);
          }
          return 0;
        };

        for (const elBtn of elBtns) {
          const elKey = elBtn.getAttribute('data-element') || '';
          const elLabel = norm((elBtn.querySelector('b') || elBtn).textContent);
          const trackMeta = trackById.get(elKey) || trackByLabel.get(elLabel);
          if (!trackMeta) continue;

          if (elBtn.getAttribute('aria-pressed') !== 'true') {
            elBtn.click();
            await waitFor(() => elBtn.getAttribute('aria-pressed') === 'true', 900, 35);
            await sleep(50);
          }

          // Volta para a página 1 se houver paginação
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

          const lookup = taskLookup.get(trackMeta.id);
          for (let page = 0; page < 12; page++) {
            const nodes = tskWin.querySelectorAll('.tsk-tr .tsk-nd');
            for (const node of nodes) {
              const taskId = node.getAttribute('data-task') || '';
              const nameEl = node.querySelector('b');
              const def = (taskId && defById.get(taskId)) || (lookup && nameEl ? lookup.get(normName(nameEl.textContent)) : null);
              if (!def) continue;

              totalRead += 1;
              if (node.classList.contains('completed')) {
                tasks[def.id] = { id: def.id, progress: def.target, completed: 1 };
              } else if (node.classList.contains('active')) {
                const progress = parseActiveProgress(node, def);
                tasks[def.id] = { id: def.id, progress, completed: 0 };
              } else {
                tasks[def.id] = { id: def.id, progress: 0, completed: 0 };
              }
            }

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

        if (wasOpen && prevTab && prevTab.getAttribute('aria-pressed') !== 'true') {
          prevTab.click();
        }

        const nameEl = document.querySelector('.profile-name, .hud-name, .trainer-name');
        const trainerName = nameEl ? String(nameEl.textContent || '').trim().slice(0, 40) : '';
        return { ok: true, tasks, totalRead, trainerName: trainerName || null };
      }

      const tabs = await waitFor(() => {
        const list = Array.from(document.querySelectorAll('.task-modal .task-tabs .task-tab'));
        return list.length > 0 ? list : null;
      }, 1500);
      if (!tabs) return { ok: false, reason: 'tasks_tabs_not_found' };

      const originalActive = tabs.find((tab) => tab.getAttribute('aria-selected') === 'true') || tabs[0];

      for (const tab of tabs) {
        const tabNameEl = tab.querySelector('.task-tab-name');
        const tabLabel = norm(tabNameEl ? tabNameEl.textContent : tab.textContent);
        const trackMeta = trackByLabel.get(tabLabel);
        if (!trackMeta) continue;

        if (tab.getAttribute('aria-selected') !== 'true') {
          tab.click();
          await waitFor(() => {
            if (tab.getAttribute('aria-selected') !== 'true') return false;
            const titleEl = document.querySelector('.task-modal .task-route-title');
            return titleEl && norm(titleEl.textContent).includes(tabLabel);
          }, 900, 35);
          await sleep(45);
        }

        const lookup = taskLookup.get(trackMeta.id);
        const cells = document.querySelectorAll('.task-modal .task-trail .task-node-cell');
        for (const cell of cells) {
          const nameEl = cell.querySelector('.task-node-name');
          const stateEl = cell.querySelector('.task-node-state');
          const def = lookup && nameEl ? lookup.get(normName(nameEl.textContent)) : null;
          if (!def) continue;

          totalRead += 1;
          if (cell.classList.contains('completed')) {
            tasks[def.id] = { id: def.id, progress: def.target, completed: 1 };
          } else if (cell.classList.contains('active')) {
            const raw = stateEl ? String(stateEl.textContent || '') : '';
            const firstPart = raw.split('/')[0] || '0';
            const digits = firstPart.replace(/\\D+/g, '');
            const progress = digits ? Math.max(0, parseInt(digits, 10)) : 0;
            tasks[def.id] = { id: def.id, progress, completed: 0 };
          } else {
            tasks[def.id] = { id: def.id, progress: 0, completed: 0 };
          }
        }
      }

      if (wasOpen && originalActive && originalActive.getAttribute('aria-selected') !== 'true') {
        originalActive.click();
      }

      const nameEl = document.querySelector('.profile-name, .hud-name, .trainer-name');
      const trainerName = nameEl ? String(nameEl.textContent || '').trim().slice(0, 40) : '';

      return { ok: true, tasks, totalRead, trainerName: trainerName || null };
    } catch (err) {
      return { ok: false, reason: 'script_error', error: err && err.message ? err.message : String(err) };
    } finally {
      try {
        if (menuOpenedByUs) {
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        }
      } catch {}
      try {
        if (!wasOpen) {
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
  HUNT_OVERRIDES,
  TASK_LEVEL_BY_SPECIES,
  TASK_TRACKS,
  TOTAL_TASK_COUNT,
  applyTaskDelta,
  buildReadLinkedTasksScript,
  completedTaskTrackCount,
  mergeDomTaskSnapshot,
  normalizedTaskRecord,
  taskEntriesForTrack,
  taskMapFromState,
};
