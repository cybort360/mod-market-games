import { brandLogo } from '../brand.ts';
import { api, type PublicUser } from './api.ts';
import { esc, h } from './ui.ts';
import { I, icon } from './icons.ts';

const root = h(document, '#app');
const [, route = '', id = ''] = location.pathname.split('/').filter(Boolean);
document.title = 'MOD — The market is your game engine';
const NAV_ICON = { discover: I.discover, studio: I.studio, market: I.market, shop: I.shop, dashboard: I.dashboard, admin: I.admin, me: I.user } as const;
const navIcon = (k: keyof typeof NAV_ICON) => icon(NAV_ICON[k], { size: 18 });
const mark = brandLogo();
const nav = (href: string, label: string, r: string, k: keyof typeof NAV_ICON, extra = '') => `<a href="${href}" ${route === r ? 'class="active" aria-current="page"' : ''} ${extra}>${navIcon(k)}<span>${label}</span></a>`;
const links = () => `${nav('/mod', 'Discover', '', 'discover')}${nav('/mod/studio', 'Studio', 'studio', 'studio')}${nav('/mod/market', 'Market', 'market', 'market')}<span data-paid-nav hidden></span>`;
const ext = (href: string, label: string) => `<a href="${href}" target="_blank" rel="noreferrer">${label}</a>`;

root.innerHTML = `<a class="skip" href="#main">Skip to content</a><div class="app route-${route || 'home'}">
  <header class="topbar"><div class="topbar-in"><a class="brand" href="/mod" aria-label="MOD home">${mark}</a>
    <nav class="primary" aria-label="Main">${links()}<span id="nav-user" class="navgroup"></span></nav>
    <div class="topbar-end"><span class="datastate"><span class="dot demo" id="config-dot"></span><span id="config">Sandbox ready</span></span><a href="/mod/account" id="account-link" class="account-chip ${route === 'account' || route === 'signup' || route === 'me' ? 'active' : ''}">Sign in</a></div></div></header>
  <div class="content"><main class="wrap" id="main" tabindex="-1"></main>
  <footer class="foot"><div class="foot-in"><div class="foot-brand"><a class="brand" href="/mod" aria-label="MOD home">${mark}</a><p>Games whose worlds are built from market data. Play, create, publish and remix.</p></div>
    <div class="foot-col"><b>Data</b>${ext('https://www.coingecko.com', 'Powered by CoinGecko')}${ext('https://www.coingecko.com/en/api', 'Data by CoinGecko API')}${ext('https://www.geckoterminal.com', 'On-chain data provided by GeckoTerminal')}</div>
    <div class="foot-col"><b>Ground rules</b><a href="/mod/terms">Terms and creator rules</a><a href="/mod/privacy">Privacy</a><a href="/mod/help">Help and reporting</a><span>No real-money transactions</span><span>No token, wagering or chance-based paid rewards</span><span>Nothing here is financial advice</span></div>
    <p class="foot-note">Sandbox data is synthetic. Live data availability appears beside each reading. Published content is versioned and immutable; account names identify the publishing account and do not verify a person’s real-world identity.</p></div></footer></div>
  <nav class="tabbar" aria-label="Main (mobile)">${nav('/mod', 'Discover', '', 'discover')}${nav('/mod/studio', 'Studio', 'studio', 'studio')}${nav('/mod/market', 'Market', 'market', 'market')}<span data-paid-nav hidden></span>${nav('/mod/me', 'You', 'me', 'me')}</nav></div>`;
const main = h(root, '#main');

(async () => {
  const [me, cfg] = await Promise.all([api.me().catch(() => ({ user: null as PublicUser | null })), api.config().catch(() => null)]);
  const user = me.user;
  if (cfg?.paymentsMode && cfg.paymentsMode !== 'disabled') root.querySelectorAll<HTMLElement>('[data-paid-nav]').forEach((slot) => { slot.hidden = false; slot.outerHTML = nav('/mod/shop', 'Shop', 'shop', 'shop'); });
  const badge = h(root, '#config');
  badge.textContent = !cfg ? 'Connection unavailable' : cfg.liveConfigured ? 'Live available' : 'Synthetic markets';
  h(root, '#config-dot').className = `dot ${cfg?.liveConfigured ? 'live' : 'demo'}`;
  if (user) {
    const initial = esc(user.displayName.trim().charAt(0).toUpperCase() || '?');
    const link = h<HTMLAnchorElement>(root, '#account-link');
    link.innerHTML = `<span class="avatar" aria-hidden="true">${initial}</span><span class="acct-name">${esc(user.displayName)}</span>`;
    link.title = cfg?.community ? 'Profile and settings' : 'Account';
    if (cfg?.community) link.href = '/mod/me';
    h(root, '#nav-user').innerHTML = cfg?.community ? `${nav('/mod/dashboard', 'Dashboard', 'dashboard', 'dashboard')}${'role' in me && (me.role === 'moderator' || me.role === 'admin') ? nav('/mod/admin', 'Moderation', 'admin', 'admin') : ''}` : '';
  }
  // Every page is its own lazily loaded chunk: game runtimes, the studio editor and wallet code
  // download only on the routes that use them.
  main.innerHTML = '<div class="loading" role="status">Loading…</div>';
  try {
    if (route === 'studio') await (await import('./pages/studio.ts')).studio(main, user);
    else if (route === 'account' || route === 'signup') await (await import('./pages/account.ts')).account(main, user, route === 'signup' ? 'signup' : 'signin');
    else if (route === 'recover') await (await import('./pages/security.ts')).recoverPage(main);
    else if (route === 'terms' || route === 'privacy' || route === 'help') (await import('./pages/information.ts')).information(main, route);
    else if (route === 'demo') await (await import('./pages/demo.ts')).demo(main);
    else if (route === 'market') await (await import('./pages/market.ts')).market(main);
    else if (route === 'c') await (await import('./pages/challenge.ts')).challenge(main, id);
    else if (route === 'daily') await (await import('./pages/challenge.ts')).challenge(main, '', id);
    else if (route === 'p' || route === 'play') await (await import('./pages/player.ts')).player(main, route, id);
    else if (route === 'g') await (await import('./pages/game.ts')).gamePage(main, id, user);
    else if (route === 'u') await (await import('./pages/people.ts')).userPage(main, id, user, { paymentsMode: cfg?.paymentsMode ?? 'disabled' });
    else if (route === 'me') await (await import('./pages/people.ts')).mePage(main, user);
    else if (route === 'dashboard') await (await import('./pages/creator.ts')).dashboardPage(main, user);
    else if (route === 'admin') await (await import('./pages/creator.ts')).adminPage(main);
    else if (route === 'styleguide') (await import('./pages/styleguide.ts')).styleguide(main);
    else if (route === 'shop') await (await import('./pages/creator.ts')).shopPage(main, user);
    else if (!route) await (await import('./pages/home.ts')).home(main);
    else main.innerHTML = '<div class="empty"><h1>Page not found</h1><p>This link no longer points to a MOD page.</p><a class="button" href="/mod">Browse games</a><a href="/mod/studio">Open Studio</a></div>';
  } catch (e) {
    const failedLoad = e instanceof TypeError && /import|module|fetch/i.test(e.message);
    main.innerHTML = `<div class="notice error">${failedLoad ? 'This page couldn’t load (network problem or a new release). Reload to try again.' : esc((e as Error).message)}</div><p><button class="button secondary" id="reload-page">Retry loading</button> <a class="button secondary" href="/mod">Back to discovery</a></p>`;
    h<HTMLButtonElement>(main, '#reload-page').onclick = () => location.reload();
  }
})();
