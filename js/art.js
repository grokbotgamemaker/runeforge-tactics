(function(root) {
  'use strict';

  const D = root.RFT_DATA;
  const S = root.RFT_SIM;

  // ---- Ultra-Detail Retina Hero Atlases (384px Hi-Res + 128px Pre-Scaled Mip + 1024px Lazy Showcase) ----
  const HERO_ATLAS_COLS = 7;
  const HERO_ATLAS_ROWS = 3;
  const HERO_ATLAS_CELL = 384;
  const HERO_MIP_CELL = 128;
  const HERO_ATLAS_URL = './assets/heroes_atlas.webp';
  const HERO_MIP_URL = './assets/heroes_atlas_mip.webp';
  const HERO_ORDER = [
    'bramble_guard', 'cinder_imp', 'rime_archer', 'mote_acolyte', 'forge_squire', 'glacier_knight', 'volt_striker',
    'pyre_mystic', 'moss_warden', 'gale_ranger', 'coil_sentinel', 'dusk_stalker', 'ember_druid', 'void_scribe',
    'cryo_sage', 'obsidian_golem', 'sunflare_lancer', 'aegis_templar', 'tempest_oracle', 'blight_reaper', 'cinder_colossus'
  ];
  const HERO_IDX = {};
  HERO_ORDER.forEach((id, i) => { HERO_IDX[id] = i; });

  const atlasImg = (typeof Image !== 'undefined') ? new Image() : null;
  const mipImg = (typeof Image !== 'undefined') ? new Image() : null;
  let atlasReady = false;
  let mipReady = false;
  const readyCallbacks = [];

  if (atlasImg) {
    atlasImg.decoding = 'async';
    atlasImg.onload = () => {
      atlasReady = true;
      for (const fn of readyCallbacks) { try { fn(); } catch (e) {} }
      readyCallbacks.length = 0;
    };
    atlasImg.src = HERO_ATLAS_URL;
  }
  if (mipImg) {
    mipImg.decoding = 'async';
    mipImg.onload = () => { mipReady = true; };
    mipImg.src = HERO_MIP_URL;
  }

  function isAtlasReady() { return atlasReady && atlasImg && atlasImg.naturalWidth > 0; }
  function isMipReady() { return mipReady && mipImg && mipImg.naturalWidth > 0; }
  function heroMasterUrl(troopId) { return `./assets/heroes/${troopId}.webp`; }
  function onAtlasReady(fn) {
    if (isAtlasReady()) fn();
    else readyCallbacks.push(fn);
  }
  function getAtlasIdx(troopId) {
    return (troopId in HERO_IDX) ? HERO_IDX[troopId] : 0;
  }

  // CSS sprite portrait HTML for modals, roster, shop, summon banners, unlock popups
  function heroPortraitHTML(troopId, size, opts) {
    const idx = getAtlasIdx(troopId);
    const col = idx % HERO_ATLAS_COLS;
    const row = Math.floor(idx / HERO_ATLAS_COLS);
    const px = (col / (HERO_ATLAS_COLS - 1)) * 100;
    const py = (row / (HERO_ATLAS_ROWS - 1)) * 100;
    const sz = size || 48;
    const o = opts || {};
    const tierCls = o.tier ? ` hport-t${o.tier}` : (o.star ? ` hport-s${o.star}` : '');
    const lockCls = o.locked ? ' hport-locked' : '';
    const extraStyle = o.style ? `;${o.style}` : '';
    const badge = o.tier >= 5 ? `<span class="hport-crown">${o.tier === 7 ? '🌟' : (o.tier === 6 ? '✨' : '💠')}</span>` : (o.tier === 4 ? '<span class="hport-crown">👑</span>' : (o.tier === 3 ? '<span class="hport-crown">✦</span>' : ''));
    return `<span class="hport${tierCls}${lockCls}" style="width:${sz}px;height:${sz}px;background-position:${px.toFixed(3)}% ${py.toFixed(3)}%${extraStyle}">${badge}</span>`;
  }

  // Full-width dramatic 1024px Hero Showcase with trait-lit studio backdrop, slow Ken Burns pan/zoom & tier frame
  function heroShowcaseHTML(troopId, opts) {
    const tr = D.TROOP_MAP[troopId];
    if (!tr) return '';
    const o = opts || {};
    const tier = o.tier || 0;
    const tierCls = tier ? ` showcase-t${tier}` : '';
    const c1 = (tr.pal && tr.pal[1]) ? tr.pal[1] : '#38bdf8';
    const c2 = (tr.pal && tr.pal[0]) ? tr.pal[0] : '#1e293b';
    const tierBadge = tier && root.RFT_TD_DATA && root.RFT_TD_DATA.TD_TIERS[tier]
      ? `<span class="showcase-tier" style="border-color:${root.RFT_TD_DATA.TD_TIERS[tier].color};color:${root.RFT_TD_DATA.TD_TIERS[tier].color}">${tier >= 5 ? (tier === 7 ? '🌟 ' : '✨ ') : (tier === 4 ? '👑 ' : '')}${root.RFT_TD_DATA.TD_TIERS[tier].name.toUpperCase()}</span>`
      : (o.star ? `<span class="showcase-tier" style="border-color:#ffd447;color:#ffd447">${'★'.repeat(o.star)}</span>` : '');
    const TD = root.RFT_TD_DATA;
    const rr = TD && TD.heroRole ? TD.heroRole(troopId) : null;
    const roleTag = rr ? `${rr.icon} ${rr.name} · 📏 ${rr.range} range` : `${D.ROLES[tr.role].icon} ${D.ROLES[tr.role].name}`;
    const tg = D.TRAITS[D.traitGroupOf(tr.id)];
    const traitTags = tg ? `${tg.icon} ${tg.name} team` : '';
    return `
      <div class="hero-showcase${tierCls}" style="--sc1:${c1};--sc2:${c2}">
        <div class="showcase-glow"></div>
        <div class="showcase-motes"></div>
        <img class="showcase-img" src="${heroMasterUrl(troopId)}" alt="${tr.name}" loading="eager" decoding="sync">
        <div class="showcase-vignette"></div>
        ${tierBadge}
        <div class="showcase-cap">
          <div class="showcase-name">${o.title || tr.name}</div>
          <div class="showcase-sub">${roleTag} · ${traitTags}</div>
        </div>
      </div>`;
  }

  // Precomputed subtle starfield for 60fps backgrounds
  const STARS = [];
  for (let i = 0; i < 42; i++) {
    STARS.push({
      rx: ((i * 73 + 17) % 100) / 100,
      ry: ((i * 41 + 29) % 100) / 100,
      sz: (i % 3 === 0) ? 1.8 : 1.1,
      ph: i * 1.17
    });
  }

  // Hex geometry helper (pointy-top odd-r)
  function computeLayout(width, height) {
    const padX = 14;
    const padY = 12;
    const availW = width - padX * 2;
    const availH = height - padY * 2;
    const rFromW = availW / (5.55 * Math.sqrt(3));
    const rFromH = availH / 12.6;
    const R = Math.max(14, Math.min(rFromW, rFromH));
    const hexW = Math.sqrt(3) * R;
    const hexH = 1.5 * R;
    const gridW = 5.5 * hexW;
    const gridH = 7 * hexH + 2 * R;
    const offX = (width - gridW) / 2 + hexW * 0.5;
    const offY = (height - gridH) / 2 + R;
    return { R, hexW, hexH, offX, offY, width, height };
  }

  function hexCenter(layout, c, r) {
    const shift = (Math.round(r) & 1) ? layout.hexW * 0.5 : 0;
    const rFloor = Math.floor(r);
    const frac = r - rFloor;
    const s0 = (rFloor & 1) ? layout.hexW * 0.5 : 0;
    const s1 = ((rFloor + 1) & 1) ? layout.hexW * 0.5 : 0;
    const smoothShift = s0 + (s1 - s0) * frac;
    return {
      x: layout.offX + c * layout.hexW + (Number.isInteger(r) ? shift : smoothShift),
      y: layout.offY + r * layout.hexH
    };
  }

  function pixelToHex(layout, px, py) {
    let best = null, bestD = layout.R * 1.15;
    for (let r = 0; r < S.ROWS; r++) {
      for (let c = 0; c < S.COLS; c++) {
        const pt = hexCenter(layout, c, r);
        const d = Math.hypot(px - pt.x, py - pt.y);
        if (d < bestD) { bestD = d; best = { c, r }; }
      }
    }
    return best;
  }

  function drawHexPath(ctx, cx, cy, r) {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const ang = (Math.PI / 180) * (60 * i - 30);
      const x = cx + r * Math.cos(ang);
      const y = cy + r * Math.sin(ang);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  // Draw small ornate crown/crest above Gold (T3) or Red (T4) heroes
  function drawCrown(ctx, y, size, isRed, now) {
    ctx.save();
    ctx.translate(0, y);
    const s = size;
    if (isRed) {
      // Mythic crimson-gold halo ring behind crown
      ctx.strokeStyle = `rgba(255, 77, 109, ${0.65 + 0.25 * Math.sin(now * 6)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, s * 1.15, Math.PI * 1.05, Math.PI * 1.95);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(-s * 0.85, s * 0.35);
    ctx.lineTo(-s * 0.95, -s * 0.35);
    ctx.lineTo(-s * 0.35, 0);
    ctx.lineTo(0, -s * 0.72);
    ctx.lineTo(s * 0.35, 0);
    ctx.lineTo(s * 0.95, -s * 0.35);
    ctx.lineTo(s * 0.85, s * 0.35);
    ctx.closePath();
    ctx.fillStyle = isRed ? '#ff4d6d' : '#ffd447';
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = isRed ? '#fef08a' : '#78350f';
    ctx.stroke();
    // Center gem
    ctx.fillStyle = isRed ? '#fef08a' : '#fffbeb';
    ctx.beginPath();
    ctx.arc(0, -s * 0.05, s * 0.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Draw a polished retina hero sprite with idle animation, attack lunge & tier upgrades
  function drawTroopSprite(ctx, troopId, x, y, r, opts) {
    const tr = D.TROOP_MAP[troopId];
    if (!tr) return;
    const o = opts || {};
    const star = o.star !== undefined ? o.star : 1;
    const tier = o.tier || 0; // 1=LightBlue, 2=Purple, 3=Gold, 4=Red (TD mode)
    const isBoss = !!o.isBoss;
    const now = (o.now !== undefined) ? o.now : (performance.now() / 1000);
    const phase = o.phase || ((HERO_IDX[troopId] || 0) * 0.73);
    const animate = o.animate !== false;

    const scale = isBoss ? 1.26 : (tier >= 5 ? 1.12 + 0.02 * (tier - 4) : (tier === 4 ? 1.12 : (tier === 3 ? 1.07 : (tier === 2 ? 1.03 : (star === 3 ? 1.15 : (star === 2 ? 1.07 : 1.0))))));
    const rad = r * scale;

    // Idle breathing / bobbing
    const bobY = animate ? Math.sin(now * 3.1 + phase) * (rad * 0.055) : 0;
    const breathSx = animate ? 1 + Math.sin(now * 3.1 + phase) * 0.022 : 1;
    const breathSy = animate ? 1 - Math.sin(now * 3.1 + phase) * 0.022 : 1;

    // Attack lunge/recoil (atkAnim: 1 -> 0 over ~0.18s)
    const atkP = o.atkAnim > 0 ? Math.sin(o.atkAnim * Math.PI) : 0;
    const lungeX = atkP * (o.atkDx || 0) * rad * 0.38;
    const lungeY = atkP * (o.atkDy || 0) * rad * 0.38;
    const atkPop = 1 + atkP * 0.11;

    ctx.save();
    ctx.translate(x + lungeX, y + lungeY);

    // Ground drop shadow
    ctx.fillStyle = 'rgba(2, 6, 18, 0.52)';
    ctx.beginPath();
    ctx.ellipse(0, rad * 0.74, rad * 0.68, rad * 0.24, 0, 0, Math.PI * 2);
    ctx.fill();

    // Tier / Star / Boss under-aura
    if (tier === 4 || isBoss) {
      const pulse = 0.75 + 0.25 * Math.sin(now * 6.5 + phase);
      const grad = ctx.createRadialGradient(0, rad * 0.1, rad * 0.15, 0, rad * 0.1, rad * 1.35);
      grad.addColorStop(0, tier === 4 ? `rgba(255, 77, 109, ${0.52 * pulse})` : `rgba(251, 191, 36, ${0.5 * pulse})`);
      grad.addColorStop(0.55, tier === 4 ? 'rgba(251, 146, 60, 0.22)' : 'rgba(245, 158, 11, 0.16)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, rad * 0.1, rad * 1.35, 0, Math.PI * 2);
      ctx.fill();
    } else if (tier === 3 || star === 3) {
      const grad = ctx.createRadialGradient(0, rad * 0.1, rad * 0.1, 0, rad * 0.1, rad * 1.25);
      grad.addColorStop(0, tier === 3 ? 'rgba(255, 212, 71, 0.42)' : 'rgba(103, 232, 249, 0.45)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, rad * 0.1, rad * 1.25, 0, Math.PI * 2);
      ctx.fill();
    } else if (tier === 2) {
      const grad = ctx.createRadialGradient(0, rad * 0.15, rad * 0.1, 0, rad * 0.15, rad * 1.1);
      grad.addColorStop(0, 'rgba(192, 132, 252, 0.34)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, rad * 0.15, rad * 1.1, 0, Math.PI * 2);
      ctx.fill();
    }

    // Team base ring (Skyforge Arena mode)
    if (o.team) {
      ctx.beginPath();
      ctx.ellipse(0, rad * 0.72, rad * 0.76, rad * 0.28, 0, 0, Math.PI * 2);
      ctx.fillStyle = o.team === 'player' ? 'rgba(56,189,248,0.28)' : 'rgba(248,113,113,0.34)';
      ctx.fill();
      ctx.lineWidth = isBoss ? 2.4 : 1.7;
      ctx.strokeStyle = isBoss ? '#fbbf24' : (o.team === 'player' ? '#38bdf8' : '#f87171');
      ctx.stroke();
    }

    // Red Tier (T4) rising flames behind hero
    if (tier === 4 && animate) {
      for (let f = 0; f < 5; f++) {
        const ft = (now * 1.9 + phase + f * 0.21) % 1;
        const fx = Math.sin(now * 4 + f * 2.1) * rad * 0.65;
        const fy = rad * 0.62 - ft * rad * 1.55;
        const fr = rad * (0.24 * (1 - ft) + 0.06);
        ctx.fillStyle = f % 2 === 0
          ? `rgba(255, 77, 109, ${(1 - ft) * 0.72})`
          : `rgba(251, 191, 36, ${(1 - ft) * 0.75})`;
        ctx.beginPath();
        ctx.arc(fx, fy, fr, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // ---- Draw Ultra-Sharp Retina Hero Sprite (mip-mapped + subtle rim light) ----
    const drawW = rad * 2.38;
    const drawH = rad * 2.38;
    ctx.save();
    ctx.translate(0, bobY);
    ctx.scale(breathSx * atkPop, breathSy * atkPop);

    const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) ? Math.min(2, window.devicePixelRatio) : 1;
    const useMip = (drawW * dpr <= 136) && isMipReady();
    if (useMip || isAtlasReady()) {
      const img = useMip ? mipImg : atlasImg;
      const cellSz = useMip ? HERO_MIP_CELL : HERO_ATLAS_CELL;
      const idx = getAtlasIdx(troopId);
      const sx = (idx % HERO_ATLAS_COLS) * cellSz;
      const sy = Math.floor(idx / HERO_ATLAS_COLS) * cellSz;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      // Subtle crisp rim glow behind sprite so silhouette pops on small phone screens
      if (o.rim !== false) {
        ctx.shadowColor = (tier === 4) ? 'rgba(255, 77, 109, 0.75)' : (tier === 3 ? 'rgba(255, 212, 71, 0.65)' : 'rgba(226, 240, 255, 0.42)');
        ctx.shadowBlur = tier >= 3 ? 6 : 3.5;
      }
      if (o.hitFlash > 0 || o.castFlash > 0) {
        ctx.filter = o.hitFlash > 0 ? 'brightness(2.0)' : 'brightness(1.45) saturate(1.35)';
      }
      ctx.drawImage(img, sx, sy, cellSz, cellSz, -drawW * 0.5, -drawH * 0.62, drawW, drawH);
      ctx.filter = 'none';
      ctx.shadowBlur = 0;
    } else {
      // Crisp fallback vector while WebP decodes (first ~20ms)
      const pal = o.bossPal || tr.pal;
      ctx.fillStyle = pal[0];
      ctx.strokeStyle = pal[2];
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, rad * 0.68, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = pal[1];
      ctx.beginPath();
      ctx.arc(0, -rad * 0.18, rad * 0.34, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // ---- v1.4 tiers beyond Red ----
    if (tier >= 5) {
      const pulse = 0.75 + 0.25 * Math.sin(now * 4.2 + phase);
      const auraCols = tier === 5 ? ['rgba(94,234,212,', 'rgba(167,139,250,'] : (tier === 6 ? ['rgba(240,249,255,', 'rgba(125,211,252,'] : ['rgba(253,230,138,', 'rgba(244,114,182,']);
      const grad = ctx.createRadialGradient(0, rad * 0.1, rad * 0.15, 0, rad * 0.1, rad * (1.35 + 0.08 * (tier - 4)));
      grad.addColorStop(0, auraCols[0] + (0.55 * pulse) + ')');
      grad.addColorStop(0.55, auraCols[1] + '0.28)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(0, rad * 0.1, rad * (1.35 + 0.08 * (tier - 4)), 0, Math.PI * 2); ctx.fill();
      // Halo ring(s) above the head
      ctx.save();
      ctx.lineWidth = Math.max(1.4, rad * 0.07);
      ctx.strokeStyle = tier === 5 ? `rgba(167,139,250,${0.85 * pulse})` : (tier === 6 ? `rgba(240,249,255,${0.9 * pulse})` : `rgba(253,230,138,${0.95 * pulse})`);
      ctx.beginPath(); ctx.ellipse(0, -rad * 1.02 + bobY, rad * 0.52, rad * 0.16, 0, 0, Math.PI * 2); ctx.stroke();
      if (tier >= 6) {
        ctx.strokeStyle = tier === 6 ? `rgba(196,181,253,${0.7 * pulse})` : `rgba(244,114,182,${0.85 * pulse})`;
        ctx.beginPath(); ctx.ellipse(0, -rad * 1.16 + bobY, rad * 0.36, rad * 0.11, 0, 0, Math.PI * 2); ctx.stroke();
      }
      if (tier === 7) {
        // Ascended wings of light
        ctx.fillStyle = `rgba(253,230,138,${0.28 * pulse})`;
        for (const sgn of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(sgn * rad * 0.45, rad * 0.25);
          ctx.quadraticCurveTo(sgn * rad * 1.55, -rad * 0.55, sgn * rad * 1.35, -rad * 1.05);
          ctx.quadraticCurveTo(sgn * rad * 1.05, -rad * 0.2, sgn * rad * 0.5, rad * 0.55);
          ctx.closePath(); ctx.fill();
        }
      }
      ctx.restore();
      if (animate) {
        const n = tier === 5 ? 5 : (tier === 6 ? 7 : 9);
        const cols = tier === 5 ? ['#5eead4', '#c4b5fd', '#f9a8d4'] : (tier === 6 ? ['#ffffff', '#bae6fd', '#ddd6fe'] : ['#fde68a', '#f9a8d4', '#ffffff', '#5eead4']);
        for (let k = 0; k < n; k++) {
          const ang = now * (tier === 7 ? 1.6 : 1.1) + phase + k * Math.PI * 2 / n;
          const mx = Math.cos(ang) * rad * 1.02;
          const my = rad * 0.15 + Math.sin(ang) * rad * 0.42;
          ctx.fillStyle = cols[k % cols.length];
          ctx.beginPath(); ctx.arc(mx, my, Math.max(1.6, rad * 0.085), 0, Math.PI * 2); ctx.fill();
        }
      }
    }

    // ---- Tier Visual Upgrades ON Hero ----
    if (tier === 2 && animate) {
      // Twin orbiting violet rune motes
      for (let k = 0; k < 2; k++) {
        const ang = now * 2.6 + phase + k * Math.PI;
        const mx = Math.cos(ang) * rad * 0.88;
        const my = rad * 0.18 + Math.sin(ang) * rad * 0.28;
        ctx.fillStyle = '#e879f9';
        ctx.beginPath(); ctx.arc(mx, my, Math.max(1.8, rad * 0.11), 0, Math.PI * 2); ctx.fill();
      }
    } else if (tier === 3) {
      // Gilded crown crest + rising gold sparkles
      drawCrown(ctx, -rad * 0.96 + bobY, rad * 0.28, false, now);
      if (animate) {
        for (let k = 0; k < 3; k++) {
          const st = (now * 1.3 + phase + k * 0.33) % 1;
          const sx = Math.cos(k * 2.1 + phase) * rad * 0.72;
          const sy = rad * 0.55 - st * rad * 1.35;
          ctx.fillStyle = `rgba(254, 240, 138, ${(1 - st) * 0.85})`;
          ctx.beginPath(); ctx.arc(sx, sy, Math.max(1.5, rad * 0.09), 0, Math.PI * 2); ctx.fill();
        }
      }
    } else if (tier === 4) {
      // Mythic crimson-gold crown + halo + hot embers
      drawCrown(ctx, -rad * 1.0 + bobY, rad * 0.34, true, now);
      if (animate) {
        for (let k = 0; k < 4; k++) {
          const st = (now * 2.2 + phase + k * 0.25) % 1;
          const sx = Math.sin(now * 5 + k * 1.8) * rad * 0.85;
          const sy = rad * 0.5 - st * rad * 1.5;
          ctx.fillStyle = k % 2 === 0 ? `rgba(254, 240, 138, ${1 - st})` : `rgba(255, 77, 109, ${1 - st})`;
          ctx.beginPath(); ctx.arc(sx, sy, Math.max(1.7, rad * 0.10), 0, Math.PI * 2); ctx.fill();
        }
      }
    }

    // Status overlays
    if (o.stunT > 0) {
      ctx.strokeStyle = '#67e8f9';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, -rad * 0.78, rad * 0.26, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (o.burnT > 0) {
      ctx.fillStyle = 'rgba(255,123,71,0.9)';
      ctx.beginPath();
      ctx.arc(-rad * 0.52, -rad * 0.35, rad * 0.16, 0, Math.PI * 2);
      ctx.fill();
    }

    // Star badge above unit (Arena mode)
    if (star > 0) {
      const stars = '★'.repeat(star);
      ctx.font = `900 ${Math.max(10, Math.round(r * 0.54))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#0b1020';
      ctx.fillText(stars, 1, -rad * 1.02 + 1);
      ctx.fillStyle = isBoss ? '#ff7b47' : (star === 3 ? '#67e8f9' : (star === 2 ? '#ffd447' : '#e2e8f0'));
      ctx.fillText(stars, 0, -rad * 1.02);
    }

    // Boss crown tag
    if (isBoss) {
      ctx.font = '900 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fbbf24';
      ctx.fillText('BOSS', 0, -rad * 1.38);
    }

    // HP & Mana bars (during Arena combat)
    if (o.showBars) {
      const bw = rad * 1.65;
      const bh = 5;
      const bx = -bw / 2;
      const by = rad * 0.74;
      ctx.fillStyle = 'rgba(6,10,20,0.88)';
      ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 5);
      const hpFrac = Math.max(0, Math.min(1, o.hp / o.maxHp));
      ctx.fillStyle = o.team === 'player' ? '#22c55e' : '#ef4444';
      ctx.fillRect(bx, by, bw * hpFrac, bh);
      if (o.shield > 0) {
        const shFrac = Math.min(1, o.shield / o.maxHp);
        ctx.fillStyle = '#e0f2fe';
        ctx.fillRect(bx, by, bw * shFrac, 2.5);
      }
      const mFrac = Math.max(0, Math.min(1, o.mana / o.manaMax));
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(bx, by + bh + 1, bw * mFrac, 2.5);
    }

    // Item dots
    if (o.items && o.items.length > 0) {
      for (let i = 0; i < o.items.length; i++) {
        ctx.fillStyle = '#fbbf24';
        ctx.strokeStyle = '#0b1020';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(-rad * 0.55 + i * 7, rad * 0.52, 3.2, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
      }
    }

    ctx.restore();
  }

  // Visual effects manager (Arena)
  class VFX {
    constructor() {
      this.items = [];
    }
    ingest(events, layout) {
      for (const ev of events) {
        if (ev.type === 'dmg' || ev.type === 'heal') {
          const pt = hexCenter(layout, ev.c, ev.r);
          this.items.push({
            kind: ev.type, x: pt.x + (Math.random() - 0.5) * 14, y: pt.y - 12,
            val: ev.val, crit: ev.crit, ability: ev.ability, t: 0, dur: 0.72
          });
        } else if (ev.type === 'proj' || ev.type === 'bolt' || ev.type === 'leap') {
          const a = hexCenter(layout, ev.from[0], ev.from[1]);
          const b = hexCenter(layout, ev.to[0], ev.to[1]);
          this.items.push({
            kind: ev.type, x1: a.x, y1: a.y, x2: b.x, y2: b.y,
            color: ev.color || '#fff', t: 0, dur: ev.type === 'bolt' ? 0.24 : 0.22
          });
        } else if (ev.type === 'nova' || ev.type === 'die') {
          const pt = hexCenter(layout, ev.c, ev.r);
          this.items.push({
            kind: ev.type, x: pt.x, y: pt.y, color: ev.color || '#fbbf24',
            maxR: (ev.radius || 1.2) * layout.R * 1.4, t: 0, dur: 0.36
          });
        }
      }
    }
    spawnMergeBurst(x, y, star) {
      this.items.push({
        kind: 'merge', x, y, star, color: star === 3 ? '#67e8f9' : '#ffd447',
        maxR: star === 3 ? 74 : 52, t: 0, dur: 0.92
      });
    }
    stepAndDraw(ctx, dt) {
      for (let i = this.items.length - 1; i >= 0; i--) {
        const v = this.items[i];
        v.t += dt;
        if (v.t >= v.dur) { this.items.splice(i, 1); continue; }
        const p = v.t / v.dur;
        ctx.save();
        if (v.kind === 'proj') {
          const cx = v.x1 + (v.x2 - v.x1) * p;
          const cy = v.y1 + (v.y2 - v.y1) * p;
          const tx = v.x1 + (v.x2 - v.x1) * Math.max(0, p - 0.28);
          const ty = v.y1 + (v.y2 - v.y1) * Math.max(0, p - 0.28);
          ctx.strokeStyle = v.color;
          ctx.lineWidth = 3.2;
          ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(cx, cy); ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath(); ctx.arc(cx, cy, 3.6, 0, Math.PI * 2); ctx.fill();
        } else if (v.kind === 'bolt' || v.kind === 'leap') {
          ctx.globalAlpha = 1 - p;
          ctx.strokeStyle = v.color;
          ctx.lineWidth = v.kind === 'bolt' ? 3.5 : 2.5;
          ctx.beginPath();
          ctx.moveTo(v.x1, v.y1);
          const mx = (v.x1 + v.x2) / 2 + (Math.random() - 0.5) * 14;
          const my = (v.y1 + v.y2) / 2 + (Math.random() - 0.5) * 14;
          ctx.lineTo(mx, my);
          ctx.lineTo(v.x2, v.y2);
          ctx.stroke();
        } else if (v.kind === 'nova' || v.kind === 'die' || v.kind === 'merge') {
          ctx.globalAlpha = 1 - p;
          ctx.strokeStyle = v.color;
          ctx.lineWidth = v.kind === 'merge' ? 4.5 : 2.5;
          ctx.beginPath();
          ctx.arc(v.x, v.y, v.maxR * p, 0, Math.PI * 2);
          ctx.stroke();
          if (v.kind === 'merge') {
            ctx.font = '900 15px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillStyle = '#0b1020';
            const lbl = v.star === 3 ? '★★★ ASCENDED!' : '★★ MERGE!';
            ctx.fillText(lbl, v.x + 1, v.y - 18 - p * 26 + 1);
            ctx.fillStyle = v.color;
            ctx.fillText(lbl, v.x, v.y - 18 - p * 26);
          }
        } else if (v.kind === 'dmg' || v.kind === 'heal') {
          ctx.globalAlpha = 1 - p * 0.85;
          ctx.font = (v.crit ? '900 14px' : '800 12px') + ' system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#0b1020';
          const txt = v.kind === 'heal' ? '+' + v.val : (v.crit ? v.val + '!' : '' + v.val);
          ctx.fillText(txt, v.x + 1, v.y - p * 24 + 1);
          ctx.fillStyle = v.kind === 'heal' ? '#4ade80' : (v.crit ? '#ffd447' : (v.ability ? '#f472b6' : '#f8fafc'));
          ctx.fillText(txt, v.x, v.y - p * 24);
        }
        ctx.restore();
      }
    }
  }

  function renderArena(ctx, layout, state) {
    const { width, height, R } = layout;
    const now = performance.now() / 1000;
    ctx.clearRect(0, 0, width, height);

    // Rich sky-forge obsidian backdrop with subtle nebula glow
    const bg = ctx.createRadialGradient(width * 0.5, height * 0.35, 16, width * 0.5, height * 0.5, Math.max(width, height) * 0.78);
    bg.addColorStop(0, state.isBoss ? '#31122e' : '#162547');
    bg.addColorStop(0.55, '#0e172d');
    bg.addColorStop(1, '#070c18');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    // Twinkling stars
    for (const st of STARS) {
      const a = 0.16 + 0.22 * (0.5 + 0.5 * Math.sin(now * 1.8 + st.ph));
      ctx.fillStyle = `rgba(186, 230, 253, ${a.toFixed(2)})`;
      ctx.fillRect(st.rx * width, st.ry * height, st.sz, st.sz);
    }

    // Draw hex grid
    for (let r = 0; r < S.ROWS; r++) {
      const isPlayerSide = r >= 4;
      for (let c = 0; c < S.COLS; c++) {
        const pt = hexCenter(layout, c, r);
        drawHexPath(ctx, pt.x, pt.y, R - 2);
        const isHover = state.hoverHex && state.hoverHex.c === c && state.hoverHex.r === r;
        const isValidDrop = state.showDrops && isPlayerSide;

        if (isHover && isPlayerSide) {
          ctx.fillStyle = 'rgba(56, 189, 248, 0.38)';
          ctx.strokeStyle = '#7dd3fc';
          ctx.lineWidth = 2.2;
        } else if (isPlayerSide) {
          ctx.fillStyle = isValidDrop ? 'rgba(30, 58, 108, 0.68)' : 'rgba(18, 32, 62, 0.76)';
          ctx.strokeStyle = isValidDrop ? 'rgba(110, 195, 255, 0.7)' : 'rgba(96, 165, 250, 0.32)';
          ctx.lineWidth = 1.25;
        } else {
          ctx.fillStyle = state.isBoss ? 'rgba(64, 20, 42, 0.66)' : 'rgba(36, 22, 46, 0.62)';
          ctx.strokeStyle = state.isBoss ? 'rgba(251, 191, 36, 0.36)' : 'rgba(248, 113, 113, 0.26)';
          ctx.lineWidth = 1.15;
        }
        ctx.fill();
        ctx.stroke();
      }
    }

    // Center divider glow line
    const midY = (hexCenter(layout, 0, 3).y + hexCenter(layout, 0, 4).y) / 2;
    ctx.strokeStyle = state.isBoss ? 'rgba(251,191,36,0.5)' : 'rgba(148,163,184,0.24)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(14, midY);
    ctx.lineTo(width - 14, midY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Draw units
    const units = state.units || [];
    for (const u of units) {
      if (u.alive === false) continue;
      if (state.draggingUid && u.uid === state.draggingUid) continue;
      const pt = hexCenter(layout, u.x !== undefined ? u.x : u.c, u.y !== undefined ? u.y : u.r);
      if (state.selectedUid && u.uid === state.selectedUid) {
        drawHexPath(ctx, pt.x, pt.y, R - 1);
        ctx.strokeStyle = '#ffd447';
        ctx.lineWidth = 2.6;
        ctx.stroke();
      }
      drawTroopSprite(ctx, u.troopId, pt.x, pt.y, R * 0.72, {
        star: u.star,
        team: u.team,
        isBoss: u.isBoss,
        bossPal: u.bossPal,
        showBars: state.inCombat,
        hp: u.hp, maxHp: u.maxHp, shield: u.shield, mana: u.mana, manaMax: u.manaMax,
        stunT: u.stunT, burnT: u.burnT, hitFlash: u.hitFlash, castFlash: u.castFlash,
        items: u.items,
        now
      });
    }

    // Drag ghost on top
    if (state.dragGhost) {
      drawTroopSprite(ctx, state.dragGhost.troopId, state.dragGhost.x, state.dragGhost.y, R * 0.82, {
        star: state.dragGhost.star,
        team: 'player',
        items: state.dragGhost.items,
        now
      });
    }
  }

  // Render a crisp troop portrait onto a mini canvas (Arena shop/bench)
  function drawMiniPortrait(canvas, troopId, star) {
    const draw = () => {
      const ctx = canvas.getContext('2d');
      const w = canvas.width, h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      drawTroopSprite(ctx, troopId, w / 2, h * 0.56, Math.min(w, h) * 0.39, { star: star || 0, animate: false });
    };
    draw();
    if (!isAtlasReady()) onAtlasReady(draw);
  }

  root.RFT_ART = {
    HERO_ATLAS_COLS, HERO_ATLAS_ROWS, HERO_ATLAS_CELL, HERO_ORDER,
    isAtlasReady, isMipReady, onAtlasReady, getAtlasIdx, heroPortraitHTML, heroShowcaseHTML, heroMasterUrl,
    computeLayout, hexCenter, pixelToHex, drawTroopSprite, drawMiniPortrait, renderArena, VFX
  };
})(typeof window !== 'undefined' ? window : globalThis);
