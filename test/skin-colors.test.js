// The colours a skin gives the library's search tabs (skin.js): taken from the file and run on
// their own (skin.js only runs in the app's window).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
// a top-level function from a file, by its name
function take(file, re, name, deps = {}) {
  const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const m = re.exec(src);
  assert.ok(m, `${name} in ${file}`);
  return new Function(...Object.keys(deps), `${m[0]}\nreturn ${name};`)(...Object.values(deps));
}
const skinContrast = take('skin.js', /^function skinContrast\(a, b\) \{[\s\S]*?\n\}/m, 'skinContrast');
const skinTabOn = take('skin.js', /^function skinTabOn\(col\) \{[\s\S]*?\n\}/m, 'skinTabOn', { skinContrast });

test('skin: the search tab you\'re on is in the selection colour, its text the list\'s', () => {
  const on = skinTabOn({ headBg: '#202020', btnText: '#e0e0e0', selBg: '#0000c6', itemFg: '#ffffff' });
  assert.deepEqual(on, { tabOnBg: '#0000c6', tabOnText: '#ffffff' });
});

test('skin: a selection colour too close to the tabs\' own: the buttons\' colours turned round', () => {
  const on = skinTabOn({ headBg: 'rgb(32,32,32)', btnText: 'rgb(0,224,0)', selBg: 'rgb(36,36,36)', itemFg: 'rgb(0,224,0)' });
  assert.equal(on.tabOnBg, 'rgb(0,224,0)');
  assert.equal(on.tabOnText, 'rgb(32,32,32)', 'the tabs\' background colour as its text');
  assert.ok(skinContrast(on.tabOnBg, 'rgb(32,32,32)') >= 1.25, 'stands apart from the other tabs');
});

test('skin: text that can\'t be read on the tab: another colour that can', () => {
  const on = skinTabOn({ headBg: '#000000', btnText: '#c0c0c0', selBg: '#ffff00', itemFg: '#ffffe0' });
  assert.equal(on.tabOnBg, '#ffff00');
  assert.equal(on.tabOnText, '#000000');
  assert.ok(skinContrast(on.tabOnText, on.tabOnBg) >= 3);
});
