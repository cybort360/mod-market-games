import { BUILDINGS, BUILDING, TECHS, TECH, CITY_DIFFICULTY, housing, jobs, powerBalance, mitigation, upgradeCost, type BuildingKind, type Tech, type CityState, type CityAction, type TaxRate } from '../../game/games/city.ts';
import { I, icon } from '../icons.ts';
import { cityArt } from '../art.ts';
import { esc } from '../ui.ts';
import type { GameRenderer } from './types.ts';

const stat = (k: string, v: string, id: string, warn = false) => `<div class="stat ${warn ? 'warnstat' : ''}"><small>${k}</small><b id="${id}">${v}</b></div>`;

export const cityRenderer: GameRenderer = {
  mount(el, ctl, ctx) {
    const def = ctl.def;
    let demolition: BuildingKind | null = null;
    let lastEvent: string | null = null;
    el.innerHTML = '<div data-city-screen></div><div class="city-feedback notice" id="city-feedback" role="status" aria-live="polite" aria-atomic="true">Choose a building or policy, then end the month to advance your city.</div>';
    const screen = el.querySelector<HTMLElement>('[data-city-screen]')!;
    const feedback = el.querySelector<HTMLElement>('#city-feedback')!;
    const focusControl = (key: string) => {
      const target = screen.querySelector<HTMLElement>(`[data-city-control="${key}"]`);
      if (target && !(target instanceof HTMLButtonElement && target.disabled)) target.focus({ preventScroll: true });
      else target?.closest<HTMLElement>('[data-city-group]')?.focus({ preventScroll: true });
    };
    const act = (a: CityAction) => {
      demolition = null;
      const why = ctl.dispatch(a);
      if (why) { feedback.textContent = why; ctx.notify(why); return; }
      const s = ctl.state as CityState;
      feedback.textContent = a.type === 'end' && s.report
        ? `Month ${s.turn} completed. Income ${s.report.income}, upkeep ${s.report.upkeep}${s.report.interest ? `, interest ${s.report.interest}` : ''}. ${s.pending ? 'A city decision needs your attention.' : `${s.buildSlots} construction slots available.`}`
        : s.log[0]?.text ?? 'City updated.';
    };

    function render() {
      const active = document.activeElement instanceof HTMLElement && screen.contains(document.activeElement) ? document.activeElement.closest<HTMLElement>('[data-city-control]')?.dataset.cityControl : undefined;
      const activeGroup = document.activeElement instanceof HTMLElement && screen.contains(document.activeElement) ? document.activeElement.closest<HTMLElement>('[data-city-group]')?.dataset.cityGroup : undefined;
      const s = ctl.state as CityState;
      const p = powerBalance(s), cap = housing(s), jb = jobs(s), d = CITY_DIFFICULTY[s.difficulty];
      const remaining = Math.max(0, s.buildSlots - s.buildsThisTurn);
      const ended = s.status.phase !== 'playing';
      const reason = (a: CityAction) => def.validate(s, a);
      const btn = (a: CityAction, label: string, attrs: string, cls = '', describedBy = '') => {
        const why = reason(a);
        return `<button type="button" class="${cls}" ${attrs}${describedBy ? ` aria-describedby="${describedBy}"` : ''}${why ? ` disabled title="${esc(why)}"` : ''}>${label}</button>`;
      };
      const eventChanged = !!s.pending && s.pending.id !== lastEvent;
      lastEvent = s.pending?.id ?? null;
      screen.innerHTML = `<div class="stack city">
        <div class="gameview">${cityArt({ turn: s.turn, buildings: s.buildings, storm: s.params.storm, hazardThisTurn: s.report?.hazard, condition: s.condition, reducedMotion: ctx.reducedMotion })}</div>
        <div class="stats">${stat('Month', s.endless ? `${s.turn}` : `${s.turn}/${s.turnLimit}`, 'city-month')}${s.endless ? stat('Mode', 'Endless', 'city-endless') : ''}${s.marketDay ? stat('Market day', s.marketDay, 'city-day') : ''}${stat('Credits', String(s.credits), 'city-credits', s.credits < 0)}${stat('Population', `${s.population}/${cap}`, 'city-pop')}${stat('Jobs', `${Math.min(s.population, jb)}/${jb}`, 'city-jobs', jb < s.population)}${stat('Power', `${p.supply}/${p.demand}`, 'city-power', p.ratio < 1)}${stat('Happiness', String(s.happiness), 'city-happy', s.happiness < 40)}${stat('Infrastructure', `${s.condition}%`, 'city-cond', s.condition < 50)}${stat('Research', String(Math.floor(s.research)), 'city-research')}</div>
        <div class="city-command" role="group" aria-label="Month controls" data-city-group="month" tabindex="-1">
          <div class="city-command-state"><b>${remaining} of ${s.buildSlots} construction slots left</b><small id="city-turn-help">${ended ? 'This run has ended.' : s.pending ? 'Resolve the city decision before taking another action.' : remaining ? 'Build or upgrade, then advance the month.' : 'Construction is complete. Review policy or advance the month.'}</small></div>
          <nav class="city-section-nav" aria-label="City control sections"><button type="button" class="secondary" data-city-jump="construction" data-city-control="jump-build">Build</button><button type="button" class="secondary" data-city-jump="policy" data-city-control="jump-policy">Policy</button><button type="button" class="secondary" data-city-jump="research" data-city-control="jump-research">Research</button></nav>
          ${s.pending ? '<button type="button" class="secondary" data-city-control="decision" id="city-review-decision">Review decision</button>' : ''}
          ${btn({ type: 'end' }, ended ? 'Game over' : `End month ${icon(I.next, { size: 16 })}`, 'id="city-end" data-city-control="end" aria-keyshortcuts="Control+Enter Meta+Enter"', 'amber', 'city-turn-help')}
        </div>
        <div class="notice" id="city-market">Industrial output <b>${s.params.production}%</b> · storm risk <b>${Math.round(Math.min(0.8, (0.04 + s.params.storm / 100 * 0.26) * d.hazard) * 100)}%/month</b> (mitigation ${Math.round(mitigation(s))}%) · construction <b>${s.buildSlots}/month</b> · credit line <b>${s.creditLine}</b> · sector output <b>${s.params.sector}%</b></div>
        ${s.pending ? `<section class="panel stack event city-decision" id="city-event" aria-labelledby="city-event-title"><div class="kicker">City decision</div><h3 id="city-event-title">${esc(s.pending.title)}</h3><p id="city-event-description">${esc(s.pending.text)}</p><div class="city-choice-list">${s.pending.choices.map((c) => `<button type="button" data-choice="${c.id}" data-city-control="choice-${c.id}" aria-describedby="city-event-title city-event-description">${esc(c.label)}</button>`).join('')}</div></section>` : ''}
        <section id="city-construction" data-city-group="construction" tabindex="-1" class="panel stack city-construction" aria-labelledby="city-build-title"><div class="city-section-head"><div><h3 id="city-build-title">Build your city</h3><p class="muted">Each build or upgrade uses one construction slot.</p></div><span class="city-budget">${s.credits + s.creditLine} spendable credits<small>Includes a ${s.creditLine}-credit line</small></span></div>
          <div class="city-build-grid">${BUILDINGS.map((k) => {
            const b = s.buildings[k], spec = BUILDING[k];
            const blocked = reason({ type: 'build', kind: k }), upgradeBlocked = reason({ type: 'upgrade', kind: k });
            return `<article class="city-build-card" data-city-building="${k}" data-city-group="building-${k}" tabindex="-1"><header><h4>${esc(spec.label)}</h4><span>${b.count} built · Level ${b.level}</span></header><p>${esc(spec.describe)}</p><dl class="city-building-effects"><div><dt>Base upkeep</dt><dd>${spec.upkeep}/month</dd></div><div><dt>Base power</dt><dd>${spec.power > 0 ? '+' : ''}${spec.power}</dd></div><div><dt>Jobs</dt><dd>${spec.jobs}</dd></div></dl>
              <div class="city-build-actions">${btn({ type: 'build', kind: k }, `${icon(I.plus, { size: 15 })} Build · ${spec.cost}`, `data-build="${k}" data-city-control="build-${k}" aria-label="Build · ${spec.cost} credits, ${esc(spec.label)}"`, '', `city-build-note-${k}`)}${btn({ type: 'upgrade', kind: k }, `Upgrade · ${upgradeCost(s, k)}`, `data-upgrade="${k}" data-city-control="upgrade-${k}" aria-label="Upgrade · ${upgradeCost(s, k)} credits, ${esc(spec.label)}"`, 'secondary', `city-upgrade-note-${k}`)}</div>
              <div class="city-action-notes"><small id="city-build-note-${k}">${blocked ? `Build: ${esc(blocked)}.` : `After building: ${s.credits - spec.cost} credits${s.credits - spec.cost < 0 ? ' (using your credit line)' : ''}.`}</small><small id="city-upgrade-note-${k}">${upgradeBlocked ? `Upgrade: ${esc(upgradeBlocked)}.` : `${b.count === 1 ? 'Upgrade this building' : `Upgrade all ${b.count} buildings`} to Level ${b.level + 1}.`}</small></div>
              ${demolition === k ? `<div class="city-demolition" role="group" aria-label="Confirm demolition"><p>Remove one ${esc(spec.label.toLowerCase())}? Refund: ${Math.round(spec.cost / 4)} credits.</p><div class="row"><button type="button" class="secondary" data-city-cancel="${k}" data-city-control="cancel-${k}">Keep building</button>${btn({ type: 'demolish', kind: k }, 'Confirm demolition', `data-city-confirm="${k}" data-city-control="confirm-${k}"`, 'secondary danger')}</div></div>` : btn({ type: 'demolish', kind: k }, `${icon(I.remove, { size: 14 })} Demolish`, `data-demolish="${k}" data-city-control="demolish-${k}" aria-label="Demolish ${esc(spec.label)}"`, 'ghost city-demolish')}
            </article>`;
          }).join('')}</div>
        </section>
        <div class="city-management">
          <section id="city-policy" class="panel stack" data-city-group="policy" tabindex="-1" aria-labelledby="city-policy-title"><h3 id="city-policy-title">Policy and repairs</h3><div class="city-tax-options" role="group" aria-label="Tax rate">${(['low', 'normal', 'high'] as TaxRate[]).map((r) => `<button type="button" class="secondary" data-tax="${r}" data-city-control="tax-${r}" aria-pressed="${s.taxRate === r}" ${s.pending || ended ? 'disabled' : ''}><span>${r[0]!.toUpperCase() + r.slice(1)} tax</span><small>${r === 'low' ? '−40% tax income, +6 happiness' : r === 'high' ? '+50% tax income, −12 happiness' : 'Standard tax income'}</small></button>`).join('')}</div>
          ${btn({ type: 'repair' }, `Repair +${Math.min(25, 100 - s.condition)} infrastructure · ${Math.min(25, 100 - s.condition) * 3} credits`, 'id="city-repair" data-city-control="repair"', 'secondary', 'city-repair-note')}<small id="city-repair-note" class="muted">${esc(reason({ type: 'repair' }) ?? 'Restore up to 25 infrastructure points. Repairs do not use construction slots.')}</small></section>
          <section id="city-research" data-city-group="research" tabindex="-1" class="panel stack" aria-labelledby="city-research-title"><div class="city-section-head"><h3 id="city-research-title">Research</h3><span>${Math.floor(s.research)} points</span></div><div class="city-research-grid">${TECHS.map((t) => `<div class="city-tech" data-city-group="tech-${t}" tabindex="-1">${s.techs.includes(t) ? `<b class="good" tabindex="-1" data-city-control="tech-${t}">${icon(I.check, { size: 14 })} ${esc(TECH[t].label)}</b>` : btn({ type: 'research', tech: t }, `${esc(TECH[t].label)} · ${TECH[t].cost}`, `data-tech="${t}" data-city-control="tech-${t}"`, 'secondary', `city-tech-note-${t}`)}<small id="city-tech-note-${t}">${esc(TECH[t].describe)}${!s.techs.includes(t) && reason({ type: 'research', tech: t }) ? ` ${esc(reason({ type: 'research', tech: t })!)}.` : ''}</small></div>`).join('')}</div></section>
        </div>
        ${s.report ? `<div class="panel city-report"><h3>Last month</h3><p>Income ${s.report.income} · upkeep ${s.report.upkeep}${s.report.interest ? ` · interest ${s.report.interest}` : ''} · goods ${s.report.goods} made / ${s.report.sold} sold · research +${s.report.research}${s.report.hazard ? ` · storm damage ${s.report.hazard}` : ''}</p></div>` : ''}
        <details class="panel city-history"><summary>City log and keyboard controls</summary><p class="muted">Ctrl/⌘ + Enter ends the month while focus is inside the game. Escape cancels a demolition.</p><ul class="log" id="city-log">${s.log.slice(0, 12).map((l) => `<li class="${l.kind}"><small>M${l.turn}</small> ${esc(l.text)}</li>`).join('')}</ul></details>
      </div>`;
      screen.querySelectorAll<HTMLButtonElement>('[data-build]').forEach((b) => (b.onclick = () => act({ type: 'build', kind: b.dataset.build as BuildingKind })));
      screen.querySelectorAll<HTMLButtonElement>('[data-upgrade]').forEach((b) => (b.onclick = () => act({ type: 'upgrade', kind: b.dataset.upgrade as BuildingKind })));
      screen.querySelectorAll<HTMLButtonElement>('[data-demolish]').forEach((b) => (b.onclick = () => { demolition = b.dataset.demolish as BuildingKind; render(); focusControl(`cancel-${demolition}`); }));
      screen.querySelectorAll<HTMLButtonElement>('[data-city-cancel]').forEach((b) => (b.onclick = () => { const k = demolition; demolition = null; render(); focusControl(`demolish-${k}`); }));
      screen.querySelectorAll<HTMLButtonElement>('[data-city-confirm]').forEach((b) => (b.onclick = () => { const k = b.dataset.cityConfirm as BuildingKind; act({ type: 'demolish', kind: k }); focusControl(`demolish-${k}`); }));
      screen.querySelectorAll<HTMLButtonElement>('[data-tax]').forEach((b) => (b.onclick = () => { if ((ctl.state as CityState).taxRate !== b.dataset.tax) act({ type: 'tax', rate: b.dataset.tax as TaxRate }); }));
      screen.querySelectorAll<HTMLButtonElement>('[data-tech]').forEach((b) => (b.onclick = () => act({ type: 'research', tech: b.dataset.tech as Tech })));
      screen.querySelectorAll<HTMLButtonElement>('[data-choice]').forEach((b) => (b.onclick = () => { act({ type: 'decide', choice: b.dataset.choice as 'a' | 'b' }); focusControl('end'); }));
      screen.querySelector<HTMLButtonElement>('#city-repair')?.addEventListener('click', () => act({ type: 'repair' }));
      screen.querySelector<HTMLButtonElement>('#city-end')?.addEventListener('click', () => act({ type: 'end' }));
      screen.querySelector<HTMLButtonElement>('#city-review-decision')?.addEventListener('click', () => { const choice = screen.querySelector<HTMLButtonElement>('[data-choice]'); choice?.focus(); choice?.scrollIntoView({ block: 'nearest' }); });
      screen.querySelectorAll<HTMLButtonElement>('[data-city-jump]').forEach((b) => (b.onclick = () => { const section = screen.querySelector<HTMLElement>(`#city-${b.dataset.cityJump}`); section?.scrollIntoView({ block: 'start' }); section?.focus({ preventScroll: true }); }));
      if (eventChanged && (active || activeGroup)) { const choice = screen.querySelector<HTMLButtonElement>('[data-choice]'); choice?.focus({ preventScroll: true }); choice?.scrollIntoView({ block: 'nearest' }); }
      else if (active) focusControl(active);
      else if (activeGroup) screen.querySelector<HTMLElement>(`[data-city-group="${activeGroup}"]`)?.focus({ preventScroll: true });
    }
    const keys = (e: KeyboardEvent) => {
      if (!(e.target instanceof Element) || e.target.closest('input, select, textarea, [contenteditable], [role="dialog"], [role="alertdialog"]')) return;
      if (e.key === 'Escape' && demolition) { const k = demolition; demolition = null; render(); focusControl(`demolish-${k}`); e.preventDefault(); e.stopPropagation(); }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); if (!e.repeat && !def.validate(ctl.state, { type: 'end' })) act({ type: 'end' }); }
    };
    el.addEventListener('keydown', keys);
    const unsub = ctl.subscribe(render);
    render();
    return () => { unsub(); el.removeEventListener('keydown', keys); el.innerHTML = ''; };
  },
};
