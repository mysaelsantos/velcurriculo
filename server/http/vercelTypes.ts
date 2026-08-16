import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from 'http';

export type VercelRequest = IncomingMessage & {
  body?: any;
  query: Record<string, string | string[] | undefined>;
  method?: string;
  headers: IncomingHttpHeaders;
};

export type VercelResponse = ServerResponse & {
  status(code: number): VercelResponse;
  json(body: unknown): void;
  send(body: unknown): void;
};
