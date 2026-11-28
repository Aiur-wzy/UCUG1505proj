import { language, translate } from '../../i18n';
/** Move the live controls, preserving their listeners and camera, into a same-origin window.
 * The opener remains the only owner of the host, physics world and motion controller. */
export class ControlWindow {
  private popup: Window | null = null;
  private monitor: ReturnType<typeof setInterval> | undefined;
  private styles: MutationObserver | null = null;
  private styleEvents: AbortController | null = null;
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
    // Complete the initial blank document before attaching the live deck or
    // lifecycle listeners, so its initial navigation cannot discard the controls.
    doc.open();
    doc.write('<!doctype html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body></body></html>');
    doc.close();
    doc.documentElement.lang = language();
    doc.title = translate('Controls · Flock & Flick');
    doc.body.className = 'controller-window';
    doc.body.tabIndex = -1;
    const styleAnchor = doc.createComment('Shared game styles');
    doc.head.append(styleAnchor);
    const mirrors = new Map<Element, HTMLLinkElement | HTMLStyleElement>();
    const watched = new Set<HTMLLinkElement>();
    this.styleEvents = new AbortController();
    const copyStyles = () => {
      if (popup.closed) return;
      const sources = Array.from(document.head.querySelectorAll<HTMLLinkElement | HTMLStyleElement>('link[rel="stylesheet"],style'));
      let previous: Node = styleAnchor;
      for (const source of sources) {
        let css: string | undefined;
        if (source instanceof HTMLStyleElement) css = source.textContent ?? '';
        else {
          if (!watched.has(source)) {
            source.addEventListener('load', copyStyles, { signal: this.styleEvents!.signal });
            watched.add(source);
          }
          // Game CSS is local and self-contained. Share the parsed stylesheet
          // immediately, without a second fetch from an about:blank popup.
          try { if (source.sheet) css = Array.from(source.sheet.cssRules, rule => rule.cssText).join('\n'); }
          catch { /* Cross-origin styles, if added later, retain a normal link. */ }
          if (!source.sheet) {
            // Keep the previous sheet while the opener loads a replacement.
            const loaded = mirrors.get(source);
            if (loaded) {
              if (previous.nextSibling !== loaded) doc.head.insertBefore(loaded, previous.nextSibling);
              previous = loaded;
            }
            continue;
          }
        }
        let copy = mirrors.get(source);
        const tag = css === undefined ? 'LINK' : 'STYLE';
        if (!copy || copy.tagName !== tag) {
          const replacement = doc.createElement(tag.toLowerCase()) as HTMLLinkElement | HTMLStyleElement;
          if (copy) copy.replaceWith(replacement);
          copy = replacement; mirrors.set(source, copy);
        }
        if (css !== undefined) {
          if (copy.textContent !== css) copy.textContent = css;
        } else if (source instanceof HTMLLinkElement) {
          copy.setAttribute('rel', 'stylesheet');
          if (copy.getAttribute('href') !== source.href) copy.setAttribute('href', source.href);
        }
        if (copy.media !== source.media) copy.media = source.media;
        copy.disabled = source.disabled;
        // Retain loaded sheets and their order; lazy imports only append new styles.
        if (previous.nextSibling !== copy) doc.head.insertBefore(copy, previous.nextSibling);
        previous = copy;
      }
      for (const [source, copy] of mirrors) if (!sources.includes(source as HTMLLinkElement | HTMLStyleElement)) {
        copy.remove(); mirrors.delete(source);
      }
    };
    copyStyles();
    // Motion styles arrive with a lazy import; Vite may also replace styles during development.
    this.styles = new MutationObserver(records => {
      const stylesheet = (node: Node) => node instanceof Element && node.matches('link,style');
      if (records.some(record => stylesheet(record.target) || stylesheet(record.target.parentNode!)
        || [...record.addedNodes, ...record.removedNodes].some(stylesheet))) copyStyles();
    });
    this.styles.observe(document.head, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['href','rel','media','disabled','crossorigin','integrity'] });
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
    this.styleEvents?.abort(); this.styleEvents = null;
    popup.removeEventListener('pagehide', this.onClose);
    this.home.append(this.deck);
    this.changed(null);
    if (!popup.closed) popup.close();
    this.restoring = false;
  }
  destroy(): void { this.restore(); }
}
