import { BUILDINGS, BUILDING, TECHS, TECH, CITY_DIFFICULTY, housing, jobs, powerBalance, mitigation, upgradeCost, type BuildingKind, type Tech, type CityState, type CityAction, type TaxRate } from '../../game/games/city.ts';
import { I, icon } from '../icons.ts';
import { cityArt } from '../art.ts';
import { esc } from '../ui.ts';
import type { GameRenderer } from './types.ts';

const stat = (k: string, v: string, id: string, warn = false) => `<div class="stat ${warn ? 'warnstat' : ''}"><small>${k}</small><b id="${id}">${v}</b></div>`;

export const cityRenderer: GameRenderer = {
  mount(el, ctl, ctx) {
    const def = ctl.def;
    const act = (a: CityAction) => { const why = ctl.dispatch(a); if (why) ctx.notify(why); };
    function render() {
      const s = ctl.state as CityState;
      const p = powerBalance(s), cap = housing(s), jb = jobs(s), d = CITY_DIFFICULTY[s.difficulty];
      const can = (a: CityAction) => def.validate(s, a);
      const btn = (a: CityAction, label: string, attrs: string, cls = '') => { const why = can(a); return `<button class="${cls}" ${attrs} ${why ? `disabled title="${esc(why)}"` : ''}>${label}</button>`; };
      el.innerHTML = `<div class="stack city">
        <div class="gameview">${cityArt({ turn: s.turn, buildings: s.buildings, storm: s.params.storm, hazardThisTurn: s.report?.hazard, condition: s.condition, reducedMotion: ctx.reducedMotion })}</div>
        <div class="stats">${stat('Month', s.endless ? `${s.turn}` : `${s.turn}/${s.turnLimit}`, 'city-month')}${s.endless ? stat('Mode', 'Endless', 'city-endless') : ''}${s.marketDay ? stat('Market day', s.marketDay, 'city-day') : ''}${stat('Credits', String(s.credits), 'city-credits', s.credits < 0)}${stat('Population', `${s.population}/${cap}`, 'city-pop')}${stat('Jobs', `${Math.min(s.population, jb)}/${jb}`, 'city-jobs', jb < s.population)}${stat('Power', `${p.supply}/${p.demand}`, 'city-power', p.ratio < 1)}${stat('Happiness', String(s.happiness), 'city-happy', s.happiness < 40)}${stat('Infrastructure', `${s.condition}%`, 'city-cond', s.condition < 50)}${stat('Research', String(Math.floor(s.research)), 'city-research')}</div>
        <div class="notice" id="city-market">Market conditions this session — industrial output <b>${s.params.production}%</b> · storm risk <b>${Math.round(Math.min(0.8, (0.04 + s.params.storm / 100 * 0.26) * d.hazard) * 100)}%/month</b> (mitigation ${Math.round(mitigation(s))}%) · construction <b>${s.buildSlots}/month</b> (${s.buildSlots - s.buildsThisTurn} left) · credit line <b>${s.creditLine}</b> · sector output <b>${s.params.sector}%</b></div>
        ${s.pending ? `<div class="panel stack event" id="city-event" role="alertdialog" aria-label="${esc(s.pending.title)}"><div class="kicker">Decision</div><h3>${esc(s.pending.title)}</h3><p>${esc(s.pending.text)}</p><div class="row">${s.pending.choices.map((c) => `<button data-choice="${c.id}">${esc(c.label)}</button>`).join('')}</div></div>` : ''}
        <div class="citygrid"><div class="panel stack"><div class="kicker">Construct</div><div class="buildlist">${BUILDINGS.map((k) => {
          const b = s.buildings[k], spec = BUILDING[k];
          return `<div class="buildrow"><div><b>${esc(spec.label)}</b> <small>×${b.count} · L${b.level}</small><br><small class="muted">${esc(spec.describe)} Upkeep ${spec.upkeep}, power ${spec.power > 0 ? '+' : ''}${spec.power}, jobs ${spec.jobs}.</small></div><div class="row">${btn({ type: 'build', kind: k }, `Build · ${spec.cost}`, `data-build="${k}"`)}${btn({ type: 'upgrade', kind: k }, `Upgrade · ${upgradeCost(s, k)}`, `data-upgrade="${k}"`, 'secondary')}${btn({ type: 'demolish', kind: k }, icon(I.remove, { size: 14, label: 'Demolish' }), `data-demolish="${k}" aria-label="Demolish ${spec.label}"`, 'secondary small')}</div></div>`;
        }).join('')}</div></div>
        <div class="stack"><div class="panel stack"><div class="kicker">Policy</div><div class="row" role="group" aria-label="Tax rate">${(['low', 'normal', 'high'] as TaxRate[]).map((r) => `<button class="${s.taxRate === r ? '' : 'secondary'}" data-tax="${r}" aria-pressed="${s.taxRate === r}">Tax ${r}</button>`).join('')}</div><small class="muted">Low: −40% tax, +6 happiness. High: +50% tax, −12 happiness.</small>${btn({ type: 'repair' }, `Repair infrastructure (+${Math.min(25, 100 - s.condition)} for ${Math.min(25, 100 - s.condition) * 3})`, 'id="city-repair"', 'secondary')}</div>
        <div class="panel stack"><div class="kicker">Research, ${Math.floor(s.research)} points</div><div class="row">${TECHS.map((t) => s.techs.includes(t) ? `<span class="tag live" title="${esc(TECH[t].describe)}">${icon(I.check, { size: 13 })} ${esc(TECH[t].label)}</span>` : btn({ type: 'research', tech: t }, `${esc(TECH[t].label)} · ${TECH[t].cost}`, `data-tech="${t}" title="${esc(TECH[t].describe)}"`, 'secondary small')).join('')}</div></div>
        ${s.report ? `<div class="panel"><div class="kicker">Last month</div><small>Income ${s.report.income} · upkeep ${s.report.upkeep}${s.report.interest ? ` · interest ${s.report.interest}` : ''} · goods ${s.report.goods} made / ${s.report.sold} sold · research +${s.report.research}${s.report.hazard ? ` · storm damage ${s.report.hazard}` : ''}</small></div>` : ''}
        ${btn({ type: 'end' }, s.status.phase === 'playing' ? `End month ${icon(I.next)}` : 'Game over', 'id="city-end"', 'big')}</div></div>
        <div class="panel"><div class="kicker">City log</div><ul class="log" id="city-log" aria-live="polite">${s.log.slice(0, 12).map((l) => `<li class="${l.kind}"><small>M${l.turn}</small> ${esc(l.text)}</li>`).join('')}</ul></div>
      </div>`;
      el.querySelectorAll<HTMLButtonElement>('[data-build]').forEach((b) => (b.onclick = () => act({ type: 'build', kind: b.dataset.build as BuildingKind })));
      el.querySelectorAll<HTMLButtonElement>('[data-upgrade]').forEach((b) => (b.onclick = () => act({ type: 'upgrade', kind: b.dataset.upgrade as BuildingKind })));
      el.querySelectorAll<HTMLButtonElement>('[data-demolish]').forEach((b) => (b.onclick = () => act({ type: 'demolish', kind: b.dataset.demolish as BuildingKind })));
      el.querySelectorAll<HTMLButtonElement>('[data-tax]').forEach((b) => (b.onclick = () => act({ type: 'tax', rate: b.dataset.tax as TaxRate })));
      el.querySelectorAll<HTMLButtonElement>('[data-tech]').forEach((b) => (b.onclick = () => act({ type: 'research', tech: b.dataset.tech as Tech })));
      el.querySelectorAll<HTMLButtonElement>('[data-choice]').forEach((b) => (b.onclick = () => act({ type: 'decide', choice: b.dataset.choice as 'a' | 'b' })));
      el.querySelector<HTMLButtonElement>('#city-repair')?.addEventListener('click', () => act({ type: 'repair' }));
      el.querySelector<HTMLButtonElement>('#city-end')?.addEventListener('click', () => act({ type: 'end' }));
    }
    const unsub = ctl.subscribe(render);
    render();
    return () => { unsub(); el.innerHTML = ''; };
  },
};
