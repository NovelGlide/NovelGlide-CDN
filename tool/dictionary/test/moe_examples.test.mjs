import assert from 'node:assert/strict';
import { test } from 'node:test';

import { pickExamples, splitExamples } from '../lib/moe_examples.mjs';

test('「如：」 leaves the definition: whole sentences one line each, phrases one line together', () => {
    assert.deepEqual(splitExamples('降低商品的售價。如：「百貨公司都會大打折。」'), {
        definition: '降低商品的售價。', lines: ['百貨公司都會大打折。'], quotes: [],
    });
    assert.deepEqual(splitExamples('損失、喪失。如：「折壽」、「損兵折將」。'), {
        definition: '損失、喪失。', lines: ['折壽、損兵折將'], quotes: [],
    });
    assert.deepEqual(splitExamples('暗。如：「天黑了。」「燈滅了。」').lines, ['天黑了。', '燈滅了。']);
});

test('a quotation from a book leaves it with the name of the book, and a note with its quotation', () => {
    assert.deepEqual(splitExamples('彎、曲。《晉書．卷九四．陶潛傳》：「吾不能為五斗米折腰。」唐．杜甫〈落日〉詩：「一酌散千憂。」'), {
        definition: '彎、曲。',
        lines: [],
        quotes: ['《晉書．卷九四．陶潛傳》：「吾不能為五斗米折腰。」', '唐．杜甫〈落日〉詩：「一酌散千憂。」'],
    });
    assert.deepEqual(splitExamples('工作。《詩經》：「武王豈不仕。」漢．毛亨．傳：「仕，事。」漢．鄭玄．箋：「以其功業為事乎？」').quotes, [
        '《詩經》：「武王豈不仕。」漢．毛亨．傳：「仕，事。」漢．鄭玄．箋：「以其功業為事乎？」',
    ]);
});

test('what stands after the examples stays in the definition', () => {
    assert.equal(splitExamples('壞人。如：「他是狗腿。」也作「狗腿子」。').definition, '壞人。也作「狗腿子」。');
    assert.deepEqual(splitExamples('用語：(1)外人。如：「外人免進。」(2)他人。《孟子》：「外人皆稱夫子好辯。」'), {
        definition: '用語：(1)外人。(2)他人。', lines: ['外人免進。'], quotes: ['《孟子》：「外人皆稱夫子好辯。」'],
    });
});

test('a sentence that ends inside a quotation inside the quotation is whole', () => {
    assert.deepEqual(splitExamples('如何？《史記》：「沛公問曰：『計將安出？』」'), {
        definition: '如何？', lines: [], quotes: ['《史記》：「沛公問曰：『計將安出？』」'],
    });
});

test('where a word comes from is part of the definition', () => {
    for (const text of [
        '語出《論語．里仁》：「吾道一以貫之。」指用一種道理貫通事物。',
        '仇恨極深。語本《禮記．曲禮上》：「父之讎，弗與共戴天。」',
        '稱已死的父母。見《禮記．曲禮下》：「死曰考、曰妣。」',
    ]) {
        assert.deepEqual(splitExamples(text), { definition: text, lines: [], quotes: [] });
    }
    // An author's name is no such word.
    assert.equal(splitExamples('北風。南朝陳．張正見〈寒樹〉詩：「朔吹犯梧桐。」').quotes.length, 1);
});

test('a text with nothing else, a list the sentence goes on from and a broken quotation stay as they are', () => {
    for (const text of ['如：「打八折」。', '紙張的大小。如：「全開本」、「對開本」等。', '紙張。如：「全開本']) {
        assert.deepEqual(splitExamples(text), { definition: text, lines: [], quotes: [] });
    }
});

test('a sense shows two examples: those of 簡編本, then the lines, then the quotations', () => {
    assert.deepEqual(pickExamples({ examples: ['打折期間。'], lines: ['大打折。'], quotes: ['《書》：「折。」'] }), ['打折期間。', '大打折。']);
    assert.deepEqual(pickExamples({ examples: [], lines: ['折壽'], quotes: ['《書》：「折。」'] }), ['折壽', '《書》：「折。」']);
});

test('a line another one holds the whole of is not repeated', () => {
    assert.deepEqual(pickExamples({ examples: ['特區、貿易'], lines: ['貿易、特區'], quotes: [] }), ['特區、貿易']);
    assert.deepEqual(pickExamples({ examples: ['他很直。'], lines: ['他很直。', '她也是。'], quotes: [] }), ['他很直。', '她也是。']);
    assert.deepEqual(pickExamples({ examples: ['折騰、折跟頭'], lines: ['折跟頭、折騰、折返'], quotes: [] }), ['折跟頭、折騰、折返']);
});

test('sentences that are nearly the same are shown once, and a line replaces every line it holds', () => {
    assert.deepEqual(pickExamples({ examples: ['這樣一來，大家可以鬆一口氣了。'], lines: ['這樣一來，大家可鬆一口氣了。'], quotes: [] }), ['這樣一來，大家可以鬆一口氣了。']);
    assert.deepEqual(pickExamples({ examples: ['甲乙', '丙丁'], lines: ['甲乙、丙丁'], quotes: [] }), ['甲乙、丙丁']);
});

test('an explanation that runs into the name of a book is no example', () => {
    for (const text of [
        '到各地兜售貨物的商人．《水滸傳》第六回：「行販都來。」也稱為「行賈」。',
        '十分親近的人《左傳．昭公三十二年》：「我一二親昵甥舅。」也作「親暱」。',
        '《詩經．小雅》的篇名，共八章，根據〈詩序〉：「白華，周人刺幽后也。」或以為婦人思念之詩。',
        '意義相同。如張載的〈七哀〉詩：「漢祖想枌榆，光武思白水」為正對，皆言思念故鄉。',
        '申明法令。《韓非子》：「明法親民。」，參見「法」條。',
        '你死我活的戰鬥。《三國演義》第八九回：「決一死戰！」孔明不許。」',
    ]) {
        assert.deepEqual(splitExamples(text), { definition: text, lines: [], quotes: [] });
    }
});

test('a poem several poets wrote and a double chapter are quotations', () => {
    for (const quote of ['唐．韓愈、孟郊〈城南聯句〉：「鵝肪截佩璜。」', '《紅樓夢》第一七、一八回：「賈政搖頭。」']) {
        assert.deepEqual(splitExamples(`解釋。${quote}`), { definition: '解釋。', lines: [], quotes: [quote] });
    }
});
