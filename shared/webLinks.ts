/** Public hyperlinks accept web URLs only; never script/data schemes or embedded credentials. */
export function safeWebLink(value: unknown): string {
  if (typeof value!=='string' || /[\u0000-\u001f\u007f]/.test(value)) return '';
  const text=value.trim();if(!text)return '';
  try {
    const candidate=/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : text.startsWith('//') ? 'https:'+text : 'https://'+text;
    const url=new URL(candidate);
    return ['http:','https:'].includes(url.protocol)&&!url.username&&!url.password ? url.href : '';
  } catch {return '';}
}

/** Same-site paths for notices, otherwise an ordinary web link. */
export function safeActionLink(value:unknown):string {
  if(typeof value!=='string'||/[\u0000-\u0020\u007f\\]/.test(value))return '';
  if(value.startsWith('/')&&!value.startsWith('//'))return value;
  if(value.startsWith('#/'))return value;
  return safeWebLink(value);
}
