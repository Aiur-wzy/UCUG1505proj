import Phaser from 'phaser';
import defaults from '../shared/defaults.json';
import type { InputSource } from '../shared/contract';
import type { UiAction } from '../shared/uiActions';
import { InputHost } from '../input/inputHost';
import { KeyboardInput } from '../input/keyboard';
import { MotionBridge } from '../input/motionBridge';
import { ContactSession, type PlayerAction } from '../input/contact/session';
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
import { playerGuidance } from './ui/guidance';
import { flowPresentation, flowSteps } from './ui/flow';
import './ui/presentation.css';
import './ui/rink.css';
import { predictPath } from './physics/shotMath';
import { installDebug } from './dev/debug';
import { languageControl, mountLocalization, onLanguageChange } from '../i18n';
import '../i18n/style.css';

export function bootstrap(debug = false): () => void {
  const root = document.querySelector<HTMLElement>('#app')!;
  root.innerHTML = layout(debug);
  const deck = root.querySelector<HTMLElement>('#control-deck')!;
  function guideBlock(id: string): HTMLElement {
    const section = document.createElement('section');
    section.className = 'player-guide'; section.id = id;
    section.innerHTML = '<small data-mode-line></small><strong data-state-line></strong><span data-next-line role="status" aria-live="polite"></span>';
    return section;
  }
  const menuGuide = guideBlock('menu-guide'), fieldGuide = guideBlock('field-guide'), deckGuide = guideBlock('deck-guide');
  root.querySelector('#start-game')!.before(menuGuide);
  root.querySelector('.arena-footer')!.replaceWith(fieldGuide);
  const fieldTimer = document.createElement('small');
  fieldTimer.setAttribute('aria-live', 'off'); fieldTimer.hidden = true; fieldGuide.append(fieldTimer);
  deckGuide.insertAdjacentHTML('beforeend', '<div class="guide-actions"><button id="guide-step" class="primary compact" hidden></button><button id="manual-ready" class="primary compact" hidden>I’m ready</button><button id="keyboard-confirmation" class="secondary compact" hidden>Use keyboard confirmation</button></div>');
  root.querySelector('.site-header')!.append(languageControl());
  deck.querySelector('.control-heading')!.append(languageControl());
  const disposeLocalization = mountLocalization([root, deck]);
  const controlsHome = root.querySelector<HTMLElement>('#controls-home')!;
  const playLayout = controlsHome.parentElement!;
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => (root.querySelector<T>(selector) ?? deck.querySelector<T>(selector))!;
  $('#play-screen').style.setProperty('--rink-ratio', String(defaults.world.width / defaults.world.height));
  $<HTMLInputElement>('#separate-windows').checked = window.innerWidth >= 900;
  const audio = new GameAudio();
  let host: InputHost, input: KeyboardInput, motion: MotionBridge, scene: PlayScene, contact: ContactSession;
  let menuMode: Mode = 'solo', toastTimer: ReturnType<typeof setTimeout>, previous: GameState | null = null, resultKey = '', showPrediction = false;
  const abort = new AbortController();
  const disposeLanguageLayout = onLanguageChange(() => requestAnimationFrame(fitRink));
  abort.signal.addEventListener('abort', () => { disposeLocalization(); disposeLanguageLayout(); }, { once: true });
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
    contact?.setSurface(popup);
    if (!disposed) requestAnimationFrame(fitRink);
  });
  const openControls = () => {
    if (!controls.open()) notice('The control window was blocked. Allow popups and try again, or use the controls below.');
    deckGuide.scrollIntoView({ block: 'nearest' });
  };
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
      deck.append($('#camera-panel'));
      contact = new ContactSession(host, deck, playerActions, playerBack);
      deck.prepend(deckGuide);
      host.point = (x, y, at) => contact.point(x, y, at);
      scene.events.on('settled', (session: string, shot: string, balls: BallSnapshot[]) => host.completeShot(session, shot, balls));
      scene.events.on('diagnostic', (message: string) => host.diagnostic(message));
      scene.bindTick(() => host.tick()); host.subscribe(render);
      $('#start-game').removeAttribute('disabled'); updateGuide(host.getSnapshot());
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
    const footerHeight = fieldGuide.getBoundingClientRect().height + $('.keyboard-help').getBoundingClientRect().height;
    const availableHeight = window.innerHeight - (surface.top + (document.fullscreenElement ? $('#play-screen').scrollTop : window.scrollY)) - footerHeight - 32;
    const available = Math.max(1, Math.floor(Math.min(availableHeight, availableWidth * defaults.world.height / defaults.world.width)));
    const height = `${available}px`;
    if ($('#play-screen').style.getPropertyValue('--rink-height') !== height) $('#play-screen').style.setProperty('--rink-height', height);
    game.scale.refresh();
  }
  const resizeObserver = new ResizeObserver(() => requestAnimationFrame(fitRink));
  resizeObserver.observe($('#play-screen'));
  resizeObserver.observe(fieldGuide);
  on(window, 'resize', () => requestAnimationFrame(fitRink));
  const lastText = new WeakMap<HTMLElement, string>();
  function writeGuide(el: HTMLElement, value: string) {
    if (lastText.get(el) === value) return;
    lastText.set(el, value); el.textContent = value;
  }
  function updateGuide(state: GameState) {
    const c = state.context, preparation = motion.preparation(), device = contact.preparation;
    const lobby = c.scene === 'menu';
    fieldTimer.hidden = c.phase !== 'armed';
    const usesGloves = (lobby ? $<HTMLSelectElement>('#input-select').value : c.previewSource) === 'motion';
    const guidance = playerGuidance(state, preparation, device, usesGloves, (lobby || c.scene === 'calibration') ? menuMode === 'duel' : state.mode === 'duel');
    for (const section of [lobby ? menuGuide : fieldGuide, deckGuide]) {
      writeGuide(section.querySelector('[data-mode-line]')!, guidance.mode);
      writeGuide(section.querySelector('[data-state-line]')!, guidance.status);
      writeGuide(section.querySelector('[data-next-line]')!, guidance.next);
    }
    const stepButton = $<HTMLButtonElement>('#guide-step');
    const step = preparation?.calibration;
    let target = '', label = '';
    if (device.testing) { target = '#finish-test'; label = 'Finish testing'; }
    else if (c.scene === 'calibration' && step && step.stage === 'record') {
      target = '[data-player-action="calibration-' + step.step + '"]'; label = motion.action().label;
    } else if (c.scene === 'play' && usesGloves && !state.paused && c.inputEnabled && !preparation?.saved.includes(c.activePlayerId ?? 'A')) {
      target = '#motion-source'; label = 'Start / recalibrate gloves';
    } else if (device.requested && !device.ready && !contact.pending) {
      target = device.setupTarget;
      label = target === '#contact-open' ? 'Open selected port' : target === '#contact-port' ? 'Choose the UNO port.' : device.virtual ? 'Connect virtual device' : 'Connect local bridge';
    }
    stepButton.hidden = !target;
    stepButton.dataset.target = target;
    if (target) writeGuide(stepButton, label);
    if (lobby) writeGuide($('#start-game'), usesGloves && !(preparation?.saved.includes('A') && (menuMode === 'solo' || preparation.saved.includes('B'))) ? 'Set up / use gloves' : 'Start a flight');
    const manual = $<HTMLButtonElement>('#manual-ready');
    manual.hidden = !usesGloves || !c.inputEnabled || !['select','adjust'].includes(c.phase) || c.motionEnabled;
    manual.disabled = !preparation?.manualAvailable || device.pending || device.testing;
    $('#keyboard-confirmation').hidden = !device.requested;
    writeGuide($('#phase-description'), guidance.next);
    writeGuide($('#motion-status'), guidance.status);
    if (c.phase === 'armed') writeGuide($('#phase-title'), guidance.status);
  }
  function render(state: GameState): void {
    const c = state.context; scene.setState(state);
    const home = c.scene === 'menu' ? root.querySelector('main')! : playLayout;
    if (controlsHome.parentElement !== home) home.append(controlsHome);
    controlsHome.classList.toggle('lobby-controls', c.scene === 'menu');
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
    if (previous?.context.phase === 'armed' && c.phase === 'adjust' && !state.paused && performance.now() >= lockDeadline) notice('Lock timed out. Adjust your aim again.');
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
    setText('#phase-kicker', flow.label); if (c.phase !== 'armed') writeGuide($('#phase-title'), flow.title);
    deck.querySelectorAll<HTMLElement>('[data-step]').forEach(dot => {
      dot.classList.toggle('current', dot.dataset.step === c.phase && !state.paused && c.scene === 'play');
      dot.classList.toggle('complete', flowSteps.indexOf(dot.dataset.step as typeof flowSteps[number]) < flow.step);
    });
    birdsA.update(state, 'A'); birds.update(state, duel ? 'B' : 'A');
    setText('#selection-reminder', duel ? 'Team A chooses on the left. Team B chooses on the right. The highlighted side plays next.' : 'Choose birds on the right of the game screen.');
    const shot = c.lockedShot ?? c.pendingShot ?? c.previewShot ?? defaults.defaultShot;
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

    $('#calibrate').hidden = !motion.available || c.previewSource !== 'motion'; $('#camera-panel').hidden = !motion.active;
    $('#pause-overlay').hidden = !state.paused;
    for (const selector of ['#pause', '#control-pause']) { $(selector).textContent = state.paused ? '▷ Resume' : 'Ⅱ Pause'; $<HTMLButtonElement>(selector).disabled = c.scene !== 'play'; }
    $('#diagnostic').hidden = !state.diagnostic; $('#diagnostic').textContent = state.diagnostic;
    updateGuide(state);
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
    if (button.matches('.brand')) { event.preventDefault(); if (host) dispatch({ type: 'MENU' }); return; }
    if (button.id === 'mute') { audio.muted = !audio.muted; button.setAttribute('aria-pressed', String(audio.muted)); button.setAttribute('aria-label', audio.muted ? 'Unmute' : 'Mute'); button.innerHTML = `${audio.muted ? '♩' : '♫'} <span>${audio.muted ? 'Muted' : 'Sound on'}</span>`; return; }
    if (button.dataset.mode) {
      dispatch({ type: 'MODE', mode: button.dataset.mode as Mode });
      return;
    }
    if (!host) return;
    if ((host.getContext().phase === 'resolving' || host.getContext().scene === 'calibration') && ['retry', 'menu'].includes(button.dataset.action ?? '')) return;
    if (button.id === 'guide-step') {
      const target = deck.querySelector<HTMLElement>(button.dataset.target || '#deck-guide');
      if (target?.id === 'contact-port') target.focus();
      else target?.click();
      return;
    }
    if (button.id === 'manual-ready') { if (!contact.pending && !contact.preparation.testing) motion.confirmReady(); return; }
    if (button.id === 'keyboard-confirmation') { contact.useKeyboardConfirmation(); updateGuide(host.getSnapshot()); return; }
    if (button.id === 'start-game') {
      dispatch({ type: 'START' });
    } else if (button.id === 'landing-preview') { dispatch({ type: 'GUIDE' }); }
    else if (button.dataset.level !== undefined) { dispatch({ type: 'MAP', index: Number(button.dataset.level) }); }
    else if (button.dataset.ball && button.dataset.player === host.getContext().activePlayerId) { input.send('SELECT_BALL', { ballTypeId: button.dataset.ball }); input.focus(); }
    else if (button.id === 'shot-action') { input.send(host.getContext().phase === 'armed' ? 'FIRE' : 'ARM_SHOT', {}); input.focus(); }
    else if (button.id === 'cancel-shot') { input.send('CANCEL_SHOT', {}); input.focus(); }
    else if (button.id === 'keyboard-source' || button.dataset.action === 'skip-calibration') {
      dispatch({ type: 'SOURCE', source: 'keyboard' });
    } else if (button.id === 'motion-source') { dispatch({ type: 'SOURCE', source: 'motion' }); }
    else if (button.id === 'calibrate') dispatch({ type: 'CALIBRATE', force: true });
    else if (button.dataset.action === 'pause') dispatch({ type: 'PAUSE' });
    else if (button.dataset.action === 'retry') dispatch({ type: 'RETRY' });
    else if (button.dataset.action === 'next') dispatch({ type: 'NEXT' });
    else if (button.dataset.action === 'menu') dispatch({ type: 'MENU' });
  };
  function dispatch(action: UiAction): void {
    if (!host) return;
    const c = host.getContext();
    if (['START', 'MODE', 'MAP', 'RETRY', 'NEXT', 'MENU', 'CALIBRATE'].includes(action.type) && (c.phase === 'resolving' || c.scene === 'calibration')) return;
    switch (action.type) {
      case 'MODE':
        menuMode = action.mode;
        root.querySelectorAll<HTMLElement>('button[data-mode]').forEach(option => { const selected = option.dataset.mode === menuMode; option.classList.toggle('selected', selected); option.setAttribute('aria-pressed', String(selected)); }); break;
      case 'START': {
        if ($<HTMLInputElement>('#separate-windows').checked) openControls(); else controls.restore();
        const source = $<HTMLSelectElement>('#input-select').value as InputSource;
        host.start(menuMode, Number($<HTMLSelectElement>('#level-select').value), source);
        if (source === 'motion') void motion.start(); else input.focus(); break;
      }
      case 'MENU': host.menu(); break;
      case 'RETRY': host.retry(); break;
      case 'NEXT': host.nextLevel(); break;
      case 'PAUSE': host.setPaused(!host.getSnapshot().paused); break;
      case 'MAP':
        if (c.scene === 'menu') { $<HTMLSelectElement>('#level-select').value = String(action.index); notice(`Selected ${levels[action.index].name}`); }
        else if (host.getSnapshot().mode === 'solo') host.selectLevel(action.index); else host.selectMap(action.index);
        requestAnimationFrame(fitRink); break;
      case 'GUIDE': if (!contact.pending) setPrediction(!showPrediction); break;
      case 'CALIBRATE': if (motion.available) void motion.start(action.force); break;
      case 'SOURCE':
        $<HTMLSelectElement>('#input-select').value = action.source;
        if (action.source === 'keyboard' && c.scene === 'calibration') { motion.stop(); host.setCalibrating(false); }
        host.setPreviewSource(action.source);
        if (action.source === 'motion' && motion.available) void motion.start(false, c.scene === 'menu' ? menuMode : host.getSnapshot().mode);
        break;
    }
  }
  function playerBack(): void {
    const c = host.getContext();
    if (c.phase === 'resolving' || c.scene === 'menu') return;
    if (c.scene === 'calibration') { motion.guided('back'); return; }
    if (c.scene === 'result') { dispatch({ type: 'MENU' }); return; }
    if (c.phase === 'armed') { input.send('CANCEL_SHOT', {}); return; }
    dispatch({ type: 'PAUSE' });
  }
  function playerActions(): PlayerAction[] {
    const s = host.getSnapshot(), c = s.context;
    const action = (id: string, label: string, run: () => void): PlayerAction => ({ id, label, run: () => { audio.unlock(); run(); } });
    const send = (a: UiAction) => () => dispatch(a);
    const keyboard = send({ type: 'SOURCE', source: 'keyboard' });
    const navigation = () => [action('restart', 'Restart round', send({ type: 'RETRY' })), action('menu', 'Return to menu', send({ type: 'MENU' })), ...levels.map((l, i) => action(`map-${i}`, l.name, send({ type: 'MAP', index: i })))];
    if (c.scene === 'calibration') {
      const step = motion.action();
      if (step.id === 'source') return [action('camera', 'Start camera', () => motion.activate(true)), action('synthetic', 'Start simulated gloves', () => motion.activate(false)), action('keyboard', 'Continue with keyboard', keyboard)];
      if (step.id === 'sampling') return [];
      return [action(`calibration-${step.id}`, step.label, () => motion.guided('next')), ...(step.id === 'save' ? [action('invert', 'Invert aim direction', () => motion.invert())] : []), action('keyboard', 'Continue with keyboard', keyboard)];
    }
    if (c.scene === 'menu') return [
      action('start', `Start ${menuMode === 'solo' ? 'solo' : 'duel'}`, send({ type: 'START' })),
      action(`mode-${menuMode}`, `Switch to ${menuMode === 'solo' ? 'duel' : 'solo'}`, send({ type: 'MODE', mode: menuMode === 'solo' ? 'duel' : 'solo' })),
      action('gloves', 'Set up / use gloves', send({ type: 'SOURCE', source: 'motion' })),
      action('keyboard', 'Use keyboard aim', keyboard),
      ...levels.map((l, i) => action(`lobby-map-${i}`, `Choose ${l.name}`, send({ type: 'MAP', index: i })))];
    if (c.scene === 'result') return [...(s.result?.passed && s.mode === 'solo' && s.levelIndex < 4 ? [action('next', 'Next level', send({ type: 'NEXT' }))] : []), ...navigation()];
    if (c.phase === 'resolving') return [];
    if (s.paused) return [action('resume', 'Resume (aim unlocked)', send({ type: 'PAUSE' })), action(`guide-${showPrediction}`, `${showPrediction ? 'Hide' : 'Show'} aiming estimate`, send({ type: 'GUIDE' })), action(`confirmation-${contact.mode}`, `Use ${contact.mode === 'direct' ? 'Two-step' : 'Direct'} confirmation`, () => contact.setMode(contact.mode === 'direct' ? 'two-step' : 'direct')), ...navigation(), action('calibrate', 'Recalibrate gloves', () => { host.setPaused(false); dispatch({ type: 'CALIBRATE', force: true }); })];
    if (motion.preparation()?.manualAvailable) return [action('manual-ready', 'I’m ready', () => {
      if (!contact.preparation.testing) motion.confirmReady();
    })];
    if (c.previewSource === 'motion' && !c.motionEnabled && c.phase === 'select') return [];
    if (c.phase === 'select') return c.ballOptions.filter(b => b.remaining > 0).map(b => action(`bird-${b.id}`, `${b.label} (${b.remaining})`, () => input.send('SELECT_BALL', { ballTypeId: b.id })));
    return [];
  }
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
    if (previous && motion && contact) updateGuide(previous);
    if (host?.getContext().phase === 'armed') {
      const remaining = Math.max(0, Math.ceil((lockDeadline - performance.now()) / 1000));
      writeGuide(fieldTimer, remaining ? `${remaining}s to launch` : 'Launch expired');
      setText('#lock-countdown', remaining === 0 ? 'Launch expired · finish hold or release to unlock' : `${remaining}s to launch`);
      setText('#preview-note', remaining === 0 ? 'Cancellation hold only; launch is no longer available.' : `● Locked · ${remaining}s until unlock`);
    }
  }, 100);
  on(document, 'fullscreenchange', () => { $('#fullscreen').textContent = document.fullscreenElement ? '⛶ Exit fullscreen' : '⛶ Fullscreen'; requestAnimationFrame(fitRink); });
  on(document, 'visibilitychange', () => { if (document.hidden && host?.getContext().scene === 'play') host.setPaused(true); });
  const onHidden = () => { if (host?.getContext().scene === 'play') host.setPaused(true); };
  game.events.on(Phaser.Core.Events.HIDDEN, onHidden);
  on(window, 'pagehide', () => { disposed = true; contact?.destroy(); controls.destroy(); motion?.stop(); host?.setPaused(true); });
  return () => { disposed = true; contact?.destroy(); resizeObserver.disconnect(); controls.destroy(); abort.abort(); clearTimeout(toastTimer); clearTimeout(transitionTimer); clearInterval(countdownTimer); motion?.stop(); input?.destroy(); host?.destroy(); audio.destroy(); game.events.off(Phaser.Core.Events.HIDDEN, onHidden); game.destroy(true); delete window.__flockDebug; };
}
