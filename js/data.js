(function(root) {
  'use strict';

  const VERSION = 'v1.4.1';
  const STORAGE_PREFIX = 'rft_';

  const ROLES = {
    tank:     { id: 'tank',     name: 'Tank',     icon: '🛡️', color: '#6ea8fe' },
    melee:    { id: 'melee',    name: 'Melee',    icon: '⚔️', color: '#ff9259' },
    ranged:   { id: 'ranged',   name: 'Ranged',   icon: '🏹', color: '#6ee7b7' },
    support:  { id: 'support',  name: 'Support',  icon: '✨', color: '#f9a8d4' },
    assassin: { id: 'assassin', name: 'Assassin', icon: '🗡️', color: '#c084fc' }
  };

  // 7 Traits, each with 2 / 4 / 6 thresholds
  const TRAITS = {
    ironclad: {
      id: 'ironclad', name: 'Ironclad', icon: '🛡️', color: '#7cb5ff',
      thresholds: [2, 4, 6],
      short: 'Armor & start-of-combat Shield',
      desc: 'Ironclad units gain Armor and a Shield at combat start. At 6, reflect 20% damage taken.',
      tiers: [
        { need: 2, armor: 22, shield: 140, thorns: 0,    label: '+22 Armor, 140 Shield' },
        { need: 4, armor: 48, shield: 320, thorns: 0,    label: '+48 Armor, 320 Shield' },
        { need: 6, armor: 85, shield: 640, thorns: 0.20, label: '+85 Armor, 640 Shield, 20% Thorns' }
      ]
    },
    ember: {
      id: 'ember', name: 'Ember', icon: '🔥', color: '#ff7b47',
      thresholds: [2, 4, 6],
      short: 'Bonus ATK & Burn over time',
      desc: 'Ember units gain Attack Damage and ignite targets for 3s. At 6, slain foes explode for AoE fire damage.',
      tiers: [
        { need: 2, atkPct: 0.16, burn: 32,  boom: 0,   label: '+16% ATK, 32 Burn' },
        { need: 4, atkPct: 0.38, burn: 78,  boom: 0,   label: '+38% ATK, 78 Burn' },
        { need: 6, atkPct: 0.70, burn: 165, boom: 180, label: '+70% ATK, 165 Burn, 180 Kill Blast' }
      ]
    },
    frost: {
      id: 'frost', name: 'Frost', icon: '❄️', color: '#6ee7ff',
      thresholds: [2, 4, 6],
      short: 'Bonus Max HP & Chill slow',
      desc: 'Frost units gain Max HP and Chill enemies (slowing attack speed). At 6, every 4th hit Freezes for 1.3s.',
      tiers: [
        { need: 2, hpPct: 0.16, slow: 0.18, freezeEvery: 0, label: '+16% HP, 18% Chill' },
        { need: 4, hpPct: 0.34, slow: 0.32, freezeEvery: 0, label: '+34% HP, 32% Chill' },
        { need: 6, hpPct: 0.58, slow: 0.45, freezeEvery: 4, label: '+58% HP, 45% Chill, Freeze on 4th hit' }
      ]
    },
    storm: {
      id: 'storm', name: 'Storm', icon: '⚡', color: '#ffd447',
      thresholds: [2, 4, 6],
      short: 'Attack Speed & Chain Lightning',
      desc: 'Storm units gain Attack Speed and fire chain lightning every 3rd attack.',
      tiers: [
        { need: 2, aspd: 0.22, bolts: 2, boltDmg: 45,  label: '+22% ASPD, 2-bolt chain' },
        { need: 4, aspd: 0.48, bolts: 3, boltDmg: 95,  label: '+48% ASPD, 3-bolt chain' },
        { need: 6, aspd: 0.85, bolts: 5, boltDmg: 185, label: '+85% ASPD, 5-bolt chain' }
      ]
    },
    shadow: {
      id: 'shadow', name: 'Shadow', icon: '🌑', color: '#c084fc',
      thresholds: [2, 4, 6],
      short: 'Backline Leap, Crit & Lifesteal',
      desc: 'Shadow units leap behind foes at combat start and gain Crit Chance & Crit Damage. At 6, gain 24% Lifesteal.',
      tiers: [
        { need: 2, crit: 0.20, critDmg: 0.35, vamp: 0,    label: '+20% Crit, +35% Crit Dmg' },
        { need: 4, crit: 0.42, critDmg: 0.75, vamp: 0,    label: '+42% Crit, +75% Crit Dmg' },
        { need: 6, crit: 0.68, critDmg: 1.30, vamp: 0.24, label: '+68% Crit, +130% Crit Dmg, 24% Vamp' }
      ]
    },
    aether: {
      id: 'aether', name: 'Aether', icon: '✨', color: '#f472b6',
      thresholds: [2, 4, 6],
      short: 'Team Mana Gain & Ability Power',
      desc: 'All allies gain Mana faster and bonus Ability Power (doubled for Aether units).',
      tiers: [
        { need: 2, manaPct: 0.25, apPct: 0.20, label: '+25% Mana, +20% AP' },
        { need: 4, manaPct: 0.55, apPct: 0.48, label: '+55% Mana, +48% AP' },
        { need: 6, manaPct: 1.00, apPct: 0.95, label: '+100% Mana, +95% AP' }
      ]
    },
    verdant: {
      id: 'verdant', name: 'Verdant', icon: '🌿', color: '#5eead4',
      thresholds: [2, 4, 6],
      short: 'HP Regen & Team Resilience',
      desc: 'Verdant units regenerate Max HP every second. At 6, allies above 50% HP take 22% less damage.',
      tiers: [
        { need: 2, regen: 0.030, drAboveHalf: 0,    label: '3% HP/s Regen' },
        { need: 4, regen: 0.065, drAboveHalf: 0,    label: '6.5% HP/s Regen' },
        { need: 6, regen: 0.115, drAboveHalf: 0.22, label: '11.5% HP/s Regen, 22% Team DR' }
      ]
    }
  };

  // 21 Original Troops — every unique pair of the 7 traits (6 troops per trait)
  // Star scaling: 1★ = 1.0, 2★ = 1.85 HP / 1.75 ATK / 1.65 Ability, 3★ = 3.4 HP / 3.1 ATK / 2.85 Ability
  const TROOPS = [
    // Cost 1 (5)
    { id: 'bramble_guard', name: 'Bramble Guard', cost: 1, role: 'tank', traits: ['ironclad', 'verdant'],
      hp: 680, atk: 42, aspd: 0.68, range: 1, manaMax: 70, armor: 22,
      abName: 'Thorn Bulwark', abDesc: 'Gains 260 Shield and damages adjacent foes for 95.',
      abType: 'shield_nova', abVal: 260, abVal2: 95,
      pal: ['#4b7f52', '#95d5b2', '#64748b'], shape: 'shield' },

    { id: 'cinder_imp', name: 'Cinder Imp', cost: 1, role: 'assassin', traits: ['ember', 'shadow'],
      hp: 430, atk: 58, aspd: 0.92, range: 1, manaMax: 55, armor: 10,
      abName: 'Spark Shiv', abDesc: 'Backstabs target for 175 fire damage.',
      abType: 'single_burst', abVal: 175, abVal2: 0,
      pal: ['#ea580c', '#fde047', '#3b0764'], shape: 'dagger' },

    { id: 'rime_archer', name: 'Rime Archer', cost: 1, role: 'ranged', traits: ['frost', 'storm'],
      hp: 420, atk: 52, aspd: 0.85, range: 4, manaMax: 60, armor: 10,
      abName: 'Hail Volley', abDesc: 'Fires 3 frost arrows dealing 95 damage each.',
      abType: 'multi_shot', abVal: 95, abVal2: 3,
      pal: ['#0284c7', '#bae6fd', '#facc15'], shape: 'bow' },

    { id: 'mote_acolyte', name: 'Mote Acolyte', cost: 1, role: 'support', traits: ['aether', 'verdant'],
      hp: 450, atk: 38, aspd: 0.72, range: 3, manaMax: 60, armor: 12,
      abName: 'Bloom Pulse', abDesc: 'Heals lowest-HP ally for 240 and grants +20 Mana.',
      abType: 'heal_ally', abVal: 240, abVal2: 20,
      pal: ['#10b981', '#f9a8d4', '#ecfdf5'], shape: 'staff' },

    { id: 'forge_squire', name: 'Forge Squire', cost: 1, role: 'melee', traits: ['ironclad', 'ember'],
      hp: 580, atk: 54, aspd: 0.76, range: 1, manaMax: 65, armor: 18,
      abName: 'Anvil Bash', abDesc: 'Smashes target for 165 damage and stuns for 1.1s.',
      abType: 'stun_hit', abVal: 165, abVal2: 1.1,
      pal: ['#b45309', '#fb923c', '#94a3b8'], shape: 'hammer' },

    // Cost 2 (5)
    { id: 'glacier_knight', name: 'Glacier Knight', cost: 2, role: 'tank', traits: ['ironclad', 'frost'],
      hp: 820, atk: 50, aspd: 0.68, range: 1, manaMax: 75, armor: 28,
      abName: 'Permafrost Slam', abDesc: 'Deals 155 frost AoE to nearby foes and chills them.',
      abType: 'aoe_self', abVal: 155, abVal2: 1.0,
      pal: ['#1d4ed8', '#93c5fd', '#e0f2fe'], shape: 'shield' },

    { id: 'volt_striker', name: 'Volt Striker', cost: 2, role: 'assassin', traits: ['storm', 'shadow'],
      hp: 520, atk: 70, aspd: 0.98, range: 1, manaMax: 55, armor: 12,
      abName: 'Arc Blink', abDesc: 'Strikes target for 220 lightning damage and chains to 1 foe.',
      abType: 'chain_hit', abVal: 220, abVal2: 2,
      pal: ['#7e22ce', '#fde047', '#e9d5ff'], shape: 'dagger' },

    { id: 'pyre_mystic', name: 'Pyre Mystic', cost: 2, role: 'ranged', traits: ['ember', 'aether'],
      hp: 490, atk: 60, aspd: 0.80, range: 4, manaMax: 65, armor: 12,
      abName: 'Solar Orb', abDesc: 'Hurls an orb exploding for 185 AoE damage around target.',
      abType: 'aoe_target', abVal: 185, abVal2: 2,
      pal: ['#dc2626', '#f472b6', '#fef08a'], shape: 'orb' },

    { id: 'moss_warden', name: 'Moss Warden', cost: 2, role: 'tank', traits: ['frost', 'verdant'],
      hp: 790, atk: 48, aspd: 0.70, range: 1, manaMax: 70, armor: 24,
      abName: 'Root Cage', abDesc: 'Heals self for 260 and roots 2 nearest foes for 1.2s.',
      abType: 'self_heal_stun', abVal: 260, abVal2: 1.2,
      pal: ['#047857', '#67e8f9', '#a7f3d0'], shape: 'hammer' },

    { id: 'gale_ranger', name: 'Gale Ranger', cost: 2, role: 'ranged', traits: ['storm', 'verdant'],
      hp: 510, atk: 62, aspd: 0.94, range: 4, manaMax: 60, armor: 12,
      abName: 'Wind Barrage', abDesc: 'Fires 4 rapid bolts dealing 85 damage each.',
      abType: 'multi_shot', abVal: 85, abVal2: 4,
      pal: ['#0d9488', '#fde047', '#ccfbf1'], shape: 'bow' },

    // Cost 3 (5)
    { id: 'coil_sentinel', name: 'Coil Sentinel', cost: 3, role: 'tank', traits: ['ironclad', 'storm'],
      hp: 960, atk: 58, aspd: 0.74, range: 1, manaMax: 75, armor: 32,
      abName: 'Tesla Dome', abDesc: 'Gains 380 Shield and zaps up to 3 nearby foes for 155.',
      abType: 'shield_nova', abVal: 380, abVal2: 155,
      pal: ['#334155', '#facc15', '#38bdf8'], shape: 'shield' },

    { id: 'dusk_stalker', name: 'Dusk Stalker', cost: 3, role: 'assassin', traits: ['frost', 'shadow'],
      hp: 640, atk: 82, aspd: 1.00, range: 1, manaMax: 55, armor: 14,
      abName: 'Shade Fang', abDesc: 'Rends target for 275 damage and freezes them for 1.3s.',
      abType: 'stun_hit', abVal: 275, abVal2: 1.3,
      pal: ['#312e81', '#67e8f9', '#c084fc'], shape: 'dagger' },

    { id: 'ember_druid', name: 'Ember Druid', cost: 3, role: 'support', traits: ['ember', 'verdant'],
      hp: 640, atk: 56, aspd: 0.78, range: 3, manaMax: 65, armor: 16,
      abName: 'Wildfire Mend', abDesc: 'Heals 3 lowest allies for 230 and burns nearest foe for 150.',
      abType: 'team_heal', abVal: 230, abVal2: 3,
      pal: ['#c2410c', '#4ade80', '#fed7aa'], shape: 'staff' },

    { id: 'void_scribe', name: 'Void Scribe', cost: 3, role: 'ranged', traits: ['shadow', 'aether'],
      hp: 590, atk: 76, aspd: 0.86, range: 4, manaMax: 60, armor: 14,
      abName: 'Rift Lance', abDesc: 'Fires a piercing lance hitting up to 3 foes for 220 damage.',
      abType: 'chain_hit', abVal: 220, abVal2: 3,
      pal: ['#581c87', '#f472b6', '#e9d5ff'], shape: 'orb' },

    { id: 'cryo_sage', name: 'Cryo Sage', cost: 3, role: 'support', traits: ['frost', 'aether'],
      hp: 620, atk: 58, aspd: 0.78, range: 3, manaMax: 65, armor: 16,
      abName: 'Blizzard Ward', abDesc: 'Shields 3 weakest allies for 270 and deals 120 AoE frost.',
      abType: 'team_shield', abVal: 270, abVal2: 120,
      pal: ['#0369a1', '#f472b6', '#bae6fd'], shape: 'staff' },

    // Cost 4 (4)
    { id: 'obsidian_golem', name: 'Obsidian Golem', cost: 4, role: 'tank', traits: ['ironclad', 'shadow'],
      hp: 1180, atk: 74, aspd: 0.70, range: 1, manaMax: 80, armor: 38,
      abName: 'Gravity Crush', abDesc: 'Slams the ground for 250 AoE damage and stuns nearby foes 1.2s.',
      abType: 'aoe_self_stun', abVal: 250, abVal2: 1.2,
      pal: ['#1e1b4b', '#a855f7', '#64748b'], shape: 'hammer' },

    { id: 'sunflare_lancer', name: 'Sunflare Lancer', cost: 4, role: 'melee', traits: ['ember', 'storm'],
      hp: 940, atk: 94, aspd: 0.92, range: 1, manaMax: 65, armor: 24,
      abName: 'Supernova Thrust', abDesc: 'Blazing thrust dealing 310 damage to target and 190 to adjacent foes.',
      abType: 'aoe_target', abVal: 310, abVal2: 2,
      pal: ['#ea580c', '#fde047', '#fff7ed'], shape: 'lance' },

    { id: 'aegis_templar', name: 'Aegis Templar', cost: 4, role: 'tank', traits: ['ironclad', 'aether'],
      hp: 1140, atk: 68, aspd: 0.74, range: 1, manaMax: 80, armor: 36,
      unlockCost: 35,
      abName: 'Runic Sanctuary', abDesc: 'Grants all allies 280 Shield and +15 Mana.',
      abType: 'team_shield', abVal: 280, abVal2: 110,
      pal: ['#2563eb', '#f472b6', '#fde68a'], shape: 'shield' },

    { id: 'tempest_oracle', name: 'Tempest Oracle', cost: 4, role: 'ranged', traits: ['storm', 'aether'],
      hp: 720, atk: 88, aspd: 0.92, range: 4, manaMax: 65, armor: 16,
      unlockCost: 65,
      abName: 'Skyfall Chain', abDesc: 'Calls 5 lightning bolts onto foes for 190 damage each.',
      abType: 'multi_shot', abVal: 190, abVal2: 5,
      pal: ['#4338ca', '#facc15', '#f9a8d4'], shape: 'orb' },

    // Cost 5 (2)
    { id: 'blight_reaper', name: 'Blight Reaper', cost: 5, role: 'melee', traits: ['shadow', 'verdant'],
      hp: 1220, atk: 116, aspd: 0.96, range: 1, manaMax: 65, armor: 26,
      abName: 'Soul Harvest', abDesc: 'Wide scythe sweep for 340 AoE damage, healing self for 45% dealt.',
      abType: 'drain_nova', abVal: 340, abVal2: 0.45,
      pal: ['#064e3b', '#c084fc', '#34d399'], shape: 'lance' },

    { id: 'cinder_colossus', name: 'Cinder Colossus', cost: 5, role: 'melee', traits: ['ember', 'frost'],
      hp: 1380, atk: 108, aspd: 0.82, range: 1, manaMax: 75, armor: 34,
      unlockCost: 100,
      abName: 'Thermal Shatter', abDesc: 'Fire-and-ice nova dealing 380 AoE damage and stunning 1.5s.',
      abType: 'aoe_self_stun', abVal: 380, abVal2: 1.5,
      pal: ['#dc2626', '#38bdf8', '#fef08a'], shape: 'hammer' }
  ];

  const TROOP_MAP = {};
  TROOPS.forEach(t => { TROOP_MAP[t.id] = t; });

  // Forged Items (dropped from Bosses, Draft picks, and milestone rounds)
  const ITEMS = [
    { id: 'sunblade',   name: 'Sunblade',    icon: '⚔️', desc: '+28% ATK & +12% Crit',            atkPct: 0.28, crit: 0.12 },
    { id: 'frostplate', name: 'Frostplate',  icon: '🛡️', desc: '+32% Max HP & +25 Armor',         hpPct: 0.32, armor: 25 },
    { id: 'sparkcore',  name: 'Sparkcore',   icon: '🔮', desc: '+35% AP & +30 Start Mana',        apPct: 0.35, startMana: 30 },
    { id: 'windboots',  name: 'Windboots',   icon: '⚡', desc: '+32% Attack Speed',               aspd: 0.32 },
    { id: 'shadowfang', name: 'Shadowfang',  icon: '🗡️', desc: '+25% Crit & +18% Lifesteal',      crit: 0.25, vamp: 0.18 },
    { id: 'lifeleaf',   name: 'Lifeleaf',    icon: '🌿', desc: '+22% Max HP & 4.5% HP/s Regen',   hpPct: 0.22, regen: 0.045 },
    { id: 'runic_crown',name: 'Runic Crown', icon: '👑', desc: '+20% HP, +20% ATK, +25% AP',      hpPct: 0.20, atkPct: 0.20, apPct: 0.25 }
  ];
  const ITEM_MAP = {};
  ITEMS.forEach(it => { ITEM_MAP[it.id] = it; });

  // Runic Augments (offered at Rounds 3, 12, 22, 32, 42, 52...)
  const AUGMENTS = [
    { id: 'golden_forge',  name: 'Golden Forge',   icon: '💰', desc: '+3 Max Interest cap & +8 Sparks now.',          type: 'interestCap', val: 3, instantSparks: 8 },
    { id: 'twin_sparks',   name: 'Twin Sparks',    icon: '🔄', desc: 'First shop reroll is free every round.',        type: 'freeRoll',    val: 1 },
    { id: 'titanic_vigor', name: 'Titanic Vigor',  icon: '❤️', desc: 'Your team gains +18% Max HP.',                  type: 'teamHp',      val: 0.18 },
    { id: 'sharpened',     name: 'Sharpened Runes',icon: '⚔️', desc: 'Your team gains +16% Attack Damage.',           type: 'teamAtk',     val: 0.16 },
    { id: 'overcharge',    name: 'Overcharge',     icon: '⚡', desc: 'All allies start combat with +28 Mana.',        type: 'startMana',   val: 28 },
    { id: 'master_smith',  name: 'Master Smith',   icon: '🧩', desc: '+1 Max Board Size immediately.',                type: 'boardSize',   val: 1 },
    { id: 'vampiric',      name: 'Vampiric Runes', icon: '🩸', desc: 'All allies gain +14% Lifesteal.',               type: 'teamVamp',    val: 0.14 },
    { id: 'swift_forging', name: 'Swift Forging',  icon: '💨', desc: 'All allies gain +18% Attack Speed.',            type: 'teamAspd',    val: 0.18 },
    { id: 'scholar',       name: 'Sky Scholar',    icon: '📘', desc: 'Gain +2 bonus XP every round & +6 XP now.',     type: 'bonusXp',     val: 2, instantXp: 6 },
    { id: 'aegis_blessing',name: 'Aegis Blessing', icon: '🛡️', desc: 'Allies start combat with a 180 HP Shield.',     type: 'teamShield',  val: 180 },
    { id: 'star_blessing', name: 'Star Blessing',  icon: '⭐', desc: '2★ and 3★ troops deal +16% bonus damage.',      type: 'starDmg',     val: 0.16 },
    { id: 'second_wind',   name: 'Second Wind',    icon: '💚', desc: 'Heal +25 Player HP now and +3 HP on every win.',type: 'winHeal',     val: 3, instantHeal: 25 },
    { id: 'trait_crest',   name: 'Runic Crest',    icon: '🏅', desc: '+1 virtual unit toward your top active trait.', type: 'topTrait',    val: 1 }
  ];
  const AUGMENT_MAP = {};
  AUGMENTS.forEach(a => { AUGMENT_MAP[a.id] = a; });

  // Player levels 3..10 (level == base max board size)
  // xpToNext[lv] = XP needed to reach lv+1
  const LEVEL_XP = {
    3: 6,
    4: 10,
    5: 16,
    6: 24,
    7: 34,
    8: 46,
    9: 60,
    10: 9999
  };

  // Shop odds [cost1, cost2, cost3, cost4, cost5] by player level
  const SHOP_ODDS = {
    3:  [68, 27,  5,  0,  0],
    4:  [50, 35, 13,  2,  0],
    5:  [36, 36, 22,  6,  0],
    6:  [26, 32, 28, 12,  2],
    7:  [19, 26, 30, 19,  6],
    8:  [14, 20, 28, 26, 12],
    9:  [10, 16, 24, 30, 20],
    10: [ 8, 12, 20, 32, 28]
  };

  // Coherent AI trait comps for the 50-round campaign + endless
  const AI_ARCHETYPES = [
    { id: 'iron_vanguard', name: 'Ironclad Vanguard', trait: 'ironclad',
      pool: ['bramble_guard', 'forge_squire', 'glacier_knight', 'coil_sentinel', 'obsidian_golem', 'aegis_templar'] },
    { id: 'ember_cabal',   name: 'Ember Cabal',       trait: 'ember',
      pool: ['forge_squire', 'cinder_imp', 'pyre_mystic', 'ember_druid', 'sunflare_lancer', 'cinder_colossus'] },
    { id: 'frost_legion',  name: 'Frost Legion',      trait: 'frost',
      pool: ['rime_archer', 'glacier_knight', 'moss_warden', 'dusk_stalker', 'cryo_sage', 'cinder_colossus'] },
    { id: 'storm_raiders', name: 'Storm Raiders',     trait: 'storm',
      pool: ['rime_archer', 'volt_striker', 'gale_ranger', 'coil_sentinel', 'sunflare_lancer', 'tempest_oracle'] },
    { id: 'shadow_guild',  name: 'Shadow Syndicate',  trait: 'shadow',
      pool: ['cinder_imp', 'volt_striker', 'dusk_stalker', 'void_scribe', 'obsidian_golem', 'blight_reaper'] },
    { id: 'verdant_grove', name: 'Verdant Grove',     trait: 'verdant',
      pool: ['bramble_guard', 'mote_acolyte', 'moss_warden', 'gale_ranger', 'ember_druid', 'blight_reaper'] },
    { id: 'aether_circle', name: 'Aether Conclave',   trait: 'aether',
      pool: ['mote_acolyte', 'pyre_mystic', 'void_scribe', 'cryo_sage', 'aegis_templar', 'tempest_oracle'] }
  ];

  // Campaign Bosses (every 10 rounds; cycles with Endless scaling past 50)
  const BOSSES = [
    { round: 10, name: 'Magma Warden',      trait: 'ember',    baseTroop: 'forge_squire',    title: 'Chapter 1 Boss', hpMult: 2.3, atkMult: 1.30, pal: ['#991b1b', '#fb923c', '#fef08a'] },
    { round: 20, name: 'Glacier Matriarch', trait: 'frost',    baseTroop: 'glacier_knight',  title: 'Chapter 2 Boss', hpMult: 2.6, atkMult: 1.35, pal: ['#1e3a8a', '#38bdf8', '#e0f2fe'] },
    { round: 30, name: 'Storm Archon',      trait: 'storm',    baseTroop: 'coil_sentinel',   title: 'Chapter 3 Boss', hpMult: 2.9, atkMult: 1.40, pal: ['#312e81', '#facc15', '#c084fc'] },
    { round: 40, name: 'Void Sovereign',    trait: 'shadow',   baseTroop: 'obsidian_golem',  title: 'Chapter 4 Boss', hpMult: 3.1, atkMult: 1.45, pal: ['#1e1b4b', '#c084fc', '#f472b6'] },
    { round: 50, name: 'Skyforge Emperor',  trait: 'ironclad', baseTroop: 'cinder_colossus', title: 'Final Campaign Boss', hpMult: 3.4, atkMult: 1.50, pal: ['#78350f', '#fbbf24', '#38bdf8'] }
  ];

  // Meta Upgrades (persistent between runs, bought with Rune Shards)
  const META_UPGRADES = [
    { id: 'start_hp',     name: 'Runic Vitality',  icon: '❤️', maxLv: 5, baseCost: 20, step: 15, desc: '+10 Starting Player HP per level.' },
    { id: 'start_sparks', name: 'Forge Treasury',  icon: '⚡', maxLv: 5, baseCost: 25, step: 20, desc: '+2 Starting Sparks per level.' },
    { id: 'interest_cap', name: 'Merchant Guild',  icon: '💰', maxLv: 3, baseCost: 40, step: 35, desc: '+1 Max Interest cap per level.' },
    { id: 'team_atk',     name: 'Anvil Mastery',   icon: '⚔️', maxLv: 5, baseCost: 30, step: 25, desc: '+3% Team ATK per level.' },
    { id: 'team_hp',      name: 'Skyward Plating', icon: '🛡️', maxLv: 5, baseCost: 30, step: 25, desc: '+3% Team Max HP per level.' },
    { id: 'shard_gain',   name: 'Rune Harvester',  icon: '💎', maxLv: 4, baseCost: 35, step: 30, desc: '+15% Rune Shards earned per level.' }
  ];

  const STAR_MULT = {
    1: { hp: 1.00, atk: 1.00, ab: 1.00 },
    2: { hp: 1.85, atk: 1.75, ab: 1.65 },
    3: { hp: 3.40, atk: 3.10, ab: 2.85 }
  };

  const api = {
    VERSION, STORAGE_PREFIX, ROLES, TRAITS, TROOPS, TROOP_MAP,
    ITEMS, ITEM_MAP, AUGMENTS, AUGMENT_MAP,
    LEVEL_XP, SHOP_ODDS, AI_ARCHETYPES, BOSSES, META_UPGRADES, STAR_MULT
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RFT_DATA = api;
})(typeof window !== 'undefined' ? window : globalThis);
