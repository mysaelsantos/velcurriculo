export type CheckoutProduct='pdf_only'|'pdf_plus_site';

/** The browser historically called the PDF product `pdf`; stored entitlements use `pdf_only`. */
export function normalizePaymentProduct(value:unknown):CheckoutProduct|null {
 if(value===undefined||value==='pdf'||value==='pdf_only')return 'pdf_only';
 return value==='pdf_plus_site'?'pdf_plus_site':null;
}
