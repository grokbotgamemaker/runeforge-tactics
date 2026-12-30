(function(root) {
  'use strict';

  const D = (typeof module !== 'undefined' && module.exports)
    ? require('./data.js')
    : root.RFT_DATA;

  const COLS = 5;
  const ROWS = 8; // 0..3 enemy, 4..7 player
  const BENCH_SIZE = 8;

  // Odd-r offset hex helpers
  function offsetToCube(c, r) {
    const x = c - ((r - (r & 1)) >> 1);
    const z = r;
    const y = -x - z;
    return { x, y, z };
  }

  function hexDist(c1, r1, c2, r2) {
    const a = offsetToCube(c1, r1);
    const b = offsetToCube(c2, r2);
    return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.z - b.z));
  }

  function hexNeighbors(c, r) {
    const even = (r & 1) === 0;
    const dirs = even
      ? [[-1, 0], [1, 0], [-1, -1], [0, -1], [-1, 1], [0, 1]]
      : [[-1, 0], [1, 0], [0, -1], [1, -1], [0, 1], [1, 1]];
    const out = [];
    for (let i = 0; i < dirs.length; i++) {
      const nc = c + dirs[i][0], nr = r + dirs[i][1];
      if (nc >= 0 && nc < COLS && nr >= 0 && nr < ROWS) out.push([nc, nr]);
    }
    return out;
  }

  function defaultMeta() {
    return {
      shards: 0,
      bestRound: 0,
      runsPlayed: 0,
      bossesSlain: 0,
      totalMerges: 0,
      totalThreeStars: 0,
      unlocked: [], // unlocked special troop ids
      upgrades: { start_hp: 0, start_sparks: 0, interest_cap: 0, team_atk: 0, team_hp: 0, shard_gain: 0 },
      sound: true
    };
  }

  function isTroopUnlocked(troop, meta) {
    if (!troop.unlockCost) return true;
    return !!(meta && meta.unlocked && meta.unlocked.includes(troop.id));
  }

  function getUnlockedPool(meta) {
    return D.TROOPS.filter(t => isTroopUnlocked(t, meta));
  }

  function augVal(run, type) {
    let sum = 0;
    if (!run || !run.augments) return 0;
    for (const id of run.augments) {
      const a = D.AUGMENT_MAP[id];
      if (a && a.type === type) sum += a.val;
    }
    return sum;
  }

  function getMaxBoard(run) {
    return Math.min(11, run.level + augVal(run, 'boardSize'));
  }

  function getInterestCap(run) {
    const metaBonus = (run.metaSnap && run.metaSnap.upgrades && run.metaSnap.upgrades.interest_cap) || 0;
    return 5 + metaBonus + augVal(run, 'interestCap');
  }

  function nextUid(run) {
    run._uid = (run._uid || 0) + 1;
    return 'u' + run._uid;
  }

  function createRun(meta, rng) {
    const m = meta || defaultMeta();
    const up = m.upgrades || {};
    const startHp = 120 + (up.start_hp || 0) * 10;
    const startSparks = 14 + (up.start_sparks || 0) * 2;
    const run = {
      version: D.VERSION,
      hp: startHp,
      maxHp: startHp,
      sparks: startSparks,
      level: 3,
      xp: 0,
      round: 1,
      board: [],
      bench: new Array(BENCH_SIZE).fill(null),
      shop: [],
      locked: false,
      augments: [],
      itemBag: [],
      freeRolls: 0,
      streak: 0, // positive = win streak, negative = loss streak
      wins: 0,
      losses: 0,
      merges: 0,
      threeStars: 0,
      bossesSlain: 0,
      endless: false,
      over: false,
      victoryPrompted: false,
      pendingChoice: null,
      lastLog: null,
      _uid: 0,
      metaSnap: {
        unlocked: [...(m.unlocked || [])],
        upgrades: { ...up }
      }
    };
    // Give player 1 starter Cost-1 tank on board so R1 is immediately playable
    run.board.push({ uid: nextUid(run), troopId: 'bramble_guard', star: 1, c: 2, r: 4, items: [] });
    rollShop(run, true, rng);
    return run;
  }

  function pickWeightedCost(level, rng) {
    const r = (rng || Math.random)() * 100;
    const odds = D.SHOP_ODDS[Math.min(10, Math.max(3, level))];
    let acc = 0;
    for (let i = 0; i < odds.length; i++) {
      acc += odds[i];
      if (r < acc) return i + 1;
    }
    return 1;
  }

  function rollShop(run, free, rng) {
    const rand = rng || Math.random;
    if (!free) {
      if (run.freeRolls > 0) {
        run.freeRolls--;
      } else {
        if (run.sparks < 2) return false;
        run.sparks -= 2;
      }
    }
    const pool = getUnlockedPool(run.metaSnap);
    const byCost = { 1: [], 2: [], 3: [], 4: [], 5: [] };
    for (const t of pool) byCost[t.cost].push(t);
    const shop = [];
    for (let i = 0; i < 5; i++) {
      let cost = pickWeightedCost(run.level, rand);
      while (cost > 1 && byCost[cost].length === 0) cost--;
      const arr = byCost[cost];
      const pick = arr[Math.floor(rand() * arr.length)];
      shop.push({ troopId: pick.id, bought: false });
    }
    run.shop = shop;
    run.locked = false;
    return true;
  }

  function allOwnedUnits(run) {
    const list = [];
    for (const u of run.board) list.push({ loc: 'board', unit: u });
    for (let i = 0; i < run.bench.length; i++) {
      if (run.bench[i]) list.push({ loc: 'bench', idx: i, unit: run.bench[i] });
    }
    return list;
  }

  function countCopies(run, troopId, star) {
    let n = 0;
    for (const o of allOwnedUnits(run)) {
      if (o.unit.troopId === troopId && o.unit.star === star) n++;
    }
    return n;
  }

  function firstEmptyBench(run) {
    for (let i = 0; i < run.bench.length; i++) {
      if (!run.bench[i]) return i;
    }
    return -1;
  }

  function firstEmptyBoardHex(run, preferFront) {
    const occ = new Set(run.board.map(u => u.c + ',' + u.r));
    const rows = preferFront ? [4, 5, 6, 7] : [7, 6, 5, 4];
    const cols = [2, 1, 3, 0, 4];
    for (const r of rows) {
      for (const c of cols) {
        if (!occ.has(c + ',' + r)) return { c, r };
      }
    }
    return null;
  }

  function checkMerges(run) {
    const events = [];
    let mergedAny = true;
    while (mergedAny) {
      mergedAny = false;
      for (const star of [1, 2]) {
        const groups = {};
        for (const o of allOwnedUnits(run)) {
          if (o.unit.star === star) {
            (groups[o.unit.troopId] = groups[o.unit.troopId] || []).push(o);
          }
        }
        for (const tid of Object.keys(groups)) {
          if (groups[tid].length >= 3) {
            // Prefer keeping a unit already on the board
            const grp = groups[tid].sort((a, b) => (a.loc === 'board' ? -1 : 1) - (b.loc === 'board' ? -1 : 1));
            const keep = grp[0];
            const eat1 = grp[1];
            const eat2 = grp[2];
            // Combine items (max 3 per unit, extras go to itemBag)
            const items = [...(keep.unit.items || []), ...(eat1.unit.items || []), ...(eat2.unit.items || [])];
            keep.unit.items = items.slice(0, 3);
            for (let k = 3; k < items.length; k++) run.itemBag.push(items[k]);
            keep.unit.star = star + 1;
            // Remove eat1 and eat2
            for (const e of [eat1, eat2]) {
              if (e.loc === 'board') {
                const idx = run.board.indexOf(e.unit);
                if (idx >= 0) run.board.splice(idx, 1);
              } else {
                run.bench[e.idx] = null;
              }
            }
            run.merges++;
            if (keep.unit.star === 3) run.threeStars++;
            events.push({ troopId: tid, star: keep.unit.star, uid: keep.unit.uid, loc: keep.loc });
            mergedAny = true;
            break;
          }
        }
        if (mergedAny) break;
      }
    }
    return events;
  }

  function buyShopSlot(run, idx) {
    const slot = run.shop[idx];
    if (!slot || slot.bought) return { ok: false, reason: 'empty' };
    const tr = D.TROOP_MAP[slot.troopId];
    if (!tr) return { ok: false, reason: 'invalid' };
    if (run.sparks < tr.cost) return { ok: false, reason: 'sparks' };

    const canAutoMerge = countCopies(run, tr.id, 1) >= 2;
    const benchIdx = firstEmptyBench(run);
    const canBoard = run.board.length < getMaxBoard(run);

    if (benchIdx < 0 && !canAutoMerge && !canBoard) {
      return { ok: false, reason: 'full' };
    }

    run.sparks -= tr.cost;
    slot.bought = true;
    const unit = { uid: nextUid(run), troopId: tr.id, star: 1, c: -1, r: -1, items: [] };

    if (canBoard && !canAutoMerge) {
      const hex = firstEmptyBoardHex(run, tr.role === 'tank' || tr.role === 'melee');
      unit.c = hex.c; unit.r = hex.r;
      run.board.push(unit);
    } else if (benchIdx >= 0) {
      run.bench[benchIdx] = unit;
    } else {
      // Bench full, but canAutoMerge is true — temporarily push to bench overflow and merge
      run.bench.push(unit);
    }

    const merged = checkMerges(run);
    if (run.bench.length > BENCH_SIZE) run.bench.length = BENCH_SIZE;
    return { ok: true, unit, merged };
  }

  function sellValue(unit) {
    const tr = D.TROOP_MAP[unit.troopId];
    const base = tr ? tr.cost : 1;
    if (unit.star === 1) return base;
    if (unit.star === 2) return Math.max(base * 2, base * 3 - 1);
    return base * 7;
  }

  function sellUnit(run, uid) {
    let found = null;
    for (let i = 0; i < run.board.length; i++) {
      if (run.board[i].uid === uid) { found = run.board.splice(i, 1)[0]; break; }
    }
    if (!found) {
      for (let i = 0; i < run.bench.length; i++) {
        if (run.bench[i] && run.bench[i].uid === uid) { found = run.bench[i]; run.bench[i] = null; break; }
      }
    }
    if (!found) return 0;
    const val = sellValue(found);
    run.sparks += val;
    if (found.items && found.items.length) {
      for (const it of found.items) run.itemBag.push(it);
    }
    return val;
  }

  function buyXp(run) {
    if (run.level >= 10) return false;
    if (run.sparks < 4) return false;
    run.sparks -= 4;
    addXp(run, 4);
    return true;
  }

  function addXp(run, amount) {
    run.xp += amount;
    while (run.level < 10 && run.xp >= D.LEVEL_XP[run.level]) {
      run.xp -= D.LEVEL_XP[run.level];
      run.level++;
    }
    if (run.level >= 10) run.xp = 0;
  }

  function moveUnitToBoard(run, uid, c, r) {
    if (c < 0 || c >= COLS || r < 4 || r >= ROWS) return false;
    const srcBoardIdx = run.board.findIndex(u => u.uid === uid);
    const srcBenchIdx = run.bench.findIndex(u => u && u.uid === uid);
    if (srcBoardIdx < 0 && srcBenchIdx < 0) return false;

    const targetIdx = run.board.findIndex(u => u.c === c && u.r === r);
    if (srcBoardIdx >= 0) {
      const u = run.board[srcBoardIdx];
      if (targetIdx >= 0) {
        const t = run.board[targetIdx];
        t.c = u.c; t.r = u.r;
      }
      u.c = c; u.r = r;
      return true;
    } else {
      const u = run.bench[srcBenchIdx];
      if (targetIdx >= 0) {
        // Swap bench unit with board unit
        const t = run.board[targetIdx];
        run.bench[srcBenchIdx] = t;
        t.c = -1; t.r = -1;
        u.c = c; u.r = r;
        run.board[targetIdx] = u;
        return true;
      } else {
        if (run.board.length >= getMaxBoard(run)) return false;
        run.bench[srcBenchIdx] = null;
        u.c = c; u.r = r;
        run.board.push(u);
        return true;
      }
    }
  }

  function moveUnitToBench(run, uid, slotIdx) {
    if (slotIdx < 0 || slotIdx >= BENCH_SIZE) return false;
    const srcBoardIdx = run.board.findIndex(u => u.uid === uid);
    const srcBenchIdx = run.bench.findIndex(u => u && u.uid === uid);
    if (srcBoardIdx < 0 && srcBenchIdx < 0) return false;

    const target = run.bench[slotIdx];
    if (srcBenchIdx >= 0) {
      run.bench[slotIdx] = run.bench[srcBenchIdx];
      run.bench[srcBenchIdx] = target;
      return true;
    } else {
      const u = run.board[srcBoardIdx];
      if (target) {
        // Swap board unit with bench unit
        target.c = u.c; target.r = u.r;
        run.board[srcBoardIdx] = target;
        u.c = -1; u.r = -1;
        run.bench[slotIdx] = u;
        return true;
      } else {
        run.board.splice(srcBoardIdx, 1);
        u.c = -1; u.r = -1;
        run.bench[slotIdx] = u;
        return true;
      }
    }
  }

  function equipItem(run, itemIdx, uid) {
    if (itemIdx < 0 || itemIdx >= run.itemBag.length) return false;
    const found = allOwnedUnits(run).find(o => o.unit.uid === uid);
    if (!found) return false;
    found.unit.items = found.unit.items || [];
    if (found.unit.items.length >= 3) return false;
    const itemId = run.itemBag.splice(itemIdx, 1)[0];
    found.unit.items.push(itemId);
    return true;
  }

  function computeTraits(units, augments) {
    const seenByTrait = {};
    for (const id of Object.keys(D.TRAITS)) seenByTrait[id] = new Set();
    for (const u of units) {
      const tr = D.TROOP_MAP[u.troopId];
      if (!tr) continue;
      for (const tid of tr.traits) seenByTrait[tid].add(tr.id);
    }
    const counts = {};
    for (const id of Object.keys(D.TRAITS)) counts[id] = seenByTrait[id].size;

    // Runic Crest augment: +1 to top active trait
    let crestBonus = 0;
    if (augments) {
      for (const a of augments) {
        if (D.AUGMENT_MAP[a] && D.AUGMENT_MAP[a].type === 'topTrait') crestBonus += D.AUGMENT_MAP[a].val;
      }
    }
    if (crestBonus > 0) {
      let bestId = null, bestC = 0;
      for (const id of Object.keys(counts)) {
        if (counts[id] > bestC) { bestC = counts[id]; bestId = id; }
      }
      if (bestId) counts[bestId] += crestBonus;
    }

    const active = {};
    for (const id of Object.keys(D.TRAITS)) {
      const def = D.TRAITS[id];
      let tier = null;
      for (const t of def.tiers) {
        if (counts[id] >= t.need) tier = t;
      }
      active[id] = tier;
    }
    return { counts, active };
  }

  // ---- AI Wave Generator (50-round Campaign + Endless) ----
  function generateEnemyWave(round) {
    const isBoss = (round % 10 === 0);
    const bossDef = isBoss ? D.BOSSES[((Math.floor(round / 10) - 1) % D.BOSSES.length)] : null;
    const archIdx = isBoss
      ? D.AI_ARCHETYPES.findIndex(a => a.trait === bossDef.trait)
      : Math.floor((round - 1) / 2) % D.AI_ARCHETYPES.length;
    const arch = D.AI_ARCHETYPES[archIdx >= 0 ? archIdx : 0];

    // Smooth unit count progression: R1=2, R2-3=3, scales up to 8 at R45+, 9 in deep endless
    let count;
    if (round === 1) count = 2;
    else if (round <= 4) count = 3;
    else if (round <= 9) count = 4;
    else if (round <= 16) count = 5;
    else if (round <= 25) count = 6;
    else if (round <= 36) count = 7;
    else if (round <= 48) count = 8;
    else count = 9;

    if (isBoss) count = Math.max(3, count - 1); // Boss + retinue

    // Smooth power multiplier curve (tuned via 200-run balance sim)
    let statMult;
    if (round <= 50) {
      // Gentle start (0.68 at R1), steady climb to ~1.58 at R50
      statMult = 0.75 + (round - 1) * 0.0155 + Math.pow(Math.max(0, round - 24) / 26, 1.6) * 0.22;
    } else {
      // Endless scaling past R50: smooth exponential +7.5% per round
      const base50 = 0.75 + 49 * 0.0155 + 0.22;
      statMult = base50 * Math.pow(1.075, round - 50);
    }

    // Star distribution by round
    const maxTierIdx = Math.min(arch.pool.length - 1, Math.floor(1 + round / 7));
    const units = [];
    const frontSlots = [[2, 3], [1, 3], [3, 3], [0, 3], [4, 3], [2, 2], [1, 2], [3, 2]];
    const backSlots  = [[2, 0], [1, 0], [3, 0], [0, 0], [4, 0], [2, 1], [1, 1], [3, 1]];
    let fi = 0, bi = 0;

    if (isBoss) {
      const bStar = round >= 40 ? 3 : (round >= 20 ? 2 : 1);
      units.push({
        uid: 'boss_' + round,
        troopId: bossDef.baseTroop,
        star: bStar,
        c: 2, r: 3,
        items: [],
        isBoss: true,
        bossName: bossDef.name,
        bossPal: bossDef.pal,
        bossHpMult: bossDef.hpMult,
        bossAtkMult: bossDef.atkMult
      });
      fi = 1;
    }

    for (let i = 0; i < count; i++) {
      const pIdx = (i + round) % (maxTierIdx + 1);
      const tid = arch.pool[pIdx];
      const tr = D.TROOP_MAP[tid];
      let star = 1;
      if (round >= 11 && i < Math.floor((round - 7) / 5)) star = 2;
      if (round >= 34 && i < Math.floor((round - 30) / 8)) star = 3;
      if (round >= 55 && star < 2) star = 2;

      const isFront = (tr.role === 'tank' || tr.role === 'melee');
      let pos;
      if (isFront && fi < frontSlots.length) pos = frontSlots[fi++];
      else if (bi < backSlots.length) pos = backSlots[bi++];
      else pos = frontSlots[fi++ % frontSlots.length];

      units.push({
        uid: 'e_' + round + '_' + i,
        troopId: tid,
        star,
        c: pos[0], r: pos[1],
        items: []
      });
    }

    return {
      round,
      isBoss,
      name: isBoss ? bossDef.name : arch.name,
      subtitle: isBoss ? (round > 50 ? 'Endless Boss' : bossDef.title) : (D.TRAITS[arch.trait].icon + ' ' + D.TRAITS[arch.trait].name + ' Comp'),
      trait: arch.trait,
      statMult,
      units
    };
  }

  // ---- Mid-Run Choices ----
  function makeAugmentChoice(run, rng) {
    const rand = rng || Math.random;
    const avail = D.AUGMENTS.filter(a => !run.augments.includes(a.id));
    const pool = avail.length >= 3 ? avail : D.AUGMENTS;
    const shuffled = [...pool].sort(() => rand() - 0.5);
    return {
      kind: 'augment',
      title: 'Runic Augment',
      subtitle: 'Choose 1 permanent blessing for this run',
      options: shuffled.slice(0, 3).map(a => ({ id: a.id, name: a.name, icon: a.icon, desc: a.desc }))
    };
  }

  function makeDraftChoice(run, rng) {
    const rand = rng || Math.random;
    const pool = getUnlockedPool(run.metaSnap);
    const minCost = run.round >= 35 ? 3 : (run.round >= 15 ? 2 : 1);
    const highPool = pool.filter(t => t.cost >= minCost);
    const pickTroop = () => highPool[Math.floor(rand() * highPool.length)];
    const pickItem = () => D.ITEMS[Math.floor(rand() * D.ITEMS.length)];

    const options = [];
    for (let i = 0; i < 3; i++) {
      const tr = pickTroop();
      const it = pickItem();
      const bonusSparks = i === 2 ? 6 : 3;
      options.push({
        id: 'draft_' + i,
        troopId: tr.id,
        itemId: it.id,
        sparks: bonusSparks,
        name: tr.name + ' + ' + it.name,
        icon: it.icon,
        desc: `${tr.cost}⚡ ${tr.name} (${tr.traits.map(x => D.TRAITS[x].icon).join('')}) + ${it.name} (${it.desc}) + ${bonusSparks}⚡`
      });
    }
    return {
      kind: 'draft',
      title: 'Skyforge Draft',
      subtitle: 'Pick 1 forged troop & relic bundle',
      options
    };
  }

  function applyChoice(run, optIdx) {
    const ch = run.pendingChoice;
    if (!ch) return { ok: false };
    if (ch.kind === 'victory') {
      run.pendingChoice = null;
      if (optIdx === 0) {
        run.endless = true;
        return { ok: true, endless: true };
      } else {
        run.over = true;
        run.wonCampaign = true;
        return { ok: true, finish: true };
      }
    }
    const opt = ch.options[optIdx];
    if (!opt) return { ok: false };
    let merged = [];
    if (ch.kind === 'augment') {
      run.augments.push(opt.id);
      const a = D.AUGMENT_MAP[opt.id];
      if (a && a.instantSparks) run.sparks += a.instantSparks;
      if (a && a.instantXp) addXp(run, a.instantXp);
      if (a && a.instantHeal) run.hp = Math.min(run.maxHp, run.hp + a.instantHeal);
    } else if (ch.kind === 'draft') {
      run.sparks += (opt.sparks || 0);
      if (opt.itemId) run.itemBag.push(opt.itemId);
      if (opt.troopId) {
        const unit = { uid: nextUid(run), troopId: opt.troopId, star: 1, c: -1, r: -1, items: [] };
        const bi = firstEmptyBench(run);
        if (bi >= 0) run.bench[bi] = unit;
        else if (run.board.length < getMaxBoard(run)) {
          const hex = firstEmptyBoardHex(run, true);
          unit.c = hex.c; unit.r = hex.r;
          run.board.push(unit);
        } else {
          run.bench.push(unit);
        }
        merged = checkMerges(run);
        if (run.bench.length > BENCH_SIZE) run.bench.length = BENCH_SIZE;
      }
    }
    run.pendingChoice = null;
    return { ok: true, merged };
  }

  // ---- Hex Auto-Combat Engine ----
  function buildCombatant(u, team, traits, statMult, run) {
    const tr = D.TROOP_MAP[u.troopId];
    const sm = D.STAR_MULT[u.star] || D.STAR_MULT[1];
    let hpMult = sm.hp * statMult;
    let atkMult = sm.atk * statMult;
    let abMult = sm.ab * statMult;
    let aspdMult = 1.0;
    let armor = tr.armor;
    let crit = 0.08;
    let critDmg = 0.50;
    let vamp = 0;
    let regen = 0;
    let shield = 0;
    let startMana = 0;
    let manaMult = 1.0;
    let thorns = 0;
    let burnDmg = 0;
    let emberBoom = 0;
    let chillSlow = 0;
    let freezeEvery = 0;
    let stormBolts = 0;
    let stormDmg = 0;
    let drAboveHalf = 0;

    if (u.isBoss) {
      hpMult *= (u.bossHpMult || 2.5);
      atkMult *= (u.bossAtkMult || 1.35);
      abMult *= 1.35;
    }

    // Trait bonuses
    const act = traits.active;
    if (act.ironclad && tr.traits.includes('ironclad')) {
      armor += act.ironclad.armor;
      shield += act.ironclad.shield;
      thorns += act.ironclad.thorns;
    }
    if (act.ember && tr.traits.includes('ember')) {
      atkMult *= (1 + act.ember.atkPct);
      burnDmg += act.ember.burn;
      emberBoom += act.ember.boom;
    }
    if (act.frost && tr.traits.includes('frost')) {
      hpMult *= (1 + act.frost.hpPct);
      chillSlow = Math.max(chillSlow, act.frost.slow);
      freezeEvery = act.frost.freezeEvery;
    }
    if (act.storm && tr.traits.includes('storm')) {
      aspdMult += act.storm.aspd;
      stormBolts = act.storm.bolts;
      stormDmg = act.storm.boltDmg;
    }
    if (act.shadow && tr.traits.includes('shadow')) {
      crit += act.shadow.crit;
      critDmg += act.shadow.critDmg;
      vamp += act.shadow.vamp;
    }
    if (act.aether) {
      const dbl = tr.traits.includes('aether') ? 1.0 : 0.5;
      manaMult += act.aether.manaPct * dbl;
      abMult *= (1 + act.aether.apPct * dbl);
    }
    if (act.verdant) {
      if (tr.traits.includes('verdant')) regen += act.verdant.regen;
      drAboveHalf = Math.max(drAboveHalf, act.verdant.drAboveHalf);
    }

    // Player augments + meta upgrades
    if (team === 'player' && run) {
      const up = (run.metaSnap && run.metaSnap.upgrades) || {};
      hpMult *= (1 + (up.team_hp || 0) * 0.03 + augVal(run, 'teamHp'));
      atkMult *= (1 + (up.team_atk || 0) * 0.03 + augVal(run, 'teamAtk'));
      aspdMult += augVal(run, 'teamAspd');
      vamp += augVal(run, 'teamVamp');
      startMana += augVal(run, 'startMana');
      shield += augVal(run, 'teamShield');
      if (u.star >= 2) {
        const sd = augVal(run, 'starDmg');
        atkMult *= (1 + sd);
        abMult *= (1 + sd);
      }
    }

    // Equipped items
    if (u.items && u.items.length) {
      for (const iid of u.items) {
        const it = D.ITEM_MAP[iid];
        if (!it) continue;
        if (it.hpPct) hpMult *= (1 + it.hpPct);
        if (it.atkPct) atkMult *= (1 + it.atkPct);
        if (it.apPct) abMult *= (1 + it.apPct);
        if (it.aspd) aspdMult += it.aspd;
        if (it.armor) armor += it.armor;
        if (it.crit) crit += it.crit;
        if (it.vamp) vamp += it.vamp;
        if (it.regen) regen += it.regen;
        if (it.startMana) startMana += it.startMana;
      }
    }

    const maxHp = Math.round(tr.hp * hpMult);
    const atk = Math.round(tr.atk * atkMult);
    return {
      uid: u.uid,
      troopId: u.troopId,
      name: u.isBoss ? u.bossName : tr.name,
      star: u.star,
      team,
      role: tr.role,
      traits: tr.traits,
      isBoss: !!u.isBoss,
      bossPal: u.bossPal || null,
      c: u.c, r: u.r,
      x: u.c, y: u.r, // interpolated visual coords
      maxHp, hp: maxHp,
      shield: Math.round(shield),
      atk,
      aspd: tr.aspd * aspdMult,
      range: tr.range,
      mana: Math.min(tr.manaMax, startMana),
      manaMax: tr.manaMax,
      manaMult,
      armor,
      crit: Math.min(0.95, crit),
      critDmg,
      vamp,
      regen,
      thorns,
      burnDmg,
      emberBoom,
      chillSlow,
      freezeEvery,
      stormBolts,
      stormDmg,
      drAboveHalf,
      abMult,
      atkCd: 0.25,
      moveCd: 0,
      stunT: 0,
      chillT: 0,
      chillAmt: 0,
      burnT: 0,
      burnDps: 0,
      hitCount: 0,
      alive: true,
      castFlash: 0,
      hitFlash: 0,
      items: u.items ? [...u.items] : []
    };
  }

  class CombatSim {
    constructor(run, enemyWave) {
      this.time = 0;
      this.done = false;
      this.winner = null; // 'player' | 'enemy'
      this.events = []; // drained by renderer
      this.enemyWave = enemyWave;
      this.pTraits = computeTraits(run.board, run.augments);
      this.eTraits = computeTraits(enemyWave.units, []);
      this.units = [];

      for (const u of run.board) {
        this.units.push(buildCombatant(u, 'player', this.pTraits, 1.0, run));
      }
      for (const u of enemyWave.units) {
        this.units.push(buildCombatant(u, 'enemy', this.eTraits, enemyWave.statMult, null));
      }

      // Shadow leap at t = 0
      this._shadowLeap();
    }

    _occupiedSet(exclude) {
      const s = new Set();
      for (const u of this.units) {
        if (u.alive && u !== exclude) s.add(u.c + ',' + u.r);
      }
      return s;
    }

    _shadowLeap() {
      for (const u of this.units) {
        if (!u.alive) continue;
        if (!u.traits.includes('shadow') && u.role !== 'assassin') continue;
        const targetRow = u.team === 'player' ? 0 : 7;
        const occ = this._occupiedSet(u);
        let best = null, bestD = 99;
        for (const r of (u.team === 'player' ? [0, 1, 2] : [7, 6, 5])) {
          for (let c = 0; c < COLS; c++) {
            if (!occ.has(c + ',' + r)) {
              const d = Math.abs(c - u.c) + Math.abs(r - targetRow) * 2;
              if (d < bestD) { bestD = d; best = [c, r]; }
            }
          }
          if (best) break;
        }
        if (best) {
          this.events.push({ type: 'leap', from: [u.c, u.r], to: best, color: '#c084fc' });
          u.c = best[0]; u.r = best[1];
          u.x = u.c; u.y = u.r;
        }
      }
    }

    _enemiesOf(u) {
      return this.units.filter(x => x.alive && x.team !== u.team);
    }

    _alliesOf(u) {
      return this.units.filter(x => x.alive && x.team === u.team);
    }

    _nearestEnemy(u) {
      const foes = this._enemiesOf(u);
      let best = null, bestD = 999;
      for (const f of foes) {
        const d = hexDist(u.c, u.r, f.c, f.r);
        if (d < bestD || (d === bestD && f.hp < best.hp)) { bestD = d; best = f; }
      }
      return { target: best, dist: bestD };
    }

    _dealDamage(src, dst, rawDmg, opts) {
      if (!dst.alive || rawDmg <= 0) return 0;
      const o = opts || {};
      const otMult = this.time > 35 ? (1 + (this.time - 35) * 0.12) : 1.0;
      let dmg = rawDmg * otMult;
      const isCrit = !o.noCrit && Math.random() < (src ? src.crit : 0);
      if (isCrit && src) dmg *= (1 + src.critDmg);

      // Armor reduction: 100 / (100 + armor)
      const armorMit = 100 / (100 + Math.max(0, dst.armor));
      dmg *= armorMit;

      // Verdant 6 DR above 50% HP
      if (dst.drAboveHalf > 0 && dst.hp > dst.maxHp * 0.5) {
        dmg *= (1 - dst.drAboveHalf);
      }

      dmg = Math.max(1, Math.round(dmg));
      let rem = dmg;
      if (dst.shield > 0) {
        const abs = Math.min(dst.shield, rem);
        dst.shield -= abs;
        rem -= abs;
      }
      dst.hp -= rem;
      dst.hitFlash = 0.18;
      dst.mana = Math.min(dst.manaMax, dst.mana + 5 * dst.manaMult);

      if (src && src.vamp > 0 && rem > 0) {
        const heal = Math.round(rem * src.vamp);
        if (heal > 0) src.hp = Math.min(src.maxHp, src.hp + heal);
      }

      // Thorns reflect
      if (dst.thorns > 0 && src && src.alive && !o.isThorns) {
        this._dealDamage(dst, src, dmg * dst.thorns, { noCrit: true, isThorns: true });
      }

      this.events.push({ type: 'dmg', c: dst.c, r: dst.r, val: dmg, crit: isCrit, ability: !!o.ability });

      if (dst.hp <= 0) {
        dst.hp = 0;
        dst.alive = false;
        this.events.push({ type: 'die', c: dst.c, r: dst.r, color: dst.team === 'player' ? '#60a5fa' : '#f87171' });
        // Ember 6 explosion on kill
        if (src && src.emberBoom > 0 && !o.isBoom) {
          this.events.push({ type: 'nova', c: dst.c, r: dst.r, color: '#ff7b47', radius: 1.5 });
          for (const foe of this._enemiesOf(src)) {
            if (hexDist(dst.c, dst.r, foe.c, foe.r) <= 1) {
              this._dealDamage(src, foe, src.emberBoom, { ability: true, isBoom: true });
            }
          }
        }
      }
      return dmg;
    }

    _healUnit(dst, amt) {
      if (!dst.alive || amt <= 0) return;
      const v = Math.round(amt);
      dst.hp = Math.min(dst.maxHp, dst.hp + v);
      this.events.push({ type: 'heal', c: dst.c, r: dst.r, val: v });
    }

    _castAbility(u, target) {
      const tr = D.TROOP_MAP[u.troopId];
      u.mana = 0;
      u.castFlash = 0.35;
      const val = tr.abVal * u.abMult;
      const v2 = tr.abVal2;
      const foes = this._enemiesOf(u);
      const allies = this._alliesOf(u);
      const col = tr.pal[1] || '#fbbf24';

      switch (tr.abType) {
        case 'shield_nova':
          u.shield += Math.round(val);
          this.events.push({ type: 'nova', c: u.c, r: u.r, color: col, radius: 1.6 });
          for (const f of foes) {
            if (hexDist(u.c, u.r, f.c, f.r) <= 2) this._dealDamage(u, f, v2 * u.abMult, { ability: true });
          }
          break;
        case 'single_burst':
          if (target) {
            this.events.push({ type: 'proj', from: [u.c, u.r], to: [target.c, target.r], color: col });
            this._dealDamage(u, target, val, { ability: true });
          }
          break;
        case 'multi_shot': {
          const sorted = [...foes].sort((a, b) => hexDist(u.c, u.r, a.c, a.r) - hexDist(u.c, u.r, b.c, b.r));
          for (let i = 0; i < v2 && sorted.length > 0; i++) {
            const t = sorted[i % sorted.length];
            this.events.push({ type: 'proj', from: [u.c, u.r], to: [t.c, t.r], color: col });
            this._dealDamage(u, t, val, { ability: true });
          }
          break;
        }
        case 'heal_ally': {
          const low = [...allies].sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp))[0];
          if (low) {
            this._healUnit(low, val);
            low.mana = Math.min(low.manaMax, low.mana + v2);
            this.events.push({ type: 'proj', from: [u.c, u.r], to: [low.c, low.r], color: '#4ade80' });
          }
          break;
        }
        case 'stun_hit':
          if (target) {
            this.events.push({ type: 'proj', from: [u.c, u.r], to: [target.c, target.r], color: col });
            this._dealDamage(u, target, val, { ability: true });
            if (target.alive) target.stunT = Math.max(target.stunT, v2);
          }
          break;
        case 'aoe_self':
          this.events.push({ type: 'nova', c: u.c, r: u.r, color: col, radius: 1.8 });
          for (const f of foes) {
            if (hexDist(u.c, u.r, f.c, f.r) <= 2) {
              this._dealDamage(u, f, val, { ability: true });
              f.chillT = Math.max(f.chillT, 2.5);
              f.chillAmt = Math.max(f.chillAmt, 0.25);
            }
          }
          break;
        case 'aoe_self_stun':
          this.events.push({ type: 'nova', c: u.c, r: u.r, color: col, radius: 2.0 });
          for (const f of foes) {
            if (hexDist(u.c, u.r, f.c, f.r) <= 2) {
              this._dealDamage(u, f, val, { ability: true });
              if (f.alive) f.stunT = Math.max(f.stunT, v2);
            }
          }
          break;
        case 'chain_hit': {
          const sorted = [...foes].sort((a, b) => hexDist(u.c, u.r, a.c, a.r) - hexDist(u.c, u.r, b.c, b.r));
          let prev = u;
          for (let i = 0; i < Math.min(v2, sorted.length); i++) {
            const t = sorted[i];
            this.events.push({ type: 'bolt', from: [prev.c, prev.r], to: [t.c, t.r], color: col });
            this._dealDamage(u, t, val * (i === 0 ? 1 : 0.78), { ability: true });
            prev = t;
          }
          break;
        }
        case 'aoe_target':
          if (target) {
            this.events.push({ type: 'proj', from: [u.c, u.r], to: [target.c, target.r], color: col });
            this.events.push({ type: 'nova', c: target.c, r: target.r, color: col, radius: 1.5 });
            for (const f of foes) {
              if (hexDist(target.c, target.r, f.c, f.r) <= 1) {
                this._dealDamage(u, f, f === target ? val : val * 0.68, { ability: true });
              }
            }
          }
          break;
        case 'self_heal_stun': {
          this._healUnit(u, val);
          const sorted = [...foes].sort((a, b) => hexDist(u.c, u.r, a.c, a.r) - hexDist(u.c, u.r, b.c, b.r));
          for (let i = 0; i < Math.min(2, sorted.length); i++) {
            sorted[i].stunT = Math.max(sorted[i].stunT, v2);
            this._dealDamage(u, sorted[i], u.atk * 1.1, { ability: true });
          }
          break;
        }
        case 'team_heal': {
          const low = [...allies].sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp)).slice(0, v2);
          for (const a of low) this._healUnit(a, val);
          if (target) this._dealDamage(u, target, val * 0.65, { ability: true });
          break;
        }
        case 'team_shield': {
          const low = [...allies].sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp)).slice(0, 4);
          for (const a of low) a.shield += Math.round(val);
          this.events.push({ type: 'nova', c: u.c, r: u.r, color: col, radius: 2.0 });
          if (target) this._dealDamage(u, target, v2 * u.abMult, { ability: true });
          break;
        }
        case 'drain_nova': {
          this.events.push({ type: 'nova', c: u.c, r: u.r, color: col, radius: 1.9 });
          let dealt = 0;
          for (const f of foes) {
            if (hexDist(u.c, u.r, f.c, f.r) <= 2) dealt += this._dealDamage(u, f, val, { ability: true });
          }
          if (dealt > 0) this._healUnit(u, dealt * v2);
          break;
        }
      }
    }

    step(dt) {
      if (this.done) return;
      this.time += dt;

      for (const u of this.units) {
        if (!u.alive) continue;
        // Smooth visual position interpolation
        u.x += (u.c - u.x) * Math.min(1, dt * 12);
        u.y += (u.r - u.y) * Math.min(1, dt * 12);
        if (u.castFlash > 0) u.castFlash = Math.max(0, u.castFlash - dt);
        if (u.hitFlash > 0) u.hitFlash = Math.max(0, u.hitFlash - dt);

        // Regen
        if (u.regen > 0 && u.hp < u.maxHp) {
          u.hp = Math.min(u.maxHp, u.hp + u.maxHp * u.regen * dt);
        }
        // Burn DoT
        if (u.burnT > 0) {
          u.burnT -= dt;
          const bd = u.burnDps * dt;
          u.hp -= bd;
          if (u.hp <= 0) {
            u.hp = 0; u.alive = false;
            this.events.push({ type: 'die', c: u.c, r: u.r, color: '#ff7b47' });
            continue;
          }
        }
        if (u.chillT > 0) {
          u.chillT -= dt;
          if (u.chillT <= 0) u.chillAmt = 0;
        }
        if (u.stunT > 0) {
          u.stunT -= dt;
          continue;
        }

        const { target, dist } = this._nearestEnemy(u);
        if (!target) continue;

        if (dist <= u.range) {
          u.atkCd -= dt * (1 - u.chillAmt);
          if (u.atkCd <= 0) {
            if (u.mana >= u.manaMax) {
              this._castAbility(u, target);
            } else {
              u.hitCount++;
              if (u.range > 1) {
                const tr = D.TROOP_MAP[u.troopId];
                this.events.push({ type: 'proj', from: [u.c, u.r], to: [target.c, target.r], color: tr.pal[1] || '#fff' });
              }
              this._dealDamage(u, target, u.atk);
              u.mana = Math.min(u.manaMax, u.mana + 12 * u.manaMult);

              // Trait on-hit procs
              if (u.burnDmg > 0 && target.alive) {
                target.burnT = 3.0;
                target.burnDps = Math.max(target.burnDps, u.burnDmg / 3.0);
              }
              if (u.chillSlow > 0 && target.alive) {
                target.chillT = 2.5;
                target.chillAmt = Math.max(target.chillAmt, u.chillSlow);
                if (u.freezeEvery > 0 && u.hitCount % u.freezeEvery === 0) {
                  target.stunT = Math.max(target.stunT, 1.3);
                }
              }
              if (u.stormBolts > 0 && u.hitCount % 3 === 0) {
                const foes = this._enemiesOf(u)
                  .sort((a, b) => hexDist(target.c, target.r, a.c, a.r) - hexDist(target.c, target.r, b.c, b.r))
                  .slice(0, u.stormBolts);
                let prev = target;
                for (const f of foes) {
                  this.events.push({ type: 'bolt', from: [prev.c, prev.r], to: [f.c, f.r], color: '#ffd447' });
                  this._dealDamage(u, f, u.stormDmg, { ability: true });
                  prev = f;
                }
              }
            }
            u.atkCd = 1 / Math.max(0.25, u.aspd);
          }
        } else {
          u.moveCd -= dt;
          if (u.moveCd <= 0) {
            const occ = this._occupiedSet(u);
            const nbrs = hexNeighbors(u.c, u.r);
            let best = null, bestD = dist;
            for (const [nc, nr] of nbrs) {
              if (occ.has(nc + ',' + nr)) continue;
              const d = hexDist(nc, nr, target.c, target.r);
              if (d < bestD) { bestD = d; best = [nc, nr]; }
            }
            if (best) {
              u.c = best[0]; u.r = best[1];
              u.moveCd = 0.42;
            } else {
              u.moveCd = 0.20;
            }
          }
        }
      }

      const pAlive = this.units.filter(u => u.alive && u.team === 'player').length;
      const eAlive = this.units.filter(u => u.alive && u.team === 'enemy').length;
      if (pAlive === 0 || eAlive === 0 || this.time >= 55) {
        this.done = true;
        if (eAlive === 0 && pAlive > 0) this.winner = 'player';
        else if (pAlive === 0) this.winner = 'enemy';
        else this.winner = pAlive >= eAlive ? 'player' : 'enemy';
      }
    }

    runToEnd() {
      let guard = 0;
      while (!this.done && guard < 1500) {
        this.step(0.05);
        guard++;
      }
      return this.getResult();
    }

    getResult() {
      const pAlive = this.units.filter(u => u.alive && u.team === 'player').length;
      const eAlive = this.units.filter(u => u.alive && u.team === 'enemy').length;
      return {
        winner: this.winner,
        pAlive,
        eAlive,
        duration: this.time,
        isBoss: this.enemyWave.isBoss,
        waveName: this.enemyWave.name
      };
    }
  }

  // ---- Round Resolution & Economy ----
  function resolveRound(run, res, rng) {
    const rand = rng || Math.random;
    const won = res.winner === 'player';
    let hpDelta = 0;
    let droppedItem = null;

    if (won) {
      run.wins++;
      run.streak = run.streak >= 0 ? run.streak + 1 : 1;
      const winHeal = augVal(run, 'winHeal');
      if (winHeal > 0) {
        run.hp = Math.min(run.maxHp, run.hp + winHeal);
        hpDelta += winHeal;
      }
      if (res.isBoss) {
        run.bossesSlain++;
        run.hp = Math.min(run.maxHp, run.hp + 15);
        hpDelta += 15;
        droppedItem = D.ITEMS[Math.floor(rand() * D.ITEMS.length)].id;
        run.itemBag.push(droppedItem);
      }
    } else {
      run.losses++;
      run.streak = run.streak <= 0 ? run.streak - 1 : -1;
      const baseLoss = 4 + Math.floor(run.round / 9);
      const rawLoss = baseLoss + res.eAlive * 2.5;
      const cap = res.isBoss ? 24 : 18;
      const loss = Math.min(cap, Math.round(rawLoss));
      run.hp = Math.max(0, run.hp - loss);
      hpDelta = -loss;
      // Comeback mechanic: free reroll after any loss!
      run.freeRolls += 1;
    }

    // Economy: base income + interest + streak
    const baseInc = 6 + Math.min(4, Math.floor(run.round / 10));
    const interest = Math.min(getInterestCap(run), Math.floor(run.sparks / 10));
    const absStreak = Math.abs(run.streak);
    const streakBonus = absStreak >= 4 ? 3 : (absStreak >= 3 ? 2 : (absStreak >= 2 ? 1 : 0));
    const totalIncome = baseInc + interest + streakBonus + (won ? 1 : 0);
    run.sparks += totalIncome;

    // Passive XP
    addXp(run, 2 + augVal(run, 'bonusXp'));

    // Twin Sparks augment free roll
    run.freeRolls += augVal(run, 'freeRoll');

    // Milestone item drop on rounds 8, 18, 28, 38, 48...
    if (!droppedItem && run.round % 10 === 8 && run.hp > 0) {
      droppedItem = D.ITEMS[Math.floor(rand() * D.ITEMS.length)].id;
      run.itemBag.push(droppedItem);
    }

    run.lastLog = {
      round: run.round,
      won,
      waveName: res.waveName,
      isBoss: res.isBoss,
      hpDelta,
      income: { baseInc, interest, streakBonus, winBonus: won ? 1 : 0, total: totalIncome },
      droppedItem
    };

    if (run.hp <= 0) {
      run.over = true;
      return run.lastLog;
    }

    const finishedRound = run.round;
    run.round++;

    // Refresh shop unless locked
    if (!run.locked) rollShop(run, true, rand);
    else run.locked = false;

    // Check Campaign Victory at Round 50 -> offer Endless Mode!
    if (finishedRound === 50 && won && !run.victoryPrompted) {
      run.victoryPrompted = true;
      run.pendingChoice = {
        kind: 'victory',
        title: 'Skyforge Conquered!',
        subtitle: 'You defeated the Skyforge Emperor on Round 50!',
        options: [
          { id: 'endless', name: 'Enter Endless Mode', icon: '♾️', desc: 'Keep your army and push past Round 50 with escalating foes!' },
          { id: 'finish',  name: 'Claim Victory & Shards', icon: '🏆', desc: 'End the run now and bank all Rune Shards.' }
        ]
      };
    } else if (run.round === 3 || (run.round >= 12 && (run.round - 2) % 10 === 0)) {
      run.pendingChoice = makeAugmentChoice(run, rand);
    } else if (run.round % 10 === 5) {
      run.pendingChoice = makeDraftChoice(run, rand);
    }

    return run.lastLog;
  }

  function calcRunShards(run, meta) {
    const base = Math.round(run.round * 2.2 + run.wins * 1.2 + run.bossesSlain * 12 + run.threeStars * 8);
    const mult = 1 + ((meta && meta.upgrades && meta.upgrades.shard_gain) || 0) * 0.15;
    return Math.max(5, Math.round(base * mult));
  }

  const api = {
    COLS, ROWS, BENCH_SIZE,
    hexDist, hexNeighbors,
    defaultMeta, isTroopUnlocked, getUnlockedPool,
    augVal, getMaxBoard, getInterestCap,
    createRun, rollShop, buyShopSlot, sellUnit, sellValue,
    buyXp, addXp, moveUnitToBoard, moveUnitToBench, equipItem,
    checkMerges, computeTraits, generateEnemyWave,
    applyChoice, CombatSim, resolveRound, calcRunShards,
    allOwnedUnits, countCopies, firstEmptyBench, firstEmptyBoardHex
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RFT_SIM = api;
})(typeof window !== 'undefined' ? window : globalThis);
