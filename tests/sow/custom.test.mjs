import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCustomSections, cleanCustomSections, sectionNumber, layoutNumbers, customAfter, MAX_CUSTOM_SECTIONS } from '../../lib/sowCustom.ts';
import { SIGNATURE_FONTS, fontByKey, signatureStyle, SIGNATURE_FONTS_HREF } from '../../lib/signatureFonts.ts';

test('parseCustomSections survives bad data', () => {
  assert.deepEqual(parseCustomSections(null), []);
  assert.deepEqual(parseCustomSections('x'), []);
  assert.deepEqual(parseCustomSections({}), []);
  const r = parseCustomSections([{ id: 'a', title: 'T', body: 'B' }, null, 5, { title: 3, body: {} }, { title: '', body: '' }, { title: 'No id', body: 'x' }]);
  assert.equal(r.length, 2);
  assert.equal(r[0].id, 'a');
  assert.ok(r[1].id.length > 0);
});

test('cleanCustomSections trims, drops half-filled sections, caps the count', () => {
  const r = cleanCustomSections([
    { id: '1', title: '  Assumptions ', body: ' Client supplies content. ' },
    { id: '2', title: 'Only a title', body: '  ' },
    { id: '3', title: '', body: 'Only text' },
  ]);
  assert.deepEqual(r, [{ id: '1', title: 'Assumptions', body: 'Client supplies content.', after: 'terms' }]);
  const many = Array.from({ length: MAX_CUSTOM_SECTIONS + 4 }, (_, i) => ({ id: String(i), title: 'T', body: 'B' }));
  assert.equal(cleanCustomSections(many).length, MAX_CUSTOM_SECTIONS);
});

test('section numbers have two digits', () => {
  assert.equal(sectionNumber(5), '05');
  assert.equal(sectionNumber(12), '12');
});

test('signature fonts: classic is the default and stays italic Georgia', () => {
  assert.equal(fontByKey(null).key, 'classic');
  assert.equal(fontByKey('nonsense').key, 'classic');
  assert.deepEqual(signatureStyle(undefined), { fontFamily: "Georgia, 'Times New Roman', serif", fontStyle: 'italic', fontSize: 24 });
  assert.equal(signatureStyle('allura').fontStyle, 'normal');
  assert.ok(SIGNATURE_FONTS.length >= 6);
  assert.equal(new Set(SIGNATURE_FONTS.map((f) => f.key)).size, SIGNATURE_FONTS.length);
});

test('the font stylesheet asks for every script font once and not for classic', () => {
  for (const f of SIGNATURE_FONTS.filter((x) => x.family)) assert.ok(SIGNATURE_FONTS_HREF.includes(`family=${f.family.replace(/ /g, '+')}`), f.key);
  assert.ok(!SIGNATURE_FONTS_HREF.includes('Georgia'));
  assert.ok(SIGNATURE_FONTS_HREF.endsWith('&display=swap'));
});

test('a section with no or an unknown place sits after the terms, like before', () => {
  const r = parseCustomSections([{ id: 'a', title: 'A', body: 'x' }, { id: 'b', title: 'B', body: 'x', after: 'nowhere' }, { id: 'c', title: 'C', body: 'x', after: 'scope' }]);
  assert.deepEqual(r.map((x) => x.after), ['terms', 'terms', 'scope']);
});

test('numbers follow the reading order wherever a section is placed', () => {
  const none = layoutNumbers([]);
  assert.deepEqual(none.builtin, { scope: '01', timeline: '02', payment: '03', terms: '04' });
  assert.equal(none.signatures, '05');
  const list = [
    { id: 'end', title: 'End', body: 'x', after: 'terms' },
    { id: 'mid', title: 'Mid', body: 'x', after: 'scope' },
    { id: 'top', title: 'Top', body: 'x', after: 'parties' },
    { id: 'mid2', title: 'Mid2', body: 'x', after: 'scope' },
  ];
  const n = layoutNumbers(list);
  assert.equal(n.custom.top, '01'); // before the scope: everything after shifts by one
  assert.equal(n.builtin.scope, '02');
  assert.equal(n.custom.mid, '03');
  assert.equal(n.custom.mid2, '04'); // same place: the order of the list
  assert.equal(n.builtin.timeline, '05');
  assert.equal(n.builtin.payment, '06');
  assert.equal(n.builtin.terms, '07');
  assert.equal(n.custom.end, '08');
  assert.equal(n.signatures, '09');
});

test('customAfter keeps the arranged order', () => {
  const list = [{ id: '1', after: 'scope' }, { id: '2', after: 'terms' }, { id: '3', after: 'scope' }];
  assert.deepEqual(customAfter(list, 'scope').map((c) => c.id), ['1', '3']);
  assert.deepEqual(customAfter(list, 'payment'), []);
});
