const test = require('node:test');
const assert = require('node:assert/strict');
const { read, load } = require('./helpers.js');

const { ExercisesDB, Icons } = load(['icons.js', 'exercises-db.js']);
const html = read('index.html');
const names = (query, zone) => ExercisesDB.search(query, zone).map(ex => ex.id);

test('every exercise shows the zones it works on a drawing that exists', () => {
  for (const ex of ExercisesDB.exercises) {
    const zones = ExercisesDB.zones(ex);
    assert.ok(zones.length && zones.every(z => ExercisesDB.muscles.includes(z)), `${ex.id}: ${zones}`);
    assert.match(Icons.muscle(zones), /#body-(front|back)"/);
  }
  for (const zone of ExercisesDB.muscles) {
    const [, part, side] = Icons.muscle([zone]).match(/--([a-z]+):var\(--lit\)[\s\S]*#body-(front|back)/);
    const shape = html.match(new RegExp(`<g id="half-${side}">[\\s\\S]*?</g>`))[0];
    assert.match(shape, new RegExp(`class="${part}[ "]`), zone);
  }
});

test('no zone of the filter is empty', () => {
  for (const zone of ExercisesDB.muscles) assert.ok(names('', zone).length >= 2, zone);
});

test('legs are split: back of the thighs, glutes, calves and lower back have their own filter', () => {
  assert.ok(names('', 'Fessiers').includes('hip-thrust'));
  assert.ok(names('', 'Ischio-jambiers').includes('leg-curl'));
  assert.ok(names('', 'Mollets').includes('calf-raise'));
  assert.ok(names('', 'Lombaires').includes('deadlift'));
  assert.ok(!names('', 'Quadriceps').includes('leg-curl'));
  assert.ok(names('', 'Dos').includes('deadlift'), 'the first group of the exercise still finds it');
  assert.ok(names('fessier', 'Tous').includes('squat'));
  assert.ok(names('jambes', 'Tous').includes('leg-curl'), 'the name used in the history still finds them');
});

test('the search does not mind accents', () => {
  assert.ok(names('epaules', 'Tous').includes('lateral-raise'));
  assert.ok(names('developpe couche', 'Tous').includes('bench-press'));
});

test('a part touched on the drawing gives its zone, on both sides of the body', () => {
  const parts = side => [...html.match(new RegExp(`<g id="half-${side}">[\\s\\S]*?</g>`))[0].matchAll(/class="(\w+)( line)?"/g)].map(m => m[1]).filter(c => c !== 'line');
  const zones = side => parts(side).map(part => Icons.zoneOf(part, side));
  assert.deepEqual(zones('front'), ['Épaules', 'Biceps', 'Avant-bras', 'Pectoraux', 'Abdos', 'Quadriceps', 'Chevilles']);
  assert.deepEqual(zones('back'), ['Épaules', 'Triceps', 'Avant-bras', 'Dos', 'Lombaires', 'Fessiers', 'Ischio-jambiers', 'Chevilles', 'Mollets']);
});

test('a muscle unknown to the drawing gets a plain icon, and its text is never written', () => {
  assert.match(Icons.muscle(['<img src=x>']), /#i-dumbbell/);
  assert.doesNotMatch(Icons.muscle(['<img src=x>', 'constructor']), /img|constructor/);
});
