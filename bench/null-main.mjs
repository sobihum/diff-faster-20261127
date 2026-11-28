import { readFileSync, writeFileSync } from 'node:fs';
const cases = JSON.parse(readFileSync(process.env.MAKEFUN_INPUT_DIR + '/cases.json', 'utf8'));
writeFileSync(process.env.MAKEFUN_OUTPUT_DIR + '/answers.json', JSON.stringify(cases.map(() => '')));
