// Frontend wrapper for ASAAS API operations
// Calls /api/asaas-operations with JWT auth

import { supabase } from './supabase';
import { apiUrl } from './apiUrl';

const API_URL = apiUrl('/api/asaas-operations');

async function getAuthHeader(): Promise<Record<string, string>> {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) throw new Error('Não autenticado');
    return { Authorization: `Bearer ${session.access_token}` };
}

async function callApi<T = any>(action: string, data?: any): Promise<T> {
    const headers = await getAuthHeader();
    const res = await fetch(API_URL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...headers,
        },
        body: JSON.stringify({ action, data }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || `API error ${res.status}`);
    return json;
}

// ═══ Public API ═══

export async function testAsaasConnection(apiKey?: string, environment?: string): Promise<{
    success: boolean;
    balance?: number;
    environment?: string;
}> {
    return callApi('testConnection', apiKey ? { apiKey, environment } : undefined);
}

export async function createAsaasCustomer(data: {
    clientId: string;
    name: string;
    cpfCnpj: string;
    email?: string;
    phone?: string;
    unitId?: string;
}): Promise<{ success: boolean; customerId: string }> {
    return callApi('createCustomer', data);
}

export async function tokenizeCreditCard(data: {
    customerId: string;
    unitId?: string;
    creditCard: {
        holderName: string;
        number: string;
        expiryMonth: string;
        expiryYear: string;
        ccv: string;
    };
    creditCardHolderInfo: {
        name?: string;
        email?: string;
        cpfCnpj?: string;
        postalCode?: string;
        addressNumber?: string;
        phone?: string;
    };
}): Promise<{ success: boolean; creditCardToken: string; creditCardNumber: string; creditCardBrand: string }> {
    return callApi('tokenizeCreditCard', data);
}

export async function createAsaasSubscription(data: {
    customerId: string;
    subscriptionId: string;
    unitId?: string;
    value: number;
    billingType?: string;
    nextDueDate?: string;
    description?: string;
    cycle?: string;
    creditCardToken?: string;
    creditCard?: {
        holderName: string;
        number: string;
        expiryMonth: string;
        expiryYear: string;
        ccv: string;
    };
    creditCardHolderInfo?: {
        name?: string;
        email?: string;
        cpfCnpj?: string;
        postalCode?: string;
        addressNumber?: string;
        phone?: string;
    };
}): Promise<{ success: boolean; asaasSubscriptionId: string; firstPaymentStatus?: string }> {
    return callApi('createSubscription', data);
}

export async function updateAsaasSubscription(data: {
    gatewaySubscriptionId: string;
    unitId?: string;
    value?: number;
    description?: string;
}): Promise<{ success: boolean; value?: number }> {
    return callApi('updateSubscription', data);
}

export async function cancelAsaasSubscription(data: {
    gatewaySubscriptionId: string;
    subscriptionId?: string;
    hardCancel?: boolean; // true = DELETE from Asaas; false (default) = soft cancel (clear charges only)
    unitId?: string;
}): Promise<{ success: boolean }> {
    return callApi('cancelSubscription', data);
}


export async function getAsaasPayments(data?: {
    customerId?: string;
    limit?: number;
}): Promise<{ success: boolean; payments: any[] }> {
    return callApi('getPayments', data);
}

export async function configureAsaasWebhook(data: {
    appUrl: string;
    email?: string;
    unitId?: string;
}): Promise<{ success: boolean; webhookSecret?: string; webhookUrl?: string; webhookId?: string }> {
    return callApi('configureWebhook', data);
}

export async function getAsaasWebhookStatus(): Promise<{
    configured: boolean;
    url?: string;
    enabled?: boolean;
    interrupted?: boolean;
    webhookId?: string;
}> {
    return callApi('getWebhookStatus');
}

// N6: Financial Dashboard (live ASAAS data)
export async function getFinancialDashboard(): Promise<{
    success: boolean;
    balance: number;
    monthlyRevenue: number;
    monthlyNetRevenue: number;
    paymentsCount: number;
    overdueCount: number;
    activeSubscriptions: number;
    webhookHealth: { enabled: boolean; interrupted: boolean; eventsCount: number } | null;
    lastReconcileReport: any;
}> {
    return callApi('getFinancialDashboard');
}
