/**
 * api/focusnfe-webhook.js — Receptor de Callbacks da Focus NFe
 *
 * A Focus NFe chama este endpoint quando o status de uma NFS-e muda:
 * - processando_autorizacao → autorizado / erro_autorizacao / cancelado
 *
 * CRÍTICO: Sempre retornar HTTP 200.
 * A Focus NFe para de enviar webhooks após 15 falhas consecutivas (non-200).
 *
 * Configurar na Focus NFe:
 *   URL: https://<sua-app-url>/api/focusnfe-webhook
 *   Eventos: autorizado, erro_autorizacao, cancelado
 */

import { createClient } from '@supabase/supabase-js';

const DEFAULT_APP_NAME = process.env.APP_DISPLAY_NAME || 'Artefact Ink';
const FROM_EMAIL = process.env.FISCAL_EMAIL_FROM || 'noreply@vinnx.com';
const FROM_NAME = process.env.FISCAL_EMAIL_FROM_NAME || DEFAULT_APP_NAME;

function getSupabaseAdmin() {
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Supabase admin credentials missing');
  return createClient(url, key);
}

// Mapa de status Focus NFe → status interno
const STATUS_MAP = {
  autorizado:                'authorized',
  processando_autorizacao:   'processing',
  erro_autorizacao:          'rejected',
  cancelado:                 'cancelled',
  cancelado_dentro_prazo:    'cancelled',
  cancelado_fora_prazo:      'cancelled',
};

// Baixa XML da Focus NFe e salva no Supabase Storage (bucket privado)
async function storeXml(supabase, xmlPath, ref) {
  if (!xmlPath) return null;
  try {
    const res = await fetch(xmlPath);
    if (!res.ok) return null;
    const xml = await res.text();
    const path = `xmls/${ref}.xml`;
    await supabase.storage
      .from('fiscal-xmls')
      .upload(path, Buffer.from(xml, 'utf-8'), {
        contentType: 'application/xml',
        upsert: true,
      });
    // URL assinada (1 ano) — bucket privado
    const { data } = await supabase.storage
      .from('fiscal-xmls')
      .createSignedUrl(path, 31536000);
    return data?.signedUrl || path;
  } catch (e) {
    console.warn('[focusnfe-webhook] XML store failed (non-fatal):', e.message);
    return null;
  }
}

function buildFiscalEmailBody(name, danfeUrl, amount) {
  const amountFormatted = amount
    ? `R$ ${Number(amount).toFixed(2).replace('.', ',')}`
    : '';
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="UTF-8"><title>Nota Fiscal</title></head>
<body style="font-family:Arial,sans-serif;color:#333;max-width:560px;margin:0 auto;padding:24px">
  <h2 style="color:#1a1a1a">Sua Nota Fiscal está disponível</h2>
  <p>Olá${name ? `, <strong>${name}</strong>` : ''}!</p>
  <p>Seu atendimento${amountFormatted ? ` no valor de <strong>${amountFormatted}</strong>` : ''} foi registrado e a Nota Fiscal foi emitida com sucesso.</p>
  <p style="margin:24px 0">
    <a href="${danfeUrl}"
       style="background:#1a1a1a;color:#fff;padding:12px 24px;text-decoration:none;border-radius:6px;display:inline-block">
      Visualizar Nota Fiscal (DANFE)
    </a>
  </p>
  <p style="font-size:12px;color:#666">
    Este é um email automático. Em caso de dúvidas, entre em contato diretamente com o estabelecimento.
  </p>
</body>
</html>`;
}

async function sendFiscalEmail({ to, name, danfeUrl, amount, unitName }) {
  const resendKey = process.env.RESEND_API_KEY;
  const sendgridKey = process.env.SENDGRID_API_KEY;

  if (!resendKey && !sendgridKey) {
    console.warn('[focusnfe-webhook] Nenhum provedor de email configurado (RESEND_API_KEY ou SENDGRID_API_KEY).');
    return { status: 'skipped', reason: 'no_provider' };
  }

  const fromName = unitName || FROM_NAME;
  const html = buildFiscalEmailBody(name, danfeUrl, amount);

  if (resendKey) {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${resendKey}`,
      },
      body: JSON.stringify({
        from: `${fromName} <${FROM_EMAIL}>`,
        to: [to],
        subject: 'Sua Nota Fiscal está disponível',
        html,
      }),
    });
    if (!response.ok) throw new Error(`Resend error ${response.status}: ${await response.text()}`);
    return response.json();
  }

  const response = await fetch('https://api.sendgrid.com/v3/mail/send', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${sendgridKey}`,
    },
    body: JSON.stringify({
      personalizations: [{ to: [{ email: to, name }] }],
      from: { email: FROM_EMAIL, name: fromName },
      subject: 'Sua Nota Fiscal está disponível',
      content: [{ type: 'text/html', value: html }],
    }),
  });
  if (!response.ok) throw new Error(`SendGrid error ${response.status}: ${await response.text()}`);
  return { status: 'sent' };
}

export default async function handler(req, res) {
  // Focus NFe envia GET para verificar disponibilidade do endpoint
  if (req.method === 'GET') {
    return res.status(200).json({ status: 'ok', service: 'erp-fiscal-webhook' });
  }

  if (req.method !== 'POST') {
    return res.status(200).json({ status: 'ignored' }); // Sempre 200
  }

  // Verificar token secreto (configurado no painel Focus NFe como header customizado)
  const webhookSecret = process.env.FOCUSNFE_WEBHOOK_SECRET;
  if (webhookSecret && req.headers['x-focusnfe-secret'] !== webhookSecret) {
    console.warn('[focusnfe-webhook] Unauthorized: invalid or missing X-FocusNFe-Secret');
    return res.status(200).json({ status: 'unauthorized' }); // Sempre 200
  }

  let supabase;
  try {
    supabase = getSupabaseAdmin();
  } catch (e) {
    console.error('[focusnfe-webhook] Admin init failed:', e.message);
    return res.status(200).json({ status: 'config_error' }); // Sempre 200
  }

  try {
    const body = req.body || {};
    const {
      ref,
      status,
      chave_nfe,
      numero,
      caminho_xml_nota_fiscal,
      caminho_danfe,
      mensagem_sefaz,
    } = body;

    console.log(`[focusnfe-webhook] Received: ref=${ref}, status=${status}`);

    if (!ref || !status) {
      console.warn('[focusnfe-webhook] Missing ref or status');
      return res.status(200).json({ status: 'missing_fields' });
    }

    // Buscar invoice pelo focusNfeRef (inclui events para append)
    const { data: invoice, error: fetchErr } = await supabase
      .from('invoices')
      .select('id, status, events, docType, unitId')
      .eq('focusNfeRef', ref)
      .limit(1)
      .single();

    if (fetchErr || !invoice) {
      console.warn(`[focusnfe-webhook] Invoice not found for ref: ${ref}`);
      return res.status(200).json({ status: 'ref_not_found' }); // Sempre 200
    }

    // Idempotência: já está no status final?
    if (['authorized', 'cancelled'].includes(invoice.status) && STATUS_MAP[status] === invoice.status) {
      console.log(`[focusnfe-webhook] Already in final status ${invoice.status}, skipping`);
      return res.status(200).json({ status: 'already_processed' });
    }

    const newStatus = STATUS_MAP[status] || 'processing';
    const now = new Date().toISOString();

    // Montar updates
    const updates = {
      status: newStatus,
      updatedAt: now,
    };

    // Autorizado
    if (newStatus === 'authorized') {
      updates.focusNfeChave = chave_nfe || null;
      updates.protocolNumber = numero || chave_nfe || null;
      updates.authorizationDate = now;
      if (caminho_danfe) {
        updates.danfeUrl = caminho_danfe;
        updates.pdfUrl = caminho_danfe;
      }
      // XML → Supabase Storage
      const xmlStoredUrl = await storeXml(supabase, caminho_xml_nota_fiscal, ref);
      if (xmlStoredUrl) updates.xmlUrl = xmlStoredUrl;
    }

    // Rejeitado
    if (newStatus === 'rejected') {
      updates.rejectionReason = mensagem_sefaz || 'Erro na autorização pela SEFAZ';
    }

    // Cancelado
    if (newStatus === 'cancelled') {
      updates.cancellationReason = mensagem_sefaz || 'Cancelada via Focus NFe';
    }

    // Adicionar evento ao histórico (usa events da query acima, sem query extra)
    let events = [];
    try {
      events = JSON.parse(invoice.events || '[]');
    } catch { events = []; }

    const eventDescriptions = {
      authorized: `NFS-e autorizada pela SEFAZ. Chave: ${chave_nfe || 'N/A'}`,
      rejected:   `Rejeição SEFAZ: ${mensagem_sefaz || 'Erro desconhecido'}`,
      cancelled:  `Cancelada: ${mensagem_sefaz || 'Cancelamento registrado'}`,
      processing: 'Em processamento na SEFAZ',
    };

    events.push({
      id: crypto.randomUUID(),
      type: newStatus === 'authorized' ? 'authorized'
          : newStatus === 'rejected' ? 'rejected'
          : newStatus === 'cancelled' ? 'cancelled'
          : 'queued',
      description: eventDescriptions[newStatus] || `Status atualizado: ${status}`,
      timestamp: now,
    });
    updates.events = JSON.stringify(events);

    // Persistir
    const { error: updateErr } = await supabase
      .from('invoices')
      .update(updates)
      .eq('id', invoice.id);

    if (updateErr) {
      console.error('[focusnfe-webhook] Update error:', updateErr.message);
    } else {
      console.log(`[focusnfe-webhook] Invoice ${invoice.id} updated → ${newStatus}`);
    }

    // Enviar email automático se autorizada e autoSendEmail está ativo (unit-aware)
    if (newStatus === 'authorized') {
      try {
        // Resolver fiscal_settings pela unitId da invoice (com fallback global)
        let fs = null;
        if (invoice.unitId) {
          const { data } = await supabase.from('fiscal_settings').select('autoSendEmail')
            .eq('unitId', invoice.unitId).maybeSingle();
          fs = data;
        }
        if (!fs) {
          const { data } = await supabase.from('fiscal_settings').select('autoSendEmail')
            .is('unitId', null).limit(1).maybeSingle();
          fs = data;
        }
        if (fs?.autoSendEmail && updates.danfeUrl) {
          const { data: inv } = await supabase.from('invoices').select('clientEmail, clientName, totalAmount, unitId').eq('id', invoice.id).single();
          if (inv?.clientEmail) {
            // Buscar nome da unidade para personalizar email
            let unitName = DEFAULT_APP_NAME;
            if (inv.unitId) {
              const { data: unit } = await supabase.from('units').select('name').eq('id', inv.unitId).single();
              unitName = unit?.name || unitName;
            }
            await sendFiscalEmail({
              to: inv.clientEmail,
              name: inv.clientName,
              danfeUrl: updates.danfeUrl,
              amount: inv.totalAmount,
              unitName,
            });
          }
        }
      } catch (e) {
        console.warn('[focusnfe-webhook] Auto-email error (non-fatal):', e.message);
      }
    }

    // SEMPRE retornar 200
    return res.status(200).json({ status: 'processed', invoiceId: invoice.id, newStatus });

  } catch (err) {
    console.error('[focusnfe-webhook] Unhandled error:', err);
    // SEMPRE 200 — Focus NFe para o webhook após 15 falhas
    return res.status(200).json({ status: 'internal_error', error: err.message });
  }
}
