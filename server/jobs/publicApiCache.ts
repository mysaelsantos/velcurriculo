import type {IncomingHttpHeaders} from 'node:http';
import type {PublicJob} from './registry.js';

const NO_STORE='no-store';
const MAX_SECONDS=60;

// Only successful, anonymous, non-personalized public job reads opt in.
// Keep browser freshness at zero and never use stale-while-revalidate on jobs.
export function publicJobApiCache(
  headers:IncomingHttpHeaders,
  entries:readonly PublicJob[],
  snapshotAt=new Date(),
  responseAt=snapshotAt,
):string{
  if(headers.authorization||headers.cookie||headers.range)return NO_STORE;
  const snapshotTime=snapshotAt.getTime(),time=responseAt.getTime();
  let seconds=MAX_SECONDS;
  for(const entry of entries){
    const confirmation=Date.parse(entry.lastSeenAt);
    if(Number.isFinite(confirmation)&&confirmation>snapshotTime)
      seconds=Math.min(seconds,Math.floor((confirmation-time)/1000)-1);
    if(entry.state!=='open')continue;
    for(const boundary of [confirmation+48*3600000,Date.parse(entry.job.validThrough||'')])
      if(Number.isFinite(boundary))seconds=Math.min(seconds,Math.floor((boundary-time)/1000)-1);
  }
  return seconds>0?`public, max-age=0, s-maxage=${seconds}, must-revalidate`:NO_STORE;
}
