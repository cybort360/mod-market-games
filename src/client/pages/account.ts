import { api, ApiError, type PublicUser } from '../api.ts';
import { esc, h } from '../ui.ts';

export type AuthMode = 'signin' | 'signup';

/**
 * Sign in (/mod/account) and create account (/mod/signup) are separate pages, each one card with a
 * link to the other. Signed-in visitors to either page see their account summary instead.
 */
export async function account(main: HTMLElement, user: PublicUser | null, mode: AuthMode = 'signin'): Promise<void> {
  if (user) {
    main.innerHTML = `<div class="panel stack" style="max-width:520px"><div class="kicker">Creator account</div><h2>Signed in as ${esc(user.displayName)}</h2><p class="muted">Versions you publish are linked to this account and show your account name.</p><div class="row"><a class="button" href="/mod/studio">Open studio</a><button class="secondary" id="logout">Sign out</button></div></div>`;
    h<HTMLButtonElement>(main, '#logout').onclick = async () => { await api.logout(); location.href = '/mod'; };
    return;
  }
  const signup = mode === 'signup';
  document.title = `${signup ? 'Create account' : 'Sign in'} · MOD`;
  const fields = signup
    ? `<label>Display name<input name="displayName" maxlength="40" autocomplete="nickname" required aria-describedby="name-hint"></label><small class="auth-hint" id="name-hint">Shown on games you publish and on your comments.</small>
       <label>Email<input name="email" type="email" autocomplete="email" required></label>
       <label>Password<input name="password" type="password" minlength="10" autocomplete="new-password" required aria-describedby="pw-hint"></label><small class="auth-hint" id="pw-hint">At least 10 characters.</small>`
    : `<label>Email<input name="email" type="email" autocomplete="username" required></label>
       <label>Password<input name="password" type="password" autocomplete="current-password" required></label>`;
  main.innerHTML = `<div class="auth-page">
    <div class="auth-card">
      <header class="auth-head"><h1>${signup ? 'Create your account' : 'Sign in'}</h1>
        <p>${signup ? 'Publish games under your name, rate and comment, follow creators and keep your progress on any device.' : 'Welcome back. Sign in to publish, rate and pick up your progress.'}</p></header>
      <form class="auth-form" id="${signup ? 'register' : 'login'}" novalidate>${fields}
        <button type="submit">${signup ? 'Create account' : 'Sign in'}</button>
        <div class="notice" role="status" hidden></div></form>
      ${signup ? '' : '<section class="auth-wallet" id="wallet-login" hidden></section>'}
      <p class="auth-switch" data-testid="auth-switch">${signup ? 'Already have an account? <a href="/mod/account">Sign in</a>' : 'New to MOD? <a href="/mod/signup">Create an account</a>'}</p>
    </div>
    <p class="auth-note">Playing never needs an account.</p>
  </div>`;
  if (!signup) void api.solanaOn().then(async () => { const el = h(main, '#wallet-login'); el.hidden = false; (await import('../solana/ui.ts')).walletLogin(el); }, () => {});
  const f = h<HTMLFormElement>(main, 'form');
  const submit = h<HTMLButtonElement>(f, 'button[type=submit]');
  f.onsubmit = async (e) => {
    e.preventDefault();
    const d = new FormData(f), note = h(f, '[role=status]');
    const v = (k: string) => String(d.get(k) ?? '');
    submit.disabled = true;
    try {
      if (signup) await api.register(v('email'), v('password'), v('displayName'));
      else await api.login(v('email'), v('password'));
      location.href = '/mod/studio';
    } catch (err) {
      submit.disabled = false;
      note.hidden = false;
      note.className = 'notice error';
      note.textContent = err instanceof ApiError && err.details.length ? err.details.map((x) => `${x.path} ${x.message}`).join(' · ') : (err as Error).message;
    }
  };
}
