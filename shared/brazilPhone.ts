// National area codes; a local number never supplies its own missing DDD.
const DDDS=new Set('11 12 13 14 15 16 17 18 19 21 22 24 27 28 31 32 33 34 35 37 38 41 42 43 44 45 46 47 48 49 51 53 54 55 61 62 63 64 65 66 67 68 69 71 73 74 75 77 79 81 82 83 84 85 86 87 88 89 91 92 93 94 95 96 97 98 99'.split(' '));
export function brazilPhone(value:string){
  const text=value.trim();
  if(!/^\+?[\d\s().-]+$/.test(text))return null;
  let digits=text.replace(/\D/g,'');
  const international=/^\+/.test(text)||digits.length>11;
  if(/^55\d{10,11}$/.test(digits))digits=digits.slice(2);
  else if(international)return null;
  if(!/^\d{10,11}$/.test(digits)||!DDDS.has(digits.slice(0,2)))return null;
  const local=digits.slice(2);
  // Eight-digit 7-prefix numbers can be specialized radio service. Do not
  // guess for those, fixed lines, invalid lengths, or foreign country codes.
  const addedNinth=local.length===8&&/^[89]/.test(local);
  const national=addedNinth?digits.slice(0,2)+'9'+local:digits;
  return {national,international:'55'+national,addedNinth,explicitCountry:international};
}
/** Final presentation, not an input mask: never changes a partially typed value. */
export function displayPhone(value:string):string {
  const parsed=brazilPhone(value);if(!parsed)return value;
  const d=parsed.national,ddd=d.slice(0,2),local=d.slice(2);
  // Eleven digits must be a recognizable cellular format before regrouping.
  if(local.length===9&&!local.startsWith('9'))return value;
  const number=local.length===9?`${local[0]} ${local.slice(1,5)}-${local.slice(5)}`:`${local.slice(0,4)}-${local.slice(4)}`;
  return `${parsed.explicitCountry?'+55 ':''}${ddd} ${number}`;
}
