import type {JobBaseSalary,JobPost} from '../../types.js';

const units=new Set(['HOUR','DAY','WEEK','MONTH','YEAR']);
const amount=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=1_000_000_000;
export function normalizeBaseSalary(input:unknown):JobBaseSalary|undefined{
 if(!input||typeof input!=='object'||Array.isArray(input))return;
 const raw=input as Record<string,unknown>;
 if(typeof raw.currency!=='string'||!/^[A-Z]{3}$/.test(raw.currency)||!units.has(String(raw.unitText)))return;
 for(const name of ['value','minValue','maxValue'])if(raw[name]!==undefined&&!amount(raw[name]))return;
 if(raw.value!==undefined&&(raw.minValue!==undefined||raw.maxValue!==undefined))return;
 if(raw.value===undefined&&raw.minValue===undefined&&raw.maxValue===undefined)return;
 if(amount(raw.minValue)&&amount(raw.maxValue)&&raw.minValue>raw.maxValue)return;
 return {currency:raw.currency,unitText:raw.unitText as JobBaseSalary['unitText'],...(amount(raw.value)?{value:raw.value}:{}),...(amount(raw.minValue)?{minValue:raw.minValue}:{}),...(amount(raw.maxValue)?{maxValue:raw.maxValue}:{})};
}
/** Accept only the employer's actual monetary schema, never estimatedSalary. */
export function salaryFromJsonLd(input:any){
 if(input?.['@type']!=='MonetaryAmount'||input.value?.['@type']!=='QuantitativeValue')return;
 return normalizeBaseSalary({currency:input.currency,...input.value});
}
const periods:Record<string,JobBaseSalary['unitText']>={hour:'HOUR',hourly:'HOUR','per-hour':'HOUR',day:'DAY',daily:'DAY','per-day':'DAY',week:'WEEK',weekly:'WEEK','per-week':'WEEK',month:'MONTH',monthly:'MONTH','per-month':'MONTH',year:'YEAR',yearly:'YEAR',annually:'YEAR',annual:'YEAR','per-year':'YEAR'};
export function salaryFromBounds(currency:unknown,period:unknown,min:unknown,max:unknown){
 const unit=typeof period==='string'?periods[period.trim().toLowerCase()]:undefined;if(!unit)return;
 if(min===null)min=undefined;if(max===null)max=undefined;
 return normalizeBaseSalary({currency,unitText:unit,...(min!==undefined?{minValue:min}:{}),...(max!==undefined?{maxValue:max}:{})});
}
export function salaryLabel(input:unknown){
 const salary=normalizeBaseSalary(input);if(!salary)return undefined;
 const n=(value:number)=>new Intl.NumberFormat('pt-BR',{maximumFractionDigits:2}).format(value),period:Record<string,string>={HOUR:'hora',DAY:'dia',WEEK:'semana',MONTH:'mês',YEAR:'ano'};
 const value=salary.value!==undefined?n(salary.value):salary.minValue!==undefined&&salary.maxValue!==undefined?(salary.minValue===salary.maxValue?n(salary.minValue):n(salary.minValue)+' – '+n(salary.maxValue)):salary.minValue!==undefined?'a partir de '+n(salary.minValue):'até '+n(salary.maxValue!);
 return `${salary.currency} ${value} / ${period[salary.unitText]}`;
}
export function baseSalarySchema(input:unknown){const salary=normalizeBaseSalary(input);if(!salary)return;const {currency,...value}=salary;return {'@type':'MonetaryAmount',currency,value:{'@type':'QuantitativeValue',...value}};}
const normal=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
/** CLT and PJ describe contract law, not working hours; CLT alone is unknown. */
export function confirmedEmploymentType(input:unknown){
 const values=Array.isArray(input)?input:[input],map:Record<string,string>={fulltime:'FULL_TIME','full time':'FULL_TIME','tempo integral':'FULL_TIME',integral:'FULL_TIME',parttime:'PART_TIME','part time':'PART_TIME','meio periodo':'PART_TIME',parcial:'PART_TIME',contractor:'CONTRACTOR',contract:'CONTRACTOR',pj:'CONTRACTOR','pessoa juridica':'CONTRACTOR',autonomo:'CONTRACTOR',temporary:'TEMPORARY',temporario:'TEMPORARY',intern:'INTERN',internship:'INTERN',estagio:'INTERN',volunteer:'VOLUNTEER',voluntario:'VOLUNTEER','per diem':'PER_DIEM',diaria:'PER_DIEM',other:'OTHER'};
 return values.flatMap(v=>typeof v==='string'&&map[normal(v)]?[map[normal(v)]]:[])[0];
}
/** Each item is a recommendation pending source data, not an eligibility error. */
export function optionalMetadataIssues(job:JobPost){
 const fields:string[]=[];
 if(!normalizeBaseSalary(job.baseSalary))fields.push('baseSalary');if(!confirmedEmploymentType(job.employmentType))fields.push('employmentType');
 if(job.workMode!=='Remoto'){if(!job.locationDetails?.streetAddress)fields.push('streetAddress');if(!job.locationDetails?.postalCode)fields.push('postalCode');}
 if(!job.validThrough)fields.push('validThrough');return fields;
}
