(function() {
  'use strict';

  const D = window.RFT_DATA;
  const S = window.RFT_SIM;
  const A = window.RFT_ART;
  const SFX = window.RFT_AUDIO;

  const KEY_META = D.STORAGE_PREFIX + 'meta';
  const KEY_RUN  = D.STORAGE_PREFIX + 'run';

  // ---- Persistent Storage ----
  function loadMeta() {
    try {
      const raw = localStorage.getItem(KEY_META);
      if (!raw) return S.defaultMeta();
      const parsed = JSON.parse(raw);
      return Object.assign(S.defaultMeta(), parsed, {
        upgrades: Object.assign(S.defaultMeta().upgrades, parsed.upgrades || {})
      });
    } catch (e) { return S.defaultMeta(); }
  }
  function saveMeta() {
    try { localStorage.setItem(KEY_META, JSON.stringify(meta)); } catch (e) {}
  }
  function loadRun() {
    try {
      const raw = localStorage.getItem(KEY_RUN);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function saveRun() {
    try {
      if (run && !run.over) localStorage.setItem(KEY_RUN, JSON.stringify(run));
      else localStorage.removeItem(KEY_RUN);
    } catch (e) {}
  }

  // ---- State ----
  let meta = loadMeta();
  SFX.setEnabled(meta.sound !== false);
  let run = null;
  let phase = 'menu'; // 'menu' | 'prep' | 'combat' | 'summary'
  let speed = 1; // 1 | 2 | 4
  let paused = false;
  let combat = null;
  let nextWave = null;
  let selectedUid = null;
  let modalLocked = false; // true for mandatory choices (augment/draft/victory)
  let bannerTimer = 0;

  // Drag state
  let drag = null; // { uid, troopId, star, items, startX, startY, curX, curY, moved, fromBench }
  let hoverHex = null;

  const vfx = new A.VFX();
  const canvas = document.getElementById('arena');
  const ctx = canvas.getContext('2d');
  let layout = null;

  // ---- DOM Refs ----
  const $ = id => document.getElementById(id);
  const elMenu = $('menuScreen');
  const elModalBg = $('modalBg');
  const elModalTitle = $('modalTitle');
  const elModalBody = $('modalBody');
  const elModalClose = $('modalClose');

  function showBanner(text, ms) {
    const b = $('arenaBanner');
    b.textContent = text;
    b.classList.remove('hidden');
    bannerTimer = (ms || 1800) / 1000;
  }

  function resizeCanvas() {
    const wrap = canvas.parentElement;
    const rect = wrap.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(200, Math.floor(rect.width));
    const h = Math.max(200, Math.floor(rect.height));
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    layout = A.computeLayout(w, h);
  }

  // ---- Modal Helpers ----
  function openModal(title, html, opts) {
    const o = opts || {};
    modalLocked = !!o.locked;
    elModalTitle.textContent = title;
    elModalBody.innerHTML = html;
    elModalClose.style.display = modalLocked ? 'none' : 'inline-flex';
    elModalBg.classList.remove('hidden');
    elModalBody.scrollTop = 0;
  }
  function closeModal(force) {
    if (modalLocked && !force) return;
    elModalBg.classList.add('hidden');
    modalLocked = false;
    if (paused && phase === 'combat') paused = false;
  }
  elModalClose.addEventListener('click', () => { SFX.tap(); closeModal(); });
  elModalBg.addEventListener('click', (e) => { if (e.target === elModalBg) closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !elModalBg.classList.contains('hidden')) closeModal(); });

  // ---- Menu Screen ----
  function renderMenu() {
    phase = 'menu';
    $('app').classList.add('hidden');
    $('tdApp').classList.add('hidden');
    elMenu.classList.remove('hidden');
    const m = window.RFT_TD_SIM ? window.RFT_TD_SIM.ensureTdMeta(meta) : meta;
    const unCount = D.TROOPS.filter(t => window.RFT_TD_SIM ? window.RFT_TD_SIM.isHeroUnlocked(t.id, m) : true).length;
    $('mBest').textContent = Object.values(m.levelStars || {}).reduce((a, b) => a + (b || 0), 0);
    $('mShards').textContent = m.shards || 0;
    $('mRuns').textContent = `${unCount}/${D.TROOPS.length}`;
    $('mVer').textContent = `RuneForge Tactics ${D.VERSION} · Offline Ready`;
    const mh = $('menuHeroes');
    if (mh) {
      const showcase = [
        { id: 'bramble_guard', t: 1 },
        { id: 'rime_archer', t: 2 },
        { id: 'pyre_mystic', t: 3 },
        { id: 'volt_striker', t: 3 },
        { id: 'cinder_colossus', t: 4 }
      ];
      mh.innerHTML = showcase.map(x => A.heroPortraitHTML(x.id, 54, { tier: x.t })).join('');
    }

    const savedTd = (() => { try { const r = localStorage.getItem(D.STORAGE_PREFIX + 'td_run'); return r ? JSON.parse(r) : null; } catch(e){ return null; } })();
    const btnTdC = $('btnTdContinue');
    if (btnTdC) {
      if (savedTd && !savedTd.over) {
        btnTdC.style.display = 'inline-flex';
        btnTdC.textContent = `▶ Continue Forge Defense (Wave ${savedTd.wave})`;
      } else btnTdC.style.display = 'none';
    }

    const saved = loadRun();
    const btnC = $('btnContinue');
    if (saved && !saved.over) {
      btnC.style.display = 'inline-flex';
      btnC.textContent = `▶ Continue Arena (Round ${saved.round})`;
    } else {
      btnC.style.display = 'none';
    }
    // v1.6 progressive disclosure: Heroes once a 6th hero is unlocked, Upgrades once shards can be spent.
    const cleared = m.levelsCleared || 0;
    const rosterBtn = $('btnRoster');
    if (rosterBtn) rosterBtn.style.display = cleared >= 3 ? '' : 'none';
    const metaBtn = $('btnMeta');
    if (metaBtn) metaBtn.style.display = (cleared >= 1 || (m.shards || 0) > 0) ? '' : 'none';
    if (saved && !saved.over) { const eb = $('extrasBox'); if (eb) eb.classList.remove('hidden'); }
  }

  function startNewRun() {
    SFX.tap();
    run = S.createRun(meta);
    saveRun();
    enterGame();
  }

  function continueRun() {
    SFX.tap();
    const saved = loadRun();
    if (!saved || saved.over) return startNewRun();
    run = window.RFT_TD_SIM ? window.RFT_TD_SIM.migrateSkyforgeRun(saved) : saved;
    if (!Array.isArray(run.itemBag)) run.itemBag = [];
    if (!Array.isArray(run.board)) run.board = [];
    if (!Array.isArray(run.bench)) run.bench = [];
    if (!Array.isArray(run.shop)) run.shop = [];
    if (!Array.isArray(run.augments)) run.augments = [];
    enterGame();
  }

  function enterGame() {
    elMenu.classList.add('hidden');
    $('tdApp').classList.add('hidden');
    $('app').classList.remove('hidden');
    phase = 'prep';
    combat = null;
    selectedUid = null;
    nextWave = S.generateEnemyWave(run.round);
    resizeCanvas();
    renderUI();
    if (run.pendingChoice) openPendingChoice();
  }

  // ---- UI Rendering ----
  function renderUI() {
    if (!run) return;
    const isBoss = nextWave && nextWave.isBoss;
    const rEl = $('hudRound');
    rEl.textContent = (run.endless ? '♾️ ' : '') + (isBoss ? '👑 R' : 'R') + run.round;
    rEl.className = 'hud-pill' + (isBoss ? ' boss' : '');
    $('hudHp').textContent = '❤️ ' + run.hp;
    const interest = Math.min(S.getInterestCap(run), Math.floor(run.sparks / 10));
    $('hudSparks').textContent = `⚡ ${run.sparks}` + (interest > 0 ? ` (+${interest})` : '');
    $('hudLv').textContent = `Lv${run.level} (${run.board.length}/${S.getMaxBoard(run)})`;
    $('btnSpeed').textContent = speed + '×';

    // Wave tag
    if (nextWave) {
      $('waveTag').textContent = (nextWave.isBoss ? '👑 ' : '') + nextWave.name;
    }

    // Trait strip
    const tr = S.computeTraits(run.board, run.augments);
    const strip = $('traitStrip');
    const sortedTraits = Object.keys(D.TRAITS)
      .filter(id => tr.counts[id] > 0)
      .sort((a, b) => (tr.active[b] ? 10 : 0) + tr.counts[b] - ((tr.active[a] ? 10 : 0) + tr.counts[a]));
    strip.innerHTML = sortedTraits.map(id => {
      const def = D.TRAITS[id];
      const cnt = tr.counts[id];
      const act = tr.active[id];
      const cls = act ? (act.need >= 6 ? 'tchip tier3' : (act.need >= 4 ? 'tchip tier2' : 'tchip on')) : 'tchip';
      const nextNeed = def.thresholds.find(x => x > cnt) || 6;
      return `<button class="${cls}" data-trait="${id}">${def.icon} ${cnt}/${act ? act.need : nextNeed}</button>`;
    }).join('');

    // Controls
    const inCombat = phase === 'combat';
    const xpBtn = $('btnXp');
    if (run.level >= 10) {
      xpBtn.textContent = 'MAX Lv';
      xpBtn.disabled = true;
    } else {
      xpBtn.innerHTML = `<span>XP ${run.xp}/${D.LEVEL_XP[run.level]}</span><span style="color:var(--gold)">4⚡</span>`;
      xpBtn.disabled = inCombat || run.sparks < 4;
    }
    const rollBtn = $('btnRoll');
    rollBtn.textContent = run.freeRolls > 0 ? `Roll FREE (${run.freeRolls})` : 'Roll 2⚡';
    rollBtn.disabled = inCombat || (run.freeRolls <= 0 && run.sparks < 2);
    $('btnLock').textContent = run.locked ? '🔒' : '🔓';
    $('btnLock').disabled = inCombat;
    const fBtn = $('btnFight');
    fBtn.textContent = inCombat ? '⚔️ FIGHTING...' : (isBoss ? '👑 FIGHT BOSS' : '⚔️ FIGHT');
    fBtn.disabled = inCombat || run.board.length === 0;

    // Bag
    $('bagCount').textContent = run.itemBag.length;

    // Bench
    renderBench();
    // Shop
    renderShop();
    // Selection bar
    renderSelectionBar();
  }

  function renderBench() {
    const el = $('bench');
    el.innerHTML = '';
    for (let i = 0; i < S.BENCH_SIZE; i++) {
      const u = run.bench[i];
      const slot = document.createElement('div');
      slot.className = 'bslot' + (u && selectedUid === u.uid ? ' sel' : '');
      slot.dataset.bench = i;
      if (u) {
        const c = document.createElement('canvas');
        c.width = 68; c.height = 68;
        A.drawMiniPortrait(c, u.troopId, u.star);
        slot.appendChild(c);
        if (u.star > 1) {
          const st = document.createElement('span');
          st.className = 'bstar';
          st.textContent = u.star + '★';
          slot.appendChild(st);
        }
      }
      el.appendChild(slot);
    }
  }

  function renderShop() {
    const el = $('shop');
    el.innerHTML = '';
    const inCombat = phase === 'combat';
    for (let i = 0; i < run.shop.length; i++) {
      const sl = run.shop[i];
      const tr = D.TROOP_MAP[sl.troopId];
      const copies = S.countCopies(run, tr.id, 1);
      const btn = document.createElement('button');
      btn.className = `scard c${tr.cost}` + (sl.bought ? ' bought' : '') + (!sl.bought && copies >= 1 ? ' pair' : '');
      btn.dataset.shop = i;
      btn.disabled = inCombat || sl.bought || run.sparks < tr.cost;

      if (!sl.bought && copies >= 1) {
        const tag = document.createElement('span');
        tag.className = 'spair-tag';
        tag.textContent = copies >= 2 ? '★★!' : '1/3';
        btn.appendChild(tag);
      }

      const c = document.createElement('canvas');
      c.width = 76; c.height = 72;
      A.drawMiniPortrait(c, tr.id, 1);
      btn.appendChild(c);

      const nm = document.createElement('div');
      nm.className = 'sname';
      nm.textContent = tr.name.split(' ')[0];
      btn.appendChild(nm);

      const metaDiv = document.createElement('div');
      metaDiv.className = 'smeta';
      const grp = D.TRAITS[D.traitGroupOf(tr.id)];
      metaDiv.innerHTML = `<span>${grp ? grp.icon + ' ' + grp.name : ''}</span><span class="scost">${tr.cost}⚡</span>`;
      btn.appendChild(metaDiv);
      el.appendChild(btn);
    }
  }

  function renderSelectionBar() {
    const bar = $('selBar');
    if (!selectedUid || phase === 'combat') {
      bar.classList.add('hidden');
      return;
    }
    const found = S.allOwnedUnits(run).find(o => o.unit.uid === selectedUid);
    if (!found) { selectedUid = null; bar.classList.add('hidden'); return; }
    const u = found.unit;
    const tr = D.TROOP_MAP[u.troopId];
    $('selName').innerHTML = A.heroPortraitHTML(u.troopId, 28, { tier: Math.min(4, u.star + 1) }) + `<span>${'★'.repeat(u.star)} ${tr.name}</span>`;
    $('btnSelSell').textContent = `Sell +${S.sellValue(u)}⚡`;
    const eqBtn = $('btnSelEquip');
    if (run.itemBag.length > 0 && (u.items?.length || 0) < 3) {
      eqBtn.style.display = 'inline-flex';
      eqBtn.textContent = `Equip (${run.itemBag.length})`;
    } else {
      eqBtn.style.display = 'none';
    }
    bar.classList.remove('hidden');
  }

  // ---- Merge Celebration ----
  function handleMergeEvents(merged) {
    if (!merged || !merged.length) return;
    for (const m of merged) {
      const tr = D.TROOP_MAP[m.troopId];
      if (m.star === 3) {
        SFX.merge3();
        showBanner(`★★★ ${tr.name} ASCENDED!`, 2400);
      } else {
        SFX.merge2();
        showBanner(`★★ ${tr.name} Merged!`, 1600);
      }
      const found = S.allOwnedUnits(run).find(o => o.unit.uid === m.uid);
      if (found && found.loc === 'board' && layout) {
        const pt = A.hexCenter(layout, found.unit.c, found.unit.r);
        vfx.spawnMergeBurst(pt.x, pt.y, m.star);
      } else if (layout) {
        vfx.spawnMergeBurst(layout.width / 2, layout.height * 0.78, m.star);
      }
    }
  }

  // ---- Shop / Controls Events ----
  $('shop').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-shop]');
    if (!btn || phase !== 'prep') return;
    const idx = parseInt(btn.dataset.shop, 10);
    const res = S.buyShopSlot(run, idx);
    if (!res.ok) {
      if (res.reason === 'full') showBanner('Bench & board full! Sell a unit.', 1400);
      return;
    }
    SFX.buy();
    handleMergeEvents(res.merged);
    saveRun();
    renderUI();
  });

  $('btnRoll').addEventListener('click', () => {
    if (phase !== 'prep') return;
    if (S.rollShop(run, false)) {
      SFX.roll();
      saveRun();
      renderUI();
    }
  });

  $('btnXp').addEventListener('click', () => {
    if (phase !== 'prep') return;
    const prevLv = run.level;
    if (S.buyXp(run)) {
      if (run.level > prevLv) { SFX.levelUp(); showBanner(`Level ${run.level}! Board Size ${S.getMaxBoard(run)}`, 1600); }
      else SFX.tap();
      saveRun();
      renderUI();
    }
  });

  $('btnLock').addEventListener('click', () => {
    if (phase !== 'prep') return;
    run.locked = !run.locked;
    SFX.tap();
    saveRun();
    renderUI();
  });

  $('btnSpeed').addEventListener('click', () => {
    SFX.tap();
    speed = speed === 1 ? 2 : (speed === 2 ? 4 : 1);
    $('btnSpeed').textContent = speed + '×';
  });

  $('btnFight').addEventListener('click', () => {
    if (phase !== 'prep' || run.board.length === 0) return;
    SFX.tap();
    selectedUid = null;
    phase = 'combat';
    combat = new S.CombatSim(run, nextWave);
    showBanner(nextWave.isBoss ? `👑 BOSS: ${nextWave.name}!` : `Round ${run.round} · ${nextWave.name}`, 1500);
    renderUI();
  });

  $('btnSelSell').addEventListener('click', () => {
    if (!selectedUid || phase !== 'prep') return;
    const val = S.sellUnit(run, selectedUid);
    if (val > 0) {
      SFX.sell();
      showBanner(`Sold for +${val}⚡`, 1000);
      selectedUid = null;
      saveRun();
      renderUI();
    }
  });

  $('btnSelInfo').addEventListener('click', () => {
    if (!selectedUid) return;
    const found = S.allOwnedUnits(run).find(o => o.unit.uid === selectedUid);
    if (found) openTroopModal(found.unit);
  });

  $('btnSelEquip').addEventListener('click', () => {
    if (!selectedUid || !run.itemBag.length) return;
    openItemBagModal(selectedUid);
  });

  $('btnBag').addEventListener('click', () => {
    SFX.tap();
    openItemBagModal(selectedUid);
  });

  $('btnTraits').addEventListener('click', () => { SFX.tap(); openTraitsModal(); });
  $('traitStrip').addEventListener('click', (e) => {
    const b = e.target.closest('[data-trait]');
    if (b) { SFX.tap(); openTraitsModal(b.dataset.trait); }
  });
  $('btnPause').addEventListener('click', () => { SFX.tap(); openPauseModal(); });

  // Menu buttons
  $('btnNewRun').addEventListener('click', startNewRun);
  $('btnContinue').addEventListener('click', continueRun);
  $('btnMeta').addEventListener('click', () => { SFX.tap(); openMetaModal(); });
  $('btnHow').addEventListener('click', () => { SFX.tap(); openHowModal(); });
  $('btnTdNew').addEventListener('click', () => { SFX.tap(); window.RFT_TD_APP.openLevelSelect(); });
  $('btnExtras').addEventListener('click', () => {
    SFX.tap();
    const eb = $('extrasBox');
    eb.classList.toggle('hidden');
    $('btnExtras').textContent = eb.classList.contains('hidden') ? 'Extras ▾' : 'Extras ▴';
  });
  $('btnTdContinue').addEventListener('click', () => { window.RFT_TD_APP.continueTdRun(); });
  $('btnRoster').addEventListener('click', () => { SFX.tap(); window.RFT_TD_APP.openRosterLoadoutModal(false); });

  // ---- Drag & Tap Input (Board & Bench) ----
  function getCanvasCoords(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  }

  function startPointer(uid, fromBench, e) {
    if (phase !== 'prep') return;
    const found = S.allOwnedUnits(run).find(o => o.unit.uid === uid);
    if (!found) return;
    const pt = getCanvasCoords(e.clientX, e.clientY);
    drag = {
      uid,
      troopId: found.unit.troopId,
      star: found.unit.star,
      items: found.unit.items || [],
      startX: e.clientX, startY: e.clientY,
      curX: pt.x, curY: pt.y,
      moved: false,
      fromBench
    };
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (phase !== 'prep' || !layout) return;
    const pt = getCanvasCoords(e.clientX, e.clientY);
    const hex = A.pixelToHex(layout, pt.x, pt.y);
    if (!hex) { selectedUid = null; renderSelectionBar(); return; }
    const u = run.board.find(x => x.c === hex.c && x.r === hex.r);
    if (u) {
      startPointer(u.uid, false, e);
    } else if (selectedUid && hex.r >= 4) {
      // Tap-to-place selected unit onto empty/player hex
      if (S.moveUnitToBoard(run, selectedUid, hex.c, hex.r)) {
        SFX.tap();
        selectedUid = null;
        saveRun();
        renderUI();
      } else {
        showBanner(`Board full (${S.getMaxBoard(run)} max). Buy XP!`, 1400);
      }
    } else {
      // Tap on enemy unit to inspect!
      const eu = nextWave && nextWave.units.find(x => x.c === hex.c && x.r === hex.r);
      if (eu) openTroopModal(eu, true);
      else { selectedUid = null; renderSelectionBar(); }
    }
  });

  $('bench').addEventListener('pointerdown', (e) => {
    if (phase !== 'prep') return;
    const slot = e.target.closest('[data-bench]');
    if (!slot) return;
    const idx = parseInt(slot.dataset.bench, 10);
    const u = run.bench[idx];
    if (u) {
      startPointer(u.uid, true, e);
    } else if (selectedUid) {
      if (S.moveUnitToBench(run, selectedUid, idx)) {
        SFX.tap();
        selectedUid = null;
        saveRun();
        renderUI();
      }
    }
  });

  window.addEventListener('pointermove', (e) => {
    if (!drag || !layout) return;
    if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 8) drag.moved = true;
    const pt = getCanvasCoords(e.clientX, e.clientY);
    drag.curX = pt.x; drag.curY = pt.y;
    hoverHex = A.pixelToHex(layout, pt.x, pt.y);
  });

  window.addEventListener('pointerup', (e) => {
    if (!drag) return;
    const d = drag;
    drag = null;
    hoverHex = null;

    if (!d.moved) {
      // Pure tap: toggle select (or swap if another unit was selected!)
      if (selectedUid && selectedUid !== d.uid) {
        const target = S.allOwnedUnits(run).find(o => o.unit.uid === d.uid);
        if (target && target.loc === 'board') {
          if (S.moveUnitToBoard(run, selectedUid, target.unit.c, target.unit.r)) {
            SFX.tap(); selectedUid = null; saveRun(); renderUI(); return;
          }
        } else if (target && target.loc === 'bench') {
          if (S.moveUnitToBench(run, selectedUid, target.idx)) {
            SFX.tap(); selectedUid = null; saveRun(); renderUI(); return;
          }
        }
      }
      selectedUid = (selectedUid === d.uid) ? null : d.uid;
      SFX.tap();
      renderUI();
      return;
    }

    // Drag drop: check bench slot first, then canvas hex
    const elUnder = document.elementFromPoint(e.clientX, e.clientY);
    const bSlot = elUnder && elUnder.closest('[data-bench]');
    if (bSlot) {
      const idx = parseInt(bSlot.dataset.bench, 10);
      if (S.moveUnitToBench(run, d.uid, idx)) {
        SFX.tap(); selectedUid = null; saveRun(); renderUI();
      }
      return;
    }
    if (layout) {
      const pt = getCanvasCoords(e.clientX, e.clientY);
      const hex = A.pixelToHex(layout, pt.x, pt.y);
      if (hex && hex.r >= 4) {
        if (S.moveUnitToBoard(run, d.uid, hex.c, hex.r)) {
          SFX.tap(); selectedUid = null; saveRun(); renderUI();
        } else {
          showBanner(`Board full (${S.getMaxBoard(run)} max). Level up!`, 1400);
        }
      }
    }
  });

  // ---- Modals ----
  function openTraitsModal(highlightId) {
    const tr = run ? S.computeTraits(run.board, run.augments) : { counts: {}, active: {} };
    const html = Object.values(D.TRAITS).map(def => {
      const cnt = tr.counts[def.id] || 0;
      const act = tr.active[def.id];
      const troops = D.TROOPS.filter(t => D.traitGroupOf(t.id) === def.id).map(t => `${t.name} (${t.cost}⚡)`).join(' · ');
      const pills = def.tiers.map(ti =>
        `<span class="tpill${act && act.need === ti.need ? ' hit' : ''}">${ti.need}: ${ti.label}</span>`
      ).join('');
      return `<div class="card-row${highlightId === def.id || act ? ' active' : ''}">
        <div class="row-top"><b>${def.icon} ${def.name}</b><span style="color:var(--cyan);font-weight:800">${cnt} on board</span></div>
        <div style="color:var(--muted);font-size:12px">${def.desc}</div>
        <div class="tier-pills">${pills}</div>
        <div style="color:var(--muted);font-size:12px;opacity:.85">Troops: ${troops}</div>
      </div>`;
    }).join('');
    openModal('Team Bonuses', html);
  }

  function openTroopModal(unit, isEnemy) {
    const tr = D.TROOP_MAP[unit.troopId];
    const sm = D.STAR_MULT[unit.star] || D.STAR_MULT[1];
    const itemsHtml = (unit.items && unit.items.length)
      ? unit.items.map(id => { const it = D.ITEM_MAP[id]; return `<span class="tpill hit">${it.icon} ${it.name}</span>`; }).join('')
      : '<span style="color:var(--muted);font-size:12px">No relics equipped</span>';
    const html = `
      ${A.heroShowcaseHTML(unit.troopId, { star: unit.star, tier: unit.isBoss ? 4 : Math.min(4, unit.star + 1), title: unit.isBoss ? '👑 ' + unit.bossName : tr.name })}
      <div class="card-row active">
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;font-size:12px">
          <div>❤️ HP: <b>${Math.round(tr.hp * sm.hp)}</b></div>
          <div>⚔️ ATK: <b>${Math.round(tr.atk * sm.atk)}</b></div>
          <div>🛡️ ARM: <b>${tr.armor}</b></div>
          <div>⚡ ASPD: <b>${tr.aspd.toFixed(2)}</b></div>
          <div>🎯 RNG: <b>${tr.range}</b></div>
          <div>🔮 MANA: <b>${tr.manaMax}</b></div>
        </div>
      </div>
      <div class="card-row">
        <b>Ability: ${tr.abName}</b>
        <div style="color:var(--muted);font-size:12px">${tr.abDesc}</div>
        <div style="color:var(--gold);font-size:12px">Star power: 1★ ×1.0 → 2★ ×1.75 → 3★ ×3.1</div>
      </div>
      ${!isEnemy ? `<div class="card-row"><b>Equipped Relics (${(unit.items||[]).length}/3)</b><div class="tier-pills">${itemsHtml}</div></div>` : ''}
    `;
    openModal(unit.isBoss ? unit.bossName : tr.name, html);
  }

  function openItemBagModal(targetUid) {
    if (!run.itemBag.length) {
      openModal('Relic Bag (0)', '<p style="color:var(--muted)">No relics in bag yet. Defeat Bosses (every 10 rounds), clear milestone rounds (8, 18, 28...), or pick Skyforge Draft bundles to earn relics!</p>');
      return;
    }
    const target = targetUid ? S.allOwnedUnits(run).find(o => o.unit.uid === targetUid) : null;
    const html = `<div style="color:var(--muted);font-size:12px">${target ? 'Tap a relic to equip onto <b>' + D.TROOP_MAP[target.unit.troopId].name + '</b>:' : 'Select a troop on your board/bench first, then equip relics onto it!'}</div>` +
      run.itemBag.map((id, idx) => {
        const it = D.ITEM_MAP[id];
        return `<button class="choice-btn" data-eqidx="${idx}" ${target ? '' : 'disabled'}>
          <b>${it.icon} ${it.name}</b>
          <span>${it.desc}</span>
        </button>`;
      }).join('');
    openModal(`Relic Bag (${run.itemBag.length})`, html);
    elModalBody.querySelectorAll('[data-eqidx]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.eqidx, 10);
        if (target && S.equipItem(run, idx, target.unit.uid)) {
          SFX.buy();
          saveRun();
          closeModal();
          showBanner('Relic Equipped!', 1200);
          renderUI();
        }
      });
    });
  }

  function openPendingChoice() {
    if (!run || !run.pendingChoice) return;
    const ch = run.pendingChoice;
    const html = `<div style="color:var(--muted);font-size:13px">${ch.subtitle}</div>` +
      ch.options.map((o, i) => `
        <button class="choice-btn" data-ch="${i}">
          <b>${o.icon} ${o.name}</b>
          <span>${o.desc}</span>
        </button>
      `).join('');
    openModal(ch.title, html, { locked: true });
    elModalBody.querySelectorAll('[data-ch]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.ch, 10);
        const res = S.applyChoice(run, idx);
        SFX.levelUp();
        closeModal(true);
        if (res.merged && res.merged.length) handleMergeEvents(res.merged);
        if (res.finish) {
          finishRun(true);
        } else {
          saveRun();
          renderUI();
        }
      });
    });
  }

  function openPauseModal() {
    if (phase === 'combat') paused = true;
    const augs = (run && run.augments.length)
      ? run.augments.map(id => { const a = D.AUGMENT_MAP[id]; return `<span class="tpill hit">${a.icon} ${a.name}</span>`; }).join('')
      : '<span style="color:var(--muted);font-size:12px">None yet (first at Round 3)</span>';
    const html = `
      <div class="card-row"><b>Active Augments</b><div class="tier-pills">${augs}</div></div>
      <button id="pResume" class="primary">▶ Resume</button>
      <button id="pSound">${SFX.isEnabled() ? '🔊 Sound: ON' : '🔇 Sound: OFF'}</button>
      <button id="pTraits" class="blue">🛡️ Trait Guide</button>
      <button id="pHow">❓ How to Play</button>
      <button id="pSaveMenu">💾 Save &amp; Main Menu</button>
      <button id="pAbandon" class="danger">🏳️ End Run Now</button>
    `;
    openModal('Paused', html);
    $('pResume').onclick = () => { SFX.tap(); closeModal(); };
    $('pSound').onclick = () => {
      meta.sound = !SFX.isEnabled();
      SFX.setEnabled(meta.sound);
      saveMeta();
      $('pSound').textContent = SFX.isEnabled() ? '🔊 Sound: ON' : '🔇 Sound: OFF';
    };
    $('pTraits').onclick = () => { SFX.tap(); openTraitsModal(); };
    $('pHow').onclick = () => { SFX.tap(); openHowModal(); };
    $('pSaveMenu').onclick = () => {
      SFX.tap();
      paused = false;
      saveRun();
      closeModal(true);
      renderMenu();
    };
    $('pAbandon').onclick = () => {
      SFX.tap();
      paused = false;
      closeModal(true);
      finishRun(false);
    };
  }

  function openHowModal() {
    const html = `
      <div class="card-row"><b>⚔️ Merge &amp; Deploy</b><span>Buy troops with <b>Sparks (⚡)</b>. Drag or tap to place them on your bottom 4 hex rows. Collect <b>3 copies</b> to merge into a <b>2★</b>, and 3 two-stars into a <b>3★</b> powerhouse!</span></div>
      <div class="card-row"><b>🧩 Team Bonuses</b><span>Heroes belong to one of 3 teams. <b>🗡️ Fighters</b>: 2 different Fighters give Fighters +25% damage, all 3 give +45%. <b>🏹 Shooters</b>: both Shooters attack +35% faster. <b>✨ Magic</b>: 2 different Magic heroes give +22% damage, 4 or more give +40%.</span></div>
      <div class="card-row"><b>💰 Economy &amp; Comebacks</b><span>Save Sparks for <b>+1 Interest per 10⚡</b> (up to +5). Win or loss streaks pay up to +3⚡, and losing a round gives a <b>free reroll</b>! Buy XP (4⚡) to raise your board size up to 10.</span></div>
      <div class="card-row"><b>👑 50-Round Campaign + Endless</b><span>Face coherent AI trait teams and a <b>Boss every 10 rounds</b> (beating a Boss heals +15 HP and drops a Relic!). Pick Runic Augments and Skyforge Drafts along the way, then push into Endless Mode past Round 50.</span></div>
    `;
    const TDG = window.RFT_TD_DATA;
    const heroLines = TDG ? D.TROOPS.map(t => { const r = TDG.heroRole(t.id); const u = TDG.HERO_UNLOCKS[t.id]; return `${r.icon} <b>${t.name}</b> (${r.name}): ${r.desc} <i>${u.kind === 'starter' ? 'Starter' : u.label}</i>`; }).join('<br>') : '';
    const rolesGuide = `<div class="card-row active"><b>🦸 12 Heroes, 12 Jobs</b><span>Every hero does one thing:<br>${heroLines}<br>Pick 5 heroes for your summon pool. Tap a hero to see its range ring.</span></div>
      <div class="card-row"><b>🧩 Team Bonuses</b><span>🗡️ <b>Fighters</b> (Forge Squire, Bramble Guard, Cinder Assassin): 2 different = +25% damage, all 3 = +45%.<br>🏹 <b>Shooters</b> (Rime Archer, Tempest Sniper): both = attack +35% faster.<br>✨ <b>Magic</b> (the other 7 heroes): 2 different = +22% damage, 4 or more = +40%.</span></div>
      <div class="card-row"><b>🗺️ Levels</b><span>Pick a level on the map. Each level has a set number of waves and a <b>boss</b> at the end. Beat a level to unlock the next one, and replay levels to earn more 💎. Earn up to 3 ★: beat it, take no castle damage, and finish fast. <b>Endless Mode</b> unlocks after Level 6.</span></div>
      <div class="card-row"><b>🔀 Merge or Stack?</b><span>Drag two matching heroes together to <b>merge</b> them into a stronger one. Merges go past Red: <b style="color:#ff4d6d">Red</b> → <b style="color:#5eead4">Prismatic</b> → <b style="color:#f0f9ff">Celestial</b> → <b style="color:#fde68a">Ascended</b>. Red and Celestial give a <b>FREE Power-Up</b>! High tiers get more range, crit and punch through armor.<br>Or <b>keep copies</b> (stack): more heroes cover more of the path and hit more enemies, and each extra copy of the same hero gives that hero <b>+12% damage</b> (Squad bonus, up to +48%).<br>🚩 <b>Rally</b>: have 9 or more heroes on the board, with at least one Gold or higher, and all your heroes deal <b>+15% damage</b>.<br>Many small enemies? Stacking helps. Big armored bosses? High-tier heroes help. When you select a hero that can merge, the preview shows what you gain and lose.</span></div>`;
    const tdGuide = `<div class="card-row active"><b>🛡️ Forge Defense (Merge TD)</b><span>Summon heroes onto the 18 tiles along the path. Drag or tap <b>2 matching heroes</b> to merge: <b style="color:#67e8f9">Light Blue</b> → <b style="color:#c084fc">Purple</b> → <b style="color:#ffd447">Gold</b> → <b style="color:#ff4d6d">Red</b>! Reaching <b>Red</b> grants a <b>FREE Hero Power-Up</b>. Spend Sparks on summoning heroes OR buying stackable <b>⚡ Hero Power-Ups</b>!</span></div>`;
    const simple = `<div class="card-row active"><b>🛡️ How to Play</b><span style="font-size:15px;line-height:1.6">
        <b>1.</b> Tap <b>Summon</b> to call a hero. ⚡<br>
        <b>2.</b> Drag a hero onto the <b>same hero of the same color</b> to merge. It becomes the next color and gets much stronger!<br>
        <b>3.</b> Tap a <b>hero picture</b> at the bottom to upgrade every copy of that hero.<br>
        <b>4.</b> Tap <b>START</b>. After that, waves start by themselves.<br>
        Beat the boss at the end to win 💎 shards and ★ stars.</span></div>
      <div class="card-row"><b>🎨 Merge colors</b><span><b style="color:#67e8f9">Blue</b> → <b style="color:#c084fc">Purple</b> → <b style="color:#ffd447">Gold</b> → <b style="color:#ff4d6d">Red</b> → <b style="color:#5eead4">Prismatic</b> → <b style="color:#f0f9ff">Celestial</b> → <b style="color:#fde68a">Ascended</b>. Reaching Red or Celestial gives that hero a free upgrade.</span></div>`;
    const details = `<details class="card-row"><summary style="cursor:pointer;font-weight:800">➕ More tips (optional)</summary>
      <div style="margin-top:8px">${rolesGuide}${tdGuide}${html}</div></details>`;
    openModal('How to Play', simple + details);
  }

  const UPGRADE_INFO = {
    team_atk:     { group: 'Heroes', icon: '⚔️', name: 'Stronger Heroes', say: 'Your heroes hit harder.', val: lv => `+${lv * 3}% damage` },
    start_sparks: { group: 'Money',  icon: '⚡', name: 'Start With More Sparks', say: 'Begin every level with extra Sparks to summon heroes.', val: lv => `${38 + lv * 4} Sparks` },
    interest_cap: { group: 'Money',  icon: '💰', name: 'More Sparks Each Wave', say: 'Get extra Sparks after every wave you clear.', val: lv => `+${lv * 3} Sparks per wave` },
    shard_gain:   { group: 'Money',  icon: '💎', name: 'Earn More Shards', say: 'Get more 💎 shards at the end of every level.', val: lv => `+${lv * 15}% shards` },
    team_hp:      { group: 'Arena',  icon: '🛡️', name: 'Tougher Arena Troops', say: 'Only for the Arena mode: your troops have more health.', val: lv => `+${lv * 3}% health` }
  };
  const UPGRADE_GROUPS = [['Heroes', '⚔️ Heroes'], ['Money', '⚡ Money'], ['Arena', '🏟️ Arena Mode']];

  document.addEventListener('pointerdown', () => { if (SFX.music && !window.__rftMusicStarted) { window.__rftMusicStarted = true; SFX.music('menu'); } }, { once: false });

  function openMetaModal() {
    const tdMeta = window.RFT_TD_SIM ? window.RFT_TD_SIM.ensureTdMeta(meta) : meta;
    let html = `<div class="up-shards">You have <b>${meta.shards} 💎</b> shards</div>`;
    if (!meta.seenUpgradeTip) {
      html += `<div class="card-row active up-tip"><b>💡 Tip</b><span>Win shards by playing levels. Spend them here to make your heroes stronger. Tap a big <b>Upgrade</b> button to buy!</span></div>`;
      meta.seenUpgradeTip = true;
      saveMeta();
    }
    if (meta.refundedHp) {
      html += `<div class="card-row active"><b>💎 We gave you back ${meta.refundedHp} shards!</b><span style="font-size:12px">Castle Health can't be upgraded anymore, so the shards you spent on it were returned.</span></div>`;
      meta.refundedHp = 0;
      saveMeta();
    }
    for (const [gid, glabel] of UPGRADE_GROUPS) {
      html += `<div class="zone-hd">${glabel}</div>`;
      for (const u of D.META_UPGRADES) {
        const info = UPGRADE_INFO[u.id];
        if (!info || info.group !== gid) continue;
        const lv = meta.upgrades[u.id] || 0;
        const cost = u.baseCost + lv * u.step;
        const maxed = lv >= u.maxLv;
        const can = !maxed && meta.shards >= cost;
        const need = maxed ? '' : (can ? '' : `<span class="up-need">Need ${cost - meta.shards} more 💎</span>`);
        html += `<div class="up-card${can ? '' : ' dim'}">
          <div class="up-icon">${info.icon}</div>
          <div class="up-body">
            <b class="up-name">${info.name} <small>Lv ${lv}/${u.maxLv}</small></b>
            <span class="up-say">${info.say}</span>
            <span class="up-vals">${maxed ? `${info.val(lv)} · MAX` : `${info.val(lv)} ➜ <b>${info.val(lv + 1)}</b>`}</span>
            ${need}
          </div>
          <button data-mup="${u.id}" class="up-btn ${can ? 'gold' : ''}" ${can ? '' : 'disabled'}>${maxed ? 'MAX' : `Upgrade<br>${cost} 💎`}</button>
        </div>`;
      }
    }
    html += `<div class="zone-hd">🦸 Hero Unlocks</div>`;
    const TD = window.RFT_TD_DATA;
    const TS = window.RFT_TD_SIM;
    if (TD && TS) {
      for (const fam of Object.values(TD.ROLE_FAMILIES)) {
        const ids = Object.keys(TD.HERO_ROLES).filter(id => TD.HERO_ROLES[id] === fam.id && TD.HERO_UNLOCKS[id]);
        if (!ids.length) continue;
        html += `<div class="fam-hd">${fam.icon} ${fam.name}</div>`;
        for (const id of ids) {
          const def = TD.HERO_UNLOCKS[id];
          const t = D.TROOP_MAP[id];
          const role = TD.heroRole(id);
          const prog = TS.getUnlockProgress(id, tdMeta);
          const owned = !!prog.unlocked;
          let how = def.label || '';
          let btn = owned ? `<button class="up-btn green" disabled>Owned</button>` : '';
          if (def.kind === 'shards' && !owned) {
            const can = meta.shards >= def.target;
            how = `Buy with ${def.target} 💎 shards`;
            btn = `<button data-mun="${id}" class="up-btn ${can ? 'blue' : ''}" ${can ? '' : 'disabled'}>Buy<br>${def.target} 💎</button>`;
          }
          html += `<div class="up-card${owned ? '' : ' dim'}">
            <div class="up-icon portrait">${A.heroPortraitHTML ? A.heroPortraitHTML(id, 44, { tier: 1 }) : role.icon}</div>
            <div class="up-body">
              <b class="up-name">${role.icon} ${t.name}</b>
              <span class="up-say">${role.desc}</span>
              <span class="up-vals">${owned ? '✅ Unlocked' : '🔒 How to unlock: ' + how}</span>
            </div>
            ${btn}
          </div>`;
        }
      }
    }
    openModal('⚒️ Upgrades', html);
    elModalBody.querySelectorAll('[data-mup]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.mup;
        const u = D.META_UPGRADES.find(x => x.id === id);
        const lv = meta.upgrades[id] || 0;
        const cost = u.baseCost + lv * u.step;
        if (lv < u.maxLv && meta.shards >= cost) {
          meta.shards -= cost;
          meta.upgrades[id] = lv + 1;
          SFX.levelUp();
          saveMeta();
          renderMenu();
          openMetaModal();
        }
      });
    });
    elModalBody.querySelectorAll('[data-mun]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.mun;
        const def = TD.HERO_UNLOCKS[id];
        if (def && def.kind === 'shards' && !meta.unlocked.includes(id) && meta.shards >= def.target) {
          meta.shards -= def.target;
          meta.unlocked.push(id);
          SFX.merge3();
          saveMeta();
          renderMenu();
          openMetaModal();
        }
      });
    });
  }

  function finishRun(wonCampaign) {
    phase = 'summary';
    run.over = true;
    const earned = S.calcRunShards(run, meta);
    meta.shards += earned;
    meta.runsPlayed++;
    if (run.round > meta.bestRound) meta.bestRound = run.round;
    meta.bossesSlain += run.bossesSlain;
    meta.totalMerges += run.merges;
    meta.totalThreeStars += run.threeStars;
    saveMeta();
    saveRun();

    const html = `
      <div class="card-row active" style="text-align:center">
        <b style="font-size:20px;color:${wonCampaign ? 'var(--gold)' : 'var(--cyan)'}">${wonCampaign ? '🏆 Campaign Conquered!' : '⚔️ Run Complete'}</b>
        <span style="font-size:15px;font-weight:800">Reached Round ${run.round}${run.endless ? ' (Endless)' : ''}</span>
      </div>
      <div class="card-row">
        <div class="row-top"><span>Wins / Losses</span><b>${run.wins}W - ${run.losses}L</b></div>
        <div class="row-top"><span>Bosses Defeated</span><b>${run.bossesSlain}</b></div>
        <div class="row-top"><span>Merges (3★ Ascended)</span><b>${run.merges} (${run.threeStars} ★★★)</b></div>
        <div class="row-top"><span>Rune Shards Earned</span><b style="color:var(--gold)">+${earned} 💎</b></div>
      </div>
      <button id="sumAgain" class="primary">⚔️ Play Again</button>
      <button id="sumMenu">🏠 Main Menu</button>
    `;
    openModal('Run Summary', html, { locked: true });
    $('sumAgain').onclick = () => { closeModal(true); startNewRun(); };
    $('sumMenu').onclick = () => { closeModal(true); renderMenu(); };
  }

  // ---- Main Animation & Combat Loop ----
  let lastTs = performance.now();
  function loop(ts) {
    const rawDt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;

    if (bannerTimer > 0) {
      bannerTimer -= rawDt;
      if (bannerTimer <= 0) $('arenaBanner').classList.add('hidden');
    }

    if (phase === 'combat' && combat && !paused) {
      const steps = speed;
      const stepDt = rawDt;
      for (let i = 0; i < steps; i++) {
        if (!combat.done) {
          combat.step(stepDt);
          if (combat.events.length && layout) {
            vfx.ingest(combat.events, layout);
            combat.events.length = 0;
          }
        }
      }
      if (combat.done) {
        const res = combat.getResult();
        const log = S.resolveRound(run, res);
        combat = null;
        if (res.winner === 'player') {
          SFX.win();
          showBanner(`VICTORY! +${log.income.total}⚡${log.droppedItem ? ' + Relic!' : ''}`, 1800);
        } else {
          SFX.lose();
          showBanner(`DEFEAT (${log.hpDelta} HP) · +${log.income.total}⚡ + Free Roll`, 2000);
        }
        saveRun();
        if (run.over) {
          finishRun(false);
        } else {
          phase = 'prep';
          nextWave = S.generateEnemyWave(run.round);
          renderUI();
          if (run.pendingChoice) openPendingChoice();
        }
      }
    }

    if (layout && run && phase !== 'menu') {
      const units = phase === 'combat' && combat
        ? combat.units
        : [
            ...run.board.map(u => Object.assign({}, u, { team: 'player', alive: true })),
            ...(nextWave ? nextWave.units.map(u => Object.assign({}, u, { team: 'enemy', alive: true })) : [])
          ];
      A.renderArena(ctx, layout, {
        units,
        inCombat: phase === 'combat',
        isBoss: nextWave && nextWave.isBoss,
        selectedUid,
        showDrops: phase === 'prep' && (!!drag || !!selectedUid),
        hoverHex: drag && drag.moved ? hoverHex : null,
        draggingUid: drag && drag.moved ? drag.uid : null,
        dragGhost: drag && drag.moved ? { troopId: drag.troopId, star: drag.star, items: drag.items, x: drag.curX, y: drag.curY } : null
      });
      vfx.stepAndDraw(ctx, rawDt);
    }

    requestAnimationFrame(loop);
  }

  // Expose lightweight hooks for automated testing
  window.RFT_APP = {
    getState: () => ({ phase, speed, run, meta, combat, nextWave }),
    startNewRun,
    continueRun,
    renderUI,
    openTraitsModal,
    openMetaModal,
    openPauseModal,
    openHowModal,
    finishRun,
    openModal,
    closeModal,
    showMainMenu: renderMenu,
    syncMeta: () => { meta = loadMeta(); if (phase === 'menu' && $('tdApp').classList.contains('hidden')) renderMenu(); }
  };

  window.addEventListener('resize', resizeCanvas);

  // Register offline Service Worker
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  renderMenu();
  requestAnimationFrame(loop);
})();
