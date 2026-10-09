import {isPublicPortalSetting} from './publicPortalSettings.js';

/** Preview messages are transient display state, accepted only from the same-origin parent. */
export function readCustomizerPreview(
  event: {origin: string; source: unknown; data: unknown},
  origin: string,
  parent: unknown,
  type: 'store-customizer-preview' | 'field-customizer-preview' = 'store-customizer-preview',
): Record<string,string> | null {
  if (!parent || event.origin!==origin || event.source!==parent || !event.data || typeof event.data!=='object'
    || !('type' in event.data) || event.data.type!==type || !('draft' in event.data)) return null;
  const draft=event.data.draft;
  if (!draft || typeof draft!=='object' || Array.isArray(draft)) return null;
  const entries=Object.entries(draft);
  if (entries.length>500) return null;
  let size=0;
  for (const [key,value] of entries) {
    if (key.length>120 || !key || ['__proto__','constructor','prototype'].includes(key)
      || (type==='store-customizer-preview' && !isPublicPortalSetting(key))
      || typeof value!=='string' || value.length>20_000) return null;
    size+=key.length+value.length;
    if(size>1_000_000)return null;
  }
  return Object.fromEntries(entries) as Record<string,string>;
}
