// Small UI text table for confirm dialogs. Keys exist in English and Korean.
export const DEFAULT_LANG = 'en';
export const SUPPORTED_LANGS = Object.freeze(['en', 'ko']);

export const I18N = Object.freeze({
  en: Object.freeze({
    'clear.confirm': 'Clear the saved start point and trail? This cannot be undone.',
    'clear.button': 'Clear',
    'clear.cancel': 'Cancel',
    'start.accuracyConfirm': 'GPS accuracy is ±{accuracy} m, which is worse than the {gate} m limit. Distance and direction can be wrong with this start point. Save it anyway?',
    'start.accuracyOk': 'Save',
    'start.accuracyCancel': 'Cancel',
  }),
  ko: Object.freeze({
    'clear.confirm': '저장된 출발점과 이동 경로를 지울까요? 이 동작은 되돌릴 수 없습니다.',
    'clear.button': '지우기',
    'clear.cancel': '취소',
    'start.accuracyConfirm': 'GPS 정확도가 ±{accuracy}m로 기준 {gate}m보다 나쁩니다. 이 출발점을 저장하면 거리와 방향이 틀어질 수 있습니다. 그래도 저장할까요?',
    'start.accuracyOk': '저장',
    'start.accuracyCancel': '취소',
  }),
});

/** Map a BCP 47 language tag to a supported UI language. */
export function detectLang(language) {
  return /^ko\b/i.test(String(language || '')) ? 'ko' : DEFAULT_LANG;
}

/** Look up a key, fill {name} placeholders, and fall back to English then the key itself. */
export function t(key, lang = DEFAULT_LANG, vars = null) {
  const table = I18N[lang] || I18N[DEFAULT_LANG];
  let text = table[key];
  if (text == null) text = I18N[DEFAULT_LANG][key];
  if (text == null) return String(key);
  if (vars && typeof vars === 'object') {
    text = text.replace(/\{(\w+)\}/g, (match, name) => (vars[name] == null ? match : String(vars[name])));
  }
  return text;
}
