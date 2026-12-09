import Phaser from 'phaser';
import defaults from '../../shared/defaults.json';
import type { GameState, Point } from '../core/gameState';
import { rinkFor, rinkScale } from '../config/rink';
import { levels } from '../config/levels';
import { ballDefinitions } from '../config/ballDefinitions';
import { PhysicsWorld } from '../physics/physicsWorld';
import { drawShotPreview } from '../ui/shotPreview';
import type { GameAudio } from '../audio';
import { totalShots } from '../core/modeRules';
import { language, translate } from '../../i18n';
import { rinkRenderScale } from '../ui/renderScale';

const teamColors = { A: '#00655f', B: '#ae3b21' };

export class PlayScene extends Phaser.Scene {
  world!: PhysicsWorld;
  private graphics!: Phaser.GameObjects.Graphics;
  private field!: Phaser.GameObjects.Graphics;
  private state: GameState | null = null;
  private fieldKey = '';
  private owners: Phaser.GameObjects.Text[] = [];
  private zoneLabels: Phaser.GameObjects.Text[] = [];
  private onTick: (() => void) | null = null;
  private predictionVisible = false;
  private displayHeight = 720;
  constructor(private ready: (scene: PlayScene) => void, private audio: GameAudio) { super('PlayScene'); }
  create(): void {
    this.field = this.add.graphics(); this.graphics = this.add.graphics();
    this.world = new PhysicsWorld(this,
      (session, shot, balls) => this.events.emit('settled', session, shot, balls),
      message => this.events.emit('diagnostic', message));
    const audible = () => this.state?.context.phase === 'resolving' && !this.state.paused;
    const impact = (speed = 1, pan = 0) => { if (audible()) this.audio.play('wall', Math.min(1, .12 + speed / 18), pan); };
    const collision = (speed = 1, pan = 0) => { if (audible()) this.audio.play('collision', Math.min(1, .12 + speed / 18), pan); };
    const effect = (kind: 'repel' | 'attract', pan: number) => { if (audible()) this.audio.play(kind, 1, pan); };
    this.events.on('birdimpact', collision); this.events.on('effectstart', effect); this.events.on('wallbounce', impact);
    for (let i = 0; i < totalShots('duel'); i++) this.owners.push(this.add.text(0, 0, '', { fontFamily: 'Segoe UI, sans-serif', fontSize: '18px', fontStyle: 'bold' }).setOrigin(0.5));
    for (let i = 0; i < Math.max(3, ...levels.map(level => level.scoringZones?.length ?? 3)); i++) this.zoneLabels.push(this.add.text(0, 0, '', { fontFamily: 'Segoe UI, sans-serif', fontSize: '13px', color: '#52746a' }).setOrigin(0.5));
    this.events.once('shutdown', () => { this.world.destroy(); this.events.off('birdimpact', collision); this.events.off('effectstart', effect); this.events.off('wallbounce', impact); this.events.removeAllListeners('settled'); this.events.removeAllListeners('diagnostic'); });
    this.ready(this);
  }
  bindTick(tick: () => void): void { this.onTick = tick; }
  setState(state: GameState): void {
    const changedMode = !this.state || this.state.mode !== state.mode;
    this.state = state;
    if (changedMode) this.setDisplayHeight(this.displayHeight);
  }
  setDisplayHeight(cssHeight: number): void {
    this.displayHeight = cssHeight;
    const rink = rinkFor(this.state?.mode ?? 'solo');
    const density = rinkRenderScale(rink.height, cssHeight, window.devicePixelRatio);
    const width = rink.width * density, height = rink.height * density;
    if (this.scale.gameSize.width !== width || this.scale.gameSize.height !== height) this.scale.setGameSize(width, height);
    this.cameras.main.setSize(width, height).setZoom(density).centerOn(rink.width / 2, rink.height / 2);
    for (const label of this.zoneLabels) label.setResolution(Math.min(4, density * rinkScale(this.state?.mode ?? 'solo')));
    for (const label of this.owners) label.setResolution(density);
    this.game.canvas.dataset.renderScale = String(density);
  }
  setPredictionVisible(visible: boolean): void { this.predictionVisible = visible; }
  private drawField(): void {
    if (!this.state) return;
    const key = `${this.state.mode}-${this.state.levelIndex}-${language()}`;
    if (key === this.fieldKey) return;
    this.fieldKey = key;
    for (const label of this.zoneLabels) label.setVisible(false);
    const g = this.field, { width, height, house } = defaults.world;
    g.clear().fillStyle(0xe9f0e7).fillRect(0, 0, width, height);
    g.lineStyle(1, 0xc8d8ca, 0.7);
    for (let x = 25; x < width; x += 25) for (let y = 25; y < height; y += 25) g.fillStyle(0xb1c6b6, 0.45).fillCircle(x, y, 0.85);
    const level = levels[this.state.levelIndex], scale = rinkScale(this.state.mode);
    g.setScale(scale);
    const halfSizes = level ? level.zoneHalfSizes : [house.halfSize, 85, 40];
    const colors = [0xc0d9c9, 0xf8f5e9, 0xe9b394];
    if (level?.scoringZones) {
      level.scoringZones.forEach((zone, index) => {
        g.fillStyle(zone.points === 1 ? colors[0] : zone.points === 2 ? colors[1] : colors[2], 1);
        if (zone.vertices.length === 4 && zone.vertices.every((a, i, points) => { const b = points[(i + 1) % points.length]; return a.x === b.x || a.y === b.y; })) {
          const xs = zone.vertices.map(p => p.x), ys = zone.vertices.map(p => p.y);
          g.fillRect(Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
        } else g.fillPoints(zone.vertices.map(p => new Phaser.Math.Vector2(p.x, p.y)), true);
        this.zoneLabels[index].setVisible(true).setText(translate(`${zone.points} PT`)).setPosition(zone.label.x, zone.label.y).setColor('#355e50');
      });
      for (const obstacle of level.obstacles) {
        const vertices = obstacle.vertices.map(p => new Phaser.Math.Vector2(p.x, p.y));
        g.fillStyle(0x6b8177).fillPoints(vertices, true);
        // Parallel hatch marks keep solid banks distinct from scoring paint.
        g.lineStyle(2, 0xd6dfd3, 0.35);
        const minY = Math.min(...vertices.map(p => p.y)), maxY = Math.max(...vertices.map(p => p.y));
        for (let y = minY + 8; y < maxY; y += 10) {
          const crossings = vertices.flatMap((a, i) => {
            const b = vertices[(i + 1) % vertices.length];
            return (a.y <= y && b.y > y) || (b.y <= y && a.y > y) ? [a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y)] : [];
          }).sort((a, b) => a - b);
          for (let i = 0; i + 1 < crossings.length; i += 2) g.lineBetween(crossings[i], y, crossings[i + 1], y);
        }
        g.lineStyle(3, 0x425f53, 1).strokePoints(vertices, true);
      }
      for (const zone of level.scoringZones) this.drawDashedZone(zone.vertices);
    }
    halfSizes.forEach((halfSize, index) => {
      g.fillStyle(colors[index], 1).fillRect(house.x - halfSize, house.y - halfSize, halfSize * 2, halfSize * 2);
      g.lineStyle(1.5, 0x688c78, 0.65).strokeRect(house.x - halfSize, house.y - halfSize, halfSize * 2, halfSize * 2);
      this.zoneLabels[index].setVisible(true).setText(level ? translate(`${level.zonePoints[index]} PT`) : '').setPosition(house.x, house.y + halfSize - 17).setColor('#52746a');
    });
    // Painted rails sit inside the true physical boundaries; the lower edge is open.
    g.fillStyle(0x557b6a).fillRect(0, 0, width, 7).fillRect(0, 0, 7, height).fillRect(width - 7, 0, 7, height);
    g.lineStyle(2, 0xd79c78, 0.7);
    for (let x = 20; x < width - 20; x += 30) g.lineBetween(x, height - 2, x + 12, height - 2);
    if (!level?.scoringZones) g.lineStyle(1, 0x688c78, 0.6).lineBetween(house.x - 8, house.y, house.x + 8, house.y).lineBetween(house.x, house.y - 8, house.x, house.y + 8);
    g.lineStyle(2, 0xda9e82, 0.8).lineBetween(15, defaults.world.launch.y - 45, width - 15, defaults.world.launch.y - 45);
    g.lineStyle(1, 0x78968a, 0.4).lineBetween(15, defaults.world.launch.y, width - 15, defaults.world.launch.y);
    for (let x = 25; x < width; x += 25) g.lineBetween(x, defaults.world.launch.y - 4, x, defaults.world.launch.y + 4);
    for (const label of this.zoneLabels) label.setScale(scale).setPosition(label.x * scale, label.y * scale);
  }
  private drawDashedZone(vertices: Point[]): void {
    // Only pull rail-adjacent dashes into view. Every playable scoring edge
    // follows its actual boundary, including the full 4-point square.
    const points = vertices.map(point => ({ x: Math.max(10, Math.min(defaults.world.width - 10, point.x)), y: Math.max(10, point.y) }));
    this.field.lineStyle(2, 0x557566, 0.85);
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length], length = Math.hypot(b.x - a.x, b.y - a.y);
      for (let distance = 0; distance < length; distance += 18) {
        const end = Math.min(distance + 10, length);
        this.field.lineBetween(a.x + (b.x - a.x) * distance / length, a.y + (b.y - a.y) * distance / length, a.x + (b.x - a.x) * end / length, a.y + (b.y - a.y) * end / length);
      }
    }
  }
  update(_time: number, delta: number): void {
    this.onTick?.(); this.world?.update(delta);
    if (!this.state || !this.graphics) return;
    this.drawField(); const g = this.graphics; g.clear();
    // Draw every trail and bond beneath every bird. An attached bird can point to
    // an earlier array entry; drawing its bond inline used to paint over that bird's face.
    for (const ball of this.world.balls) {
      if (!ball.inPlay) continue;
      for (let i = 1; i < ball.trail.length; i++) g.lineStyle(3, ball.ownerId === 'A' ? 0x66a49a : 0xd78c70, i / ball.trail.length * 0.25).lineBetween(ball.trail[i - 1].x, ball.trail[i - 1].y, ball.trail[i].x, ball.trail[i].y);
      if (ball.effect.phase === 'active' && ball.effect.kind) {
        const config = defaults.effects[ball.effect.kind], pull = ball.effect.kind === 'attract', color = pull ? 0x699ec7 : 0x559f88;
        g.fillStyle(color, 0.08).fillCircle(ball.x, ball.y, config.radius);
        const progress = ball.effect.activeMs / config.durationMs;
        g.lineStyle(2, color, 0.7).strokeCircle(ball.x, ball.y, 25 + (pull ? 1 - progress : progress) * (config.radius - 25));
      }
      if (ball.sticky?.phase === 'attached') {
        const target = this.world.balls.find(other => other.id === ball.sticky!.targetId);
        if (target?.inPlay) g.lineStyle(3, 0x789e8e, 0.5).lineBetween(ball.x, ball.y, target.x, target.y);
      }
    }
    for (const [index, ball] of this.world.balls.entries()) {
      this.owners[index]?.setVisible(ball.inPlay && this.state.mode === 'duel');
      if (!ball.inPlay) continue;
      this.drawBird(ball.x, ball.y, ball.typeId, ball.ownerId);
      if (this.state.mode === 'duel') {
        const label = this.owners[index];
        if (label.text !== ball.ownerId) {
          label.setColor(teamColors[ball.ownerId]).setText(ball.ownerId);
        }
        label.setPosition(ball.x, ball.y + 7);
      }
    }
    for (let i = this.world.balls.length; i < this.owners.length; i++) this.owners[i].setVisible(false);
    if (this.state.context.scene === 'play' && !this.state.paused) drawShotPreview(g, this.state, this.predictionVisible);
    const c = this.state.context;
    Object.assign(this.game.canvas.dataset, { phase: c.phase, aim: String(c.lockedShot?.aimDeg ?? c.previewShot?.aimDeg ?? 0), balls: String(this.world.balls.length), turn: String(c.turnId), prediction: String(this.predictionVisible) });
  }
  private drawBird(x: number, y: number, type: string, owner: keyof typeof teamColors): void {
    const g = this.graphics, fill = ballDefinitions.find(ball => ball.id === type)!.color;
    g.fillStyle(0x24474a, 0.13).fillEllipse(x + 2, y + 7, 41, 30);
    const duel = this.state?.mode === 'duel';
    const outline = duel ? parseInt(teamColors[owner].slice(1), 16) : owner === 'A' ? 0x325e57 : 0xaf6049;
    g.fillStyle(fill).fillCircle(x, y, 18);
    g.lineStyle(2, outline).strokeCircle(x, y, 18);
    g.fillStyle(0xfff7e5, 0.8).fillEllipse(x, y + 6, 25, 18);
    g.lineStyle(2, 0x31514a).lineBetween(x - 7, y - 15, x - 10, y - 21).lineBetween(x - 7, y - 15, x - 3, y - 21);
    const faceY = duel ? y - 3 : y;
    g.fillStyle(0x24474a).fillCircle(x - 6, faceY - 5, 2.6).fillCircle(x + 6, faceY - 5, 2.6);
    g.fillStyle(0xe58d4e).fillTriangle(x - 3, faceY - 1, x + 3, faceY - 1, x, faceY + 3);
  }
}
