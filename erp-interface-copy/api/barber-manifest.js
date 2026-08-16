export const config = {
  runtime: 'edge',
};

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || '';
const ICON_BASE = `${SUPABASE_URL}/storage/v1/object/public/avatars/public`;
const LOCAL_ICON = '/template-icon.svg';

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
    name: 'App do Profissional',
    short_name: 'Profissional',
    start_url: '/#/profissional',
    scope: '/',
    display: 'standalone',
    background_color: '#0a0a0a',
    theme_color: '#00BF62',
    orientation: 'portrait-primary',
    icons: defaultIcons(),
    categories: ['business', 'productivity'],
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

    const keys = [
      'barber_app.pwa.name',
      'barber_app.pwa.short_name',
      'barber_app.pwa.theme_color',
      'barber_app.pwa.background_color',
      'barber_app.pwa.icon',
      'barber_app.branding.logo',
    ].join(',');

    const response = await fetch(
      `${SUPABASE_URL}/rest/v1/store_settings?key=in.(${keys})&select=key,value`,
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

    const icon = settings['barber_app.pwa.icon']
      || settings['barber_app.branding.logo']
      || `${ICON_BASE}/company_logo_1770648773851`;

    return jsonManifest({
      name: settings['barber_app.pwa.name'] || 'App do Profissional',
      short_name: settings['barber_app.pwa.short_name'] || 'Profissional',
      description: 'Agenda, caixa e operacao diaria do profissional',
      start_url: '/#/profissional',
      scope: '/',
      display: 'standalone',
      background_color: settings['barber_app.pwa.background_color'] || '#0a0a0a',
      theme_color: settings['barber_app.pwa.theme_color'] || '#00BF62',
      orientation: 'portrait-primary',
      icons: icon
        ? [
            { src: icon, sizes: '512x512', type: 'image/png' },
            { src: icon, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ]
        : defaultIcons(),
      categories: ['business', 'productivity'],
    });
  } catch {
    return jsonManifest(fallbackManifest());
  }
}
