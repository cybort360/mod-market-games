import { api, ApiError, type GameCard, type PublicUser } from '../api.ts';
import { I, icon } from '../icons.ts';
import { esc, h } from '../ui.ts';
import { confirmDialog } from '../dialog.ts';
import { grid, money } from '../platform.ts';
import { progress, saves } from '../game/storage.ts';

const note = (root: HTMLElement, t: string, bad = false) => { const n = h(root, '#p-note'); n.hidden = false; n.className = `notice ${bad ? 'error' : 'good'}`; n.textContent = t; };

/** Public creator profile: portfolio, remixes, followers, performance. */
export async function userPage(main: HTMLElement, handle: string, user: PublicUser | null, cfg: { paymentsMode: string }): Promise<void> {
  let p: Record<string, any>;
  try { p = await api.profile(handle); } catch (e) { main.innerHTML = `<div class="notice error">${esc((e as Error).message)}</div>`; return; }
  main.innerHTML = `<div class="stack"><div class="row between"><div><div class="kicker">Creator</div><h1 data-testid="profile-name">${esc(p.displayName)}</h1><small class="muted">@${esc(p.handle)} · joined ${esc(String(p.joinedAt).slice(0, 10))}${p.suspended ? ' · suspended' : ''}</small>${p.bio ? `<p class="lede">${esc(p.bio)}</p>` : ''}</div>
    <div class="row">${user && !p.isMe ? `<button id="p-follow" data-testid="follow">${p.following ? `${icon(I.check)} Following` : `${icon(I.follow)} Follow`}</button>` : ''}${user && !p.isMe && cfg.paymentsMode === 'test' ? '<button class="secondary" id="p-tip">Tip $5 (test mode)</button>' : ''}${user && !p.isMe && cfg.paymentsMode === 'devnet' ? '<button class="secondary" id="p-tip-devnet" data-testid="tip-devnet">Tip $5 (devnet SOL)</button>' : ''}${p.isMe ? '<a class="button secondary" href="/mod/me">Edit profile</a>' : ''}</div></div>
    <div id="p-note" role="status" hidden></div><div id="p-wallet-host"></div><small class="muted" id="p-wallet-id"></small>
    <div class="stats" data-testid="creator-stats">${[['Followers', p.stats.followers], ['Following', p.stats.following], ['Published games', p.games.length], ['Plays of their games', p.stats.plays], ['Average rating', p.stats.rating ?? '—'], ['Remixed by others', p.remixedBy]].map(([k, v]) => `<div class="stat"><small>${k}</small><b>${esc(v)}</b></div>`).join('')}</div>
    <section class="section"><div class="section-head"><h2>Published games</h2></div>${grid(p.games as GameCard[], 'No public games yet.')}</section>
    ${p.remixes.length ? `<section class="section"><div class="section-head"><h2>Remixes</h2></div>${grid(p.remixes as GameCard[], '')}</section>` : ''}
    ${(p.portfolio as { id: string; title: string; games: GameCard[] }[]).map((c) => `<section class="section"><div class="section-head"><div><div class="kicker">Collection</div><h2>${esc(c.title)}</h2></div></div>${grid(c.games, 'Empty collection.')}</section>`).join('')}</div>`;
  main.querySelector('#p-follow')?.addEventListener('click', async () => { try { await api.follow(p.handle, !p.following); void userPage(main, handle, user, cfg); } catch (e) { note(main, (e as Error).message, true); } });
  void api.userWallet(p.handle).then((r) => { if (r.wallet) { const el = h(main, '#p-wallet-id'); el.dataset.testid = 'creator-wallet'; el.innerHTML = `Solana identity: <a href="${esc(r.wallet.explorer)}" target="_blank" rel="noreferrer"><code>${esc(r.wallet.address)}</code></a> (verified by wallet signature)`; } }, () => {});
  main.querySelector('#p-tip-devnet')?.addEventListener('click', async () => { const m = await import('../solana/ui.ts'); await m.pay(h(main, '#p-wallet-host'), { kind: 'tip', creator: p.handle, amountCents: 500 }, (t, bad) => note(main, t, bad)); });
  main.querySelector('#p-tip')?.addEventListener('click', async () => { try { const r = await api.tip(p.handle, 500); note(main, `${r.note} Creator receives ${money(r.creatorCents)}, MOD ${money(r.platformCents)}.`); } catch (e) { note(main, (e as Error).message, true); } });
}

const GAME_TITLE: Readonly<Record<string, string>> = { city: 'Market City', arcade: 'Volatility', wars: 'Narrative Wars' };
const outcomeTag = (o: string | null) => (o === 'won' ? '<span class="pf-outcome won">Won</span>' : o ? `<span class="pf-outcome">${esc(o[0]!.toUpperCase() + o.slice(1))}</span>` : '<span class="pf-outcome open">Unfinished</span>');
const when = (iso: string) => iso.slice(0, 16).replace('T', ' ');

/** Player profile: header and numbers, then Overview (activity, achievements, progress, favourites, follows) and Settings (profile, wallet, deletion). */
export async function mePage(main: HTMLElement, user: PublicUser | null): Promise<void> {
  if (!user) { main.innerHTML = '<div class="notice">Sign in to see your profile. <a href="/mod/account"><u>Sign in</u></a></div>'; return; }
  let m: Record<string, any>;
  try { m = await api.myProfile(); } catch (e) { main.innerHTML = `<div class="notice error">${esc((e as Error).message)}</div>`; return; }
  const local = progress.all();
  const savedKeys = Object.keys(localStorage).filter((k) => k.startsWith('mod.save.')).map((k) => ({ key: k.slice(9), slot: saves.load(k.slice(9)) })).filter((x) => x.slot);
  const chainOn = await api.solanaOn().then(() => true, () => false);
  const ach = m.achievements as { id: string; label: string; description: string; earned: boolean }[];
  const earned = ach.filter((a) => a.earned).length;
  const p = m.profile;
  const stats: [string, string | number][] = [['Achievements', `${earned} of ${ach.length}`], ['Recent plays', m.recent.length], ['Verified scores', m.scores.length], ['Favourites', m.favourites.length], ['Following', m.following.length]];
  const empty = (t: string) => `<p class="pf-empty">${t}</p>`;
  main.innerHTML = `<div class="pf">
    <header class="pf-head">
      <span class="pf-avatar" aria-hidden="true">${esc((p.displayName.trim()[0] ?? '?').toUpperCase())}</span>
      <div class="pf-id"><h1>${esc(p.displayName)}</h1><p class="pf-meta">@${esc(p.handle)} · ${esc(p.role)} · joined ${esc(String(p.joinedAt).slice(0, 10))}</p>${p.bio ? `<p class="pf-bio">${esc(p.bio)}</p>` : ''}</div>
      <a class="button secondary small" href="/mod/u/${esc(p.handle)}">View public profile</a>
    </header>
    <dl class="pf-stats">${stats.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
    <div class="pf-tabs" role="tablist" aria-label="Profile">
      <button role="tab" id="tab-overview" aria-controls="pane-overview" data-tab="overview">Overview</button>
      <button role="tab" id="tab-settings" aria-controls="pane-settings" data-tab="settings">Settings</button>
    </div>
    <div id="p-note" role="status" hidden></div>
    <div class="pf-pane" id="pane-overview" role="tabpanel" aria-labelledby="tab-overview">
      <section class="pf-card" data-testid="achievements"><div class="pf-title"><h2>Achievements</h2><small>${earned} of ${ach.length} earned from your play, scores and community activity</small></div>
        <ul class="pf-ach">${[...ach].sort((x, y) => Number(y.earned) - Number(x.earned)).map((a) => `<li class="${a.earned ? 'earned' : ''}" data-achievement="${esc(a.id)}">${icon(a.earned ? I.medal : I.pending, { size: 18, label: a.earned ? 'earned' : 'not yet earned' })}<span><b>${esc(a.label)}</b><small>${esc(a.description)}</small></span></li>`).join('')}</ul></section>
      <div class="pf-grid">
        <section class="pf-card" data-testid="history"><div class="pf-title"><h2>Recently played</h2></div>
          ${m.recent.length ? `<ul class="pf-list">${m.recent.slice(0, 10).map((r: any) => `<li><a href="/mod/g/${esc(r.game.slug)}"><b>${esc(r.game.title)}</b><small>${esc(GAME_TITLE[r.game.archetype] ?? r.game.archetype)} · ${esc(when(r.startedAt))}</small></a><span class="pf-right">${outcomeTag(r.outcome)}<span class="pf-score">${r.score ?? '—'}</span></span></li>`).join('')}</ul>` : empty('No games played yet. <a href="/mod">Find something to play</a>.')}</section>
        <section class="pf-card"><div class="pf-title"><h2>Progress on this device</h2></div>
          <ul class="pf-list">${['city', 'arcade', 'wars'].map((g) => `<li><span><b>${GAME_TITLE[g]}</b><small>${local[g]?.plays ?? 0} played · ${local[g]?.wins ?? 0} won</small></span><span class="pf-right"><small>Best</small><span class="pf-score">${local[g]?.best ?? 0}</span></span></li>`).join('')}</ul>
          <div class="pf-title pf-sub"><h3>Verified scores</h3></div>
          ${m.scores.length ? `<ul class="pf-list">${m.scores.map((sc: any) => `<li><span><b>${esc(GAME_TITLE[sc.game] ?? sc.game)}</b><small><a href="/mod/c/${esc(sc.challengeId)}">Challenge</a> · ${esc(sc.outcome)}</small></span><span class="pf-right"><span class="pf-score">${sc.score}</span>${chainOn ? `<button class="secondary small" data-attest="${esc(sc.id)}">Attest</button>` : ''}</span></li>`).join('')}</ul>` : empty('No verified challenge scores yet.')}
          <div class="pf-title pf-sub"><h3>Saved games</h3></div>
          ${savedKeys.length ? `<ul class="pf-list">${savedKeys.map((x) => `<li><span><b>${esc(x.slot!.label)}</b><small>${esc(when(x.slot!.savedAt))} · ${x.slot!.session.actions.length} actions</small></span></li>`).join('')}</ul>` : empty('No saved games on this device.')}
        </section>
      </div>
      ${m.favourites.length ? `<section class="pf-section"><div class="pf-title"><h2>Favourites</h2></div>${grid(m.favourites as GameCard[], '')}</section>` : `<section class="pf-card"><div class="pf-title"><h2>Favourites</h2></div>${empty('No favourites yet. Use the heart on a game page to keep it here.')}</section>`}
      <section class="pf-card" data-testid="following"><div class="pf-title"><h2>Creators you follow</h2></div>
        ${m.following.length ? `<ul class="pf-people">${m.following.map((f: any) => `<li><a href="/mod/u/${esc(f.handle)}"><span class="avatar" aria-hidden="true">${esc((String(f.displayName).trim()[0] ?? '?').toUpperCase())}</span><span><b>${esc(f.displayName)}</b><small>${f.games} ${f.games === 1 ? 'game' : 'games'}</small></span></a></li>`).join('')}</ul>` : empty('Follow creators from their profile or game pages.')}
        ${m.collections.length ? `<div class="pf-title pf-sub"><h3>Collections</h3></div><div class="row">${m.collections.map((c: any) => `<span class="tag">${esc(c.title)} · ${c.n}</span>`).join('')}</div>` : ''}
        ${m.cosmetics.length ? `<div class="pf-title pf-sub"><h3>Cosmetics</h3></div><div class="row">${m.cosmetics.map((c: any) => `<span class="tag">${esc(c.title)}</span>`).join('')}</div>` : ''}</section>
    </div>
    <div class="pf-pane" id="pane-settings" role="tabpanel" aria-labelledby="tab-settings">
      <section class="pf-card"><div class="pf-title"><h2>Profile</h2><small>Shown on your public profile, your games and your comments.</small></div>
        <form id="p-profile" class="pf-form"><label>Display name<input name="displayName" maxlength="40" value="${esc(p.displayName)}"></label><label>Bio<textarea name="bio" maxlength="280" rows="3" placeholder="A line or two about you and what you make">${esc(p.bio)}</textarea></label><button class="small">Save profile</button></form></section>
      <section class="pf-card" id="account-security"></section>
      ${chainOn ? '<section class="pf-card" id="p-wallet" data-testid="wallet-panel"></section>' : ''}
      <section class="pf-card pf-danger"><div class="pf-title"><h2>Delete account</h2><small>Deletes your account, ratings, comments, favourites, follows, collections and drafts. Your published games are removed from public view; play history is kept only as anonymous totals. This can’t be undone.</small></div>
        <form id="p-delete" class="pf-form pf-inline"><label>Password<input type="password" name="password" autocomplete="current-password" required></label><button class="secondary small danger">Delete my account</button></form></section>
    </div>
  </div>`;
  const show = (tab: string) => {
    for (const b of main.querySelectorAll<HTMLButtonElement>('[role=tab]')) { const on = b.dataset.tab === tab; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; }
    h(main, '#pane-overview').hidden = tab !== 'overview';
    h(main, '#pane-settings').hidden = tab !== 'settings';
  };
  show(location.hash === '#settings' ? 'settings' : 'overview');
  main.querySelector('.pf-tabs')!.addEventListener('click', (e) => { const t = (e.target as Element).closest<HTMLButtonElement>('[data-tab]')?.dataset.tab; if (!t) return; show(t); history.replaceState(null, '', t === 'settings' ? '#settings' : location.pathname); });
  main.querySelector('.pf-tabs')!.addEventListener('keydown', (e) => { const k = (e as KeyboardEvent).key; if (k !== 'ArrowLeft' && k !== 'ArrowRight') return; const next = h<HTMLButtonElement>(main, '[role=tab]:not([aria-selected=true])'); next.click(); next.focus(); });
  void import('./security.ts').then((m) => m.securityPanel(h(main, '#account-security')));
  if (chainOn) void import('../solana/ui.ts').then((m) => { void m.walletPanel(h(main, '#p-wallet')); m.attestButtons(main); });
  h<HTMLFormElement>(main, '#p-profile').addEventListener('submit', async (e) => { e.preventDefault(); const d = new FormData(e.target as HTMLFormElement); try { await api.updateProfile({ displayName: String(d.get('displayName')), bio: String(d.get('bio')) }); note(main, 'Profile saved'); } catch (err) { note(main, (err as Error).message, true); } });
  h<HTMLFormElement>(main, '#p-delete').addEventListener('submit', async (e) => {
    e.preventDefault();
    const ok = await confirmDialog({ title: 'Delete your MOD account?', body: 'This permanently deletes your account, ratings, comments, favourites, follows, collections and drafts. Your published games are removed from public view. It can’t be undone.', confirmLabel: 'Delete account', danger: true });
    if (!ok) return;
    try { await api.deleteAccount(String(new FormData(e.target as HTMLFormElement).get('password'))); location.href = '/mod?deleted=1'; }
    catch (err) { note(main, err instanceof ApiError ? err.message : 'Deletion failed', true); }
  });
}
