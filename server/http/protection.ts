import { createHash, timingSafeEqual } from 'node:crypto';
import type { VercelRequest } from './vercelTypes.js';
import { bearerToken } from './auth.js';
import { getSupabaseServerClient, hasSupabaseServerConfig } from '../supabase/serverClient.js';

/**
 * Protecao dos endpoints publicos caros (leitura de curriculo gasta Gemini +
 * DeepSeek). Duas pecas, com propositos diferentes:
 *
 *  1. TOKEN DE SERVICO - identifica chamadas legitimas de outro sistema nosso (o
 *     bot do WhatsApp, que le o documento do cliente). Quem apresenta o token
 *     passa SEM limite: o bot nao pode ser barrado por um controle de abuso.
 *
 *  2. LIMITE POR IP - contem o uso do endpoint aberto. Existe para proteger
 *     CUSTO e COTA (um script esgotando a cota deixa cliente de verdade sem
 *     importar), nao para proteger dado.
 *
 * LIMITE 0 desliga sem deploy: `ANALYZE_RATE_LIMIT_PER_HOUR=0`.
 */

/** O token apresentado confere com o configurado? Comparacao em tempo constante. */
export function tokenDeServicoValido(req: VercelRequest): boolean {
  const esperado = String(process.env.SERVICE_TOKEN ?? '').trim();
  // Sem token configurado, NINGUEM e tratado como servico (falha fechada aqui de
  // proposito: e identidade, nao custo).
  if (!esperado) return false;

  const cabecalho = req.headers['x-service-token'];
  const doCabecalho = String(Array.isArray(cabecalho) ? cabecalho[0] : cabecalho ?? '').trim();
  const recebido = doCabecalho || bearerToken(req);
  if (!recebido) return false;

  const a = Buffer.from(recebido);
  const b = Buffer.from(esperado);
  // Comprimentos diferentes ja reprovam; comparar so o que existe evita que o
  // tempo de resposta entregue o tamanho do token.
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * IP de origem, do cabecalho que a Vercel preenche.
 *
 * VALIDADO AO VIVO (05/10/2026): mandando `x-forwarded-for: 198.51.100.77`
 * inventado, a resposta continuou sendo 429 do IP REAL e nenhuma chave nova
 * apareceu no banco - ou seja, a Vercel SOBRESCREVE esse cabecalho e o limite
 * nao e contornavel por ele.
 *
 * ATENCAO: isso vale na Vercel. Em outro host (servidor proprio, proxy sem
 * higienizacao), este cabecalho pode vir do cliente e o limite viraria enfeite -
 * nesse caso, use a variavel de IP confiavel do host.
 */
export function ipDaRequisicao(req: VercelRequest): string {
  const encaminhado = req.headers['x-forwarded-for'];
  const bruto = Array.isArray(encaminhado) ? encaminhado[0] : encaminhado;
  return String(bruto ?? '').split(',')[0].trim();
}

/**
 * Conta a chamada e diz se pode seguir.
 *
 * Falhas no banco ou na verificação negam acesso temporariamente.
 *
 * O contador vive no banco porque a Vercel roda varias instancias: memoria local
 * nao soma entre elas.
 */
export async function dentroDoLimite(ip: string, limitePorHora: number, prefixo = 'analyze'): Promise<boolean> {
  if (!limitePorHora || limitePorHora <= 0) return true; // desligado por configuracao
  if (!ip) return process.env.NODE_ENV !== 'production' && process.env.VERCEL_ENV !== 'production'; // sem IP nao da para contar (testes, chamadas internas)
  if (!hasSupabaseServerConfig()) throw Object.assign(new Error('Serviço temporariamente indisponível.'), {status:503});

  try {
    const { data, error } = await getSupabaseServerClient().rpc('api_rate_limit_check', {
      // Um contador por endpoint: o chat da Vel nao gasta a cota de leitura de curriculo.
      chave_value: `${prefixo}:${createHash('sha256').update(ip).digest('hex')}`,
      limite_por_janela: limitePorHora,
      janela_segundos: 3600,
    });
    if (error) throw Object.assign(new Error('Serviço temporariamente indisponível.'), { status: 503 });
    if (typeof data !== 'boolean') throw Object.assign(new Error('Serviço temporariamente indisponível.'), { status: 503 });
    return data;
  } catch {
    throw Object.assign(new Error('Serviço temporariamente indisponível.'), { status: 503 });
  }
}
