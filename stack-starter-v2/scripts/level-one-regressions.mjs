import assert from 'node:assert/strict';
import defaults from '../src/shared/defaults.json' with { type: 'json' };

/** Real Matter fixtures complement the legal four-shot playthrough in browser-check. */
export async function checkLevelOne(page, record) {
  const result = await page.evaluate(level => {
    const d = window.__flockDebug, h = d.host, api = d.world.scene.matter.body;
    const base = level.obstacles[0].vertices[1].y, s = 24 / 35;
    const spawn = (type, origin, id = 'bank-fixture') => {
      d.world.spawn({ sessionId: h.getContext().sessionId, shotId: id, ownerId: 'A', typeId: type, origin, aimDeg: 0, power01: 0 });
      return d.world.balls.at(-1);
    };
    const rows = [];
    for (const type of ['normal', 'repel', 'attract', 'sticky']) for (const side of [0, 1]) {
      const sign = side === 0 ? 1 : -1;
      for (const surface of ['slope', 'base', 'tip']) for (const speed of [0.02, 0.2, 4, 26.25]) {
        h.start('solo', 0);
        const normal = surface === 'slope' ? { x: sign * Math.SQRT1_2, y: -Math.SQRT1_2 } : surface === 'base' ? { x: 0, y: 1 } : { x: sign, y: 0 };
        const point = surface === 'tip' ? { x: (side === 0 ? 200 : 500) * s, y: base }
          : { x: (side === 0 ? 100 : 600) * s, y: surface === 'slope' ? 500 * s : base };
        const tangent = { x: -normal.y, y: normal.x }, along = surface === 'tip' ? 0 : 2;
        const ball = spawn(type, { x: point.x + normal.x * 18.001, y: point.y + normal.y * 18.001 });
        api.setVelocity(ball.body, { x: -normal.x * speed + tangent.x * along, y: -normal.y * speed + tangent.y * along });
        d.stepFrames(1);
        rows.push({ type, side, surface, speed, along,
          returned: ball.body.velocity.x * normal.x + ball.body.velocity.y * normal.y,
          tangent: ball.body.velocity.x * tangent.x + ball.body.velocity.y * tangent.y,
          sticky: ball.sticky?.phase, constraints: d.world.scene.matter.world.localWorld.constraints.length });
      }
    }
    h.start('solo', 0);
    const sensors = d.world.scene.matter.world.localWorld.bodies.filter(body => /bank/.test(body.label)).map(body => ({ label: body.label, static: body.isStatic, sensor: body.isSensor, bounds: body.bounds }));
    const launch = (type, power) => {
      for (const [command, payload] of [['SELECT_BALL', { ballTypeId: type }], ['PREVIEW_SHOT', { aimDeg: 0, power01: power }], ['ARM_SHOT', {}], ['FIRE', {}]]) {
        const response = h.submit(h.command(command, payload)); if (!response.accepted) throw new Error(`${command}: ${response.reason}`);
      }
    };
    launch('normal', 0.11); d.stepFrames(1200); launch('sticky', 0.14);
    for (let i = 0; i < 800 && d.world.balls[1].sticky.phase === 'ready'; i++) d.stepFrames(1);
    if (d.world.balls[1].sticky.phase !== 'attached') throw new Error('Missing sticky pickup');
    const top = Math.min(...d.world.balls.map(ball => ball.body.position.y));
    for (const ball of d.world.balls) {
      api.translate(ball.body, { x: 70 - ball.body.position.x, y: base + 18.001 - top });
      api.setVelocity(ball.body, { x: 0, y: -0.2 });
    }
    h.setPaused(true); const frozen = d.world.snapshot(); d.stepFrames(100);
    const still = d.world.snapshot(); h.setPaused(false); d.stepFrames(1);
    const pair = { frozen, still, phase: d.world.balls[1].sticky.phase, velocities: d.world.balls.map(ball => ({ ...ball.body.velocity })),
      distance: Math.hypot(d.world.balls[0].x - d.world.balls[1].x, d.world.balls[0].y - d.world.balls[1].y),
      constraints: d.world.scene.matter.world.localWorld.constraints.length };
    const bodies = () => d.world.scene.matter.world.localWorld.bodies.length;
    h.retry(); const retry = { bodies: bodies(), constraints: d.world.scene.matter.world.localWorld.constraints.length };
    h.start('solo', 1); const next = bodies(); h.start('solo', 0); h.start('duel'); const duel = bodies();
    h.start('solo', 0); h.menu(); const menu = bodies();
    const radial = [];
    for (const type of ['repel', 'attract']) {
      h.start('solo', 0);
      const target = spawn('normal', { x: 90, y: base + 58 }, 'target'); api.setVelocity(target.body, { x: 0, y: 0 }); d.stepFrames(1200);
      const source = spawn(type, { x: 90, y: base + 18.01 }, 'source'); api.setVelocity(source.body, { x: 0, y: 0 });
      const positions = []; let activeFrames = 0;
      for (let frame = 0; frame < 1200 && d.world.activeShot; frame++) {
        d.stepFrames(1);
        if (source.effect.phase === 'active') { activeFrames++; positions.push({ x: source.x, y: source.y, static: source.body.isStatic }); }
      }
      radial.push({ type, activeFrames, positions, restored: !source.body.isStatic, phase: source.effect.phase,
        clear: d.world.balls.every(ball => ball.y >= base + ball.radius - 1e-5) });
    }
    h.start('solo', 0);
    return { rows, sensors, pair, retry, next, duel, menu, radial };
  }, defaults.soloLevels[0]);
  for (const row of result.rows) {
    assert.ok(Math.abs(row.returned - row.speed * 0.985 * 0.85) < 1e-8, JSON.stringify(row));
    assert.ok(Math.abs(row.tangent - row.along * 0.985) < 1e-8, JSON.stringify(row));
    assert.equal(row.constraints, 0); if (row.type === 'sticky') assert.equal(row.sticky, 'ready');
  }
  assert.equal(result.sensors.length, 2);
  for (const sensor of result.sensors) { assert.equal(sensor.static, true); assert.equal(sensor.sensor, true); }
  record('Level 1: 96 bank fixtures rebound from both slopes, bases and tips with wall restitution; banks never become sticky partners', { fixtures: result.rows.length, sensors: result.sensors });
  assert.deepEqual(result.pair.frozen, result.pair.still); assert.equal(result.pair.phase, 'attached');
  assert.equal(result.pair.constraints, 1); assert.ok(Math.abs(result.pair.distance - 36) < 0.01);
  for (const velocity of result.pair.velocities) assert.ok(Math.abs(velocity.y - 0.2 * 0.985 * 0.85) < 1e-8);
  assert.deepEqual(result.retry, { bodies: 5, constraints: 0 });
  assert.equal(result.next, 7); assert.equal(result.duel, 5); assert.equal(result.menu, 3);
  record('Level 1: sticky pairs rebound together, pause is stable, retry restores banks, Level 2 replaces them, and duel/menu clear them', { pair: result.pair, retry: result.retry });
  for (const row of result.radial) {
    assert.equal(row.activeFrames, 21); assert.equal(row.phase, 'done'); assert.equal(row.restored, true); assert.equal(row.clear, true);
    for (const point of row.positions) assert.deepEqual(point, row.positions[0]);
    assert.equal(row.positions[0].static, true);
  }
  record('Level 1: radial effects stay fixed beside banks for the full activation and nearby birds remain outside obstacles', result.radial);
}
