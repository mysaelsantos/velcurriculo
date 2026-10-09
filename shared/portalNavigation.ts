export const PORTAL_TABS = [
  {key:'agendar',label:'Currículos'}, {key:'historico',label:'Site'},
  {key:'feed',label:'Vagas'}, {key:'planos',label:'Avisos'}, {key:'perfil',label:'Perfil'},
] as const;
export type PortalTab = typeof PORTAL_TABS[number]['key'];
const legacyLabels=new Set(['agendar','agendamentos','histórico','historico','feed','planos','projetos']);
export function portalTabLabel(key:PortalTab,value?:string) {
  const fallback=PORTAL_TABS.find(tab=>tab.key===key)!.label;
  return value?.trim()&&!legacyLabels.has(value.trim().toLowerCase())?value.trim():fallback;
}
export function portalTabOrder(value:string) {
  try {
    const parsed:unknown=JSON.parse(value);
    if(Array.isArray(parsed))return [...new Set([...parsed.filter(key=>PORTAL_TABS.some(tab=>tab.key===key)),...PORTAL_TABS.map(tab=>tab.key)])] as PortalTab[];
  }catch { /* Invalid preference uses the supported navigation. */ }
  return PORTAL_TABS.map(tab=>tab.key);
}
