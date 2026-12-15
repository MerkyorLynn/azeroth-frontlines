import { triggerTactilePulse } from '../platform/minigameAdapter';

interface InputActions {
  ui(action: string): void;
  action(btn: HTMLButtonElement, click: MouseEvent): void;
  canDismiss(): boolean;
  dismissModal(): void;
  selectHero(id: number): void;
}

// Bind once for the page lifetime. Individual battles own their own pointer streams.
export function bindInput(root: HTMLElement, { ui, action, canDismiss, dismissModal, selectHero }: InputActions) {
  document.addEventListener('pointerdown', (e) => {
    const btn = (e.target as Element).closest<HTMLButtonElement>('button[data-action]');
    if (!btn || btn.disabled) return;
    triggerTactilePulse();
    ui(btn.dataset.action!);
  });
  document.addEventListener('click', (e) => {
    const el = e.target as HTMLElement,
      btn = el.closest<HTMLButtonElement>('button[data-action]');
    if (btn && btn.isConnected && !btn.disabled) action(btn, e);
    else if (el.classList.contains('scrim') && canDismiss()) dismissModal();
  });
  document.addEventListener('change', (e) => {
    if (e.target instanceof HTMLSelectElement && e.target.id === 'hero') {
      selectHero(Number(e.target.value));
    }
  });

  // Delegate to the root since both a deck edit and a play replace the hand.
  let tilted: HTMLElement | undefined;
  const motionAllowed = matchMedia('(prefers-reduced-motion:no-preference)');
  function clearTilt() {
    if (!tilted) return;
    for(const property of ['--tilt-x','--tilt-y','--raise','--foil-x','--foil-y','--shift-x','--shift-y'])
      tilted.style.removeProperty(property);
    tilted.removeAttribute('data-lit');
    tilted = undefined;
  }
  function lightCard(e:PointerEvent){
    if(!motionAllowed.matches || !e.isPrimary)return clearTilt();
    const card=(e.target as Element).closest<HTMLElement>('button.hs-card:not(.ghost):not(.locked)');
    if(card!==tilted)clearTilt();
    if(!card)return;
    const r=card.getBoundingClientRect();
    const x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;
    if(Math.min(x,y)<0||Math.max(x,y)>1)return clearTilt();
    tilted=card;
    const style=card.style;
    style.setProperty('--tilt-x',(x-0.5)*16+'deg');
    style.setProperty('--tilt-y',(0.5-y)*14+'deg');
    if(!card.closest('.hand'))style.setProperty('--raise','-4px');
    card.dataset.lit='';
    style.setProperty('--foil-x',100*x+'%');
    style.setProperty('--foil-y',100*y+'%');
    style.setProperty('--shift-x',(x-0.5)*5+'%');
    style.setProperty('--shift-y',(y-0.5)*4+'%');
  }
  root.addEventListener('pointermove', e=>{ if(!e.buttons || !e.target || !(e.target as Element).closest('.hand'))lightCard(e);else clearTilt() },{passive:true});
  root.addEventListener('pointerdown', lightCard, {passive:true});
  root.addEventListener('pointerleave', clearTilt);
  window.addEventListener('pointerup',clearTilt);
  window.addEventListener('pointercancel',clearTilt);
  window.addEventListener('blur',clearTilt);
  motionAllowed.addEventListener?.('change',clearTilt);
}
