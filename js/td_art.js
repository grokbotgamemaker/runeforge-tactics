(function(root) {
  'use strict';

  const D = root.RFT_DATA;
  const TD = root.RFT_TD_DATA;
  const A = root.RFT_ART;

  // Precomputed starfield for zero-alloc 60fps sky-island backdrop
  const BG_STARS = [];
  for (let i = 0; i < 48; i++) {
    BG_STARS.push({
      rx: ((i * 67 + 13) % 100) / 100,
      ry: ((i * 43 + 23) % 100) / 100,
      sz: (i % 4 === 0) ? 2.0 : 1.2,
      ph: i * 0.91
    });
  }

  function computeTdLayout(width, height) {
    const padX = 10, padY = 10;
    const cell = Math.floor(Math.min((width - padX * 2) / TD.TD_COLS, (height - padY * 2) / TD.TD_ROWS));
    const gridW = cell * TD.TD_COLS;
    const gridH = cell * TD.TD_ROWS;
    const offX = Math.floor((width - gridW) / 2);
    const offY = Math.floor((height - gridH) / 2);
    return { cell, offX, offY, gridW, gridH, width, height };
  }

  function cellCenter(lay, c, r) {
    return { x: lay.offX + (c + 0.5) * lay.cell, y: lay.offY + (r + 0.5) * lay.cell };
  }

  function pixelToSlot(lay, px, py) {
    let best = -1, bestD = lay.cell * 0.65;
    for (let i = 0; i < TD.TD_SLOTS.length; i++) {
      const [c, r] = TD.TD_SLOTS[i];
      const pt = cellCenter(lay, c, r);
      const d = Math.hypot(px - pt.x, py - pt.y);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  class TdVFX {
    constructor() {
      this.items = [];
      // Per-slot attack lunge animation state (0..18)
      this.slotAnim = new Array(TD.TD_SLOTS.length).fill(null);
    }

    _triggerSlotAnim(slot, dx, dy, ability) {
      if (slot === undefined || slot < 0 || slot >= this.slotAnim.length) return;
      const len = Math.hypot(dx, dy) || 1;
      this.slotAnim[slot] = { t: 1.0, dx: dx / len, dy: dy / len, ability: !!ability };
    }

    ingest(events, lay) {
      for (const ev of events) {
        if (ev.type === 'dmg') {
          this._width = lay.width;
          const pt = cellCenter(lay, ev.x, ev.y);
          // Impact particles (cheap, capped)
          if (this.items.length < 220) {
            const n = ev.crit ? 5 : 3;
            for (let k = 0; k < n; k++) {
              const ang = Math.random() * Math.PI * 2, spd = lay.cell * (0.6 + Math.random() * 0.9);
              this.items.push({ kind: 'spark', x: pt.x, y: pt.y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd - lay.cell * 0.4, color: ev.crit ? '#fde68a' : '#f8fafc', sz: ev.crit ? 2.6 : 1.8, t: 0, dur: 0.28 });
            }
          }
          if (root.RFT_FX && root.RFT_FX.damageNumbers === false) continue;
          // Keep readable: merge rapid hits on the same enemy into one rising number
          const nowMs = performance.now();
          const prev = this._dmgByEnemy && ev.id !== undefined ? this._dmgByEnemy.get(ev.id) : null;
          if (prev && this.items.includes(prev) && nowMs - prev.born < 280) {
            prev.val += ev.val; prev.t = Math.min(prev.t, 0.16);
            if (ev.crit) { prev.crit = true; prev.dur = 0.85; }
            continue;
          }
          const live = this.items.filter(v => v.kind === 'dmg').length;
          if (live >= 14 && !ev.crit) continue;
          const item = { kind: 'dmg', x: pt.x + (Math.random() - 0.5) * 12, y: pt.y - Math.max(22, lay.cell * 0.48), val: ev.val, crit: ev.crit, t: 0, dur: ev.crit ? 0.85 : 0.62, born: nowMs };
          this.items.push(item);
          if (ev.id !== undefined) { this._dmgByEnemy = this._dmgByEnemy || new Map(); this._dmgByEnemy.set(ev.id, item); }
        } else if (ev.type === 'proj' || ev.type === 'bolt') {
          const a = cellCenter(lay, ev.x1, ev.y1), b = cellCenter(lay, ev.x2, ev.y2);
          this._triggerSlotAnim(ev.slot, b.x - a.x, b.y - a.y, ev.ability);
          const shape = ev.shape || 'orb';
          this.items.push({
            kind: ev.type, shape, tier: ev.tier || 1,
            x1: a.x, y1: a.y, x2: b.x, y2: b.y,
            color: ev.color || '#67e8f9', t: 0, dur: ev.type === 'bolt' ? 0.22 : 0.19
          });
          // Spawn matching impact flash/slash at target
          this.items.push({
            kind: 'impact', shape, x: b.x, y: b.y, ang: Math.atan2(b.y - a.y, b.x - a.x),
            color: ev.color || '#67e8f9', t: -0.10, dur: 0.24
          });
        } else if (ev.type === 'nova' || ev.type === 'die') {
          const pt = cellCenter(lay, ev.x, ev.y);
          this.items.push({ kind: ev.type, x: pt.x, y: pt.y, color: ev.color || '#fbbf24', maxR: (ev.radius || 0.72) * lay.cell, t: 0, dur: 0.34 });
        }
      }
    }

    spawnConfetti(lay, count) {
      const cols = ['#fbbf24', '#f472b6', '#5eead4', '#a78bfa', '#f87171', '#fef08a', '#38bdf8'];
      const W = lay.width || (lay.offX * 2 + lay.gridW);
      for (let k = 0; k < (count || 70); k++) {
        this.items.push({ kind: 'confetti', x: Math.random() * W, y: -10 - Math.random() * 80, vx: (Math.random() - 0.5) * 60, vy: 40 + Math.random() * 80, rot: Math.random() * 6, sz: 3 + Math.random() * 3, color: cols[k % cols.length], t: 0, dur: 2.6 + Math.random() });
      }
    }

    spawnSummon(lay, slotIdx, tier) {
      const [c, r] = TD.TD_SLOTS[slotIdx];
      const pt = cellCenter(lay, c, r);
      const td = TD.TD_TIERS[tier] || TD.TD_TIERS[1];
      this.items.push({ kind: 'nova', x: pt.x, y: pt.y, color: td.color, maxR: lay.cell * 0.8, t: 0, dur: 0.4 });
    }

    spawnMerge(lay, slotIdx, tier) {
      this._width = lay.width;
      const [c, r] = TD.TD_SLOTS[slotIdx];
      const pt = cellCenter(lay, c, r);
      const td = TD.TD_TIERS[tier];
      this.items.push({ kind: 'shock', x: pt.x, y: pt.y, color: td.color, maxR: lay.cell * (tier >= 4 ? 2.4 : 1.7), t: 0, dur: 0.5 });
      this.items.push({
        kind: 'merge', x: pt.x, y: pt.y, tier, color: td.color,
        label: tier === 4 ? '🔴 RED ASCENDED!' : (tier >= 5 ? ('✦ ' + td.name.toUpperCase() + '! FREE POWER-UP?').replace(' FREE POWER-UP?', TD.MILESTONE_TIERS.includes(tier) ? ' FREE POWER-UP!' : '') : (td.name.toUpperCase() + ' MERGE!')),
        maxR: lay.cell * (tier === 4 ? 1.8 : 1.25), t: 0, dur: 1.05
      });
      // Burst sparks
      const n = tier >= 5 ? 22 : (tier === 4 ? 18 : 12);
      for (let k = 0; k < n; k++) {
        const ang = (Math.PI * 2 * k) / n + Math.random() * 0.3;
        const spd = lay.cell * (1.1 + Math.random() * 1.1);
        this.items.push({
          kind: 'spark', x: pt.x, y: pt.y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd,
          color: (tier === 4 && k % 2 === 0) ? '#fef08a' : td.color, sz: tier === 4 ? 3.5 : 2.6, t: 0, dur: 0.55
        });
      }
    }

    stepSlotAnims(dt) {
      for (let i = 0; i < this.slotAnim.length; i++) {
        const a = this.slotAnim[i];
        if (!a) continue;
        a.t -= dt / 0.19;
        if (a.t <= 0) this.slotAnim[i] = null;
      }
    }

    stepAndDraw(ctx, dt) {
      this.stepSlotAnims(dt);
      for (let i = this.items.length - 1; i >= 0; i--) {
        const v = this.items[i];
        v.t += dt;
        if (v.t < 0) continue; // delayed impact
        if (v.t >= v.dur) { this.items.splice(i, 1); continue; }
        const p = v.t / v.dur;
        ctx.save();
        if (v.kind === 'proj') {
          const cx = v.x1 + (v.x2 - v.x1) * p, cy = v.y1 + (v.y2 - v.y1) * p;
          const tx = v.x1 + (v.x2 - v.x1) * Math.max(0, p - 0.32);
          const ty = v.y1 + (v.y2 - v.y1) * Math.max(0, p - 0.32);
          const ang = Math.atan2(v.y2 - v.y1, v.x2 - v.x1);
          if (v.shape === 'bow' || v.shape === 'lance') {
            // Sleek feathered arrow / radiant lance streak
            ctx.strokeStyle = v.color;
            ctx.lineWidth = v.shape === 'lance' ? 3.4 : 2.4;
            ctx.lineCap = 'round';
            ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(cx, cy); ctx.stroke();
            ctx.translate(cx, cy); ctx.rotate(ang);
            ctx.fillStyle = '#ffffff';
            ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(-4, -3); ctx.lineTo(-4, 3); ctx.closePath(); ctx.fill();
          } else if (v.shape === 'dagger') {
            // Spinning shadow/ember blade arc
            ctx.translate(cx, cy); ctx.rotate(ang + p * 8);
            ctx.strokeStyle = v.color; ctx.lineWidth = 2.6;
            ctx.beginPath(); ctx.arc(0, 0, 6, -1.1, 1.1); ctx.stroke();
            ctx.fillStyle = '#ffffff';
            ctx.beginPath(); ctx.moveTo(7, 0); ctx.lineTo(-3, -2.5); ctx.lineTo(-3, 2.5); ctx.closePath(); ctx.fill();
          } else {
            // Arcane orb / heavy hammer comet with glowing tail
            ctx.strokeStyle = v.color; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.globalAlpha = 0.65;
            ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(cx, cy); ctx.stroke();
            ctx.globalAlpha = 1;
            ctx.fillStyle = v.color;
            ctx.beginPath(); ctx.arc(cx, cy, v.tier >= 3 ? 5.5 : 4.3, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.beginPath(); ctx.arc(cx, cy, 2.2, 0, Math.PI * 2); ctx.fill();
          }
        } else if (v.kind === 'bolt') {
          ctx.globalAlpha = 1 - p;
          const mid1x = v.x1 + (v.x2 - v.x1) * 0.35 + (Math.random() - 0.5) * 11;
          const mid1y = v.y1 + (v.y2 - v.y1) * 0.35 + (Math.random() - 0.5) * 11;
          const mid2x = v.x1 + (v.x2 - v.x1) * 0.68 + (Math.random() - 0.5) * 11;
          const mid2y = v.y1 + (v.y2 - v.y1) * 0.68 + (Math.random() - 0.5) * 11;
          ctx.strokeStyle = v.color; ctx.lineWidth = 4.2; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(v.x1, v.y1); ctx.lineTo(mid1x, mid1y); ctx.lineTo(mid2x, mid2y); ctx.lineTo(v.x2, v.y2); ctx.stroke();
          ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.6;
          ctx.stroke();
        } else if (v.kind === 'impact') {
          ctx.globalAlpha = 1 - p;
          ctx.translate(v.x, v.y);
          if (v.shape === 'dagger' || v.shape === 'lance') {
            ctx.rotate(v.ang);
            ctx.strokeStyle = v.color; ctx.lineWidth = 2.4;
            const len = 7 + p * 8;
            ctx.beginPath(); ctx.moveTo(-len, -len * 0.5); ctx.lineTo(len, len * 0.5); ctx.stroke();
            ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.4;
            ctx.beginPath(); ctx.moveTo(-len * 0.7, len * 0.5); ctx.lineTo(len * 0.7, -len * 0.5); ctx.stroke();
          } else {
            ctx.strokeStyle = v.color; ctx.lineWidth = 2.2 * (1 - p) + 0.6;
            ctx.beginPath(); ctx.arc(0, 0, 4 + p * 12, 0, Math.PI * 2); ctx.stroke();
          }
        } else if (v.kind === 'shock') {
          ctx.globalAlpha = (1 - p) * 0.9;
          ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.5 * (1 - p) + 0.5;
          ctx.beginPath(); ctx.arc(v.x, v.y, v.maxR * (0.2 + p * 0.8), 0, Math.PI * 2); ctx.stroke();
          ctx.strokeStyle = v.color; ctx.lineWidth = 5 * (1 - p) + 1;
          ctx.beginPath(); ctx.arc(v.x, v.y, v.maxR * p, 0, Math.PI * 2); ctx.stroke();
        } else if (v.kind === 'confetti') {
          ctx.globalAlpha = 1 - p * p;
          const cx2 = v.x + v.vx * v.t, cy2 = v.y + v.vy * v.t + 140 * v.t * v.t;
          ctx.translate(cx2, cy2); ctx.rotate(v.rot + v.t * 6);
          ctx.fillStyle = v.color; ctx.fillRect(-v.sz, -v.sz * 0.5, v.sz * 2, v.sz);
        } else if (v.kind === 'spark') {
          ctx.globalAlpha = 1 - p;
          const sx = v.x + v.vx * v.t * (1 - p * 0.4);
          const sy = v.y + v.vy * v.t * (1 - p * 0.4);
          ctx.fillStyle = v.color;
          ctx.beginPath(); ctx.arc(sx, sy, v.sz * (1 - p * 0.5), 0, Math.PI * 2); ctx.fill();
        } else if (v.kind === 'nova' || v.kind === 'die' || v.kind === 'merge') {
          ctx.globalAlpha = 1 - p;
          if (v.kind === 'merge') {
            // Radial light flash + double expanding ring
            const grad = ctx.createRadialGradient(v.x, v.y, 2, v.x, v.y, v.maxR * p);
            grad.addColorStop(0, 'rgba(255,255,255,0.55)');
            grad.addColorStop(0.5, v.color);
            grad.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = grad;
            ctx.beginPath(); ctx.arc(v.x, v.y, v.maxR * p, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.arc(v.x, v.y, v.maxR * p * 0.75, 0, Math.PI * 2); ctx.stroke();
          }
          ctx.strokeStyle = v.color;
          ctx.lineWidth = v.kind === 'merge' ? 4.5 : 2.6;
          ctx.beginPath(); ctx.arc(v.x, v.y, v.maxR * p, 0, Math.PI * 2); ctx.stroke();
          if (v.kind === 'merge') {
            ctx.globalAlpha = Math.min(1, (1 - p) * 1.4);
            ctx.font = '900 13px system-ui, sans-serif'; ctx.textAlign = 'center';
            ctx.lineWidth = 3; ctx.strokeStyle = '#0b1020'; ctx.lineJoin = 'round';
            const lh = ctx.measureText(v.label).width / 2 + 4;
            const lx = Math.max(lh, Math.min((this._width || 10000) - lh, v.x));
            const ly = v.y - 32 - p * 26;
            ctx.strokeText(v.label, lx, ly);
            ctx.fillStyle = v.tier === 4 ? '#fef08a' : v.color; ctx.fillText(v.label, lx, ly);
          }
        } else if (v.kind === 'dmg') {
          ctx.globalAlpha = p > 0.6 ? 1 - (p - 0.6) / 0.4 : 1;
          const pop = v.crit ? 1 + Math.max(0, 0.25 - p) * 1.6 : 1;
          ctx.font = (v.crit ? '900 ' + Math.round(19 * pop) + 'px' : '800 13px') + ' system-ui, sans-serif';
          ctx.textAlign = 'center';
          const txt = v.crit ? v.val + '!' : '' + v.val;
          const yy = v.y - p * (v.crit ? 30 : 22) - (v.crit ? 12 : 0);
          const half = ctx.measureText(txt).width / 2 + 4;
          const maxX = (this._width || 10000) - half;
          const xx = Math.max(half, Math.min(maxX, v.x));
          ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(8,10,24,0.9)'; ctx.lineJoin = 'round';
          ctx.strokeText(txt, xx, yy);
          ctx.fillStyle = v.crit ? '#fb923c' : '#f8fafc'; ctx.fillText(txt, xx, yy);
          if (v.crit) { ctx.fillStyle = '#fde68a'; ctx.font = '900 9px system-ui'; ctx.fillText('CRIT', xx, yy - 17 * pop); }
        }
        ctx.restore();
      }
    }
  }

  // Draw clean, generic, easily readable enemy silhouette (plus imposing Boss!)
  function drawCleanEnemy(ctx, e, pt, rad, now) {
    const fy = e.flying ? -6 + Math.sin(now * 6 + e.id) * 2.5 : 0;
    const cy = pt.y + fy;

    // Ground shadow
    ctx.fillStyle = e.flying ? 'rgba(0,0,0,0.42)' : 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(pt.x, pt.y + rad * 0.82, rad * (e.flying ? 0.65 : 0.78), rad * 0.28, 0, 0, Math.PI * 2);
    ctx.fill();

    const outline = e.stunT > 0 ? '#67e8f9' : (e.burnT > 0 ? '#fb923c' : '#090d1a');
    ctx.strokeStyle = outline;
    ctx.lineWidth = e.isBoss ? 2.8 : 1.7;

    if (e.isBoss) {
      // Imposing crowned/horned dread-construct Boss
      const pulse = 0.75 + 0.25 * Math.sin(now * 5);
      const aura = ctx.createRadialGradient(pt.x, cy, rad * 0.2, pt.x, cy, rad * 1.45);
      aura.addColorStop(0, `rgba(255, 77, 109, ${0.42 * pulse})`);
      aura.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = aura;
      ctx.beginPath(); ctx.arc(pt.x, cy, rad * 1.45, 0, Math.PI * 2); ctx.fill();

      // Twin curved horns
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.moveTo(pt.x - rad * 0.55, cy - rad * 0.45);
      ctx.quadraticCurveTo(pt.x - rad * 1.15, cy - rad * 1.15, pt.x - rad * 0.35, cy - rad * 1.25);
      ctx.lineTo(pt.x - rad * 0.2, cy - rad * 0.65);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(pt.x + rad * 0.55, cy - rad * 0.45);
      ctx.quadraticCurveTo(pt.x + rad * 1.15, cy - rad * 1.15, pt.x + rad * 0.35, cy - rad * 1.25);
      ctx.lineTo(pt.x + rad * 0.2, cy - rad * 0.65);
      ctx.closePath(); ctx.fill(); ctx.stroke();

      // Heavy octagonal armored chassis
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI / 4) * i + Math.PI / 8;
        const rx = pt.x + Math.cos(a) * rad;
        const ry = cy + Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(rx, ry); else ctx.lineTo(rx, ry);
      }
      ctx.closePath();
      const bGrad = ctx.createRadialGradient(pt.x - rad * 0.2, cy - rad * 0.2, 2, pt.x, cy, rad);
      bGrad.addColorStop(0, '#ff4d6d');
      bGrad.addColorStop(0.65, '#9f1239');
      bGrad.addColorStop(1, '#3b0764');
      ctx.fillStyle = bGrad; ctx.fill(); ctx.stroke();

      // Glowing dread eyes
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.moveTo(pt.x - rad * 0.42, cy - rad * 0.14); ctx.lineTo(pt.x - rad * 0.12, cy - rad * 0.04); ctx.lineTo(pt.x - rad * 0.36, cy + rad * 0.08); ctx.closePath(); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(pt.x + rad * 0.42, cy - rad * 0.14); ctx.lineTo(pt.x + rad * 0.12, cy - rad * 0.04); ctx.lineTo(pt.x + rad * 0.36, cy + rad * 0.08); ctx.closePath(); ctx.fill();
    } else if (e.flying) {
      // Clean winged void glider
      ctx.fillStyle = '#7c3aed';
      ctx.beginPath();
      ctx.moveTo(pt.x, cy - rad * 0.7);
      ctx.lineTo(pt.x + rad * 1.25, cy - rad * 0.1);
      ctx.lineTo(pt.x + rad * 0.45, cy + rad * 0.45);
      ctx.lineTo(pt.x, cy + rad * 0.85);
      ctx.lineTo(pt.x - rad * 0.45, cy + rad * 0.45);
      ctx.lineTo(pt.x - rad * 1.25, cy - rad * 0.1);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#e9d5ff';
      ctx.beginPath(); ctx.arc(pt.x, cy, rad * 0.32, 0, Math.PI * 2); ctx.fill();
    } else if (e.type === 'fast' || e.mini) {
      // Sleek pointed speed dart
      ctx.fillStyle = e.color;
      ctx.beginPath();
      ctx.moveTo(pt.x + rad * 1.05, cy);
      ctx.lineTo(pt.x - rad * 0.75, cy - rad * 0.78);
      ctx.lineTo(pt.x - rad * 0.35, cy);
      ctx.lineTo(pt.x - rad * 0.75, cy + rad * 0.78);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath(); ctx.arc(pt.x + rad * 0.15, cy, rad * 0.24, 0, Math.PI * 2); ctx.fill();
    } else if (e.type === 'armored') {
      // Sturdy metallic hexagonal plate-drone
      ctx.fillStyle = '#64748b';
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i;
        const rx = pt.x + Math.cos(a) * rad * 1.05;
        const ry = cy + Math.sin(a) * rad * 1.05;
        if (i === 0) ctx.moveTo(rx, ry); else ctx.lineTo(rx, ry);
      }
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(pt.x, cy, rad * 0.52, 0, Math.PI * 2); ctx.stroke();
    } else if (e.splits > 0) {
      // Twin-core splitting bio-slime
      ctx.fillStyle = e.color;
      ctx.beginPath(); ctx.arc(pt.x - rad * 0.34, cy, rad * 0.68, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(pt.x + rad * 0.34, cy, rad * 0.68, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ecfeff';
      ctx.beginPath(); ctx.arc(pt.x - rad * 0.32, cy, rad * 0.18, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(pt.x + rad * 0.32, cy, rad * 0.18, 0, Math.PI * 2); ctx.fill();
    } else if (e.heals) {
      // Clean rose healer orb with crisp '+' cross
      ctx.fillStyle = e.color;
      ctx.beginPath(); ctx.arc(pt.x, cy, rad, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(pt.x - rad * 0.5, cy - rad * 0.16, rad, rad * 0.32);
      ctx.fillRect(pt.x - rad * 0.16, cy - rad * 0.5, rad * 0.32, rad);
    } else {
      // Clean generic crimson/cyan void orb
      const g = ctx.createRadialGradient(pt.x - rad * 0.25, cy - rad * 0.25, 1, pt.x, cy, rad);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.28, e.color);
      g.addColorStop(1, '#1e1b4b');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(pt.x, cy, rad, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    // Energy shield bubble
    if (e.shield > 0) {
      ctx.strokeStyle = '#67e8f9';
      ctx.lineWidth = 2.0;
      ctx.fillStyle = 'rgba(103, 232, 249, 0.16)';
      ctx.beginPath(); ctx.arc(pt.x, cy, rad + 3.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    // Clean readable HP & Shield bars
    const bw = rad * 2.35, bh = e.isBoss ? 5.5 : 4;
    const hx = pt.x - bw / 2, hy = cy - rad - (e.isBoss ? 12 : 8);
    ctx.fillStyle = 'rgba(5, 8, 18, 0.9)';
    ctx.fillRect(hx - 1, hy - 1, bw + 2, bh + 2);
    ctx.fillStyle = e.isBoss ? '#ff4d6d' : '#ef4444';
    ctx.fillRect(hx, hy, bw * Math.max(0, e.hp / e.maxHp), bh);
    if (e.shield > 0 && e.maxShield > 0) {
      ctx.fillStyle = '#67e8f9';
      ctx.fillRect(hx, hy - 2.6, bw * Math.max(0, e.shield / e.maxShield), 2.2);
    }
  }

  function renderTdArena(ctx, lay, st) {
    const { width, height, cell } = lay;
    const now = performance.now() / 1000;
    ctx.clearRect(0, 0, width, height);

    // 1. Rich Obsidian Sky-Island Backdrop + Nebula + Stars
    const bg = ctx.createRadialGradient(width * 0.5, height * 0.4, 24, width * 0.5, height * 0.5, Math.max(width, height) * 0.82);
    bg.addColorStop(0, st.isBoss ? '#30102b' : '#152548');
    bg.addColorStop(0.58, '#0c152b');
    bg.addColorStop(1, '#060a16');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    for (const s of BG_STARS) {
      const a = 0.18 + 0.25 * (0.5 + 0.5 * Math.sin(now * 1.9 + s.ph));
      ctx.fillStyle = `rgba(186, 230, 253, ${a.toFixed(2)})`;
      ctx.fillRect(s.rx * width, s.ry * height, s.sz, s.sz);
    }

    // 2. Sculpted Runic Stone Winding Road + Animated Flow Chevrons
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    TD.TD_PATH.forEach(([c, r], idx) => {
      const pt = cellCenter(lay, c, r);
      if (idx === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    // Outer dark bevel
    ctx.strokeStyle = 'rgba(4, 8, 20, 0.92)';
    ctx.lineWidth = cell * 0.80;
    ctx.stroke();
    // Carved stone surface
    ctx.strokeStyle = st.isBoss ? 'rgba(54, 24, 52, 0.92)' : 'rgba(26, 39, 68, 0.94)';
    ctx.lineWidth = cell * 0.68;
    ctx.stroke();
    // Inner glowing arcane lane
    ctx.strokeStyle = st.isBoss ? 'rgba(255, 77, 109, 0.26)' : 'rgba(56, 189, 248, 0.22)';
    ctx.lineWidth = cell * 0.44;
    ctx.stroke();
    // Animated flowing energy dashes
    ctx.strokeStyle = st.isBoss ? 'rgba(255, 130, 160, 0.36)' : 'rgba(125, 211, 252, 0.30)';
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 11]);
    ctx.lineDashOffset = -now * 24;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // 3. Swirling Void Rift (0,0) & Faceted Skyforge Core (6,7)
    const startPt = cellCenter(lay, 0, 0);
    const endPt = cellCenter(lay, 6, 7);
    ctx.save();
    // Void Rift vortex
    const rGrad = ctx.createRadialGradient(startPt.x, startPt.y, 2, startPt.x, startPt.y, cell * 0.50);
    rGrad.addColorStop(0, '#f0abfc');
    rGrad.addColorStop(0.45, 'rgba(168, 85, 247, 0.72)');
    rGrad.addColorStop(1, 'rgba(88, 28, 135, 0)');
    ctx.fillStyle = rGrad;
    ctx.beginPath(); ctx.arc(startPt.x, startPt.y, cell * 0.50, 0, Math.PI * 2); ctx.fill();
    ctx.save();
    ctx.translate(startPt.x, startPt.y);
    ctx.rotate(now * 1.8);
    ctx.strokeStyle = '#e879f9'; ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath(); ctx.arc(0, 0, cell * 0.36, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
    ctx.font = '900 10px system-ui'; ctx.fillStyle = '#fae8ff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('RIFT', startPt.x, startPt.y);

    // Skyforge Core crystal citadel
    const cPulse = 0.85 + 0.15 * Math.sin(now * 3.4);
    const cGrad = ctx.createRadialGradient(endPt.x, endPt.y, 2, endPt.x, endPt.y, cell * 0.56);
    cGrad.addColorStop(0, '#fef08a');
    cGrad.addColorStop(0.45, `rgba(251, 191, 36, ${0.55 * cPulse})`);
    cGrad.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = cGrad;
    ctx.beginPath(); ctx.arc(endPt.x, endPt.y, cell * 0.56, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 6;
      const rx = endPt.x + Math.cos(a) * cell * 0.40;
      const ry = endPt.y + Math.sin(a) * cell * 0.40;
      if (i === 0) ctx.moveTo(rx, ry); else ctx.lineTo(rx, ry);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(245, 158, 11, 0.34)'; ctx.fill();
    ctx.strokeStyle = '#ffd447'; ctx.lineWidth = 2.4; ctx.stroke();
    ctx.font = '900 10px system-ui'; ctx.fillStyle = '#fffbeb';
    ctx.fillText('CORE', endPt.x, endPt.y);
    ctx.restore();

    // 4. Selected Hero Range Ring
    const selSlot = st.selectedSlot;
    if (selSlot >= 0 && st.run.slots[selSlot] && st.selStats) {
      const [sc, sr] = TD.TD_SLOTS[selSlot];
      const pt = cellCenter(lay, sc, sr);
      ctx.save();
      ctx.fillStyle = 'rgba(103, 232, 249, 0.09)';
      ctx.strokeStyle = 'rgba(103, 232, 249, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 5]);
      ctx.beginPath(); ctx.arc(pt.x, pt.y, st.selStats.range * cell, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.setLineDash([]);
      const selHero = st.run.slots[selSlot];
      const role = TD.heroRole ? TD.heroRole(selHero.troopId) : null;
      if (role) {
        const rr = st.selStats.range * cell;
        const lx = pt.x, ly = Math.max(12, pt.y - rr - 8);
        ctx.font = '900 11px system-ui';
        const txt = `${role.icon} ${role.name} · ${role.range} range`;
        const tw = ctx.measureText(txt).width + 12;
        roundRect(ctx, lx - tw / 2, ly - 9, tw, 17, 8);
        ctx.fillStyle = 'rgba(8, 14, 30, 0.86)'; ctx.fill();
        ctx.strokeStyle = 'rgba(103, 232, 249, 0.7)'; ctx.lineWidth = 1; ctx.stroke();
        ctx.fillStyle = '#e0f2fe'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(txt, lx, ly);
      }
      ctx.restore();
    }

    // 5. Draw 18 Sculpted Build Pedestals & Retina Heroes
    const activeHero = (st.dragSlot >= 0 ? st.run.slots[st.dragSlot] : (selSlot >= 0 ? st.run.slots[selSlot] : null));
    const slotAnims = st.slotAnim || null;

    for (let i = 0; i < TD.TD_SLOTS.length; i++) {
      const [c, r] = TD.TD_SLOTS[i];
      const pt = cellCenter(lay, c, r);
      const h = st.run.slots[i];
      const pad = 2.5;
      const bx = lay.offX + c * cell + pad;
      const by = lay.offY + r * cell + pad;
      const bw = cell - pad * 2;

      const isMergeMatch = activeHero && h && i !== st.dragSlot && i !== selSlot && h.troopId === activeHero.troopId && h.tier === activeHero.tier && h.tier < TD.MAX_TIER;
      const isHover = st.hoverSlot === i;

      // Pedestal / Unmistakable Rarity Frame
      roundRect(ctx, bx, by, bw, bw, 10);
      if (h && i !== st.dragSlot) {
        const td = TD.TD_TIERS[h.tier];
        // Rich tier-gradient backing
        const tGrad = ctx.createLinearGradient(bx, by, bx, by + bw);
        if (h.tier === 1) { tGrad.addColorStop(0, 'rgba(56, 189, 248, 0.24)'); tGrad.addColorStop(1, 'rgba(12, 34, 64, 0.92)'); }
        else if (h.tier === 2) { tGrad.addColorStop(0, 'rgba(192, 132, 252, 0.30)'); tGrad.addColorStop(1, 'rgba(42, 18, 72, 0.94)'); }
        else if (h.tier === 3) { tGrad.addColorStop(0, 'rgba(255, 212, 71, 0.34)'); tGrad.addColorStop(1, 'rgba(72, 42, 10, 0.95)'); }
        else if (h.tier === 4) { tGrad.addColorStop(0, 'rgba(255, 77, 109, 0.44)'); tGrad.addColorStop(1, 'rgba(76, 12, 28, 0.96)'); }
        else if (h.tier === 5) { tGrad.addColorStop(0, 'rgba(94, 234, 212, 0.46)'); tGrad.addColorStop(0.5, 'rgba(124, 58, 237, 0.70)'); tGrad.addColorStop(1, 'rgba(30, 12, 60, 0.96)'); }
        else if (h.tier === 6) { tGrad.addColorStop(0, 'rgba(240, 249, 255, 0.55)'); tGrad.addColorStop(1, 'rgba(30, 58, 110, 0.96)'); }
        else { tGrad.addColorStop(0, 'rgba(253, 230, 138, 0.60)'); tGrad.addColorStop(0.5, 'rgba(219, 39, 119, 0.55)'); tGrad.addColorStop(1, 'rgba(49, 16, 60, 0.97)'); }
        ctx.fillStyle = tGrad;
        ctx.fill();

        ctx.save();
        if (h.tier >= 2 || isMergeMatch) {
          ctx.shadowColor = isMergeMatch ? '#4ade80' : td.glow;
          ctx.shadowBlur = h.tier >= 5 ? (18 + Math.sin(now * 5) * 5) : (h.tier === 4 ? (14 + Math.sin(now * 6) * 4) : (h.tier === 3 ? 10 : 6));
        }
        ctx.strokeStyle = isMergeMatch ? '#4ade80' : td.color;
        ctx.lineWidth = isMergeMatch ? 3.2 : (h.tier === 4 ? 3.2 : (h.tier === 3 ? 2.6 : (h.tier === 2 ? 2.2 : 1.9)));
        ctx.stroke();
        ctx.restore();

        // Tier-specific ornamental corner trim (makes T1 / T2 / T3 / T4 unmistakable!)
        if (h.tier === 2) {
          ctx.fillStyle = '#e879f9';
          ctx.fillRect(bx + 3, by + 3, 4, 4);
          ctx.fillRect(bx + bw - 7, by + bw - 7, 4, 4);
        } else if (h.tier === 3) {
          ctx.fillStyle = '#fef08a';
          const cr = 3.2;
          ctx.fillRect(bx + 2, by + 2, cr, cr);
          ctx.fillRect(bx + bw - 2 - cr, by + 2, cr, cr);
          ctx.fillRect(bx + 2, by + bw - 2 - cr, cr, cr);
          ctx.fillRect(bx + bw - 2 - cr, by + bw - 2 - cr, cr, cr);
        } else if (h.tier === 4) {
          // Mythic inner gold hairline border
          roundRect(ctx, bx + 2.5, by + 2.5, bw - 5, bw - 5, 8);
          ctx.strokeStyle = 'rgba(254, 240, 138, 0.72)';
          ctx.lineWidth = 1.2;
          ctx.stroke();
        } else if (h.tier >= 5) {
          // Prismatic / Celestial / Ascended: rotating gem corners + inner ring, more gems each tier
          const gems = h.tier === 5 ? 4 : (h.tier === 6 ? 6 : 8);
          const cols = h.tier === 5 ? ['#5eead4', '#a78bfa', '#f472b6', '#fde68a'] : (h.tier === 6 ? ['#f0f9ff', '#bae6fd', '#c4b5fd'] : ['#fde68a', '#f472b6', '#ffffff', '#5eead4']);
          const cxp = bx + bw / 2, cyp = by + bw / 2;
          for (let g = 0; g < gems; g++) {
            const a = now * (h.tier === 7 ? 1.2 : 0.7) + g * Math.PI * 2 / gems;
            const gx = cxp + Math.cos(a) * bw * 0.47, gy = cyp + Math.sin(a) * bw * 0.47;
            ctx.fillStyle = cols[g % cols.length];
            ctx.beginPath(); ctx.arc(gx, gy, h.tier === 7 ? 2.6 : 2.1, 0, Math.PI * 2); ctx.fill();
          }
          roundRect(ctx, bx + 2.5, by + 2.5, bw - 5, bw - 5, 8);
          ctx.strokeStyle = h.tier === 6 ? 'rgba(186, 230, 253, 0.85)' : (h.tier === 7 ? 'rgba(253, 230, 138, 0.9)' : 'rgba(167, 139, 250, 0.8)');
          ctx.lineWidth = 1.3;
          ctx.stroke();
        }
      } else {
        // Sculpted empty obsidian pedestal
        ctx.fillStyle = isHover ? 'rgba(56, 189, 248, 0.30)' : 'rgba(15, 25, 48, 0.84)';
        ctx.fill();
        ctx.strokeStyle = isHover ? '#67e8f9' : 'rgba(125, 175, 255, 0.24)';
        ctx.lineWidth = isHover ? 2.2 : 1.2;
        ctx.stroke();
        // Subtle inner runic socket
        ctx.strokeStyle = 'rgba(125, 175, 255, 0.12)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(pt.x, pt.y, bw * 0.26, 0, Math.PI * 2); ctx.stroke();
      }

      if (selSlot === i) {
        roundRect(ctx, bx - 2, by - 2, bw + 4, bw + 4, 11);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }

      // Draw Retina Hero Sprite inside frame with idle bob, attack lunge & tier upgrades!
      if (h && i !== st.dragSlot) {
        const td = TD.TD_TIERS[h.tier];
        const anim = slotAnims && slotAnims[i];
        A.drawTroopSprite(ctx, h.troopId, pt.x, pt.y + 3, cell * 0.45, {
          star: 0,
          tier: h.tier,
          now,
          phase: i * 0.87,
          atkAnim: anim ? anim.t : 0,
          atkDx: anim ? anim.dx : 0,
          atkDy: anim ? anim.dy : 0,
          castFlash: (anim && anim.ability && anim.t > 0.5) ? 1 : 0
        });

        // Clear tier gem pill in top-left
        ctx.fillStyle = '#090d1a';
        ctx.beginPath(); ctx.arc(bx + 7.5, by + 7.5, 5.2, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = td.color;
        ctx.beginPath(); ctx.arc(bx + 7.5, by + 7.5, 3.8, 0, Math.PI * 2); ctx.fill();

        const puN = (st.run.powerUps[h.troopId] || []).length;
        if (puN > 0) {
          ctx.font = '900 10px system-ui'; ctx.textAlign = 'right'; ctx.textBaseline = 'top';
          ctx.fillStyle = '#090d1a'; ctx.fillText('+' + puN, bx + bw - 2, by + 3);
          ctx.fillStyle = '#fef08a'; ctx.fillText('+' + puN, bx + bw - 3, by + 2);
        }
        if (isMergeMatch) {
          ctx.fillStyle = 'rgba(5, 46, 22, 0.86)';
          roundRect(ctx, bx + 4, by + bw - 13, bw - 8, 12, 4); ctx.fill();
          ctx.font = '900 9px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillStyle = '#4ade80'; ctx.fillText('MERGE', pt.x, by + bw - 7);
        }
      }
    }

    // 5b. Summoner spirits sitting on the path
    for (const sp of (st.spirits || [])) {
      const maxI = TD.TD_PATH.length - 1;
      const cp = Math.max(0, Math.min(maxI, sp.pos));
      const i0 = Math.floor(cp), i1 = Math.min(maxI, i0 + 1), f = cp - i0;
      const a0 = TD.TD_PATH[i0], a1 = TD.TD_PATH[i1];
      const pt = cellCenter(lay, a0[0] + (a1[0] - a0[0]) * f, a0[1] + (a1[1] - a0[1]) * f);
      const bob = Math.sin(now * 5 + sp.pos) * cell * 0.06;
      ctx.save();
      ctx.globalAlpha = Math.min(1, sp.life / 0.6) * 0.9;
      const g = ctx.createRadialGradient(pt.x, pt.y + bob, 1, pt.x, pt.y + bob, cell * 0.32);
      g.addColorStop(0, 'rgba(240,253,244,0.95)');
      g.addColorStop(0.5, 'rgba(134,239,172,0.75)');
      g.addColorStop(1, 'rgba(34,197,94,0.15)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(pt.x, pt.y + bob, cell * 0.36, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#14532d';
      ctx.beginPath(); ctx.arc(pt.x - cell * 0.06, pt.y + bob - cell * 0.02, cell * 0.025, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(pt.x + cell * 0.06, pt.y + bob - cell * 0.02, cell * 0.025, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#bbf7d0'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(pt.x, pt.y + bob, cell * 0.26, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }

    // 6. Draw Clean Generic Enemies + Imposing Bosses
    const enemies = st.enemies || [];
    let activeBoss = null;
    for (const e of enemies) {
      if (!e.alive) continue;
      if (e.isBoss) activeBoss = e;
      const pt = cellCenter(lay, e.x, e.y);
      const rad = e.isBoss ? cell * 0.40 : (e.mini ? cell * 0.18 : cell * 0.25);
      ctx.save();
      drawCleanEnemy(ctx, e, pt, rad, now);
      if (e.hitT > 0) {
        e.hitT -= 1 / 60;
        ctx.globalAlpha = Math.min(0.5, e.hitT / 0.12 * 0.5);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(pt.x, pt.y, rad * 0.95, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.restore();
    }

    // 7. Boss HP Bar across top of arena
    if (activeBoss) {
      const bw = width - 32, bh = 18, bx = 16, by = 8;
      ctx.save();
      roundRect(ctx, bx, by, bw, bh, 9);
      ctx.fillStyle = 'rgba(11, 16, 32, 0.92)'; ctx.fill();
      ctx.strokeStyle = '#ff4d6d'; ctx.lineWidth = 1.8; ctx.stroke();
      const frac = Math.max(0, activeBoss.hp / activeBoss.maxHp);
      if (frac > 0) {
        roundRect(ctx, bx + 2, by + 2, Math.max(8, (bw - 4) * frac), bh - 4, 7);
        const hpG = ctx.createLinearGradient(bx, by, bx + bw, by);
        hpG.addColorStop(0, '#e11d48');
        hpG.addColorStop(1, '#fb7185');
        ctx.fillStyle = hpG; ctx.fill();
      }
      ctx.font = '900 11px system-ui'; ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(`👑 ${activeBoss.bossName}  ${Math.ceil(activeBoss.hp)} / ${activeBoss.maxHp}`, width / 2, by + bh / 2);
      ctx.restore();
    }

    // 8. Drag Ghost
    if (st.dragGhost) {
      const td = TD.TD_TIERS[st.dragGhost.tier];
      ctx.save();
      ctx.shadowColor = td.glow; ctx.shadowBlur = 14;
      roundRect(ctx, st.dragGhost.x - cell * 0.46, st.dragGhost.y - cell * 0.46, cell * 0.92, cell * 0.92, 11);
      ctx.fillStyle = td.bg; ctx.fill();
      ctx.strokeStyle = td.color; ctx.lineWidth = 2.8; ctx.stroke();
      ctx.restore();
      A.drawTroopSprite(ctx, st.dragGhost.troopId, st.dragGhost.x, st.dragGhost.y + 3, cell * 0.47, { star: 0, tier: st.dragGhost.tier, now });
    }
  }

  root.RFT_TD_ART = { computeTdLayout, cellCenter, pixelToSlot, renderTdArena, TdVFX };
})(typeof window !== 'undefined' ? window : globalThis);
