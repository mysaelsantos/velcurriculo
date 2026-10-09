/** Only fixed operation names and bounded numeric/error codes reach logs. Never messages or stacks. */
export function logServerError(scope: string, error: unknown) {
  const candidate = error as { code?: unknown; status?: unknown } | null;
  const code = String(candidate?.code || 'operation_failed');
  console.error(scope, { code: /^[A-Za-z0-9_]{1,40}$/.test(code) ? code : 'operation_failed',
    status: Number.isInteger(candidate?.status) ? candidate!.status : undefined });
}
