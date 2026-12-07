import assert from 'node:assert/strict';
import { test } from 'node:test';

import { diffReadings } from '../../diff_pack_readings.mjs';

test('added, removed and changed surfaces are told apart; equal ones are not listed', () => {
    const before = new Map([['同', ['a']], ['舊', ['b']], ['改', ['c']]]);
    const after = new Map([['同', ['a']], ['新', ['d']], ['改', ['e']]]);
    const diff = diffReadings(before, after);

    assert.deepEqual(diff.added, [{ surface: '新', after: ['d'] }]);
    assert.deepEqual(diff.removed, [{ surface: '舊', before: ['b'] }]);
    assert.deepEqual(diff.changed, [{ surface: '改', before: ['c'], after: ['e'] }]);
});
