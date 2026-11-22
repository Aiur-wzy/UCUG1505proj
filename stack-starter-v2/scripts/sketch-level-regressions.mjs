import assert from 'node:assert/strict';

// Reproducible legal shots from the bottom launch line; no injected scores or positions.
export const sketchShots = {
  1: [['repel', -39, .44], ['normal', 33, .27], ['attract', -26, .36], ['sticky', -31, .45]],
  2: [['normal', 19, .27], ['normal', 22, .28], ['attract', 22, .3], ['sticky', 21.5, .24], ['repel', 20, .23]],
  3: [['repel', 6, .19], ['sticky', -4, .17], ['sticky', 8, .13], ['attract', 2, .11], ['normal', -5, .15]],
  4: [['attract', 22, .2], ['repel', -29, .47], ['normal', 40, .5], ['sticky', 29, .32]],
};

export async function checkSketchLevels(page, record) {
  const result = await page.evaluate(() => {
    const d = window.__flockDebug, h = d.host, api = d.world.scene.matter.body;
    const bodies = () => d.world.scene.matter.world.localWorld.bodies.length;
    h.start('solo', 3);
    const initial = { state: h.getSnapshot(), bodies: bodies(), balls: d.world.balls.map(ball => ({ ...ball, body: { isStatic: ball.body.isStatic, mass: ball.body.mass }, trail: [] })) };
    const before = d.world.snapshot(); d.stepFrames(1200); const idle = d.world.snapshot();
    const launch = (type, aim, power) => {
      for (const [command, payload] of [['SELECT_BALL', { ballTypeId: type }], ['PREVIEW_SHOT', { aimDeg: aim, power01: power }], ['ARM_SHOT', {}], ['FIRE', {}]]) {
        const r = h.submit(h.command(command, payload)); if (!r.accepted) throw new Error(`${command}: ${r.reason}`);
      }
    };
    launch('normal', 0, .14); d.stepFrames(1200);
    const pushed = d.world.snapshot(), normalPhase = h.getContext().phase;
    const radial = [];
    for (const type of ['repel', 'attract']) {
      h.start('solo', 3);
      d.world.spawn({ shotId: `seed-${type}-fixture`, sessionId: h.getContext().sessionId, ownerId: 'A', typeId: type, origin: { x: 180, y: d.world.balls[1].y }, aimDeg: 0, power01: 0 });
      api.setVelocity(d.world.balls.at(-1).body, { x: 0, y: 0 });
      d.stepFrames(1200);
      radial.push({ type, target: d.world.snapshot()[1], source: d.world.snapshot()[2], effects: d.world.balls.slice(0, 2).map(ball => ball.effect) });
    }
    h.start('solo', 3); launch('sticky', 0, .14);
    for (let frame = 0; frame < 1000 && d.world.balls[2].sticky.phase === 'ready'; frame++) d.stepFrames(1);
    const bond = { ...d.world.balls[2].sticky };
    h.setPaused(true); const frozen = d.world.snapshot(); d.stepFrames(100); const paused = d.world.snapshot();
    h.retry(); const reset = { bodies: bodies(), balls: d.world.snapshot(), constraints: d.world.scene.matter.world.localWorld.constraints.length, state: h.getSnapshot() };
    h.start('solo', 2); const third = { bodies: bodies(), balls: d.world.snapshot(), state: h.getSnapshot() };
    h.start('solo', 3); h.start('duel'); const duel = { bodies: bodies(), balls: d.world.snapshot() };
    h.start('solo', 3); h.menu(); const menu = { bodies: bodies(), balls: d.world.snapshot() };
    h.start('solo', 0);
    return { initial, before, idle, pushed, normalPhase, radial, bond, frozen, paused, reset, third, duel, menu };
  });
  assert.equal(result.initial.bodies, 12); assert.equal(result.initial.state.shotsTaken, 0);
  assert.deepEqual(result.before, result.idle);
  assert.deepEqual(result.initial.state.inventories.A, { normal: 1, repel: 1, attract: 1, sticky: 2 });
  for (const ball of result.initial.balls) { assert.equal(ball.body.isStatic, false); assert.ok(ball.body.mass > 0); assert.equal(ball.effect.phase, 'done'); assert.equal(ball.effect.kind, null); }
  assert.equal(result.normalPhase, 'select');
  assert.ok(Math.abs(result.pushed[1].y - result.before[1].y) > 5);
  for (const row of result.radial) {
    assert.ok((row.target.x - 240) * (row.type === 'repel' ? 1 : -1) > 5, JSON.stringify(row));
    for (const effect of row.effects) assert.equal(effect.phase, 'done');
  }
  record('Level 4 starts two dynamic, effect-free yellow birds; idle positions persist and later normal/radial birds move them', { pushed: result.pushed, radial: result.radial });
  assert.equal(result.bond.phase, 'attached'); assert.equal(result.bond.targetId, 'L4-waiting-2');
  assert.deepEqual(result.frozen, result.paused);
  assert.equal(result.reset.bodies, 12); assert.equal(result.reset.constraints, 0); assert.deepEqual(result.reset.balls, result.before);
  assert.equal(result.reset.state.shotsTaken, 0); assert.equal(result.reset.state.inventories.A.sticky, 2);
  assert.equal(result.third.bodies, 6); assert.deepEqual(result.third.balls, []); assert.equal(result.third.state.inventories.A.normal, 2);
  assert.deepEqual(result.duel, { bodies: 5, balls: [] }); assert.deepEqual(result.menu, { bodies: 3, balls: [] });
  record('Sticky can pick up a waiting bird; pause/retry/level changes rebuild initial birds and inventories without extra turns or stale constraints');
}
