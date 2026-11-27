import type Phaser from 'phaser';
import type { GameState } from '../core/gameState';
import { predictPath } from '../physics/shotMath';
import { levelFor, rinkFor } from '../config/rink';

export function drawShotPreview(graphics: Phaser.GameObjects.Graphics, state: GameState, showPrediction = false): void {
  const rink = rinkFor(state.mode);
  const context = state.context, origin = state.origin, shot = context.lockedShot ?? context.pendingShot ?? context.previewShot;
  if (!origin || !['select', 'adjust', 'armed'].includes(context.phase)) return;
  const unavailable = context.phase !== 'armed' && context.previewSource === 'motion' && !context.motionEnabled;
  const color = unavailable ? 0x999999 : context.phase === 'armed' || context.pendingShot ? 0xd18b43 : 0x365d59;
  graphics.lineStyle(2, color, 0.55).strokeCircle(origin.x, origin.y, 26);
  graphics.lineBetween(origin.x - 36, origin.y, origin.x - 29, origin.y);
  graphics.lineBetween(origin.x + 29, origin.y, origin.x + 36, origin.y);
  if (!shot || context.phase === 'select') return;
  if (showPrediction) {
    const path = predictPath(origin, shot, state.balls, levelFor(state.mode, state.levelIndex).obstacles, rink);
    graphics.lineStyle(2.5, color, 0.65);
    for (let i = 1; i < path.points.length; i++) if (i % 2) graphics.lineBetween(path.points[i - 1].x, path.points[i - 1].y, path.points[i].x, path.points[i].y);
    graphics.lineStyle(2, path.event === 'out' ? 0xc5684d : color, 0.9).strokeCircle(path.end.x, path.end.y, path.event === 'collision' ? 9 : 18);
    graphics.fillStyle(color, 0.7).fillCircle(path.end.x, path.end.y, 3);
    for (const bounce of path.bounces) graphics.strokeCircle(bounce.x, bounce.y, 5);
  }
  const angle = shot.aimDeg * Math.PI / 180, dx = Math.sin(angle), dy = -Math.cos(angle);
  // Scale the full power range to the available space, so even edge launches
  // retain a changing arrow length instead of clipping every power to one tip.
  const margin = 8, maxLength = 140;
  const spaceX = Math.abs(dx) < 1e-9 ? Infinity : ((dx > 0 ? rink.width - margin : margin) - origin.x) / dx;
  const spaceY = Math.abs(dy) < 1e-9 ? Infinity : ((dy > 0 ? rink.height - margin : margin) - origin.y) / dy;
  const fit = Math.max(0, Math.min(1, spaceX / maxLength, spaceY / maxLength));
  const length = (42 + 98 * Math.max(0, Math.min(1, shot.power01))) * fit;
  const head = Math.min(14, length * 0.36), endX = origin.x + dx * length, endY = origin.y + dy * length;
  graphics.lineStyle(4, color, 1).lineBetween(origin.x, origin.y, endX, endY);
  graphics.lineBetween(endX, endY, endX - Math.sin(angle + 0.6) * head, endY + Math.cos(angle + 0.6) * head);
  graphics.lineBetween(endX, endY, endX - Math.sin(angle - 0.6) * head, endY + Math.cos(angle - 0.6) * head);
}
