(function(root) {
  'use strict';

  const D = (typeof module !== 'undefined' && module.exports) ? require('./data.js') : root.RFT_DATA;
  const S = (typeof module !== 'undefined' && module.exports) ? require('./sim.js') : root.RFT_SIM;
  const TD = (typeof module !== 'undefined' && module.exports) ? require('./td_data.js') : root.RFT_TD_DATA;

  function startHpRefund(lv) {
    let sum = 0;
    for (let i = 0; i < lv; i++) sum += 20 + i * 15;
    return sum;
  }


  // v1.4: board power = total DPS of all heroes (damage × attacks/sec × crit factor × projectiles)
  function heroDps(run, i) {
    const st = computeHeroStats(run, i);
    if (!st) return 0;
    const critF = 1 + Math.min(1, st.crit || 0) * (st.critDmg || 0.5);
    return st.dmg * st.aspd * critF * Math.max(1, st.proj || 1);
  }
  function boardPower(run) {
    let p = 0;
    for (let i = 0; i < run.slots.length; i++) if (run.slots[i]) p += heroDps(run, i);
    return p;
  }
  function tierPerks(tier) {
    const t = TD.TD_TIERS[tier] || {};
    const out = [];
    if (t.rangeMult > 1) out.push(`+${Math.round((t.rangeMult - 1) * 100)}% range`);
    if (t.critBonus) out.push(`+${Math.round(t.critBonus * 100)}% crit`);
    if (t.armorPierce) out.push(`ignores ${Math.round(t.armorPierce * 100)}% armor`);
    if (t.extraTargets) out.push(`hits +${t.extraTargets} target`);
    if (TD.MILESTONE_TIERS.includes(tier)) out.push('FREE Power-Up');
    return out;
  }
  function previewMerge(run, fromIdx, toIdx) {
    const src = run.slots[fromIdx], dst = run.slots[toIdx];
    if (!src || !dst || fromIdx === toIdx) return null;
    if (src.troopId !== dst.troopId || src.tier !== dst.tier || dst.tier >= TD.MAX_TIER) return null;
    const clone = JSON.parse(JSON.stringify(run));
    const before = boardPower(clone);
    const copiesBefore = clone.slots.filter(o => o && o.troopId === src.troopId).length;
    clone.slots[fromIdx] = null;
    clone.slots[toIdx].tier += 1;
    const after = boardPower(clone);
    const newTier = dst.tier + 1;
    const squadBefore = Math.min(TD.SQUAD_MAX, (copiesBefore - 1) * TD.SQUAD_BONUS);
    const squadAfter = Math.min(TD.SQUAD_MAX, Math.max(0, copiesBefore - 2) * TD.SQUAD_BONUS);
    return {
      troopId: src.troopId, fromTier: src.tier, newTier,
      before: Math.round(before), after: Math.round(after),
      changePct: before > 0 ? Math.round((after / before - 1) * 100) : 0,
      gains: ['Frees 1 tile', ...tierPerks(newTier).map(p => `${TD.TD_TIERS[newTier].name}: ${p}`)],
      losses: [
        `One fewer ${D.TROOP_MAP[src.troopId].name} on the path`,
        ...(squadBefore !== squadAfter ? [`Squad bonus ${Math.round(squadBefore * 100)}% → ${Math.round(squadAfter * 100)}%`] : [])
      ],
      squadBefore, squadAfter, copiesBefore
    };
  }

  // ---- v1.5 roster migration: cut heroes become their closest replacement ----
  function migrateHeroMeta(m) {
    if (!m || m.v15) return m;
    m.v15 = true;
    const R = D.HERO_REMAP;
    const owned = Array.isArray(m.unlocked) ? m.unlocked : [];
    const next = [];
    for (const id of owned) {
      const nid = R[id] || id;
      if (!next.includes(nid)) next.push(nid);
    }
    // Heroes bought with shards: if the replacement is a level unlock the player has not reached, keep it anyway.
    m.unlocked = next.filter(id => TD.HERO_UNLOCKS[id]);
    if (Array.isArray(m.loadout)) {
      // A hero in the saved loadout was owned, so its replacement stays available.
      for (const id of m.loadout) {
        const nid = D.remapHeroId(id);
        if (D.HERO_REMAP[id] && TD.HERO_UNLOCKS[nid] && TD.HERO_UNLOCKS[nid].kind !== 'starter' && !m.unlocked.includes(nid)) m.unlocked.push(nid);
      }
      m.loadout = dedupeMapped(m.loadout);
    }
    return m;
  }
  function dedupeMapped(list) {
    const out = [];
    for (const id of list || []) {
      const nid = D.remapHeroId(id);
      if (TD.HERO_UNLOCKS[nid] && !out.includes(nid)) out.push(nid);
    }
    return out;
  }
  // v1.6: old in-progress runs keep their bought power-ups and odds; unspent shop offers are simply dropped.
  function migrateTdRunV16(run) {
    if (!run || run.v16) return run;
    run.v16 = true;
    run.heroUpgrades = run.heroUpgrades || {};
    if (run.autoWave === undefined) run.autoWave = true;
    run.powerUpOffer = [];
    if (run.pendingChoice && run.pendingChoice.kind === 'red_reward') {
      const tid = D.remapHeroId(run.pendingChoice.troopId);
      if (tid) run.heroUpgrades[tid] = (run.heroUpgrades[tid] || 0) + 1;
      run.pendingChoice = null;
    }
    return run;
  }

  function migrateTdRun(run) {
    if (!run || typeof run !== 'object') return run;
    migrateTdRunV16(run);
    const R = D.remapHeroId;
    if (Array.isArray(run.slots)) {
      for (const h of run.slots) if (h && h.troopId) h.troopId = R(h.troopId);
    }
    if (Array.isArray(run.loadout)) {
      const mapped = dedupeMapped(run.loadout);
      for (const id of TD.STARTER_IDS) { if (mapped.length >= 5) break; if (!mapped.includes(id)) mapped.push(id); }
      run.loadout = mapped.slice(0, 5);
    }
    if (run.powerUps && typeof run.powerUps === 'object') {
      const pu = {};
      for (const [id, list] of Object.entries(run.powerUps)) {
        const nid = R(id);
        pu[nid] = (pu[nid] || []).concat(Array.isArray(list) ? list : []);
      }
      run.powerUps = pu;
    }
    if (Array.isArray(run.powerUpOffer)) {
      for (const o of run.powerUpOffer) if (o && o.troopId) o.troopId = R(o.troopId);
    }
    const ch = run.pendingChoice;
    if (ch) {
      if (ch.troopId) ch.troopId = R(ch.troopId);
      if (Array.isArray(ch.options)) for (const o of ch.options) if (o && o.troopId) o.troopId = R(o.troopId);
    }
    return run;
  }
  function migrateSkyforgeRun(run) {
    if (!run || typeof run !== 'object') return run;
    const fix = u => { if (u && u.troopId) u.troopId = D.remapHeroId(u.troopId); };
    if (Array.isArray(run.board)) run.board.forEach(fix);
    if (Array.isArray(run.bench)) run.bench.forEach(fix);
    if (Array.isArray(run.shop)) run.shop.forEach(fix);
    return run;
  }

  function ensureTdMeta(meta) {
    const m = meta || S.defaultMeta();
    if (!m.tdBestWave) m.tdBestWave = 0;
    if (!m.tdRuns) m.tdRuns = 0;
    if (!Array.isArray(m.tdBosses)) m.tdBosses = [];
    if (!m.tdAch || typeof m.tdAch !== 'object') m.tdAch = {};
    if (!Array.isArray(m.unlocked)) m.unlocked = [];
    if (!m.upgrades) m.upgrades = {};

    // v1.4 migration (runs once, never wipes anything)
    if (!m.v14) {
      m.v14 = true;
      const hadProgress = (m.tdRuns > 0) || (m.tdBestWave > 0) || (m.runsPlayed > 0) || (m.shards > 0) ||
        m.unlocked.length > 0 || Object.values(m.upgrades).some(v => v > 0) ||
        (Array.isArray(m.loadout) && m.loadout.some(id => id === 'mote_acolyte' || id === 'cinder_imp'));
      if (hadProgress) {
        // Former starters stay available to everyone who already had them
        for (const id of ['mote_acolyte', 'cinder_imp']) if (!m.unlocked.includes(id)) m.unlocked.push(id);
      }
      // Castle health is no longer upgradable: refund every shard spent on it
      const hpLv = m.upgrades.start_hp || 0;
      if (hpLv > 0) {
        m.shards = (m.shards || 0) + startHpRefund(hpLv);
        m.refundedHp = startHpRefund(hpLv);
        m.upgrades.start_hp = 0;
      }
      // Map old best wave onto the level map so veterans keep their progress
      if (!m.levelsCleared) m.levelsCleared = Math.max(0, Math.min(TD.LEVELS.length - 1, Math.floor((m.tdBestWave || 0) / 2)));
    }
    if (typeof m.levelsCleared !== 'number') m.levelsCleared = 0;
    if (!m.levelStars || typeof m.levelStars !== 'object') m.levelStars = {};
    if (!m.levelBest || typeof m.levelBest !== 'object') m.levelBest = {};

    migrateHeroMeta(m);

    // v1.6 migration (never wipes): players who already played skip the first-time tutorial.
    if (!m.v16) {
      m.v16 = true;
      const played = (m.levelsCleared || 0) > 0 || (m.tdRuns || 0) > 0 || (m.runsPlayed || 0) > 0 || (m.tdBestWave || 0) > 0;
      if (typeof m.tutorialDone !== 'boolean') m.tutorialDone = !!played;
    }

    if (!Array.isArray(m.loadout) || m.loadout.length !== 5) {
      m.loadout = TD.STARTER_IDS.slice(0, 5);
    } else {
      // Gracefully repair a loadout that contains heroes that are now locked or unknown
      const fixed = [];
      for (const id of m.loadout) {
        if (D.TROOP_MAP[id] && isHeroUnlocked(id, m) && !fixed.includes(id)) fixed.push(id);
      }
      for (const id of TD.STARTER_IDS) {
        if (fixed.length >= 5) break;
        if (!fixed.includes(id)) fixed.push(id);
      }
      m.loadout = fixed.slice(0, 5);
    }
    return m;
  }

  function isHeroUnlocked(troopId, meta) {
    const u = TD.HERO_UNLOCKS[troopId];
    if (!u || u.kind === 'starter') return true;
    return !!(meta && Array.isArray(meta.unlocked) && meta.unlocked.includes(troopId));
  }

  function legacyEarned(cond, m) {
    if (!cond) return false;
    if (cond.kind === 'wave') return (m.tdBestWave || 0) >= cond.target;
    if (cond.kind === 'boss') return Array.isArray(m.tdBosses) && m.tdBosses.includes(cond.target);
    if (cond.kind === 'ach') return !!(m.tdAch && m.tdAch[cond.target]);
    return false;
  }

  function getUnlockProgress(troopId, meta) {
    const m = meta || S.defaultMeta();
    if (!Array.isArray(m.unlocked)) m.unlocked = [];
    const u = TD.HERO_UNLOCKS[troopId];
    if (!u || u.kind === 'starter') return { unlocked: true, pct: 100, text: 'Starter Hero' };
    if (m.unlocked.includes(troopId)) return { unlocked: true, pct: 100, text: 'Unlocked' };
    if (u.kind === 'level') {
      const cleared = m.levelsCleared || 0;
      return { unlocked: false, pct: Math.min(99, Math.round((cleared / u.target) * 100)), text: `Beat Level ${u.target}` };
    }
    if (u.kind === 'shards') {
      const cur = m.shards || 0;
      return { unlocked: false, pct: Math.min(100, Math.round((cur / u.target) * 100)), text: `Beat Level ${u.target >= 100 ? 22 : (u.target >= 65 ? 16 : 7)} or buy for ${u.target} 💎`, canBuy: cur >= u.target, cost: u.target };
    }
    return { unlocked: false, pct: 0, text: u.label };
  }

  // Shard heroes also unlock by beating a level, so kids never have to buy them
  const SHARD_LEVEL = { aegis_templar: 7, tempest_oracle: 16, cinder_colossus: 22 };

  function checkUnlocks(meta, run) {
    const m = ensureTdMeta(meta);
    const newly = [];
    if (run) {
      if (run.wave > m.tdBestWave && !run.levelId) m.tdBestWave = run.wave;
      if (run.redCount > 0) m.tdAch.red_merge = true;
      if (run.powerUpsBought >= 10) m.tdAch.powerups_10 = true;
      if (run.wave >= 31 && !run.levelId) {
        const distinct = new Set(run.slots.filter(Boolean).map(h => h.troopId)).size;
        if (distinct > 0 && distinct <= 4) m.tdAch.wave30_4types = true;
      }
      // Level runs use difficulty-offset wave numbers, so they must not feed legacy boss unlocks
      if (Array.isArray(run.bossesDefeated) && !run.levelId) {
        for (const bw of run.bossesDefeated) {
          if (!m.tdBosses.includes(bw)) m.tdBosses.push(bw);
        }
      }
    }
    for (const tid of Object.keys(TD.HERO_UNLOCKS)) {
      if (isHeroUnlocked(tid, m)) continue;
      const u = TD.HERO_UNLOCKS[tid];
      let earned = false;
      if (u.kind === 'level' && (m.levelsCleared || 0) >= u.target) earned = true;
      else if (u.kind === 'level' && legacyEarned(u.legacy, m)) earned = true;
      else if (u.kind === 'wave' && m.tdBestWave >= u.target) earned = true;
      else if (u.kind === 'boss' && m.tdBosses.includes(u.target)) earned = true;
      else if (u.kind === 'ach' && m.tdAch[u.target]) earned = true;
      else if (u.kind === 'shards' && SHARD_LEVEL[tid] && (m.levelsCleared || 0) >= SHARD_LEVEL[tid]) earned = true;
      if (earned) {
        m.unlocked.push(tid);
        newly.push(tid);
      }
    }
    return newly;
  }

  function isLevelUnlocked(meta, levelId) {
    const m = meta || {};
    return levelId <= (m.levelsCleared || 0) + 1;
  }
  function isEndlessUnlocked(meta) {
    const m = meta || {};
    return (m.levelsCleared || 0) >= TD.ENDLESS_UNLOCK_LEVEL || (m.tdBestWave || 0) >= 20;
  }

  function tdAugVal(run, type) {
    let sum = 0;
    if (!run || !run.augments) return 0;
    for (const id of run.augments) {
      const a = TD.TD_AUGMENT_MAP[id];
      if (a && a.type === type) sum += a.val;
    }
    return sum;
  }

  function createTdRun(meta, customLoadout, rng, opts) {
    const m = ensureTdMeta(meta);
    const up = m.upgrades || {};
    const validLoadout = (customLoadout && customLoadout.length >= 1)
      ? customLoadout.filter(id => isHeroUnlocked(id, m)).slice(0, 5)
      : m.loadout.filter(id => isHeroUnlocked(id, m)).slice(0, 5);
    while (validLoadout.length < 5) {
      const fallback = TD.STARTER_IDS.find(id => !validLoadout.includes(id));
      if (!fallback) break;
      validLoadout.push(fallback);
    }
    // v1.4: castle HP is fixed per level (no meta HP upgrade)
    const lvl = opts && opts.levelId && opts.levelId !== 'endless' ? TD.LEVEL_MAP[opts.levelId] : null;
    const maxHp = lvl ? lvl.castleHp : 20;
    // Later levels start deeper into the difficulty curve, so they grant head-start Sparks to build a board
    const headStart = lvl ? Math.round((lvl.startDiff - 1) * 9) : 0;
    const startSparks = 38 + (up.start_sparks || 0) * 4 + headStart;
    const run = {
      mode: 'td',
      version: D.VERSION,
      hp: maxHp,
      maxHp,
      sparks: startSparks,
      wave: 1,
      levelId: lvl ? lvl.id : (opts && opts.levelId === 'endless' ? 'endless' : null),
      levelWaves: lvl ? lvl.waves : 0,
      diffWave: lvl ? lvl.startDiff : 1,
      levelTime: 0,
      coreDamage: 0,
      slots: new Array(TD.TD_SLOTS.length).fill(null),
      summons: 0,
      summonOddsLv: 1,
      loadout: validLoadout,
      powerUps: {},
      powerUpOffer: null,
      augments: [],
      pendingChoice: null,
      merges: 0,
      redCount: 0,
      powerUpsBought: 0,
      bossesSlain: 0,
      bossesDefeated: [],
      kills: 0,
      endless: false,
      victoryPrompted: false,
      over: false,
      autoWave: true,
      heroUpgrades: {},
      v16: true,
      _uid: 0,
      metaSnap: { upgrades: { ...up } }
    };
    // Give 2 free Light Blue starter summons on prime central tiles so Wave 1 is ready immediately
    const rand = rng || Math.random;
    const s0 = validLoadout[0];
    const s1 = validLoadout[1 % validLoadout.length];
    run.slots[2] = { uid: 'h1', troopId: s0, tier: 1 };
    run.slots[7] = { uid: 'h2', troopId: s1, tier: 1 };
    run._uid = 2;
    rollPowerUpOffer(run, false, rand);
    return run;
  }

  function autoOddsLevel(run) {
    const w = run.wave || 1;
    return w >= 12 ? 2 : 1;
  }

  function getSummonCost(run) {
    const disc = Math.min(0.45, tdAugVal(run, 'costDisc'));
    const raw = 12 + Math.floor(run.summons * 3.0);
    return Math.max(5, Math.round(raw * (1 - disc)));
  }

  function getPowerUpCost(run, troopId) {
    const disc = Math.min(0.45, tdAugVal(run, 'costDisc'));
    const owned = (run.powerUps[troopId] || []).length;
    const raw = 15 + owned * 12;
    return Math.max(6, Math.round(raw * (1 - disc)));
  }

  // v1.6: one simple upgrade per hero type (Random Dice style). Each level: +18% damage and +6% attack speed for every copy.
  const HERO_UPGRADE = { dmg: 0.23, aspd: 0.07, max: 12 };
  function heroUpgradeLevel(run, troopId) {
    return (run.heroUpgrades && run.heroUpgrades[troopId]) || 0;
  }
  function getHeroUpgradeCost(run, troopId) {
    const disc = Math.min(0.45, tdAugVal(run, 'costDisc'));
    const lv = heroUpgradeLevel(run, troopId);
    return Math.max(6, Math.round((14 + lv * 9) * (1 - disc)));
  }
  function buyHeroUpgrade(run, troopId) {
    if (!run.loadout || !run.loadout.includes(troopId)) return { ok: false, reason: 'loadout' };
    const lv = heroUpgradeLevel(run, troopId);
    if (lv >= HERO_UPGRADE.max) return { ok: false, reason: 'max' };
    const cost = getHeroUpgradeCost(run, troopId);
    if (run.sparks < cost) return { ok: false, reason: 'sparks' };
    run.sparks -= cost;
    run.heroUpgrades = run.heroUpgrades || {};
    run.heroUpgrades[troopId] = lv + 1;
    run.powerUpsBought = (run.powerUpsBought || 0) + 1;
    return { ok: true, level: lv + 1, cost };
  }

  function getRerollOfferCost(run) {
    return 4;
  }

  function summonHero(run, rng) {
    const rand = rng || Math.random;
    const open = [];
    for (let i = 0; i < run.slots.length; i++) if (!run.slots[i]) open.push(i);
    if (!open.length) return { ok: false, reason: 'full' };
    const cost = getSummonCost(run);
    if (run.sparks < cost) return { ok: false, reason: 'sparks' };

    run.sparks -= cost;
    run.summons++;
    const slotIdx = open[Math.floor(rand() * open.length)];
    let troopId = run.loadout[Math.floor(rand() * run.loadout.length)];
    if (run.tutorialPair) {
      // First-time tutorial: the second summon matches the first hero so there is always a pair to merge.
      const lone = run.slots.find(h => h && h.tier === 1 && run.loadout.includes(h.troopId));
      if (lone) troopId = lone.troopId;
      run.tutorialPair = false;
    }

    // Roll tier from summonOddsLv + Lucky Anvil augment
    // v1.6: the Odds button is gone; summon quality now grows by itself as the level goes on.
    const oddsLv = Math.max(run.summonOddsLv || 1, autoOddsLevel(run));
    const od = TD.SUMMON_ODDS[oddsLv].odds;
    const lucky = Math.round(tdAugVal(run, 'purpleOdds') * 100);
    const goldP = od[2];
    const purpP = Math.min(100 - goldP, od[1] + lucky);
    const roll = rand() * 100;
    let tier = 1;
    if (roll < goldP) tier = 3;
    else if (roll < goldP + purpP) tier = 2;

    run._uid = (run._uid || 0) + 1;
    const hero = { uid: 'h' + run._uid, troopId, tier };
    run.slots[slotIdx] = hero;
    return { ok: true, slotIdx, hero, cost };
  }

  function upgradeSummonOdds(run) {
    if (run.summonOddsLv >= 5) return { ok: false, reason: 'max' };
    const cost = TD.SUMMON_ODDS[run.summonOddsLv].cost;
    if (run.sparks < cost) return { ok: false, reason: 'sparks' };
    run.sparks -= cost;
    run.summonOddsLv++;
    return { ok: true, level: run.summonOddsLv };
  }

  function makeHeroPowerUpChoice(troopId, isFreeRedReward, rng) {
    const rand = rng || Math.random;
    const pool = [...TD.getHeroPowerUpPool(troopId)].sort(() => rand() - 0.5).slice(0, 3);
    const tr = D.TROOP_MAP[troopId];
    return {
      kind: isFreeRedReward ? 'red_reward' : 'hero_powerup',
      troopId,
      title: isFreeRedReward ? `🔴 RED REWARD · ${tr.name}!` : `⚡ ${tr.name} Power-Up`,
      subtitle: isFreeRedReward
        ? `Merging to Red grants a FREE upgrade for all ${tr.name}s!`
        : `Applies to every ${tr.name} on the field and stacks`,
      options: pool.map(p => ({ ...p, troopId }))
    };
  }

  function mergeOrMove(run, fromIdx, toIdx, rng) {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= run.slots.length || toIdx >= run.slots.length) {
      return { ok: false };
    }
    const src = run.slots[fromIdx];
    if (!src) return { ok: false };
    const dst = run.slots[toIdx];
    if (!dst) {
      run.slots[toIdx] = src;
      run.slots[fromIdx] = null;
      return { ok: true, action: 'move', slotIdx: toIdx };
    }
    if (dst.troopId === src.troopId && dst.tier === src.tier && dst.tier < TD.MAX_TIER) {
      // MERGE UP!
      dst.tier += 1;
      run.slots[fromIdx] = null;
      run.merges++;
      let redReward = false;
      if (dst.tier === 4) run.redCount++;
      if (TD.MILESTONE_TIERS.includes(dst.tier)) {
        redReward = true;
        // v1.6: the free reward is automatic (+1 upgrade level for this hero), no popup.
        run.heroUpgrades = run.heroUpgrades || {};
        run.heroUpgrades[dst.troopId] = (run.heroUpgrades[dst.troopId] || 0) + 1;
      }
      return { ok: true, action: 'merge', slotIdx: toIdx, hero: dst, newTier: dst.tier, redReward };
    }
    // Swap
    run.slots[toIdx] = src;
    run.slots[fromIdx] = dst;
    return { ok: true, action: 'swap', slotIdx: toIdx };
  }

  function sellHero(run, slotIdx) {
    const h = run.slots[slotIdx];
    if (!h) return 0;
    const val = Math.round(6 * Math.pow(h.tier, 1.75));
    run.slots[slotIdx] = null;
    run.sparks += val;
    return val;
  }

  function rollPowerUpOffer(run, paid, rng) {
    const rand = rng || Math.random;
    if (paid) {
      const rc = getRerollOfferCost(run);
      if (run.sparks < rc) return false;
      run.sparks -= rc;
    }
    // Prefer hero types currently on board, fallback to loadout
    const onBoard = [...new Set(run.slots.filter(Boolean).map(h => h.troopId))];
    const candidates = onBoard.length >= 2 ? onBoard : run.loadout;
    const offer = [];
    for (let i = 0; i < 3; i++) {
      const tid = candidates[Math.floor(rand() * candidates.length)];
      const pool = TD.getHeroPowerUpPool(tid);
      const pick = pool[Math.floor(rand() * pool.length)];
      offer.push({ ...pick, troopId: tid, bought: false });
    }
    run.powerUpOffer = offer;
    return true;
  }

  function buyPowerUp(run, offerIdx, rng) {
    const offer = run.powerUpOffer;
    if (!offer || !offer[offerIdx] || offer[offerIdx].bought) return { ok: false, reason: 'empty' };
    const item = offer[offerIdx];
    const cost = getPowerUpCost(run, item.troopId);
    if (run.sparks < cost) return { ok: false, reason: 'sparks' };
    run.sparks -= cost;
    run.powerUps[item.troopId] = run.powerUps[item.troopId] || [];
    run.powerUps[item.troopId].push({ id: item.id, name: item.name, icon: item.icon, stat: item.stat, val: item.val, val2: item.val2 || 0 });
    run.powerUpsBought++;
    item.bought = true;
    // If all 3 bought, auto-roll fresh offer
    if (offer.every(x => x.bought)) rollPowerUpOffer(run, false, rng);
    return { ok: true, item, cost };
  }

  function makeTdAugmentChoice(run, rng) {
    const rand = rng || Math.random;
    const avail = TD.TD_AUGMENTS.filter(a => !run.augments.includes(a.id));
    const pool = (avail.length >= 3 ? avail : TD.TD_AUGMENTS).slice().sort(() => rand() - 0.5).slice(0, 3);
    return {
      kind: 'augment',
      title: 'Runic Augment',
      subtitle: `Wave ${run.wave} cleared! Pick 1 permanent twist for this run:`,
      options: pool
    };
  }

  function applyTdChoice(run, optIdx) {
    const ch = run.pendingChoice;
    if (!ch) return { ok: false };
    if (ch.kind === 'victory') {
      run.pendingChoice = null;
      if (optIdx === 0) { run.endless = true; return { ok: true, endless: true }; }
      run.over = true; run.wonCampaign = true;
      return { ok: true, finish: true };
    }
    const opt = ch.options[optIdx];
    if (!opt) return { ok: false };
    if (ch.kind === 'red_reward') {
      run.powerUps[opt.troopId] = run.powerUps[opt.troopId] || [];
      run.powerUps[opt.troopId].push({ id: opt.id, name: opt.name, icon: opt.icon, stat: opt.stat, val: opt.val, val2: opt.val2 || 0 });
    } else if (ch.kind === 'augment') {
      run.augments.push(opt.id);
      if (opt.instantSparks) run.sparks += opt.instantSparks;
      if (opt.type === 'coreHp') {
        run.maxHp += opt.val;
        run.hp = Math.min(run.maxHp, run.hp + (opt.instantHeal || opt.val));
      }
    }
    run.pendingChoice = null;
    return { ok: true, choiceKind: ch.kind, opt };
  }

  // ---- Effective Hero Stats (Tier + Power-Ups + Traits + Neighbor Auras + Augments + Meta) ----
  function computeHeroStats(run, slotIdx, cachedTraits) {
    const h = run.slots[slotIdx];
    if (!h) return null;
    if (!TD.TD_SPECS[h.troopId]) h.troopId = D.remapHeroId(h.troopId);
    const tr = D.TROOP_MAP[h.troopId];
    const spec = TD.TD_SPECS[h.troopId] || TD.TD_SPECS.forge_squire;
    const tierDef = TD.TD_TIERS[h.tier] || TD.TD_TIERS[1];
    const traits = cachedTraits || S.computeTraits(run.slots.filter(Boolean), []);
    const traitMult = 1 + tdAugVal(run, 'traitBoost');

    const up = (run.metaSnap && run.metaSnap.upgrades) || {};
    let dmgMult = tierDef.dmgMult * 1.24 * (1 + tdAugVal(run, 'allDmg')); // v1.5: replaces the old trait damage so the level curve holds
    let squadCopies = 0;
    for (const o of run.slots) if (o && o.troopId === h.troopId) squadCopies++;
    const squadBonus = Math.min(TD.SQUAD_MAX, Math.max(0, squadCopies - 1) * TD.SQUAD_BONUS);
    dmgMult *= (1 + squadBonus);
    // v1.4.1 Rally: 9+ heroes on the board, including at least one Gold or higher, give the whole team +15% damage.
    let rallyBonus = 0;
    {
      let count = 0, maxT = 0;
      const tiersSeen = new Set();
      for (const o of run.slots) if (o) { count++; maxT = Math.max(maxT, o.tier); }
      if (maxT >= 3 && count >= 9) rallyBonus = 0.15;
    }
    dmgMult *= (1 + rallyBonus);
    let aspdMult = tierDef.aspdMult * (1 + tdAugVal(run, 'allAspd'));
    let rangeMult = tierDef.rangeMult;
    let crit = (spec.crit || 0.08) + tdAugVal(run, 'allCrit') + (tierDef.critBonus || 0);
    let critDmg = 0.65 + (tdAugVal(run, 'allCrit') > 0 ? 0.40 : 0);
    let extraProj = 0;
    let aoeMult = 1.0;
    let extraChain = 0;
    let extraPierce = 0;
    let slowBonus = 0;
    let stunBonus = 0;
    let burnMult = 1.0;
    let auraBonusAtk = 0;
    let auraBonusAspd = 0;

    // Stacked Hero Power-Ups for this hero type
    const pus = run.powerUps[h.troopId] || [];
    let puDmgAdd = 0, puAspdAdd = 0;
    for (const p of pus) {
      if (p.stat === 'dmgPct') puDmgAdd += p.val;
      else if (p.stat === 'aspdPct') puAspdAdd += p.val;
      else if (p.stat === 'crit') { crit += p.val; critDmg += (p.val2 || 0); }
      else if (p.stat === 'extraProj') extraProj += p.val;
      else if (p.stat === 'aoePct') { aoeMult += p.val * 0.7; puDmgAdd += (p.val2 || 0); }
      else if (p.stat === 'extraChain') { extraChain += p.val; puDmgAdd += (p.val2 || 0); }
      else if (p.stat === 'extraPierce') { extraPierce += p.val; puDmgAdd += (p.val2 || 0); }
      else if (p.stat === 'ccBoost') { slowBonus += p.val; stunBonus += (p.val2 || 0); }
      else if (p.stat === 'burnPct') { burnMult += p.val; puDmgAdd += (p.val2 || 0); }
      else if (p.stat === 'auraBoost') { auraBonusAtk += p.val; auraBonusAspd += (p.val2 || 0); }
      else if (p.stat === 'rangePct') { rangeMult += p.val * 0.6; puDmgAdd += (p.val2 || 0); }
    }
    const huLv = heroUpgradeLevel(run, h.troopId);
    puDmgAdd += huLv * HERO_UPGRADE.dmg;
    puAspdAdd += huLv * HERO_UPGRADE.aspd;
    dmgMult *= (1 + puDmgAdd);
    aspdMult *= (1 + puAspdAdd);

    // v1.5 Team Bonuses (Fighters / Shooters / Magic)
    const grp = D.traitGroupOf(h.troopId);
    const tb = grp && traits.active ? traits.active[grp] : null;
    if (tb) {
      if (tb.dmgPct) dmgMult *= (1 + tb.dmgPct * traitMult);
      if (tb.aspdPct) aspdMult *= (1 + tb.aspdPct * traitMult);
    }

    // Neighbor Aura buffs (adjacent build slots within distance <= 2.1 grid units)
    const [sc, sr] = TD.TD_SLOTS[slotIdx];
    let nbAtk = 0, nbAspd = 0, nbCrit = 0;
    for (let j = 0; j < run.slots.length; j++) {
      if (j === slotIdx || !run.slots[j]) continue;
      const nh = run.slots[j];
      const nSpec = TD.TD_SPECS[nh.troopId];
      if (!nSpec) continue;
      if (!nSpec.auraAtk && !nSpec.auraAspd && !nSpec.auraCrit) continue;
      const [nc, nr] = TD.TD_SLOTS[j];
      if (Math.hypot(sc - nc, sr - nr) <= 2.15) {
        const tierBoost = 1 + (nh.tier - 1) * 0.25;
        const nPus = run.powerUps[nh.troopId] || [];
        let pAtk = 0, pAspd = 0;
        for (const p of nPus) if (p.stat === 'auraBoost') { pAtk += p.val; pAspd += (p.val2 || 0); }
        nbAtk += ((nSpec.auraAtk || 0) + pAtk) * tierBoost;
        nbAspd += ((nSpec.auraAspd || 0) + pAspd) * tierBoost;
        nbCrit += (nSpec.auraCrit || 0) * tierBoost;
      }
    }
    dmgMult *= (1 + nbAtk);
    aspdMult *= (1 + nbAspd);
    crit = Math.min(0.95, crit + nbCrit);

    return {
      dmg: Math.round(spec.dmg * dmgMult),
      aspd: spec.aspd * aspdMult,
      range: spec.range * rangeMult,
      crit, critDmg,
      proj: (spec.proj || 1) + extraProj + (tierDef.extraTargets || 0),
      armorPierce: Math.max(tierDef.armorPierce || 0, spec.armorPierce || 0),
      targetStrongest: !!spec.targetStrongest,
      poison: Math.round((spec.poison || 0) * burnMult * tierDef.dmgMult),
      curse: spec.curse || 0,
      summonDmg: Math.round((spec.summonDmg || 0) * dmgMult),
      squadCopies, squadBonus, rallyBonus,
      aoe: (spec.aoe || 0) * aoeMult * (1 + 0.12 * (tierDef.extraTargets || 0)),
      chains: (spec.chains || 0) + extraChain,
      pierce: (spec.pierce || 0) + extraPierce,
      slow: Math.min(0.70, (spec.slow || 0) + slowBonus),
      slowDur: spec.slowDur || 2.2,
      stun: (spec.stun || 0) + (spec.stun ? stunBonus : 0),
      stunEvery: spec.stunEvery || 0,
      burn: Math.round((spec.burn || 0) * burnMult * tierDef.dmgMult),
      shieldBreak: spec.shieldBreak || 1.0,
      armorShred: spec.armorShred || 0,
      bossMult: (spec.bossMult || 1.0) * (1 + tdAugVal(run, 'bossDmg')),
      flyingMult: spec.flyingMult || 1.0,
      execBonus: spec.execBonus || 0,
      shatterMult: spec.shatterMult || 1.0,
      antiHeal: !!spec.antiHeal,
      kind: spec.kind,
      nbAtk, nbAspd, auraBonusAtk, auraBonusAspd
    };
  }

  // ---- Wave Enemy Blueprint Generator (50+ Waves + Bosses + Endless) ----
  function generateRunWave(run) {
    if (run && run.levelId && run.levelId !== 'endless') {
      const lvl = TD.LEVEL_MAP[run.levelId];
      const diff = lvl.startDiff + run.wave - 1;
      const wd = generateTdWave(diff);
      const last = run.wave >= lvl.waves;
      if (last && !wd.isBoss) {
        const bossDef = D.BOSSES[(lvl.id - 1) % D.BOSSES.length];
        wd.isBoss = true;
        wd.name = bossDef.name;
        wd.spawns.push({ type: 'boss', bossName: bossDef.name, bossPal: bossDef.pal, delay: 3.2, hpMult: 11.5 + Math.floor(diff / 10) * 1.4 });
      } else if (!last && wd.isBoss) {
        wd.isBoss = false;
        wd.spawns = wd.spawns.filter(sp => sp.type !== 'boss');
        wd.name = `Wave ${run.wave}`;
      }
      wd.baseHp = Math.round(wd.baseHp * lvl.hpScale);
      wd.levelWave = run.wave;
      wd.levelWaves = lvl.waves;
      return wd;
    }
    return generateTdWave(run ? run.wave : 1);
  }

  function generateTdWave(wave) {
    const isBoss = (wave % 10 === 0);
    const bossDef = isBoss ? D.BOSSES[(Math.floor(wave / 10) - 1) % D.BOSSES.length] : null;
    // Smooth exponential HP curve tuned via balance sims so decent play hits W38-52+
    let baseHp;
    if (wave <= 50) {
      baseHp = 112 * Math.pow(1.166, wave - 1);
    } else {
      const hp50 = 112 * Math.pow(1.166, 49);
      baseHp = hp50 * Math.pow(1.18, wave - 50);
    }

    const count = isBoss ? Math.min(18, 6 + Math.floor(wave / 5)) : Math.min(28, 8 + Math.floor(wave * 0.45));
    const types = ['normal'];
    if (wave >= 2) types.push('fast');
    if (wave >= 4) types.push('armored');
    if (wave >= 6) types.push('flying');
    if (wave >= 9) types.push('shielded');
    if (wave >= 12) types.push('splitter');
    if (wave >= 15) types.push('healer');

    const spawns = [];
    for (let i = 0; i < count; i++) {
      const tId = (i % 3 === 0) ? types[(wave + i) % types.length] : types[i % types.length];
      spawns.push({ type: tId, delay: i * Math.max(0.32, 0.78 - wave * 0.008) });
    }
    if (isBoss) {
      spawns.push({
        type: 'boss',
        bossName: bossDef.name,
        bossPal: bossDef.pal,
        delay: Math.min(4.5, count * 0.35),
        hpMult: 11.5 + Math.floor(wave / 10) * 1.4
      });
    }
    // v1.4 wave flavors: swarms (many weak enemies, favor stacked heroes) and iron marches (armored, favor high tiers)
    let flavor = null;
    if (!isBoss && wave >= 3) {
      if (wave % 3 === 0) flavor = 'swarm';
      else if (wave % 5 === 4) flavor = 'iron';
    }
    if (flavor === 'swarm') {
      const extra = Math.round(count * 0.5);
      const base = spawns.length;
      for (let i = 0; i < extra; i++) spawns.push({ type: i % 2 ? 'fast' : 'normal', delay: (base + i) * 0.3, hpMult: 0.55 });
      spawns.forEach(sp => { if (sp.hpMult === undefined) sp.hpMult = 0.7; });
    } else if (flavor === 'iron') {
      spawns.forEach((sp, i) => { if (i % 2 === 0) sp.type = 'armored'; });
    }
    return {
      wave,
      flavor,
      isBoss,
      name: isBoss ? bossDef.name : (flavor === 'swarm' ? `Wave ${wave} · 🐜 Swarm` : (flavor === 'iron' ? `Wave ${wave} · 🛡️ Iron March` : `Wave ${wave}`)),
      subtitle: isBoss ? (wave > 50 ? 'Endless Boss' : bossDef.title) : `${count} enemies`,
      baseHp,
      spawns
    };
  }

  // ---- Real-Time TD Wave Combat Simulator ----
  class TdWaveSim {
    constructor(run, waveData) {
      this.run = run;
      this.waveData = waveData;
      this.time = 0;
      this.done = false;
      this.spawnIdx = 0;
      this.enemies = [];
      this.events = [];
      this.spirits = [];
      this.heroState = new Array(TD.TD_SLOTS.length).fill(null).map(() => ({ cd: 0.1, hits: 0 }));
      this._eid = 0;
      this.coreHits = 0;
      this.bossKilled = false;
    }

    _spawnEnemy(sp, customPos) {
      this._eid++;
      const isBoss = sp.type === 'boss';
      const def = isBoss ? TD.TD_ENEMIES.armored : TD.TD_ENEMIES[sp.type];
      const maxHp = Math.round(this.waveData.baseHp * (isBoss ? sp.hpMult : def.hpMult * (sp.hpMult || 1)) * (sp.mini ? 0.35 : 1));
      const shield = def.shieldFrac ? Math.round(maxHp * def.shieldFrac) : (isBoss ? Math.round(maxHp * 0.25) : 0);
      this.enemies.push({
        id: 'e' + this._eid,
        type: sp.type,
        isBoss,
        bossName: sp.bossName || null,
        bossPal: sp.bossPal || null,
        mini: !!sp.mini,
        flying: !!def.flying,
        splits: sp.mini ? 0 : (def.splits || 0),
        heals: !!def.heals,
        healCd: 2.2,
        maxHp, hp: maxHp,
        maxShield: shield, shield,
        armor: isBoss ? 32 : def.armor,
        spd: (isBoss ? 0.56 : def.spd) * (1 - tdAugVal(this.run, 'enemySlow')),
        reward: isBoss ? (18 + Math.floor(this.waveData.wave * 0.3)) : (sp.mini ? 1 : Math.max(1, def.reward - 1)),
        color: isBoss ? (sp.bossPal ? sp.bossPal[1] : '#ff4d6d') : def.color,
        icon: isBoss ? '👑' : def.icon,
        pathPos: customPos !== undefined ? customPos : 0, // float index along TD_PATH
        x: TD.TD_PATH[0][0], y: TD.TD_PATH[0][1],
        slowT: 0, slowAmt: 0,
        stunT: 0,
        burnT: 0, burnDps: 0,
        antiHealT: 0,
        shred: 0,
        alive: true
      });
    }

    _enemyPos(pos) {
      const maxI = TD.TD_PATH.length - 1;
      const clamped = Math.max(0, Math.min(maxI, pos));
      const i0 = Math.floor(clamped);
      const i1 = Math.min(maxI, i0 + 1);
      const f = clamped - i0;
      const a = TD.TD_PATH[i0], b = TD.TD_PATH[i1];
      return { x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f };
    }

    _damageEnemy(e, rawDmg, st, isDoT) {
      if (!e.alive || rawDmg <= 0) return;
      let dmg = rawDmg;
      if (e.isBoss && st) dmg *= st.bossMult;
      if (e.flying && st) dmg *= st.flyingMult;
      if (st && st.shatterMult > 1 && (e.slowT > 0 || e.burnT > 0)) dmg *= st.shatterMult;
      if (st && st.execBonus > 0 && e.hp < e.maxHp * 0.40) dmg *= (1 + st.execBonus);

      let isCrit = false;
      if (!isDoT && st && Math.random() < st.crit) {
        isCrit = true;
        dmg *= (1 + st.critDmg);
      }

      const effArmor = Math.max(0, e.armor * (1 - e.shred) * (1 - ((st && st.armorPierce) || 0)));
      if (e.curseT > 0) dmg *= (1 + (e.curseAmt || 0));
      dmg *= 100 / (100 + effArmor);
      dmg = Math.max(1, Math.round(dmg));

      let rem = dmg;
      if (e.shield > 0) {
        const sDmg = Math.round(rem * (st ? st.shieldBreak : 1));
        const abs = Math.min(e.shield, sDmg);
        e.shield -= abs;
        rem = Math.max(0, rem - abs);
      }
      e.hp -= rem;

      // Mercy Blade execute augment
      const execThr = tdAugVal(this.run, 'execute');
      if (execThr > 0 && !e.isBoss && e.hp > 0 && e.hp < e.maxHp * execThr) e.hp = 0;

      if (!isDoT) this.events.push({ type: 'dmg', x: e.x, y: e.y, val: dmg, crit: isCrit, id: e.id });
      if (!isDoT) e.hitT = 0.12;

      if (e.hp <= 0) {
        e.hp = 0;
        e.alive = false;
        this.run.kills++;
        const spkMult = 1 + tdAugVal(this.run, 'killSparks');
        this.run.sparks += Math.max(1, Math.round(e.reward * spkMult));
        this.events.push(e.isBoss ? { type: 'die', x: e.x, y: e.y, color: e.color, isBoss: true, bossName: e.bossName } : { type: 'die', x: e.x, y: e.y, color: e.color });
        if (e.isBoss) {
          this.bossKilled = true;
          this.run.bossesSlain++;
          if (!this.run.bossesDefeated.includes(this.waveData.wave)) {
            this.run.bossesDefeated.push(this.waveData.wave);
          }
          this.run.hp = Math.min(this.run.maxHp, this.run.hp + 4);
        }
        if (e.splits > 0) {
          for (let k = 0; k < e.splits; k++) {
            this._spawnEnemy({ type: 'fast', mini: true }, Math.max(0, e.pathPos - 0.35 * (k + 1)));
          }
        }
      }
    }

    _applyOnHit(e, st) {
      if (!e.alive) return;
      if (st.slow > 0) { e.slowT = Math.max(e.slowT, st.slowDur); e.slowAmt = Math.max(e.slowAmt, st.slow); }
      if (st.burn > 0) { e.burnT = 3.0; e.burnDps = Math.max(e.burnDps, st.burn / 3.0); }
      if (st.armorShred > 0) e.shred = Math.max(e.shred, st.armorShred);
      if (st.antiHeal) e.antiHealT = 4.0;
      if (st.poison > 0) { e.poisonT = 4.0; e.poisonDps = Math.max(e.poisonDps || 0, st.poison / 4.0); }
      if (st.curse > 0) { e.curseT = 4.0; e.curseAmt = Math.max(e.curseAmt || 0, st.curse); }
    }

    step(dt) {
      if (this.done) return;
      this.time += dt;

      // Spawn due enemies
      while (this.spawnIdx < this.waveData.spawns.length && this.time >= this.waveData.spawns[this.spawnIdx].delay) {
        this._spawnEnemy(this.waveData.spawns[this.spawnIdx]);
        this.spawnIdx++;
      }

      // Move enemies & tick status effects
      const maxPos = TD.TD_PATH.length - 1;
      for (const e of this.enemies) {
        if (!e.alive) continue;
        if (e.antiHealT > 0) e.antiHealT = Math.max(0, e.antiHealT - dt);
        if (e.burnT > 0) {
          e.burnT -= dt;
          this._damageEnemy(e, e.burnDps * dt, null, true);
          if (!e.alive) continue;
        }
        if (e.poisonT > 0) {
          e.poisonT -= dt;
          this._damageEnemy(e, e.poisonDps * dt, null, true);
          if (!e.alive) continue;
        }
        if (e.curseT > 0) e.curseT = Math.max(0, e.curseT - dt);
        if (e.slowT > 0) { e.slowT -= dt; if (e.slowT <= 0) e.slowAmt = 0; }
        if (e.stunT > 0) { e.stunT -= dt; continue; }

        // Healer pulse
        if (e.heals) {
          e.healCd -= dt;
          if (e.healCd <= 0) {
            e.healCd = 2.6;
            for (const ally of this.enemies) {
              if (ally.alive && ally.antiHealT <= 0 && Math.hypot(ally.x - e.x, ally.y - e.y) <= 1.8) {
                ally.hp = Math.min(ally.maxHp, ally.hp + Math.round(ally.maxHp * 0.10));
              }
            }
            this.events.push({ type: 'nova', x: e.x, y: e.y, color: '#f472b6', radius: 1.2 });
          }
        }

        const effSpd = e.spd * (1 - e.slowAmt);
        e.pathPos += effSpd * dt;
        const pt = this._enemyPos(e.pathPos);
        e.x = pt.x; e.y = pt.y;

        if (e.pathPos >= maxPos) {
          e.alive = false;
          const dmg = e.isBoss ? 5 : 1;
          this.run.hp = Math.max(0, this.run.hp - dmg);
          this.coreHits += dmg;
          this.events.push({ type: 'core_hit', val: dmg });
        }
      }

      // Heroes attack!
      const traits = S.computeTraits(this.run.slots.filter(Boolean), []);
      const living = this.enemies.filter(e => e.alive);
      if (living.length > 0 && this.run.hp > 0) {
        for (let i = 0; i < this.run.slots.length; i++) {
          const h = this.run.slots[i];
          if (!h) continue;
          const hs = this.heroState[i];
          hs.cd -= dt;
          if (hs.cd > 0) continue;

          const st = computeHeroStats(this.run, i, traits);
          const [hc, hr] = TD.TD_SLOTS[i];
          const inRange = living.filter(e => e.alive && Math.hypot(e.x - hc, e.y - hr) <= st.range);
          if (!inRange.length) { hs.cd = 0.08; continue; }

          // Sort by furthest along path (or highest HP for global sniper)
          if (st.kind === 'global') inRange.sort((a, b) => (b.flying ? 1e9 : 0) + b.hp - ((a.flying ? 1e9 : 0) + a.hp));
          else if (st.targetStrongest) inRange.sort((a, b) => (b.hp + b.shield) - (a.hp + a.shield));
          else inRange.sort((a, b) => b.pathPos - a.pathPos);

          hs.hits++;
          const trDef = D.TROOP_MAP[h.troopId];
          const col = (trDef && trDef.pal && trDef.pal[1]) ? trDef.pal[1] : TD.TD_TIERS[h.tier].color;
          const shape = trDef ? trDef.shape : 'orb';
          const doStun = st.stun > 0 && st.stunEvery > 0 && (hs.hits % st.stunEvery === 0);
          const vMeta = { slot: i, troopId: h.troopId, shape, tier: h.tier, ability: doStun };

          if (st.kind === 'aoe' || (st.kind === 'aura' && st.aoe > 0)) {
            const primary = inRange[0];
            this.events.push({ type: 'proj', x1: hc, y1: hr, x2: primary.x, y2: primary.y, color: col, ...vMeta, ability: true });
            this.events.push({ type: 'nova', x: primary.x, y: primary.y, color: col, radius: st.aoe, ...vMeta });
            for (const e of living) {
              if (e.alive && Math.hypot(e.x - primary.x, e.y - primary.y) <= st.aoe) {
                this._damageEnemy(e, e === primary ? st.dmg : st.dmg * 0.72, st, false);
                this._applyOnHit(e, st);
                if (doStun && e.alive) e.stunT = Math.max(e.stunT, st.stun);
              }
            }
          } else if (st.kind === 'chain') {
            const targets = inRange.slice(0, st.chains + ((TD.TD_TIERS[h.tier] || {}).extraTargets || 0));
            let px = hc, py = hr;
            targets.forEach((t, idx) => {
              this.events.push({ type: 'bolt', x1: px, y1: py, x2: t.x, y2: t.y, color: col, ...vMeta, slot: idx === 0 ? i : -1, ability: true });
              this._damageEnemy(t, st.dmg * (idx === 0 ? 1 : 0.78), st, false);
              this._applyOnHit(t, st);
              px = t.x; py = t.y;
            });
          } else if (st.kind === 'summon') {
            const primary = inRange[0];
            this._damageEnemy(primary, st.dmg, st, false);
            this.events.push({ type: 'proj', x1: hc, y1: hr, x2: primary.x, y2: primary.y, color: col, ...vMeta });
            const mine = this.spirits.filter(sp => sp.slot === i);
            if (mine.length >= 2) {
              // Refresh the oldest spirit instead of flooding the path
              mine.sort((a, b) => a.life - b.life)[0].life = 6.0;
            } else {
              this.spirits.push({ slot: i, pos: Math.max(0, primary.pathPos - 0.3), life: 6.0, cd: 0.2, dmg: st.summonDmg, tier: h.tier });
            }
            this.events.push({ type: 'nova', x: primary.x, y: primary.y, color: '#86efac', radius: 0.8, ...vMeta });
          } else if (st.kind === 'beam') {
            const targets = inRange.slice(0, Math.max(2, st.pierce) + ((TD.TD_TIERS[h.tier] || {}).extraTargets || 0));
            for (const t of targets) {
              this.events.push({ type: 'bolt', x1: hc, y1: hr, x2: t.x, y2: t.y, color: col, ...vMeta, ability: true });
              this._damageEnemy(t, st.dmg, st, false);
              this._applyOnHit(t, st);
              if (doStun && t.alive) t.stunT = Math.max(t.stunT, st.stun);
            }
          } else {
            // single / multi / global
            const targets = inRange.slice(0, st.proj);
            for (const t of targets) {
              this.events.push({ type: 'proj', x1: hc, y1: hr, x2: t.x, y2: t.y, color: col, ...vMeta });
              this._damageEnemy(t, st.dmg, st, false);
              this._applyOnHit(t, st);
              if (doStun && t.alive) t.stunT = Math.max(t.stunT, st.stun);
            }
          }

          hs.cd = 1 / Math.max(0.25, st.aspd);
        }
      }

      this._stepSpirits(dt);

      const anyAlive = this.enemies.some(e => e.alive);
      if (this.run.hp <= 0 || (this.spawnIdx >= this.waveData.spawns.length && !anyAlive)) {
        this.done = true;
      }
    }

    _stepSpirits(dt) {
      if (!this.spirits.length) return;
      for (const sp of this.spirits) {
        sp.life -= dt;
        sp.cd -= dt;
        if (sp.life <= 0 || sp.cd > 0) continue;
        const pt = this._enemyPos(sp.pos);
        let best = null, bestD = 1.6;
        for (const e of this.enemies) {
          if (!e.alive) continue;
          const d = Math.hypot(e.x - pt.x, e.y - pt.y);
          if (d <= bestD) { bestD = d; best = e; }
        }
        if (!best) { sp.cd = 0.15; continue; }
        sp.cd = 0.9;
        this._damageEnemy(best, sp.dmg, null, false);
        this.events.push({ type: 'proj', x1: pt.x, y1: pt.y, x2: best.x, y2: best.y, color: '#86efac', shape: 'orb', slot: -1 });
      }
      this.spirits = this.spirits.filter(sp => sp.life > 0);
    }

    runToEnd() {
      let guard = 0;
      while (!this.done && guard < 3000) {
        this.step(0.05);
        guard++;
      }
      return { cleared: this.run.hp > 0, coreHits: this.coreHits, bossKilled: this.bossKilled };
    }
  }

  function resolveTdWave(run, res, rng) {
    const rand = rng || Math.random;
    if (run.hp <= 0) {
      run.over = true;
      if (res && res.coreHits) run.coreDamage = (run.coreDamage || 0) + res.coreHits;
      return { over: true, wave: run.wave };
    }
    const clearedWave = run.wave;
    if (res && res.coreHits) run.coreDamage = (run.coreDamage || 0) + res.coreHits;
    // Wave clear Sparks bonus (includes Meta Merchant Guild bonus + Sky Tithe augment)
    const up = (run.metaSnap && run.metaSnap.upgrades) || {};
    const clearBonus = 8 + Math.floor(clearedWave * 0.45) + (up.interest_cap || 0) * 3 + tdAugVal(run, 'waveBonus');
    run.sparks += clearBonus;
    run.wave++;

    // Refresh power-up offer each wave
    rollPowerUpOffer(run, false, rand);

    if (run.levelId && run.levelId !== 'endless' && clearedWave >= run.levelWaves) {
      run.over = true;
      run.levelCleared = true;
      run.wonCampaign = true;
      return { over: true, levelCleared: true, clearedWave, clearBonus };
    }
    if (!run.levelId && clearedWave === 50 && !run.victoryPrompted) {
      run.victoryPrompted = true;
      run.pendingChoice = {
        kind: 'victory',
        title: 'Skyforge Defended!',
        subtitle: 'You cleared all 50 Waves of Forge Defense!',
        options: [
          { id: 'endless', name: 'Enter Endless Waves', icon: '♾️', desc: 'Keep your Red heroes & power-ups and push past Wave 50!' },
          { id: 'finish',  name: 'Claim Victory & Shards', icon: '🏆', desc: 'End the run now and bank all Rune Shards.' }
        ]
      };
    } else if (clearedWave % 4 === 0 && !run.pendingChoice && !(run.levelId && run.levelId !== 'endless' && run.levelId <= 3)) {
      run.pendingChoice = makeTdAugmentChoice(run, rand);
    }

    return { over: false, clearedWave, clearBonus };
  }

  function calcTdShards(run, meta) {
    let base;
    if (run.levelId && run.levelId !== 'endless') {
      const lvl = TD.LEVEL_MAP[run.levelId];
      const wavesDone = run.levelCleared ? lvl.waves : Math.max(0, run.wave - 1);
      base = Math.round(wavesDone * 1.6 * lvl.rewardMult + (run.levelCleared ? (10 + lvl.id * 2.5) * lvl.rewardMult : 0) + run.redCount * 4);
      base = Math.max(3, base);
      const mult0 = 1 + ((meta && meta.upgrades && meta.upgrades.shard_gain) || 0) * 0.15;
      return Math.max(3, Math.round(base * mult0));
    }
    base = Math.round(run.wave * 2.4 + run.bossesSlain * 14 + run.redCount * 10 + run.merges * 0.6);
    const mult = 1 + ((meta && meta.upgrades && meta.upgrades.shard_gain) || 0) * 0.15;
    return Math.max(6, Math.round(base * mult));
  }

  const api = {
    ensureTdMeta, migrateTdRun, migrateSkyforgeRun, isHeroUnlocked, getUnlockProgress, checkUnlocks,
    tdAugVal, createTdRun, getSummonCost, getPowerUpCost, getRerollOfferCost,
    summonHero, upgradeSummonOdds, mergeOrMove, sellHero, heroDps, boardPower, previewMerge, tierPerks,
    rollPowerUpOffer, buyPowerUp, buyHeroUpgrade, getHeroUpgradeCost, heroUpgradeLevel, HERO_UPGRADE, migrateTdRunV16, makeHeroPowerUpChoice, makeTdAugmentChoice, applyTdChoice,
    computeHeroStats, generateTdWave, generateRunWave, TdWaveSim, isLevelUnlocked, isEndlessUnlocked, SHARD_LEVEL, resolveTdWave, calcTdShards
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RFT_TD_SIM = api;
})(typeof window !== 'undefined' ? window : globalThis);
