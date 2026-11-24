import type { InputSource } from './contract';
export type UiAction = { type: 'START' | 'MENU' | 'RETRY' | 'NEXT' | 'PAUSE' | 'GUIDE' }
  | { type: 'MODE'; mode: 'solo' | 'duel' }
  | { type: 'MAP'; index: number }
  | { type: 'SOURCE'; source: InputSource }
  | { type: 'CALIBRATE'; force: boolean };
