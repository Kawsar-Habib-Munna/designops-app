import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCustomSections, cleanCustomSections, sectionNumber, MAX_CUSTOM_SECTIONS } from '../../lib/sowCustom.ts';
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
  assert.deepEqual(r, [{ id: '1', title: 'Assumptions', body: 'Client supplies content.' }]);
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
