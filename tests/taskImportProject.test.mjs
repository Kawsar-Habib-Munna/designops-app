import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTaskText, matchProject } from '../lib/taskImport.ts';

const projects = [{ id: 'a', name: 'Al Rashid Website' }, { id: 'b', name: 'Typing Website' }, { id: 'c', name: 'Margub Portfolio' }];

test('a Project line is read per task and stays for the next tasks', () => {
  const t = parseTaskText('Member Name: Sam\nTask Title: One\nProject: Typing Website\nTask Title: Two\n\nMember Name: Lee\nTask Title: Three\nProject: Margub Portfolio');
  assert.deepEqual(t.map((x) => x.project), ['Typing Website', 'Typing Website', 'Margub Portfolio']);
});

test('tasks without a Project line have none', () => {
  const t = parseTaskText('Member Name: Sam\nTask Title: One');
  assert.equal(t[0].project, '');
});

test('matchProject finds by name, loosely, and refuses unknown or ambiguous', () => {
  assert.equal(matchProject('typing website', projects)?.id, 'b');
  assert.equal(matchProject('Margub', projects)?.id, 'c');
  assert.equal(matchProject('Website', projects), null);
  assert.equal(matchProject('Nothing', projects), null);
  assert.equal(matchProject('', projects), null);
});
