// The browser must allow the server to finish; retrying an abandoned request
// can duplicate provider work. All retries share the browser's total budget.
export const VOICE_PROVIDER_TIMEOUT_MS = 25_000;
export const VOICE_REQUEST_TIMEOUT_MS = 28_000;
export const VOICE_SETTLE_TIMEOUT_MS = 30_000;
