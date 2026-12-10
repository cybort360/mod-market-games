import { FACTION, MAP, RECRUIT, STRUCTURES, WAR_TECHS, defenseStrength, income, narrativeModifier, ordersPerTurn, ownedTerritories, warsRankings, type Structure, type WarTech, type WarsAction, type WarsState } from '../../game/games/wars.ts';
import { I, icon } from '../icons.ts';
import { warsMapArt } from '../art.ts';
import { esc } from '../ui.ts';
import type { GameRenderer } from './types.ts';

export const warsRenderer: GameRenderer = {
  mount(el, ctl, ctx) {
    let selected = ownedTerritories(ctl.state as WarsState, (ctl.state as WarsState).player)[0] ?? null;
    let inspected: number | null = selected;
    let sendQty = 5, recruitQty = 5;
    let previousState: unknown = null, previousOrigin: number | null = null;
    el.innerHTML = `<div class="stack wars">
      <div class="wars-command" data-wars-part="command" data-wars-group="command" tabindex="-1" role="group" aria-label="Turn controls"></div>
      <div data-wars-part="resources"></div>
      <section class="panel stack wars-map-section" id="wars-map-section" data-wars-group="map" tabindex="-1" aria-labelledby="wars-map-title"><div class="wars-section-head"><div><h3 id="wars-map-title">Territory map</h3><p class="muted">Select your territory to command. Inspect any other territory, then choose an action below.</p></div><div class="wars-map-selects"><label>Your command territory<select id="wars-origin" data-wars-control="origin"></select></label><label>Inspect territory<select id="wars-inspect" data-wars-control="inspect"></select></label></div></div><div class="gameview warsmap" id="wars-map" data-wars-part="map"></div><div id="wars-inspected" data-wars-part="inspected" role="region" aria-label="Inspected territory"></div><p class="wars-key-help">Arrow keys move focus across the map. Enter or Space inspects a territory. Map taps do not issue orders.</p></section>
      <section class="panel stack wars-orders-panel" id="wars-selected" data-wars-group="orders" tabindex="-1" aria-labelledby="wars-origin-title"><div data-wars-part="origin"></div>
        <div class="wars-troop-grid">
          <section class="wars-troop-control" data-wars-group="recruit" tabindex="-1" aria-labelledby="wars-recruit-title"><h4 id="wars-recruit-title">Recruit troops</h4><p>New troops join your command territory.</p><label for="wars-recruit-qty">Troops to recruit</label><div class="wars-stepper"><button type="button" class="secondary" data-war-action="recruit-minus" data-wars-control="recruit-minus" aria-label="Recruit one fewer troop">−</button><input type="number" id="wars-recruit-qty" min="1" max="50" step="1" value="5" data-wars-control="recruit-qty" aria-describedby="wars-recruit-note"><button type="button" class="secondary" data-war-action="recruit-plus" data-wars-control="recruit-plus" aria-label="Recruit one more troop">+</button></div><div data-wars-part="recruit"></div></section>
          <section class="wars-troop-control" data-wars-group="send" tabindex="-1" aria-labelledby="wars-send-title"><h4 id="wars-send-title">Send troops</h4><p>Move to an ally or attack an adjacent territory.</p><label for="wars-qty">Troops to send</label><div class="wars-stepper"><button type="button" class="secondary" data-war-action="send-minus" data-wars-control="send-minus" aria-label="Send one fewer troop">−</button><input type="number" id="wars-qty" min="1" max="50" step="1" value="5" data-wars-control="send-qty" aria-describedby="wars-send-note"><button type="button" class="secondary" data-war-action="send-plus" data-wars-control="send-plus" aria-label="Send one more troop">+</button></div><div data-wars-part="send"></div></section>
        </div>
        <section aria-labelledby="wars-targets-title"><div class="wars-section-head"><h4 id="wars-targets-title">Adjacent territories</h4><small>Each move or attack uses one order.</small></div><div class="wars-target-grid" data-wars-part="targets"></div></section>
        <section aria-labelledby="wars-structures-title"><h4 id="wars-structures-title">Build in this territory</h4><div class="wars-structure-grid" data-wars-part="structures"></div></section>
      </section>
      <section class="panel stack" id="wars-research-section" data-wars-group="research" tabindex="-1" aria-labelledby="wars-research-title"><div class="wars-section-head"><h3 id="wars-research-title">Research</h3><span data-wars-part="research-count"></span></div><div class="wars-research-grid" data-wars-part="research"></div></section>
      <section class="panel stack" aria-labelledby="wars-factions-title"><h3 id="wars-factions-title">Faction standings</h3><div class="tablewrap" tabindex="0" role="region" aria-label="Faction standings table" data-wars-part="factions"></div><p class="muted" data-wars-part="economy"></p></section>
      <details class="panel wars-history"><summary>War log and keyboard controls</summary><p class="muted">Ctrl/⌘ + Enter ends the turn while focus is inside the game. It does not run while editing a troop amount.</p><ul class="log" id="wars-log"></ul></details>
      <div class="notice wars-feedback" id="wars-feedback" role="status" aria-live="polite" aria-atomic="true">Select a territory, prepare troops, then choose an explicit move or attack.</div>
    </div>`;
    const part = (name: string) => el.querySelector<HTMLElement>(`[data-wars-part="${name}"]`)!;
    const originInput = el.querySelector<HTMLSelectElement>('#wars-origin')!;
    const inspectInput = el.querySelector<HTMLSelectElement>('#wars-inspect')!;
    const recruitInput = el.querySelector<HTMLInputElement>('#wars-recruit-qty')!;
    const sendInput = el.querySelector<HTMLInputElement>('#wars-qty')!;
    const feedback = el.querySelector<HTMLElement>('#wars-feedback')!;
    const focus = (key: string) => {
      const control = el.querySelector<HTMLElement | SVGElement>(`[data-wars-control="${key}"]`);
      if (control && !(control instanceof HTMLButtonElement && control.disabled)) control.focus({ preventScroll: true });
      else control?.closest<HTMLElement>('[data-wars-group]')?.focus({ preventScroll: true });
    };
    const announce = (text: string) => { feedback.textContent = text; };
    const act = (action: WarsAction) => {
      const why = ctl.dispatch(action);
      if (why) { announce(why); ctx.notify(why); return; }
      const s = ctl.state as WarsState;
      if (action.type === 'end') announce(`Turn ${s.turn}. ${s.factions[s.player].orders} orders available. ${s.status.phase === 'playing' ? 'Rival factions have completed their moves.' : s.status.reason}`);
      else if (action.type === 'move') announce(`Moved ${action.n} troops from ${MAP[action.from]!.name} to ${MAP[action.to]!.name}.`);
      else announce(s.log[0]?.text ?? 'Orders updated.');
    };

    function render() {
      const activeElement = document.activeElement;
      const active = activeElement instanceof Element && el.contains(activeElement) ? activeElement.closest<HTMLElement>('[data-wars-control]')?.dataset.warsControl : undefined;
      const activeGroup = activeElement instanceof Element && el.contains(activeElement) ? activeElement.closest<HTMLElement>('[data-wars-group]')?.dataset.warsGroup : undefined;
      const s = ctl.state as WarsState, me = s.player, fs = s.factions[me];
      const mine = ownedTerritories(s, me), ended = s.status.phase !== 'playing';
      if (selected === null || s.territories[selected]!.owner !== me) selected = mine[0] ?? null;
      const sel = selected, territory = sel === null ? null : s.territories[sel]!;
      const available = territory ? Math.max(0, territory.troops - 1) : 0;
      if (s !== previousState || sel !== previousOrigin) sendQty = Math.max(1, Math.min(Number.isInteger(sendQty) ? sendQty : 1, Math.max(1, available)));
      previousState = s; previousOrigin = sel;
      const targets = sel === null ? [] : MAP[sel]!.adj;
      const reason = (action: WarsAction) => ctl.def.validate(s, action);
      const button = (action: WarsAction, label: string, attrs: string, key: string, cls = 'secondary', note = '') => {
        const why = reason(action);
        return `<button type="button" class="${cls}" data-wars-control="${key}" ${attrs}${note ? ` aria-describedby="${note}"` : ''}${why ? ` disabled title="${esc(why)}"` : ''}>${label}</button>`;
      };
      const inc = income(s, me);
      const affordable = Math.max(0, Math.min(50, Math.floor(fs.credits / RECRUIT.credits), Math.floor(fs.materials / RECRUIT.materials)));
      const sendValid = Number.isInteger(sendQty) && sendQty >= 1 && sendQty <= available;
      const recruitValid = Number.isInteger(recruitQty) && recruitQty >= 1 && recruitQty <= 50;
      const amount = (n: number) => Number.isInteger(n) && n >= 1 ? String(n) : 'troops';
      part('command').innerHTML = `<div><b>Turn ${s.turn}${s.endless ? ' · Endless' : ` / ${s.turnLimit}`} · ${fs.orders}/${ordersPerTurn(fs)} orders left</b><small>${ended ? 'This war has ended.' : fs.orders ? 'Moves and attacks use orders. End turn gives rival factions their moves.' : 'Orders spent. Recruit, build or research, then end the turn.'}</small></div><nav class="wars-section-nav" aria-label="War control sections"><button type="button" class="secondary" data-war-action="jump-map" data-wars-control="jump-map">Map</button><button type="button" class="secondary" data-war-action="jump-orders" data-wars-control="jump-orders">Orders</button><button type="button" class="secondary" data-war-action="jump-research" data-wars-control="jump-research">Research</button></nav>${button({ type: 'end' }, ended ? 'War over' : `End turn ${icon(I.next, { size: 16 })}`, 'id="wars-end" data-war-action="end" aria-keyshortcuts="Control+Enter Meta+Enter"', 'end', 'amber')}`;
      part('resources').innerHTML = `<div class="stats">${[['Credits', Math.floor(fs.credits)], ['Materials', Math.floor(fs.materials)], ['Research', fs.research], ['Orders', fs.orders]].map(([name, value]) => `<div class="stat"><small>${name}</small><b id="wars-${String(name).toLowerCase()}">${value}</b></div>`).join('')}</div><p class="wars-income">${esc(FACTION[me].name)}. Next income: +${inc.credits} credits, −${inc.upkeep} upkeep, +${inc.materials} materials, +${inc.research} research.${s.marketDay ? ` Market day ${esc(s.marketDay)}.` : ''}</p>`;
      const options = mine.map((i) => `<option value="${i}">${esc(MAP[i]!.name)} (${s.territories[i]!.troops} troops)</option>`).join('');
      if (originInput.innerHTML !== options) originInput.innerHTML = options;
      originInput.value = sel === null ? '' : String(sel); originInput.disabled = !mine.length || ended;
      const inspectOptions = MAP.map((d) => `<option value="${d.id}">${esc(d.name)} (${s.territories[d.id]!.troops} troops)</option>`).join('');
      if (inspectInput.innerHTML !== inspectOptions) inspectInput.innerHTML = inspectOptions;
      inspectInput.value = String(inspected ?? 0);
      part('map').innerHTML = warsMapArt(s.territories.map((t) => t.owner), { troops: s.territories.map((t) => t.troops), selected: inspected, targets, interactive: true });
      part('map').querySelectorAll<SVGGElement>('[data-territory]').forEach((g) => { const i = Number(g.dataset.territory); g.dataset.warsControl = `map-${i}`; g.setAttribute('aria-pressed', String(i === inspected)); });
      if (inspected !== null) {
        const t = s.territories[inspected]!, d = MAP[inspected]!;
        part('inspected').innerHTML = `<h4>${esc(d.name)}</h4><p>${t.owner ? esc(FACTION[t.owner].name) : 'Neutral'} · ${t.troops} troops · terrain +${Math.round(d.terrain * 100)}% defense</p><small>${t.owner === me ? 'Your territory. Use the command controls below.' : targets.includes(inspected) ? 'Adjacent to your command territory. Review its battle preview below before attacking.' : 'Outside the reach of your command territory. Select a neighboring territory you own to reach here.'}</small>`;
      }
      part('origin').innerHTML = sel === null ? '<h3 id="wars-origin-title">No command territory</h3><p>Select a territory you control.</p>' : `<div class="wars-section-head"><div><small>Command territory</small><h3 id="wars-origin-title">${esc(MAP[sel]!.name)}</h3></div><span>${territory!.troops} troops · ${available} available to send</span></div><p class="muted">Base yield: ${MAP[sel]!.credits} credits and ${MAP[sel]!.materials} materials. Keep one troop behind. Recruiting and building spend resources, not orders.</p>`;
      recruitInput.disabled = sel === null || ended; sendInput.disabled = sel === null || ended || available === 0;
      sendInput.max = String(Math.max(1, available));
      for (const [input, value, valid] of [[recruitInput, recruitQty, recruitValid], [sendInput, sendQty, sendValid || available === 0]] as const) {
        const text = Number.isFinite(value) ? String(value) : '';
        if (input.value !== text) input.value = text;
        input.setAttribute('aria-invalid', String(!valid));
      }
      part('recruit').innerHTML = `<div class="wars-presets"><button type="button" class="secondary" data-war-action="recruit-max" data-wars-control="recruit-max" ${affordable < 1 || sel === null || ended ? 'disabled' : ''}>Max affordable · ${affordable}</button></div><p id="wars-recruit-note">${!recruitValid ? 'Choose a whole number from 1 to 50.' : `${recruitQty * RECRUIT.credits} credits + ${recruitQty * RECRUIT.materials} materials.${recruitQty > affordable ? ' Not enough resources.' : ''}`}</p>${button({ type: 'recruit', territory: sel ?? -1, n: recruitQty }, `Recruit ${amount(recruitQty)}`, 'id="wars-recruit" data-war-action="recruit"', 'recruit', '', 'wars-recruit-note')}`;
      part('send').innerHTML = `<div class="wars-presets">${[['send-one', '1'], ['send-half', 'Half'], ['send-max', 'Max']].map(([action, label]) => `<button type="button" class="secondary" data-war-action="${action}" data-wars-control="${action}" ${!available || ended ? 'disabled' : ''}>${label}</button>`).join('')}</div><p id="wars-send-note">${available === 0 ? 'No troops available to send. Recruit here first.' : !sendValid ? `Choose a whole number from 1 to ${available}. Leave one troop behind.` : `${sendQty} selected, leaving ${territory!.troops - sendQty} at ${esc(MAP[sel!]!.name)}.`}</p>`;
      for (const action of ['recruit-minus', 'recruit-plus', 'send-minus', 'send-plus']) {
        const b = el.querySelector<HTMLButtonElement>(`[data-war-action="${action}"]`)!;
        const recruit = action.startsWith('recruit'), value = recruit ? recruitQty : sendQty, maximum = recruit ? 50 : available;
        b.disabled = ended || sel === null || maximum === 0 || (action.endsWith('minus') ? value <= 1 : value >= maximum);
      }
      part('targets').innerHTML = targets.map((i) => {
        const t = s.territories[i]!, own = t.owner === me;
        const action: WarsAction = own ? { type: 'move', from: sel!, to: i, n: sendQty } : { type: 'attack', from: sel!, to: i, n: sendQty };
        const attack = sendQty * (fs.techs.includes('siegecraft') ? 1.25 : 1), defense = defenseStrength(s, i);
        const preview = !sendValid ? 'Choose a valid troop amount.' : own ? `${sendQty} troops join the ${t.troops} stationed here.` : `Attack ${attack.toFixed(1)} vs defense ${defense.toFixed(1)}. ${attack * 0.8 > defense * 1.2 ? 'Strong advantage' : attack * 1.2 < defense * 0.8 ? 'Outmatched' : 'Uncertain outcome'}. Battle rolls vary by up to 20%.`;
        const why = reason(action);
        return `<article class="wars-target ${inspected === i ? 'inspected' : ''}" data-wars-group="target-${i}" tabindex="-1"><h4>${esc(MAP[i]!.name)}</h4><small>${t.owner ? esc(FACTION[t.owner].name) : 'Neutral'} · ${t.troops} troops</small><p id="wars-target-note-${i}">${esc(preview)}${why ? ` ${esc(why)}.` : ''}</p>${button(action, `${own ? 'Move' : 'Attack'} ${amount(sendQty)}`, `data-${own ? 'move' : 'attack'}="${i}" data-war-action="${own ? 'move' : 'attack'}" data-war-target="${i}" aria-label="${own ? 'Move' : 'Attack'} ${amount(sendQty)}, ${esc(MAP[i]!.name)}"`, `target-action-${i}`, own ? 'secondary' : 'amber', `wars-target-note-${i}`)}</article>`;
      }).join('');
      part('structures').innerHTML = (Object.keys(STRUCTURES) as Structure[]).map((k) => {
        const a: WarsAction = { type: 'build', territory: sel ?? -1, structure: k }, why = reason(a), spec = STRUCTURES[k];
        return `<article class="wars-structure" data-wars-group="structure-${k}" tabindex="-1"><h4>${spec.label}</h4><p>${esc(spec.describe)}</p><small id="wars-structure-note-${k}">${spec.credits} credits + ${spec.materials} materials.${why ? ` ${esc(why)}.` : ''}</small>${button(a, `Build ${spec.label}`, `data-structure="${k}" data-war-action="build"`, `structure-${k}`, 'secondary', `wars-structure-note-${k}`)}</article>`;
      }).join('');
      part('research-count').textContent = `${fs.research} points`;
      part('research').innerHTML = (Object.keys(WAR_TECHS) as WarTech[]).map((t) => `<article class="wars-tech" data-wars-group="tech-${t}" tabindex="-1">${fs.techs.includes(t) ? `<b class="good" tabindex="-1" data-wars-control="tech-${t}">${icon(I.check, { size: 14 })} ${esc(WAR_TECHS[t].label)}</b>` : button({ type: 'research', tech: t }, `${esc(WAR_TECHS[t].label)} · ${WAR_TECHS[t].cost}`, `data-tech="${t}" data-war-action="research"`, `tech-${t}`, 'secondary', `wars-tech-note-${t}`)}<small id="wars-tech-note-${t}">${esc(WAR_TECHS[t].describe)}${fs.techs.includes(t) ? '' : ` ${esc(reason({ type: 'research', tech: t }) ?? 'Ready to research')}.`}</small></article>`).join('');
      part('factions').innerHTML = `<table class="scoretable" id="wars-factions"><thead><tr><th>Faction</th><th>Narrative · market effect</th><th>Territories</th><th>Credits</th></tr></thead><tbody>${warsRankings(s).map((r) => `<tr class="${r.f === me ? 'me' : ''}"><td><span class="swatch" style="background:${FACTION[r.f].color}"></span>${esc(FACTION[r.f].name)}${r.f === me ? ' (you)' : ''}${s.factions[r.f].alive ? '' : ' · eliminated'}</td><td><small>${esc(FACTION[r.f].narrative)} · ${((narrativeModifier(s, r.f) - 1) * 100).toFixed(1)}% credits</small></td><td>${r.territories}</td><td>${Math.floor(s.factions[r.f].credits)}</td></tr>`).join('')}</tbody></table>`;
      part('economy').textContent = `World economy ${s.params.economy}% for all factions. Market narratives change credit income by at most ±6%.`;
      el.querySelector('#wars-log')!.innerHTML = s.log.slice(0, 14).map((entry) => `<li class="${entry.kind}"><small>T${entry.turn}</small> ${esc(entry.text)}</li>`).join('');
      if (active) focus(active);
      else if (activeGroup) el.querySelector<HTMLElement>(`[data-wars-group="${activeGroup}"]`)?.focus({ preventScroll: true });
    }

    const inspect = (i: number) => {
      const s = ctl.state as WarsState;
      inspected = i;
      if (s.territories[i]!.owner === s.player) selected = i;
      render(); focus(`map-${i}`);
      announce(`${MAP[i]!.name}: ${s.territories[i]!.troops} troops. ${s.territories[i]!.owner === s.player ? 'Selected as your command territory.' : selected !== null && MAP[selected]!.adj.includes(i) ? 'Inspected. Review the battle preview before issuing an attack.' : 'Inspected. This territory is not adjacent to your command territory.'}`);
    };
    const click = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const map = target?.closest<SVGGElement>('[data-territory]');
      if (map) { inspect(Number(map.dataset.territory)); return; }
      const b = target?.closest<HTMLButtonElement>('[data-war-action]');
      if (!b || b.disabled) return;
      const action = b.dataset.warAction!, s = ctl.state as WarsState, territory = selected === null ? null : s.territories[selected]!;
      const available = territory ? Math.max(0, territory.troops - 1) : 0;
      if (action.startsWith('jump-')) {
        const section = el.querySelector<HTMLElement>(action === 'jump-map' ? '#wars-map-section' : action === 'jump-orders' ? '#wars-selected' : '#wars-research-section');
        section?.scrollIntoView({ block: 'start' }); section?.focus({ preventScroll: true }); return;
      }
      if (action.startsWith('send-') || action.startsWith('recruit-')) {
        const recruit = action.startsWith('recruit');
        let n = recruit ? recruitQty : sendQty;
        if (action.endsWith('minus')) n = Math.max(1, (Number.isFinite(n) ? n : 1) - 1);
        else if (action.endsWith('plus')) n = Math.min(recruit ? 50 : available, (Number.isFinite(n) ? n : 0) + 1);
        else if (action === 'send-one') n = 1;
        else if (action === 'send-half') n = Math.max(1, Math.floor(available / 2));
        else n = recruit ? Math.min(50, Math.floor(s.factions[s.player].credits / RECRUIT.credits), Math.floor(s.factions[s.player].materials / RECRUIT.materials)) : available;
        if (recruit) recruitQty = n; else sendQty = n;
        render(); return;
      }
      if (action === 'end') act({ type: 'end' });
      else if (action === 'recruit') act({ type: 'recruit', territory: selected ?? -1, n: recruitQty });
      else if (action === 'build') act({ type: 'build', territory: selected ?? -1, structure: b.dataset.structure as Structure });
      else if (action === 'research') act({ type: 'research', tech: b.dataset.tech as WarTech });
      else if (action === 'attack' || action === 'move') { inspected = Number(b.dataset.warTarget); act({ type: action, from: selected ?? -1, to: inspected, n: sendQty }); }
    };
    const input = (event: Event) => {
      if (event.target === recruitInput) { const n = recruitInput.valueAsNumber; if (Object.is(n, recruitQty)) return; recruitQty = n; render(); }
      else if (event.target === sendInput) { const n = sendInput.valueAsNumber; if (Object.is(n, sendQty)) return; sendQty = n; render(); }
      else if (event.target === inspectInput) { inspected = Number(inspectInput.value); render(); }
      else if (event.target === originInput) { selected = Number(originInput.value); inspected = selected; render(); }
    };
    const keys = (event: KeyboardEvent) => {
      if (!(event.target instanceof Element)) return;
      const map = event.target.closest<SVGGElement>('[data-territory]');
      if (map && !(event.key === 'Enter' && (event.ctrlKey || event.metaKey))) {
        const current = Number(map.dataset.territory), row = Math.floor(current / 4), column = current % 4;
        const next = event.key === 'ArrowLeft' ? row * 4 + Math.max(0, column - 1) : event.key === 'ArrowRight' ? row * 4 + Math.min(3, column + 1) : event.key === 'ArrowUp' ? Math.max(0, row - 1) * 4 + column : event.key === 'ArrowDown' ? Math.min(2, row + 1) * 4 + column : null;
        if (next !== null) { event.preventDefault(); event.stopPropagation(); focus(`map-${next}`); return; }
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); inspect(current); return; }
      }
      if (event.target.closest('input, select, textarea, [contenteditable], [role="dialog"], [role="alertdialog"]')) return;
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); event.stopPropagation(); if (!event.repeat && !ctl.def.validate(ctl.state, { type: 'end' })) act({ type: 'end' }); }
    };
    el.addEventListener('click', click); el.addEventListener('input', input); el.addEventListener('change', input); el.addEventListener('keydown', keys);
    const unsubscribe = ctl.subscribe(render);
    render();
    return () => { unsubscribe(); el.removeEventListener('click', click); el.removeEventListener('input', input); el.removeEventListener('change', input); el.removeEventListener('keydown', keys); el.innerHTML = ''; };
  },
};
