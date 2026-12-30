const test = require('node:test');
const assert = require('node:assert/strict');
const { load, fakePage, session } = require('./helpers.js');

test('text written by someone else is shown as text', () => {
  const { ProgressManager } = load(['session.js', 'progress.js']);
  const evil = '<img src=x onerror=alert(1)>"', date = '2026-06-30T10:00:00.000Z';
  const s = session(date, { notes: evil, duration: evil, totalSets: evil, totalVolume: evil, exercises: [{ id: evil, name: evil, emoji: evil, muscle: evil, sets: [] }] });
  for (const html of [ProgressManager.historyHtml([s]), ProgressManager.weeklyHtml([s], Date.parse(date))]) {
    assert.doesNotMatch(html, /<img/);
    assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;&quot;/);
  }
});

test('this week: seven days, totals and main muscles', () => {
  const { weeklyHtml } = load(['session.js', 'progress.js']).ProgressManager;
  const now = Date.parse('2026-06-30T10:00:00.000Z'), day = n => new Date(now - n * 86400000).toISOString();
  const html = weeklyHtml([session(day(1)), session(day(7)), session(day(8))], now);
  assert.deepEqual([...html.matchAll(/wk-value">([^<]*)/g)].map(m => m[1]), ['2', '2', '960kg']);
  assert.match(html, /Pectoraux/);
  assert.equal(weeklyHtml([session(day(8))], now), '');
});

test('the end of sharing is announced to the person who is looking', async () => {
  const { page, document } = fakePage(), toasts = [], alex = { id: 'alex', name: 'Alex' };
  const { ProgressManager } = load(['session.js', 'progress.js'], {
    document, window: { showToast: text => toasts.push(text) }, WeightCard: { render() { } },
    Store: { getSessions: () => [], getWeights: () => [] }, Cloud: { readPerson: async () => ({ sessions: [], weights: [] }) }
  });
  ProgressManager.init();
  ProgressManager.setPeople([alex], () => { });
  page['people-chips'].children[1].onclick();
  await new Promise(setImmediate);
  ProgressManager.setPeople([], () => { }); // the list read when the app comes back on screen
  assert.deepEqual(toasts, ['Le partage avec Alex est arrêté']);
  ProgressManager.setPeople([], () => { });
  assert.equal(toasts.length, 1);
});
