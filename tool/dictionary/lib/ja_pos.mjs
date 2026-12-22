// =============================================================================
// tool/dictionary/lib/ja_pos.mjs
//
// The part-of-speech labels of the 日 packs. JMdict's codes say how a word is
// conjugated (v5k-s, adj-ku); a reader needs the class. A sense shows up to
// MAX_LABELS classes, in JMdict's order, without repeats.
// =============================================================================
const MAX_LABELS = 2;

const CLASS_BY_CODE = new Map(Object.entries({
    n: 'noun', 'n-adv': 'noun', 'n-t': 'noun', 'n-pr': 'name', pn: 'pronoun', num: 'number', ctr: 'counter',
    pref: 'prefix', 'n-pref': 'prefix', suf: 'suffix', 'n-suf': 'suffix',
    'adj-i': 'adjectiveI', 'adj-ix': 'adjectiveI', 'adj-ku': 'adjectiveI', 'adj-shiku': 'adjectiveI',
    'adj-kari': 'adjectiveI', 'aux-adj': 'auxiliary',
    'adj-na': 'adjectiveNa', 'adj-nari': 'adjectiveNa', 'adj-t': 'adjectiveNa',
    'adj-pn': 'adnominal', 'adj-f': 'adnominal',
    adv: 'adverb', 'adv-to': 'adverb', conj: 'conjunction', int: 'interjection', prt: 'particle',
    aux: 'auxiliary', 'aux-v': 'auxiliary', cop: 'auxiliary', exp: 'expression',
}));

const LABELS = Object.freeze({
    ja: {
        noun: '名詞', name: '固有名詞', pronoun: '代名詞', number: '数詞', counter: '助数詞', prefix: '接頭辞',
        suffix: '接尾辞', adjectiveI: '形容詞', adjectiveNa: '形容動詞', adnominal: '連体詞', adverb: '副詞',
        conjunction: '接続詞', interjection: '感動詞', particle: '助詞', auxiliary: '助動詞', expression: '連語',
        verb: '動詞', transitive: '他動詞', intransitive: '自動詞',
    },
    'zh-Hant': {
        noun: '名詞', name: '專有名詞', pronoun: '代名詞', number: '數詞', counter: '量詞', prefix: '前綴',
        suffix: '後綴', adjectiveI: '形容詞', adjectiveNa: '形容動詞', adnominal: '連體詞', adverb: '副詞',
        conjunction: '連接詞', interjection: '感嘆詞', particle: '助詞', auxiliary: '助動詞', expression: '慣用語',
        verb: '動詞', transitive: '及物動詞', intransitive: '不及物動詞',
    },
    'zh-Hans': {
        noun: '名词', name: '专有名词', pronoun: '代词', number: '数词', counter: '量词', prefix: '前缀',
        suffix: '后缀', adjectiveI: '形容词', adjectiveNa: '形容动词', adnominal: '连体词', adverb: '副词',
        conjunction: '连词', interjection: '感叹词', particle: '助词', auxiliary: '助动词', expression: '惯用语',
        verb: '动词', transitive: '及物动词', intransitive: '不及物动词',
    },
    en: {
        noun: 'noun', name: 'proper noun', pronoun: 'pronoun', number: 'numeral', counter: 'counter',
        prefix: 'prefix', suffix: 'suffix', adjectiveI: 'i-adjective', adjectiveNa: 'na-adjective',
        adnominal: 'adnominal', adverb: 'adverb', conjunction: 'conjunction', interjection: 'interjection',
        particle: 'particle', auxiliary: 'auxiliary', expression: 'expression', verb: 'verb',
        transitive: 'transitive verb', intransitive: 'intransitive verb',
    },
});
const JOINERS = Object.freeze({ ja: '・', 'zh-Hant': '、', 'zh-Hans': '、', en: ', ' });

// 他動詞 or 自動詞 when the sense is only one of them.
const findVerbClass = (codes) => {
    const isTransitive = codes.includes('vt');
    if (isTransitive === codes.includes('vi')) {
        return 'verb';
    }
    return isTransitive ? 'transitive' : 'intransitive';
};

const isVerbCode = (code) => code.startsWith('v');

// The classes of a sense's JMdict codes. adj-no only says that a noun takes
// の, so it shows as a noun.
export const listPosClasses = (codes) => {
    const classes = codes
        .map((code) => (isVerbCode(code) ? findVerbClass(codes) : CLASS_BY_CODE.get(code === 'adj-no' ? 'n' : code)))
        .filter((name) => name !== undefined);
    return [...new Set(classes)].slice(0, MAX_LABELS);
};

export const toJaPosLabel = (glossLang, codes) => listPosClasses(codes)
    .map((name) => LABELS[glossLang][name])
    .join(JOINERS[glossLang]);
