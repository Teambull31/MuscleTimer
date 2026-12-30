const test = require('node:test');
const assert = require('node:assert/strict');
const { read, load, fakePage } = require('./helpers.js');

const ALEX = { id: 'alex', name: 'Alex' }, LOU = { id: 'lou', name: 'Lou' };

test('before the first answer, the screen does not claim that nobody sees my progress', () => {
  const html = read('index.html');
  for (const id of ['following', 'followers']) assert.match(html, new RegExp(`id="${id}">Réseau nécessaire pour l'afficher<`));
});

test('the code on screen disappears once it has been used, not when the list first arrives', async () => {
  const { page, document } = fakePage(), people = { following: [ALEX], followers: [] };
  const { Follow } = load(['follow.js'], { document, Store: { isNative: () => false }, Cloud: { people: async () => people }, ProgressManager: { setPeople() { } } });
  document.getElementById('code-box').hidden = false;
  await Follow.refresh();
  assert.equal(page['code-box'].hidden, false);
  assert.equal(page.followers.textContent, 'personne');
  people.following = [ALEX, LOU];
  await Follow.refresh();
  assert.equal(page['code-box'].hidden, true);
});
