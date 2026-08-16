export const config = {
  runtime: 'edge',
};

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || '';
const ICON_BASE = `${SUPABASE_URL}/storage/v1/object/public/avatars/public`;
const LOCAL_ICON = '/template-icon.svg';
const DEFAULT_APP_NAME = process.env.APP_DISPLAY_NAME || process.env.VITE_APP_DISPLAY_NAME || 'Artefact Ink';
const DEFAULT_SHORT_NAME = process.env.APP_SHORT_NAME || process.env.VITE_APP_SHORT_NAME || DEFAULT_APP_NAME;
const DEFAULT_DESCRIPTION = 'Estúdio de tattoo, consulta, agendamento e atendimento.';

function defaultIcons() {
  if (!SUPABASE_URL) {
    return [
      { src: LOCAL_ICON, sizes: '192x192', type: 'image/svg+xml', purpose: 'any' },
      { src: LOCAL_ICON, sizes: '512x512', type: 'image/svg+xml', purpose: 'maskable' },
    ];
  }

  return [
    { src: `${ICON_BASE}/pwa_icon_192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: `${ICON_BASE}/pwa_icon_512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: `${ICON_BASE}/pwa_icon_maskable_192.png`, sizes: '192x192', type: 'image/png', purpose: 'maskable' },
    { src: `${ICON_BASE}/pwa_icon_maskable_512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ];
}

function fallbackManifest() {
  return {
    name: DEFAULT_APP_NAME,
    short_name: DEFAULT_SHORT_NAME,
    description: DEFAULT_DESCRIPTION,
    start_url: '/#/site',
    scope: '/',
    display: 'standalone',
    background_color: '#0f172a',
    theme_color: '#10b981',
    orientation: 'portrait-primary',
    icons: defaultIcons(),
  };
}

function jsonManifest(payload) {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: {
      'Content-Type': 'application/manifest+json; charset=utf-8',
      'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
    },
  });
}

export default async function handler() {
  try {
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return jsonManifest(fallbackManifest());

    const response = await fetch(
      `${SUPABASE_URL}/rest/v1/store_settings?key=in.(pwa_store_name,pwa_store_short_name,pwa_store_description,pwa_store_theme_color,pwa_store_bg_color,pwa_store_icon,pwa_store_display,pwa_store_orientation,pwa_store_categories,pwa_store_start_url,store_name,seo.description)&select=key,value`,
      {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          ...(SUPABASE_ANON_KEY.startsWith('eyJ') ? { Authorization: `Bearer ${SUPABASE_ANON_KEY}` } : {}),
        },
      }
    );

    if (!response.ok) return jsonManifest(fallbackManifest());

    const data = await response.json();
    const settings = {};
    for (const item of Array.isArray(data) ? data : []) {
      if (item.value) settings[item.key] = item.value;
    }

    return jsonManifest({
      name: settings.pwa_store_name || settings.store_name || DEFAULT_APP_NAME,
      short_name: settings.pwa_store_short_name || settings.store_name || DEFAULT_SHORT_NAME,
      description: settings.pwa_store_description || settings['seo.description'] || DEFAULT_DESCRIPTION,
      start_url: settings.pwa_store_start_url || '/#/site',
      scope: '/',
      display: settings.pwa_store_display || 'standalone',
      background_color: settings.pwa_store_bg_color || '#0f172a',
      theme_color: settings.pwa_store_theme_color || '#10b981',
      orientation: settings.pwa_store_orientation || 'portrait-primary',
      icons: settings.pwa_store_icon
        ? [
            { src: settings.pwa_store_icon, sizes: '512x512', type: 'image/png' },
            { src: settings.pwa_store_icon, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ]
        : defaultIcons(),
      categories: (settings.pwa_store_categories || 'business,productivity').split(',').map((item) => item.trim()).filter(Boolean),
    });
  } catch {
    return jsonManifest(fallbackManifest());
  }
}
