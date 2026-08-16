/**
 * api/fiscal-emit.js — Orquestrador de Emissão Fiscal (SERVER-SIDE)
 *
 * SEGURANÇA: Esta função roda exclusivamente no servidor (Vercel serverless).
 * A chave da Focus NFe e o service_role do Supabase NUNCA chegam ao browser.
 *
 * Chamado por:
 *   - fiscalService.ts (frontend) via POST /api/fiscal-emit
 *   - dataService.closeComanda() via fire-and-forget
 *   - asaas-webhook.js após PAYMENT_CONFIRMED
 */

import { createClient } from '@supabase/supabase-js';
import { isSecretAuthorized, requireFiscalPermission, sendAuthError } from '../lib/api-auth.mjs';

// ─── Supabase com service_role (lê apiKey, certificatePassword sem RLS) ───
function getSupabaseAdmin() {
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY são obrigatórios');
  return createClient(url, key);
}

// ─── Base URLs Focus NFe ───
const FOCUS_URLS = {
  sandbox:    'https://homologacao.focusnfe.com.br/v2',
  production: 'https://api.focusnfe.com.br/v2',
};

// ─── Autenticação Focus NFe: HTTP Basic com token como usuário, senha vazia ───
function focusAuth(apiKey) {
  return `Basic ${Buffer.from(`${apiKey}:`).toString('base64')}`;
}

function internalHeaders() {
  return {
    'Content-Type': 'application/json',
    ...(process.env.INTERNAL_API_SECRET ? { 'x-internal-secret': process.env.INTERNAL_API_SECRET } : {}),
  };
}

function fiscalActionForRequest({ action, type }) {
  if (action === 'cancel') return 'cancelInvoice';
  if (String(type || '').startsWith('auto_close')) return 'autoCloseInvoice';
  return 'issueInvoice';
}

// ─── Mapeia método de pagamento da comanda para código Focus NFe ───
function mapPaymentMethod(method) {
  const normalized = String(method || '').trim().toLowerCase();
  const map = {
    credit:  '03',
    credito: '03',
    cartão_credito: '03',
    cartao_credito: '03',
    'cartao-credito': '03',
    debit:   '04',
    debito:  '04',
    cartão_debito: '04',
    cartao_debito: '04',
    'cartao-debito': '04',
    pix:     '17',
    cash:    '01',
    dinheiro:'01',
    especie: '01',
    voucher: '05',
    vale:    '05',
    transfer:'18',
    transferencia: '18',
    boleto:  '15',
  };
  return map[normalized] || '99'; // 99 = outros
}

function getFocusEndpoint(docType) {
  if (docType === 'nfse') return 'nfse';
  if (docType === 'nfe') return 'nfe';
  return 'nfce';
}

// ─── Regime tributário → código Focus NFe ───
function mapTaxRegime(regime) {
  const map = { mei: 1, simples: 1, presumido: 3, real: 3 };
  return map[regime] || 1;
}

// ─── Resolve settings + emitter por unitId ───
// Com unitId concreto, nunca usa configuração global como fallback.
async function resolveUnitContext(supabase, { unitId, comandaId, invoiceId, subscriptionId, projectId }) {
  // 1. Resolver unitId da origem
  if (!unitId && comandaId) {
    const { data } = await supabase.from('comandas').select('unitId').eq('id', comandaId).single();
    unitId = data?.unitId || null;
  }
  if (!unitId && subscriptionId) {
    const { data } = await supabase.from('subscriptions').select('unitId').eq('id', subscriptionId).single();
    unitId = data?.unitId || null;
  }
  if (!unitId && projectId) {
    const { data } = await supabase.from('tattoo_projects').select('unitId').eq('id', projectId).single();
    unitId = data?.unitId || null;
  }
  if (!unitId && invoiceId) {
    const { data } = await supabase.from('invoices').select('unitId').eq('id', invoiceId).single();
    unitId = data?.unitId || null;
  }

  // 2. Resolver settings
  let settings = null;
  if (unitId) {
    const { data } = await supabase.from('fiscal_settings').select('*')
      .eq('unitId', unitId).maybeSingle();
    settings = data;
  } else {
    const { data } = await supabase.from('fiscal_settings').select('*')
      .is('unitId', null).limit(1).maybeSingle();
    settings = data;
  }

  // 3. Resolver emitter. O defaultEmitterId da configuracao deve vencer o fallback por unidade.
  let emitter = null;
  if (settings?.defaultEmitterId) {
    const { data } = await supabase.from('invoice_emitters').select('*')
      .eq('id', settings.defaultEmitterId).eq('active', true).maybeSingle();
    emitter = data;
  }
  if (!emitter && unitId) {
    const { data } = await supabase.from('invoice_emitters').select('*')
      .eq('unitId', unitId).eq('active', true).eq('type', 'company').maybeSingle();
    emitter = data;
  } else if (!emitter) {
    const { data } = await supabase.from('invoice_emitters').select('*')
      .eq('active', true).eq('type', 'company').is('unitId', null).limit(1).maybeSingle();
    emitter = data;
  }

  // 4. API Key: settings.apiKey → emitter.focusNfeToken → null
  const apiKey = settings?.apiKey || emitter?.focusNfeToken || null;

  return { unitId, settings, emitter, apiKey };
}

// ─── Constrói payload NFS-e completo para Focus NFe ───
function buildNfsePayload(invoice, emitter) {
  // Sigiss (Nova Serrana-MG) rejeita caracteres: $ / | \ ? ° ª % & " ' =
  function sanitize(str) {
    if (!str) return '';
    return str.replace(/[$\/|\\?°ª%&"'=<>]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  const discriminacao = sanitize(
    invoice.items
      .filter(i => i.type === 'service')
      .map(i => `${i.description} - ${i.quantity}x R$ ${Number(i.unitPrice).toFixed(2)}`)
      .join('; ') || 'Servicos de tatuagem'
  );

  const valorServicosBruto = Number(invoice.totalServices || invoice.totalAmount || 0);
  const valorServicos = Math.max(0, Number((valorServicosBruto - Number(invoice.discountAmount || 0)).toFixed(2)));
  // Focus NFe espera alíquota como percentual inteiro (ex: 5 para 5%), NÃO fração decimal
  const issRate = Number(emitter.nfseIssRate || 5);
  if (issRate < 2 || issRate > 5) {
    throw new Error(`Alíquota ISS inválida: ${issRate}%. A LC 116/2003 exige entre 2% e 5%.`);
  }
  const valorIss = Number((valorServicos * issRate / 100).toFixed(2));

  // Monta tomador com CPF/CNPJ dinâmico
  const tomador = {
    razao_social: sanitize(invoice.clientName) || 'Consumidor Final',
  };
  if (invoice.clientCpfCnpj) {
    const digits = invoice.clientCpfCnpj.replace(/\D/g, '');
    // Focus NFe aceita tanto 'cpf' (11 dígitos) quanto 'cnpj' (14 dígitos)
    if (digits.length <= 11) {
      tomador.cpf = digits;
    } else {
      tomador.cnpj = digits;
    }
  }
  if (invoice.clientEmail) {
    tomador.email = invoice.clientEmail;
  }
  if (invoice.clientPhone) {
    tomador.telefone = invoice.clientPhone.replace(/\D/g, '');
  }

  // Sigiss (Nova Serrana-MG) EXIGE endereço completo do tomador
  // Serviços de tattoo são presenciais — endereço do tomador = endereço da unidade/emitente
  // Isso é legalmente correto: local da prestação é o estabelecimento (CNAE 9602-5/01)
  const emitterAddrParts = (emitter.address || '').split(',').map(s => s.trim());
  tomador.endereco = {
    logradouro: sanitize(emitterAddrParts[0]) || 'Nao informado',
    numero: emitterAddrParts[1] || 'S/N',
    bairro: sanitize(emitter.bairro || emitterAddrParts[2]) || 'Centro',
    codigo_municipio: emitter.ibgeMunicipio || '3145208', // Nova Serrana-MG
    uf: emitter.state?.toUpperCase() || 'MG',
    cep: (emitter.zip || '').replace(/\D/g, '') || '',
  };

  // Item lista serviço: manter a classificação municipal configurada para a operação
  // (Cabeleireiros, manicuros, pedicuros e congêneres), NÃO 14.01
  const itemListaServico = emitter.defaultServiceCode || '6.01';

  return {
    data_emissao: new Date().toISOString(),
    // natureza_operacao: 1 = Tributação no município (obrigatório para NFS-e municipal)
    natureza_operacao: 1,
    prestador: {
      cnpj: emitter.cnpj.replace(/\D/g, ''),
      inscricao_municipal: emitter.municipalRegistration,
      codigo_municipio: emitter.ibgeMunicipio || '3145208',
      ...(emitter.address && { logradouro: sanitize(emitter.address.split(',')[0]?.trim()) }),
      ...(emitter.city && { municipio: sanitize(emitter.city) }),
      ...(emitter.state && { uf: emitter.state.toUpperCase() }),
    },
    tomador,
    servico: {
      aliquota: issRate,             // Percentual inteiro (ex: 5 para 5%) — conforme doc Focus NFe
      discriminacao,
      iss_retido: 'false',            // String obrigatória — NÃO boolean (conforme doc Focus NFe)
      item_lista_servico: itemListaServico,
      valor_servicos: valorServicos,
      valor_iss: valorIss,
      base_calculo: valorServicos,
      valor_liquido: valorServicos,   // Valor líquido = valor bruto (sem retenção ISS)
    },
  };
}


// ─── Constrói payload NFC-e completo para Focus NFe ───
function buildNfcePayload(invoice, emitter, paymentMethod) {
  const productItems = invoice.items.filter(i => i.type === 'product');

  // Decompõe endereço do emitente
  const addressParts = (emitter.address || '').split(',');
  const logradouro = addressParts[0]?.trim() || 'Endereço não informado';
  const numero = addressParts[1]?.trim() || 'S/N';

  const totalProductsValue = productItems.reduce((s, i) => s + Number(i.totalPrice || 0), 0);
  const discountTotal = Number(invoice.discountAmount || 0);

  return {
    cnpj_emitente: emitter.cnpj.replace(/\D/g, ''),
    regime_tributario_emitente: mapTaxRegime(emitter.taxRegime),
    natureza_operacao: 'VENDA AO CONSUMIDOR',
    tipo_documento: 1,
    finalidade_emissao: 1,
    consumidor_final: 1,
    presenca_comprador: 1,
    emitente: {
      logradouro,
      numero,
      bairro: emitter.bairro || emitter.neighborhood || addressParts[2]?.trim() || 'Centro',
      municipio: emitter.ibgeMunicipio,
      uf: emitter.state?.toUpperCase(),
      cep: (emitter.zip || '').replace(/\D/g, ''),
    },
    items: productItems.map((item, i) => {
      const itemTotalPrice = Number(item.totalPrice || 0);
      const itemDiscount = discountTotal > 0 && totalProductsValue > 0
        ? Number((discountTotal * itemTotalPrice / totalProductsValue).toFixed(2))
        : 0;
      return {
        numero_item: i + 1,
        codigo_produto: (item.sourceId || item.itemId || String(i + 1)).slice(0, 60),
        codigo_ncm: item.ncm || '96020000',
        cfop: '5102',
        unidade_comercial: 'UN',
        descricao: item.description || item.name || 'Produto',
        quantidade_comercial: item.quantity,
        valor_unitario_comercial: Number(item.unitPrice || item.price || 0),
        valor_bruto: itemTotalPrice,
        ...(itemDiscount > 0 && { valor_desconto: itemDiscount }),
        icms_situacao_tributaria: '400',
        icms_modalidade_base_calculo: 3,
        pis_situacao_tributaria: '07',
        cofins_situacao_tributaria: '07',
      };
    }),
    forma_pagamento: [{
      tipo_pagamento: mapPaymentMethod(paymentMethod),
      valor: invoice.totalAmount,
    }],
  };
}

// ─── Constrói payload NF-e para Focus NFe ───
function buildNfePayload(invoice, emitter, paymentMethod) {
  const items = invoice.items.filter(i => i.type === 'product');
  const addressParts = (emitter.address || '').split(',');
  const logradouro = addressParts[0]?.trim() || 'Endereço não informado';
  const numero = addressParts[1]?.trim() || 'S/N';
  const totalProductsValue = items.reduce((s, i) => s + Number(i.totalPrice || 0), 0);
  const discountTotal = Number(invoice.discountAmount || 0);
  const recipientDoc = String(invoice.clientCpfCnpj || '').replace(/\D/g, '');

  return {
    cnpj_emitente: emitter.cnpj.replace(/\D/g, ''),
    regime_tributario_emitente: mapTaxRegime(emitter.taxRegime),
    natureza_operacao: 'VENDA DE MERCADORIA',
    tipo_documento: 1,
    finalidade_emissao: 1,
    consumidor_final: recipientDoc ? 0 : 1,
    presenca_comprador: 1,
    destinatario: {
      nome: invoice.clientName || 'Consumidor Final',
      ...(recipientDoc.length === 11 ? { cpf: recipientDoc } : {}),
      ...(recipientDoc.length === 14 ? { cnpj: recipientDoc } : {}),
      email: invoice.clientEmail || undefined,
      telefone: invoice.clientPhone || undefined,
      logradouro: invoice.clientAddress || 'Endereço não informado',
      numero: 'S/N',
      bairro: 'Centro',
      municipio: emitter.ibgeMunicipio,
      uf: emitter.state?.toUpperCase(),
      cep: (emitter.zip || '').replace(/\D/g, ''),
    },
    emitente: {
      logradouro,
      numero,
      bairro: emitter.bairro || emitter.neighborhood || addressParts[2]?.trim() || 'Centro',
      municipio: emitter.ibgeMunicipio,
      uf: emitter.state?.toUpperCase(),
      cep: (emitter.zip || '').replace(/\D/g, ''),
    },
    items: items.map((item, i) => {
      const itemTotalPrice = Number(item.totalPrice || 0);
      const itemDiscount = discountTotal > 0 && totalProductsValue > 0
        ? Number((discountTotal * itemTotalPrice / totalProductsValue).toFixed(2))
        : 0;
      return {
        numero_item: i + 1,
        codigo_produto: (item.sourceId || item.itemId || String(i + 1)).slice(0, 60),
        codigo_ncm: item.ncm || '96020000',
        cfop: item.cfop || '5102',
        unidade_comercial: 'UN',
        descricao: item.description || item.name || 'Produto',
        quantidade_comercial: item.quantity,
        valor_unitario_comercial: Number(item.unitPrice || item.price || 0),
        valor_bruto: itemTotalPrice,
        ...(itemDiscount > 0 && { valor_desconto: itemDiscount }),
        icms_situacao_tributaria: '400',
        icms_modalidade_base_calculo: 3,
        pis_situacao_tributaria: '07',
        cofins_situacao_tributaria: '07',
      };
    }),
    forma_pagamento: [{
      tipo_pagamento: mapPaymentMethod(paymentMethod),
      valor: invoice.totalAmount,
    }],
  };
}

// ─── Verifica se já existe nota com esta ref na Focus NFe (idempotência) ───
async function checkExistingOnFocus(ref, docType, baseUrl, apiKey) {
  try {
    const endpoint = getFocusEndpoint(docType);
    const res = await fetch(`${baseUrl}/${endpoint}/${ref}`, {
      headers: { Authorization: focusAuth(apiKey) },
    });
    if (res.status === 200) {
      return await res.json();
    }
    return null;
  } catch {
    return null;
  }
}

// ─── Atualiza invoice via service_role ───
async function updateInvoiceStatus(supabase, invoiceId, updates) {
  const { error } = await supabase.from('invoices').update({
    ...updates,
    updatedAt: new Date().toISOString(),
  }).eq('id', invoiceId);
  if (error) console.error('[fiscal-emit] updateInvoiceStatus error:', error.message);
}

// ─── Baixa XML da Focus NFe e salva no Supabase Storage (bucket privado) ───
async function downloadAndStoreXml(supabase, xmlPath, ref) {
  if (!xmlPath) return null;
  try {
    const focusRes = await fetch(xmlPath);
    if (!focusRes.ok) return null;
    const xmlText = await focusRes.text();
    const xmlBlob = Buffer.from(xmlText, 'utf-8');
    const filePath = `xmls/${ref}.xml`;
    const { error } = await supabase.storage
      .from('fiscal-xmls')
      .upload(filePath, xmlBlob, { contentType: 'application/xml', upsert: true });
    if (error) {
      console.warn('[fiscal-emit] XML storage error (non-fatal):', error.message);
      return null;
    }
    // Gera URL assinada (1 ano = 31536000 segundos) em vez de URL pública
    const { data } = await supabase.storage
      .from('fiscal-xmls')
      .createSignedUrl(filePath, 31536000);
    return data?.signedUrl || filePath;
  } catch (e) {
    console.warn('[fiscal-emit] XML download error (non-fatal):', e.message);
    return null;
  }
}

// ─── Cria invoice draft a partir de items de comanda ───
function buildInvoiceFromComandaItems(comandaItems, comanda, docType, filterType, fiscalSettings) {
  const filteredComandaItems = comandaItems
    .filter(item => filterType === 'all' || item.type === filterType);
  const items = filteredComandaItems
    .map(item => ({
      id: crypto.randomUUID(),
      type: item.type || 'service',
      sourceId: item.itemId || item.serviceId || item.productId || '',
      description: item.name || item.description || 'Item',
      quantity: item.quantity || 1,
      unitPrice: Number(item.unitPrice || item.price || 0),
      totalPrice: Number(item.totalPrice || 0),
    }));

  const totalServices = items.filter(i => i.type === 'service').reduce((s, i) => s + i.totalPrice, 0);
  const totalProducts = items.filter(i => i.type === 'product').reduce((s, i) => s + i.totalPrice, 0);
  const subtotal = totalServices + totalProducts;
  const allItemsTotal = comandaItems.reduce((sum, item) => sum + Number(item.totalPrice || 0), 0);
  const comandaDiscount = Number(comanda.discountAmount || 0);
  const discountAmount = allItemsTotal > 0 && comandaDiscount > 0
    ? Number((comandaDiscount * subtotal / allItemsTotal).toFixed(2))
    : 0;

  return {
    id: crypto.randomUUID(),
    docType,
    status: 'queued',
    comandaId: comanda.id,
    unitId: comanda.unitId || null,
    emitterId: fiscalSettings?.defaultEmitterId || null,
    clientName: comanda.clientName || 'Consumidor Final',
    clientCpfCnpj: comanda.clientCpfCnpj || null,
    clientEmail: comanda.clientEmail || null,
    clientPhone: comanda.clientPhone || null,
    professionalId: comanda.barberId || null,
    professionalName: comanda.barberName || null,
    items: JSON.stringify(items),
    totalServices,
    totalProducts,
    totalAmount: Math.max(0, Number((subtotal - discountAmount).toFixed(2))),
    discountAmount,
    paymentMethod: comanda.paymentMethod || null,
    events: JSON.stringify([{
      id: crypto.randomUUID(),
      type: 'queued',
      description: `Auto-emissão ${docType.toUpperCase()} ao fechar comanda`,
      timestamp: new Date().toISOString(),
    }]),
    createdBy: 'system',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

// ─── Handler principal ───
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { invoiceId, comandaId, subscriptionId, projectId, period, type, action, reason, dryRun } = req.body || {};
    if (!isSecretAuthorized(req, ['INTERNAL_API_SECRET'])) {
      const auth = await requireFiscalPermission(req, fiscalActionForRequest({ action, type }));
      if (!auth.ok) return sendAuthError(res, auth);
    }

    const supabase = getSupabaseAdmin();

    // ── Cancellation action ──
    if (action === 'cancel' && invoiceId) {
      if (!reason || reason.trim().length < 15) {
        return res.status(400).json({ success: false, error: 'Justificativa de cancelamento deve ter mínimo 15 caracteres (exigência SEFAZ).' });
      }
      // Buscar invoice + settings (unit-aware)
      const { data: inv } = await supabase.from('invoices').select('focusNfeRef, docType, unitId').eq('id', invoiceId).single();
      const ctx = await resolveUnitContext(supabase, { unitId: inv?.unitId, invoiceId });
      const fiscalSettings = ctx.settings;
      const cancelApiKey = ctx.apiKey;
      if (!inv?.focusNfeRef || !cancelApiKey) {
        return res.status(400).json({ success: false, error: 'Nota sem referência ou API não configurada' });
      }
      const baseUrl = FOCUS_URLS[fiscalSettings?.apiEnvironment || 'sandbox'];
      const endpoint = getFocusEndpoint(inv.docType);
      const cancelRes = await fetch(`${baseUrl}/${endpoint}/${inv.focusNfeRef}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: focusAuth(cancelApiKey),
        },
        body: JSON.stringify({ justificativa: reason || 'Cancelamento solicitado pelo usuário' }),
      });
      const cancelData = await cancelRes.json();
      if (cancelRes.ok) {
        await updateInvoiceStatus(supabase, invoiceId, {
          status: 'cancelled',
          cancellationReason: reason,
        });
        return res.status(200).json({ success: true });
      }
      return res.status(200).json({ success: false, error: cancelData.mensagem || 'Erro no cancelamento' });
    }

    // ── Check status action ──
    if (action === 'check_status' && invoiceId) {
      const { data: inv } = await supabase.from('invoices').select('focusNfeRef, docType, unitId').eq('id', invoiceId).single();
      const ctx = await resolveUnitContext(supabase, { unitId: inv?.unitId, invoiceId });
      const fiscalSettings = ctx.settings;
      const statusApiKey = ctx.apiKey;
      if (!inv?.focusNfeRef || !statusApiKey) {
        return res.status(200).json({ success: false, error: 'Sem referência ou API' });
      }
      const existing = await checkExistingOnFocus(inv.focusNfeRef, inv.docType, FOCUS_URLS[fiscalSettings?.apiEnvironment || 'sandbox'], statusApiKey);
      if (existing?.status) {
        const statusMap = {
          autorizado: 'authorized',
          processando_autorizacao: 'processing',
          erro_autorizacao: 'rejected',
          cancelado: 'cancelled',
          cancelado_dentro_prazo: 'cancelled',
          cancelado_fora_prazo: 'cancelled',
        };
        const mappedStatus = statusMap[existing.status];
        if (mappedStatus) {
          const statusUpdates = {
            status: mappedStatus,
            focusNfeChave: existing.chave_nfe || existing.chave || null,
            protocolNumber: existing.numero || null,
            pdfUrl: existing.caminho_danfe || existing.url || null,
            danfeUrl: existing.caminho_danfe || existing.url || null,
            xmlUrl: existing.caminho_xml_nota_fiscal || existing.caminho_xml || null,
          };
          if (mappedStatus === 'authorized') {
            statusUpdates.authorizationDate = new Date().toISOString();
            statusUpdates.rejectionReason = null;
          }
          if (mappedStatus === 'rejected') {
            statusUpdates.rejectionReason = existing.mensagem_sefaz || existing.mensagem || null;
          }
          await updateInvoiceStatus(supabase, invoiceId, statusUpdates);
        }
      }
      return res.status(200).json({ success: true, data: existing });
    }

    // ── Determina o invoice a emitir ──
    let invoice = null;

    if (invoiceId && !action) {
      // Emissão manual: invoice já criado pelo frontend
      const { data } = await supabase.from('invoices').select('*').eq('id', invoiceId).single();
      if (data) {
        invoice = { ...data, items: JSON.parse(data.items || '[]'), events: JSON.parse(data.events || '[]') };
      }
    } else if (comandaId && (type === 'auto_close' || type === 'auto_close_nfse' || type === 'auto_close_nfce')) {
      // Auto-emissão ao fechar comanda: buscar comanda COM items e dados do cliente
      const { data: comanda } = await supabase
        .from('comandas')
        .select('*, comanda_items(*)')
        .eq('id', comandaId)
        .single();
      if (!comanda) return res.status(404).json({ error: 'Comanda não encontrada' });

      // Enriquecer com dados do cliente (cpfCnpj, email e phone ficam na tabela clients)
      if (comanda.clientId) {
        const { data: client } = await supabase
          .from('clients')
          .select('cpfCnpj, email, phone')
          .eq('id', comanda.clientId)
          .single();
        if (client) {
          comanda.clientCpfCnpj = client.cpfCnpj || null;
          comanda.clientEmail = client.email || null;
          comanda.clientPhone = client.phone || null;
        }
      }

      const comandaItems = comanda.comanda_items || [];
      const ctxComanda = await resolveUnitContext(supabase, { unitId: comanda.unitId, comandaId });
      const fiscalSettings = ctxComanda.settings;
      const hasServices = comandaItems.some(i => i.type === 'service');
      const hasProducts = comandaItems.some(i => i.type === 'product');
      const isProjectComanda = Boolean(comanda.projectId || comanda.projectSessionId);

      if (isProjectComanda && (type === 'auto_close_nfse' || !hasProducts)) {
        return res.status(200).json({
          success: true,
          status: 'skipped_project_comanda',
          reason: 'project_service_invoice_is_emitted_by_project_flow',
        });
      }

      if (!isProjectComanda && type === 'auto_close' && hasServices && hasProducts) {
        // Comanda mista: despachar 2 chamadas separadas
        const selfUrl = process.env.VINNX_APP_URL
          || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'http://localhost:3000');
        const splitUnitId = comanda.unitId || null;
        fetch(`${selfUrl}/api/fiscal-emit`, {
          method: 'POST',
          headers: internalHeaders(),
          body: JSON.stringify({ comandaId, type: 'auto_close_nfse', unitId: splitUnitId }),
        }).catch(e => console.warn('[fiscal-emit] split nfse dispatch failed:', e.message));
        fetch(`${selfUrl}/api/fiscal-emit`, {
          method: 'POST',
          headers: internalHeaders(),
          body: JSON.stringify({ comandaId, type: 'auto_close_nfce', unitId: splitUnitId }),
        }).catch(e => console.warn('[fiscal-emit] split nfce dispatch failed:', e.message));
        return res.status(202).json({ status: 'split_dispatched' });
      }

      // Determinar tipo e filtro baseado no type
      let docType, filterType;
      if (type === 'auto_close_nfse') {
        docType = 'nfse'; filterType = 'service';
      } else if (type === 'auto_close_nfce' || (isProjectComanda && type === 'auto_close' && hasProducts)) {
        docType = 'nfce'; filterType = 'product';
      } else {
        docType = hasProducts && !hasServices ? 'nfce' : 'nfse';
        filterType = 'all';
      }

      const { data: existingInvoice } = await supabase
        .from('invoices')
        .select('*')
        .eq('comandaId', comandaId)
        .eq('docType', docType)
        .neq('status', 'cancelled')
        .order('createdAt', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (existingInvoice) {
        invoice = {
          ...existingInvoice,
          items: JSON.parse(existingInvoice.items || '[]'),
          events: JSON.parse(existingInvoice.events || '[]'),
        };
      } else {
        const newInvoice = buildInvoiceFromComandaItems(comandaItems, comanda, docType, filterType, fiscalSettings);
        await supabase.from('invoices').insert(newInvoice);
        invoice = { ...newInvoice, items: JSON.parse(newInvoice.items), events: JSON.parse(newInvoice.events) };
      }

    } else if (projectId && type === 'nfse_project') {
      const { data: project } = await supabase
        .from('tattoo_projects')
        .select('*')
        .eq('id', projectId)
        .single();
      if (!project) return res.status(404).json({ error: 'Projeto não encontrado' });
      if (!project.unitId) {
        return res.status(400).json({ error: 'Projeto sem unidade não pode emitir NF. Vincule o projeto a uma unidade.' });
      }
      const [{ data: client }, { data: sessions }] = await Promise.all([
        project.clientId ? supabase.from('clients').select('*').eq('id', project.clientId).maybeSingle() : { data: null },
        supabase.from('tattoo_project_sessions').select('*').eq('projectId', projectId).order('scheduledDate', { ascending: true }),
      ]);
      const completedSessions = (sessions || []).filter(s => s.status === 'completed');
      const isSingleSession = Number(project.plannedSessions || 0) <= 1;
      if (!isSingleSession && completedSessions.length < Number(project.plannedSessions || 0)) {
        return res.status(400).json({ error: 'Projeto com múltiplas sessões só emite NF consolidada quando todas as sessões forem concluídas.' });
      }
      const ctxProject = await resolveUnitContext(supabase, { unitId: project.unitId, projectId });
      const fiscalSettings = ctxProject.settings;
      const cleanPeriod = new Date().toISOString().slice(0, 7).replace('-', '');
      const { data: existingProjectInvoice } = await supabase
        .from('invoices')
        .select('*')
        .eq('projectId', projectId)
        .eq('docType', 'nfse')
        .neq('status', 'cancelled')
        .order('createdAt', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (existingProjectInvoice) {
        invoice = {
          ...existingProjectInvoice,
          items: JSON.parse(existingProjectInvoice.items || '[]'),
          events: JSON.parse(existingProjectInvoice.events || '[]'),
        };
      } else {
        const amount = Number(project.approvedAmount || project.paidAmount || 0);
        const sessionDescriptions = (sessions || []).map((session, index) => {
          const date = session.scheduledDate ? ` em ${session.scheduledDate}` : '';
          return `Sessão ${index + 1}${date}`;
        }).join('; ');
        const newInvoice = {
          id: crypto.randomUUID(),
          docType: 'nfse',
          status: 'queued',
          unitId: project.unitId || null,
          emitterId: fiscalSettings?.defaultEmitterId || null,
          projectId,
          subscriptionId: null,
          appointmentId: null,
          period: cleanPeriod,
          paymentMethod: null,
          professionalId: project.primaryProfessionalId || null,
          professionalName: project.primaryProfessionalName || null,
          clientId: project.clientId || null,
          clientName: project.clientName || client?.name || 'Cliente',
          clientCpfCnpj: client?.cpfCnpj || client?.document || null,
          clientEmail: client?.email || null,
          clientPhone: client?.phone || client?.mobile || null,
          clientAddress: client?.address || null,
          items: JSON.stringify([{
            id: crypto.randomUUID(),
            type: 'service',
            sourceId: projectId,
            description: `${project.title || 'Projeto de tatuagem'}${sessionDescriptions ? ` - ${sessionDescriptions}` : ''}`,
            quantity: 1,
            unitPrice: amount,
            totalPrice: amount,
          }]),
          totalServices: amount,
          totalProducts: 0,
          totalAmount: amount,
          discountAmount: 0,
          events: JSON.stringify([{
            id: crypto.randomUUID(),
            type: 'queued',
            description: isSingleSession ? 'Emissão por pagamento de projeto de sessão única' : 'Emissão consolidada de projeto multi-sessão',
            timestamp: new Date().toISOString(),
          }]),
          createdBy: 'system',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        await supabase.from('invoices').insert(newInvoice);
        invoice = { ...newInvoice, items: JSON.parse(newInvoice.items), events: JSON.parse(newInvoice.events) };
      }
    } else if (subscriptionId && type === 'nfse_subscription' && period) {
      // Auto-emissão NFS-e de assinatura
      const { data: sub } = await supabase
        .from('subscriptions')
        .select('*, subscription_plans(*)')
        .eq('id', subscriptionId)
        .single();
      if (!sub) return res.status(404).json({ error: 'Assinatura não encontrada' });
      if (!sub.unitId) {
        return res.status(400).json({ error: 'Assinatura sem unidade não pode emitir NF. Vincule a assinatura a uma unidade.' });
      }

      const plan = sub.subscription_plans;
      const description = `Assinatura ${plan?.name || 'Plano'} — ${period}`;
      const amount = plan?.price || 0;
      const ctxSub = await resolveUnitContext(supabase, { unitId: sub.unitId, subscriptionId });
      const fiscalSettings = ctxSub.settings;
      const { data: client } = sub.clientId
        ? await supabase.from('clients').select('*').eq('id', sub.clientId).maybeSingle()
        : { data: null };

      const cleanPeriod = String(period).replace(/\D/g, '').slice(0, 6);
      const { data: existingBySubscriptionId } = await supabase
        .from('invoices')
        .select('*')
        .eq('subscriptionId', subscriptionId)
        .eq('period', cleanPeriod)
        .eq('docType', 'nfse')
        .neq('status', 'cancelled')
        .order('createdAt', { ascending: false })
        .limit(1)
        .maybeSingle();
      let existingSubscriptionInvoice = existingBySubscriptionId;
      if (!existingSubscriptionInvoice) {
        const { data: legacyInvoice } = await supabase
          .from('invoices')
          .select('*')
          .eq('appointmentId', subscriptionId)
          .eq('period', cleanPeriod)
          .eq('docType', 'nfse')
          .neq('status', 'cancelled')
          .order('createdAt', { ascending: false })
          .limit(1)
          .maybeSingle();
        existingSubscriptionInvoice = legacyInvoice;
      }

      if (existingSubscriptionInvoice) {
        invoice = {
          ...existingSubscriptionInvoice,
          items: JSON.parse(existingSubscriptionInvoice.items || '[]'),
          events: JSON.parse(existingSubscriptionInvoice.events || '[]'),
        };
      } else {
      const newInvoice = {
        id: crypto.randomUUID(),
        docType: 'nfse',
        status: 'queued',
        unitId: sub.unitId || null,
        emitterId: fiscalSettings?.defaultEmitterId || null,
        subscriptionId,
        appointmentId: null,
        period: cleanPeriod,
        paymentMethod: sub.paymentMethod || null,
        clientId: sub.clientId || null,
        clientName: sub.clientName || client?.name || 'Assinante',
        clientCpfCnpj: client?.cpfCnpj || client?.document || null,
        clientEmail: sub.billingEmail || client?.email || null,
        clientPhone: client?.phone || client?.mobile || null,
        clientAddress: client?.address || null,
        items: JSON.stringify([{
          id: crypto.randomUUID(), type: 'service',
          sourceId: plan?.id || 'plan', description,
          quantity: 1, unitPrice: amount, totalPrice: amount,
        }]),
        totalServices: amount,
        totalProducts: 0,
        totalAmount: amount,
        discountAmount: 0,
        events: JSON.stringify([{
          id: crypto.randomUUID(), type: 'queued',
          description: `Auto-emissão assinatura ${period}`,
          timestamp: new Date().toISOString(),
        }]),
        createdBy: 'system',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await supabase.from('invoices').insert(newInvoice);
      invoice = { ...newInvoice, items: JSON.parse(newInvoice.items), events: JSON.parse(newInvoice.events) };
      }
    }

    if (!invoice) {
      return res.status(400).json({ error: 'Parâmetros inválidos: forneça invoiceId, comandaId, projectId ou subscriptionId+period' });
    }

    if (dryRun === true || dryRun === 'true') {
      return res.status(200).json({
        success: true,
        dryRun: true,
        invoice: {
          id: invoice.id,
          docType: invoice.docType,
          status: invoice.status,
          projectId: invoice.projectId || null,
          comandaId: invoice.comandaId || null,
          subscriptionId: invoice.subscriptionId || null,
          unitId: invoice.unitId || null,
          period: invoice.period || null,
          clientId: invoice.clientId || null,
          clientName: invoice.clientName || null,
          totalServices: Number(invoice.totalServices || 0),
          totalProducts: Number(invoice.totalProducts || 0),
          totalAmount: Number(invoice.totalAmount || 0),
          items: invoice.items || [],
          events: invoice.events || [],
        },
      });
    }

    // ── Buscar settings e emitter por unidade; com unitId concreto não há fallback global. ──
    const ctx = await resolveUnitContext(supabase, {
      unitId: req.body.unitId || invoice.unitId,
      comandaId: invoice.comandaId,
      invoiceId: invoice.id,
      subscriptionId: invoice.subscriptionId,
      projectId: invoice.projectId,
    });
    const fiscalSettings = ctx.settings;
    const apiKey = ctx.apiKey;

    if (!fiscalSettings?.apiProvider || fiscalSettings.apiProvider === 'none' || !apiKey) {
      return res.status(400).json({ error: 'Provedor fiscal não configurado. Acesse Configurações → Integração API.' });
    }
    if (fiscalSettings.apiProvider !== 'focus_nfe') {
      return res.status(400).json({ error: `Provedor '${fiscalSettings.apiProvider}' não suportado. Use 'focus_nfe'.` });
    }

    const environment = fiscalSettings.apiEnvironment || 'sandbox';
    const baseUrl = FOCUS_URLS[environment];

    // ── Emitter: usar do context (já resolvido por unitId) ou buscar por emitterId específico ──
    let emitter = ctx.emitter;
    if (!emitter && !ctx.unitId && invoice.emitterId) {
      const { data } = await supabase.from('invoice_emitters').select('*').eq('id', invoice.emitterId).single();
      emitter = data;
    }
    if (!emitter) {
      return res.status(400).json({ error: 'Nenhum emitente configurado para esta unidade. Acesse Configurações → Dados do Emitente.' });
    }

    // ── Validações obrigatórias ──
    const errors = [];
    if (!emitter.cnpj) errors.push('CNPJ do emitente não preenchido');
    if (invoice.docType === 'nfse' && !emitter.municipalRegistration) errors.push('Inscrição Municipal obrigatória para NFS-e');
    if (!emitter.ibgeMunicipio) errors.push('Código IBGE do município obrigatório para emissão fiscal');
    if (invoice.docType === 'nfe' && invoice.items.some(item => item.type === 'service')) errors.push('NF-e não deve conter serviços. Separe NFS-e para serviços e NF-e/NFC-e para produtos.');
    if (environment === 'production' && emitter.certificateStatus !== 'valid') errors.push('Certificado digital inválido ou ausente (obrigatório em produção)');
    if (errors.length > 0) return res.status(400).json({ error: errors.join('; ') });

    // ── Gerar ref determinística (idempotência) ──
    let ref;
    if (invoice.comandaId) {
      ref = `${invoice.docType}-${invoice.comandaId.slice(0, 20)}`;
    } else if (invoice.projectId) {
      ref = `nfse-proj-${invoice.projectId.slice(0, 18)}`;
    } else if (invoice.subscriptionId && (invoice.period || period)) {
      const cleanPeriod = String(invoice.period || period).replace(/\D/g, '').slice(0, 6);
      ref = `nfse-sub-${invoice.subscriptionId.slice(0, 16)}-${cleanPeriod}`;
    } else if (invoice.appointmentId && (invoice.period || period)) {
      const cleanPeriod = String(invoice.period || period).replace(/\D/g, '').slice(0, 6);
      ref = `nfse-sub-${invoice.appointmentId.slice(0, 16)}-${cleanPeriod}`;
    } else {
      ref = `${invoice.docType}-${invoice.id.slice(0, 24)}`;
    }
    ref = ref.replace(/[^a-zA-Z0-9\-_]/g, '-').slice(0, 50);

    // ── Verificar idempotência ──
    const existing = await checkExistingOnFocus(ref, invoice.docType, baseUrl, apiKey);
    if (existing && ['autorizado', 'processando_autorizacao'].includes(existing.status)) {
      console.log(`[fiscal-emit] Ref ${ref} já existe com status ${existing.status}`);
      const statusMap = { autorizado: 'authorized', processando_autorizacao: 'processing' };
      await updateInvoiceStatus(supabase, invoice.id, {
        status: statusMap[existing.status],
        focusNfeRef: ref,
        focusNfeChave: existing.chave_nfe || existing.numero,
        pdfUrl: existing.caminho_danfe || null,
        xmlUrl: existing.caminho_xml_nota_fiscal || null,
      });
      return res.status(200).json({ status: 'already_exists', focusNfeRef: ref });
    }

    // ── Construir payload ──
    const payload = invoice.docType === 'nfse'
      ? buildNfsePayload(invoice, emitter)
      : invoice.docType === 'nfe'
        ? buildNfePayload(invoice, emitter, invoice.paymentMethod)
        : buildNfcePayload(invoice, emitter, invoice.paymentMethod);

    // ── Salvar ref antes de chamar a API ──
    await updateInvoiceStatus(supabase, invoice.id, { status: 'processing', focusNfeRef: ref });

    // ── Chamar Focus NFe API ──
    const focusEndpoint = getFocusEndpoint(invoice.docType);
    const focusRes = await fetch(`${baseUrl}/${focusEndpoint}?ref=${ref}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: focusAuth(apiKey),
      },
      body: JSON.stringify(payload),
    });

    const focusData = await focusRes.json();
    console.log(`[fiscal-emit] Focus NFe response (${focusRes.status}):`, JSON.stringify(focusData).slice(0, 500));

    // ── NF-e/NFC-e SÍNCRONA: HTTP 201 = autorizada ──
    if (focusRes.status === 201 && (invoice.docType === 'nfce' || invoice.docType === 'nfe')) {
      const xmlUrl = await downloadAndStoreXml(supabase, focusData.caminho_xml_nota_fiscal, ref);
      await updateInvoiceStatus(supabase, invoice.id, {
        status: 'authorized',
        focusNfeRef: ref,
        focusNfeChave: focusData.chave_nfe,
        pdfUrl: focusData.caminho_danfe || null,
        danfeUrl: focusData.caminho_danfe || null,
        xmlUrl,
        protocolNumber: focusData.numero,
        authorizationDate: new Date().toISOString(),
        events: JSON.stringify([
          ...(invoice.events || []),
          { id: crypto.randomUUID(), type: 'authorized', description: `${invoice.docType.toUpperCase()} autorizada. Chave: ${focusData.chave_nfe}`, timestamp: new Date().toISOString() },
        ]),
      });
      return res.status(200).json({ success: true, status: 'authorized', focusNfeRef: ref, chave: focusData.chave_nfe });
    }

    // ── Emissão ASSÍNCRONA: HTTP 202 = processando ──
    if (focusRes.status === 202 && (invoice.docType === 'nfse' || invoice.docType === 'nfe')) {
      await updateInvoiceStatus(supabase, invoice.id, {
        status: 'processing',
        focusNfeRef: ref,
        events: JSON.stringify([
          ...(invoice.events || []),
          { id: crypto.randomUUID(), type: 'queued', description: `${invoice.docType.toUpperCase()} enviada para processamento na Focus NFe`, timestamp: new Date().toISOString() },
        ]),
      });
      return res.status(202).json({ success: true, status: 'processing', focusNfeRef: ref, message: `${invoice.docType.toUpperCase()} em processamento. Aguardando retorno.` });
    }

    // ── Erro da Focus NFe ──
    const errorMsg = focusData.mensagem || focusData.erros?.[0]?.mensagem || `Erro HTTP ${focusRes.status}`;
    await updateInvoiceStatus(supabase, invoice.id, {
      status: 'rejected',
      rejectionReason: errorMsg,
      events: JSON.stringify([
        ...(invoice.events || []),
        { id: crypto.randomUUID(), type: 'rejected', description: `Rejeição: ${errorMsg}`, timestamp: new Date().toISOString() },
      ]),
    });
    return res.status(200).json({ success: false, error: errorMsg });

  } catch (err) {
    console.error('[fiscal-emit] Erro interno:', err);
    return res.status(500).json({ error: err.message || 'Erro interno no servidor fiscal' });
  }
}
