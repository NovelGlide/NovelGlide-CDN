// =============================================================================
// tool/library/lib/chinese_script.mjs
//
// Wikisource keeps the glyphs of the edition it was typed from (爲, 眞, 囘,
// 靑…) and does not convert between Traditional and Simplified. The library
// serves each Chinese book twice:
//
//   zh-Hant: the old printed forms are replaced with the forms Taiwan readers
//            know (OLD_FORMS below, then opencc's t2tw, which turns OpenCC's
//            standard Traditional into Taiwan's: 爲→為, 裏→裡);
//   zh-Hans: the same old forms, then opencc's t2s (Traditional to Simplified,
//            the direction that is safe to do by machine).
//
// Both run over the serialized XHTML; markup is ASCII, which opencc leaves
// alone. The opencc CLI is the one the dictionary build already uses
// (`apt-get install opencc` in CI, `brew install opencc` on a Mac).
// =============================================================================
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { LibraryBuildError } from './library_build_error.mjs';

// Old printed forms (舊字形) that neither t2tw nor t2s replaces. Each maps to
// the Traditional form both conversions start from.
const OLD_FORMS = new Map(
    Object.entries({
        靑: '青',
        眞: '真',
        囘: '回',
        鄕: '鄉',
        硏: '研',
        敎: '教',
        旣: '既',
        卽: '即',
        槪: '概',
        郞: '郎',
        晩: '晚',
        淸: '清',
        强: '強',
        値: '值',
        僞: '偽',
        吿: '告',
        鎭: '鎮',
        敍: '敘',
        綫: '線',
        衞: '衛',
        册: '冊',
        呑: '吞',
        髙: '高',
        塡: '填',
        愼: '慎',
        顚: '顛',
        緖: '緒',
        涙: '淚',
        擧: '舉',
        竝: '並',
        痩: '瘦',
        曁: '暨',
        歳: '歲',
        兎: '兔',
        冐: '冒',
        戸: '戶',
        隣: '鄰',
        毎: '每',
        揷: '插',
        撃: '擊',
        犠: '犧',
        産: '產',
        査: '查',
    }),
);
const OLD_FORM_PATTERN = new RegExp(`[${[...OLD_FORMS.keys()].join('')}]`, 'gu');

// Kangxi radical characters (⼈ U+2F08) that a scan's text layer uses in place
// of the ordinary character (人). Fonts, search and read-aloud don't know them.
const KANGXI_RADICALS = /[\u2F00-\u2FD5]/g;

const CONFIG = Object.freeze({ 'zh-Hant': 't2tw.json', 'zh-Hans': 't2s.json' });
const OPENCC_PATHS = Object.freeze(['/opt/homebrew/bin/opencc', '/usr/local/bin/opencc', '/usr/bin/opencc']);

export class ChineseScriptConverter {
    constructor() {
        this.opencc = OPENCC_PATHS.find((candidate) => existsSync(candidate)) ?? 'opencc';
    }

    replaceOldForms(text) {
        return text.replace(KANGXI_RADICALS, (radical) => radical.normalize('NFKC')).replace(OLD_FORM_PATTERN, (glyph) => OLD_FORMS.get(glyph));
    }

    // Converts `text` (any string, markup included) to the script of `language`.
    convertScript(text, language) {
        const config = CONFIG[language];
        if (!config) {
            throw new LibraryBuildError(`no script conversion for ${language}`);
        }
        if (text === '') {
            return text;
        }
        return execFileSync(this.opencc, ['-c', config], {
            input: this.replaceOldForms(text),
            maxBuffer: 256 * 1024 * 1024,
        }).toString();
    }

    checkOpencc() {
        const simplified = this.convertScript('圖書館', 'zh-Hans').trim();
        const taiwan = this.convertScript('以爲', 'zh-Hant').trim();
        if (simplified !== '图书馆' || taiwan !== '以為') {
            throw new LibraryBuildError(`opencc check failed (got "${simplified}", "${taiwan}"). Install it: apt-get install opencc, or brew install opencc`);
        }
    }
}

export const chineseScriptConverter = new ChineseScriptConverter();
