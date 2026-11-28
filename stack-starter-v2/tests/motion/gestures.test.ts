import { describe, expect, it } from 'vitest';
import { MotionGestures } from '../../src/motion/gestures';
import { context, observation } from './helpers';
const targets = ['normal', 'repel', 'attract', 'sticky'].map((id, i) => ({ id, left: .65, right: .75, top: .2 + i * .15, bottom: .3 + i * .15 }));
describe('phase-one hybrid input', () => {
  const row = ['normal','repel','attract','sticky'].map((id,i) => ({ id, left:i/4, right:(i+1)/4-.01, top:0, bottom:.28 }));
  it.each(row)('shows the ability for top camera slot $id immediately without consuming a bird', target => {
    const g = new MotionGestures(), c = context({contactEnabled:true});
    const midpoint = {x:(target.left+target.right)/2, y:.15*.75};
    for (let t=0;t<=1000;t+=50) expect(g.update(c, observation(t,{midpoint}),row)).toMatchObject({focusedBallId:target.id,intent:null});
    expect(g.update(c, observation(1050,{midpoint:{...midpoint,y:.5*.75}}),row).focusedBallId).toBeNull();
    expect(c.selectedBallId).toBeNull();
  });
  it.each(targets)('hovers and selects visible vertical target $id using height-normalized camera coordinates', target => {
    const g = new MotionGestures(), c = context();
    const midpoint = { x: .7, y: (target.top + target.bottom) / 2 * .75 };
    expect(g.update(c, observation(0, { midpoint, r: .6 }), targets)).toMatchObject({ focusedBallId: target.id, intent: null, holdProgress01: 0 });
    for (let t = 50; t < 600; t += 50) expect(g.update(c, observation(t, { midpoint }), targets).intent).toBeNull();
    expect(g.update(c, observation(600, { midpoint }), targets).intent).toEqual({ type: 'SELECT_BALL', payload: { ballTypeId: target.id } });
  });
  it('clears hover and dwell outside visible cards, including gaps and empty or resized layouts', () => {
    const g = new MotionGestures(), c = context(), midpoint = { x: .7, y: .25 * .75 };
    for (let t = 0; t <= 400; t += 50) g.update(c, observation(t, { midpoint }), targets);
    expect(g.update(c, observation(450, { midpoint: { x: .4, y: midpoint.y } }), targets).focusedBallId).toBeNull();
    expect(g.update(c, observation(500, { midpoint }), targets).holdProgress01).toBe(0);
    expect(g.update(c, observation(550, { midpoint: { x: .7, y: .325 * .75 } }), targets).focusedBallId).toBeNull();
    expect(g.update(c, observation(600, { midpoint }), []).focusedBallId).toBeNull();
    expect(g.update(c, observation(650, { midpoint }), targets.map(t => ({ ...t, left: .8, right: .9 }))).focusedBallId).toBeNull();
  });
  it('previews used birds without selecting them', () => {
    const g = new MotionGestures(), c = context(); c.ballOptions[0].remaining = 0;
    for (let t = 0; t <= 1000; t += 50) expect(g.update(c, observation(t, { midpoint: { x: .7, y: .25 * .75 } }), targets)).toMatchObject({ focusedBallId: 'normal', intent: null, holdProgress01: 0 });
  });
  it('dwell selects once after 600ms, including slot hysteresis', () => {
    const g = new MotionGestures(), c = context();
    for (let t = 0; t < 600; t += 50) expect(g.update(c, observation(t)).intent).toBeNull();
    expect(g.update(c, observation(600)).intent).toEqual({ type: 'SELECT_BALL', payload: { ballTypeId: 'normal' } });
    expect(g.update(c, observation(650)).intent).toBeNull();
  });
  it('interruption, stretched hands, and unavailable inventory prevent confirmation', () => {
    const g = new MotionGestures(), c = context();
    for (let t = 0; t <= 400; t += 50) g.update(c, observation(t)); g.reset();
    expect(g.update(c, observation(600)).intent).toBeNull();
    expect(g.update(c, observation(650, { r: .5 })).intent).toBeNull();
    c.ballOptions[0].remaining = 0;
    for (let t = 700; t <= 1800; t += 50) expect(g.update(c, observation(t)).intent).toBeNull();
  });
  it('continuous moving preview does not wait for stability and stays <=20Hz', () => {
    const g = new MotionGestures(), c = context({ phase: 'adjust', allowedCommands: ['PREVIEW_SHOT', 'ARM_SHOT', 'CANCEL_SHOT'] });
    const sent = [];
    for (let t = 0; t < 1000; t += 10) { const intent = g.update(c, observation(t, { aimDeg: t / 100, power01: t / 1000 })).intent; if (intent) sent.push(intent); }
    expect(sent).toHaveLength(20); expect(sent.at(-1)).toMatchObject({ type: 'PREVIEW_SHOT', payload: { aimDeg: 9.5, power01: .95 } });
  });
  it('never sends arm/fire/cancel, even if the host advertises optional actions', () => {
    const g = new MotionGestures(), c = context({ phase: 'armed', allowedCommands: ['FIRE', 'CANCEL_SHOT'], motionActionsEnabled: ['ARM_SHOT', 'FIRE', 'CANCEL_SHOT'] });
    for (let t = 0; t <= 2000; t += 50) expect(g.update(c, observation(t, { r: t < 1000 ? .9 : .05 })).intent).toBeNull();
  });
  it.each([{ motionEnabled: false }, { inputEnabled: false }, { previewSource: 'keyboard' as const }, { motionActionsEnabled: [] }])('respects input/source/action gates %j', patch => {
    const g = new MotionGestures(), c = context({ phase: 'adjust', allowedCommands: ['PREVIEW_SHOT'], ...patch });
    expect(g.update(c, observation(0)).intent).toBeNull();
  });
});
