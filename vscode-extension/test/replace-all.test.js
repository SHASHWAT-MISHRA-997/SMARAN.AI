const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { prepareFileChange } = require('../out/agent/tools');
const { endsOnClosedArgument, isOptionalArg } = require('../out/agent/loop');

function folder(content) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'smaran-edit-'));
  fs.writeFileSync(path.join(root, 'a.test.js'), content);
  return root;
}

test('edit_file replaces every occurrence when replace_all is "true"', () => {
  const root = folder('expect(1);\nexpect(2);\r\nexpect(3);\n');
  const change = prepareFileChange('edit_file', { path: 'a.test.js', find: 'expect', replace: 'assert', replace_all: 'true' }, root);
  assert.equal(change.after, 'assert(1);\nassert(2);\r\nassert(3);\n');
});

test('without replace_all a repeated text is still refused, and the error names the way out', () => {
  const root = folder('expect(1);\nexpect(2);\n');
  assert.throws(() => prepareFileChange('edit_file', { path: 'a.test.js', find: 'expect', replace: 'assert' }, root),
    /appears 2 times .* set replace_all to "true"/);
});

test('one occurrence works as before, and replace_all is optional for the model', () => {
  const root = folder('const x = 1;\n');
  const change = prepareFileChange('edit_file', { path: 'a.test.js', find: 'x = 1', replace: 'x = 2' }, root);
  assert.equal(change.after, 'const x = 2;\n');
  assert.equal(isOptionalArg('edit_file', 'replace_all'), true);
  assert.equal(isOptionalArg('edit_file', 'find'), false);
  // A text-format call that ends on its last required argument is complete.
  assert.equal(endsOnClosedArgument('<tool_call name="edit_file"><path>a</path><find>x</find><replace>y</replace>',
    'edit_file', { path: 'a', find: 'x', replace: 'y' }), true);
});
