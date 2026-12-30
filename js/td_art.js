(function(root) {
  'use strict';

  const D = root.RFT_DATA;
  const TD = root.RFT_TD_DATA;
  const A = root.RFT_ART;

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
    constructor() { this.items = []; }
    ingest(events, lay) {
      for (const ev of events) {
        if (ev.type === 'dmg') {
          const pt = cellCenter(lay, ev.x, ev.y);
          this.items.push({ kind: 'dmg', x: pt.x + (Math.random() - 0.5) * 12, y: pt.y - 10, val: ev.val, crit: ev.crit, t: 0, dur: 0.62 });
        } else if (ev.type === 'proj' || ev.type === 'bolt') {
          const a = cellCenter(lay, ev.x1, ev.y1), b = cellCenter(lay, ev.x2, ev.y2);
          this.items.push({ kind: ev.type, x1: a.x, y1: a.y, x2: b.x, y2: b.y, color: ev.color, t: 0, dur: 0.18 });
        } else if (ev.type === 'nova' || ev.type === 'die') {
          const pt = cellCenter(lay, ev.x, ev.y);
          this.items.push({ kind: ev.type, x: pt.x, y: pt.y, color: ev.color, maxR: (ev.radius || 0.7) * lay.cell, t: 0, dur: 0.30 });
        }
      }
    }
    spawnMerge(lay, slotIdx, tier) {
      const [c, r] = TD.TD_SLOTS[slotIdx];
      const pt = cellCenter(lay, c, r);
      const td = TD.TD_TIERS[tier];
      this.items.push({ kind: 'merge', x: pt.x, y: pt.y, tier, color: td.color, label: tier === 4 ? '🔴 RED ASCENDED!' : (td.name.toUpperCase() + ' MERGE!'), maxR: lay.cell * (tier === 4 ? 1.5 : 1.1), t: 0, dur: 0.95 });
    }
    stepAndDraw(ctx, dt) {
      for (let i = this.items.length - 1; i >= 0; i--) {
        const v = this.items[i];
        v.t += dt;
        if (v.t >= v.dur) { this.items.splice(i, 1); continue; }
        const p = v.t / v.dur;
        ctx.save();
        if (v.kind === 'proj') {
          const cx = v.x1 + (v.x2 - v.x1) * p, cy = v.y1 + (v.y2 - v.y1) * p;
          ctx.fillStyle = v.color;
          ctx.beginPath(); ctx.arc(cx, cy, 4, 0, Math.PI * 2); ctx.fill();
        } else if (v.kind === 'bolt') {
          ctx.globalAlpha = 1 - p;
          ctx.strokeStyle = v.color; ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(v.x1, v.y1);
          ctx.lineTo((v.x1 + v.x2) / 2 + (Math.random() - 0.5) * 10, (v.y1 + v.y2) / 2 + (Math.random() - 0.5) * 10);
          ctx.lineTo(v.x2, v.y2);
          ctx.stroke();
        } else if (v.kind === 'nova' || v.kind === 'die' || v.kind === 'merge') {
          ctx.globalAlpha = 1 - p;
          ctx.strokeStyle = v.color;
          ctx.lineWidth = v.kind === 'merge' ? 4 : 2;
          ctx.beginPath(); ctx.arc(v.x, v.y, v.maxR * p, 0, Math.PI * 2); ctx.stroke();
          if (v.kind === 'merge') {
            ctx.font = '900 13px system-ui, sans-serif'; ctx.textAlign = 'center';
            ctx.fillStyle = '#0b1020'; ctx.fillText(v.label, v.x + 1, v.y - 16 - p * 22 + 1);
            ctx.fillStyle = v.color; ctx.fillText(v.label, v.x, v.y - 16 - p * 22);
          }
        } else if (v.kind === 'dmg') {
          ctx.globalAlpha = 1 - p * 0.85;
          ctx.font = (v.crit ? '900 13px' : '800 11px') + ' system-ui, sans-serif';
          ctx.textAlign = 'center';
          const txt = v.crit ? v.val + '!' : '' + v.val;
          ctx.fillStyle = '#0b1020'; ctx.fillText(txt, v.x + 1, v.y - p * 18 + 1);
          ctx.fillStyle = v.crit ? '#ffd447' : '#f8fafc'; ctx.fillText(txt, v.x, v.y - p * 18);
        }
        ctx.restore();
      }
    }
  }

  function renderTdArena(ctx, lay, st) {
    const { width, height, cell } = lay;
    const now = performance.now() / 1000;
    ctx.clearRect(0, 0, width, height);

    // Background
    const bg = ctx.createLinearGradient(0, 0, 0, height);
    bg.addColorStop(0, st.isBoss ? '#241026' : '#0d152a');
    bg.addColorStop(1, '#091020');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    // Draw winding road path
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    TD.TD_PATH.forEach(([c, r], idx) => {
      const pt = cellCenter(lay, c, r);
      if (idx === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.strokeStyle = 'rgba(30, 41, 70, 0.95)';
    ctx.lineWidth = cell * 0.72;
    ctx.stroke();
    ctx.strokeStyle = st.isBoss ? 'rgba(255, 77, 109, 0.35)' : 'rgba(96, 165, 250, 0.28)';
    ctx.lineWidth = cell * 0.56;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 8]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Void Rift Entrance (0,0) & Skyforge Core (6,7)
    const startPt = cellCenter(lay, 0, 0);
    const endPt = cellCenter(lay, 6, 7);
    ctx.save();
    ctx.fillStyle = 'rgba(192, 132, 252, 0.35)';
    ctx.beginPath(); ctx.arc(startPt.x, startPt.y, cell * 0.42, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#c084fc'; ctx.lineWidth = 2; ctx.stroke();
    ctx.font = '800 11px system-ui'; ctx.fillStyle = '#f3e8ff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('RIFT', startPt.x, startPt.y);

    ctx.fillStyle = 'rgba(255, 212, 71, 0.28)';
    ctx.beginPath(); ctx.arc(endPt.x, endPt.y, cell * 0.46, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#ffd447'; ctx.lineWidth = 2.4; ctx.stroke();
    ctx.fillStyle = '#fef08a'; ctx.fillText('CORE', endPt.x, endPt.y);
    ctx.restore();

    // Selected hero range ring
    const selSlot = st.selectedSlot;
    if (selSlot >= 0 && st.run.slots[selSlot] && st.selStats) {
      const [sc, sr] = TD.TD_SLOTS[selSlot];
      const pt = cellCenter(lay, sc, sr);
      ctx.save();
      ctx.fillStyle = 'rgba(103, 232, 249, 0.08)';
      ctx.strokeStyle = 'rgba(103, 232, 249, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, st.selStats.range * cell, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.restore();
    }

    // Draw 18 Build Tiles & Heroes
    const activeHero = (st.dragSlot >= 0 ? st.run.slots[st.dragSlot] : (selSlot >= 0 ? st.run.slots[selSlot] : null));
    for (let i = 0; i < TD.TD_SLOTS.length; i++) {
      const [c, r] = TD.TD_SLOTS[i];
      const pt = cellCenter(lay, c, r);
      const h = st.run.slots[i];
      const pad = 3;
      const bx = lay.offX + c * cell + pad;
      const by = lay.offY + r * cell + pad;
      const bw = cell - pad * 2;

      const isMergeMatch = activeHero && h && i !== st.dragSlot && i !== selSlot && h.troopId === activeHero.troopId && h.tier === activeHero.tier && h.tier < 4;
      const isHover = st.hoverSlot === i;

      // Pedestal / Rarity Frame
      roundRect(ctx, bx, by, bw, bw, 9);
      if (h && i !== st.dragSlot) {
        const td = TD.TD_TIERS[h.tier];
        ctx.fillStyle = td.bg;
        ctx.fill();
        if (h.tier >= 3 || isMergeMatch) {
          ctx.save();
          ctx.shadowColor = isMergeMatch ? '#4ade80' : td.glow;
          ctx.shadowBlur = h.tier === 4 ? (12 + Math.sin(now * 5) * 4) : 8;
          ctx.strokeStyle = isMergeMatch ? '#4ade80' : td.color;
          ctx.lineWidth = isMergeMatch ? 3 : (h.tier === 4 ? 3 : 2.2);
          ctx.stroke();
          ctx.restore();
        } else {
          ctx.strokeStyle = td.color;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      } else {
        ctx.fillStyle = isHover ? 'rgba(56,189,248,0.28)' : 'rgba(20, 32, 60, 0.78)';
        ctx.fill();
        ctx.strokeStyle = isHover ? '#67e8f9' : 'rgba(125, 175, 255, 0.28)';
        ctx.lineWidth = isHover ? 2 : 1.2;
        ctx.stroke();
      }

      if (selSlot === i) {
        roundRect(ctx, bx - 2, by - 2, bw + 4, bw + 4, 10);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // Draw Hero sprite inside frame
      if (h && i !== st.dragSlot) {
        const td = TD.TD_TIERS[h.tier];
        A.drawTroopSprite(ctx, h.troopId, pt.x, pt.y + 3, cell * 0.34, { star: 0 });
        // Clear color tier gem dot in top-left & power-up count in top-right
        ctx.fillStyle = td.color;
        ctx.beginPath(); ctx.arc(bx + 7, by + 7, 4.5, 0, Math.PI * 2); ctx.fill();
        const puN = (st.run.powerUps[h.troopId] || []).length;
        if (puN > 0) {
          ctx.font = '900 10px system-ui'; ctx.textAlign = 'right'; ctx.textBaseline = 'top';
          ctx.fillStyle = '#fef08a'; ctx.fillText('+' + puN, bx + bw - 3, by + 2);
        }
        if (isMergeMatch) {
          ctx.font = '900 9px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
          ctx.fillStyle = '#4ade80'; ctx.fillText('MERGE', pt.x, by + bw - 1);
        }
      }
    }

    // Draw Enemies
    const enemies = st.enemies || [];
    let activeBoss = null;
    for (const e of enemies) {
      if (!e.alive) continue;
      if (e.isBoss) activeBoss = e;
      const pt = cellCenter(lay, e.x, e.y);
      const rad = e.isBoss ? cell * 0.40 : (e.mini ? cell * 0.19 : cell * 0.27);
      ctx.save();
      if (e.flying) {
        ctx.fillStyle = 'rgba(0,0,0,0.4)';
        ctx.beginPath(); ctx.ellipse(pt.x, pt.y + rad * 0.9, rad * 0.7, rad * 0.3, 0, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = e.color;
      ctx.strokeStyle = e.stunT > 0 ? '#67e8f9' : (e.burnT > 0 ? '#ff7b47' : '#0b1020');
      ctx.lineWidth = e.isBoss ? 3 : 1.8;
      ctx.beginPath(); ctx.arc(pt.x, pt.y - (e.flying ? 5 : 0), rad, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

      if (e.shield > 0) {
        ctx.strokeStyle = '#67e8f9'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(pt.x, pt.y - (e.flying ? 5 : 0), rad + 3, 0, Math.PI * 2); ctx.stroke();
      }

      ctx.font = `900 ${Math.max(10, Math.round(rad * 1.05))}px system-ui`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#0b1020';
      ctx.fillText(e.icon, pt.x, pt.y - (e.flying ? 5 : 0));

      // HP bar
      const bw = rad * 2.2, bh = 4;
      const hx = pt.x - bw / 2, hy = pt.y - rad - 8;
      ctx.fillStyle = 'rgba(6,10,20,0.85)';
      ctx.fillRect(hx - 1, hy - 1, bw + 2, bh + 2);
      ctx.fillStyle = e.isBoss ? '#ff4d6d' : '#ef4444';
      ctx.fillRect(hx, hy, bw * Math.max(0, e.hp / e.maxHp), bh);
      if (e.shield > 0 && e.maxShield > 0) {
        ctx.fillStyle = '#67e8f9';
        ctx.fillRect(hx, hy - 2.5, bw * Math.max(0, e.shield / e.maxShield), 2);
      }
      ctx.restore();
    }

    // Boss HP Bar across top of arena
    if (activeBoss) {
      const bw = width - 36, bh = 16, bx = 18, by = 8;
      ctx.save();
      roundRect(ctx, bx, by, bw, bh, 8);
      ctx.fillStyle = 'rgba(11,16,32,0.88)'; ctx.fill();
      ctx.strokeStyle = '#ff4d6d'; ctx.lineWidth = 1.6; ctx.stroke();
      roundRect(ctx, bx + 2, by + 2, (bw - 4) * Math.max(0, activeBoss.hp / activeBoss.maxHp), bh - 4, 6);
      ctx.fillStyle = '#ff4d6d'; ctx.fill();
      ctx.font = '900 11px system-ui'; ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(`👑 ${activeBoss.bossName}  ${Math.ceil(activeBoss.hp)} / ${activeBoss.maxHp}`, width / 2, by + bh / 2);
      ctx.restore();
    }

    // Drag ghost
    if (st.dragGhost) {
      const td = TD.TD_TIERS[st.dragGhost.tier];
      ctx.save();
      ctx.shadowColor = td.glow; ctx.shadowBlur = 12;
      roundRect(ctx, st.dragGhost.x - cell * 0.44, st.dragGhost.y - cell * 0.44, cell * 0.88, cell * 0.88, 10);
      ctx.fillStyle = td.bg; ctx.fill();
      ctx.strokeStyle = td.color; ctx.lineWidth = 2.6; ctx.stroke();
      ctx.restore();
      A.drawTroopSprite(ctx, st.dragGhost.troopId, st.dragGhost.x, st.dragGhost.y + 3, cell * 0.36, { star: 0 });
    }
  }

  root.RFT_TD_ART = { computeTdLayout, cellCenter, pixelToSlot, renderTdArena, TdVFX };
})(typeof window !== 'undefined' ? window : globalThis);
