import fs from 'node:fs';
import { semanticQuery, blockedSemanticMessage } from '../src/semantic.js';
const records: Array<{text:string}> = JSON.parse(fs.readFileSync(0,'utf8'));
process.stdout.write(JSON.stringify(records.map(record=>({text:semanticQuery(record.text),blocked:blockedSemanticMessage(record.text)}))));
