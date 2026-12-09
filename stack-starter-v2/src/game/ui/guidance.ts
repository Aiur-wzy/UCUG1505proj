import type { GlovePreparation } from '../../shared/contract';
import type { ContactSession } from '../../input/contact/session';
import type { GameState } from '../core/gameState';
import { flowPresentation } from './flow';

const poses = { neutral: '1/3 · Neutral pose', close: '2/3 · Close pose', far: '3/3 · Far pose', save: '3/3 · Awaiting save' };
const stages = { record: 'Record the indicated pose.', countdown: 'Get into position.', sampling: 'Hold still for one second.', interrupted: 'Bring both gloves back into view.' };
const trackHints: Record<string, string> = {
  PAIR_TOO_CLOSE: 'Move your hands slightly apart', AMBIGUOUS_BLOBS: 'Separate your hands and remove similar background colors',
  POSITION_JUMP: 'Move slowly with both gloves visible.', COLOR_MISSING: 'Bring both gloves back into view.',
  FRAME_TIMEOUT: 'Bring both gloves back into view.', WORKER_FAILED: 'Restart glove tracking.', CAMERA_DENIED: 'Allow camera access or start simulation.'
};
export function playerGuidance(state: GameState, gloves: GlovePreparation | undefined, contact: ContactSession['preparation'], motion: boolean, duel: boolean) {
  const c = state.context, calibration = gloves?.calibration, player = calibration?.player ?? c.activePlayerId ?? 'A';
  const device = gloves?.source === 'simulation' ? 'Simulation' : gloves?.source === 'camera' ? 'Camera' : '';
  const confirmation = contact.requested ? contact.virtual ? 'Virtual contact' : 'Copper contact' : 'Keyboard confirmation';
  const mode = [motion ? 'Glove aiming' : 'Keyboard & mouse', motion && device, confirmation].filter(Boolean).join(' · ');
  const saved = gloves?.saved.includes(player);
  const preset = gloves?.defaultsInUse?.includes(player);
  const profile = motion ? saved ? 'Calibration saved' : preset ? 'Using default calibration.' : 'Awaiting calibration' : 'No calibration needed';
  const show = (status: string, next: string) => ({ mode, status, next });
  const flow = flowPresentation(state);
  const contactBlocked = contact.requested && !contact.ready;
  const deviceHint = contact.setupTarget === '#contact-open' ? 'Open selected port' : !contact.active && contact.status === 'Disconnected.' ? contact.virtual ? 'Connect virtual device' : window.flockSerial ? 'Connect desktop USB' : 'Connect local bridge' : contact.status;
  if (state.paused || c.scene === 'result' || c.phase === 'resolving') return show(flow.title, flow.detail);
  if (c.scene === 'calibration') {
    if (!calibration) return show('Glove setup', device ? 'Starting local tracking…' : 'Choose camera or simulation');
    const prior = duel && player === 'B' && gloves.saved.includes('A') ? 'Player A · Calibration saved · ' : '';
    return show(prior + 'Player ' + player + ' · ' + poses[calibration.step],
      calibration.step === 'save' ? 'Direction and power correct: save calibration' : stages[calibration.stage]);
  }
  if (c.scene === 'menu') {
    const complete = (saved || preset) && (!duel || gloves?.saved.includes('B') || gloves?.defaultsInUse?.includes('B'));
    const plan = motion && !complete ? 'Set up / use gloves' : 'Start a flight';
    return show(contact.testing ? 'Contact test only (no game actions)' : contactBlocked ? 'Waiting for contact' : motion && !complete ? 'Awaiting calibration' : profile + ' · Ready', contact.testing ? 'Finish testing' : contactBlocked ? deviceHint : plan);
  }
  const owner = duel ? 'Team ' + player + ' · ' : '';
  const status = owner + profile;
  const readyStatus = status + (motion && c.motionEnabled ? ' · Gloves ready' : '');
  if (contact.testing) return show(status + ' · Contact test only (no game actions)', 'Finish testing');
  if (motion && (c.phase === 'select' || (c.phase === 'adjust' && state.feedback?.selectionPoint))) {
    const title = c.phase === 'select' ? flow.title : 'Show both gloves to aim or point with one to switch birds.';
    if (contactBlocked) return show(title, deviceHint);
    if (!contact.ready) return show(title, 'Press 1–4 or connect copper.');
    return show(title, state.feedback?.selectionPoint ? 'Point with one glove and touch copper.' : 'Show only one glove to choose a bird.');
  }
  if (motion && !c.motionEnabled && c.phase !== 'armed') {
    const why = state.feedback?.reason ?? '';
    return show(status + ' · Waiting for tracking', trackHints[why] ??
      (saved || preset ? 'Keep both gloves visible to resume aiming.' : 'Start / recalibrate gloves'));
  }
  if (contactBlocked) return show(readyStatus + ' · Waiting for contact', deviceHint);
  if (contact.pending && ['adjust', 'armed'].includes(c.phase)) {
    const launch = c.phase === 'armed' || contact.mode === 'direct';
    return show(owner + 'Touch / Hold', contact.long ? c.phase === 'armed' ? 'Hold 3 seconds to cancel.' : 'Hold 3 seconds to pause.' :
      launch ? 'Tap and release to launch.' : 'Release to lock.');
  }
  if (c.phase === 'armed') return show(owner + '● Locked', contact.ready ? motion ? 'Keep both gloves visible and tap to launch.' : 'Tap to launch' : 'Space launches; Esc cancels.');
  if (c.phase === 'select') {
    const side = duel && player === 'A' ? 'Left bird column' : 'Right bird column';
    return show(status + ' · Ready', side + ' · Click a bird or press 1–4.');
  }
  return show(owner + 'Aim', contact.ready ? contact.mode === 'direct' ? 'Tap and release to launch.' : 'Tap and release to lock, then tap again to launch.' : 'Press Enter to lock.');
}
