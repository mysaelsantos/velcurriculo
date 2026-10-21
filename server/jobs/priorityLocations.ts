import type {JobPost} from '../../types.js';
export const placeKey=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
/** Explicit operational priorities, bounded and independent from visitor-triggered writes. */
export function priorityLocations(){
 const configured=(process.env.JOB_PRIORITY_LOCATIONS||'Nova Serrana|MG').split(';').slice(0,20);
 return configured.flatMap(value=>{const [city,region]=value.split('|').map(v=>v.trim());return city?.length>1&&city.length<100&&/^[A-Z]{2}$/.test(region||'')?[{city,region}]:[];});
}
export function priorityJob(job:JobPost){
 const location=job.locationDetails;
 return priorityLocations().some(p=>location?placeKey(location.addressLocality)===placeKey(p.city)&&location.addressRegion===p.region:placeKey(job.location||'')===placeKey(p.city+' '+p.region));
}
