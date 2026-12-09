import { FACTION, FACTIONS, MAP, RECRUIT, STRUCTURES, WAR_TECHS, defenseStrength, income, narrativeModifier, ownedTerritories, warsRankings, type Structure, type WarTech, type WarsAction, type WarsState } from '../../game/games/wars.ts';
import { I, icon } from '../icons.ts';
import { warsMapArt } from '../art.ts';
import { esc } from '../ui.ts';
import type { GameRenderer } from './types.ts';

export const warsRenderer: GameRenderer = {
  mount(el, ctl, ctx) {
    let selected: number | null = null;
    let qty = 5;
    const act = (a: WarsAction) => { const why = ctl.dispatch(a); if (why) ctx.notify(why); };
    function render() {
      const s = ctl.state as WarsState, me = s.player, fs = s.factions[me];
      if (selected !== null && s.territories[selected]!.owner !== me) selected = null;
      const sel = selected;
      const targets = sel === null ? [] : MAP[sel]!.adj;
      const can = (a: WarsAction) => ctl.def.validate(s, a);
      const btn = (a: WarsAction, label: string, attrs: string, cls = 'secondary small') => { const why = can(a); return `<button class="${cls}" ${attrs} ${why ? `disabled title="${esc(why)}"` : ''}>${label}</button>`; };
      const inc = income(s, me);
      const ranks = warsRankings(s);
      let selPanel = '<small class="muted">Select one of your territories on the map (click or Enter).</small>';
      if (sel !== null) {
        const t = s.territories[sel]!, d = MAP[sel]!;
        const avail = Math.max(0, t.troops - 1), n = Math.max(1, Math.min(qty, Math.max(1, avail)));
        selPanel = `<h3>${esc(d.name)}</h3><small>${t.troops} troops · yields ${d.credits} credits / ${d.materials} materials · terrain +${Math.round(d.terrain * 100)}% defense · ${t.structures.map((x) => STRUCTURES[x].label).join(', ') || 'no structures'}</small>
          <div class="row">${(Object.keys(STRUCTURES) as Structure[]).map((k) => btn({ type: 'build', territory: sel, structure: k }, `${STRUCTURES[k].label} · ${STRUCTURES[k].credits}c ${STRUCTURES[k].materials}m`, `data-structure="${k}" title="${esc(STRUCTURES[k].describe)}"`)).join('')}</div>
          <label>Troops to recruit / send<input type="number" id="wars-qty" min="1" max="50" value="${qty}"></label>
          <div class="row">${btn({ type: 'recruit', territory: sel, n: qty }, `Recruit ${qty} · ${qty * RECRUIT.credits}c ${qty * RECRUIT.materials}m`, 'id="wars-recruit"')}</div>
          <div class="stack">${targets.map((j) => {
            const tt = s.territories[j]!, own = tt.owner === me;
            const a: WarsAction = own ? { type: 'move', from: sel, to: j, n } : { type: 'attack', from: sel, to: j, n };
            const atk = n * (fs.techs.includes('siegecraft') ? 1.25 : 1);
            const def = defenseStrength(s, j);
            const odds = own ? '' : ` · attack ${atk.toFixed(1)} vs defense ${def.toFixed(1)} (±20%)${atk * 0.8 > def * 1.2 ? ' — certain' : atk * 1.2 < def * 0.8 ? ' — hopeless' : ''}`;
            return `<div class="row between"><small>${own ? 'Reinforce' : 'Attack'} <b>${esc(MAP[j]!.name)}</b> (${tt.owner ? FACTION[tt.owner].name : 'neutral'}, ${tt.troops})${odds}</small>${btn(a, `${own ? 'Move' : 'Attack'} ${n}`, `data-${own ? 'move' : 'attack'}="${j}"`)}</div>`;
          }).join('')}</div>`;
      }
      el.innerHTML = `<div class="stack wars"><div class="warsgrid"><div class="gameview warsmap" id="wars-map">${warsMapArt(s.territories.map((t) => t.owner), { troops: s.territories.map((t) => t.troops), selected: sel, targets, interactive: true })}</div>
        <div class="stack"><div class="panel stack"><div class="kicker">${esc(FACTION[me].name.toUpperCase())} · TURN ${s.endless ? `${s.turn} · ENDLESS` : `${Math.min(s.turn, s.turnLimit)}/${s.turnLimit}`}${s.marketDay ? ` · MARKET DAY ${esc(s.marketDay)}` : ''}</div><div class="stats">${[['Credits', Math.floor(fs.credits)], ['Materials', Math.floor(fs.materials)], ['Research', fs.research], ['Orders', fs.orders]].map(([k, v]) => `<div class="stat"><small>${k}</small><b id="wars-${String(k).toLowerCase()}">${v}</b></div>`).join('')}</div><small class="muted">Next income +${inc.credits} credits (−${inc.upkeep} upkeep), +${inc.materials} materials, +${inc.research} research.</small></div>
        <div class="panel stack" id="wars-selected">${selPanel}</div></div></div>
        <div class="citygrid"><div class="panel stack"><div class="kicker">FACTIONS</div><table class="scoretable" id="wars-factions"><thead><tr><th>Faction</th><th>Narrative · market effect</th><th>Territories</th><th>Credits</th></tr></thead><tbody>${ranks.map((r) => `<tr class="${r.f === me ? 'me' : ''}"><td><span class="swatch" style="background:${FACTION[r.f].color}"></span>${esc(FACTION[r.f].name)}${r.f === me ? ' (you)' : ''}${s.factions[r.f].alive ? '' : ' — eliminated'}</td><td><small>${esc(FACTION[r.f].narrative)} · ${((narrativeModifier(s, r.f) - 1) * 100).toFixed(1)}% credits</small></td><td>${r.territories}</td><td>${Math.floor(s.factions[r.f].credits)}</td></tr>`).join('')}</tbody></table><small class="muted">World economy ${s.params.economy}% for all factions. Market narratives change credit income by at most ±6%.</small></div>
        <div class="stack"><div class="panel stack"><div class="kicker">RESEARCH</div><div class="row">${(Object.keys(WAR_TECHS) as WarTech[]).map((t) => (fs.techs.includes(t) ? `<span class="tag live">${icon(I.check, { size: 13 })} ${esc(WAR_TECHS[t].label)}</span>` : btn({ type: 'research', tech: t }, `${esc(WAR_TECHS[t].label)} · ${WAR_TECHS[t].cost}`, `data-tech="${t}" title="${esc(WAR_TECHS[t].describe)}"`))).join('')}</div></div>
        ${btn({ type: 'end' }, s.status.phase === 'playing' ? `End turn ${icon(I.next)}` : 'War over', 'id="wars-end"', 'big')}</div></div>
        <div class="panel"><div class="kicker">WAR LOG</div><ul class="log" id="wars-log" aria-live="polite">${s.log.slice(0, 14).map((l) => `<li class="${l.kind}"><small>T${l.turn}</small> ${esc(l.text)}</li>`).join('')}</ul></div></div>`;
      el.querySelectorAll<SVGGElement>('[data-territory]').forEach((g) => {
        const pick = () => { const i = Number(g.dataset.territory); if (s.territories[i]!.owner === me) { selected = i; render(); } else if (sel !== null && targets.includes(i)) { act({ type: 'attack', from: sel, to: i, n: Math.min(qty, s.territories[sel]!.troops - 1) }); } else ctx.notify(`${MAP[i]!.name}: ${s.territories[i]!.owner ? FACTION[s.territories[i]!.owner!].name : 'neutral'}, ${s.territories[i]!.troops} troops. Select one of your own territories first.`); };
        g.addEventListener('click', pick);
        g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
      });
      // Re-render on the next task: replacing the input while its blur/change is dispatching throws in browsers.
      el.querySelector<HTMLInputElement>('#wars-qty')?.addEventListener('change', (e) => { qty = Math.max(1, Math.min(50, Math.floor(Number((e.target as HTMLInputElement).value)) || 1)); setTimeout(render, 0); });
      el.querySelector<HTMLButtonElement>('#wars-recruit')?.addEventListener('click', () => act({ type: 'recruit', territory: sel!, n: qty }));
      el.querySelectorAll<HTMLButtonElement>('[data-structure]').forEach((b) => (b.onclick = () => act({ type: 'build', territory: sel!, structure: b.dataset.structure as Structure })));
      const sendN = () => Math.max(1, Math.min(qty, s.territories[sel!]!.troops - 1));
      el.querySelectorAll<HTMLButtonElement>('[data-attack]').forEach((b) => (b.onclick = () => act({ type: 'attack', from: sel!, to: Number(b.dataset.attack), n: sendN() })));
      el.querySelectorAll<HTMLButtonElement>('[data-move]').forEach((b) => (b.onclick = () => act({ type: 'move', from: sel!, to: Number(b.dataset.move), n: sendN() })));
      el.querySelectorAll<HTMLButtonElement>('[data-tech]').forEach((b) => (b.onclick = () => act({ type: 'research', tech: b.dataset.tech as WarTech })));
      el.querySelector<HTMLButtonElement>('#wars-end')?.addEventListener('click', () => act({ type: 'end' }));
    }
    const s0 = ctl.state as WarsState;
    selected = ownedTerritories(s0, s0.player)[0] ?? null;
    void FACTIONS;
    const unsub = ctl.subscribe(render);
    render();
    return () => { unsub(); el.innerHTML = ''; };
  },
};
