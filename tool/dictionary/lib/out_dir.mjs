// =============================================================================
// Output-directory option shared by the two reading-map generators.
//
// `--out <dir>` (or `--out=<dir>`) names the directory the generated map is
// written to; without it the map goes to `defaultDir`. The directory is created
// when it does not exist.
// =============================================================================
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const OUT_FLAG = '--out';

export const resolveOutDir = (argv, defaultDir) => {
    const args = argv.slice(2);
    let outDir = defaultDir;
    for (let i = 0; i < args.length; i += 1) {
        const arg = args[i];
        if (arg === OUT_FLAG) {
            const value = args[i + 1];
            if (value === undefined || value.startsWith('--')) {
                throw new Error(`${OUT_FLAG} needs a directory`);
            }
            outDir = resolve(value);
            i += 1;
        } else if (arg.startsWith(`${OUT_FLAG}=`)) {
            const value = arg.slice(OUT_FLAG.length + 1);
            if (value === '') {
                throw new Error(`${OUT_FLAG} needs a directory`);
            }
            outDir = resolve(value);
        } else {
            throw new Error(`unknown argument ${arg}; usage: [${OUT_FLAG} <dir>]`);
        }
    }
    mkdirSync(outDir, { recursive: true });
    return outDir;
};
