import fs from 'node:fs';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
export const extractionEvidenceSources=[
  ...fs.readdirSync('packages/intent-engine/src').filter(p=>p.endsWith('.ts')).map(p=>'packages/intent-engine/src/'+p),
  'packages/intent-engine/catalog.json','shared/velRole.ts','shared/velText.ts','shared/velChatEdits.ts',
  'shared/resumePresentation.ts','shared/brazilPhone.ts','shared/qrContract.ts',
  'shared/velServiceInfo.ts','shared/velConversation.ts','shared/velBackstageReplies.ts',
  'services/velIntentEngine.ts','services/velLocalExtraction.ts','workers/velExtraction.worker.ts',
  'scripts/intent-extraction-evaluate.ts','scripts/intent-extraction-browser.mjs',
  'scripts/intent-extraction-flow-browser.mjs','scripts/intent-extraction-evidence.mjs',
];
export const sha256=path=>crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex');
export function extractionEvidence(){
  const path=process.env.INTENT_EXTRACTION_MANIFEST||'public/models/vel-intent/extraction/manifest.json';
  const manifest=JSON.parse(fs.readFileSync(path,'utf8'));
  return {implementationSha256:Object.fromEntries(extractionEvidenceSources.map(p=>[p,sha256(p)])),encoder:manifest.encoder,headSha256:manifest.sha256,threshold:JSON.parse(fs.readFileSync('public/models/vel-intent/'+manifest.path,'utf8')).threshold};
}
export function assertEvidenceUnchanged(evidence){assert.deepEqual(extractionEvidence(),evidence,'Implementation or model changed while validation was running');}
