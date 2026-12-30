process.env.TZ = 'Europe/Paris';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.js');

test('weigh-ins: what people really type', () => {
  const { parseKg } = load(['weights.js']).WeightCard;
  const typed = { '82,4': 82.4, '82.4': 82.4, ' 82,4 kg ': 82.4, '82,45': 82.5, '82': 82, '20': 20, '400': 400, '19,9': null, '400,1': null, '824': null, '': null, 'abc': null, '8 2': null };
  for (const [text, kg] of Object.entries(typed)) assert.equal(parseKg(text), kg, text);
});

test('weigh-ins: the day is the day of the phone, even just after midnight', () => {
  assert.equal(load(['weights.js']).WeightCard.dayOf(new Date('2026-06-01T22:30:00Z')), '2026-06-02');
});

test('weigh-ins: difference over 30 days', () => {
  const { summary } = load(['weights.js']).WeightCard;
  const w = (day, kg) => ({ day, kg });
  assert.deepEqual(summary([], '2026-06-30'), { value: '', diff: '' });
  assert.deepEqual(summary([w('2026-05-30', 90), w('2026-06-30', 82.4)], '2026-06-30'), { value: '82,4 kg', diff: '' });
  assert.deepEqual(summary([w('2026-05-30', 90), w('2026-05-31', 84), w('2026-06-30', 82.4)], '2026-06-30'), { value: '82,4 kg', diff: '−1,6 kg en 30 jours' });
  assert.equal(summary([w('2026-06-01', 80), w('2026-06-02', 80.5)], '2026-06-30').diff, '+0,5 kg en 30 jours');
  assert.equal(summary([w('2026-06-01', 80), w('2026-06-02', 80)], '2026-06-30').diff, '0,0 kg en 30 jours');
});
