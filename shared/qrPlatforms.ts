/**
 * Catalogo de plataformas para os QR Codes extras do curriculo (GitHub, Instagram, Behance...).
 *
 * Puro e sem DOM: a UI da Vel, o motor Canva (cliente) e o pdfmake (servidor) leem daqui. Os
 * desenhos das logos (`QR_GLYPHS`) vem do simple-icons 16.34.0 (CC0), copiados por
 * `scripts/gen-qr-logos.ts` — o pacote inteiro tem 16 MB e nao entra no projeto. CC0 vale para o
 * arquivo; as marcas seguem registradas, e aqui o uso e so referencial (a logo identifica o link).
 *
 * `id` e tambem o nome do PNG usado no cartao do QR: `public/qr/<id>.png`.
 */

export type QrPlatformCategory = 'Redes sociais' | 'Profissional' | 'Criativo' | 'Desenvolvimento' | 'Outros';

export interface QrPlatform {
  id: string;
  name: string;
  /** Outros nomes que a pessoa digita na busca ("insta", "twitter", "zap"...). Sem acento, minusculo. */
  aliases: string[];
  category: QrPlatformCategory;
  /** Slug no simple-icons; `null` = desenho proprio (o globo de "Outro link / site"). */
  slug: string | null;
  /** Cor da marca (fundo do selo). */
  hex: string;
  /** Cor do desenho sobre o selo: branco, ou escuro quando a marca e clara. */
  fg: '#ffffff' | '#111827';
  /**
   * `handle`: a pessoa digita o usuario e a URL curta e montada (`base` + usuario).
   * `url`: so faz sentido o link completo (arquivo do Drive, pagina do Notion, convite...).
   */
  kind: 'handle' | 'url';
  base?: string;
  placeholder: string;
}

/**
 * Desenho proprio de "Outro link / site" (um globo, em traco, na grade 24x24 do simple-icons).
 * O mesmo markup vai para o PNG do selo (scripts/gen-qr-logos.ts) e para a logo da interface.
 */
export const QR_SITE_GLOBE_MARKUP = '<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>';

/** Ordem do catalogo = ordem da grade quando a busca esta vazia. */
export const QR_PLATFORMS: QrPlatform[] = [
  // Redes sociais
  { id: 'instagram', name: 'Instagram', aliases: ['insta', 'ig'], category: 'Redes sociais', slug: 'instagram', hex: '#FF0069', fg: '#ffffff', kind: 'handle', base: 'https://instagram.com/', placeholder: '@seu.usuario' },
  { id: 'facebook', name: 'Facebook', aliases: ['fb', 'face'], category: 'Redes sociais', slug: 'facebook', hex: '#0866FF', fg: '#ffffff', kind: 'handle', base: 'https://facebook.com/', placeholder: 'seu.perfil' },
  { id: 'tiktok', name: 'TikTok', aliases: ['tik tok', 'tt'], category: 'Redes sociais', slug: 'tiktok', hex: '#000000', fg: '#ffffff', kind: 'handle', base: 'https://tiktok.com/@', placeholder: '@seuusuario' },
  { id: 'x', name: 'X (Twitter)', aliases: ['twitter', 'tweet'], category: 'Redes sociais', slug: 'x', hex: '#000000', fg: '#ffffff', kind: 'handle', base: 'https://x.com/', placeholder: '@seuusuario' },
  { id: 'threads', name: 'Threads', aliases: [], category: 'Redes sociais', slug: 'threads', hex: '#000000', fg: '#ffffff', kind: 'handle', base: 'https://threads.net/@', placeholder: '@seuusuario' },
  { id: 'telegram', name: 'Telegram', aliases: ['tg'], category: 'Redes sociais', slug: 'telegram', hex: '#26A5E4', fg: '#ffffff', kind: 'handle', base: 'https://t.me/', placeholder: '@seuusuario' },
  { id: 'youtube', name: 'YouTube', aliases: ['yt', 'video', 'canal'], category: 'Redes sociais', slug: 'youtube', hex: '#FF0000', fg: '#ffffff', kind: 'handle', base: 'https://youtube.com/@', placeholder: '@seucanal' },
  // Profissional
  { id: 'linktree', name: 'Linktree', aliases: ['linktr', 'links'], category: 'Profissional', slug: 'linktree', hex: '#43E55E', fg: '#111827', kind: 'handle', base: 'https://linktr.ee/', placeholder: 'seuusuario' },
  { id: 'googledrive', name: 'Google Drive', aliases: ['drive', 'portfolio', 'pdf'], category: 'Profissional', slug: 'googledrive', hex: '#4285F4', fg: '#ffffff', kind: 'url', placeholder: 'Cole o link do arquivo ou da pasta' },
  { id: 'notion', name: 'Notion', aliases: ['portfolio'], category: 'Profissional', slug: 'notion', hex: '#000000', fg: '#ffffff', kind: 'url', placeholder: 'Cole o link da sua página' },
  { id: 'site', name: 'Outro link / site', aliases: ['link', 'outro', 'portfolio', 'blog', 'pagina', 'website', 'url', 'site'], category: 'Profissional', slug: null, hex: '#475569', fg: '#ffffff', kind: 'url', placeholder: 'seusite.com.br' },
  // Criativo
  { id: 'behance', name: 'Behance', aliases: ['be', 'portfolio'], category: 'Criativo', slug: 'behance', hex: '#1769FF', fg: '#ffffff', kind: 'handle', base: 'https://behance.net/', placeholder: 'seuusuario' },
  { id: 'dribbble', name: 'Dribbble', aliases: [], category: 'Criativo', slug: 'dribbble', hex: '#EA4C89', fg: '#ffffff', kind: 'handle', base: 'https://dribbble.com/', placeholder: 'seuusuario' },
  { id: 'figma', name: 'Figma', aliases: ['design'], category: 'Criativo', slug: 'figma', hex: '#F24E1E', fg: '#ffffff', kind: 'handle', base: 'https://figma.com/@', placeholder: '@seuusuario' },
  { id: 'pinterest', name: 'Pinterest', aliases: ['pin'], category: 'Criativo', slug: 'pinterest', hex: '#BD081C', fg: '#ffffff', kind: 'handle', base: 'https://pinterest.com/', placeholder: 'seuusuario' },
  // Desenvolvimento
  { id: 'github', name: 'GitHub', aliases: ['git', 'repositorio', 'codigo'], category: 'Desenvolvimento', slug: 'github', hex: '#181717', fg: '#ffffff', kind: 'handle', base: 'https://github.com/', placeholder: 'seuusuario' },
  { id: 'gitlab', name: 'GitLab', aliases: ['git', 'repositorio'], category: 'Desenvolvimento', slug: 'gitlab', hex: '#FC6D26', fg: '#ffffff', kind: 'handle', base: 'https://gitlab.com/', placeholder: 'seuusuario' },
  { id: 'stackoverflow', name: 'Stack Overflow', aliases: ['stack', 'stackoverflow'], category: 'Desenvolvimento', slug: 'stackoverflow', hex: '#F58025', fg: '#ffffff', kind: 'url', placeholder: 'Cole o link do seu perfil' },
  // Outros
  { id: 'discord', name: 'Discord', aliases: ['servidor', 'comunidade'], category: 'Outros', slug: 'discord', hex: '#5865F2', fg: '#ffffff', kind: 'handle', base: 'https://discord.gg/', placeholder: 'código do convite' },
  { id: 'twitch', name: 'Twitch', aliases: ['live', 'stream'], category: 'Outros', slug: 'twitch', hex: '#9146FF', fg: '#ffffff', kind: 'handle', base: 'https://twitch.tv/', placeholder: 'seucanal' },
  { id: 'spotify', name: 'Spotify', aliases: ['musica', 'podcast'], category: 'Outros', slug: 'spotify', hex: '#1ED760', fg: '#111827', kind: 'url', placeholder: 'Cole o link do Spotify' },
  { id: 'medium', name: 'Medium', aliases: ['artigos', 'blog'], category: 'Outros', slug: 'medium', hex: '#000000', fg: '#ffffff', kind: 'handle', base: 'https://medium.com/@', placeholder: '@seuusuario' },
];

export const QR_PLATFORM_BY_ID: ReadonlyMap<string, QrPlatform> = new Map(QR_PLATFORMS.map(platform => [platform.id, platform]));

export const getQrPlatform = (id: string | undefined): QrPlatform | undefined => (id ? QR_PLATFORM_BY_ID.get(id) : undefined);

/** Caminho do PNG do selo, relativo a `public/` (o pdfmake le o arquivo; o Canva usa `/` + isto). */
export const qrPlatformIconFile = (id: string) => `qr/${id}.png`;

/**
 * QRs no curriculo, somando WhatsApp, LinkedIn e os extras. Cada QR custa 87 px de largura do
 * cartao (padding 10 + QR 72 + gap 15), e o cartao empurra o texto da pagina 1: com 4 sobram
 * 343 px de coluna; com 5, 256; com 6, 169 e o texto passa a invadir o cartao.
 */
export const MAX_QR_TOTAL = 4;

/**
 * Maior URL que ainda gera um QR legivel no tamanho do cartao (72 px = 19 mm): medido, 84
 * caracteres ficam em 37 modulos (0,515 mm cada); com 85 sao 41 modulos (0,464 mm), abaixo do
 * piso de 0,5 mm por modulo que a camera de celular le (`scripts/qr-density-audit.ts`).
 */
export const QR_LINK_MAX_URL = 84;

/** Sem acento e minusculo, para comparar o que a pessoa digita com o nome da plataforma. */
export const foldQrText = (value: string) => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Pesquisa por nome ou apelido. Sem texto: o catalogo inteiro, na ordem. Com texto: igual ao
 * nome/apelido, depois comeca com, depois contem — dentro de cada grupo vale a ordem do catalogo.
 */
export function searchQrPlatforms(query: string, list: readonly QrPlatform[] = QR_PLATFORMS): QrPlatform[] {
  const q = foldQrText(query);
  if (!q) return [...list];
  const ranked: Array<{ platform: QrPlatform; rank: number }> = [];
  for (const platform of list) {
    const names = [platform.name, ...platform.aliases].map(foldQrText);
    let rank = Infinity;
    for (const name of names) {
      if (name === q) rank = Math.min(rank, 0);
      else if (name.startsWith(q)) rank = Math.min(rank, 1);
      else if (name.includes(q)) rank = Math.min(rank, 2);
    }
    if (rank !== Infinity) ranked.push({ platform, rank });
  }
  return ranked.sort((a, b) => a.rank - b.rank).map(item => item.platform);
}

export type QrLinkResult = { url: string; error?: undefined } | { url?: undefined; error: string };

/** Parametros de rastreio que so engordam a URL (e o QR) sem mudar a pagina. */
const TRACKING_PARAMS = new Set(['fbclid', 'igshid', 'igsh', 'gclid', 'si', 'usp', 'feature', 'ref', 'ref_src']);

const HANDLE = /^[A-Za-z0-9._-]{1,60}$/;
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/**
 * Normaliza uma URL digitada ou colada: so `http`/`https`, host com ponto, sem `www.`, sem
 * rastreio, sem `#`, sem `/` no fim, e no maximo `QR_LINK_MAX_URL` caracteres. Serve tanto para o
 * que a pessoa cola quanto para reler o que ja esta salvo no curriculo.
 */
export function normalizeQrUrl(input: string): QrLinkResult {
  const raw = String(input || '').replace(/\s+/g, '').trim();
  if (!raw) return { error: 'Cole o link ou digite o usuário' };

  // `javascript:`, `data:`, `file:`... nunca viram QR (nem link clicavel, no site publico).
  const withScheme = HAS_SCHEME.test(raw) && !/^[a-z0-9.-]+:\d+(\/|$)/i.test(raw) ? raw : `https://${raw.replace(/^\/+/, '')}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return { error: 'Esse link não parece válido' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return { error: 'Use um link que comece com http ou https' };
  const host = parsed.hostname.replace(/^www\./i, '');
  if (!host.includes('.') || host.endsWith('.')) return { error: 'Esse link não parece válido' };

  const params: string[] = [];
  parsed.searchParams.forEach((value, key) => {
    if (key.toLowerCase().startsWith('utm_') || TRACKING_PARAMS.has(key.toLowerCase())) return;
    params.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
  });
  const path = parsed.pathname.replace(/\/+$/, '');
  const port = parsed.port ? `:${parsed.port}` : '';
  const url = `${parsed.protocol}//${host}${port}${path}${params.length ? `?${params.join('&')}` : ''}`;
  if (url.length > QR_LINK_MAX_URL) {
    return { error: `Link longo demais para o QR ficar legível (${url.length} de ${QR_LINK_MAX_URL} caracteres). Use o usuário ou um link mais curto` };
  }
  return { url };
}

/**
 * A URL final de um QR extra, a partir do que a pessoa digitou: o usuario (com ou sem `@`), que
 * vira a URL curta da plataforma, ou um link completo colado.
 */
export function buildQrLinkUrl(platformId: string, input: string): QrLinkResult {
  const platform = getQrPlatform(platformId);
  if (!platform) return { error: 'Escolha uma plataforma' };
  const text = String(input || '').replace(/\s+/g, '').trim();
  if (!text) return { error: platform.kind === 'handle' ? 'Digite o seu usuário ou cole o link' : 'Cole o link' };

  // Plataforma de link (Drive, Notion, site...): so existe o link; "seusite.com.br" ganha https://.
  if (platform.kind !== 'handle' || !platform.base) return normalizeQrUrl(text);

  // Plataforma de usuario: ponto faz parte do usuario ("maria.silva"), entao so scheme, barra ou
  // "www." indicam que a pessoa colou um link — senao "maria.silva" viraria o dominio maria.silva.
  if (HAS_SCHEME.test(text) || text.includes('/') || /^www\./i.test(text)) return normalizeQrUrl(text);
  const handle = text.replace(/^@+/, '');
  if (!HANDLE.test(handle)) return { error: 'Use só letras, números, ponto, hífen e sublinhado' };
  return normalizeQrUrl(`${platform.base}${handle}`);
}
