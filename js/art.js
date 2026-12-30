(function(root) {
  'use strict';

  const D = root.RFT_DATA;
  const S = root.RFT_SIM;

  // Hex geometry helper (pointy-top odd-r)
  function computeLayout(width, height) {
    const padX = 14;
    const padY = 12;
    const availW = width - padX * 2;
    const availH = height - padY * 2;
    // 5.5 columns width in hex-width units (sqrt(3)*R), 8 rows height = (1.5*7 + 2)*R = 12.5*R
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
    // Smooth shift when interpolating y between rows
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

  // Draw a crisp original vector troop at (x, y) with radius r
  function drawTroopSprite(ctx, troopId, x, y, r, opts) {
    const tr = D.TROOP_MAP[troopId];
    if (!tr) return;
    const o = opts || {};
    const star = o.star || 1;
    const isBoss = !!o.isBoss;
    const pal = o.bossPal || tr.pal;
    const scale = isBoss ? 1.28 : (star === 3 ? 1.16 : (star === 2 ? 1.07 : 1.0));
    const rad = r * scale;

    ctx.save();
    ctx.translate(x, y);

    // 3-star or Boss radiant halo
    if (isBoss || star === 3) {
      const grad = ctx.createRadialGradient(0, 0, rad * 0.2, 0, 0, rad * 1.35);
      grad.addColorStop(0, isBoss ? 'rgba(255,190,60,0.55)' : 'rgba(110,231,255,0.55)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, rad * 1.35, 0, Math.PI * 2);
      ctx.fill();
    }

    // Team base ring
    if (o.team) {
      ctx.beginPath();
      ctx.ellipse(0, rad * 0.62, rad * 0.78, rad * 0.30, 0, 0, Math.PI * 2);
      ctx.fillStyle = o.team === 'player' ? 'rgba(56,189,248,0.28)' : 'rgba(248,113,113,0.32)';
      ctx.fill();
      ctx.lineWidth = isBoss ? 2.5 : 1.8;
      ctx.strokeStyle = isBoss ? '#fbbf24' : (o.team === 'player' ? '#38bdf8' : '#f87171');
      ctx.stroke();
    }

    // Body cloak/torso
    ctx.fillStyle = pal[0];
    ctx.strokeStyle = o.hitFlash > 0 ? '#ffffff' : pal[2];
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-rad * 0.56, rad * 0.52);
    ctx.quadraticCurveTo(-rad * 0.62, -rad * 0.15, 0, -rad * 0.45);
    ctx.quadraticCurveTo(rad * 0.62, -rad * 0.15, rad * 0.56, rad * 0.52);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Head / Helmet
    ctx.fillStyle = pal[1];
    ctx.beginPath();
    ctx.arc(0, -rad * 0.28, rad * 0.36, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Visor / Eyes
    ctx.fillStyle = '#0b1020';
    ctx.fillRect(-rad * 0.20, -rad * 0.34, rad * 0.40, rad * 0.12);
    ctx.fillStyle = o.castFlash > 0 ? '#ffffff' : (isBoss ? '#fef08a' : '#7dd3fc');
    ctx.fillRect(-rad * 0.14, -rad * 0.31, rad * 0.09, rad * 0.07);
    ctx.fillRect(rad * 0.05, -rad * 0.31, rad * 0.09, rad * 0.07);

    // Role / weapon silhouette on right side
    ctx.strokeStyle = pal[2];
    ctx.fillStyle = pal[1];
    ctx.lineWidth = 2;
    switch (tr.shape) {
      case 'shield':
        ctx.beginPath();
        ctx.moveTo(rad * 0.28, -rad * 0.10);
        ctx.lineTo(rad * 0.78, -rad * 0.10);
        ctx.lineTo(rad * 0.72, rad * 0.40);
        ctx.lineTo(rad * 0.53, rad * 0.56);
        ctx.lineTo(rad * 0.34, rad * 0.40);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
        break;
      case 'dagger':
        ctx.beginPath();
        ctx.moveTo(rad * 0.35, rad * 0.20);
        ctx.lineTo(rad * 0.85, -rad * 0.42);
        ctx.lineTo(rad * 0.52, -rad * 0.05);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
        break;
      case 'bow':
        ctx.beginPath();
        ctx.arc(rad * 0.42, 0, rad * 0.42, -Math.PI * 0.45, Math.PI * 0.45);
        ctx.stroke();
        break;
      case 'staff':
        ctx.beginPath();
        ctx.moveTo(rad * 0.54, rad * 0.50);
        ctx.lineTo(rad * 0.54, -rad * 0.52);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(rad * 0.54, -rad * 0.58, rad * 0.16, 0, Math.PI * 2);
        ctx.fill();
        break;
      case 'hammer':
        ctx.beginPath();
        ctx.moveTo(rad * 0.50, rad * 0.50);
        ctx.lineTo(rad * 0.50, -rad * 0.35);
        ctx.stroke();
        ctx.fillRect(rad * 0.26, -rad * 0.56, rad * 0.48, rad * 0.26);
        ctx.strokeRect(rad * 0.26, -rad * 0.56, rad * 0.48, rad * 0.26);
        break;
      case 'orb':
        ctx.beginPath();
        ctx.arc(rad * 0.56, -rad * 0.10, rad * 0.24, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
        break;
      case 'lance':
        ctx.beginPath();
        ctx.moveTo(rad * 0.42, rad * 0.55);
        ctx.lineTo(rad * 0.68, -rad * 0.72);
        ctx.stroke();
        break;
    }

    // Status overlays
    if (o.stunT > 0) {
      ctx.strokeStyle = '#67e8f9';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, -rad * 0.72, rad * 0.24, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (o.burnT > 0) {
      ctx.fillStyle = 'rgba(255,123,71,0.85)';
      ctx.beginPath();
      ctx.arc(-rad * 0.48, -rad * 0.35, rad * 0.16, 0, Math.PI * 2);
      ctx.fill();
    }

    // Star badge above unit
    const stars = '★'.repeat(star);
    ctx.font = `900 ${Math.max(10, Math.round(r * 0.56))}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#0b1020';
    ctx.fillText(stars, 1, -rad * 0.92 + 1);
    ctx.fillStyle = isBoss ? '#ff7b47' : (star === 3 ? '#67e8f9' : (star === 2 ? '#ffd447' : '#e2e8f0'));
    ctx.fillText(stars, 0, -rad * 0.92);

    // Boss crown tag
    if (isBoss) {
      ctx.font = '900 10px system-ui, sans-serif';
      ctx.fillStyle = '#fbbf24';
      ctx.fillText('BOSS', 0, -rad * 1.32);
    }

    // HP & Mana bars (during combat or when requested)
    if (o.showBars) {
      const bw = rad * 1.65;
      const bh = 5;
      const bx = -bw / 2;
      const by = rad * 0.68;
      ctx.fillStyle = 'rgba(6,10,20,0.85)';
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
        ctx.arc(-rad * 0.55 + i * 7, rad * 0.45, 3.2, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
      }
    }

    ctx.restore();
  }

  // Visual effects manager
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
        maxR: star === 3 ? 68 : 48, t: 0, dur: 0.85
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
          ctx.fillStyle = v.color;
          ctx.beginPath();
          ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
          ctx.fill();
        } else if (v.kind === 'bolt' || v.kind === 'leap') {
          ctx.globalAlpha = 1 - p;
          ctx.strokeStyle = v.color;
          ctx.lineWidth = v.kind === 'bolt' ? 3 : 2.5;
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
          ctx.lineWidth = v.kind === 'merge' ? 4 : 2.5;
          ctx.beginPath();
          ctx.arc(v.x, v.y, v.maxR * p, 0, Math.PI * 2);
          ctx.stroke();
          if (v.kind === 'merge') {
            ctx.font = '900 15px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillStyle = v.color;
            ctx.fillText(v.star === 3 ? '★★★ ASCENDED!' : '★★ MERGE!', v.x, v.y - 18 - p * 26);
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
    ctx.clearRect(0, 0, width, height);

    // Subtle sky-forge background gradient
    const bg = ctx.createLinearGradient(0, 0, 0, height);
    bg.addColorStop(0, state.isBoss ? '#221024' : '#0f172a');
    bg.addColorStop(0.5, '#131d36');
    bg.addColorStop(1, '#0b1224');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    // Draw hex grid
    for (let r = 0; r < S.ROWS; r++) {
      const isPlayerSide = r >= 4;
      for (let c = 0; c < S.COLS; c++) {
        const pt = hexCenter(layout, c, r);
        drawHexPath(ctx, pt.x, pt.y, R - 2);
        const isHover = state.hoverHex && state.hoverHex.c === c && state.hoverHex.r === r;
        const isValidDrop = state.showDrops && isPlayerSide;

        if (isHover && isPlayerSide) {
          ctx.fillStyle = 'rgba(56, 189, 248, 0.36)';
          ctx.strokeStyle = '#7dd3fc';
          ctx.lineWidth = 2.2;
        } else if (isPlayerSide) {
          ctx.fillStyle = isValidDrop ? 'rgba(30, 58, 108, 0.65)' : 'rgba(22, 36, 68, 0.72)';
          ctx.strokeStyle = isValidDrop ? 'rgba(110, 195, 255, 0.65)' : 'rgba(96, 165, 250, 0.28)';
          ctx.lineWidth = 1.2;
        } else {
          ctx.fillStyle = state.isBoss ? 'rgba(58, 22, 38, 0.62)' : 'rgba(38, 24, 44, 0.58)';
          ctx.strokeStyle = state.isBoss ? 'rgba(251, 191, 36, 0.32)' : 'rgba(248, 113, 113, 0.22)';
          ctx.lineWidth = 1.1;
        }
        ctx.fill();
        ctx.stroke();
      }
    }

    // Center divider glow line
    const midY = (hexCenter(layout, 0, 3).y + hexCenter(layout, 0, 4).y) / 2;
    ctx.strokeStyle = state.isBoss ? 'rgba(251,191,36,0.45)' : 'rgba(148,163,184,0.22)';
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
      drawTroopSprite(ctx, u.troopId, pt.x, pt.y, R * 0.68, {
        star: u.star,
        team: u.team,
        isBoss: u.isBoss,
        bossPal: u.bossPal,
        showBars: state.inCombat,
        hp: u.hp, maxHp: u.maxHp, shield: u.shield, mana: u.mana, manaMax: u.manaMax,
        stunT: u.stunT, burnT: u.burnT, hitFlash: u.hitFlash, castFlash: u.castFlash,
        items: u.items
      });
    }

    // Drag ghost on top
    if (state.dragGhost) {
      drawTroopSprite(ctx, state.dragGhost.troopId, state.dragGhost.x, state.dragGhost.y, R * 0.78, {
        star: state.dragGhost.star,
        team: 'player',
        items: state.dragGhost.items
      });
    }
  }

  // Render a small troop portrait dataURL or canvas for shop/bench cards
  function drawMiniPortrait(canvas, troopId, star) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    drawTroopSprite(ctx, troopId, w / 2, h * 0.56, Math.min(w, h) * 0.34, { star: star || 1 });
  }

  root.RFT_ART = { computeLayout, hexCenter, pixelToHex, drawTroopSprite, drawMiniPortrait, renderArena, VFX };
})(typeof window !== 'undefined' ? window : globalThis);
