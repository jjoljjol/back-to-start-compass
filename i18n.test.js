import test from 'node:test';
import assert from 'node:assert/strict';
import { I18N, DEFAULT_LANG, SUPPORTED_LANGS, detectLang, t } from './i18n.js';

test('confirm dialog keys exist in English and Korean', () => {
  assert.equal(DEFAULT_LANG, 'en');
  assert.deepEqual([...SUPPORTED_LANGS], ['en', 'ko']);
  for (const key of ['clear.confirm', 'clear.button', 'clear.cancel', 'start.accuracyConfirm']) {
    for (const lang of SUPPORTED_LANGS) {
      assert.equal(typeof I18N[lang][key], 'string', `${lang}/${key}`);
      assert.ok(I18N[lang][key].length > 0, `${lang}/${key} is empty`);
    }
    assert.notEqual(I18N.en[key], I18N.ko[key], `${key} must be translated, not copied`);
  }
  assert.match(I18N.en['clear.confirm'], /clear/i);
  assert.match(I18N.en['clear.confirm'], /cannot be undone/i);
  assert.match(I18N.ko['clear.confirm'], /[\uac00-\ud7af]/);
  assert.match(I18N.ko['clear.confirm'], /되돌릴 수 없/);
});

test('detectLang maps browser language tags and t fills placeholders with fallbacks', () => {
  assert.equal(detectLang('ko'), 'ko');
  assert.equal(detectLang('ko-KR'), 'ko');
  assert.equal(detectLang('KO-kr'), 'ko');
  assert.equal(detectLang('en-US'), 'en');
  assert.equal(detectLang(''), 'en');
  assert.equal(detectLang(null), 'en');
  assert.equal(detectLang('fr'), 'en');

  assert.equal(t('clear.confirm', 'ko'), I18N.ko['clear.confirm']);
  assert.equal(t('clear.confirm', 'en'), I18N.en['clear.confirm']);
  assert.equal(t('clear.confirm', 'fr'), I18N.en['clear.confirm']);
  assert.equal(t('clear.confirm'), I18N.en['clear.confirm']);
  assert.equal(t('missing.key', 'en'), 'missing.key');
  assert.equal(t('missing.key', 'ko'), 'missing.key');

  const enMsg = t('start.accuracyConfirm', 'en', { accuracy: 45, gate: 30 });
  assert.match(enMsg, /45/);
  assert.match(enMsg, /30/);
  assert.equal(enMsg.includes('{'), false, 'placeholders must be replaced');
  const koMsg = t('start.accuracyConfirm', 'ko', { accuracy: 45, gate: 30 });
  assert.match(koMsg, /45/);
  assert.match(koMsg, /30/);
  assert.equal(koMsg.includes('{'), false, 'placeholders must be replaced');
  // Missing vars keep the placeholder text instead of showing "undefined".
  assert.match(t('start.accuracyConfirm', 'en', { accuracy: 45 }), /\{gate\}/);
  assert.match(t('start.accuracyConfirm', 'en', null), /\{accuracy\}/);
});
