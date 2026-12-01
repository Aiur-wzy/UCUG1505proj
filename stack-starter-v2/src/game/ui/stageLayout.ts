import { ballDefinitions } from '../config/ballDefinitions';
import { birdSvg } from './art';

/** Keep match information beside the rink; all original controls retain their listeners. */
export function arrangeStage(root: HTMLElement): void {
  const get = (selector: string) => root.querySelector<HTMLElement>(selector)!;
  const sidebar = document.createElement('aside');
  sidebar.className = 'match-sidebar'; sidebar.setAttribute('aria-label', 'Match overview');
  get('.arena-column').prepend(sidebar);
  const heading = get('.play-heading'), tools = get('.play-tools');
  sidebar.append(heading, get('.scoreboard'), get('#duel-scoreboard'), get('#level-progress'), tools, get('.keyboard-help'));
  const inputMode = document.createElement('section'); inputMode.className = 'input-mode-card';
  inputMode.innerHTML = '<span class="input-mode-label">Input method</span><div class="input-mode-buttons" role="group" aria-label="Input method"><button type="button" data-input-source="keyboard" aria-pressed="true">Mouse & keys</button><button type="button" data-input-source="motion" aria-pressed="false">Gloves</button></div>';
  tools.before(inputMode);
  const controlMode = inputMode.cloneNode(true) as HTMLElement;
  controlMode.classList.add('control-input-mode');
  const controlToolbar = document.createElement('div'); controlToolbar.className = 'control-toolbar';
  get('#control-deck').prepend(controlToolbar);
  controlToolbar.append(get('.control-heading'), controlMode);
  const flight = document.createElement('aside'); flight.className = 'flight-sidebar';
  flight.setAttribute('aria-label', 'Flight status and bird selection');
  const power = document.createElement('section'); power.id = 'rink-power'; power.className = 'power-card'; power.hidden = true;
  power.setAttribute('role', 'meter'); power.setAttribute('aria-label', 'Launch power');
  power.setAttribute('aria-valuemin', '0'); power.setAttribute('aria-valuemax', '100'); power.setAttribute('aria-valuenow', '0');
  power.innerHTML = '<div class="power-card-heading"><span>Power</span><span id="rink-power-lock" role="status" hidden><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 7V5a3 3 0 0 1 6 0v2M4 7h8v7H4Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Locked</span></span></div><div class="power-card-value"><strong id="rink-power-value">0</strong><span>%</span></div><div class="power-card-track" aria-hidden="true"><span id="rink-power-fill"></span></div>';
  const choices = get('.bird-selection:not(.bird-selection-left)');
  const calibration = document.createElement('small'); calibration.id = 'rink-power-calibration'; calibration.hidden = true;
  calibration.textContent = 'Calibrate in controls'; power.append(calibration);
  const selection = document.createElement('div'); selection.className = 'camera-and-birds';
  selection.innerHTML = `<section id="rink-camera" class="rink-camera" aria-label="Live glove camera" hidden>
    <header><span class="live-dot" aria-hidden="true"></span><strong>Glove camera</strong><span id="rink-camera-source"></span></header>
    <div class="rink-camera-view"><div class="camera-selection-band" aria-hidden="true">${ballDefinitions.map(bird => `<span data-bird-zone="${bird.id}">${birdSvg('#' + bird.color.toString(16))}</span>`).join('')}</div><canvas id="rink-camera-image" width="640" height="480" aria-label="Mirrored camera with glove tracking"></canvas><div id="glove-cursor" aria-hidden="true" hidden><i></i></div><div id="rink-camera-placeholder"><span aria-hidden="true">◎</span><strong>Waiting for camera</strong><p>Start the camera in controls to see your gloves here.</p><button class="secondary compact" data-action="open-controls">↗ Controls</button></div></div>
    <footer><span id="rink-camera-status">Waiting for camera</span><span aria-hidden="true">↔</span></footer>
  </section>`;
  selection.prepend(choices);
  const announcement = get('#turn-announcement');
  announcement.className = 'game-notice'; announcement.hidden = true;
  get('#play-screen').append(announcement);
  flight.append(power, get('.arena-footer'), selection);
  get('.arena-stage').append(flight);
}
