# Disabled Vercel functions

These endpoints were moved out of `api/` to keep the project within the Vercel Hobby limit of 12 Serverless Functions.

Disabled for now:
- `feed.ts`
- `push.ts`
- `public-client-signup.ts`
- `public-guest-accept-quote.ts`
- `public-guest-decline-quote.ts`
- `public-guest-push-subscribe.ts`
- `public-guest-quote.ts`
- `public-guest-quotes.ts`
- `public-guest-reference-upload.ts`
- `public-guest-start.ts`

Reason: these belong to the inherited scheduling/guest/push notification surface and are not required for the current Vel Curriculo deploy path.
