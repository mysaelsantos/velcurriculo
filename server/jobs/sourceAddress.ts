/** Optional address details belong to the particular posting, never its HQ. */
export function sourceAddressDetails(address:{streetAddress?:unknown;postalCode?:unknown}){
 const street=typeof address.streetAddress==='string'?address.streetAddress.replace(/\s+/g,' ').trim():'';
 const input=typeof address.postalCode==='string'?address.postalCode.trim():'',zip=/^\d{5}-?\d{3}$/.test(input)?input.replace('-',''):'';
 return {...(street&&street.length<=250&&!/[<>]/.test(street)?{streetAddress:street}:{}),...(zip.length===8?{postalCode:zip.slice(0,5)+'-'+zip.slice(5)}:{})};
}
