(function() {
  'use strict';

  const D = window.RFT_DATA;
  const S = window.RFT_SIM;
  const TD = window.RFT_TD_DATA;
  const TS = window.RFT_TD_SIM;
  const A = window.RFT_ART;
  const TA = window.RFT_TD_ART;
  const SFX = window.RFT_AUDIO;

  const KEY_TD_RUN = D.STORAGE_PREFIX + 'td_run';
  const KEY_META   = D.STORAGE_PREFIX + 'meta';

  const $ = id => document.getElementById(id);

  let tdRun = null;
  let tdPhase = 'idle'; // 'idle' | 'prep' | 'wave' | 'summary'
  let tdSpeed = 1;
  let tdPaused = false;
  let waveSim = null;
  let selectedSlot = -1;
  let dragSlot = -1;
  let dragMoved = false;
  let dragStart = { x: 0, y: 0 };
  let dragCur = { x: 0, y: 0 };
  let hoverSlot = -1;
  let tdBannerT = 0;
  let tdLayout = null;
  let unlockQueue = [];

  const vfx = new TA.TdVFX();
  window.RFT_FX = window.RFT_FX || (() => { try { return Object.assign({ shake: true, damageNumbers: true }, JSON.parse(localStorage.getItem('rft_fx') || '{}')); } catch (e) { return { shake: true, damageNumbers: true }; } })();
  function saveFx() { try { localStorage.setItem('rft_fx', JSON.stringify(window.RFT_FX)); } catch (e) {} }
  function fxOn(key) { return !(window.RFT_FX && window.RFT_FX[key] === false); }
  let tdShake = 0;
  const canvas = $('tdArena');
  const ctx = canvas.getContext('2d');

  function getMeta() {
    try {
      const raw = localStorage.getItem(KEY_META);
      const base = S.defaultMeta();
      const m = raw ? Object.assign(base, JSON.parse(raw), { upgrades: Object.assign(base.upgrades, JSON.parse(raw).upgrades || {}) }) : base;
      const hadV16 = !!(m && m.v16);
      const out = TS.ensureTdMeta(m);
      // Persist one-time migrations (e.g. v1.6 tutorial flag) so they are not recomputed later
      if (raw && !hadV16) { try { localStorage.setItem(KEY_META, JSON.stringify(out)); } catch (e) {} }
      return out;
    } catch (e) { return TS.ensureTdMeta(S.defaultMeta()); }
  }
  function saveMeta(m) {
    try { localStorage.setItem(KEY_META, JSON.stringify(m)); } catch (e) {}
    if (window.RFT_APP && window.RFT_APP.syncMeta) window.RFT_APP.syncMeta();
  }
  function loadTdRun() {
    try { const raw = localStorage.getItem(KEY_TD_RUN); return raw ? TS.migrateTdRun(JSON.parse(raw)) : null; } catch (e) { return null; }
  }
  function saveTdRun() {
    try {
      if (tdRun && !tdRun.over) localStorage.setItem(KEY_TD_RUN, JSON.stringify(tdRun));
      else localStorage.removeItem(KEY_TD_RUN);
    } catch (e) {}
  }

  // v1.4.1: persist the run when the page is hidden or closed, so resume returns to the exact wave
  const autoSave = () => { if (tdRun && !tdRun.over && tdPhase !== 'idle') saveTdRun(); };
  window.addEventListener('pagehide', autoSave);
  window.addEventListener('beforeunload', autoSave);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') autoSave(); });

  function showTdBanner(txt, ms, troopId, tier) {
    const b = $('tdBanner');
    if (troopId) {
      b.innerHTML = A.heroPortraitHTML(troopId, 30, { tier: tier || 1 }) + `<span>${txt}</span>`;
    } else {
      b.textContent = txt;
    }
    b.classList.remove('hidden');
    tdBannerT = (ms || 1800) / 1000;
  }

  function resizeTd() {
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(200, Math.floor(rect.width));
    const h = Math.max(200, Math.floor(rect.height));
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr; canvas.height = h * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    tdLayout = TA.computeTdLayout(w, h);
  }

  // Modal helpers (reuses the single shared modal shell in index.html!)
  function openModal(title, html, opts) {
    window.RFT_APP.openModal(title, html, opts);
  }
  function closeModal(force) {
    window.RFT_APP.closeModal(force);
    if (tdPaused && tdPhase === 'wave') tdPaused = false;
  }

  function checkAndCelebrateUnlocks() {
    const m = getMeta();
    const newly = TS.checkUnlocks(m, tdRun);
    if (newly.length) {
      saveMeta(m);
      for (const tid of newly) unlockQueue.push(tid);
      if (tdPhase !== 'summary' && (!tdRun || !tdRun.pendingChoice)) showNextUnlock();
    }
  }

  function showNextUnlock() {
    if (!unlockQueue.length) return;
    const tid = unlockQueue.shift();
    const tr = D.TROOP_MAP[tid];
    const spec = TD.TD_SPECS[tid];
    SFX.merge3();
    const html = `
      ${A.heroShowcaseHTML(tid, { tier: 3 })}
      <div class="card-row active" style="text-align:center">
        <b style="font-size:18px;color:var(--gold)">🎉 NEW HERO UNLOCKED!</b>
      </div>
      <div class="card-row">
        <b>Signature Defense Kit</b>
        <span style="color:var(--muted)">${spec.kitDesc}</span>
      </div>
      <button id="unOk" class="primary">Awesome!</button>
    `;
    openModal('Hero Unlocked!', html);
    $('unOk').onclick = () => {
      closeModal(true);
      if (unlockQueue.length) showNextUnlock();
      else if (tdRun && tdRun.pendingChoice) openTdChoiceModal();
    };
  }

  // ---- Start / Continue Forge Defense ----
  let pendingLoadout = null;
  function startTdRun(customLoadout, levelId) {
    SFX.tap();
    const m = getMeta();
    closeModal(true);
    tdRun = TS.createTdRun(m, customLoadout || m.loadout, null, { levelId: levelId || null });
    saveTdRun();
    enterTd();
    startTutorialIfNeeded();
    renderTdUI();
  }

  function continueTdRun() {
    SFX.tap();
    const saved = loadTdRun();
    if (!saved || saved.over) return openLevelSelect();
    tdRun = TS.migrateTdRun(saved);
    // Repair older or partial saves so the HUD never reads missing fields
    if (typeof tdRun.summonOddsLv !== 'number' || !TD.SUMMON_ODDS[tdRun.summonOddsLv]) tdRun.summonOddsLv = 1;
    if (!Array.isArray(tdRun.slots) || tdRun.slots.length !== 18) tdRun.slots = new Array(18).fill(null);
    if (!tdRun.powerUps || typeof tdRun.powerUps !== 'object') tdRun.powerUps = {};
    if (!Array.isArray(tdRun.powerUpOffer)) tdRun.powerUpOffer = [];
    if (!Array.isArray(tdRun.loadout) || !tdRun.loadout.length) tdRun.loadout = TD.STARTER_IDS.slice(0, 5);
    if (!Array.isArray(tdRun.augments)) tdRun.augments = [];
    if (typeof tdRun.sparks !== 'number') tdRun.sparks = 0;
    enterTd();
  }

  function enterTd() {
    $('menuScreen').classList.add('hidden');
    $('app').classList.add('hidden');
    $('tdApp').classList.remove('hidden');
    tdPhase = 'prep';
    waveSim = null;
    selectedSlot = -1;
    SFX.music && SFX.music('level');
    resizeTd();
    renderTdUI();
    if (tdRun.pendingChoice) openTdChoiceModal();
    startTutorialIfNeeded();
    renderTdUI();
  }

  function exitToMenu() {
    tdPaused = false;
    saveTdRun();
    $('tdApp').classList.add('hidden');
    tdPhase = 'idle';
    SFX.music && SFX.music('menu');
    window.RFT_APP.showMainMenu();
  }


  // ---- v1.6 progressive disclosure ----
  function featureOn(name) {
    const m = getMeta();
    const cleared = m.levelsCleared || 0;
    if (name === 'upgrades') return cleared >= 2 || !!(tdRun && tdRun.heroUpgrades && Object.values(tdRun.heroUpgrades).some(v => v > 0));
    if (name === 'speed') return true;
    return true;
  }

  function renderHeroUps() {
    const box = $('tdHeroUps');
    if (!box || !tdRun) return;
    const show = featureOn('upgrades');
    box.classList.toggle('hidden', !show);
    if (!show) { box.innerHTML = ''; return; }
    box.innerHTML = tdRun.loadout.map(id => {
      const lv = TS.heroUpgradeLevel(tdRun, id);
      const maxed = lv >= TS.HERO_UPGRADE.max;
      const cost = TS.getHeroUpgradeCost(tdRun, id);
      const afford = !maxed && tdRun.sparks >= cost;
      const nm = D.TROOP_MAP[id].name.split(' ').slice(-1)[0];
      return `<button class="hero-up${afford ? ' afford' : ''}" data-hu="${id}" ${maxed ? 'disabled' : ''} aria-label="Upgrade ${D.TROOP_MAP[id].name}">
        <span class="hu-lv">${lv > 0 ? '+' + lv : ''}</span>
        <span class="hu-port">${A.heroPortraitHTML(id, 38, { tier: 1 })}</span>
        <span class="hu-name">${nm}</span>
        <span class="hu-cost">${maxed ? 'MAX' : '⬆ ' + cost + '⚡'}</span>
      </button>`;
    }).join('');
  }

  // ---- v1.6 first-time tutorial (4 steps) ----
  let tutStep = 0; // 0 = off
  const TUT = {
    1: 'Tap <b>Summon</b> to call a hero.',
    2: 'Tap <b>Summon</b> again to get another hero.',
    3: 'Drag a hero onto the <b>same hero</b> with the same color to merge them!',
    4: 'Tap <b>START</b> to begin the wave. Later waves start by themselves.'
  };
  function startTutorialIfNeeded() {
    const m = getMeta();
    if (m.tutorialDone || !tdRun || tdRun.levelId !== 1) { tutStep = 0; return; }
    tutStep = tdRun.merges > 0 ? 4 : (tdRun.summons >= 2 ? 3 : (tdRun.summons >= 1 ? 2 : 1));
    tdRun.tutorialPair = tdRun.summons < 2;
  }
  function tutAdvance(ev) {
    if (!tutStep) return;
    if (ev === 'summon') {
      if (tutStep === 1) tutStep = 2;
      else if (tutStep === 2) tutStep = 3;
    } else if (ev === 'merge' && tutStep <= 3) tutStep = 4;
    else if (ev === 'wave' && tutStep === 4) finishTutorial();
    renderTutorial();
  }
  function finishTutorial() {
    tutStep = 0;
    const m = getMeta();
    m.tutorialDone = true;
    saveMeta(m);
    if (tdRun) tdRun.tutorialPair = false;
    renderTutorial();
  }
  function renderTutorial() {
    const el = $('tdTutorial');
    if (!el) return;
    ['tdBtnSummon', 'tdBtnWave'].forEach(id => $(id).classList.remove('tut-pulse'));
    if (!tutStep || !tdRun) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    el.innerHTML = `<span class="tut-step">${tutStep}/4</span><span class="tut-text">${TUT[tutStep]}</span><button class="tut-skip" id="tutSkip">Skip</button>`;
    $('tutSkip').onclick = () => { SFX.tap(); finishTutorial(); };
    if (tutStep <= 2) $('tdBtnSummon').classList.add('tut-pulse');
    if (tutStep === 4 && tdPhase === 'prep') $('tdBtnWave').classList.add('tut-pulse');
  }

  // ---- Render TD UI ----
  function renderTdUI() {
    if (!tdRun) return;
    const isBoss = (tdRun.wave % 10 === 0);
    const wEl = $('tdHudWave');
    if (tdRun.levelId && tdRun.levelId !== 'endless') {
      wEl.textContent = `L${tdRun.levelId} · ${tdRun.wave}/${tdRun.levelWaves}`;
    } else {
      wEl.textContent = (tdRun.levelId === 'endless' || tdRun.endless ? '♾️ ' : '') + (isBoss ? '👑 W' : 'W') + tdRun.wave;
    }
    wEl.className = 'hud-pill' + (isBoss ? ' boss' : '');
    $('tdHudHp').textContent = '❤️ ' + tdRun.hp;
    $('tdHudSparks').textContent = '⚡ ' + tdRun.sparks;
    $('tdBtnSpeed').textContent = tdSpeed + '×';
    $('tdBtnSpeed').style.display = featureOn('speed') ? '' : 'none';

    const wavePreview = TS.generateRunWave(tdRun);
    $('tdWaveTag').textContent = (isBoss ? '👑 ' : '') + wavePreview.name;

    // v1.6: team bonuses stay under the hood; no trait strip on the board.
    $('tdWaveTag').textContent = (isBoss ? '👑 ' : '') + wavePreview.name;

    // Bottom Controls
    const sCost = TS.getSummonCost(tdRun);
    const openCount = tdRun.slots.filter(x => !x).length;
    const sBtn = $('tdBtnSummon');
    sBtn.innerHTML = `<span>Summon</span><span style="color:var(--gold)">${sCost}⚡</span>`;
    sBtn.disabled = openCount === 0 || tdRun.sparks < sCost;

    renderHeroUps();

    const wBtn = $('tdBtnWave');
    if (tdPhase === 'wave') {
      wBtn.textContent = tdRun.autoWave ? '🔄 Auto' : '▶ Next';
      wBtn.className = tdRun.autoWave ? 'green' : '';
      wBtn.title = tdRun.autoWave ? 'Auto: next wave starts by itself. Tap to turn off.' : 'Tap to turn Auto back on.';
    } else {
      wBtn.textContent = isBoss ? '👑 BOSS' : '▶ START';
      wBtn.className = 'primary';
    }
    renderTutorial();

    renderTdSelBar();
  }

  function renderTdSelBar() {
    const bar = $('tdSelBar');
    if (selectedSlot < 0 || !tdRun || !tdRun.slots[selectedSlot]) {
      bar.classList.add('hidden');
      return;
    }
    const h = tdRun.slots[selectedSlot];
    const tr = D.TROOP_MAP[h.troopId];
    const td = TD.TD_TIERS[h.tier];
    const puN = (tdRun.powerUps[h.troopId] || []).length;
    $('tdSelName').innerHTML = A.heroPortraitHTML(h.troopId, 30, { tier: h.tier }) + `<span><b style="color:${td.color}">${td.short}</b> ${TD.heroRole(h.troopId).icon} ${tr.name}${puN ? ' (+' + puN + '⚡)' : ''}</span>`;
    $('tdBtnSelSell').textContent = `Sell +${Math.round(6 * Math.pow(h.tier, 1.75))}⚡`;
    const role = TD.heroRole(h.troopId);
    const st = TS.computeHeroStats(tdRun, selectedSlot);
    let mp = $('tdMergePreview');
    if (!mp) {
      mp = document.createElement('div');
      mp.id = 'tdMergePreview';
      bar.appendChild(mp);
    }
    const matches = [];
    tdRun.slots.forEach((o, i) => { if (o && i !== selectedSlot && o.troopId === h.troopId && o.tier === h.tier && h.tier < TD.MAX_TIER) matches.push(i); });
    const squadTxt = st.squadCopies > 1 ? ` · 👥 Squad ×${st.squadCopies} (+${Math.round(st.squadBonus * 100)}%)` : '';
    let html = `<div class="mp-role">${role.icon} ${role.name} · 📏 ${role.range} range${squadTxt}${st.rallyBonus ? ` · 🚩 Rally (+${Math.round(st.rallyBonus * 100)}%)` : ''}</div>`;
    if (matches.length) {
      const pv = TS.previewMerge(tdRun, selectedSlot, matches[0]);
      if (pv) {
        const nt = TD.TD_TIERS[pv.newTier];
        html += `<div class="mp-title">🔀 Merge available → <b style="color:${nt.color}">${nt.name}</b> <span class="mp-hint">(drag onto a glowing match)</span></div>
          <div class="mp-power">Board power <b>${pv.before}</b> ➜ <b>${pv.after}</b> <span class="${pv.changePct >= 0 ? 'up' : 'down'}">(${pv.changePct >= 0 ? '+' : ''}${pv.changePct}%)</span></div>
          <div class="mp-gl"><span class="up">Gain:</span> ${pv.gains.join(', ')}</div>
          <div class="mp-gl"><span class="down">Lose:</span> ${pv.losses.join(', ')}</div>`;
      }
    } else if (h.tier >= TD.MAX_TIER) {
      html += `<div class="mp-title">🌟 Max tier reached</div>`;
    } else {
      html += `<div class="mp-title mp-hint">Keep copies for coverage & Squad bonus, or summon a matching ${TD.TD_TIERS[h.tier].short} to merge.</div>`;
    }
    mp.innerHTML = html;
    bar.classList.remove('hidden');
  }

  // ---- Modals: Hero Power-Ups, Hero Info, Roster & Loadout, Choices, Pause, Summary ----
  function openPowerUpShopModal() {
    if (!tdRun) return;
    if (!tdRun.powerUpOffer || tdRun.powerUpOffer.every(o => o.bought)) TS.rollPowerUpOffer(tdRun, false);
    const rc = TS.getRerollOfferCost(tdRun);
    const cards = tdRun.powerUpOffer.map((o, idx) => {
      const tr = D.TROOP_MAP[o.troopId];
      const cost = TS.getPowerUpCost(tdRun, o.troopId);
      const owned = (tdRun.powerUps[o.troopId] || []).length;
      const canAfford = tdRun.sparks >= cost && !o.bought;
      return `<button class="choice-btn" data-pubuy="${idx}" ${canAfford ? '' : 'disabled'}>
        <div class="hero-row" style="width:100%">
          ${A.heroPortraitHTML(o.troopId, 46, { tier: 2 })}
          <div class="hero-row-info">
            <div class="row-top" style="width:100%"><b>${o.icon} ${o.name} · ${TD.heroRole(o.troopId).icon} ${tr.name}</b><span style="color:var(--gold);font-weight:900">${o.bought ? 'BOUGHT' : cost + '⚡'}</span></div>
            <span>${o.desc} (Owned: ${owned})</span>
            <span class="role-line"><span class="role-pill">${TD.heroRole(o.troopId).icon} ${TD.heroRole(o.troopId).name}</span><span class="range-pill">📏 ${TD.heroRole(o.troopId).range} range</span></span>
            <span style="font-size:11px;color:var(--muted)">${TD.heroRole(o.troopId).desc}</span>
          </div>
        </div>
      </button>`;
    }).join('');
    const html = `
      <div class="row-top" style="font-size:12px;color:var(--cyan)">
        <span>Your Sparks: <b>${tdRun.sparks}⚡</b></span>
        <button id="puReroll" ${tdRun.sparks < rc ? 'disabled' : ''}>🔄 Reroll (${rc}⚡)</button>
      </div>
      ${cards}
    `;
    openModal('⚡ Hero Power-Ups', html);
    $('modalBody').querySelectorAll('[data-pubuy]').forEach(btn => {
      btn.onclick = () => {
        const idx = parseInt(btn.dataset.pubuy, 10);
        const res = TS.buyPowerUp(tdRun, idx);
        if (res.ok) {
          SFX.levelUp();
          saveTdRun();
          renderTdUI();
          checkAndCelebrateUnlocks();
          if (!unlockQueue.length) openPowerUpShopModal();
        }
      };
    });
    const rr = $('puReroll');
    if (rr) rr.onclick = () => {
      if (TS.rollPowerUpOffer(tdRun, true)) {
        SFX.roll(); saveTdRun(); renderTdUI(); openPowerUpShopModal();
      }
    };
  }

  function openTdHeroInfoModal(slotIdx) {
    const h = tdRun && tdRun.slots[slotIdx];
    if (!h) return;
    const tr = D.TROOP_MAP[h.troopId];
    const spec = TD.TD_SPECS[h.troopId];
    const td = TD.TD_TIERS[h.tier];
    const nextTd = TD.TD_TIERS[h.tier + 1];
    const st = TS.computeHeroStats(tdRun, slotIdx);
    const pus = tdRun.powerUps[h.troopId] || [];
    const puHtml = pus.length
      ? pus.map(p => `<span class="tpill hit">${p.icon} ${p.name}</span>`).join('')
      : '<span style="color:var(--muted);font-size:12px">Tap this hero\'s picture at the bottom to upgrade it.</span>';
    const tierBar = [1, 2, 3, 4, 5, 6, 7].map(t => {
      const def = TD.TD_TIERS[t];
      return `<span class="tpill" style="border-color:${def.color};color:${def.color};${h.tier === t ? 'background:' + def.bg + ';font-weight:900' : 'opacity:.6'}">${def.short} ×${def.dmgMult}</span>`;
    }).join('');

    const html = `
      ${A.heroShowcaseHTML(h.troopId, { tier: h.tier })}
      <div class="card-row" style="border-color:${td.color};background:${td.bg}">
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;font-size:12px">
          <div>⚔️ DMG: <b>${st.dmg}</b></div>
          <div>⚡ ASPD: <b>${st.aspd.toFixed(2)}</b></div>
          <div>🎯 RNG: <b>${st.range.toFixed(1)}</b></div>
          <div>💥 CRIT: <b>${Math.round(st.crit * 100)}%</b></div>
          ${st.nbAtk > 0 ? `<div>✨ Aura: <b>+${Math.round(st.nbAtk*100)}%</b></div>` : ''}
          ${nextTd ? `<div>Next: <b style="color:${nextTd.color}">${nextTd.short}</b></div>` : '<div><b style="color:#ff4d6d">MAX TIER</b></div>'}
        </div>
      </div>
      <div class="card-row">
        <b>Defense Kit</b>
        <div class="role-line"><span class="role-pill">${TD.heroRole(h.troopId).icon} ${TD.heroRole(h.troopId).name}</span><span class="range-pill">📏 ${TD.heroRole(h.troopId).range} range</span>${st.squadCopies > 1 ? `<span class="role-pill">👥 Squad ×${st.squadCopies} (+${Math.round(st.squadBonus * 100)}%)</span>` : ''}</div>
        <span style="color:var(--muted);font-size:12px">${TD.heroRole(h.troopId).desc}</span>
      </div>
      <div class="card-row">
        <b>Rarity Merge Chain (2 matching → next)</b>
        <div class="tier-pills">${tierBar}</div>
      </div>
      <div class="card-row">
        <b>⬆ Upgrades for ${tr.name}: Lv${TS.heroUpgradeLevel(tdRun, h.troopId)}</b>
        <span style="color:var(--muted);font-size:12px">Each upgrade level gives all ${tr.name}s +${Math.round(TS.HERO_UPGRADE.dmg * 100)}% damage and +${Math.round(TS.HERO_UPGRADE.aspd * 100)}% attack speed.</span>
        ${pus.length ? `<b>Older Power-Ups (${pus.length})</b>` : ''}
        <div class="tier-pills">${puHtml}</div>
      </div>
    `;
    openModal(tr.name, html);
  }

  function openTdChoiceModal() {
    if (!tdRun || !tdRun.pendingChoice) return;
    const ch = tdRun.pendingChoice;
    const heroBanner = ch.troopId
      ? `<div class="card-row active" style="flex-direction:row;align-items:center;gap:10px;border-color:#ff4d6d;background:rgba(84,12,30,0.45)">${A.heroPortraitHTML(ch.troopId, 60, { tier: ch.kind === 'red_reward' ? 4 : 3 })}<div style="font-size:13px;color:#fef08a;font-weight:700">${ch.subtitle}</div></div>`
      : `<div style="color:var(--muted);font-size:13px">${ch.subtitle}</div>`;
    const html = heroBanner +
      ch.options.map((o, i) => `
        <button class="choice-btn" data-tdch="${i}">
          <b>${o.icon} ${o.name}</b>
          <span>${o.desc}</span>
        </button>
      `).join('');
    openModal(ch.title, html, { locked: true });
    $('modalBody').querySelectorAll('[data-tdch]').forEach(btn => {
      btn.onclick = () => {
        const idx = parseInt(btn.dataset.tdch, 10);
        const res = TS.applyTdChoice(tdRun, idx);
        SFX.levelUp();
        closeModal(true);
        if (res.finish) finishTdRun(true);
        else {
          saveTdRun();
          renderTdUI();
          if (unlockQueue.length) showNextUnlock();
        }
      };
    });
  }

  function openHeroShowcaseModal(troopId, opts) {
    const tr = D.TROOP_MAP[troopId];
    if (!tr) return;
    const o = opts || {};
    const spec = TD.TD_SPECS[troopId];
    const m = getMeta();
    const prog = TS.getUnlockProgress(troopId, m);
    const tierBar = [1, 2, 3, 4, 5, 6, 7].map(t => {
      const def = TD.TD_TIERS[t];
      return `<span class="tpill" style="border-color:${def.color};color:${def.color};background:${def.bg};font-weight:800">${def.short} ×${def.dmgMult}</span>`;
    }).join('');
    const html = `
      ${A.heroShowcaseHTML(troopId, { tier: o.tier || (prog.unlocked ? 3 : 1) })}
      <div class="card-row">
        <b>Role</b>
        <div class="role-line"><span class="role-pill">${TD.heroRole(troopId).icon} ${TD.heroRole(troopId).name}</span><span class="range-pill">📏 ${TD.heroRole(troopId).range} range</span></div>
        <span style="color:var(--muted);font-size:12px">${TD.heroRole(troopId).desc}</span>
      </div>
      <div class="card-row">
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;font-size:12px">
          <div>⚔️ Base DMG: <b>${spec.dmg}</b></div>
          <div>⚡ ASPD: <b>${spec.aspd.toFixed(2)}</b></div>
          <div>🎯 Range: <b>${spec.range.toFixed(1)}</b></div>
        </div>
      </div>
      <div class="card-row">
        <b>Rarity Merge Scaling</b>
        <div class="tier-pills">${tierBar}</div>
      </div>
      ${!prog.unlocked ? `<div class="card-row"><b>Unlock Condition</b><span style="color:var(--gold);font-size:12px">🔒 ${prog.text}</span></div>` : ''}
      ${o.returnToRoster ? '<button id="scBackRoster" class="blue">← Back to Roster</button>' : ''}
    `;
    openModal(tr.name, html);
    const bk = $('scBackRoster');
    if (bk) bk.onclick = () => { SFX.tap(); openRosterLoadoutModal(o.launchAfter); };
  }


  // ---- v1.4 Level Select ----
  function starsFor(run) {
    if (!run.levelCleared) return 0;
    let st = 1;
    if (!(run.coreDamage > 0)) st++;
    const lvl = TD.LEVEL_MAP[run.levelId];
    if (lvl && (run.levelTime || 0) <= lvl.waves * 32) st++;
    return st;
  }
  function starStr(n) { return '★'.repeat(n) + '☆'.repeat(3 - n); }

  function openLevelSelect() {
    const m = getMeta();
    let html = `<div class="lvl-tip">Pick a level. Beat it to unlock the next one. Replay any level for more 💎.</div>`;
    if (m.refundedHp) html += `<div class="card-row active"><b>💎 Refund: +${m.refundedHp} shards</b><span style="font-size:12px">Castle Health upgrades were removed, so we gave your shards back.</span></div>`;
    for (const z of TD.ZONES) {
      html += `<div class="zone-hd" style="color:${z.color}">${z.icon} ${z.name}</div><div class="lvl-grid">`;
      for (const l of TD.LEVELS.filter(x => x.zone === z.id)) {
        const unlocked = TS.isLevelUnlocked(m, l.id);
        const stars = m.levelStars[l.id] || 0;
        const clearPay = TS.calcTdShards({ levelId: l.id, levelCleared: true, wave: l.waves + 1, redCount: 0 }, { upgrades: {} });
        html += `<button class="lvl-card${unlocked ? '' : ' locked'}" data-lvl="${l.id}" ${unlocked ? '' : 'disabled'} style="border-color:${unlocked ? z.color : 'rgba(148,163,184,.3)'}">
          <span class="lvl-num">${unlocked ? l.id : '🔒'}</span>
          <span class="lvl-name">${l.name}</span>
          <span class="lvl-meta">${l.waves} waves · 👑 boss</span>
          <span class="lvl-meta">${l.difficulty}</span>
          <span class="lvl-pay">💎 ${clearPay}</span>
          <span class="lvl-stars">${unlocked ? starStr(stars) : ''}</span>
        </button>`;
      }
      html += `</div>`;
    }
    const endless = TS.isEndlessUnlocked(m);
    html += `<button id="lvlEndless" class="menu-btn ${endless ? 'blue' : ''}" ${endless ? '' : 'disabled'}>${endless ? '♾️ Endless Mode' : `🔒 Endless Mode (beat Level ${TD.ENDLESS_UNLOCK_LEVEL})`}</button>`;
    openModal('🗺️ Choose a Level', html);
    $('modalBody').querySelectorAll('[data-lvl]').forEach(b => {
      b.onclick = () => { startTdRun(pendingLoadout || m.loadout, parseInt(b.dataset.lvl, 10)); };
    });
    const eb = $('lvlEndless');
    if (eb) eb.onclick = () => { if (endless) startTdRun(pendingLoadout || m.loadout, 'endless'); };
  }

  function openRosterLoadoutModal(launchAfter) {
    const m = getMeta();
    const sel = new Set(m.loadout);
    const renderBody = () => {
      const topBar = `<div class="card-row active">
        <div class="row-top"><b>Summon Loadout (${sel.size}/5)</b><span style="color:var(--gold)">${m.shards} 💎</span></div>
        <span style="font-size:12px;color:var(--muted)">12 heroes, each with one job. Pick 5 for your summon pool. Tap a hero to see details.</span>
        ${launchAfter ? `<button id="rlStart" class="primary" ${sel.size !== 5 ? 'disabled' : ''}>🗺️ Choose a Level (${sel.size}/5)</button>` : ''}
      </div>`;

      const list = '<div class="roster-grid">' + D.TROOPS.map(tr => {
        const role = TD.heroRole(tr.id);
        const prog = TS.getUnlockProgress(tr.id, m);
        const inPool = sel.has(tr.id);
        let rightBtn = '';
        if (prog.unlocked) {
          rightBtn = `<button data-rltog="${tr.id}" class="${inPool ? 'green' : ''}">${inPool ? '✓ In Pool' : 'Add'}</button>`;
        } else {
          rightBtn = `<span class="tpill">🔒 ${prog.text}</span>`;
        }
        return `<div class="roster-card${inPool ? ' active' : ''}${prog.unlocked ? '' : ' locked'}">
          <span class="roster-tap" data-rlshow="${tr.id}">${A.heroPortraitHTML(tr.id, 64, { tier: inPool ? 3 : 1, locked: !prog.unlocked })}</span>
          <b class="roster-tap roster-name" data-rlshow="${tr.id}">${tr.name}</b>
          <span class="role-pill">${role.icon} ${role.name}</span>
          <span class="roster-job">${role.desc}</span>
          <span class="range-pill range-${role.range.toLowerCase()}">📏 ${role.range}</span>
          ${rightBtn}
        </div>`;
      }).join('') + '</div>';

      openModal('👥 Hero Roster & Loadout', topBar + list);
      $('modalBody').querySelectorAll('[data-rlshow]').forEach(el => {
        el.onclick = () => { SFX.tap(); openHeroShowcaseModal(el.dataset.rlshow, { returnToRoster: true, launchAfter }); };
      });
      $('modalBody').querySelectorAll('[data-rltog]').forEach(btn => {
        btn.onclick = () => {
          const id = btn.dataset.rltog;
          if (sel.has(id)) { sel.delete(id); }
          else if (sel.size < 5) { sel.add(id); }
          else { return; }
          if (sel.size === 5) { m.loadout = [...sel]; saveMeta(m); }
          SFX.tap();
          renderBody();
        };
      });
      $('modalBody').querySelectorAll('[data-rlbuy]').forEach(btn => {
        btn.onclick = () => {
          const id = btn.dataset.rlbuy;
          const cost = TD.HERO_UNLOCKS[id].target;
          if (m.shards >= cost && !m.unlocked.includes(id)) {
            m.shards -= cost;
            m.unlocked.push(id);
            saveMeta(m);
            SFX.merge3();
            unlockQueue.push(id);
            renderBody();
          }
        };
      });
      const stBtn = $('rlStart');
      if (stBtn) stBtn.onclick = () => {
        if (sel.size === 5) {
          m.loadout = [...sel];
          saveMeta(m);
          closeModal(true);
          pendingLoadout = m.loadout;
          closeModal(true);
          openLevelSelect();
        }
      };
    };
    renderBody();
  }

  function openTdPauseModal() {
    if (tdPhase === 'wave') tdPaused = true;
    const augs = (tdRun && tdRun.augments.length)
      ? tdRun.augments.map(id => { const a = TD.TD_AUGMENT_MAP[id]; return `<span class="tpill hit">${a.icon} ${a.name}</span>`; }).join('')
      : '<span style="color:var(--muted);font-size:12px">None yet (first at Wave 4)</span>';
    const html = `
      <div class="card-row"><b>Active Run Augments</b><div class="tier-pills">${augs}</div></div>
      <button id="tdPResume" class="primary">▶ Resume</button>
      <button id="tdPSound">${SFX.isEnabled() ? '🔊 Sound: ON' : '🔇 Sound: OFF'}</button>
      <div class="settings-row"><b>⚙️ Settings</b>
        <button id="tdPShake">${fxOn('shake') ? '📳 Screen Shake: ON' : '📳 Screen Shake: OFF'}</button>
        <button id="tdPDmg">${fxOn('damageNumbers') ? '🔢 Damage Numbers: ON' : '🔢 Damage Numbers: OFF'}</button>
      </div>
      <button id="tdPTraits" class="blue">🧩 Team Bonuses</button>
      <button id="tdPHow">❓ How to Play</button>
      <button id="tdPSaveMenu">💾 Save &amp; Main Menu</button>
      <button id="tdPAbandon" class="danger">🏳️ End Run Now</button>
    `;
    openModal('Paused · Forge Defense', html);
    $('tdPResume').onclick = () => { SFX.tap(); closeModal(); };
    $('tdPSound').onclick = () => {
      const m = getMeta(); m.sound = !SFX.isEnabled(); SFX.setEnabled(m.sound); saveMeta(m);
      $('tdPSound').textContent = SFX.isEnabled() ? '🔊 Sound: ON' : '🔇 Sound: OFF';
    };
    $('tdPShake').onclick = () => { SFX.tap(); window.RFT_FX.shake = !fxOn('shake'); saveFx(); $('tdPShake').textContent = fxOn('shake') ? '📳 Screen Shake: ON' : '📳 Screen Shake: OFF'; };
    $('tdPDmg').onclick = () => { SFX.tap(); window.RFT_FX.damageNumbers = !fxOn('damageNumbers'); saveFx(); if (!window.RFT_FX.damageNumbers) vfx.items = vfx.items.filter(v => v.kind !== 'dmg'); $('tdPDmg').textContent = fxOn('damageNumbers') ? '🔢 Damage Numbers: ON' : '🔢 Damage Numbers: OFF'; };
    $('tdPTraits').onclick = () => { SFX.tap(); openTdTraitsModal(); };
    $('tdPHow').onclick = () => { SFX.tap(); window.RFT_APP.openHowModal(); };
    $('tdPSaveMenu').onclick = () => { SFX.tap(); closeModal(true); exitToMenu(); };
    $('tdPAbandon').onclick = () => { SFX.tap(); tdPaused = false; closeModal(true); finishTdRun(false); };
  }

  function openTdTraitsModal(highlightId) {
    const tr = tdRun ? S.computeTraits(tdRun.slots.filter(Boolean), []) : { counts: {}, active: {} };
    const html = '<div class="card-row active"><b>Team Bonuses</b><span>Put different heroes from the same team on your board to unlock a bonus.</span></div>' + Object.values(D.TRAITS).map(def => {
      const cnt = tr.counts[def.id] || 0;
      const act = tr.active[def.id];
      const pills = def.tiers.map(ti => `<span class="tpill${act && act.need === ti.need ? ' hit' : ''}">${ti.need}: ${ti.label}</span>`).join('');
      const names = def.members.map(id => D.TROOP_MAP[id].name).join(', ');
      return `<div class="card-row${highlightId === def.id || act ? ' active' : ''}">
        <div class="row-top"><b>${def.icon} ${def.name}</b><span style="color:var(--cyan);font-weight:800">${cnt} on board</span></div>
        <div style="color:var(--muted);font-size:12px">${def.desc}</div>
        <div style="font-size:12px">${names}</div>
        <div class="tier-pills">${pills}</div>
      </div>`;
    }).join('') + '<div class="card-row"><b>👥 Squad bonus</b><span>Each extra copy of the same hero gives that hero +12% damage (up to +48%).</span></div><div class="card-row"><b>🚩 Rally</b><span>9 or more heroes, with at least one Gold or higher: all heroes deal +15% damage.</span></div>';
    openModal('Team Bonuses', html);
  }

  function celebrateLevelClear(done) {
    const wrap = canvas.parentElement;
    let el = document.getElementById('tdClearFx');
    if (!el) { el = document.createElement('div'); el.id = 'tdClearFx'; wrap.appendChild(el); }
    const stars = starsFor(tdRun);
    el.className = 'clear-fx';
    el.innerHTML = `<b>🏆 LEVEL CLEAR!</b><div class="clear-stars">${[1, 2, 3].map(i => `<span class="${i <= stars ? 'on' : 'off'}" style="animation-delay:${0.35 + i * 0.38}s">★</span>`).join('')}</div>`;
    if (tdLayout) vfx.spawnConfetti(tdLayout, 90);
    SFX.fanfare && SFX.fanfare();
    for (let i = 0; i < stars; i++) setTimeout(() => SFX.star && SFX.star(i), 450 + i * 380);
    const boss = document.getElementById('tdBossMoment');
    if (boss) boss.className = 'boss-moment hidden';
    if (vfx.items) vfx.items = vfx.items.filter(v => v.kind === 'confetti');
    const cols = ['#fbbf24', '#f472b6', '#5eead4', '#a78bfa', '#f87171', '#fef08a', '#38bdf8'];
    let conf = '';
    for (let k = 0; k < 48; k++) {
      conf += `<i class="confetti-piece" style="left:${(k * 37) % 100}%;background:${cols[k % cols.length]};animation-delay:${(k % 9) * 0.06}s;animation-duration:${1.3 + (k % 7) * 0.13}s"></i>`;
    }
    el.insertAdjacentHTML('beforeend', conf);
    setTimeout(() => { el.className = 'clear-fx hidden'; done(); }, 2300);
  }

  function finishTdRun(wonCampaign) {
    tdPhase = 'summary';
    tdRun.over = true;
    const m = getMeta();
    const isLevel = tdRun.levelId && tdRun.levelId !== 'endless';
    const cleared = isLevel ? !!tdRun.levelCleared : !!wonCampaign;
    const earned = TS.calcTdShards(tdRun, m);
    m.shards += earned;
    m.tdRuns = (m.tdRuns || 0) + 1;
    let stars = 0;
    let unlockedNext = 0;
    if (isLevel) {
      const wavesDone = cleared ? tdRun.levelWaves : Math.max(0, tdRun.wave - 1);
      m.levelBest[tdRun.levelId] = Math.max(m.levelBest[tdRun.levelId] || 0, wavesDone);
      if (cleared) {
        stars = starsFor(tdRun);
        m.levelStars[tdRun.levelId] = Math.max(m.levelStars[tdRun.levelId] || 0, stars);
        if (tdRun.levelId > (m.levelsCleared || 0)) {
          m.levelsCleared = tdRun.levelId;
          if (tdRun.levelId < TD.LEVELS.length) unlockedNext = tdRun.levelId + 1;
        }
      }
    } else if (tdRun.wave > m.tdBestWave) {
      m.tdBestWave = tdRun.wave;
    }
    const newly = TS.checkUnlocks(m, tdRun);
    saveMeta(m);
    saveTdRun();

    const lvl = isLevel ? TD.LEVEL_MAP[tdRun.levelId] : null;
    const wavesDone = isLevel ? (cleared ? lvl.waves : Math.max(0, tdRun.wave - 1)) : tdRun.wave;
    const headline = isLevel
      ? (cleared ? `You beat Level ${lvl.id}: ${lvl.name}!` : `You made it to wave ${tdRun.wave} of ${lvl.waves}.`)
      : `You reached wave ${tdRun.wave}!`;
    const why = isLevel
      ? (cleared ? `You cleared all ${lvl.waves} waves and beat the boss.` : `You cleared ${wavesDone} wave${wavesDone === 1 ? '' : 's'}, so you still earn some shards.`)
      : `You survived ${tdRun.wave} waves.`;
    const starLine = isLevel && cleared
      ? `<div class="sum-stars">${[1, 2, 3].map(i => `<span style="color:${i <= stars ? '#fbbf24' : '#475569'}">★</span>`).join('')}</div><div style="font-size:12px;color:var(--muted)">★ beat the level · ★ no castle damage · ★ fast clear</div>`
      : '';
    const unlockNote = newly.length
      ? `<div class="card-row active"><b>🎉 New hero${newly.length > 1 ? 'es' : ''}: ${newly.map(id => D.TROOP_MAP[id].name).join(', ')}!</b></div>` : '';
    const nextNote = unlockedNext ? `<div class="card-row active"><b>🗺️ Level ${unlockedNext} unlocked!</b></div>` : '';
    const endlessNote = isLevel && cleared && tdRun.levelId === TD.ENDLESS_UNLOCK_LEVEL ? `<div class="card-row active"><b>♾️ Endless Mode unlocked!</b></div>` : '';
    const html = `
      <div class="card-row active" style="text-align:center;align-items:center">
        <b style="font-size:20px;color:${cleared ? 'var(--gold)' : 'var(--cyan)'}">${cleared ? '🏆 Victory!' : '🛡️ Good try!'}</b>
        <span style="font-size:16px;font-weight:800">${headline}</span>
        ${starLine}
        <span style="font-size:22px;font-weight:900;color:var(--gold)">+${earned} 💎</span>
        <span style="font-size:13px;color:var(--muted)">${why} Spend shards on Upgrades to get stronger!</span>
      </div>
      ${nextNote}${endlessNote}${unlockNote}
      <div class="card-row">
        <div class="row-top"><span>Enemies beaten</span><b>${tdRun.kills}</b></div>
        <div class="row-top"><span>Bosses beaten</span><b>${tdRun.bossesSlain}</b></div>
        <div class="row-top"><span>Merges (Red or higher)</span><b>${tdRun.merges} (${tdRun.redCount} 🔴)</b></div>
        <div class="row-top"><span>Your shards now</span><b style="color:var(--gold)">${m.shards} 💎</b></div>
      </div>
      <button id="tdSumUp" class="gold">⚒️ Go to Upgrades</button>
      ${isLevel && cleared && unlockedNext ? `<button id="tdSumNext" class="primary">▶ Next: Level ${unlockedNext}</button>` : ''}
      <button id="tdSumAgain" class="primary">🔁 ${isLevel ? 'Play This Level Again' : 'Play Again'}</button>
      <button id="tdSumLevels">🗺️ Level Map</button>
      <button id="tdSumMenu">🏠 Main Menu</button>
    `;
    openModal(cleared ? 'Level Complete' : 'Run Over', html, { locked: true });
    $('tdSumUp').onclick = () => { closeModal(true); exitToMenu(); window.RFT_APP.openMetaModal(); };
    const nb = $('tdSumNext');
    if (nb) nb.onclick = () => { closeModal(true); startTdRun(null, unlockedNext); };
    $('tdSumAgain').onclick = () => { closeModal(true); startTdRun(null, tdRun.levelId || null); };
    $('tdSumLevels').onclick = () => { closeModal(true); exitToMenu(); openLevelSelect(); };
    $('tdSumMenu').onclick = () => { closeModal(true); exitToMenu(); };
  }

  // ---- Controls & Touch Input ----
  $('tdBtnSummon').addEventListener('click', () => {
    if (!tdRun || tdRun.over) return;
    const res = TS.summonHero(tdRun);
    if (!res.ok) {
      if (res.reason === 'full') showTdBanner('All 18 tiles full! Merge or sell a hero.', 1400);
      return;
    }
    (SFX.summon || SFX.buy)();
    if (tdLayout && res.slotIdx !== undefined) vfx.spawnSummon(tdLayout, res.slotIdx, res.hero.tier || 1);
    const td = TD.TD_TIERS[res.hero.tier];
    showTdBanner(`Summoned ${td.short} ${D.TROOP_MAP[res.hero.troopId].name}!`, 1300, res.hero.troopId, res.hero.tier);
    saveTdRun();
    renderTdUI();
    tutAdvance('summon');
  });

  $('tdHeroUps').addEventListener('click', (e) => {
    const b = e.target.closest('[data-hu]');
    if (!b || !tdRun || tdRun.over) return;
    const id = b.dataset.hu;
    const res = TS.buyHeroUpgrade(tdRun, id);
    if (!res.ok) {
      if (res.reason === 'sparks') showTdBanner(`Need ${TS.getHeroUpgradeCost(tdRun, id)}⚡ to upgrade ${D.TROOP_MAP[id].name}`, 1100);
      return;
    }
    SFX.levelUp();
    showTdBanner(`${D.TROOP_MAP[id].name} Lv${res.level}! +${Math.round(TS.HERO_UPGRADE.dmg * 100)}% damage`, 1100, id, 1);
    saveTdRun();
    renderTdUI();
    const nb = $('tdHeroUps').querySelector(`[data-hu="${id}"]`);
    if (nb) nb.classList.add('bump');
  });

  $('tdBtnWave').addEventListener('click', () => {
    if (!tdRun || tdRun.over) return;
    if (tdPhase === 'wave') {
      tdRun.autoWave = !tdRun.autoWave;
      SFX.tap();
      renderTdUI();
      return;
    }
    startNextWave();
    tutAdvance('wave');
  });

  function startNextWave() {
    if (tdRun) {
      const bossNext = tdRun.levelId && tdRun.levelId !== 'endless' ? tdRun.wave >= tdRun.levelWaves : tdRun.wave % 10 === 0;
      SFX.music && SFX.music(bossNext ? 'boss' : 'level');
    }
    if (!tdRun || tdRun.over || tdPhase !== 'prep') return;
    const wData = TS.generateRunWave(tdRun);
    waveSim = new TS.TdWaveSim(tdRun, wData);
    tdPhase = 'wave';
    clearTimeout(autoWaveTimer);
    saveTdRun();
    SFX.tap();
    if (wData.isBoss) { showBossMoment('intro', wData.name); SFX.bossIntro && SFX.bossIntro(); }
    else showTdBanner(`Wave ${tdRun.wave} Incoming!`, 1500);
    renderTdUI();
  }

  $('tdBtnSpeed').addEventListener('click', () => {
    SFX.tap();
    tdSpeed = tdSpeed === 1 ? 2 : (tdSpeed === 2 ? 4 : 1);
    $('tdBtnSpeed').textContent = tdSpeed + '×';
  });
  $('tdBtnPause').addEventListener('click', () => { SFX.tap(); openTdPauseModal(); });
  if ($('tdBtnTraits')) $('tdBtnTraits').addEventListener('click', () => { SFX.tap(); openTdTraitsModal(); });
  if ($('tdTraitStrip')) $('tdTraitStrip').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tdtrait]');
    if (b) { SFX.tap(); openTdTraitsModal(b.dataset.tdtrait); }
  });
  $('tdBtnSelInfo').addEventListener('click', () => { if (selectedSlot >= 0) openTdHeroInfoModal(selectedSlot); });
  $('tdSelName').addEventListener('click', () => { if (selectedSlot >= 0) openTdHeroInfoModal(selectedSlot); });
  $('tdBtnSelSell').addEventListener('click', () => {
    if (selectedSlot < 0) return;
    const val = TS.sellHero(tdRun, selectedSlot);
    if (val > 0) { (SFX.sellFx || SFX.sell)(); showTdBanner(`Sold +${val}⚡`, 1000); selectedSlot = -1; saveTdRun(); renderTdUI(); }
  });

  function tdCanvasPt(e) {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function mergeZoom() {
    if (!fxOn('shake')) return;
    const wrap = canvas.parentElement;
    wrap.classList.remove('merge-zoom');
    void wrap.offsetWidth;
    wrap.classList.add('merge-zoom');
  }
  function showBossMoment(kind, name) {
    let el = document.getElementById('tdBossMoment');
    if (!el) { el = document.createElement('div'); el.id = 'tdBossMoment'; canvas.parentElement.appendChild(el); }
    el.className = 'boss-moment ' + kind;
    el.innerHTML = kind === 'intro' ? `<small>⚠️ BOSS INCOMING</small><b>👑 ${name}</b>` : `<small>BOSS DEFEATED</small><b>💥 ${name || 'Boss'} falls!</b>`;
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.className = 'boss-moment hidden'; }, kind === 'intro' ? 2200 : 1800);
  }

  function handleMergeOrMoveResult(res) {
    if (!res.ok) return;
    if (res.action === 'merge') {
      if (res.newTier >= 4) { SFX.merge3(); showTdBanner(`🔴 RED ${D.TROOP_MAP[res.hero.troopId].name}! FREE UPGRADE!`, 2300, res.hero.troopId, 4); }
      else if (res.newTier > 4) { SFX.merge3(); showTdBanner(`${TD.TD_TIERS[res.newTier].name.toUpperCase()} ${D.TROOP_MAP[res.hero.troopId].name}!${res.redReward ? ' FREE UPGRADE!' : ''}`, 2000, res.hero.troopId, res.newTier); }
      else { SFX.merge2(); showTdBanner(`${TD.TD_TIERS[res.newTier].name} ${D.TROOP_MAP[res.hero.troopId].name}!`, 1300, res.hero.troopId, res.newTier); }
      if (tdLayout) vfx.spawnMerge(tdLayout, res.slotIdx, res.newTier);
      if (SFX.mergeFx) SFX.mergeFx(res.newTier);
      mergeZoom();
      checkAndCelebrateUnlocks();
      if (tdRun.pendingChoice && !unlockQueue.length) openTdChoiceModal();
      tutAdvance('merge');
    } else {
      SFX.tap();
    }
    saveTdRun();
    renderTdUI();
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (!tdRun || !tdLayout || tdPhase === 'idle' || tdPhase === 'summary' || tdPhase === 'celebrate') return;
    const pt = tdCanvasPt(e);
    const slot = TA.pixelToSlot(tdLayout, pt.x, pt.y);
    if (slot < 0) { selectedSlot = -1; renderTdSelBar(); return; }
    if (tdRun.slots[slot]) {
      dragSlot = slot;
      dragMoved = false;
      dragStart = { x: e.clientX, y: e.clientY };
      dragCur = pt;
    } else if (selectedSlot >= 0) {
      const res = TS.mergeOrMove(tdRun, selectedSlot, slot);
      selectedSlot = -1;
      handleMergeOrMoveResult(res);
    }
  });

  window.addEventListener('pointermove', (e) => {
    if (dragSlot < 0 || !tdLayout) return;
    if (Math.hypot(e.clientX - dragStart.x, e.clientY - dragStart.y) > 8) dragMoved = true;
    dragCur = tdCanvasPt(e);
    hoverSlot = TA.pixelToSlot(tdLayout, dragCur.x, dragCur.y);
  });

  window.addEventListener('pointerup', (e) => {
    if (dragSlot < 0) return;
    const from = dragSlot;
    const moved = dragMoved;
    dragSlot = -1;
    hoverSlot = -1;

    if (!moved) {
      // Tap-select then tap-target merge/swap!
      if (selectedSlot >= 0 && selectedSlot !== from) {
        const res = TS.mergeOrMove(tdRun, selectedSlot, from);
        selectedSlot = -1;
        handleMergeOrMoveResult(res);
      } else {
        selectedSlot = (selectedSlot === from) ? -1 : from;
        SFX.tap();
        renderTdSelBar();
      }
      return;
    }

    if (tdLayout) {
      const pt = tdCanvasPt(e);
      const to = TA.pixelToSlot(tdLayout, pt.x, pt.y);
      if (to >= 0 && to !== from) {
        selectedSlot = -1;
        handleMergeOrMoveResult(TS.mergeOrMove(tdRun, from, to));
      }
    }
  });

  // ---- Main Loop ----
  let bossFinale = false;
  let autoWaveTimer = null;
  let lastT = performance.now();
  function tdLoop(ts) {
    const dt = Math.min(0.05, (ts - lastT) / 1000);
    lastT = ts;

    if (tdBannerT > 0) {
      tdBannerT -= dt;
      if (tdBannerT <= 0) $('tdBanner').classList.add('hidden');
    }

    if (tdPhase === 'wave' && waveSim && !tdPaused && !tdRun.pendingChoice) {
      if (tdRun.levelId) tdRun.levelTime = (tdRun.levelTime || 0) + dt * tdSpeed;
      for (let i = 0; i < tdSpeed; i++) {
        if (!waveSim.done) {
          waveSim.step(dt);
          if (waveSim.events.length && tdLayout) {
            for (const ev of waveSim.events) {
              if (ev.type === 'die' && ev.isBoss && !waveSim._bossDefeatShown) {
                waveSim._bossDefeatShown = true;
                showBossMoment('defeat', ev.bossName || (waveSim.waveData && waveSim.waveData.name));
                SFX.bossDefeat && SFX.bossDefeat();
                if (tdLayout) vfx.spawnConfetti(tdLayout, 40);
                if (fxOn('shake')) tdShake = Math.max(tdShake, 0.4);
              }
              if (ev.type === 'core_hit') { tdShake = Math.min(0.45, tdShake + (ev.val >= 3 ? 0.32 : 0.16)); SFX.coreHit && SFX.coreHit(); }
            }
            vfx.ingest(waveSim.events, tdLayout);
            waveSim.events.length = 0;
          }
        }
      }
      // Update HUD sparks/HP live during wave
      $('tdHudHp').textContent = '❤️ ' + tdRun.hp;
      $('tdHudSparks').textContent = '⚡ ' + tdRun.sparks;

      if (waveSim.done) {
        const res = { cleared: tdRun.hp > 0, coreHits: waveSim.coreHits, bossKilled: waveSim.bossKilled };
        const bossDefeatShown = !!waveSim._bossDefeatShown;
        waveSim = null;
        const out = TS.resolveTdWave(tdRun, res);
        saveTdRun();
        if (out.levelCleared) {
          SFX.win();
          // Save rewards immediately, then play the celebration over the completed run.
          finishTdRun(true);
          const finishedRun = tdRun;
          const beginClear = () => {
            bossFinale = false;
            if (tdRun !== finishedRun || tdPhase !== 'summary') {
              document.getElementById('modalBg').style.visibility = '';
              return;
            }
            celebrateLevelClear(() => {
              const mb = document.getElementById('modalBg');
              if (mb) mb.style.visibility = '';
            });
          };
          if (bossDefeatShown) {
            // Let the final boss defeat remain visible before the level-clear celebration.
            bossFinale = true;
            vfx.items = vfx.items.filter(v => v.kind !== 'dmg');
            const bossEl = document.getElementById('tdBossMoment');
            if (bossEl) { clearTimeout(bossEl._t); bossEl.className = 'boss-moment defeat'; }
            setTimeout(beginClear, 1100);
          } else beginClear();
          document.getElementById('modalBg').style.visibility = 'hidden';
        } else if (out.over) {
          SFX.lose();
          finishTdRun(false);
        } else {
          SFX.win();
          showTdBanner(`Wave ${out.clearedWave} Cleared! +${out.clearBonus}⚡`, 1500);
          tdPhase = 'prep';
          SFX.music && SFX.music('level');
          renderTdUI();
          checkAndCelebrateUnlocks();
          if (tdRun.pendingChoice && !unlockQueue.length) openTdChoiceModal();
          else if (tdRun.autoWave && !tdRun.pendingChoice && !unlockQueue.length && !(tutStep && tutStep < 4)) {
            // v1.6: short breather so players can summon and merge before the next wave rolls in
            const runAtSchedule = tdRun;
            clearTimeout(autoWaveTimer);
            autoWaveTimer = setTimeout(() => {
              if (tdRun === runAtSchedule && tdPhase === 'prep' && tdRun.autoWave && !tdRun.over && !tdRun.pendingChoice && !unlockQueue.length) startNextWave();
            }, 4000);
          }
        }
      }
    }

    if (tdLayout && tdRun && (tdPhase === 'prep' || tdPhase === 'wave' || tdPhase === 'celebrate' || (tdPhase === 'summary' && (bossFinale || document.querySelector('#tdClearFx:not(.hidden)'))))) {
      const selStats = (selectedSlot >= 0 && tdRun.slots[selectedSlot]) ? TS.computeHeroStats(tdRun, selectedSlot) : null;
      const dg = (dragSlot >= 0 && dragMoved && tdRun.slots[dragSlot])
        ? { troopId: tdRun.slots[dragSlot].troopId, tier: tdRun.slots[dragSlot].tier, x: dragCur.x, y: dragCur.y }
        : null;
      ctx.save();
      if (tdShake > 0) {
        tdShake = Math.max(0, tdShake - dt);
        if (!fxOn('shake')) tdShake = 0;
        const amp = tdShake * 14 * (window.devicePixelRatio ? Math.min(2, window.devicePixelRatio) : 1);
        ctx.translate((Math.random() - 0.5) * amp, (Math.random() - 0.5) * amp);
      }
      TA.renderTdArena(ctx, tdLayout, {
        run: tdRun,
        isBoss: !!(waveSim && waveSim.waveData && waveSim.waveData.isBoss) || (tdRun.levelId && tdRun.levelId !== 'endless' ? tdRun.wave >= tdRun.levelWaves : tdRun.wave % 10 === 0),
        enemies: waveSim ? waveSim.enemies : [],
        spirits: waveSim ? waveSim.spirits : [],
        selectedSlot,
        selStats,
        dragSlot: (dragSlot >= 0 && dragMoved) ? dragSlot : -1,
        hoverSlot: (dragSlot >= 0 && dragMoved) ? hoverSlot : -1,
        dragGhost: dg,
        slotAnim: vfx.slotAnim
      });
      vfx.stepAndDraw(ctx, dt);
      ctx.restore();
    }

    requestAnimationFrame(tdLoop);
  }

  window.addEventListener('resize', () => { if (tdPhase === 'prep' || tdPhase === 'wave') resizeTd(); });

  window.RFT_TD_APP = {
    getState: () => ({ tdPhase, tdSpeed, tdRun, waveSim }),
    loadTdRun,
    startTdRun,
    openLevelSelect,
    continueTdRun,
    startNextWave,
    renderTdUI,
    openPowerUpShopModal,
    openTdHeroInfoModal,
    openHeroShowcaseModal,
    openRosterLoadoutModal,
    openTdChoiceModal,
    openTdTraitsModal,
    openTdPauseModal,
    finishTdRun
  };

  requestAnimationFrame(tdLoop);
})();
