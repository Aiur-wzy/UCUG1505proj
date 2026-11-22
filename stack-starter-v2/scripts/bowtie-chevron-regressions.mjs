import assert from 'node:assert/strict';
import defaults from '../src/shared/defaults.json' with { type: 'json' };

export async function checkBowtieChevrons(page, record) {
  const rows = await page.evaluate(() => {
    const d = window.__flockDebug, h = d.host, api = d.world.scene.matter.body;
    const bodies = () => d.world.scene.matter.world.localWorld.bodies;
    const rows = [];
    for (const index of [1, 4]) {
      h.start('solo', index);
      const initial = { state: h.getSnapshot(), bodies: bodies().length, birds: d.world.balls.map(b => ({ dynamic: !b.body.isStatic, effect: { ...b.effect }, sticky: b.sticky })) };
      const before = d.world.snapshot(); d.stepFrames(1200); const idle = d.world.snapshot();
      const sensors = bodies().filter(b => b.label.includes('bowtie') || b.label.includes('-bank-part-')).map(b => ({ label: b.label, static: b.isStatic, sensor: b.isSensor, vertices: b.vertices.map(p => ({ x: p.x, y: p.y })) }));
      const radial = [];
      for (const type of ['repel', 'attract']) {
        h.start('solo', index);
        const targetIndex = index === 1 ? 0 : 2, y = d.world.balls[targetIndex].y;
        d.world.spawn({ shotId: `waiting-${type}`, sessionId: h.getContext().sessionId, ownerId: 'A', typeId: type, origin: { x: 180, y }, aimDeg: 0, power01: 0 });
        api.setVelocity(d.world.balls.at(-1).body, { x: 0, y: 0 });
        d.stepFrames(1200);
        radial.push({ type, target: d.world.snapshot()[targetIndex], effects: d.world.balls.slice(0, before.length).map(b => b.effect) });
      }
      h.retry(); const reset = { balls: d.world.snapshot(), bodies: bodies().length, shots: h.getSnapshot().shotsTaken, constraints: d.world.scene.matter.world.localWorld.constraints.length };
      h.start('duel'); const cleared = { bodies: bodies().length, balls: d.world.snapshot() };
      rows.push({ index, initial, before, idle, sensors, radial, reset, cleared });
    }
    h.start('solo', 4);
    d.world.spawn({ shotId: 'notch-fixture', sessionId: h.getContext().sessionId, ownerId: 'A', typeId: 'normal', origin: { x: 100, y: 190 }, aimDeg: 0, power01: 0 });
    d.stepFrames(10);
    const notch = { ball: d.world.snapshot().at(-1), velocity: { ...d.world.balls.at(-1).body.velocity } };
    h.start('solo', 0);
    return { rows, notch };
  });
  for (const r of rows.rows) {
    const level = defaults.soloLevels[r.index], count = r.index === 1 ? 7 : 18;
    assert.equal(r.initial.bodies, count); assert.equal(r.initial.state.shotsTaken, 0);
    assert.deepEqual(r.initial.state.inventories.A, defaults.inventory);
    assert.deepEqual(r.before, r.idle);
    assert.deepEqual(r.before.map(b => [b.x, b.y]), level.initialBalls.map(b => [b.x, b.y]));
    for (const bird of r.initial.birds) { assert.equal(bird.dynamic, true); assert.equal(bird.effect.phase, 'done'); assert.equal(bird.effect.kind, null); assert.equal(bird.sticky, null); }
    const expected = level.obstacles.flatMap(obstacle => obstacle.parts ?? [obstacle.vertices]);
    assert.equal(r.sensors.length, expected.length);
    for (const [i, sensor] of r.sensors.entries()) {
      assert.equal(sensor.static, true); assert.equal(sensor.sensor, true);
      for (const vertex of expected[i]) assert.ok(sensor.vertices.some(p => Math.hypot(p.x - vertex.x, p.y - vertex.y) < 1e-7), JSON.stringify(sensor));
    }
    for (const row of r.radial) {
      assert.ok((row.target.x - 240) * (row.type === 'repel' ? 1 : -1) > 5, JSON.stringify(row));
      for (const effect of row.effects) assert.equal(effect.phase, 'done');
    }
    assert.deepEqual(r.reset.balls, r.before); assert.equal(r.reset.bodies, count); assert.equal(r.reset.constraints, 0); assert.equal(r.reset.shots, 0);
    assert.deepEqual(r.cleared, { bodies: 5, balls: [] });
  }
  record('Levels 2 and 5 seed ordinary dynamic birds at the sketch positions, including exact tangencies; radial effects move them and retry/duel clear all old bodies', rows.rows);
  assert.ok(rows.notch.ball.y < 165 && rows.notch.ball.y > 155); assert.ok(rows.notch.velocity.y < -2.5);
  assert.equal(rows.notch.ball.x, 100);
  record('composite obstacle sensors align with each convex piece and the concave notch stays open in actual physics', rows.notch);
}
