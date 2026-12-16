import { button } from './common';

// One physical dialog for nested routes. Keep the original trigger while
// replacing details with artwork, a skill preview or another card.
export function dialogHost(root: HTMLElement) {
  const overlay = document.createElement('div');
  overlay.id = 'overlay';
  document.body.append(overlay);
  let trigger: HTMLElement | null = null;
  let kind = '';
  function show(content: string, type: string) {
    if (!kind) trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    kind = type;
    root.inert = true;
    overlay.innerHTML = `<div class="scrim"><section class="modal ${type}" role="dialog" aria-modal="true" tabindex="-1">
      ${type !== 'result' ? button('close', '×', 'close round', '', 'aria-label="关闭"') : ''}${content}</section></div>`;
    const panel = overlay.querySelector<HTMLElement>('.modal')!;
    const heading = panel.querySelector('h1,h2,h3');
    panel.setAttribute('aria-label', heading?.textContent?.trim() || (type === 'gallery' ? '传奇原画殿堂' : '战线详情'));
    (panel.querySelector<HTMLButtonElement>('button:not([disabled])') ?? panel).focus({ preventScroll:true });
  }
  function close() {
    overlay.replaceChildren();
    root.inert = false;
    kind = '';
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    trigger = null;
  }
  function trapTab(e: KeyboardEvent) {
    if (!kind || e.key !== 'Tab') return false;
    const items = [...overlay.querySelectorAll<HTMLElement>(
      'button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]'
    )].filter(el => el.tabIndex >= 0 && !el.closest('[inert]') && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
    items.push(...document.querySelectorAll<HTMLElement>('.net-bg-queue button'));
    const index = items.indexOf(document.activeElement as HTMLElement);
    if (index < 0 || (e.shiftKey ? index === 0 : index === items.length - 1)) {
      e.preventDefault();
      items[e.shiftKey ? items.length - 1 : 0]?.focus();
    }
    return true;
  }
  return { overlay, show, close, trapTab, get kind() { return kind; } };
}
