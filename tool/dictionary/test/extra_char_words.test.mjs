import assert from 'node:assert/strict';
import { test } from 'node:test';

import { listRareCharWords, listVariantForms } from '../lib/extra_char_words.mjs';

const row = (char, standards = '', english = '') => ({
    char, zhuyin: 'ㄒㄧㄝˊ', pinyin: 'xie2', mainlandPinyin: '', standards: [...standards], english,
});
const EXTRA_CHARS = [row('㐖', '', '(same as U+738A 玊; old) a country; a poison'), row('着', '著'), row('㐁'), row('台', '臺'), row('甲', '乙')];
const KANGXI = new Map([['㐖', ['㐖毒，國名。', '又一義。']], ['着', ['俗著字。']], ['甲', ['同乙。']], ['乙', ['魚名。']]]);
const PACK_WORDS = ['著', '傻', '台', '臺'].map((headword) => ({ headword }));
const list = (glossLang) => listRareCharWords({ extraChars: EXTRA_CHARS, kangxi: KANGXI, packWords: PACK_WORDS, glossLang });

test('繁→繁 explains a character neither the pack nor a standard one of it has', () => {
    assert.deepEqual(list('zh-Hant'), [{
        headword: '㐖',
        readings: [{ kind: 'zhuyin', text: 'ㄒㄧㄝˊ' }, { kind: 'pinyin', text: 'xié' }],
        senses: [{ definition: '㐖毒，國名。' }, { definition: '又一義。' }],
    }, {
        headword: '甲',
        readings: [{ kind: 'zhuyin', text: 'ㄒㄧㄝˊ' }, { kind: 'pinyin', text: 'xié' }],
        senses: [{ definition: '同乙。' }, { definition: '魚名。' }],
    }]);
});

test('繁→英 has the glosses Unihan gives, and 繁→日 has none', () => {
    assert.deepEqual(list('en').map(({ headword, senses }) => [headword, senses]), [
        ['㐖', [{ translation: ['(same as 玊; old) a country', 'a poison'] }]],
    ]);
    assert.deepEqual(list('ja'), []);
});

test('a variant leads to the standard characters the pack has, unless it is a word itself', () => {
    const variants = new Map([['儍', ['傻']], ['机', ['几', '機']]]);
    assert.deepEqual(listVariantForms({ variants, extraChars: EXTRA_CHARS, packWords: PACK_WORDS }), [
        { form: '儍', lemma: '傻' }, { form: '着', lemma: '著' },
    ]);
});
