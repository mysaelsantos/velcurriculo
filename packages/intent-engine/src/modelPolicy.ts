export function isLocalTestHost(host: string) {
  return /^(?:localhost|127\.0\.0\.1|\[?::1\]?|.+\.localhost)$/.test(host)
    || /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)\d+(?:\.\d+)*$/.test(host);
}
/** Experimental execution is independent of release approval. */
export function canUseSemanticModel(manifest: {approved?:boolean;experimental?:boolean}, enabled: boolean, experimental: boolean, host: string, productionTest = false) {
  return enabled && (manifest.approved === true || (experimental && manifest.experimental === true && (isLocalTestHost(host) || productionTest)));
}
