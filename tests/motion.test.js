const test = require('node:test');
const assert = require('node:assert/strict');
const { read, load } = require('./helpers.js');

const { Motion } = load(['motion.js']);
const css = read('style.css');
const scale = Motion.readScale(css.match(/--scale:([^;]+);/)[1]);

test('recovery colour: green when ready, red with five minutes left, never outside the scale', () => {
  assert.equal(scale.length, 7);
  assert.equal(Motion.colorAt(scale, 0), 'rgb(31 233 124)');
  assert.equal(Motion.colorAt(scale, 1), 'rgb(254 69 107)');
  assert.equal(Motion.colorAt(scale, 2), Motion.colorAt(scale, 1)); // ten minutes
  assert.equal(Motion.colorAt(scale, -1), Motion.colorAt(scale, 0));
  assert.equal(Motion.colorAt([{ at: 0, rgb: [0, 0, 0] }, { at: 0.5, rgb: [100, 200, 0] }, { at: 1, rgb: [0, 0, 0] }], 0.25), 'rgb(50 100 0)');
});

test('black text stays readable on every colour of the scale (WCAG 4.5:1)', () => {
  const lum = rgb => [0.2126, 0.7152, 0.0722].reduce((sum, k, i) => {
    const v = rgb[i] / 255;
    return sum + k * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  }, 0);
  for (let part = 0; part <= 1; part += 0.05) {
    const color = Motion.colorAt(scale, part);
    assert.ok((lum(color.match(/\d+/g).map(Number)) + 0.05) / 0.05 >= 4.5, color);
  }
});

test('a window pulled down closes when it went far enough or was thrown', () => {
  const closes = (distance, speed) => Motion.closes(distance, 400, speed); // px, height in px, px/ms
  assert.equal(closes(120, 0), true);     // more than a quarter of its height
  assert.equal(closes(60, 0.1), false);
  assert.equal(closes(20, 0.8), true);    // thrown down
  assert.equal(closes(200, -0.8), false); // thrown back up
  assert.equal(closes(0, 0.8), false);    // a tap
});

test('what is below an element slides when it arrives or leaves; at once for those who ask for less motion', () => {
  const play = (calm, leaving) => {
    const seen = { done: 0 };
    const { Motion } = load(['motion.js'], { matchMedia: () => ({ matches: calm }), getComputedStyle: () => ({ rowGap: '12px' }) });
    const el = { isConnected: true, offsetHeight: 90, parentElement: {}, animate: (frames, timing) => Object.assign(seen, { frames, timing }) };
    Motion.slide(el, leaving, () => seen.done++);
    return seen;
  };
  const leaves = play(false, true), [open, closed] = leaves.frames;
  assert.deepEqual([open.height, closed.height, closed.marginBottom], ['90px', '0px', '-12px'], 'the gap of the list closes too');
  assert.deepEqual(play(false, false).frames, [closed, open]);
  assert.ok(leaves.timing.duration <= 300);
  assert.equal(leaves.done, 0);
  leaves.onfinish();
  assert.equal(leaves.done, 1);
  const calm = play(true, true);
  assert.deepEqual([calm.frames, calm.done], [undefined, 1]);
});

test('every animation played by a script goes through motion.js, which knows who asks for less motion', () => {
  for (const file of ['app.js', 'session.js', 'progress.js', 'weights.js', 'icons.js', 'account.js', 'follow.js']) assert.doesNotMatch(read(file), /\.animate\(/, file);
});
