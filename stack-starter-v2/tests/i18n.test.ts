import { describe, expect, it } from 'vitest';
import { initialLanguage, translate } from '../src/i18n';
import catalog from '../src/i18n/zh-CN.json';
describe('bilingual presentation messages', () => {
  it('respects saved choice, browser language and the English fallback', () => {
    expect(initialLanguage('en', 'zh-CN')).toBe('en'); expect(initialLanguage('zh-CN', 'en-US')).toBe('zh-CN');
    expect(initialLanguage(null, 'zh-TW')).toBe('zh-CN'); expect(initialLanguage('invalid', 'fr')).toBe('en');
  });
  it('preserves English and unknown external diagnostics verbatim', () => {
    expect(translate('  Choose a bird  ', 'en')).toBe('  Choose a bird  ');
    expect(translate('USB driver error COM8: EBUSY', 'zh-CN')).toBe('USB driver error COM8: EBUSY');
  });
  it.each([
    ['Team A · choose your next bird', 'A 队 · 请选择下一只鸟'],
    ['Level 2 · Ramparts of Thorns', '第 2 关 · 荆棘壁垒'],
    ['Sunny, Normal, 2 remaining', '晴晴，普通，剩余 2 只'],
    ['Focus: Record neutral pose (1.5 s countdown)', '当前选项：记录中立姿势（倒计时 1.5 秒）'],
    ['Contact accepted. Contact ready.', '已接受触碰。 触碰已就绪。'],
    ['2 PT', '2 分'],
    ['Hold 1.3 / 3 s · release within 1.5 seconds to confirm', '持续接触 1.3／3 秒 · 在 1.5 秒内松开以确认'],
    ['Hold 2.5 / 3 s · hold for 3 seconds for the long action', '持续接触 2.5／3 秒 · 持续接触满 3 秒触发长按'],
  ])('formats %s without changing numeric values or team IDs', (source, target) => expect(translate(source, 'zh-CN')).toBe(target));
  it('provides an exact Chinese value for every static catalog key', () => {
    for (const [key, value] of Object.entries(catalog)) if (!/\{\d+\}/.test(key)) expect(translate(key, 'zh-CN')).toBe(value);
  });
});
