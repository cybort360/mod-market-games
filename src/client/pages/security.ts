import { api } from '../api.ts';
import { h } from '../ui.ts';

export function securityPanel(el: HTMLElement): void {
  el.innerHTML = `<div class="pf-title"><h2>Password and recovery</h2><small>Save a recovery code before losing access. Email resets are unavailable. Updating security signs out your other sessions.</small></div>
    <form class="pf-form" id="security-form"><label>Current password<input name="currentPassword" type="password" autocomplete="current-password" maxlength="200" required></label><label>New password (optional)<input name="password" type="password" autocomplete="new-password" minlength="10" maxlength="200" aria-describedby="security-hint"></label><small id="security-hint">Leave blank to generate a recovery code without changing your password. Every update replaces the previous code.</small><button class="small">Update security and generate code</button><p role="status" hidden></p></form>
    <div class="notice good stack" id="recovery-result" hidden><b>Save your recovery code</b><p>Store this code in your password manager. MOD shows the code only once. Anyone with your email and code gains access to your account.</p><code style="overflow-wrap:anywhere" id="recovery-value"></code><button class="secondary small" id="download-recovery">Download recovery code</button></div>`;
  const f = h<HTMLFormElement>(el, 'form');
  f.onsubmit = async (e) => {
    e.preventDefault();
    const b = h<HTMLButtonElement>(f, 'button'), status = h(f, '[role=status]');
    const data = new FormData(f);
    b.disabled = true; status.hidden = true; h(el, '#recovery-result').hidden = true;
    try {
      const r = await api.updateSecurity(String(data.get('currentPassword')), String(data.get('password') || '') || undefined);
      f.reset(); h(el, '#recovery-value').textContent = r.recoveryCode; h(el, '#recovery-result').hidden = false;
      h<HTMLButtonElement>(el, '#download-recovery').onclick = () => {
        const url = URL.createObjectURL(new Blob([`MOD account recovery code\n${r.recoveryCode}\n\nUse with your account email at ${location.origin}/mod/recover\nKeep private. Single use. Replaced by your next security update.\n`], { type: 'text/plain' }));
        const a = document.createElement('a'); a.href = url; a.download = 'mod-recovery-code.txt'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      };
    } catch (err) { status.hidden = false; status.className = 'notice error'; status.textContent = (err as Error).message; }
    finally { b.disabled = false; }
  };
}

export async function recoverPage(main: HTMLElement): Promise<void> {
  document.title = 'Recover your account · MOD';
  main.innerHTML = `<div class="auth-page"><div class="auth-card"><header class="auth-head"><h1>Recover your account</h1><p>Enter your email and the recovery code you saved from account settings. A successful reset uses up the code and signs out previous sessions.</p></header><form class="auth-form"><label>Email<input name="email" type="email" autocomplete="email" maxlength="254" required></label><label>Recovery code<input name="recoveryCode" autocomplete="off" spellcheck="false" maxlength="100" required></label><label>New password<input name="password" type="password" minlength="10" maxlength="200" autocomplete="new-password" required></label><button>Reset password</button><p role="status" hidden></p></form><p class="auth-note">No saved code? Sign in with a linked Solana wallet, if you previously linked one. MOD does not send password reset emails.</p><a href="/mod/account">Back to sign in</a></div></div>`;
  const f = h<HTMLFormElement>(main, 'form');
  f.onsubmit = async (e) => {
    e.preventDefault(); const b = h<HTMLButtonElement>(f, 'button'), status = h(f, '[role=status]'), d = new FormData(f);
    b.disabled = true; status.hidden = true;
    try { await api.recover(String(d.get('email')), String(d.get('recoveryCode')), String(d.get('password'))); location.href = '/mod/me#settings'; }
    catch (err) { status.hidden = false; status.className = 'notice error'; status.textContent = (err as Error).message; b.disabled = false; }
  };
}
