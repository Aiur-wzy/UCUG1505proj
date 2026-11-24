import { language, translate } from '../../i18n';
/** Move the live controls, preserving their listeners and camera, into a same-origin window.
 * The opener remains the only owner of the host, physics world and motion controller. */
export class ControlWindow {
  private popup: Window | null = null;
  private monitor: ReturnType<typeof setInterval> | undefined;
  private styles: MutationObserver | null = null;
  private restoring = false;
  private readonly home: HTMLElement;

  constructor(readonly deck: HTMLElement, private changed: (popup: Window | null) => void) {
    this.home = deck.parentElement!;
  }
  get window(): Window | null { return this.popup && !this.popup.closed ? this.popup : null; }

  open(): boolean {
    if (this.window) { this.window.focus(); return true; }
    // Must run directly from a click: no asynchronous work before window.open.
    const popup = window.open('', '', 'popup=yes,width=500,height=900,resizable=yes,scrollbars=yes');
    if (!popup) return false;
    this.popup = popup;
    const doc = popup.document;
    doc.documentElement.lang = language();
    doc.title = translate('Controls · Flock & Flick');
    doc.head.innerHTML = '<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">';
    doc.body.className = 'controller-window';
    doc.body.tabIndex = -1;
    const styleMount = doc.createElement('div');
    doc.head.append(styleMount);
    const copyStyles = () => {
      if (popup.closed) return;
      styleMount.replaceChildren(...Array.from(document.querySelectorAll('link[rel="stylesheet"],style'), node => node.cloneNode(true)));
    };
    copyStyles();
    // Motion styles arrive with a lazy import; Vite may also replace styles during development.
    this.styles = new MutationObserver(copyStyles);
    this.styles.observe(document.head, { childList: true, subtree: true, characterData: true });
    doc.body.append(this.deck);
    popup.addEventListener('pagehide', this.onClose);
    this.monitor = setInterval(() => { if (popup.closed) this.restore(); }, 400);
    this.changed(popup);
    popup.focus();
    doc.body.focus();
    return true;
  }
  private onClose = () => this.restore();
  restore(): void {
    if (!this.popup || this.restoring) return;
    this.restoring = true;
    const popup = this.popup;
    this.popup = null;
    clearInterval(this.monitor);
    this.styles?.disconnect(); this.styles = null;
    popup.removeEventListener('pagehide', this.onClose);
    this.home.append(this.deck);
    this.changed(null);
    if (!popup.closed) popup.close();
    this.restoring = false;
  }
  destroy(): void { this.restore(); }
}
