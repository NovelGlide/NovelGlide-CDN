// =============================================================================
// tool/dictionary/lib/unihan.mjs
//
// Reads the Unihan database's text files: `U+7740\tkMandarin\tzhe`.
// =============================================================================
const toChar = (codePoint) => String.fromCodePoint(Number.parseInt(codePoint.slice(2), 16));

// field → character → value, for the fields in `fields`.
export const parseUnihan = (text, fields) => {
    const byField = new Map(fields.map((field) => [field, new Map()]));
    for (const line of text.split('\n')) {
        const [codePoint, field, value] = line.split('\t');
        if (!line.startsWith('#')) {
            byField.get(field)?.set(toChar(codePoint), value);
        }
    }
    return byField;
};

// The characters a variant field's value names: `U+8457<kFenn U+4E95`.
export const listVariantChars = (value = '') => value
    .split(' ')
    .filter((part) => part !== '')
    .map((part) => toChar(part.split('<')[0]));

const SAME_CHARACTER = /^(?:\(J\) )?\(?(?:an? )?(?:same as|variant of|(?:[a-z-]+ )?(?:form )?of) (?:(?:standard|non-classical|ancient) form (?:of )?)?(?:U\+[\dA-F]+ )?(\p{Script=Han})/u;

// The character a gloss starts by calling this one a form of: 「(same as 作) to
// make」, 「(non-classical form of 岡) ridge」; null when it names none.
export const findCharacterNamedByGloss = (definition = '') => SAME_CHARACTER.exec(definition)?.[1] ?? null;
