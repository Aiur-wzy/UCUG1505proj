import type { GameState } from '../core/gameState';
import { levels } from '../config/levels';
import { totalShots } from '../core/modeRules';

export const flowSteps = ['select', 'adjust', 'armed', 'resolving'] as const;
export function flowPresentation(state: GameState) {
  const c = state.context;
  const player = state.mode === 'duel' ? `Team ${c.activePlayerId} · ` : '';
  if (state.paused) return { step: -1, label: 'PAUSED', title: 'Take a little breather', detail: 'Choose Resume when ready. Lock your aim again before launching.' };
  if (c.scene === 'calibration') return { step: -1, label: 'GLOVE SETUP', title: 'Let us meet your hands', detail: 'Complete the three poses in the control window, or choose Continue with keyboard.' };
  if (c.scene === 'result') return { step: 4, label: 'ROUND COMPLETE', title: state.mode === 'solo' ? state.result?.passed ? 'Target reached!' : 'Try another flight' : state.result?.winner ? `Team ${state.result.winner} wins!` : 'A well-matched draw', detail: state.mode === 'solo' ? state.result?.passed && state.levelIndex < levels.length - 1 ? 'Continue to the next level or try this one again.' : 'Retry this level or choose another from the menu.' : 'A rematch switches the starting team.' };
  if (c.scene === 'menu') return { step: -1, label: 'WELCOME', title: 'Choose a game to begin', detail: 'Aim and launch here. Bird selection stays beside the rink.' };
  const copy = {
    select: { label: '01 / CHOOSE', title: `${player}Pick your bird`, detail: state.mode === 'duel' ? `Choose one of your four birds on the ${c.activePlayerId === 'A' ? 'left' : 'right'}, or press 1–4. Land in scoring zones to build your team’s total.` : 'Choose one of the four birds on the right, or press 1–4. Use the available birds to reach your target.' },
    adjust: { label: '02 / AIM', title: `${player}Find your line`, detail: c.previewSource === 'motion' ? c.motionEnabled ? 'Turn your hands to aim. Spread them for more power. Press Enter to lock.' : 'Bring your hands together to get ready, or switch to keyboard controls.' : 'Move the mouse or use left/right to aim. Scroll or use up/down for power. Enter locks your aim.' },
    armed: { label: '03 / LAUNCH', title: `${player}Locked. Press Space!`, detail: 'Aim and power are fixed. Esc unlocks them. The countdown also releases the lock.' },
    resolving: { label: '04 / GLIDE', title: 'Enjoy the glide', detail: state.shotsTaken === totalShots(state.mode, state.levelIndex) ? 'Final bird! Results appear once every bird and effect settles.' : state.mode === 'duel' ? `Team ${c.activePlayerId === 'A' ? 'B' : 'A'} is next. Wait for the field to settle.` : 'Your next turn starts automatically when the field settles.' },
    inactive: { label: 'GET READY', title: 'Ready for takeoff', detail: levels[state.levelIndex].hint },
  }[c.phase];
  return { ...copy, step: flowSteps.findIndex(step => step === c.phase) };
}
