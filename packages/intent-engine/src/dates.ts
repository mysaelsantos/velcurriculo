import { normalize } from './index.js';
const months=['janeiro','fevereiro','marco','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
export function relativeMonth(value:string, requestedAt:number):string|null {
  const text=normalize(value),parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',year:'numeric',month:'numeric'}).formatToParts(new Date(requestedAt));
  const year=Number(parts.find(p=>p.type==='year')!.value),month=Number(parts.find(p=>p.type==='month')!.value)-1;
  let delta:number;
  if(/^(?:este mes|esse mes|mes atual)$/.test(text))delta=0;
  else if(/^(?:mes passado|mes anterior|ultimo mes)$/.test(text))delta=-1;
  else if(/^(?:proximo mes|mes que vem)$/.test(text))delta=1;
  else {const m=text.match(/^(?:ha|faz) (\d{1,3}) (mes|meses|ano|anos)(?: atras)?$/);if(!m)return null;delta=-Number(m[1])*(m[2].startsWith('ano')?12:1);}
  const ordinal=year*12+month+delta,y=Math.floor(ordinal/12),m=((ordinal%12)+12)%12;
  return `${months[m]} ${y}`;
}
export function dateInterval(value:string):[number,number]|null {
  const text=normalize(value);
  if(/^\d{4}$/.test(text)){const y=Number(text);return[y*12,y*12+11];}
  const iso=text.match(/^(\d{4})-(\d{2})$/);if(iso){const m=Number(iso[2]);return m>=1&&m<=12?[Number(iso[1])*12+m-1,Number(iso[1])*12+m-1]:null;}
  const numeric=text.match(/^(\d{1,2})[/-](\d{4})$/);if(numeric){const m=Number(numeric[1]);return m>=1&&m<=12?[Number(numeric[2])*12+m-1,Number(numeric[2])*12+m-1]:null;}
  const named=text.match(/^([a-z]+)\s+(\d{4})$/);if(named){const m=months.findIndex(x=>x===named[1]||x.slice(0,3)===named[1]);if(m>=0)return[Number(named[2])*12+m,Number(named[2])*12+m];}
  return null;
}
export function mostRecentId(items:Array<{id:string;startDate:string}>):string|undefined {
  const intervals=items.map(item=>({item,range:dateInterval(item.startDate)}));
  if(intervals.some(x=>!x.range))return undefined;
  const winners=intervals.filter(x=>intervals.every(y=>y===x||x.range![0]>y.range![1]));
  return winners.length===1?winners[0].item.id:undefined;
}
