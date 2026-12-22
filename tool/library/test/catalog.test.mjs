import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { libraryCatalog } from '../lib/catalog.mjs';

const CATALOG = new URL('../../../library/catalog.json', import.meta.url).pathname;

function minimal() {
    return {
        languages: Object.fromEntries(
            ['ja', 'zh-Hant', 'zh-Hans', 'en'].map((language) => [
                language,
                { title: 't', subtitle: 's', all: 'a', starter: 'st', popular: 'p', categoryGroup: 'c', authorGroup: 'au', searchTitle: 'r' },
            ]),
        ),
        categories: [{ id: 'novels', label: { ja: '長編', 'zh-Hant': '長篇', 'zh-Hans': '长篇', en: 'Novels' } }],
        authors: { soseki: { name: { ja: '夏目漱石' }, country: 'JP', died: 1916 } },
        books: [{ id: 'kokoro', title: { ja: 'こころ' }, author: 'soseki', published: 1914, categories: ['novels'], source: { type: 'aozora', files: [] } }],
    };
}

describe('catalog', () => {
    it('the committed catalog passes every check', () => {
        const catalog = libraryCatalog.readCatalog(CATALOG);
        assert.ok(catalog.books.length > 0);
        for (const language of ['ja', 'zh-Hant', 'zh-Hans', 'en']) {
            assert.ok(libraryCatalog.listEditions(catalog, language).length > 0, language);
        }
    });

    it('accepts a minimal catalog', () => {
        assert.doesNotThrow(() => libraryCatalog.checkCatalog(minimal()));
    });

    it('reports every problem at once', () => {
        const catalog = minimal();
        catalog.books.push({ ...catalog.books[0] });
        catalog.books[0].categories = ['poetry'];
        catalog.books[0].source = { type: 'web' };
        assert.throws(
            () => libraryCatalog.checkCatalog(catalog),
            (error) => /duplicate id/.test(error.message) && /category "poetry"/.test(error.message) && /source type/.test(error.message),
        );
    });

    it('refuses a popular list with an unknown, repeated or other-language book, or too many', () => {
        const catalog = minimal();
        catalog.popular = { ja: ['kokoro'] };
        assert.doesNotThrow(() => libraryCatalog.checkCatalog(catalog));
        for (const [popular, message] of [
            [{ ja: ['nothing'] }, /popular\.ja: no ja book "nothing"/],
            [{ en: ['kokoro'] }, /popular\.en: no en book "kokoro"/],
            [{ ja: ['kokoro', 'kokoro'] }, /popular\.ja: repeats a book/],
            [{ ja: Array(21).fill('kokoro') }, /popular\.ja: has 21 books, more than 20/],
            [{ fr: [] }, /popular\.fr: must be a list/],
            [{ ja: 'kokoro' }, /popular\.ja: must be a list/],
        ]) {
            catalog.popular = popular;
            assert.throws(() => libraryCatalog.checkCatalog(catalog), message);
        }
    });

    function translated(died, published, translators = ['yosano']) {
        const catalog = minimal();
        catalog.authors.yosano = { name: { ja: '与謝野晶子' }, country: 'JP', died };
        Object.assign(catalog.books[0], { translators, published });
        return catalog;
    }

    it('accepts a translation whose translator passes the rule, and names the translator', () => {
        const catalog = translated(1942, 1938);
        assert.doesNotThrow(() => libraryCatalog.checkCatalog(catalog));
        assert.deepEqual(libraryCatalog.listEditions(catalog, 'ja')[0].translators, ['与謝野晶子']);
    });

    it('refuses a translation whose translator fails the rule or is unknown', () => {
        assert.throws(() => libraryCatalog.checkCatalog(translated(1965, 1920)), /translator "yosano" \(rule 3\): .*rule 1/);
        assert.throws(() => libraryCatalog.checkCatalog(translated(1950, 1938)), /translator "yosano" \(rule 3\): .*rule 2/);
        assert.throws(() => libraryCatalog.checkCatalog(translated(1942, 1938, ['nobody'])), /translator "nobody" is not in "authors"/);
        assert.throws(() => libraryCatalog.checkCatalog(translated(1942, 1938, [])), /at least one id/);
    });

    it('refuses the singular "translator", which would skip the check', () => {
        const catalog = minimal();
        catalog.books[0].translator = 'someone';
        assert.throws(() => libraryCatalog.checkCatalog(catalog), /"translator" is not a field/);
    });
});

describe('copyright rule', () => {
    function author(country, died) {
        return { country, died };
    }

    it('rule 1: the author died in 1955 or earlier', () => {
        assert.match(libraryCatalog.findCopyrightProblem({ published: 1920 }, author('JP', 1956)), /rule 1/);
        assert.equal(libraryCatalog.findCopyrightProblem({ published: 1920 }, author('JP', 1955)), null);
    });

    it('rule 1: an unknown death year passes only for a work published in 1905 or earlier', () => {
        assert.equal(libraryCatalog.findCopyrightProblem({ published: 1905 }, author('CN', null)), null);
        assert.match(libraryCatalog.findCopyrightProblem({ published: 1906 }, author('CN', null)), /death year is unknown/);
    });

    it('needs "died" to be written out, even when it is unknown', () => {
        const catalog = minimal();
        catalog.authors.soseki.died = null;
        catalog.books[0].published = 1905;
        assert.doesNotThrow(() => libraryCatalog.checkCatalog(catalog));
        delete catalog.authors.soseki.died;
        assert.throws(() => libraryCatalog.checkCatalog(catalog), /"died" must be a year/);
    });

    it('rule 2: published in 1930 or earlier', () => {
        assert.equal(libraryCatalog.findCopyrightProblem({ published: 1930 }, author('US', 1940)), null);
        assert.match(libraryCatalog.findCopyrightProblem({ published: 1931 }, author('US', 1940)), /rule 2/);
    });

    it('rule 2: later Japanese and Chinese works when the author died by 1945', () => {
        assert.equal(libraryCatalog.findCopyrightProblem({ published: 1942 }, author('JP', 1942)), null);
        assert.equal(libraryCatalog.findCopyrightProblem({ published: 1934 }, author('CN', 1936)), null);
        // Dazai: public domain in Japan, restored in the US by the URAA.
        assert.match(libraryCatalog.findCopyrightProblem({ published: 1948 }, author('JP', 1948)), /rule 2/);
        assert.match(libraryCatalog.findCopyrightProblem({ published: 1935 }, author('GB', 1940)), /rule 2/);
    });
});
