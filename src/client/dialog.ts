// In-page confirmation dialog for the plain (non-React) pages. Same markup and styles as the
// Studio's dialogs. Resolves true only when the confirm button is pressed; Cancel, the close button,
// Escape and a click outside all resolve false. Cancel has focus, so Enter can't confirm by accident.
import { esc } from './ui.ts';
import { icon, I } from './icons.ts';

export interface ConfirmOptions { title: string; body: string; confirmLabel: string; danger?: boolean }

export function confirmDialog(o: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overlay = document.createElement('div');
    overlay.className = 'overlay ws-modal';
    overlay.innerHTML = `<div class="dialog${o.danger ? ' dialog-danger' : ''}" tabindex="-1" role="${o.danger ? 'alertdialog' : 'dialog'}" aria-modal="true" aria-labelledby="cd-title" aria-describedby="cd-desc">
      <header class="dialog-head"><div><h3 id="cd-title">${esc(o.title)}</h3><p id="cd-desc">${esc(o.body)}</p></div>
        <button type="button" class="ghost small tb-icon" data-act="cancel" aria-label="Close" title="Close (Esc)">${icon(I.close, { size: 16 })}</button></header>
      <footer class="dialog-foot"><button type="button" class="ghost small" data-act="cancel" data-testid="confirm-cancel">Cancel</button>
        <button type="button" class="small${o.danger ? ' destructive' : ''}" data-act="ok" data-testid="confirm-delete">${o.danger ? icon(I.remove, { size: 15 }) : ''}${esc(o.confirmLabel)}</button></footer>
    </div>`;
    const finish = (ok: boolean) => {
      window.removeEventListener('keydown', onKey, true);
      overlay.remove();
      before?.focus();
      resolve(ok);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); finish(false); return; }
      if (e.key !== 'Tab') return;
      // Keep keyboard focus inside the dialog.
      const items = [...overlay.querySelectorAll<HTMLElement>('button')];
      const i = items.indexOf(document.activeElement as HTMLElement);
      const next = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : (i === items.length - 1 ? 0 : i + 1);
      e.preventDefault();
      items[next]?.focus();
    };
    overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) finish(false); });
    overlay.addEventListener('click', (e) => {
      const act = (e.target as Element).closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act) finish(act === 'ok');
    });
    window.addEventListener('keydown', onKey, true);
    document.body.append(overlay);
    overlay.querySelector<HTMLElement>('[data-testid="confirm-cancel"]')?.focus();
  });
}
