import type {ResumeData} from '../types';
import {normalizePaymentProduct,type CheckoutProduct} from '../shared/paymentProduct';
import {paymentRequestKey} from './paymentRequestKey';

/** Both editors send the same canonical intent and retain its key before the request. */
export function buildCheckoutPayload(resume:ResumeData,product:'pdf'|CheckoutProduct,coupon:string|null){
 const canonicalProduct=normalizePaymentProduct(product);
 if(!canonicalProduct)throw new Error('Produto inválido.');
 const couponCode=coupon?.trim().toUpperCase()||null;
 const {name,email}=resume.personalInfo;
 return {requestKey:paymentRequestKey(resume,canonicalProduct,couponCode),coupon:couponCode,email,
  firstName:name.split(' ')[0],lastName:name.split(' ').slice(1).join(' '),resume,product:canonicalProduct};
}
