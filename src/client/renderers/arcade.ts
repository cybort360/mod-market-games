import { COURSES, SEGMENT, TICK_HZ, VIEW, layoutOf, obstacleY, currentSpeed, type ArcadeState } from '../../game/games/arcade.ts';
import { I, icon, iconPath2D } from '../icons.ts';
import { h } from '../ui.ts';
import type { GameRenderer } from './types.ts';

/**
 * Canvas renderer + real-time controller. A fixed-timestep accumulator turns wall-clock frames
 * into 60 Hz `run` inputs; all movement, collision and scoring stay in the simulation.
 */
export const arcadeRenderer: GameRenderer = {
  mount(el, ctl, ctx) {
    const s0 = ctl.state as ArcadeState;
    el.innerHTML = `<div class="stack arcade"><div class="gameview arcadeview"><canvas width="${VIEW.width}" height="${VIEW.height}" aria-label="Volatility course. Use arrow keys, W and S, or the up and down buttons to steer."></canvas><div class="arc-banner" id="arc-banner" aria-hidden="true"></div></div>
      <div class="stats"><div class="stat"><small>Score</small><b id="arc-score">0</b></div><div class="stat"><small>Hull</small><b id="arc-hull">${s0.hull}</b></div><div class="stat"><small>Shards</small><b id="arc-shards">0</b></div><div class="stat"><small>Speed</small><b id="arc-speed">${Math.round(currentSpeed(s0))}</b></div><div class="stat"><small>Power-ups</small><b id="arc-power">—</b></div></div>
      <div class="track"><div class="bar" id="arc-progress" style="width:0%"></div></div>
      <div class="row"><button id="arc-start">Start run</button><button class="secondary hold" data-dir="-1" aria-label="Steer up">${icon(I.up)} Up</button><button class="secondary hold" data-dir="1" aria-label="Steer down">${icon(I.down)} Down</button><span class="muted" id="arc-message" role="status" aria-live="polite">${s0.endless ? 'Endless course: it never finishes and keeps speeding up — survive as long as you can.' : `${COURSES[s0.course].label} course · ${COURSES[s0.course].length} units.`}${s0.timeline ? ` Replaying ${s0.timeline.length} market days, one per 1,500 units.` : ''} Press Start, then hold ↑/↓ (or W/S). P or Esc pauses.</span></div>
      <div class="notice">Market-shaped course · density ${s0.params.density} · speed ${s0.params.speed} · volatility ${s0.params.intensity} · activity ${s0.params.events}. The same seed and conditions always produce the same course.</div></div>`;
    const canvas = h<HTMLCanvasElement>(el, 'canvas'), g = canvas.getContext('2d')!;
    const startBtn = h<HTMLButtonElement>(el, '#arc-start'), msg = h(el, '#arc-message'), banner = h(el, '#arc-banner');
    let playing = false, raf = 0, last = 0, acc = 0, disposed = false;
    const held = { up: false, down: false };
    let pointerY: number | null = null;
    let prevHull = s0.hull, prevShards = 0, prevEvent: string | null = null, prevShield = false;
    const C = ctx.highContrast
      ? { bg: '#000000', lane: '#666666', debris: '#ffffff', drifter: '#ffdd00', barrier: '#ff5577', ship: '#00e5ff', text: '#ffffff', shard: '#00ff88' }
      : { bg: '#0c0a1f', lane: '#3a2f7a', debris: '#7b66e0', drifter: '#e0407a', barrier: '#b49cff', ship: '#f5a524', text: '#ece7ff', shard: '#7fe7ff' };
    // Power-up glyphs are Hugeicons paths stroked on the canvas (shield, hourglass, plus).
    const PICK_ICON: Record<string, Path2D> = { shield: iconPath2D(I.shield), slow: iconPath2D(I.hourglass), repair: iconPath2D(I.plus) };
    const PICK: Record<string, string> = { shard: C.shard, shield: '#7fd6c2', slow: '#f5a524', repair: '#e8789f' };

    function dir(): -1 | 0 | 1 {
      const s = ctl.state as ArcadeState;
      if (pointerY !== null) return Math.abs(pointerY - s.y) < 8 ? 0 : pointerY > s.y ? 1 : -1;
      return held.up === held.down ? 0 : held.up ? -1 : 1;
    }
    function draw() {
      const s = ctl.state as ArcadeState, L = layoutOf(s);
      g.fillStyle = C.bg; g.fillRect(0, 0, VIEW.width, VIEW.height);
      if (!ctx.reducedMotion) { g.fillStyle = C.lane; for (let i = 0; i < 30; i++) { const x = ((i * 97 - s.distance * 0.3) % VIEW.width + VIEW.width) % VIEW.width; g.fillRect(x, (i * 53) % VIEW.height, 2, 2); } }
      g.strokeStyle = C.lane; g.beginPath(); g.moveTo(0, VIEW.top); g.lineTo(VIEW.width, VIEW.top); g.moveTo(0, VIEW.bottom); g.lineTo(VIEW.width, VIEW.bottom); g.stroke();
      for (let i = s.cursor; i < L.obstacles.length; i++) {
        const o = L.obstacles[i]!, x = o.x - s.distance;
        if (x > VIEW.width + 40) break;
        if (x + o.w < -10) continue;
        const y = obstacleY(o, s.tick);
        // Drawn exactly on the collision box: dark slab, glowing edge, inner bevel.
        const edge = s.struck.includes(o.id) ? '#555' : C[o.kind];
        g.fillStyle = ctx.highContrast ? edge : '#1a1538';
        g.beginPath(); g.roundRect(x, y, o.w, o.h, 3); g.fill();
        g.strokeStyle = edge; g.lineWidth = 2; g.stroke();
        if (!ctx.highContrast) { g.strokeStyle = edge + '55'; g.lineWidth = 1; g.beginPath(); g.moveTo(x + 5, y + 5); g.lineTo(x + o.w - 5, y + Math.min(o.h - 5, 18)); g.moveTo(x + 5, y + o.h - 5); g.lineTo(x + o.w - 5, y + Math.max(5, o.h - 18)); g.stroke(); }
        if (o.kind === 'drifter') { g.fillStyle = edge; g.fillRect(x + o.w / 2 - 3, y + o.h / 2 - 3, 6, 6); }
        g.lineWidth = 1;
      }
      for (const o of s.spawned) {
        const x = o.x - s.distance;
        if (x > VIEW.width + 40 || x + o.w < -10) continue;
        g.fillStyle = s.struck.includes(o.id) ? '#555' : '#e07a5f';
        g.beginPath(); g.roundRect(x, o.y, o.w, o.h, 4); g.fill();
      }
      for (const p of s.spawnedPickups.length ? [...L.pickups, ...s.spawnedPickups] : L.pickups) {
        const x = p.x - s.distance;
        if (x < -20 || x > VIEW.width + 20 || s.collected.includes(p.id)) continue;
        g.fillStyle = PICK[p.kind]!;
        g.beginPath(); g.arc(x, p.y, p.kind === 'shard' ? 7 : 10, 0, Math.PI * 2); g.fill();
        if (p.kind !== 'shard') { const glyph = PICK_ICON[p.kind]; if (glyph) { g.save(); g.translate(x - 7, p.y - 7); g.scale(14 / 24, 14 / 24); g.strokeStyle = '#111'; g.lineWidth = 2.4; g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke(glyph); g.restore(); } }
      }
      const blink = s.invuln > 0 && !ctx.reducedMotion && Math.floor(s.tick / 5) % 2 === 0;
      if (!blink) {
        const y = s.y, x = VIEW.shipX;
        g.fillStyle = C.ship; g.beginPath(); g.moveTo(x + 22, y); g.lineTo(x - 20, y - 14); g.lineTo(x - 10, y); g.lineTo(x - 20, y + 14); g.closePath(); g.fill();
        if (!ctx.highContrast) { const tr = g.createLinearGradient(x - 70, 0, x - 10, 0); tr.addColorStop(0, 'rgba(255,122,61,0)'); tr.addColorStop(1, 'rgba(255,181,71,.9)'); g.fillStyle = tr; g.fillRect(x - 70, y - 3, 60, 6); } else { g.fillStyle = '#ff8b9c'; g.fillRect(x - 30, y - 4, 12, 8); }
        if (s.shield) { g.strokeStyle = '#7fd6c2'; g.lineWidth = 3; g.beginPath(); g.arc(x, y, 24, 0, Math.PI * 2); g.stroke(); g.lineWidth = 1; }
        if (s.invuln > 0 && ctx.reducedMotion) { g.strokeStyle = '#ff9d8c'; g.strokeRect(x - 24, y - 17, 48, 34); }
      }
      g.fillStyle = C.text; g.font = '12px system-ui'; g.textAlign = 'left';
      g.fillText(s.endless || s.timeline ? `${Math.floor(s.distance)}${s.endless ? '' : ` / ${L.length}`} · market day ${s.segment + 1}${s.marketDay ? ` · ${s.marketDay}` : ''}${s.endless ? ' · endless' : ''}` : `${Math.floor(s.distance)} / ${L.length}`, 10, 15);
    }
    function hud() {
      const s = ctl.state as ArcadeState, L = layoutOf(s);
      h(el, '#arc-score').textContent = String(ctl.def.score(s).total);
      h(el, '#arc-hull').textContent = `${s.hull}/${s.maxHull}`;
      h(el, '#arc-shards').textContent = String(s.shards);
      h(el, '#arc-speed').textContent = String(Math.round(currentSpeed(s)));
      h(el, '#arc-power').textContent = [s.shield ? 'Shield' : '', s.slowTicks ? `Slow ${Math.ceil(s.slowTicks / TICK_HZ)}s` : ''].filter(Boolean).join(' · ') || '—';
      (h(el, '#arc-progress') as HTMLElement).style.width = `${(s.endless ? ((s.distance % SEGMENT) / SEGMENT) * 100 : Math.min(100, (s.distance / L.length) * 100)).toFixed(1)}%`;
      const say = (t: string) => { msg.textContent = t; };
      if (s.hull < prevHull) say(`Hit! Hull ${s.hull} remaining.`);
      if (s.shards > prevShards) say(`Shard collected (${s.shards}).`);
      if (s.shield && !prevShield) say('Shield active.');
      if (s.lastEvent !== prevEvent && s.lastEvent) { const t = { gust: 'Market gust! Hold your line.', surge: 'Debris surge ahead!', shower: 'Shard shower!' }[s.lastEvent] ?? ''; banner.textContent = t; say(t); setTimeout(() => { banner.textContent = ''; }, 1500); }
      prevHull = s.hull; prevShards = s.shards; prevEvent = s.lastEvent; prevShield = s.shield;
    }
    function frame(t: number) {
      if (disposed || !playing) return;
      const elapsed = last ? Math.min(0.25, (t - last) / 1000) : 0;
      last = t; acc += elapsed;
      let steps = 0;
      while (acc >= 1 / TICK_HZ && steps < 8) {
        acc -= 1 / TICK_HZ; steps++;
        ctl.dispatch({ type: 'run', dir: dir(), n: 1 });
        if ((ctl.state as ArcadeState).status.phase !== 'playing') break;
      }
      draw(); hud();
      const st = (ctl.state as ArcadeState).status;
      if (st.phase !== 'playing') { playing = false; startBtn.textContent = 'Run over'; startBtn.disabled = true; msg.textContent = st.reason; return; }
      raf = requestAnimationFrame(frame);
    }
    const pause = (reason = 'Paused') => { if (!playing) return; playing = false; cancelAnimationFrame(raf); startBtn.textContent = 'Resume run'; msg.textContent = `${reason}. Press Resume, P or Esc to continue.`; };
    const resume = () => { if ((ctl.state as ArcadeState).status.phase !== 'playing') return; playing = true; last = 0; acc = 0; startBtn.textContent = 'Pause'; msg.textContent = 'Run in progress'; raf = requestAnimationFrame(frame); };
    startBtn.onclick = () => (playing ? pause() : resume());
    const keys = (down: boolean) => (e: KeyboardEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      // Form controls and open pickers own their keys, even while a game preview is mounted.
      if (e.defaultPrevented || target?.closest('input, select, option, textarea, [contenteditable], [role="dialog"]')) {
        held.up = false; held.down = false; return;
      }
      const k = e.key.toLowerCase();
      if (k === 'arrowup' || k === 'w') { held.up = down; e.preventDefault(); }
      else if (k === 'arrowdown' || k === 's') { held.down = down; e.preventDefault(); }
      else if (down && (k === 'p' || k === 'escape')) { e.preventDefault(); playing ? pause() : resume(); }
    };
    const kd = keys(true), ku = keys(false);
    window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);
    const blur = () => pause('Paused (window lost focus)');
    const vis = () => { if (document.hidden) pause('Paused (tab hidden)'); };
    window.addEventListener('blur', blur); document.addEventListener('visibilitychange', vis);
    el.querySelectorAll<HTMLButtonElement>('.hold').forEach((b) => {
      const d = Number(b.dataset.dir);
      const on = (e: Event) => { e.preventDefault(); if (d < 0) held.up = true; else held.down = true; };
      const off = () => { if (d < 0) held.up = false; else held.down = false; };
      b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointerleave', off); b.addEventListener('pointercancel', off);
    });
    const toY = (e: PointerEvent) => { const r = canvas.getBoundingClientRect(); return ((e.clientY - r.top) / r.height) * VIEW.height; };
    canvas.addEventListener('pointerdown', (e) => { pointerY = toY(e); canvas.setPointerCapture(e.pointerId); if (!playing) resume(); });
    canvas.addEventListener('pointermove', (e) => { if (pointerY !== null) pointerY = toY(e); });
    const release = () => { pointerY = null; };
    canvas.addEventListener('pointerup', release); canvas.addEventListener('pointercancel', release);
    draw(); hud();
    return () => { disposed = true; cancelAnimationFrame(raf); window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); window.removeEventListener('blur', blur); document.removeEventListener('visibilitychange', vis); el.innerHTML = ''; };
  },
};
