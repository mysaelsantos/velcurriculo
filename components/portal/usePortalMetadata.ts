import {useEffect} from 'react';
import {safeActionLink,safeWebLink} from '../../shared/webLinks';

export function usePortalMetadata(settings:Record<string,string>) {
  const bodyFont=settings['theme.font_family']||'Inter',headingFont=settings['theme.heading_font']||'Inter';
  useEffect(()=>{
    const supportedFonts=['Inter','Poppins','Roboto','Montserrat','Playfair Display','Oswald','Bebas Neue'];
    const fonts=[...new Set([bodyFont,headingFont])].filter(font=>supportedFonts.includes(font)&&font!=='Inter');
    if(!fonts.length)return;
    const link=document.createElement('link');link.rel='stylesheet';link.href='https://fonts.googleapis.com/css2?'+fonts.map(font=>'family='+encodeURIComponent(font)+':wght@400;500;600;700').join('&')+'&display=swap';document.head.append(link);
    return()=>link.remove();
  },[bodyFont,headingFont]);
  useEffect(()=>{
    const g=(key:string,fallback='')=>settings[key]??fallback;
    const cleanup:Array<()=>void>=[];
    const title=document.title;document.title=g('seo.title','Vel Currículo | Painel profissional');cleanup.push(()=>{document.title=title;});
    function head(tag:'meta'|'link',key:string,value:string,content:string) {
      const existing=document.head.querySelector(`${tag}[${key}="${value}"]`),node=existing||document.createElement(tag);
      const attribute=tag==='meta'?'content':'href',old=node.getAttribute(attribute);
      node.setAttribute(key,value);node.setAttribute(attribute,content);if(!existing)document.head.append(node);
      cleanup.push(()=>{if(!existing)node.remove();else if(old===null)node.removeAttribute(attribute);else node.setAttribute(attribute,old);});
    }
    for(const name of ['description','keywords','robots'])head('meta','name',name,g('seo.'+name,name==='robots'?'index,follow':''));
    for(const name of ['title','description'])head('meta','property','og:'+name,g('seo.og_'+name,g('seo.'+name)));
    const image=safeWebLink(g('seo.og_image'));if(image)head('meta','property','og:image',image);
    const canonical=safeWebLink(g('seo.canonical_url'));if(canonical)head('link','rel','canonical',canonical);
    const favicon=safeActionLink(g('seo.favicon'));if(favicon)head('link','rel','icon',favicon);
    const validColor=(key:string,fallback:string)=>CSS.supports('color',g(key))?g(key):fallback;
    const theme=validColor('pwa_store_theme_color',validColor('theme.primary_color','#00bf62'));head('meta','name','theme-color',theme);
    const icon=safeActionLink(g('pwa_store_icon')),start=safeActionLink(g('pwa_store_start_url','/#/portal'));
    const startUrl=start&&new URL(start,location.origin).origin===location.origin?new URL(start,location.origin).href:location.origin+'/#/portal';
    const manifest={name:g('pwa_store_name','Vel Currículo'),short_name:g('pwa_store_short_name','Vel'),description:g('pwa_store_description'),start_url:startUrl,scope:'/',
      display:['standalone','fullscreen','minimal-ui','browser'].includes(g('pwa_store_display'))?g('pwa_store_display'):'standalone',orientation:g('pwa_store_orientation','portrait-primary'),
      categories:g('pwa_store_categories','business,productivity').split(',').map(item=>item.trim()).filter(Boolean),theme_color:theme,background_color:validColor('pwa_store_bg_color','#111111'),
      icons:icon?[{src:new URL(icon,location.origin).href,sizes:'512x512',purpose:'any maskable'}]:[]};
    const url=URL.createObjectURL(new Blob([JSON.stringify(manifest)],{type:'application/manifest+json'}));head('link','rel','manifest',url);cleanup.push(()=>URL.revokeObjectURL(url));
    return()=>{cleanup.reverse().forEach(restore=>restore());};
  },[settings]);
}
