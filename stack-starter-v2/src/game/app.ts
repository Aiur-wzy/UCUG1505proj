import Phaser from 'phaser';
import defaults from '../shared/defaults.json';
import type { InputSource } from '../shared/contract';
import { InputHost } from '../input/inputHost';
import { KeyboardInput } from '../input/keyboard';
import { MotionBridge } from '../input/motionBridge';
import type { BallSnapshot, GameState, Mode } from './core/gameState';
import { totalShots } from './core/modeRules';
import { scoreSolo } from './core/soloMode';
import { scoreDuel } from './core/duelMode';
import { levelFor, rinkFor } from './config/rink';
import { levels } from './config/levels';
import { ballDefinitions } from './config/ballDefinitions';
import { GameAudio } from './audio';
import { resultMarkup } from './scenes/ResultScene';
import { PlayScene } from './scenes/PlayScene';
import { BirdSelection } from './ui/birdSelection';
import { layout } from './ui/layout';
import { ControlWindow } from './ui/controlWindow';
import { flowPresentation, flowSteps } from './ui/flow';
import './ui/presentation.css';
import './ui/rink.css';
import { predictPath } from './physics/shotMath';
import { installDebug } from './dev/debug';

const feedbackReasons: Record<string, string> = {
  NONE: 'Waiting for gloves to rearm', CAMERA_DENIED: 'Camera permission was denied', CAMERA_MISSING: 'No camera found', COLOR_MISSING: 'One glove is outside the frame',
  AMBIGUOUS_BLOBS: 'Similar colors detected; clear the background', PAIR_TOO_CLOSE: 'Move your hands slightly apart', POSITION_JUMP: 'Gloves moved too quickly', CALIBRATION_REQUIRED: 'Glove calibration is required',
  PROFILE_MISMATCH: 'Use the active player’s calibration profile', VISION_INIT_FAILED: 'Vision could not start', WORKER_FAILED: 'Vision processing stopped', FRAME_TIMEOUT: 'Glove tracking timed out',
};
export function bootstrap(debug = false): () => void {
  const root = document.querySelector<HTMLElement>('#app')!;
  root.innerHTML = layout(debug);
  const deck = root.querySelector<HTMLElement>('#control-deck')!;
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => (root.querySelector<T>(selector) ?? deck.querySelector<T>(selector))!;
  $('#play-screen').style.setProperty('--rink-ratio', String(defaults.world.width / defaults.world.height));
  $<HTMLInputElement>('#separate-windows').checked = window.innerWidth >= 900;
  const audio = new GameAudio();
  let host: InputHost, input: KeyboardInput, motion: MotionBridge, scene: PlayScene;
  let menuMode: Mode = 'solo', toastTimer: ReturnType<typeof setTimeout>, previous: GameState | null = null, resultKey = '', showPrediction = false;
  const abort = new AbortController();
  const birds = new BirdSelection($('#inventory'), abort.signal);
  const birdsA = new BirdSelection($('#inventory-a'), abort.signal, 'a-');
  const throwsHome = $('#throws-summary').parentElement!;
  let transitionTimer: ReturnType<typeof setTimeout>, lockDeadline = 0, disposed = false;
  const setText = (selector: string, text: string) => { const element = $(selector); if (element.textContent !== text) element.textContent = text; };
  const notice = (message: string) => {
    for (const selector of ['#toast', '#control-notice']) { $(selector).textContent = message; $(selector).hidden = false; }
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('#toast').hidden = true; $('#control-notice').hidden = true; }, 4200);
  };
  const controls = new ControlWindow(deck, popup => {
    root.classList.toggle('controls-detached', !!popup);
    $('#dock-controls').hidden = !popup;
    $('#open-controls').textContent = popup ? '↗ Show controls' : '↗ Controls';
    input?.setAuxiliaryWindow(popup);
    if (!disposed) requestAnimationFrame(fitRink);
  });
  const openControls = () => { if (!controls.open()) notice('The control window was blocked. Allow popups and try again, or use the controls below.'); };
  const announce = (message: string) => {
    $('#turn-announcement').textContent = message; $('#turn-announcement').hidden = false;
    clearTimeout(transitionTimer); transitionTimer = setTimeout(() => { $('#turn-announcement').hidden = true; }, 2400);
  };
  const on = (element: EventTarget, type: string, listener: EventListener) => element.addEventListener(type, listener, { signal: abort.signal });
  const game = new Phaser.Game({
    type: Phaser.AUTO, parent: 'game', width: defaults.world.width, height: defaults.world.height, backgroundColor: '#e9f0e7',
    render: { antialias: true, roundPixels: false }, scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    physics: { default: 'matter', matter: { gravity: { x: 0, y: 0 }, autoUpdate: false } },
    scene: [new PlayScene(readyScene => {
      scene = readyScene;
      host = new InputHost({ cameraMount: $('#camera-mount'), physics: scene.world, getBirdSelectionTargets: () => [...birdsA.targets(), ...birds.targets()] });
      input = new KeyboardInput(host, game.canvas, notice); motion = new MotionBridge(host, notice);
      scene.events.on('settled', (session: string, shot: string, balls: BallSnapshot[]) => host.completeShot(session, shot, balls));
      scene.events.on('diagnostic', (message: string) => host.diagnostic(message));
      scene.bindTick(() => host.tick()); host.subscribe(render);
      $('#start-game').removeAttribute('disabled'); $('#start-game').innerHTML = 'Start a flight <span>↗</span>';
      const option = $('#input-select').querySelector<HTMLOptionElement>('option[value="motion"]')!;
      option.disabled = !motion.available;
      if (!motion.available) { option.textContent = 'Colored gloves · unavailable'; $('#motion-menu-note').hidden = false; }
      if (debug) installDebug(host, scene, input, root, abort.signal);
    }, audio)],
  });
  function fitRink(): void {
    if (disposed || !host || host.getContext().scene === 'menu') return;
    const surface = $('.field-surface').getBoundingClientRect();
    const stage = $('.arena-stage'), style = getComputedStyle(stage);
    const availableWidth = stage.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
      - Array.from(stage.querySelectorAll<HTMLElement>('.bird-selection')).filter(el => !el.hidden).reduce((sum, el) => sum + el.getBoundingClientRect().width + parseFloat(style.columnGap), 0);
    const footerHeight = $('.arena-footer').getBoundingClientRect().height + $('.keyboard-help').getBoundingClientRect().height;
    const availableHeight = window.innerHeight - (surface.top + (document.fullscreenElement ? $('#play-screen').scrollTop : window.scrollY)) - footerHeight - 32;
    const available = Math.max(1, Math.floor(Math.min(availableHeight, availableWidth * defaults.world.height / defaults.world.width)));
    const height = `${available}px`;
    if ($('#play-screen').style.getPropertyValue('--rink-height') !== height) $('#play-screen').style.setProperty('--rink-height', height);
    game.scale.refresh();
  }
  const resizeObserver = new ResizeObserver(() => requestAnimationFrame(fitRink));
  resizeObserver.observe($('#play-screen'));
  on(window, 'resize', () => requestAnimationFrame(fitRink));
  function render(state: GameState): void {
    const c = state.context; scene.setState(state);
    const flow = flowPresentation(state);
    root.dataset.gameMode = state.mode; $('#play-screen').dataset.gameMode = state.mode;
    const duel = state.mode === 'duel';
    $('#team-a-birds').hidden = !duel; $('.scoreboard').hidden = duel; $('#duel-scoreboard').hidden = !duel;
    const throwsParent = duel ? $('.play-tools') : throwsHome;
    if ($('#throws-summary').parentElement !== throwsParent) throwsParent.append($('#throws-summary'));
    $('#map-picker').hidden = !duel;
    $<HTMLSelectElement>('#duel-map').value = String(state.levelIndex);
    $<HTMLSelectElement>('#duel-map').disabled = c.phase === 'resolving' || c.scene === 'calibration';
    root.dataset.scene = c.scene; deck.dataset.scene = c.scene;
    root.dataset.phase = c.phase; deck.dataset.phase = c.phase;
    $('#control-lobby').hidden = c.scene !== 'menu'; $('#control-session').hidden = c.scene === 'menu';
    $('#control-result').hidden = c.scene !== 'result';
    deck.querySelector<HTMLElement>('.control-panel')!.hidden = c.scene === 'result' || c.scene === 'calibration';
    setText('#control-player', c.scene === 'calibration' ? 'Glove setup' : state.mode === 'duel' ? `Active · Team ${c.activePlayerId}` : `Level ${state.levelIndex + 1} · ${levels[state.levelIndex].name}`);
    $('#level-progress').hidden = state.mode !== 'solo';
    const canSwitchLevel = !duel && ['play', 'result'].includes(c.scene) && c.phase !== 'resolving';
    $('#level-progress').querySelectorAll<HTMLButtonElement>('[data-level]').forEach(button => {
      const current = Number(button.dataset.level) === state.levelIndex;
      button.classList.toggle('current', current);
      if (current) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
      button.disabled = !canSwitchLevel;
      button.title = c.phase === 'resolving' ? 'Wait for the birds to settle before switching levels.' : current ? 'Current level' : 'Switch to this level and start a fresh round.';
    });
    $<HTMLSelectElement>('#in-game-level').value = String(state.levelIndex);
    $<HTMLSelectElement>('#in-game-level').disabled = !canSwitchLevel;
    if (c.scene === 'play' && !state.paused && (!previous || previous.context.sessionId !== c.sessionId || previous.context.scene === 'menu' || previous.context.scene === 'calibration')) announce(state.mode === 'solo' ? `Level ${state.levelIndex + 1} · Target ${levels[state.levelIndex].target} points · ${totalShots(state.mode, state.levelIndex)} throws` : `${c.activePlayerId} starts · 4 birds per team`);
    else if (c.phase === 'select' && previous?.context.phase === 'resolving') announce(state.mode === 'duel' ? `Team ${c.activePlayerId} · choose your next bird` : 'All settled · choose your next bird');
    if (c.scene !== 'play' || state.paused) { clearTimeout(transitionTimer); $('#turn-announcement').hidden = true; }
    if (c.phase === 'armed' && (previous?.context.phase !== 'armed' || previous?.context.sessionId !== c.sessionId)) lockDeadline = performance.now() + defaults.gesture.armedTimeoutMs;
    if (previous?.context.phase === 'armed' && c.phase === 'adjust' && !state.paused && performance.now() >= lockDeadline) notice('Lock timed out. Adjust your aim, then press Enter to lock again.');
    $('#lock-countdown').hidden = c.phase !== 'armed';
    $('#menu-screen').hidden = c.scene !== 'menu'; $('#play-screen').hidden = c.scene === 'menu';
    if (previous?.context.scene === 'menu' && c.scene !== 'menu') { window.scrollTo(0, 0); requestAnimationFrame(() => { fitRink(); input.focus(); }); }
    if (previous && previous.context.phase !== c.phase) {
      if (c.phase === 'adjust' && previous.context.phase === 'select') audio.play('select');
      if (c.phase === 'armed') audio.play('arm');
      if (c.phase === 'resolving') audio.play('fire');
      if (c.scene === 'result') audio.play('result');
    }
    $('#mode-label').textContent = state.mode === 'solo' ? `SOLO FLIGHT · ${String(state.levelIndex + 1).padStart(2, '0')} / 05` : 'FRIENDLY RIVALRY / LOCAL DUEL';
    $('#level-title').textContent = levels[state.levelIndex].name;
    $('.scoreboard').dataset.gameMode = state.mode;
    $('#goal-summary').hidden = state.mode !== 'solo'; $('#goal-value').textContent = `${levels[state.levelIndex].target} pts`;
    $('#turn-counter').textContent = `${String(Math.min(state.shotsTaken + (c.phase === 'resolving' || c.scene === 'result' ? 0 : 1), totalShots(state.mode, state.levelIndex))).padStart(2, '0')} / ${String(totalShots(state.mode, state.levelIndex)).padStart(2, '0')}`;
    $('#arena-rule').textContent = state.mode === 'solo' ? 'Center inside a zone · highest zone counts' : 'Center inside a zone · points for each team';
    setText('#phase-kicker', flow.label); setText('#phase-title', flow.title); setText('#phase-description', flow.detail);
    deck.querySelectorAll<HTMLElement>('[data-step]').forEach(dot => {
      dot.classList.toggle('current', dot.dataset.step === c.phase && !state.paused && c.scene === 'play');
      dot.classList.toggle('complete', flowSteps.indexOf(dot.dataset.step as typeof flowSteps[number]) < flow.step);
    });
    birdsA.update(state, 'A'); birds.update(state, duel ? 'B' : 'A');
    setText('#selection-reminder', duel ? 'Team A chooses on the left. Team B chooses on the right. The highlighted side plays next.' : 'Choose birds on the right of the game screen.');
    const shot = c.lockedShot ?? c.previewShot ?? defaults.defaultShot;
    setText('#control-bird', c.selectedBallId ? ballDefinitions.find(ball => ball.id === c.selectedBallId)!.name : c.phase === 'resolving' ? 'In flight' : 'Choose a bird');
    setText('#level-hint', state.mode === 'solo' ? levels[state.levelIndex].hint : 'Land in the 1, 2 or 4-point zones. Each team adds the points beneath its birds’ centers.');
    $('#aim-value').textContent = `${shot.aimDeg > 0 ? '+' : ''}${shot.aimDeg.toFixed(0)}°`; $('#power-value').innerHTML = `${Math.round(shot.power01 * 100)}<span>%</span>`;
    for (const [name, value] of [['aim', shot.aimDeg], ['power', Math.round(shot.power01 * 100)]] as const) {
      const range = $<HTMLInputElement>(`#${name}-range`); range.value = String(value);
      range.disabled = !c.inputEnabled || !['adjust', 'armed'].includes(c.phase) || (c.phase === 'armed' && c.previewSource === 'keyboard');
    }
    const path = showPrediction && state.origin && c.previewShot ? predictPath(state.origin, shot, state.balls, levelFor(state.mode, state.levelIndex).obstacles, rinkFor(state.mode)) : null;
    $('#preview-note').textContent = c.phase === 'armed' ? '● Locked · launch within 5 seconds' : !showPrediction ? 'The arrow shows direction; its length shows power.' : path?.event === 'collision' ? 'Estimate ends at first bird contact' : path?.event === 'out' ? 'Estimated exit through the open bottom' : 'Estimated landing · includes banks; special effects may change it';
    const action = $<HTMLButtonElement>('#shot-action');
    action.textContent = c.phase === 'adjust' ? 'Lock aim · Enter' : c.phase === 'armed' ? 'Launch! · Space' : c.phase === 'resolving' ? 'Birds are gliding…' : 'Choose a bird on the game screen';
    action.disabled = !c.inputEnabled || !['adjust', 'armed'].includes(c.phase); $<HTMLButtonElement>('#cancel-shot').disabled = action.disabled;
    $('#keyboard-source').setAttribute('aria-pressed', String(c.previewSource === 'keyboard')); $('#motion-source').setAttribute('aria-pressed', String(c.previewSource === 'motion'));
    $<HTMLButtonElement>('#keyboard-source').disabled = c.phase === 'resolving' || c.scene === 'result'; $<HTMLButtonElement>('#motion-source').disabled = c.phase === 'resolving' || c.scene === 'result' || (!motion.available && !debug);
    $<HTMLButtonElement>('#calibrate').disabled = c.phase === 'resolving' || c.scene === 'result';
    $('#motion-status').textContent = c.previewSource === 'keyboard' ? 'Move the mouse to aim; scroll for power.' : c.motionEnabled ? 'Gloves ready · Enter locks, Space launches.' : `${state.feedback?.reason === 'NONE' && state.feedback?.tracking === 'ready' ? 'Tracking timed out; bring your hands together to rearm' : feedbackReasons[state.feedback?.reason ?? 'CALIBRATION_REQUIRED'] ?? 'Waiting for gloves'}. Keyboard confirmation remains available.`;
    $('#calibrate').hidden = !motion.available || c.previewSource !== 'motion'; $('#camera-panel').hidden = c.previewSource !== 'motion' || !motion.available;
    $('#pause-overlay').hidden = !state.paused;
    for (const selector of ['#pause', '#control-pause']) { $(selector).textContent = state.paused ? '▷ Resume' : 'Ⅱ Pause'; $<HTMLButtonElement>(selector).disabled = c.scene !== 'play'; }
    $('#diagnostic').hidden = !state.diagnostic; $('#diagnostic').textContent = state.diagnostic;
    $('#field-status').textContent = c.scene === 'result' ? 'Round complete' : state.paused ? 'Paused' : c.scene === 'calibration' ? 'Glove setup · continue in the control panel' : c.phase === 'resolving' ? 'Birds in flight' : c.phase === 'armed' ? 'Locked · press Space to launch' : `${state.mode === 'duel' ? `Team ${c.activePlayerId} · ` : ''}${c.phase === 'select' ? 'Choose a bird' : 'Aim your shot'}`;
    const teamScore = scoreDuel(state.balls, state.levelIndex);
    const score = state.mode === 'solo' ? `${scoreSolo(state.balls, levels[state.levelIndex])} pts` : `A ${teamScore.A} : ${teamScore.B} B`;
    setText('#score-a', String(teamScore.A)); setText('#score-b', String(teamScore.B));
    for (const team of ['A', 'B']) {
      $(`[data-team="${team}"]`).classList.toggle('active-team', c.scene === 'play' && c.activePlayerId === team);
      $(`#score-${team.toLowerCase()}`).setAttribute('aria-busy', String(c.phase === 'resolving'));
    }
    setText('#current-score', score);
    $('#current-score').setAttribute('aria-busy', String(c.phase === 'resolving'));
    setText('#control-score', `${c.phase === 'resolving' ? 'Previous' : 'Current'} ${score}`);
    $('#result-overlay').hidden = c.scene !== 'result';
    if (state.result && resultKey !== c.sessionId) { resultKey = c.sessionId; $('#result-overlay').innerHTML = resultMarkup(state); $('#control-result').innerHTML = resultMarkup(state); }
    previous = state;
  }
  const handleClick = (event: Event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>('button,a.brand');
    if (!button || button.hasAttribute('disabled')) return;
    audio.unlock();
    if (button.dataset.action === 'open-controls') { openControls(); return; }
    if (button.dataset.action === 'dock-controls') { controls.restore(); return; }
    if (button.dataset.action === 'focus-game') { window.focus(); return; }
    if (button.dataset.action === 'fullscreen') {
      const operation = document.fullscreenElement ? document.exitFullscreen() : $('#play-screen').requestFullscreen?.();
      operation?.catch(() => notice('Fullscreen is unavailable. Try your browser’s fullscreen command.')); return;
    }
    if (button.matches('.brand')) { event.preventDefault(); if (host) { motion.stop(); host.menu(); } return; }
    if (button.id === 'mute') { audio.muted = !audio.muted; button.setAttribute('aria-pressed', String(audio.muted)); button.setAttribute('aria-label', audio.muted ? 'Unmute' : 'Mute'); button.innerHTML = `${audio.muted ? '♩' : '♫'} <span>${audio.muted ? 'Muted' : 'Sound on'}</span>`; return; }
    if (button.dataset.mode) {
      menuMode = button.dataset.mode as Mode;
      root.querySelectorAll<HTMLElement>('button[data-mode]').forEach(option => { const selected = option.dataset.mode === menuMode; option.classList.toggle('selected', selected); option.setAttribute('aria-pressed', String(selected)); });
      return;
    }
    if (!host) return;
    if (button.id === 'start-game') {
      if ($<HTMLInputElement>('#separate-windows').checked) openControls(); else controls.restore();
      const source = $<HTMLSelectElement>('#input-select').value as InputSource;
      motion.stop(); host.start(menuMode, Number($<HTMLSelectElement>('#level-select').value), source);
      if (source === 'motion') void motion.start(); else input.focus();
    } else if (button.id === 'landing-preview') { setPrediction(!showPrediction); }
    else if (button.dataset.level !== undefined) { if (host.selectLevel(Number(button.dataset.level))) requestAnimationFrame(fitRink); }
    else if (button.dataset.ball && button.dataset.player === host.getContext().activePlayerId) { input.send('SELECT_BALL', { ballTypeId: button.dataset.ball }); input.focus(); }
    else if (button.id === 'shot-action') { input.send(host.getContext().phase === 'armed' ? 'FIRE' : 'ARM_SHOT', {}); input.focus(); }
    else if (button.id === 'cancel-shot') { input.send('CANCEL_SHOT', {}); input.focus(); }
    else if (button.id === 'keyboard-source' || button.dataset.action === 'skip-calibration') {
      motion.stop();
      if (host.getContext().scene === 'calibration') host.setCalibrating(false);
      host.setPreviewSource('keyboard'); input.focus();
    } else if (button.id === 'motion-source') { host.setPreviewSource('motion'); if (motion.available) void motion.start(); input.focus(); }
    else if (button.id === 'calibrate') void motion.start();
    else if (button.dataset.action === 'pause') { host.setPaused(!host.getSnapshot().paused); input.focus(); }
    else if (button.dataset.action === 'retry') { const calibrating = host.getContext().scene === 'calibration'; if (calibrating) motion.stop(); host.retry(); if (calibrating) void motion.start(); input.focus(); }
    else if (button.dataset.action === 'next') { host.nextLevel(); input.focus(); }
    else if (button.dataset.action === 'menu') { motion.stop(); host.menu(); }
  };
  on(root, 'click', event => { if (!deck.contains(event.target as Node)) handleClick(event); });
  on(deck, 'click', handleClick);
  for (const id of ['aim', 'power']) on($(`#${id}-range`), 'input', () => {
    if (!host) return;
    const value = Number($<HTMLInputElement>(`#${id}-range`).value);
    host.setPreviewSource('keyboard'); const shot = host.getContext().previewShot!;
    input.send('PREVIEW_SHOT', { aimDeg: id === 'aim' ? value : shot.aimDeg, power01: id === 'power' ? value / 100 : shot.power01 });
  });
  function setPrediction(visible: boolean): void {
    showPrediction = visible; scene.setPredictionVisible(visible);
    $('#landing-preview').setAttribute('aria-pressed', String(visible));
    $('#landing-preview').textContent = visible ? '◎ Hide landing preview' : '◎ Show landing preview';
    if (debug) $<HTMLInputElement>('#debug-prediction').checked = visible;
    render(host.getSnapshot());
  }
  if (debug) on($('#debug-prediction'), 'change', () => setPrediction($<HTMLInputElement>('#debug-prediction').checked));
  on($('#duel-map'), 'change', () => {
    if (host.selectMap(Number($<HTMLSelectElement>('#duel-map').value))) { requestAnimationFrame(fitRink); input.focus(); }
  });
  on($('#in-game-level'), 'change', () => {
    if (host.selectLevel(Number($<HTMLSelectElement>('#in-game-level').value))) requestAnimationFrame(fitRink);
  });
  const countdownTimer = setInterval(() => {
    if (host?.getContext().phase === 'armed') {
      const remaining = Math.max(0, Math.ceil((lockDeadline - performance.now()) / 1000));
      setText('#lock-countdown', `${remaining}s to launch · Space`);
      setText('#preview-note', `● Locked · ${remaining}s until unlock`);
    }
  }, 100);
  on(document, 'fullscreenchange', () => { $('#fullscreen').textContent = document.fullscreenElement ? '⛶ Exit fullscreen' : '⛶ Fullscreen'; requestAnimationFrame(fitRink); });
  on(document, 'visibilitychange', () => { if (document.hidden && host?.getContext().scene === 'play') host.setPaused(true); });
  const onHidden = () => { if (host?.getContext().scene === 'play') host.setPaused(true); };
  game.events.on(Phaser.Core.Events.HIDDEN, onHidden);
  on(window, 'pagehide', () => { disposed = true; controls.destroy(); motion?.stop(); host?.setPaused(true); });
  return () => { disposed = true; resizeObserver.disconnect(); controls.destroy(); abort.abort(); clearTimeout(toastTimer); clearTimeout(transitionTimer); clearInterval(countdownTimer); motion?.stop(); input?.destroy(); host?.destroy(); audio.destroy(); game.events.off(Phaser.Core.Events.HIDDEN, onHidden); game.destroy(true); delete window.__flockDebug; };
}
