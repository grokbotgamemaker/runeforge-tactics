(function(root) {
  'use strict';

  const D = (typeof module !== 'undefined' && module.exports)
    ? require('./data.js')
    : root.RFT_DATA;

  // 4-Tier Rarity Merge Chain (2 matching -> next tier; reaching Red grants guaranteed Hero Power-Up!)
  const TD_TIERS = {
    1: { tier: 1, name: 'Light Blue', short: 'Blue',   color: '#67e8f9', bg: 'rgba(56,189,248,0.22)', glow: 'rgba(103,232,249,0.55)', dmgMult: 1.00,  aspdMult: 1.00, rangeMult: 1.00 },
    2: { tier: 2, name: 'Purple',     short: 'Purple', color: '#c084fc', bg: 'rgba(192,132,252,0.25)',glow: 'rgba(192,132,252,0.65)', dmgMult: 2.35,  aspdMult: 1.16, rangeMult: 1.08 },
    3: { tier: 3, name: 'Gold',       short: 'Gold',   color: '#ffd447', bg: 'rgba(255,212,71,0.25)', glow: 'rgba(255,212,71,0.75)',  dmgMult: 5.30,  aspdMult: 1.34, rangeMult: 1.16 },
    4: { tier: 4, name: 'Red',        short: 'Red',    color: '#ff4d6d', bg: 'rgba(255,77,109,0.28)', glow: 'rgba(255,77,109,0.90)',  dmgMult: 11.80, aspdMult: 1.55, rangeMult: 1.25 },
    // v1.4 tiers beyond Red: less than double raw DPS, but perks (crit, armor pierce, range, extra targets)
    5: { tier: 5, name: 'Prismatic',  short: 'Prism',  color: '#5eead4', bg: 'rgba(94,234,212,0.26)', glow: 'rgba(167,139,250,0.90)', dmgMult: 20.0,  aspdMult: 1.62, rangeMult: 1.30, critBonus: 0.08, armorPierce: 0.20 },
    6: { tier: 6, name: 'Celestial',  short: 'Celest', color: '#f0f9ff', bg: 'rgba(186,230,253,0.26)',glow: 'rgba(240,249,255,0.95)', dmgMult: 33.0,  aspdMult: 1.70, rangeMult: 1.36, critBonus: 0.14, armorPierce: 0.35, extraTargets: 1 },
    7: { tier: 7, name: 'Ascended',   short: 'Ascend', color: '#fde68a', bg: 'rgba(253,230,138,0.30)',glow: 'rgba(244,114,182,0.95)', dmgMult: 54.0,  aspdMult: 1.80, rangeMult: 1.42, critBonus: 0.20, armorPierce: 0.50, extraTargets: 1 }
  };
  const MAX_TIER = 7;
  const MILESTONE_TIERS = [4, 6]; // free Hero Power-Up on reaching Red and Celestial
  // Squad bonus: each extra copy of the same hero on the board gives that hero type +8% damage (max +32%)
  const SQUAD_BONUS = 0.12;
  const SQUAD_MAX = 0.48;

  // Starter 6 + 15 Unlockable Heroes (21 total, consistent with v1.0 Meta Forge 3 shard unlockables!)
  // unlock: { kind: 'starter' | 'wave' | 'boss' | 'ach' | 'shards', target, label }
  const HERO_UNLOCKS = {
    // 6 Starters
    // v1.4: 5 role-clear starters
    forge_squire:    { kind: 'starter', label: 'Starter Hero' },
    rime_archer:     { kind: 'starter', label: 'Starter Hero' },
    pyre_mystic:     { kind: 'starter', label: 'Starter Hero' },
    cryo_sage:       { kind: 'starter', label: 'Starter Hero' },
    bramble_guard:   { kind: 'starter', label: 'Starter Hero' },
    // Former starters become level-clear unlocks (existing players keep them via migration)
    mote_acolyte:    { kind: 'level', target: 2, label: 'Beat Level 2' },
    cinder_imp:      { kind: 'level', target: 3, label: 'Beat Level 3' },
    // 5 Wave Milestones
    gale_ranger:     { kind: 'level', target: 4, label: 'Beat Level 4', legacy: { kind: 'wave', target: 10 } },
    glacier_knight:  { kind: 'level', target: 6, label: 'Beat Level 6', legacy: { kind: 'wave', target: 15 } },
    volt_striker:    { kind: 'level', target: 8, label: 'Beat Level 8', legacy: { kind: 'wave', target: 20 } },
    ember_druid:     { kind: 'level', target: 10, label: 'Beat Level 10', legacy: { kind: 'wave', target: 25 } },
        // 4 Boss Kills
    moss_warden:     { kind: 'level', target: 5, label: 'Beat Level 5', legacy: { kind: 'boss', target: 10 } },
    coil_sentinel:   { kind: 'level', target: 12, label: 'Beat Level 12', legacy: { kind: 'boss', target: 20 } },
    dusk_stalker:    { kind: 'level', target: 15, label: 'Beat Level 15', legacy: { kind: 'boss', target: 30 } },
    obsidian_golem:  { kind: 'level', target: 20, label: 'Beat Level 20', legacy: { kind: 'boss', target: 40 } },
    // 3 Achievements
    void_scribe:     { kind: 'level', target: 9, label: 'Beat Level 9', legacy: { kind: 'ach', target: 'red_merge' } },
    sunflare_lancer: { kind: 'level', target: 13, label: 'Beat Level 13', legacy: { kind: 'ach', target: 'powerups_10' } },
    blight_reaper:   { kind: 'level', target: 18, label: 'Beat Level 18', legacy: { kind: 'ach', target: 'wave30_4types' } },
    // 3 Rune Shard unlocks (exact same 3 as v1.0 Meta Forge!)
    aegis_templar:   { kind: 'shards', target: 35,  label: 'Unlock for 35 💎 Rune Shards' },
    tempest_oracle:  { kind: 'shards', target: 65,  label: 'Unlock for 65 💎 Rune Shards' },
    cinder_colossus: { kind: 'shards', target: 100, label: 'Unlock for 100 💎 Rune Shards' }
  };

  // TD combat kit for every one of the 21 heroes
  // kind: 'single' | 'aoe' | 'multi' | 'chain' | 'beam' | 'aura' | 'global'
  const TD_SPECS = {
    bramble_guard:   { dmg: 24, aspd: 0.95, range: 2.0, kind: 'aura',   aoe: 1.15, auraAtk: 0.18, kitDesc: 'Support tank: thorn bursts, and nearby heroes deal +18% damage.' },
    rime_archer:     { dmg: 27, aspd: 1.20, range: 4.4, kind: 'single', proj: 1, kitDesc: 'Long-range archer: shoots one enemy from very far away.' },
    forge_squire:    { dmg: 50, aspd: 1.05, range: 1.5, kind: 'single', proj: 1, melee: true, kitDesc: 'Short-range melee bruiser: huge damage, only hits enemies next to its tile.' },
    mote_acolyte:    { dmg: 20, aspd: 1.10, range: 2.9, kind: 'aura',   proj: 1, auraAspd: 0.16, kitDesc: 'Homing aether bolts + buffs adjacent heroes +16% ASPD.' },
    cinder_imp:      { dmg: 30, aspd: 1.30, range: 2.5, kind: 'single', proj: 1, crit: 0.25, burn: 18, kitDesc: 'High-crit burning daggers that ignite foes over 3s.' },
    pyre_mystic:     { dmg: 32, aspd: 0.85, range: 2.8, kind: 'aoe',    aoe: 1.45, burn: 14, kitDesc: 'Medium-range mage: fireballs explode and splash nearby enemies.' },

    gale_ranger:     { dmg: 22, aspd: 1.32, range: 3.4, kind: 'multi',  proj: 3, kitDesc: 'Fires 3 simultaneous wind arrows at path enemies.' },
    glacier_knight:  { dmg: 30, aspd: 0.90, range: 2.2, kind: 'aoe',    aoe: 1.45, slow: 0.36, slowDur: 2.8, kitDesc: 'Wide frost nova chilling entire path bends.' },
    volt_striker:    { dmg: 31, aspd: 1.22, range: 2.8, kind: 'chain',  chains: 3, crit: 0.18, kitDesc: 'Chain lightning arcing across 3 enemies.' },
    ember_druid:     { dmg: 28, aspd: 0.98, range: 2.8, kind: 'aura',   aoe: 1.10, burn: 22, auraAtk: 0.16, auraCrit: 0.10, kitDesc: 'Burning seed splash + buffs neighbors +16% DMG & +10% Crit.' },
    cryo_sage:       { dmg: 20, aspd: 1.00, range: 2.9, kind: 'aoe',    aoe: 1.3, slow: 0.45, slowDur: 3.0, kitDesc: 'Frost caster: chills groups of enemies so they move much slower.' },

    moss_warden:     { dmg: 29, aspd: 0.92, range: 2.4, kind: 'aoe',    aoe: 1.25, slow: 0.45, stun: 0.75, stunEvery: 3, kitDesc: 'Root snare traps stopping fast & splitting packs.' },
    coil_sentinel:   { dmg: 35, aspd: 1.08, range: 2.7, kind: 'chain',  chains: 4, shieldBreak: 1.75, armorShred: 0.25, kitDesc: 'Tesla arcs shredding Armor & breaking Shields.' },
    dusk_stalker:    { dmg: 46, aspd: 1.05, range: 3.5, kind: 'single', proj: 1, crit: 0.35, bossMult: 1.65, execBonus: 0.60, kitDesc: 'Boss-hunter sniper: massive crits & execute damage.' },
    obsidian_golem:  { dmg: 44, aspd: 0.76, range: 2.3, kind: 'aoe',    aoe: 1.55, stun: 0.90, stunEvery: 3, armorShred: 0.35, kitDesc: 'Gravity pulse stunning packs and crushing armor.' },

    void_scribe:     { dmg: 38, aspd: 1.04, range: 3.6, kind: 'beam',   pierce: 4, shieldBreak: 1.6, kitDesc: 'Piercing void laser slicing through 4 lined-up foes.' },
    sunflare_lancer: { dmg: 42, aspd: 1.08, range: 3.1, kind: 'aoe',    aoe: 1.35, burn: 38, stun: 0.50, stunEvery: 4, kitDesc: 'Blazing sky-lance igniting clusters for heavy DoT.' },
    blight_reaper:   { dmg: 40, aspd: 1.12, range: 2.7, kind: 'aoe',    aoe: 1.35, antiHeal: true, burn: 34, shieldBreak: 1.5, kitDesc: 'Cursed scythe stopping enemy healing & melting shields.' },

    aegis_templar:   { dmg: 34, aspd: 1.00, range: 2.7, kind: 'aura',   aoe: 1.25, auraAtk: 0.25, auraAspd: 0.14, kitDesc: 'Sanctum aura: +25% DMG & +14% ASPD to all neighbors.' },
    tempest_oracle:  { dmg: 42, aspd: 1.02, range: 9.0, kind: 'global', proj: 2, flyingMult: 1.6, bossMult: 1.35, kitDesc: 'Global skyfall strikes highest-HP & Flying foes anywhere.' },
    cinder_colossus: { dmg: 52, aspd: 0.80, range: 3.0, kind: 'aoe',    aoe: 1.65, slow: 0.35, burn: 36, stun: 0.85, stunEvery: 3, shatterMult: 1.45, kitDesc: 'Thermal Shatter meteor: bonus damage to Chilled/Burning foes.' }
  };

  // Tailored Hero Power-Up pool per hero type (stackable, applies to EVERY copy of that hero type!)
  function getHeroPowerUpPool(troopId) {
    const spec = TD_SPECS[troopId] || TD_SPECS.rime_archer;
    const tr = D.TROOP_MAP[troopId];
    const pool = [
      { id: 'dmg',  name: 'Runic Power',    icon: '⚔️', desc: '+30% Damage for all ' + tr.name + 's.',       stat: 'dmgPct',  val: 0.30 },
      { id: 'aspd', name: 'Overclock',      icon: '⚡', desc: '+24% Attack Speed for all ' + tr.name + 's.', stat: 'aspdPct', val: 0.24 },
      { id: 'crit', name: 'Keen Edge',      icon: '🎯', desc: '+18% Crit Chance & +45% Crit Dmg.',           stat: 'crit',    val: 0.18, val2: 0.45 }
    ];
    if (spec.kind === 'single' || spec.kind === 'multi' || spec.kind === 'global') {
      pool.push({ id: 'proj', name: 'Split Volley', icon: '🏹', desc: '+1 Extra Projectile / Target.', stat: 'extraProj', val: 1 });
    }
    if (spec.kind === 'aoe' || spec.aoe) {
      pool.push({ id: 'aoe', name: 'Wide Blast', icon: '💥', desc: '+30% AoE Radius & +15% Damage.', stat: 'aoePct', val: 0.30, val2: 0.15 });
    }
    if (spec.kind === 'chain') {
      pool.push({ id: 'chain', name: 'Arc Surge', icon: '⛓️', desc: '+2 Chain Targets & +15% Damage.', stat: 'extraChain', val: 2, val2: 0.15 });
    }
    if (spec.kind === 'beam') {
      pool.push({ id: 'pierce', name: 'Rift Focus', icon: '🔦', desc: '+2 Pierce Targets & +20% Damage.', stat: 'extraPierce', val: 2, val2: 0.20 });
    }
    if (spec.slow || spec.stun) {
      pool.push({ id: 'cc', name: 'Deep Chill', icon: '❄️', desc: '+14% Slow & +0.35s Stun duration.', stat: 'ccBoost', val: 0.14, val2: 0.35 });
    }
    if (spec.burn) {
      pool.push({ id: 'burn', name: 'Inferno Core', icon: '🔥', desc: '+65% Burn DoT & +12% Damage.', stat: 'burnPct', val: 0.65, val2: 0.12 });
    }
    if (spec.kind === 'aura') {
      pool.push({ id: 'aura', name: 'Radiant Beacon', icon: '✨', desc: '+12% Neighbor DMG & +10% Neighbor ASPD.', stat: 'auraBoost', val: 0.12, val2: 0.10 });
    }
    pool.push({ id: 'range', name: 'Eagle Sight', icon: '🔭', desc: '+20% Range & +18% Damage.', stat: 'rangePct', val: 0.20, val2: 0.18 });
    return pool;
  }

  // Pick-1-of-3 Run Augments (offered every 4 waves: W4, 8, 12, 16, 20...)
  const TD_AUGMENTS = [
    { id: 'td_sparks',   name: 'Spark Vein',      icon: '💰', desc: '+30% Sparks from enemy kills & +25⚡ now.',        type: 'killSparks', val: 0.30, instantSparks: 25 },
    { id: 'td_dmg',      name: 'Runic Arsenal',   icon: '⚔️', desc: 'All heroes deal +20% Damage.',                     type: 'allDmg',     val: 0.20 },
    { id: 'td_aspd',     name: 'Tempest Tempo',   icon: '⚡', desc: 'All heroes gain +18% Attack Speed.',               type: 'allAspd',    val: 0.18 },
    { id: 'td_crit',     name: 'Precision Runes', icon: '🎯', desc: 'All heroes gain +16% Crit Chance & +40% Crit Dmg.',type: 'allCrit',    val: 0.16 },
    { id: 'td_slow',     name: 'Permafrost Path', icon: '❄️', desc: 'All enemies move 14% slower along the path.',      type: 'enemySlow',  val: 0.14 },
    { id: 'td_boss',     name: 'Giant Slayer',    icon: '👑', desc: '+35% Damage vs Bosses & Armored enemies.',         type: 'bossDmg',    val: 0.35 },
    { id: 'td_discount', name: 'Master Forger',   icon: '⚒️', desc: 'Summon & Power-Up costs reduced by 18%.',          type: 'costDisc',   val: 0.18 },
    { id: 'td_lucky',    name: 'Lucky Anvil',     icon: '🍀', desc: '+18% chance to summon Purple directly.',           type: 'purpleOdds', val: 0.18 },
    { id: 'td_core',     name: 'Skyforge Bastion',icon: '❤️', desc: 'Heal +8 Skyforge HP & +5 Max Skyforge HP.',        type: 'coreHp',     val: 5, instantHeal: 8 },
    { id: 'td_exec',     name: 'Mercy Blade',     icon: '🗡️', desc: 'Instantly execute non-boss foes below 14% HP.',    type: 'execute',    val: 0.14 },
    { id: 'td_aura',     name: 'Synergy Links',   icon: '🔗', desc: 'All Trait bonuses are 30% stronger.',              type: 'traitBoost', val: 0.30 },
    { id: 'td_wave_pay', name: 'Sky Tithe',       icon: '💎', desc: '+14 bonus Sparks after every wave cleared.',       type: 'waveBonus',  val: 14 }
  ];
  const TD_AUGMENT_MAP = {};
  TD_AUGMENTS.forEach(a => { TD_AUGMENT_MAP[a.id] = a; });

  // 7 Enemy Varieties + Bosses
  const TD_ENEMIES = {
    normal:   { id: 'normal',   name: 'Runic Creep',    hpMult: 1.00, spd: 1.05, armor: 8,  reward: 2, color: '#94a3b8', icon: '●' },
    fast:     { id: 'fast',     name: 'Swift Skitter',  hpMult: 0.62, spd: 1.72, armor: 4,  reward: 2, color: '#fde047', icon: '»' },
    armored:  { id: 'armored',  name: 'Iron Hulk',      hpMult: 1.55, spd: 0.72, armor: 55, reward: 3, color: '#60a5fa', icon: '■' },
    flying:   { id: 'flying',   name: 'Sky Drake',      hpMult: 0.88, spd: 1.32, armor: 10, reward: 3, color: '#38bdf8', icon: '▲', flying: true },
    splitter: { id: 'splitter', name: 'Shard Slime',    hpMult: 1.15, spd: 0.90, armor: 12, reward: 3, color: '#4ade80', icon: '❖', splits: 2 },
    healer:   { id: 'healer',   name: 'Bloom Mender',   hpMult: 1.10, spd: 0.88, armor: 14, reward: 3, color: '#f472b6', icon: '+', heals: true },
    shielded: { id: 'shielded', name: 'Aegis Drone',    hpMult: 0.95, spd: 1.00, armor: 16, reward: 3, color: '#c084fc', icon: '◈', shieldFrac: 0.55 }
  };

  // Winding S-curve path on a 7x8 grid (cols 0..6, rows 0..7)
  // Leaves 18 great build tiles right next to the path!
  const TD_COLS = 7;
  const TD_ROWS = 8;
  const TD_PATH = [
    [0,0],[1,0],[2,0],[3,0],[4,0],[5,0],[6,0],
    [6,1],[6,2],
    [5,2],[4,2],[3,2],[2,2],[1,2],[0,2],
    [0,3],[0,4],
    [1,4],[2,4],[3,4],[4,4],[5,4],[6,4],
    [6,5],[6,6],[6,7]
  ];
  const PATH_SET = new Set(TD_PATH.map(p => p[0] + ',' + p[1]));

  // 18 curated build tiles sitting directly along the winding S-curve bends
  const TD_SLOTS = [
    // Row 1 (between top bend & upper-mid bend — hits BOTH rows 0 & 2!)
    [1,1],[2,1],[3,1],[4,1],[5,1],
    // Row 3 (between upper-mid & lower-mid — hits BOTH rows 2 & 4!)
    [1,3],[2,3],[3,3],[4,3],[5,3],
    // Row 5 (below lower-mid — hits row 4 & right drop!)
    [1,5],[2,5],[3,5],[4,5],[5,5],
    // Row 6 (final defense line near Skyforge Core!)
    [3,6],[4,6],[5,6]
  ];

  // Summon Rarity Odds upgrades (Lv 1..5): [blue%, purple%, gold%]
  const SUMMON_ODDS = {
    1: { cost: 22, odds: [100, 0,  0], label: '100% Blue' },
    2: { cost: 38, odds: [80, 20,  0], label: '80% Blue · 20% Purple' },
    3: { cost: 60, odds: [62, 34,  4], label: '62% Blue · 34% Purple · 4% Gold' },
    4: { cost: 90, odds: [46, 42, 12], label: '46% Blue · 42% Purple · 12% Gold' },
    5: { cost: 0,  odds: [30, 48, 22], label: '30% Blue · 48% Purple · 22% Gold' }
  };


  // v1.4 Role families: clear role + range band for every hero
  const ROLE_FAMILIES = {
    melee:   { id: 'melee',   name: 'Melee',   icon: '🗡️', desc: 'Fights up close with big damage.' },
    archer:  { id: 'archer',  name: 'Archer',  icon: '🏹', desc: 'Shoots single enemies from far away.' },
    mage:    { id: 'mage',    name: 'Mage',    icon: '💥', desc: 'Blasts groups of enemies at once.' },
    frost:   { id: 'frost',   name: 'Frost',   icon: '❄️', desc: 'Slows or stops enemies.' },
    support: { id: 'support', name: 'Support', icon: '🛡️', desc: 'Makes nearby heroes stronger.' }
  };
  const HERO_ROLES = {
    forge_squire: 'melee', cinder_imp: 'melee', sunflare_lancer: 'melee', blight_reaper: 'melee',
    rime_archer: 'archer', gale_ranger: 'archer', dusk_stalker: 'archer', tempest_oracle: 'archer',
    pyre_mystic: 'mage', volt_striker: 'mage', void_scribe: 'mage', cinder_colossus: 'mage',
    cryo_sage: 'frost', glacier_knight: 'frost', moss_warden: 'frost',
    bramble_guard: 'support', mote_acolyte: 'support', ember_druid: 'support', coil_sentinel: 'support', obsidian_golem: 'support', aegis_templar: 'support'
  };
  function rangeBand(troopId) {
    const r = (TD_SPECS[troopId] || {}).range || 2.5;
    if (r <= 2.0) return 'Short';
    if (r <= 3.3) return 'Medium';
    return 'Long';
  }
  function heroRole(troopId) {
    const fam = ROLE_FAMILIES[HERO_ROLES[troopId] || 'mage'];
    return { family: fam.id, name: fam.name, icon: fam.icon, range: rangeBand(troopId), desc: (TD_SPECS[troopId] || {}).kitDesc || '' };
  }

  // v1.4 Level map: 24 levels in 4 zones. diff = difficulty wave offset into the classic curve.
  const ZONES = [
    { id: 1, name: 'Ember Gate',   icon: '🔥', color: '#fb923c' },
    { id: 2, name: 'Frost Pass',   icon: '❄️', color: '#67e8f9' },
    { id: 3, name: 'Storm Spire',  icon: '⚡', color: '#c084fc' },
    { id: 4, name: 'Void Crown',   icon: '👑', color: '#ff4d6d' }
  ];
  const LEVEL_NAMES = [
    'First Sparks','Winding Road','Twin Bends','Cinder Path','Gate Guardian','Old Bridge',
    'Snowy Steps','Frozen Ford','Icewind Pass','Glacier Gate','Frostbite Ridge','Matriarch\'s Hall',
    'Thunder Steps','Static Fields','Storm Stair','Cloud Watch','Lightning Spire','Archon\'s Peak',
    'Shadow Gate','Hollow Court','Rift Walk','Void Library','Sovereign\'s Door','Crown of the Void'
  ];
  const LEVELS = LEVEL_NAMES.map((name, i) => {
    const n = i + 1;
    const waves = n <= 6 ? 10 : (n <= 12 ? 12 : (n <= 18 ? 15 : 18));
    const startDiff = Math.round(1 + (n - 1) * 0.55);
    const zone = Math.floor(i / 6) + 1;
    return {
      id: n, name, zone, waves, startDiff,
      hpScale: +(1 + (n - 1) * 0.01).toFixed(3),
      castleHp: n <= 3 ? 24 : (n <= 14 ? 20 : 18),
      rewardMult: +(1 + (n - 1) * 0.22).toFixed(2),
      difficulty: n <= 4 ? 'Easy' : (n <= 9 ? 'Normal' : (n <= 15 ? 'Hard' : (n <= 20 ? 'Very Hard' : 'Brutal')))
    };
  });
  const ENDLESS_UNLOCK_LEVEL = 6;
  const LEVEL_MAP = {};
  LEVELS.forEach(l => { LEVEL_MAP[l.id] = l; });

  const STARTER_IDS = Object.keys(HERO_UNLOCKS).filter(k => HERO_UNLOCKS[k].kind === 'starter');

  const api = {
    TD_TIERS, MAX_TIER, MILESTONE_TIERS, SQUAD_BONUS, SQUAD_MAX, HERO_UNLOCKS, STARTER_IDS, TD_SPECS, getHeroPowerUpPool,
    TD_AUGMENTS, TD_AUGMENT_MAP, TD_ENEMIES,
    TD_COLS, TD_ROWS, TD_PATH, PATH_SET, TD_SLOTS, SUMMON_ODDS,
    ROLE_FAMILIES, HERO_ROLES, heroRole, rangeBand, ZONES, LEVELS, LEVEL_MAP, ENDLESS_UNLOCK_LEVEL
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RFT_TD_DATA = api;
})(typeof window !== 'undefined' ? window : globalThis);
