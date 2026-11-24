import chinese from './zh-CN.json';
export type Language = 'en' | 'zh-CN';
export const storageKey = 'flock.language';
const dictionary: Record<string, string> = chinese;
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const patterns = Object.entries(dictionary).filter(([key]) => /\{\d+\}/.test(key)).sort(([a], [b]) => b.replace(/\{\d+\}/g, '').length - a.replace(/\{\d+\}/g, '').length).map(([key, value]) => {
  const ids = [...key.matchAll(/\{(\d+)\}/g)].map(m => m[1]);
  const regex = new RegExp('^' + key.split(/\{\d+\}/).map(escape).join('(.+?)') + '$');
  return { regex, ids, value };
});
export function initialLanguage(saved: string | null, browserLanguage: string): Language {
  return saved === 'en' || saved === 'zh-CN' ? saved : /^zh\b/i.test(browserLanguage) ? 'zh-CN' : 'en';
}
let current: Language = 'en';
try { current = initialLanguage(localStorage.getItem(storageKey), navigator.language); } catch { if (typeof navigator !== 'undefined') current = initialLanguage(null, navigator.language); }
const listeners = new Set<() => void>();
export function language(): Language { return current; }
export function setLanguage(value: Language): void {
  if (value !== 'en' && value !== 'zh-CN') return;
  try { localStorage.setItem(storageKey, value); } catch { /* Storage can be disabled; the current session still works. */ }
  if (value === current) return;
  current = value; for (const listener of listeners) listener();
}
export function onLanguageChange(listener: () => void): () => void { listeners.add(listener); return () => listeners.delete(listener); }
/** English source text is the stable message key; unknown external diagnostics keep their original detail. */
export function translate(source: string, locale: Language = current, depth = 0): string {
  if (locale === 'en' || depth > 8) return source;
  const key = source.trim(); if (!key) return source;
  let result = dictionary[key];
  if (result === undefined) {
    const parts = key.split(/( · |(?<=[.!?])\s+(?=[A-Z])|\n)/);
    if (parts.length > 1) result = parts.map((p, i) => i % 2 ? p : translate(p, locale, depth + 1)).join('');
  }
  if (result === undefined) {
    for (const p of patterns) {
      const match = p.regex.exec(key); if (!match) continue;
      result = p.value.replace(/\{(\d+)\}/g, (_s, id: string) => translate(match[p.ids.indexOf(id) + 1], locale, depth + 1)); break;
    }
  }
  return result === undefined ? source : source.slice(0, source.indexOf(key)) + result + source.slice(source.indexOf(key) + key.length);
}

/** Localizes only presentation text/attributes. It never rewrites markup, IDs or input values.
 * Weak records retain canonical English when persistent nodes move into another window.
 * Observing new render output also covers lazy camera and diagnostic panels. */
export function mountLocalization(roots: HTMLElement[]): () => void {
  const texts = new WeakMap<Node, { source: string; shown: string }>();
  const attributes = new WeakMap<Element, Map<string, { source: string; shown: string }>>();
  const attrNames = ['aria-label', 'title', 'placeholder', 'alt'];
  const skip = (node: Node) => !!(node.nodeType === 1 ? node as Element : node.parentElement)?.closest('script,style,pre,code,[data-no-i18n]');
  function localize(node: Node): void {
    if (skip(node)) return;
    if (node.nodeType === 3) {
      const now = node.textContent ?? '', previous = texts.get(node);
      const source = previous && now === previous.shown ? previous.source : now;
      const shown = translate(source); texts.set(node, { source, shown });
      if (now !== shown) node.textContent = shown;
    } else if (node.nodeType === 1) {
      const el = node as Element;
      let cache = attributes.get(el); if (!cache) { cache = new Map(); attributes.set(el, cache); }
      for (const name of attrNames) {
        const now = el.getAttribute(name); if (now === null) continue;
        const previous = cache.get(name), source = previous && now === previous.shown ? previous.source : now, shown = translate(source);
        cache.set(name, { source, shown }); if (now !== shown) el.setAttribute(name, shown);
      }
      for (const child of el.childNodes) localize(child);
    }
  }
  const refresh = () => {
    const docs = new Set(roots.map(root => root.ownerDocument));
    for (const doc of docs) {
      doc.documentElement.lang = current;
      doc.title = translate(doc === document ? 'Flock & Flick' : 'Controls · Flock & Flick');
      for (const select of doc.querySelectorAll<HTMLSelectElement>('[data-language]')) select.value = current;
    }
    roots.forEach(localize);
  };
  const observer = new MutationObserver(records => {
    const changed = new Set<Node>();
    for (const record of records) {
      if (record.type === 'childList') record.addedNodes.forEach(node => changed.add(node));
      else changed.add(record.target);
    }
    changed.forEach(localize);
  });
  for (const root of roots) observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: attrNames });
  const change = (event: Event) => { const el = event.target as HTMLSelectElement; if (el.matches('[data-language]')) setLanguage(el.value as Language); };
  roots.forEach(root => root.addEventListener('change', change));
  const unsubscribe = onLanguageChange(refresh); refresh();
  // A moved deck must update its new document's metadata, without rebuilding its contents.
  const ownerTimer = setInterval(() => { for (const root of roots) if (root.ownerDocument.documentElement.lang !== current) refresh(); }, 200);
  return () => { observer.disconnect(); unsubscribe(); clearInterval(ownerTimer); roots.forEach(root => root.removeEventListener('change', change)); };
}

export function languageControl(): HTMLElement {
  const label = document.createElement('label'); label.className = 'language-control';
  label.innerHTML = '<span>Language</span><select data-language aria-label="Language"><option value="zh-CN" data-no-i18n>中文</option><option value="en" data-no-i18n>English</option></select>';
  (label.querySelector('select')!).value = current; return label;
}
