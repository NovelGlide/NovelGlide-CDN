// Folds text for matching: NFKC, lower case, katakana as hiragana, and spaces
// and punctuation removed, so a query and a book's text compare alike.
const KATAKANA = /[ァ-ヶ]/g;
const SEPARATORS = /[\s\p{P}\p{S}]+/gu;

export class TextFolder {
    foldText(text: string): string {
        return text
            .normalize('NFKC')
            .toLowerCase()
            .replace(KATAKANA, (letter) => String.fromCharCode(letter.charCodeAt(0) - 0x60))
            .replace(SEPARATORS, '');
    }
}

export const textFolder = new TextFolder();
