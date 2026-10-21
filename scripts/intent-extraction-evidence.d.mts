export interface ExtractionEvidence {
  implementationSha256:Record<string,string>;
  encoder:string;
  headSha256:string;
  threshold:number;
}
export const extractionEvidenceSources:string[];
export function sha256(path:string):string;
export function extractionEvidence():ExtractionEvidence;
export function assertEvidenceUnchanged(evidence:ExtractionEvidence):void;
