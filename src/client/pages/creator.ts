import { api, type PublicUser } from '../api.ts';
import { esc, h } from '../ui.ts';
import { money, stars } from '../platform.ts';
import { cover } from '../art.ts';

/** Creator dashboard: drafts, games, versions, session analytics, retention, engagement, (test-mode) earnings. */
export async function dashboardPage(main: HTMLElement, user: PublicUser | null): Promise<void> {
  if (!user) { main.innerHTML = '<div class="notice">Sign in to open your creator dashboard. <a href="/mod/account"><u>Sign in</u></a></div>'; return; }
  let d: Record<string, any>;
  try { d = await api.dashboard(); } catch (e) { main.innerHTML = `<div class="notice error">${esc((e as Error).message)}</div>`; return; }
  const spark = (daily: { day: string; plays: number }[]) => {
    const days = Array.from({ length: 14 }, (_, i) => new Date(Date.now() - (13 - i) * 864e5).toISOString().slice(0, 10));
    const max = Math.max(1, ...daily.map((x) => x.plays));
    return `<div class="spark" role="img" aria-label="Plays per day, last 14 days">${days.map((day) => { const n = daily.find((x) => x.day === day)?.plays ?? 0; return `<span title="${day}: ${n}" style="height:${Math.max(2, (n / max) * 36)}px"></span>`; }).join('')}</div>`;
  };
  main.innerHTML = `<div class="stack"><div class="row between"><div><div class="kicker">Creator dashboard</div><h1>Your games</h1><small class="muted">${d.followers} ${d.followers === 1 ? 'follower' : 'followers'}</small></div><a class="button" href="/mod/studio">New game in Studio</a></div>
    <div id="d-note" role="status" hidden></div>
    <section class="stack" data-testid="dash-games">${d.games.map((g: any) => `<article class="panel dashgame" data-dash-game="${esc(g.slug)}"><a class="cover" href="/mod/g/${esc(g.slug)}" aria-hidden="true" tabindex="-1">${g.cover ? `<img loading="lazy" decoding="async" src="${esc(g.cover)}" alt="">` : cover({ game: g.archetype })}</a><div class="stack"><div class="row between"><div><h3><a href="/mod/g/${esc(g.slug)}"><u>${esc(g.title)}</u></a></h3><small class="muted">${esc(g.visibility)}${g.moderation === 'hidden' ? ' · hidden by moderators' : ''} · ${g.analytics.versions} version(s) · updated ${esc(g.updatedAt.slice(0, 10))}</small></div><div class="row"><a class="button secondary small" href="/mod/studio">Edit in Studio</a>${['public', 'unlisted', 'private'].map((v) => `<button class="${g.visibility === v ? '' : 'secondary'} small" data-vis="${esc(g.id)}:${v}">${v}</button>`).join('')}</div></div>
      <div class="stats">${[['Sessions', g.analytics.sessionsStarted], ['Unique players', g.analytics.uniquePlayers], ['Returning players', `${g.analytics.returningPlayers}${g.analytics.retentionRate === null ? '' : ` (${g.analytics.retentionRate}%)`}`], ['Completion', g.analytics.completionRate === null ? '—' : `${g.analytics.completionRate}%`], ['Win rate', g.analytics.winRate === null ? '—' : `${g.analytics.winRate}%`], ['Avg. session', g.analytics.avgSessionSec === null ? '—' : `${g.analytics.avgSessionSec}s`], ['Comments', g.analytics.comments], ['Favourites', g.stats.favourites]].map(([k, v]) => `<div class="stat"><small>${k}</small><b>${esc(v)}</b></div>`).join('')}</div>
      <div class="row between"><small>${stars(g.stats.rating, g.stats.ratings)}</small>${spark(g.analytics.daily)}</div></div></article>`).join('') || '<div class="empty">No games yet. Publish from MOD Studio while signed in.</div>'}</section>
    <section class="panel stack" data-testid="dash-drafts"><div class="kicker">Drafts (synced from Studio)</div><ul class="log">${d.drafts.map((x: any) => `<li>${esc(x.title)} <small>${esc(x.updatedAt.slice(0, 16).replace('T', ' '))}</small> <a href="/mod/studio?project=${esc(x.id)}"><u>open</u></a></li>`).join('') || '<li class="muted">No server drafts yet.</li>'}</ul></section>
    <section class="panel stack" data-testid="earnings"><div class="kicker">Earnings</div><div class="notice">${esc(d.earnings.note)}</div>${d.earnings.byKind.length ? `<table class="scoretable"><thead><tr><th>Type</th><th>Mode</th><th>Orders</th><th>Gross</th><th>Creator share</th><th>MOD share</th></tr></thead><tbody>${d.earnings.byKind.map((e: any) => `<tr><td>${esc(e.kind)}</td><td>${esc(e.mode ?? '')}${e.lamports ? ` <small>${(Number(e.lamports) / 1e9).toLocaleString()} SOL</small>` : ''}</td><td>${e.n}</td><td>${money(e.gross)}</td><td>${money(e.creator)}</td><td>${money(e.platform)}</td></tr>`).join('')}</tbody></table>` : ''}<small class="muted">Splits: paid games, premium templates and cosmetics 85% creator / 15% MOD; tips 95% / 5%.</small>${d.paymentsMode === 'test' || d.paymentsMode === 'devnet' ? '<a class="button secondary" href="/mod/shop">Manage products</a>' : ''}</section></div>`;
  main.querySelectorAll<HTMLButtonElement>('[data-vis]').forEach((b) => b.addEventListener('click', async () => {
    const [id, vis] = b.dataset.vis!.split(':');
    try { await api.gameSettings(id!, { visibility: vis }); void dashboardPage(main, user); } catch (e) { const n = h(main, '#d-note'); n.hidden = false; n.className = 'notice error'; n.textContent = (e as Error).message; }
  }));
}

/** Moderation console (moderators/admins): reports, actions, audit log, platform counts. */
export async function adminPage(main: HTMLElement): Promise<void> {
  let q: Record<string, any>;
  try { q = await api.adminQueue(); } catch (e) { main.innerHTML = `<div class="notice error" data-testid="admin-error">${esc((e as Error).message)}</div>`; return; }
  const actions: Record<string, string[]> = { game: ['hide_game', 'dismiss'], comment: ['hide_comment', 'dismiss'], user: ['suspend_user', 'dismiss'] };
  main.innerHTML = `<div class="stack"><div><div class="kicker">Moderation, ${esc(q.role)}</div><h1>Reports</h1></div>
    <div class="stats">${[['Users', q.counts.users], ['Public games', q.counts.games], ['Recorded plays', q.counts.plays], ['Open reports', q.counts.open]].map(([k, v]) => `<div class="stat"><small>${k}</small><b>${v}</b></div>`).join('')}</div>
    <div id="a-note" role="status" hidden></div>
    <section class="panel stack" data-testid="reports">${q.reports.map((r: any) => `<div class="libitem" data-report="${esc(r.id)}"><b>${esc(r.targetType)}</b> · ${esc(r.reason)} · reported by ${esc(r.reporter ?? 'deleted user')} <small>${esc(r.createdAt.slice(0, 16).replace('T', ' '))}</small>
      <small class="muted">${esc(r.details)}</small><small>${esc(JSON.stringify(r.target))}</small><div class="row">${actions[r.targetType]!.map((a) => `<button class="secondary small" data-act="${esc(r.id)}:${a}">${a.replace('_', ' ')}</button>`).join('')}</div></div>`).join('') || '<div class="empty">No open reports.</div>'}</section>
    ${q.role === 'admin' ? `<section class="panel stack"><div class="kicker">Roles</div><form id="a-role" class="row"><input name="handle" placeholder="handle" required aria-label="User handle"><select name="role" aria-label="Role"><option>player</option><option>moderator</option><option>admin</option></select><button class="secondary small">Set role</button></form></section>` : ''}
    <section class="panel stack"><div class="kicker">Audit log</div><ul class="log" data-testid="audit">${q.log.map((l: any) => `<li><small>${esc(l.created_at.slice(0, 16).replace('T', ' '))}</small> ${esc(l.actor ?? 'system')} · ${esc(l.action)} · ${esc(l.target_type)}</li>`).join('')}</ul></section></div>`;
  const say = (t: string, bad = false) => { const n = h(main, '#a-note'); n.hidden = false; n.className = `notice ${bad ? 'error' : 'good'}`; n.textContent = t; };
  main.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) => b.addEventListener('click', async () => { const [id, action] = b.dataset.act!.split(':'); try { await api.resolveReport(id!, action!); void adminPage(main); } catch (e) { say((e as Error).message, true); } }));
  main.querySelector<HTMLFormElement>('#a-role')?.addEventListener('submit', async (e) => { e.preventDefault(); const d = new FormData(e.target as HTMLFormElement); try { await api.setRole(String(d.get('handle')), String(d.get('role'))); say('Role updated'); } catch (err) { say((err as Error).message, true); } });
}

/** Marketplace: products, test-mode purchases with revenue split, creator listing. Disabled by default. */
export async function shopPage(main: HTMLElement, user: PublicUser | null): Promise<void> {
  let s: { paymentsMode: string; products: Record<string, any>[] };
  try { s = await api.products(); } catch (e) { main.innerHTML = `<div class="notice error">${esc((e as Error).message)}</div>`; return; }
  const test = s.paymentsMode === 'test', devnet = s.paymentsMode === 'devnet', listing = test || devnet;
  main.innerHTML = `<div class="stack"><div><div class="kicker">Marketplace</div><h1>Shop</h1></div>
    <div class="notice ${listing ? '' : 'error'}" data-testid="payments-mode">${test ? 'TEST MODE: purchases are simulated ledger entries. No payment processor, wallet or blockchain is used and no money moves.' : devnet ? 'DEVNET DEMONSTRATION: purchases are real Solana devnet transfers from your linked wallet, verified by MOD on devnet before access is granted. Devnet SOL has no monetary value. Mainnet payments are disabled.' : 'Payments are disabled until security, legal and payment release requirements are met. Products are listed for preview only.'}</div>
    <small class="muted">Revenue split: paid games, premium templates and cosmetics 85% creator / 15% MOD; tips 95% / 5%. MOD has no token, land sales, loot boxes or wagering.</small>
    <div id="s-note" role="status" hidden></div>
    <div class="grid" data-testid="products">${s.products.map((p) => `<article class="panel stack"><div class="kicker">${esc(p.kind.replace('_', ' '))}</div><h3>${esc(p.title)}</h3><p class="muted">${esc(p.description)}</p><small>by <a href="/mod/u/${esc(p.creator.handle)}"><u>${esc(p.creator.displayName)}</u></a>${p.gameSlug ? ` · <a href="/mod/g/${esc(p.gameSlug)}"><u>game</u></a>` : ''}</small><b>${money(p.priceCents)}</b><small class="muted">Creator ${money(p.split.creatorCents)} · MOD ${money(p.split.platformCents)}</small>${user && test ? `<button data-buy="${esc(p.id)}">Buy (test)</button>` : user && devnet ? `<button data-buy-devnet="${esc(p.id)}">Buy with devnet SOL</button>` : '<button disabled>Purchases unavailable</button>'}</article>`).join('') || '<div class="empty">No products yet.</div>'}</div>
    <div id="s-wallet"></div>
    ${user && listing ? `<section class="panel stack"><div class="kicker">List a product</div><form id="s-new" class="fieldgrid"><label>Type<select name="kind"><option value="cosmetic">Cosmetic</option><option value="premium_template">Premium template (your game)</option><option value="paid_game">Paid game (your game)</option></select></label><label>Title<input name="title" maxlength="80" required></label><label>Price (cents)<input name="priceCents" type="number" min="50" max="100000" value="199"></label><label>Game id (for games/templates)<input name="gameId"></label><button>List product</button></form></section>` : ''}</div>`;
  const say = (t: string, bad = false) => { const n = h(main, '#s-note'); n.hidden = false; n.className = `notice ${bad ? 'error' : 'good'}`; n.textContent = t; };
  main.querySelectorAll<HTMLButtonElement>('[data-buy]').forEach((b) => b.addEventListener('click', async () => { try { const r = await api.purchase(b.dataset.buy!); say(`${r.note} Creator ${money(r.creatorCents)}, MOD ${money(r.platformCents)}.`); } catch (e) { say((e as Error).message, true); } }));
  main.querySelectorAll<HTMLButtonElement>('[data-buy-devnet]').forEach((b) => b.addEventListener('click', async () => { const m = await import('../solana/ui.ts'); await m.pay(h(main, '#s-wallet'), { kind: 'product', productId: b.dataset.buyDevnet! }, say); }));
  main.querySelector<HTMLFormElement>('#s-new')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = new FormData(e.target as HTMLFormElement);
    try { const r = await api.createProduct({ kind: d.get('kind'), title: d.get('title'), priceCents: Number(d.get('priceCents')), ...(String(d.get('gameId') ?? '') ? { gameId: String(d.get('gameId')) } : {}) }); say(`Listed. Split per sale: creator ${money(r.split.creatorCents)}, MOD ${money(r.split.platformCents)}.`); setTimeout(() => void shopPage(main, user), 600); }
    catch (err) { say((err as Error).message, true); }
  });
}
