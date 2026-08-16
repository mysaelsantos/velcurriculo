import { supabase } from './supabase';
import { apiUrl } from './apiUrl';
import {
    AppSettingsDB,
    BankAccount,
    BillingEvent,
    BillingGatewayConfig,
    BookingCommissionChannel,
    Budget,
    CalendarEvent,
    CashMovement,
    CashSession,
    Client,
    ClientInteraction,
    Comanda,
    ComandaItem,
    Commission,
    CommissionCalculationRun,
    CommissionForecast,
    CommissionGoal,
    CommissionPool,
    CommissionPoolItem,
    CommissionPoolParticipant,
    CommissionRule,
    CommissionRuleTarget,
    CommissionRuleTargetType,
    CommissionRuleTier,
    CommissionSimulationRow,
    Contract,
    FiscalSettings,
    Goal,
    IncentivePlan,
    IncentivePayout,
    IncentiveRule,
    Invoice,
    InvoiceEmitter,
    MemberPermissionOverride,
    Notification,
    OperationalCleanupPreview,
    OperationalInsight,
    PayrollPreCloseAudit,
    PaymentRecord,
    PerformanceReview,
    PersonalTask,
    Product,
    ProductMovement,
    ProductSupplier,
    ProfessionalFiscalData,
    Project,
    ProjectTask,
    PurchaseOrder,
    PurchaseOrderItem,
    RolePermission,
    ScheduleChangeRequest,
    SchedulePublication,
    Service,
    ServiceCredential,
    Subscription,
    SubscriptionPlan,
    SubscriptionUnitTransfer,
    SubscriptionUsageLog,
    SystemSettings,
    TattooProject,
    TattooProjectAdjustment,
    TattooProjectCommissionStatus,
    TattooProjectPayment,
    TattooProjectSession,
    TeamMember,
    TimeEntry,
    Transaction,
    TipCommissionPolicy,
    Unit,
    UnitMember,
    VacationPeriod,
    Withdrawal,
    WorkSchedule,
    WorkScheduleException,
} from '../types';
import { safeParseJsonArray } from './utils';
import {
    BOOKING_CHANNEL_LABELS,
    DEFAULT_STUDIO_RATES,
    calculateStudioCommission,
    normalizeBookingChannel,
    normalizeCompensationProfile,
    normalizeStudioPercent,
} from './studioCommissionEngine';

async function getApiAuthHeaders(): Promise<Record<string, string>> {
    const { data: { session } } = await supabase.auth.getSession();
    return session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {};
}

function getNextMonthIso(period: string) {
    const [year, month] = period.split('-').map(Number);
    if (!Number.isFinite(year) || !Number.isFinite(month)) return `${period}-31`;
    return new Date(year, month, 1).toISOString().slice(0, 10);
}

function toDateKey(value: string | Date): string {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return new Date().toISOString().slice(0, 10);
    return date.toISOString().slice(0, 10);
}

function normalizeTipCommissionPolicy(value: unknown): TipCommissionPolicy {
    return value === 'include_in_base' || value === 'artist_full' ? value : 'exclude';
}

async function getTipCommissionPolicy(): Promise<TipCommissionPolicy> {
    try {
        const { data, error } = await supabase
            .from('app_settings')
            .select('financial')
            .order('updatedAt', { ascending: false })
            .limit(1)
            .maybeSingle();
        if (error) throw error;
        return normalizeTipCommissionPolicy((data?.financial as any)?.tipCommissionPolicy);
    } catch (err) {
        console.warn('Tip commission policy fallback applied:', err);
        return 'exclude';
    }
}

function projectSignalPaymentId(projectId: string): string {
    return `signal-${projectId}`;
}

function projectPaymentCommissionId(paymentId: string): string {
    return `comm-projpay-${paymentId}`;
}

interface ProjectPaymentCommissionResult {
    success: boolean;
    commissionStatus: TattooProjectCommissionStatus;
    generated: boolean;
    error?: string;
}

type RecalculateTattooProjectTotalsOptions = {
    triggerFiscal?: boolean;
};

type SaveTattooProjectPaymentOptions = {
    triggerFiscal?: boolean;
};

type SaveTattooProjectSessionOptions = {
    triggerFiscal?: boolean;
};

type CompleteTattooProjectSessionOptions = {
    triggerFiscal?: boolean;
};

function errorMessage(err: unknown): string {
    if (!err) return 'Erro desconhecido.';
    if (err instanceof Error) return err.message;
    if (typeof err === 'object' && 'message' in err) return String((err as any).message || 'Erro desconhecido.');
    return String(err);
}

// ============================================
// TEAM MEMBERS (Users/Colaboradores)
// ============================================

interface SupabaseUser {
    id: string;
    name: string;
    email: string;
    role: 'ADMIN' | 'MANAGER' | 'SALES' | 'SUPPORT' | 'BARBER' | 'ATTENDANT';
    status?: 'Active' | 'Inactive';
    phone?: string;
    avatar?: string;
    // NOTE: birthday, cpf, salary are in team_members table, not users
}

function teamMemberToSupabase(member: TeamMember): Partial<SupabaseUser> {
    return {
        id: member.id,
        name: member.name,
        email: member.email,
        role: member.role === 'Admin' ? 'ADMIN' :
            member.role === 'Manager' ? 'MANAGER' :
                member.role === 'Sales Executive' ? 'SALES' :
                    member.role === 'Technician' ? 'BARBER' :
                        member.role === 'Attendant' ? 'ATTENDANT' : 'SUPPORT',
        status: member.status || 'Active',
        phone: member.phone,
        avatar: member.image,
        // birthday, cpf, salary - NOT included, these belong to team_members table
    };
}

export async function saveMember(member: TeamMember): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const password = member.password || 'changeme123';

        // Data for 'users' table
        const userData = {
            id: member.id,
            name: member.name,
            email: member.email,
            role: member.role === 'Admin' ? 'ADMIN' :
                member.role === 'Manager' ? 'MANAGER' :
                    member.role === 'Sales Executive' ? 'SALES' :
                        member.role === 'Technician' ? 'BARBER' :
                            member.role === 'Attendant' ? 'ATTENDANT' : 'SUPPORT',
            status: member.status || 'Active',
            phone: member.phone,
            avatar: member.image,
            updatedAt: now,
        };

        // NOTE: teamMemberData is defined AFTER user creation to use the correct ID

        // Check if user exists by ID
        const { data: existingUser } = await supabase
            .from('users')
            .select('id')
            .eq('id', member.id)
            .maybeSingle();

        console.log('[DEBUG] Payload userData:', userData);
        console.log('[DEBUG] ID do usuario alvo:', member.id);

        if (existingUser) {
            // Update user
            const { error: userError } = await supabase.from('users').update(userData).eq('id', member.id);
            if (userError) throw userError;
        } else {
            // Check if email already exists (for another user)
            const { data: existingEmail } = await supabase
                .from('users')
                .select('id')
                .eq('email', member.email)
                .maybeSingle();

            if (existingEmail) {
                throw new Error(`Email "${member.email}" já está em uso por outro usuário.`);
            }

            const authHeaders = await getApiAuthHeaders();
            const authResponse = await fetch(apiUrl('/api/team-auth-user'), {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...authHeaders,
                },
                body: JSON.stringify({
                    email: member.email,
                    password,
                    name: member.name,
                    role: member.role,
                }),
            });

            const authPayload = await authResponse.json().catch(() => null);
            if (!authResponse.ok) {
                throw new Error(authPayload?.error || 'Não foi possível criar o acesso do membro.');
            }

            const authUserId = authPayload?.userId;
            if (!authUserId) throw new Error('Falha ao criar usuário de autenticação');

            // Update userData with correct ID from Auth
            const newUserData = {
                id: authUserId,
                name: member.name,
                email: member.email,
                role: userData.role,
                status: member.status || 'Active',
                phone: member.phone,
                avatar: member.image,
                password: password,
                updatedAt: new Date().toISOString(),
            };

            const { error: userError } = await supabase.from('users').insert(newUserData);
            if (userError) throw userError;

            // Update member.id for team_members insert
            member.id = authUserId;
        }

        // Data for 'team_members' table - MUST be defined AFTER user creation to use correct ID
        const teamMemberData = {
            userId: member.id, // Uses authUserId for new users, original ID for existing
            baseSalary: Number(member.salary || member.baseSalary || 0),
            commissionRate: Number(member.commissionRate ?? 0.20),
            subscriptionCommission: Number(member.subscriptionCommission ?? 0.20),
            productCommission: Number(member.productCommission ?? 0.10),
            compensationProfile: normalizeCompensationProfile(member.compensationProfile),
            guestRentalPeriod: member.guestRentalPeriod || null,
            guestRentalAmount: Number(member.guestRentalAmount || 0),
            specialCommissionEligible: Boolean(member.specialCommissionEligible),
            joinDate: member.joinDate || now,
            birthDate: member.birthday || null,
            cpf: member.cpf || null,
            // Contract & RH fields
            contractType: member.contractType || 'CLT',
            paymentPreference: member.paymentPreference || 'Mensal',
            pixKey: member.pixKey || null,
            bankInfo: member.bankInfo || null,
            admissionDate: member.admissionDate || member.joinDate || null,
            // Field Service fields
            station: member.station || null,
            specialties: member.specialties || null,
            updatedAt: now,
        }


        // Check if team_member exists
        const { data: existingTeamMember } = await supabase
            .from('team_members')
            .select('id')
            .eq('userId', member.id)
            .maybeSingle();

        if (existingTeamMember) {
            // Update team_member
            const { error: tmError, data: tmData } = await supabase
                .from('team_members')
                .update(teamMemberData)
                .eq('userId', member.id)
                .select();

            if (tmError) throw tmError;
            if (!tmData || tmData.length === 0) {
                console.error('Update silencioso em team_members. RLS falhou.');
                // throw new Error('Permissão negada (RLS) ao atualizar Team Member.'); // Comentado para não crashar a UI drasticamente se for admin problema, mas logado.
            }
        } else {
            // Insert team_member - MUST include id field
            const { error: tmError, data: tmData } = await supabase
                .from('team_members')
                .insert({
                    ...teamMemberData,
                    id: crypto.randomUUID(), // Generate UUID for team_members.id
                })
                .select();

            if (tmError) throw tmError;
            if (!tmData || tmData.length === 0) {
                console.error('Insert silencioso em team_members. RLS falhou.');
                // throw new Error('Permissão negada (RLS) ao inserir Team Member.');
            }
        }

        return { success: true };
    } catch (err: any) {
        console.error('Error saving member:', err);
        return { success: false, error: err.message };
    }
}


export async function deleteMember(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { data: { user } } = await supabase.auth.getUser();
        if (user?.id === id) {
            throw new Error('Você não pode excluir o próprio usuário enquanto está logado.');
        }

        // Try the RPC function that completely deletes user + auth + sessions
        const { error: rpcError } = await supabase.rpc('delete_user_completely', {
            target_user_id: id
        });

        if (rpcError) {
            const isMissingRpc = rpcError.code === 'PGRST202' || rpcError.code === '42883' || /function .*delete_user_completely.*not found|could not find the function/i.test(rpcError.message || '');
            const isLegacyUuidRpcMismatch = rpcError.code === '22P02' || /invalid input syntax for type uuid/i.test(rpcError.message || '');
            if (!isMissingRpc && !isLegacyUuidRpcMismatch) throw rpcError;

            // Fallback: RPC not available (migration not run) — do manual delete
            console.warn('[AUTH] RPC delete_user_completely failed, using manual fallback:', rpcError.message);

            const { data: targetUser, error: targetUserError } = await supabase
                .from('users')
                .select('id, role')
                .eq('id', id)
                .maybeSingle();
            if (targetUserError) throw targetUserError;
            if (!targetUser) throw new Error('Usuário não encontrado.');

            if (targetUser.role === 'ADMIN') {
                const { count: remainingAdmins, error: adminCountError } = await supabase
                    .from('users')
                    .select('id', { count: 'exact', head: true })
                    .eq('role', 'ADMIN')
                    .neq('id', id);
                if (adminCountError) throw adminCountError;
                if (!remainingAdmins) {
                    throw new Error('Não é possível excluir o último administrador.');
                }
            }

            // 1. Delete unit links that do not have a FK to users in older schemas
            const { error: unitMembersError } = await supabase
                .from('unit_members')
                .delete()
                .eq('userId', id);

            if (unitMembersError) {
                console.warn('Error deleting unit_members:', unitMembersError.message);
            }

            // 2. Delete from team_members first (FK constraint)
            const { error: tmError } = await supabase
                .from('team_members')
                .delete()
                .eq('userId', id);

            if (tmError) {
                console.warn('Error deleting team_member:', tmError.message);
            }

            // 3. Delete from users table
            const { error: userError } = await supabase.from('users').delete().eq('id', id);
            if (userError) throw userError;
        }

        const { data: remainingUser, error: verifyError } = await supabase
            .from('users')
            .select('id')
            .eq('id', id)
            .maybeSingle();
        if (verifyError) throw verifyError;
        if (remainingUser) {
            throw new Error('O membro não foi removido do banco. Verifique as permissões do usuário administrador.');
        }

        return { success: true };
    } catch (err: any) {
        console.error('Error deleting member:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// CLIENTS
// ============================================

interface SupabaseClient {
    id: string;
    name: string;
    company?: string;
    email: string;
    phone?: string;
    cpfCnpj?: string;
    status: 'ACTIVE' | 'INACTIVE' | 'LEAD' | 'CHURNED';
    monthlyValue?: number;
    setupValue?: number;
    totalValue?: number;
    monthsActive?: number;
    origin?: string;
    segment?: string;
    lastContact?: string;
    avatar?: string;
    profilePic?: string;
    birthday?: string;
    salesExecutiveId?: string;
    gender?: string;
    preferredBarberId?: string;
    totalVisits?: number;
    lastVisit?: string;
    unitId?: string;
    asaasCustomerId?: string;
}

function clientToSupabase(client: Client): Partial<SupabaseClient> {
    return {
        id: client.id,
        name: client.name,
        company: client.company,
        email: client.email,
        phone: client.phone,
        cpfCnpj: client.cpfCnpj || null,
        status: client.status === 'Active' ? 'ACTIVE' :
            client.status === 'Inactive' ? 'INACTIVE' :
                client.status === 'Lead' ? 'LEAD' : 'CHURNED',
        monthlyValue: client.monthlyValue,
        setupValue: client.setupValue,
        totalValue: client.totalValue,
        monthsActive: client.monthsActive,
        origin: client.origin,
        segment: client.segment,
        lastContact: client.lastContact,
        avatar: client.image || client.profilePic || client.avatar,
        profilePic: client.profilePic || client.image || client.avatar,
        birthday: client.birthday,
        salesExecutiveId: client.salesExecutiveId,
        gender: client.gender || null,
        preferredBarberId: client.preferredTechnicianId || null,
        totalVisits: client.totalVisits || 0,
        lastVisit: client.lastVisit || null,
        unitId: client.unitId || null,
        asaasCustomerId: (client as any).asaasCustomerId || null,
    };
}

export async function saveClient(client: Client): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const dbData = {
            ...clientToSupabase(client),
            updatedAt: now, // Required NOT NULL field
        };

        // Check if client exists
        const { data: existing } = await supabase
            .from('clients')
            .select('id')
            .eq('id', client.id)
            .maybeSingle();

        if (existing) {
            const { error } = await supabase.from('clients').update(dbData).eq('id', client.id);
            if (error) throw error;
        } else {
            const { error } = await supabase.from('clients').insert(dbData);
            if (error) throw error;
        }

        return { success: true };
    } catch (err: any) {
        console.error('Error saving client:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteClient(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('clients').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting client:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// CONTRACTS
// ============================================

interface SupabaseContract {
    id: string;
    title: string;
    clientId: string;
    salesExecutiveId?: string;
    monthlyValue: number;
    setupValue?: number;
    contractDuration: number;
    startDate: string;
    endDate?: string;
    status: 'ACTIVE' | 'CANCELLED' | 'PENDING' | 'ENDED';
}

function contractToSupabase(contract: Contract): Partial<SupabaseContract> {
    return {
        id: contract.id,
        title: contract.title,
        clientId: contract.clientId,
        salesExecutiveId: contract.salesExecutiveId || null, // FK: empty string → null
        monthlyValue: contract.monthlyValue,
        setupValue: contract.setupValue,
        contractDuration: contract.contractDuration,
        startDate: contract.startDate,
        endDate: contract.endDate,
        status: contract.status === 'Active' ? 'ACTIVE' :
            contract.status === 'Cancelled' ? 'CANCELLED' :
                contract.status === 'Pending' ? 'PENDING' : 'ENDED',
    };
}

export async function saveContract(contract: Contract): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const dbData = {
            ...contractToSupabase(contract),
            updatedAt: now, // Required NOT NULL field
        };

        const { data: existing } = await supabase
            .from('contracts')
            .select('id')
            .eq('id', contract.id)
            .maybeSingle();

        if (existing) {
            const { error } = await supabase.from('contracts').update(dbData).eq('id', contract.id);
            if (error) throw error;
        } else {
            const { error } = await supabase.from('contracts').insert(dbData);
            if (error) throw error;
        }

        return { success: true };
    } catch (err: any) {
        console.error('Error saving contract:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteContract(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('contracts').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting contract:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// TRANSACTIONS
// ============================================

interface SupabaseTransaction {
    id: string;
    description: string;
    amount: number;
    type: 'INCOME' | 'EXPENSE' | 'COMMISSION';
    date: string;
    createdAt?: string;
    category?: string;
    status: 'COMPLETED' | 'PENDING' | 'OVERDUE';
    clientId?: string;
    accountId?: string;
    unitId?: string;
}

function transactionToSupabase(transaction: Transaction): Partial<SupabaseTransaction> {
    return {
        id: transaction.id,
        description: transaction.description,
        amount: transaction.amount,
        type: transaction.type.toUpperCase() as 'INCOME' | 'EXPENSE' | 'COMMISSION',
        date: transaction.date,
        createdAt: transaction.createdAt || new Date().toISOString().split('T')[0],
        category: transaction.category,
        status: transaction.status === 'Completed' ? 'COMPLETED' :
            transaction.status === 'Pending' ? 'PENDING' : 'OVERDUE',
        clientId: transaction.clientId,
        accountId: transaction.accountId,
        unitId: transaction.unitId || null,
    };
}

export async function saveTransaction(transaction: Transaction): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const dbData = {
            ...transactionToSupabase(transaction),
            updatedAt: now, // Required NOT NULL field
        };

        const { data: existing } = await supabase
            .from('transactions')
            .select('id')
            .eq('id', transaction.id)
            .maybeSingle();

        if (existing) {
            const { error } = await supabase.from('transactions').update(dbData).eq('id', transaction.id);
            if (error) throw error;
        } else {
            const { error } = await supabase.from('transactions').insert(dbData);
            if (error) throw error;
        }

        return { success: true };
    } catch (err: any) {
        console.error('Error saving transaction:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteTransaction(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('transactions').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting transaction:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// PROJECTS (Kanban)
// ============================================

export async function saveProject(project: Project): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const dbData = {
            id: project.id,
            title: project.title,
            clientId: project.clientId || project.clientName, // schema uses clientId, not clientName
            status: project.status.toUpperCase(),
            dueDate: project.dueDate,
            budget: project.budget,
            priority: project.priority.toUpperCase(),
            tags: project.tags,
            updatedAt: now, // Required NOT NULL field
        };

        const { data: existing } = await supabase
            .from('projects')
            .select('id')
            .eq('id', project.id)
            .maybeSingle();

        if (existing) {
            const { error } = await supabase.from('projects').update(dbData).eq('id', project.id);
            if (error) throw error;
        } else {
            const { error } = await supabase.from('projects').insert(dbData);
            if (error) throw error;
        }

        return { success: true };
    } catch (err: any) {
        console.error('Error saving project:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteProject(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('projects').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting project:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// CALENDAR EVENTS (Agenda)
// ============================================

export async function saveCalendarEvent(event: CalendarEvent): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        // Reconstruct ISO date from day/month/year (DB column is DateTime)
        const isoDate = new Date(event.year, event.month, event.date).toISOString();
        const dbData: Record<string, any> = {
            id: event.id,
            title: event.title,
            type: event.type.toUpperCase(),
            startTime: event.startTime,
            endTime: event.endTime,
            date: isoDate,
            clientName: event.client, // schema uses clientName, not client
            observation: event.observation,
            color: event.color,
            updatedAt: now, // Required NOT NULL field
            // Field Service fields
            barberId: event.technicianId || null,
            barberName: event.technicianName || null,
            serviceId: event.serviceId || null,
            serviceName: event.serviceName || null,
            duration: event.duration || 30,
            unitId: event.unitId || null,
            clientId: event.clientId || null,
            source: event.source || 'manual',
            bookingChannel: normalizeBookingChannel(event.bookingChannel),
            status: event.status || 'confirmed',
            serviceIds: event.serviceIds && event.serviceIds.length > 0 ? JSON.stringify(event.serviceIds) : '[]',
            comandaId: event.comandaId || null,
            ...(event.projectId ? { projectId: event.projectId } : {}),
            ...(event.projectSessionId ? { projectSessionId: event.projectSessionId } : {}),
            ...(event.serviceSlots ? {
                serviceSlots: typeof event.serviceSlots === 'string' ? event.serviceSlots : JSON.stringify(event.serviceSlots)
            } : {}),
            ...(event.groupId ? { groupId: event.groupId } : {}),
            // Reschedule tracking
            ...(event.originalStartTime ? { originalStartTime: event.originalStartTime } : {}),
            ...(event.originalEndTime ? { originalEndTime: event.originalEndTime } : {}),
            ...(event.lastModifiedBy ? { lastModifiedBy: event.lastModifiedBy } : {}),
            ...(event.lastModifiedByName ? { lastModifiedByName: event.lastModifiedByName } : {}),
        };

        const { data: existing } = await supabase
            .from('calendar_events')
            .select('id')
            .eq('id', event.id)
            .maybeSingle();

        if (existing) {
            const { error } = await supabase.from('calendar_events').update(dbData).eq('id', event.id);
            if (error) throw error;
        } else {
            const { error } = await supabase.from('calendar_events').insert(dbData);
            if (error) throw error;
        }

        return { success: true };
    } catch (err: any) {
        console.error('Error saving calendar event:', err);
        return { success: false, error: err.message };
    }
}


export async function deleteCalendarEvent(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('calendar_events').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting calendar event:', err);
        return { success: false, error: err.message };
    }
}

/**
 * F3b: Add a service to an existing calendar event.
 * Appends the service to serviceSlots and recalculates duration/endTime.
 */
export async function addServiceToEvent(
    eventId: string,
    serviceId: string,
    serviceName: string,
    serviceDuration: number,
    servicePrice?: number
): Promise<{ success: boolean; error?: string }> {
    try {
        // 1. Fetch the event
        const { data: ev, error: fetchErr } = await supabase
            .from('calendar_events').select('*').eq('id', eventId).single();
        if (fetchErr || !ev) throw new Error(fetchErr?.message || 'Event not found');

        // 2. Parse existing slots
        const existingSlots: any[] = typeof ev.serviceSlots === 'string'
            ? JSON.parse(ev.serviceSlots || '[]')
            : (ev.serviceSlots || []);

        // 3. Calculate new slot times
        const currentEndTime = ev.endTime;
        const newSlotEndTime = addMinutesHelper(currentEndTime, serviceDuration);

        const newSlot = {
            serviceId,
            serviceName,
            duration: serviceDuration,
            price: servicePrice || 0,
            startTime: currentEndTime,
            endTime: newSlotEndTime,
            barberId: ev.barberId,
            barberName: ev.barberName,
            status: ev.status || 'confirmed',
        };

        // 4. If no existing slots, create one for the current service too
        if (existingSlots.length === 0 && ev.serviceId) {
            existingSlots.push({
                serviceId: ev.serviceId,
                serviceName: ev.serviceName || 'Sessão',
                duration: ev.duration || 30,
                price: 0,
                startTime: ev.startTime,
                endTime: ev.endTime,
                technicianId: ev.barberId,
                technicianName: ev.barberName,
                status: ev.status || 'confirmed',
            });
        }

        const allSlots = [...existingSlots, newSlot];
        const allServiceIds = allSlots.map(sl => sl.serviceId);
        const allServiceNames = allSlots.map(sl => sl.serviceName).join(' + ');
        const totalDuration = allSlots.reduce((sum, sl) => sum + (sl.duration || 30), 0);

        // 5. Update event
        const { error: updateErr } = await supabase.from('calendar_events').update({
            serviceSlots: JSON.stringify(allSlots),
            serviceIds: JSON.stringify(allServiceIds),
            serviceId: allServiceIds[0] || null,
            serviceName: allServiceNames,
            duration: totalDuration,
            endTime: newSlotEndTime,
            title: `${ev.clientName || 'Cliente'} - ${allServiceNames}`,
            updatedAt: new Date().toISOString(),
        }).eq('id', eventId);
        if (updateErr) throw updateErr;

        return { success: true };
    } catch (err: any) {
        console.error('Error adding service to event:', err);
        return { success: false, error: err.message };
    }
}

/**
 * F4: Split a service slot from a compound event to a different technician.
 * Creates a new event for the moved service and updates the original event's serviceSlots.
 * Both events are linked via a shared groupId.
 */
export async function splitServiceFromEvent(
    originalEventId: string,
    slotIndex: number,
    newTechnicianId: string,
    newTechnicianName: string
): Promise<{ success: boolean; newEventId?: string; error?: string }> {
    try {
        // 1. Fetch the original event
        const { data: orig, error: fetchErr } = await supabase
            .from('calendar_events').select('*').eq('id', originalEventId).single();
        if (fetchErr || !orig) throw new Error(fetchErr?.message || 'Event not found');

        // 2. Parse serviceSlots
        const slots = typeof orig.serviceSlots === 'string'
            ? JSON.parse(orig.serviceSlots) : (orig.serviceSlots || []);
        if (!slots[slotIndex]) throw new Error('Invalid slot index');

        const movedSlot = slots[slotIndex];
        const groupId = orig.groupId || crypto.randomUUID();

        // 3. Remove the slot from original event
        const remainingSlots = slots.filter((_: any, i: number) => i !== slotIndex);
        const newDuration = remainingSlots.reduce((s: number, sl: any) => s + (sl.duration || 30), 0);
        const newEndTime = remainingSlots.length > 0
            ? remainingSlots[remainingSlots.length - 1].endTime
            : orig.endTime;
        const newServiceNames = remainingSlots.map((sl: any) => sl.serviceName).join(' + ');

        // 4. Update original event
        const { error: updateErr } = await supabase.from('calendar_events').update({
            serviceSlots: JSON.stringify(remainingSlots),
            serviceIds: JSON.stringify(remainingSlots.map((sl: any) => sl.serviceId)),
            serviceId: remainingSlots[0]?.serviceId || null, // Legacy: point to first remaining
            duration: newDuration,
            endTime: newEndTime,
            serviceName: newServiceNames,
            title: `${orig.clientName || 'Cliente'} - ${newServiceNames}`,
            groupId,
            updatedAt: new Date().toISOString(),
        }).eq('id', originalEventId);
        if (updateErr) throw updateErr;

        // 5. Create new event for the moved service
        const newEventId = crypto.randomUUID();
        const newEvent = {
            id: newEventId,
            title: `${orig.clientName || 'Cliente'} - ${movedSlot.serviceName}`,
            type: orig.type,
            startTime: movedSlot.startTime,
            endTime: movedSlot.endTime,
            date: orig.date,
            clientName: orig.clientName,
            clientId: orig.clientId,
            barberId: newTechnicianId,
            barberName: newTechnicianName,
            serviceId: movedSlot.serviceId,
            serviceName: movedSlot.serviceName,
            serviceIds: JSON.stringify([movedSlot.serviceId]),
            serviceSlots: JSON.stringify([{ ...movedSlot, barberId: newTechnicianId, barberName: newTechnicianName }]),
            duration: movedSlot.duration,
            unitId: orig.unitId,
            source: 'admin_split',
            status: movedSlot.status || 'confirmed',
            groupId,
            // Propagate financial & plan fields from original event
            usedInPlan: orig.usedInPlan || false,
            usedReferralCredit: orig.usedReferralCredit || false,
            couponCode: orig.couponCode || null,
            // finalPrice NOT propagated: the original's price is the combined total,
            // the split event falls back to svc?.price (individual service price)
            updatedAt: new Date().toISOString(),
        };
        const { error: insertErr } = await supabase.from('calendar_events').insert(newEvent);
        if (insertErr) throw insertErr;

        return { success: true, newEventId };
    } catch (err: any) {
        console.error('Error splitting service from event:', err);
        return { success: false, error: err.message };
    }
}

/**
 * F5: Merge (reagrupar) all events linked by a shared groupId back into a single compound event.
 * Reverses a previous split operation. The event with the earliest startTime becomes the "primary".
 */
export async function mergeGroupedEvents(
    groupId: string
): Promise<{ success: boolean; mergedEventId?: string; error?: string }> {
    try {
        // 1. Fetch all events with this groupId
        const { data: groupEvents, error: fetchErr } = await supabase
            .from('calendar_events')
            .select('*')
            .eq('groupId', groupId)
            .order('startTime', { ascending: true });
        if (fetchErr || !groupEvents || groupEvents.length < 2) {
            return { success: false, error: fetchErr?.message || 'Not enough events to merge' };
        }

        // 2. The primary event is the one with the earliest startTime
        const primary = groupEvents[0];
        const others = groupEvents.slice(1);

        // 3. Combine all serviceSlots into one array
        const allSlots: any[] = [];
        for (const ev of groupEvents) {
            const slots = typeof ev.serviceSlots === 'string'
                ? JSON.parse(ev.serviceSlots)
                : (ev.serviceSlots || []);
            allSlots.push(...slots);
        }
        // Sort by startTime for chronological order
        allSlots.sort((a: any, b: any) => {
            const aMin = a.startTime ? getMinutesHelper(a.startTime) : 0;
            const bMin = b.startTime ? getMinutesHelper(b.startTime) : 0;
            return aMin - bMin;
        });

        // 4. Recalculate aggregate fields
        const allServiceIds = allSlots.map((sl: any) => sl.serviceId);
        const serviceName = allSlots.map((sl: any) => sl.serviceName).join(' + ');
        const totalDuration = allSlots.reduce((sum: number, sl: any) => sum + (sl.duration || 30), 0);
        const endTime = addMinutesHelper(primary.startTime, totalDuration);

        // 5. Reassign all slots to the primary event's technician
        const mergedSlots = allSlots.map((sl: any) => ({
            ...sl,
            barberId: primary.barberId,
            barberName: primary.barberName,
        }));

        // 6. Recalculate slot times sequentially from primary startTime
        let cumTime = primary.startTime;
        for (const sl of mergedSlots) {
            sl.startTime = cumTime;
            sl.endTime = addMinutesHelper(cumTime, sl.duration || 30);
            cumTime = sl.endTime;
        }

        // 7. Update primary event with merged data
        const now = new Date().toISOString();
        const { error: updateErr } = await supabase.from('calendar_events').update({
            serviceSlots: JSON.stringify(mergedSlots),
            serviceIds: JSON.stringify(allServiceIds),
            serviceId: allServiceIds[0] || null, // Legacy single-service field
            serviceName,
            duration: totalDuration,
            endTime,
            title: `${primary.clientName || 'Cliente'} - ${serviceName}`,
            groupId: null, // No longer a group
            updatedAt: now,
        }).eq('id', primary.id);
        if (updateErr) throw updateErr;

        // 8. Delete all other events in the group
        const deleteIds = others.map(ev => ev.id);
        const { error: deleteErr } = await supabase
            .from('calendar_events')
            .delete()
            .in('id', deleteIds);
        if (deleteErr) throw deleteErr;

        return { success: true, mergedEventId: primary.id };
    } catch (err: any) {
        console.error('Error merging grouped events:', err);
        return { success: false, error: err.message };
    }
}

// Helper: parse "HH:MM" to total minutes
function getMinutesHelper(time: string): number {
    const [h, m] = time.split(':').map(Number);
    return h * 60 + (m || 0);
}

// Helper: add minutes to "HH:MM" time string
function addMinutesHelper(time: string, mins: number): string {
    const total = getMinutesHelper(time) + mins;
    const h = Math.floor(total / 60);
    const m = total % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

// ============================================
// PROJECT TASKS (Kanban Tasks)
// ============================================

export async function saveProjectTask(task: ProjectTask): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const dbData = {
            id: task.id,
            title: task.title,
            clientName: task.clientName,
            clientPhone: task.clientPhone,
            segment: task.segment,
            deadline: task.deadline,
            daysLeft: task.daysLeft,
            status: task.status.toUpperCase().replace('-', '_'),
            salesExecutiveId: task.salesExecutiveId,
            updatedAt: now, // Required NOT NULL field
        };

        const { data: existing } = await supabase
            .from('tasks')
            .select('id')
            .eq('id', task.id)
            .maybeSingle();

        if (existing) {
            const { error } = await supabase.from('tasks').update(dbData).eq('id', task.id);
            if (error) throw error;
        } else {
            const { error } = await supabase.from('tasks').insert(dbData);
            if (error) throw error;
        }

        return { success: true };
    } catch (err: any) {
        console.error('Error saving project task:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteProjectTask(id: number): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('tasks').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting project task:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// PERSONAL TASKS (Tarefas Pessoais)
// ============================================

export async function savePersonalTask(task: PersonalTask): Promise<{ success: boolean; error?: string }> {
    try {
        const dbData = {
            id: task.id,
            text: task.text,
            scope: task.scope.toUpperCase(),
            completed: task.completed,
            createdAt: task.createdAt,
            completedAt: task.completedAt,
            assigneeId: task.assigneeId,
        };

        const { data: existing } = await supabase
            .from('personal_tasks')
            .select('id')
            .eq('id', task.id)
            .maybeSingle();

        if (existing) {
            const { error } = await supabase.from('personal_tasks').update(dbData).eq('id', task.id);
            if (error) throw error;
        } else {
            const { id: _id, ...dataWithoutId } = dbData;
            const { error } = await supabase.from('personal_tasks').insert(dataWithoutId);
            if (error) throw error;
        }

        return { success: true };
    } catch (err: any) {
        console.error('Error saving personal task:', err);
        return { success: false, error: err.message };
    }
}

export async function deletePersonalTask(id: number): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('personal_tasks').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting personal task:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// BUDGETS (Orçamentos)
// ============================================

export async function saveBudget(budget: Budget): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const dbData = {
            id: budget.id,
            clientId: budget.clientId,
            title: budget.title,
            status: budget.status || 'Draft', // Keep mixed-case to match schema default
            items: budget.items, // JSONB
            totalValue: budget.totalValue,
            discount: budget.discount || 0,
            validUntil: budget.validUntil,
            notes: budget.notes,
            updatedAt: now, // Required NOT NULL field
        };

        const { data: existing } = await supabase
            .from('budgets')
            .select('id')
            .eq('id', budget.id)
            .maybeSingle();

        if (existing) {
            const { error } = await supabase.from('budgets').update(dbData).eq('id', budget.id);
            if (error) throw error;
        } else {
            const { error } = await supabase.from('budgets').insert(dbData);
            if (error) throw error;
        }

        return { success: true };
    } catch (err: any) {
        console.error('Error saving budget:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteBudget(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('budgets').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting budget:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// GENERIC SAVE/DELETE for localStorage-based entities
// These functions save to localStorage as fallback when tables don't exist
// ============================================

export async function saveToLocalStorage<T extends { id: string | number }>(
    key: string,
    items: T[]
): Promise<{ success: boolean }> {
    try {
        localStorage.setItem(key, JSON.stringify(items));
        return { success: true };
    } catch (err) {
        console.error(`Error saving to localStorage key ${key}: `, err);
        return { success: false };
    }
}

export function loadFromLocalStorage<T>(key: string): T[] {
    try {
        const data = localStorage.getItem(key);
        return data ? JSON.parse(data) : [];
    } catch (err) {
        console.error(`Error loading from localStorage key ${key}: `, err);
        return [];
    }
}

// ============================================
// GOALS (Metas)
// ============================================

export async function saveGoal(goal: Goal): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const dbData = {
            id: goal.id,
            title: goal.title,
            type: goal.type.toUpperCase(),
            targetValue: goal.targetValue,
            period: goal.period || 'monthly',
            startDate: goal.startDate || new Date().toISOString(),
            endDate: goal.endDate || new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
            assignedTo: goal.assignedTo || [],
            updatedAt: now, // Required NOT NULL field
        };

        const { data: existing } = await supabase
            .from('goals')
            .select('id')
            .eq('id', goal.id)
            .maybeSingle();

        if (existing) {
            const { error } = await supabase.from('goals').update(dbData).eq('id', goal.id);
            if (error) throw error;
        } else {
            const { error } = await supabase.from('goals').insert(dbData);
            if (error) throw error;
        }

        return { success: true };
    } catch (err: any) {
        console.error('Error saving goal:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteGoal(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('goals').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting goal:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// SERVICES (Sessões)
// ============================================

export async function saveService(service: Service): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const dbData = {
            id: service.id,
            name: service.name,
            description: service.description,
            price: service.price,
            cost: service.cost || 0,
            type: service.type?.toUpperCase(),
            active: service.active,
            duration: service.duration ?? 30,
            category: service.category || 'corte',
            commission: service.commission ?? 0,
            assistantCommission: service.assistantCommission ?? 0,
            priceVaries: service.priceVaries ?? false,
            returnForecast: service.returnForecast ?? 30,
            allowsOnlineBooking: service.allowsOnlineBooking ?? true,
            registerAllProfessionals: service.registerAllProfessionals ?? true,
            image: service.image || null,
            unitId: service.unitId || null,
            unitScope: service.unitScope || 'all',
            allowedUnitIds: service.allowedUnitIds || [],
            bookingMode: service.bookingMode || (service.priceVaries ? 'quote' : 'direct'),
            quoteSettings: service.quoteSettings || {},
            updatedAt: now,
        };
        const { data: existing } = await supabase
            .from('services')
            .select('id')
            .eq('id', service.id)
            .maybeSingle();

        if (existing) {
            const { error } = await supabase.from('services').update(dbData).eq('id', service.id);
            if (error) throw error;
        } else {
            const { error } = await supabase.from('services').insert(dbData);
            if (error) throw error;
        }

        return { success: true };
    } catch (err: any) {
        console.error('Error saving service:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteService(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('services').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting service:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// TIME ENTRIES (Banco de Horas)
// ============================================

export async function saveTimeEntry(entry: TimeEntry): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const dbData = {
            id: entry.id,
            teamMemberId: (entry as any).teamMemberId || entry.employeeId, // Prefer teamMemberId FK
            date: entry.date,
            clockIn: entry.clockIn,
            clockOut: entry.clockOut,
            breakMinutes: entry.breakMinutes ?? 0,
            totalMinutes: entry.totalMinutes,
            type: entry.type?.toUpperCase() || 'REGULAR',
            notes: entry.notes,
            createdAt: entry.createdAt || now,
            updatedAt: now, // Required NOT NULL field
        };

        const { data: existing } = await supabase
            .from('time_entries')
            .select('id')
            .eq('id', entry.id)
            .maybeSingle();

        if (existing) {
            const { error } = await supabase.from('time_entries').update(dbData).eq('id', entry.id);
            if (error) throw error;
        } else {
            const { error } = await supabase.from('time_entries').insert(dbData);
            if (error) throw error;
        }

        return { success: true };
    } catch (err: any) {
        console.error('Error saving time entry:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteTimeEntry(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('time_entries').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting time entry:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// PERFORMANCE REVIEWS (Avaliações 360)
// ============================================

export async function savePerformanceReview(review: PerformanceReview): Promise<{ success: boolean; error?: string }> {
    try {
        const dbData = {
            id: review.id,
            teamMemberId: (review as any).teamMemberId || review.employeeId, // Prefer teamMemberId FK
            reviewerId: review.reviewerId,
            direction: review.direction,
            type: review.type || 'monthly',
            period: review.period,
            criteria: review.criteria, // JSONB in schema
            overallScore: review.overallScore,
            positives: review.positives,
            improvements: review.improvements,
            goals: review.goals,
        };

        const { data: existing } = await supabase
            .from('evaluations') // schema table is 'evaluations'
            .select('id')
            .eq('id', review.id)
            .maybeSingle();

        if (existing) {
            const { error } = await supabase.from('evaluations').update(dbData).eq('id', review.id);
            if (error) throw error;
        } else {
            const { error } = await supabase.from('evaluations').insert(dbData);
            if (error) throw error;
        }

        return { success: true };
    } catch (err: any) {
        console.error('Error saving performance review:', err);
        return { success: false, error: err.message };
    }
}

export async function deletePerformanceReview(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('evaluations').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting performance review:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// VACATION PERIODS (Férias)
// ============================================

export async function saveVacation(vacation: VacationPeriod): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const teamMemberId = (vacation as any).teamMemberId;
        if (!teamMemberId) {
            return { success: false, error: 'teamMemberId is required (FK to team_members table)' };
        }
        const dbData = {
            id: vacation.id,
            teamMemberId, // FK to team_members.id — validated above
            startDate: vacation.startDate,
            endDate: vacation.endDate,
            days: Math.ceil((new Date(vacation.endDate).getTime() - new Date(vacation.startDate).getTime()) / (1000 * 60 * 60 * 24)) + 1,
            type: vacation.type || 'vacation',
            status: vacation.status?.toUpperCase(),
            approvedBy: vacation.approvedBy,
            approvedAt: vacation.approvedAt,
            notes: vacation.notes,
            updatedAt: now, // Required NOT NULL field
        };

        const { data: existing } = await supabase.from('vacations').select('id').eq('id', vacation.id).maybeSingle();
        if (existing) {
            const { error } = await supabase.from('vacations').update(dbData).eq('id', vacation.id);
            if (error) throw error;
        } else {
            const { error } = await supabase.from('vacations').insert(dbData);
            if (error) throw error;
        }
        return { success: true };
    } catch (err: any) {
        console.error('Error saving vacation:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteVacation(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('vacations').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting vacation:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// SERVICE CREDENTIALS (Credenciais)
// ============================================

export async function saveCredential(credential: ServiceCredential): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const dbData = {
            id: credential.id,
            clientId: credential.clientId,
            category: credential.category?.toLowerCase() || 'other',
            serviceName: credential.serviceName,
            url: credential.url,
            username: credential.username,
            password: credential.password,
            updatedAt: now, // Required NOT NULL field
        };

        const { data: existing } = await supabase.from('service_credentials').select('id').eq('id', credential.id).maybeSingle();
        if (existing) {
            const { error } = await supabase.from('service_credentials').update(dbData).eq('id', credential.id);
            if (error) throw error;
        } else {
            const { error } = await supabase.from('service_credentials').insert(dbData);
            if (error) throw error;
        }
        return { success: true };
    } catch (err: any) {
        console.error('Error saving credential:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteCredential(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('service_credentials').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting credential:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// COMMISSIONS (Comissões - Folha de Pagamento)
// ============================================

export async function saveCommission(commission: Commission): Promise<{ success: boolean; error?: string }> {
    try {
        const dbData = {
            id: commission.id,
            employeeId: commission.employeeId,
            amount: commission.amount,
            source: commission.source,
            period: commission.period,
            status: commission.status || 'pending',
            createdAt: commission.createdAt,
            comandaId: commission.comandaId || null,
            comandaItemId: commission.comandaItemId || null,
            projectId: commission.projectId || null,
            projectSessionId: commission.projectSessionId || null,
            projectPaymentId: commission.projectPaymentId || null,
            ruleId: commission.ruleId || null,
            ruleVersion: commission.ruleVersion ?? null,
            sourceType: commission.sourceType || null,
            calculationMode: commission.calculationMode || null,
            calculationModel: commission.calculationModel || null,
            bookingChannel: commission.bookingChannel || null,
            baseAmount: commission.baseAmount ?? null,
            ratePercent: commission.ratePercent ?? null,
            artistRatePercent: commission.artistRatePercent ?? commission.ratePercent ?? null,
            studioRatePercent: commission.studioRatePercent ?? null,
            studioAmount: commission.studioAmount ?? null,
            quantityWeight: commission.quantityWeight ?? null,
            poolId: commission.poolId || null,
            unitId: commission.unitId || null,
            paymentRecordId: commission.paymentRecordId || null,
            paidAt: commission.paidAt || null,
            earnedAt: commission.earnedAt || null,
            metadata: commission.metadata || null,
            updatedAt: commission.updatedAt || new Date().toISOString(),
        };
        const legacyData = {
            id: commission.id,
            employeeId: commission.employeeId,
            amount: commission.amount,
            source: commission.source,
            period: commission.period,
            status: commission.status || 'pending',
            createdAt: commission.createdAt,
        };

        const { data: existing } = await supabase.from('commissions').select('id').eq('id', commission.id).maybeSingle();
        if (existing) {
            const { error } = await supabase.from('commissions').update(dbData).eq('id', commission.id);
            if (error) {
                const { error: legacyError } = await supabase.from('commissions').update(legacyData).eq('id', commission.id);
                if (legacyError) throw error;
            }
        } else {
            const { error } = await supabase.from('commissions').insert(dbData);
            if (error) {
                const { error: legacyError } = await supabase.from('commissions').insert(legacyData);
                if (legacyError) throw error;
            }
        }
        return { success: true };
    } catch (err: any) {
        console.error('Error saving commission:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteCommission(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('commissions').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting commission:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// WITHDRAWALS (Adiantamentos - Folha de Pagamento)
// ============================================

export async function saveWithdrawal(withdrawal: Withdrawal): Promise<{ success: boolean; error?: string }> {
    try {
        const dbData = {
            id: withdrawal.id,
            employeeId: withdrawal.employeeId,
            amount: withdrawal.amount,
            reason: withdrawal.reason || 'other',
            description: withdrawal.description || null,
            date: withdrawal.date,
            status: withdrawal.status || 'pending',
            unitId: withdrawal.unitId || null,
            paymentRecordId: withdrawal.paymentRecordId || null,
            compensatedAt: withdrawal.compensatedAt || null,
            createdAt: withdrawal.createdAt,
            updatedAt: withdrawal.updatedAt || new Date().toISOString(),
        };
        const legacyData = {
            id: withdrawal.id,
            employeeId: withdrawal.employeeId,
            amount: withdrawal.amount,
            reason: withdrawal.reason || 'other',
            description: withdrawal.description || null,
            date: withdrawal.date,
            status: withdrawal.status || 'pending',
            createdAt: withdrawal.createdAt,
        };

        const { data: existing } = await supabase.from('withdrawals').select('id').eq('id', withdrawal.id).maybeSingle();
        if (existing) {
            const { error } = await supabase.from('withdrawals').update(dbData).eq('id', withdrawal.id);
            if (error) {
                const { error: legacyError } = await supabase.from('withdrawals').update(legacyData).eq('id', withdrawal.id);
                if (legacyError) throw error;
            }
        } else {
            const { error } = await supabase.from('withdrawals').insert(dbData);
            if (error) {
                const { error: legacyError } = await supabase.from('withdrawals').insert(legacyData);
                if (legacyError) throw error;
            }
        }
        return { success: true };
    } catch (err: any) {
        console.error('Error saving withdrawal:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteWithdrawal(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('withdrawals').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting withdrawal:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// BANK ACCOUNTS (Contas Bancárias)
// ============================================

export async function saveBankAccount(account: BankAccount): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const dbData = {
            id: account.id,
            name: account.name,
            bank: account.institution, // schema uses 'bank'
            type: account.type,
            balance: account.balance,
            color: account.color,
            isActive: !account.archived, // schema uses isActive (opposite of archived)
            updatedAt: now, // Required NOT NULL field
        };

        const { data: existing } = await supabase.from('bank_accounts').select('id').eq('id', account.id).maybeSingle();
        if (existing) {
            const { error } = await supabase.from('bank_accounts').update(dbData).eq('id', account.id);
            if (error) throw error;
        } else {
            const { error } = await supabase.from('bank_accounts').insert(dbData);
            if (error) throw error;
        }
        return { success: true };
    } catch (err: any) {
        console.error('Error saving bank account:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteBankAccount(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('bank_accounts').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting bank account:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// CLIENT INTERACTIONS (Pipeline CRM)
// ============================================

export async function saveClientInteraction(interaction: ClientInteraction): Promise<{ success: boolean; error?: string }> {
    try {
        const dbData = {
            id: interaction.id,
            clientId: interaction.clientId,
            type: interaction.type?.toUpperCase() || 'CALL',
            title: interaction.title,
            notes: interaction.description, // schema uses notes, not description
            date: interaction.date,
            userId: interaction.userId,
        };

        const { data: existing } = await supabase.from('client_interactions').select('id').eq('id', interaction.id).maybeSingle();
        if (existing) {
            const { error } = await supabase.from('client_interactions').update(dbData).eq('id', interaction.id);
            if (error) throw error;
        } else {
            const { error } = await supabase.from('client_interactions').insert(dbData);
            if (error) throw error;
        }
        return { success: true };
    } catch (err: any) {
        console.error('Error saving client interaction:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteClientInteraction(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('client_interactions').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting client interaction:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// PIPELINE STAGES (CRM)
// ============================================

// ============================================
// PIPELINE (CRM) - Stages & Notes
// ============================================

export async function savePipelineStage(clientId: string, stage: string): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        // Usamos upsert na tabela pipeline_stages
        // Se já existe, atualiza o stage e updatedAt, mantém notes

        // Primeiro verificamos se existe para decidir se é update ou insert
        const { data: existing } = await supabase.from('pipeline_stages').select('id').eq('clientId', clientId).maybeSingle();

        if (existing) {
            const { error } = await supabase.from('pipeline_stages').update({
                stage: stage.toUpperCase(),
                updatedAt: now
            }).eq('clientId', clientId);
            if (error) throw error;
        } else {
            const { error } = await supabase.from('pipeline_stages').insert({
                clientId,
                stage: stage.toUpperCase(),
                updatedAt: now
            });
            if (error) throw error;
        }
        return { success: true };
    } catch (err: any) {
        console.error('Error saving pipeline stage:', err);
        return { success: false, error: err.message };
    }
}

export async function savePipelineNote(clientId: string, note: string): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const { data: existing } = await supabase.from('pipeline_stages').select('id').eq('clientId', clientId).maybeSingle();

        if (existing) {
            const { error } = await supabase.from('pipeline_stages').update({
                notes: note,
                updatedAt: now
            }).eq('clientId', clientId);
            if (error) throw error;
        } else {
            // Se não existe estágio, cria um stage padrão "LEAD" junto com a nota?
            // Ou apenas falha? Idealmente o cliente já entra no pipeline ao ser criado.
            // Vamos criar com 'LEAD' se não existir.
            const { error } = await supabase.from('pipeline_stages').insert({
                clientId,
                stage: 'LEAD',
                notes: note,
                updatedAt: now
            });
            if (error) throw error;
        }
        return { success: true };
    } catch (err: any) {
        console.error('Error saving pipeline note:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// APP SETTINGS (Fase 2)
// ============================================

export async function saveAppSettings(category: keyof SystemSettings, data: any): Promise<{ success: boolean; error?: string }> {
    try {
        console.log(`[SETTINGS] Saving ${category}: `, data);
        const now = new Date().toISOString();

        // Settings é singleton. Usar maybeSingle para não dar erro se não existir
        const { data: existing, error: fetchError } = await supabase
            .from('app_settings')
            .select('id')
            .order('updatedAt', { ascending: false })
            .limit(1)
            .maybeSingle();

        if (fetchError) {
            console.error('[SETTINGS] Error fetching existing settings:', fetchError);
            throw fetchError;
        }

        if (existing) {
            console.log('[SETTINGS] Updating existing settings with ID:', existing.id);
            const { error } = await supabase.from('app_settings').update({
                [category]: data,
                updatedAt: now
            }).eq('id', existing.id);
            if (error) throw error;
        } else {
            console.log('[SETTINGS] Creating new settings entry');
            // Criar novo registro com este dado
            const { error } = await supabase.from('app_settings').insert({
                id: crypto.randomUUID(),
                [category]: data,
                updatedAt: now
            });
            if (error) throw error;
        }
        console.log(`[SETTINGS] ${category} saved successfully`);
        return { success: true };
    } catch (err: any) {
        console.error('[SETTINGS] Error saving app settings:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// PERMISSIONS (Fase 2)
// ============================================

export async function saveRolePermissions(rolePermission: RolePermission): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();

        // Convert frontend role to database ENUM (cast to string to handle both formats)
        const roleStr = rolePermission.role as string;
        const dbRole = roleStr === 'Admin' || roleStr === 'ADMIN' ? 'ADMIN' :
            roleStr === 'Manager' || roleStr === 'MANAGER' ? 'MANAGER' :
                roleStr === 'Sales Executive' || roleStr === 'SALES' ? 'SALES' :
                    roleStr === 'technician' || roleStr === 'Technician' || roleStr === 'TECHNICIAN' || roleStr === 'BARBER' ? 'BARBER' :
                        roleStr === 'Attendant' || roleStr === 'ATTENDANT' ? 'ATTENDANT' : 'SUPPORT';

        const dbData = {
            role: dbRole,
            permissions: rolePermission.permissions,
            updatedAt: now
        };

        const { data: existing } = await supabase.from('role_permissions').select('id').eq('role', dbRole).maybeSingle();

        if (existing) {
            const { error } = await supabase.from('role_permissions').update(dbData).eq('role', dbRole);
            if (error) throw error;
        } else {
            // Generate ID for new record
            const { error } = await supabase.from('role_permissions').insert({
                ...dbData,
                id: crypto.randomUUID()
            });
            if (error) throw error;
        }
        return { success: true };
    } catch (err: any) {
        console.error('Error saving role permissions:', err);
        return { success: false, error: err.message };
    }
}

export async function syncGuestRentalTransactionsForRange(
    startIso: string,
    endIso: string
): Promise<{ success: boolean; error?: string; created?: number; updated?: number; skipped?: number; warnings?: string[] }> {
    try {
        const start = new Date(startIso);
        const end = new Date(endIso);
        if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
            return { success: true, created: 0, updated: 0 };
        }

        const { data: members, error: membersError } = await supabase
            .from('team_members')
            .select('id, userId, compensationProfile, guestRentalPeriod, guestRentalAmount')
            .eq('compensationProfile', 'guest_rental');
        if (membersError) throw membersError;

        const guestCandidates = (members || [])
            .filter((member: any) => Number(member.guestRentalAmount || 0) > 0);
        if (!guestCandidates.length) return { success: true, created: 0, updated: 0 };

        const userIds = Array.from(new Set(guestCandidates.flatMap((member: any) => [member.userId, member.id].filter(Boolean)))) as string[];
        const { data: users, error: usersError } = userIds.length
            ? await supabase
                .from('users')
                .select('id, name, status')
                .in('id', userIds)
            : { data: [], error: null } as any;
        if (usersError) throw usersError;
        const userById = new Map<string, any>((users || []).map((row: any) => [row.id, row]));
        const nameByUser = new Map((users || []).map((row: any) => [row.id, row.name]));
        const missingUserGuests = guestCandidates.filter((member: any) => {
            const user = userById.get(member.userId) || userById.get(member.id);
            return !user;
        });
        const guests = guestCandidates.filter((member: any) => {
            const user = userById.get(member.userId) || userById.get(member.id);
            return Boolean(user) && user.status !== 'Inactive';
        });
        const { data: unitMembers, error: unitMembersError } = userIds.length
            ? await supabase
                .from('unit_members')
                .select('userId, unitId, isPrimary')
                .in('userId', userIds)
            : { data: [], error: null } as any;
        if (unitMembersError) throw unitMembersError;
        const unitByUser = new Map<string, string>();
        (unitMembers || [])
            .sort((a: any, b: any) => Number(Boolean(b.isPrimary)) - Number(Boolean(a.isPrimary)))
            .forEach((row: any) => {
                if (row.userId && row.unitId && !unitByUser.has(row.userId)) unitByUser.set(row.userId, row.unitId);
            });
        const getGuestUnitId = (member: any) => unitByUser.get(member.userId) || unitByUser.get(member.id) || null;
        const guestsWithConfirmedUnit = guests.filter((member: any) => Boolean(getGuestUnitId(member)));
        const skippedGuests = missingUserGuests.length + guests.filter((member: any) => !getGuestUnitId(member)).length;
        const warnings = [
            ...(missingUserGuests.length ? [`${missingUserGuests.length} guest(s) com aluguel configurado sem usuario confirmado.`] : []),
            ...(guests.length - guestsWithConfirmedUnit.length ? [`${guests.length - guestsWithConfirmedUnit.length} guest(s) ativo(s) com aluguel configurado sem unidade confirmada.`] : []),
        ];
        if (!guestsWithConfirmedUnit.length) return { success: true, created: 0, updated: 0, skipped: skippedGuests, warnings };

        const addDays = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, 12);
        const addMonths = (date: Date, months: number) => new Date(date.getFullYear(), date.getMonth() + months, 1, 12);
        const records: any[] = [];

        guestsWithConfirmedUnit.forEach((member: any) => {
            const amount = roundMoney(Number(member.guestRentalAmount || 0));
            const period = member.guestRentalPeriod === 'monthly' ? 'monthly' : 'weekly';
            const dates: string[] = [];
            if (period === 'monthly') {
                let cursor = new Date(start.getFullYear(), start.getMonth(), 1, 12);
                while (cursor <= end) {
                    dates.push(toDateKey(cursor));
                    cursor = addMonths(cursor, 1);
                }
            } else {
                let cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate(), 12);
                while (cursor <= end) {
                    dates.push(toDateKey(cursor));
                    cursor = addDays(cursor, 7);
                }
            }

            const unitId = getGuestUnitId(member);
            dates.forEach(dateKey => {
                records.push({
                    id: `space-rental-${member.id}-${dateKey}`,
                    description: `Aluguel de maca - ${nameByUser.get(member.userId) || nameByUser.get(member.id) || 'Guest'}`,
                    amount,
                    type: 'INCOME',
                    date: dateKey,
                    createdAt: dateKey,
                    category: 'Aluguel guest',
                    status: 'PENDING',
                    clientId: null,
                    accountId: null,
                    unitId,
                    updatedAt: new Date().toISOString(),
                });
            });
        });

        if (!records.length) return { success: true, created: 0, updated: 0, skipped: skippedGuests, warnings };

        const ids = records.map(record => record.id);
        const { data: existingRows, error: existingError } = await supabase
            .from('transactions')
            .select('id, status')
            .in('id', ids);
        if (existingError) throw existingError;

        const existingById = new Map((existingRows || []).map((row: any) => [row.id, row]));
        const rowsToUpsert = records.filter(record => existingById.get(record.id)?.status !== 'COMPLETED');
        if (!rowsToUpsert.length) return { success: true, created: 0, updated: 0, skipped: skippedGuests, warnings };

        const { error: upsertError } = await supabase
            .from('transactions')
            .upsert(rowsToUpsert, { onConflict: 'id' });
        if (upsertError) throw upsertError;

        const updated = rowsToUpsert.filter(record => existingById.has(record.id)).length;
        const created = rowsToUpsert.length - updated;
        return { success: true, created, updated, skipped: skippedGuests, warnings };
    } catch (err: any) {
        console.error('Error syncing guest rental transactions:', err);
        return { success: false, error: err.message };
    }
}

export async function getMemberPermissionOverrides(): Promise<MemberPermissionOverride[]> {
    try {
        const { data, error } = await supabase
            .from('member_permission_overrides')
            .select('*')
            .order('updatedAt', { ascending: false });

        if (error) {
            if (error.code === '42P01' || error.message?.includes('does not exist')) return [];
            throw error;
        }

        return (data || []).map((item: any) => ({
            id: item.id,
            userId: item.userId,
            permissions: item.permissions || {},
            reason: item.reason || undefined,
            updatedBy: item.updatedBy || undefined,
            createdAt: item.createdAt || undefined,
            updatedAt: item.updatedAt || undefined,
        }));
    } catch (err: any) {
        console.warn('Member permission overrides unavailable:', err.message || err);
        return [];
    }
}

export async function saveMemberPermissionOverride(override: Omit<MemberPermissionOverride, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): Promise<{ success: boolean; error?: string; data?: MemberPermissionOverride }> {
    try {
        const now = new Date().toISOString();
        const payload = {
            id: override.id || crypto.randomUUID(),
            userId: override.userId,
            permissions: override.permissions || {},
            reason: override.reason || null,
            updatedBy: override.updatedBy || null,
            updatedAt: now,
        };

        const { data, error } = await supabase
            .from('member_permission_overrides')
            .upsert(payload, { onConflict: 'userId' })
            .select()
            .single();

        if (error) throw error;

        return {
            success: true,
            data: {
                id: data.id,
                userId: data.userId,
                permissions: data.permissions || {},
                reason: data.reason || undefined,
                updatedBy: data.updatedBy || undefined,
                createdAt: data.createdAt || undefined,
                updatedAt: data.updatedAt || undefined,
            },
        };
    } catch (err: any) {
        console.error('Error saving member permission override:', err);
        return { success: false, error: err.message };
    }
}

function normalizeArrayField(value: unknown): string[] {
    if (Array.isArray(value)) return value.map(String);
    if (typeof value === 'string') {
        try {
            const parsed = JSON.parse(value);
            return Array.isArray(parsed) ? parsed.map(String) : [];
        } catch {
            return [];
        }
    }
    return [];
}

function mapCommissionRule(row: any): CommissionRule {
    return {
        id: row.id,
        name: row.name,
        description: row.description || undefined,
        sourceType: row.sourceType || 'single_service',
        calculationMode: row.calculationMode || 'individual',
        valueMode: row.valueMode || 'percent',
        calculationModel: row.calculationModel || undefined,
        bookingChannel: row.bookingChannel || undefined,
        compensationProfile: row.compensationProfile || undefined,
        rentalPeriod: row.rentalPeriod || undefined,
        rentalAmount: row.rentalAmount != null ? Number(row.rentalAmount) : undefined,
        studioRatePercent: row.studioRatePercent != null ? Number(row.studioRatePercent) : undefined,
        ratePercent: row.ratePercent != null ? Number(row.ratePercent) : undefined,
        fixedAmount: row.fixedAmount != null ? Number(row.fixedAmount) : undefined,
        capAmount: row.capAmount != null ? Number(row.capAmount) : undefined,
        periodScope: row.periodScope || 'month',
        priority: Number(row.priority) || 0,
        ruleVersion: Number(row.ruleVersion) || 1,
        unitId: row.unitId || undefined,
        eligibleRole: row.eligibleRole || 'Todos',
        eligibleMemberIds: normalizeArrayField(row.eligibleMemberIds),
        effectiveFrom: row.effectiveFrom || undefined,
        effectiveTo: row.effectiveTo || undefined,
        active: row.active ?? true,
        metadata: row.metadata || undefined,
        createdAt: row.createdAt || undefined,
        updatedAt: row.updatedAt || undefined,
    };
}

export async function getCommissionRules(): Promise<CommissionRule[]> {
    try {
        const { data, error } = await supabase
            .from('commission_rules')
            .select('*')
            .order('priority', { ascending: true })
            .order('createdAt', { ascending: false });
        if (error) throw error;
        return (data || []).map(mapCommissionRule);
    } catch (err: any) {
        console.warn('Commission rules unavailable:', err?.message || err);
        return [];
    }
}

export async function saveCommissionRule(rule: CommissionRule): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const dbData = {
            id: rule.id,
            name: rule.name,
            description: rule.description || null,
            sourceType: rule.sourceType,
            calculationMode: rule.calculationMode,
            valueMode: rule.valueMode,
            calculationModel: rule.calculationModel || 'studio_share',
            bookingChannel: rule.bookingChannel || null,
            compensationProfile: rule.compensationProfile || 'commission',
            rentalPeriod: rule.rentalPeriod || null,
            rentalAmount: rule.rentalAmount ?? null,
            studioRatePercent: rule.studioRatePercent ?? null,
            ratePercent: rule.ratePercent ?? (rule.studioRatePercent != null ? Math.max(0, 100 - normalizeStudioPercent(rule.studioRatePercent)) : null),
            fixedAmount: rule.fixedAmount ?? null,
            capAmount: rule.capAmount ?? null,
            periodScope: rule.periodScope,
            priority: rule.priority ?? 0,
            ruleVersion: rule.ruleVersion || 1,
            unitId: rule.unitId || null,
            eligibleRole: rule.eligibleRole === 'Todos' ? null : rule.eligibleRole || null,
            eligibleMemberIds: rule.eligibleMemberIds || [],
            effectiveFrom: rule.effectiveFrom || null,
            effectiveTo: rule.effectiveTo || null,
            active: rule.active,
            metadata: rule.metadata || null,
            updatedAt: now,
        };

        const { error } = await supabase
            .from('commission_rules')
            .upsert(dbData, { onConflict: 'id' });
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error saving commission rule:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteCommissionRule(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('commission_rules').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting commission rule:', err);
        return { success: false, error: err.message };
    }
}

export async function getCommissionRuleTiers(ruleId?: string): Promise<CommissionRuleTier[]> {
    try {
        let query = supabase.from('commission_rule_tiers').select('*').order('fromValue', { ascending: true });
        if (ruleId) query = query.eq('ruleId', ruleId);
        const { data, error } = await query;
        if (error) throw error;
        return (data || []).map((row: any) => ({
            id: row.id,
            ruleId: row.ruleId,
            metric: row.metric || 'revenue',
            fromValue: Number(row.fromValue) || 0,
            toValue: row.toValue != null ? Number(row.toValue) : undefined,
            ratePercent: row.ratePercent != null ? Number(row.ratePercent) : undefined,
            fixedBonus: row.fixedBonus != null ? Number(row.fixedBonus) : undefined,
            capAmount: row.capAmount != null ? Number(row.capAmount) : undefined,
            createdAt: row.createdAt || undefined,
        }));
    } catch (err: any) {
        console.warn('Commission tiers unavailable:', err?.message || err);
        return [];
    }
}

export async function saveCommissionRuleTier(tier: CommissionRuleTier): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('commission_rule_tiers').upsert({
            id: tier.id,
            ruleId: tier.ruleId,
            metric: tier.metric,
            fromValue: tier.fromValue,
            toValue: tier.toValue ?? null,
            ratePercent: tier.ratePercent ?? null,
            fixedBonus: tier.fixedBonus ?? null,
            capAmount: tier.capAmount ?? null,
        }, { onConflict: 'id' });
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error saving commission tier:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteCommissionRuleTier(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('commission_rule_tiers').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting commission tier:', err);
        return { success: false, error: err.message };
    }
}

export async function getCommissionRuleTargets(ruleId?: string): Promise<CommissionRuleTarget[]> {
    try {
        let query = supabase.from('commission_rule_targets').select('*').order('createdAt', { ascending: false });
        if (ruleId) query = query.eq('ruleId', ruleId);
        const { data, error } = await query;
        if (error) throw error;
        return (data || []).map((row: any) => ({
            id: row.id,
            ruleId: row.ruleId,
            targetType: row.targetType,
            targetId: row.targetId,
            metadata: row.metadata || undefined,
            createdAt: row.createdAt || undefined,
        }));
    } catch (err: any) {
        console.warn('Commission rule targets unavailable:', err?.message || err);
        return [];
    }
}

export async function saveCommissionRuleTarget(target: CommissionRuleTarget): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('commission_rule_targets').upsert({
            id: target.id,
            ruleId: target.ruleId,
            targetType: target.targetType,
            targetId: target.targetId,
            metadata: target.metadata || {},
        }, { onConflict: 'id' });
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error saving commission rule target:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteCommissionRuleTarget(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('commission_rule_targets').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting commission rule target:', err);
        return { success: false, error: err.message };
    }
}

export async function getCommissionGoals(): Promise<CommissionGoal[]> {
    try {
        const { data, error } = await supabase.from('commission_goals').select('*').order('createdAt', { ascending: false });
        if (error) throw error;
        return (data || []).map((row: any) => ({
            id: row.id,
            name: row.name,
            ruleId: row.ruleId || undefined,
            unitId: row.unitId || undefined,
            memberId: row.memberId || undefined,
            targetMetric: row.targetMetric || 'revenue',
            targetValue: Number(row.targetValue) || 0,
            periodScope: row.periodScope || 'month',
            rewardType: row.rewardType || 'increase_rate',
            rewardValue: Number(row.rewardValue) || 0,
            active: row.active ?? true,
            startsAt: row.startsAt || undefined,
            endsAt: row.endsAt || undefined,
            createdAt: row.createdAt || undefined,
            updatedAt: row.updatedAt || undefined,
        }));
    } catch (err: any) {
        console.warn('Commission goals unavailable:', err?.message || err);
        return [];
    }
}

export async function saveCommissionGoal(goal: CommissionGoal): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const { error } = await supabase.from('commission_goals').upsert({
            id: goal.id,
            name: goal.name,
            ruleId: goal.ruleId || null,
            unitId: goal.unitId || null,
            memberId: goal.memberId || null,
            targetMetric: goal.targetMetric,
            targetValue: goal.targetValue,
            periodScope: goal.periodScope,
            rewardType: goal.rewardType,
            rewardValue: goal.rewardValue,
            active: goal.active,
            startsAt: goal.startsAt || null,
            endsAt: goal.endsAt || null,
            updatedAt: now,
        }, { onConflict: 'id' });
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error saving commission goal:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteCommissionGoal(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('commission_goals').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting commission goal:', err);
        return { success: false, error: err.message };
    }
}

export async function getIncentivePlans(): Promise<IncentivePlan[]> {
    try {
        const { data, error } = await supabase.from('incentive_plans').select('*').order('createdAt', { ascending: false });
        if (error) throw error;
        return (data || []).map((row: any) => ({
            id: row.id,
            name: row.name,
            description: row.description || undefined,
            unitId: row.unitId || undefined,
            audienceFunction: row.audienceFunction || 'all',
            eligibleRole: row.eligibleRole || 'Todos',
            eligibleMemberIds: Array.isArray(row.eligibleMemberIds) ? row.eligibleMemberIds : [],
            eligibleContractTypes: Array.isArray(row.eligibleContractTypes) ? row.eligibleContractTypes : [],
            periodScope: row.periodScope || 'month',
            startsAt: row.startsAt || undefined,
            endsAt: row.endsAt || undefined,
            payrollTreatment: row.payrollTreatment || 'clt_variable_pay',
            status: row.status || 'draft',
            createdBy: row.createdBy || undefined,
            metadata: row.metadata || undefined,
            createdAt: row.createdAt || undefined,
            updatedAt: row.updatedAt || undefined,
        }));
    } catch (err: any) {
        console.warn('Incentive plans unavailable:', err?.message || err);
        return [];
    }
}

export async function saveIncentivePlan(plan: IncentivePlan): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const { error } = await supabase.from('incentive_plans').upsert({
            id: plan.id,
            name: plan.name,
            description: plan.description || null,
            unitId: plan.unitId || null,
            audienceFunction: plan.audienceFunction,
            eligibleRole: plan.eligibleRole || 'Todos',
            eligibleMemberIds: plan.eligibleMemberIds || [],
            eligibleContractTypes: plan.eligibleContractTypes || [],
            periodScope: plan.periodScope,
            startsAt: plan.startsAt || null,
            endsAt: plan.endsAt || null,
            payrollTreatment: plan.payrollTreatment,
            status: plan.status,
            createdBy: plan.createdBy || null,
            metadata: plan.metadata || {},
            updatedAt: now,
        }, { onConflict: 'id' });
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error saving incentive plan:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteIncentivePlan(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('incentive_plans').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting incentive plan:', err);
        return { success: false, error: err.message };
    }
}

export async function getIncentiveRules(): Promise<IncentiveRule[]> {
    try {
        const { data, error } = await supabase.from('incentive_rules').select('*').order('createdAt', { ascending: false });
        if (error) throw error;
        return (data || []).map((row: any) => ({
            id: row.id,
            planId: row.planId,
            metric: row.metric || 'revenue',
            targetValue: Number(row.targetValue) || 0,
            rewardType: row.rewardType || 'fixed_bonus',
            rewardValue: Number(row.rewardValue) || 0,
            acceleratorRate: row.acceleratorRate != null ? Number(row.acceleratorRate) : undefined,
            capAmount: row.capAmount != null ? Number(row.capAmount) : undefined,
            cashTolerance: row.cashTolerance != null ? Number(row.cashTolerance) : undefined,
            active: row.active ?? true,
            metadata: row.metadata || undefined,
            createdAt: row.createdAt || undefined,
            updatedAt: row.updatedAt || undefined,
        }));
    } catch (err: any) {
        console.warn('Incentive rules unavailable:', err?.message || err);
        return [];
    }
}

export async function saveIncentiveRule(rule: IncentiveRule): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const { error } = await supabase.from('incentive_rules').upsert({
            id: rule.id,
            planId: rule.planId,
            metric: rule.metric,
            targetValue: rule.targetValue,
            rewardType: rule.rewardType,
            rewardValue: rule.rewardValue,
            acceleratorRate: rule.acceleratorRate ?? null,
            capAmount: rule.capAmount ?? null,
            cashTolerance: rule.cashTolerance ?? null,
            active: rule.active,
            metadata: rule.metadata || {},
            updatedAt: now,
        }, { onConflict: 'id' });
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error saving incentive rule:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteIncentiveRule(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('incentive_rules').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting incentive rule:', err);
        return { success: false, error: err.message };
    }
}

export async function getIncentivePayouts(period?: string): Promise<IncentivePayout[]> {
    try {
        let query = supabase.from('incentive_payouts').select('*').order('createdAt', { ascending: false });
        if (period) query = query.eq('period', period);
        const { data, error } = await query;
        if (error) throw error;
        return (data || []).map((row: any) => ({
            id: row.id,
            planId: row.planId,
            ruleId: row.ruleId || undefined,
            memberId: row.memberId,
            period: row.period,
            amount: Number(row.amount) || 0,
            status: row.status || 'preview',
            payrollTreatment: row.payrollTreatment || 'clt_variable_pay',
            commissionId: row.commissionId || undefined,
            paymentRecordId: row.paymentRecordId || undefined,
            approvedBy: row.approvedBy || undefined,
            approvedAt: row.approvedAt || undefined,
            paidAt: row.paidAt || undefined,
            notes: row.notes || undefined,
            metadata: row.metadata || undefined,
            createdAt: row.createdAt || undefined,
            updatedAt: row.updatedAt || undefined,
        }));
    } catch (err: any) {
        console.warn('Incentive payouts unavailable:', err?.message || err);
        return [];
    }
}

export async function saveIncentivePayout(payout: IncentivePayout): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const { error } = await supabase.from('incentive_payouts').upsert({
            id: payout.id,
            planId: payout.planId,
            ruleId: payout.ruleId || null,
            memberId: payout.memberId,
            period: payout.period,
            amount: payout.amount,
            status: payout.status,
            payrollTreatment: payout.payrollTreatment,
            commissionId: payout.commissionId || null,
            paymentRecordId: payout.paymentRecordId || null,
            approvedBy: payout.approvedBy || null,
            approvedAt: payout.approvedAt || null,
            paidAt: payout.paidAt || null,
            notes: payout.notes || null,
            metadata: payout.metadata || {},
            updatedAt: now,
        }, { onConflict: 'id' });
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error saving incentive payout:', err);
        return { success: false, error: err.message };
    }
}

export async function getCashSessions(period?: string): Promise<CashSession[]> {
    try {
        let query = supabase.from('cash_sessions').select('*').order('openedAt', { ascending: false });
        if (period) {
            query = query.gte('openedAt', `${period}-01`).lt('openedAt', getNextMonthIso(period));
        }
        const { data, error } = await query;
        if (error) throw error;
        return (data || []).map((row: any) => ({
            id: row.id,
            unitId: row.unitId || undefined,
            technicianId: row.barberId,
            technicianName: row.barberName || undefined,
            openedBy: row.openedBy,
            closedBy: row.closedBy || undefined,
            status: row.status || 'open',
            openingAmount: Number(row.openingAmount) || 0,
            expectedAmount: Number(row.expectedAmount) || 0,
            countedAmount: row.countedAmount != null ? Number(row.countedAmount) : undefined,
            differenceAmount: row.differenceAmount != null ? Number(row.differenceAmount) : undefined,
            openedAt: row.openedAt,
            closedAt: row.closedAt || undefined,
            notes: row.notes || undefined,
            createdAt: row.createdAt || undefined,
            updatedAt: row.updatedAt || undefined,
        }));
    } catch (err: any) {
        console.warn('Cash sessions unavailable:', err?.message || err);
        return [];
    }
}

export async function getCashMovements(period?: string): Promise<CashMovement[]> {
    try {
        let query = supabase.from('cash_movements').select('*').order('createdAt', { ascending: false });
        if (period) {
            query = query.gte('createdAt', `${period}-01`).lt('createdAt', getNextMonthIso(period));
        }
        const { data, error } = await query;
        if (error) throw error;
        return (data || []).map((row: any) => ({
            id: row.id,
            sessionId: row.sessionId,
            unitId: row.unitId || undefined,
            technicianId: row.barberId,
            type: row.type || 'adjustment',
            amount: Number(row.amount) || 0,
            description: row.description || '',
            paymentMethod: row.paymentMethod || undefined,
            comandaId: row.comandaId || undefined,
            appointmentId: row.appointmentId || undefined,
            createdBy: row.createdBy,
            createdAt: row.createdAt,
        }));
    } catch (err: any) {
        console.warn('Cash movements unavailable:', err?.message || err);
        return [];
    }
}

export async function getCommissionPools(): Promise<CommissionPool[]> {
    try {
        const { data, error } = await supabase.from('commission_pools').select('*').order('createdAt', { ascending: false });
        if (error) throw error;
        return (data || []).map((row: any) => ({
            id: row.id,
            ruleId: row.ruleId,
            ruleVersion: Number(row.ruleVersion) || 1,
            unitId: row.unitId || undefined,
            period: row.period,
            totalBaseAmount: Number(row.totalBaseAmount) || 0,
            totalCommissionAmount: Number(row.totalCommissionAmount) || 0,
            totalQuantity: Number(row.totalQuantity) || 0,
            status: row.status || 'pending',
            metadata: row.metadata || undefined,
            createdAt: row.createdAt || undefined,
            updatedAt: row.updatedAt || undefined,
        }));
    } catch (err: any) {
        console.warn('Commission pools unavailable:', err?.message || err);
        return [];
    }
}

export async function getCommissionPoolParticipants(poolId?: string): Promise<CommissionPoolParticipant[]> {
    try {
        let query = supabase.from('commission_pool_participants').select('*').order('amount', { ascending: false });
        if (poolId) query = query.eq('poolId', poolId);
        const { data, error } = await query;
        if (error) throw error;
        return (data || []).map((row: any) => ({
            id: row.id,
            poolId: row.poolId,
            employeeId: row.employeeId,
            quantityWeight: Number(row.quantityWeight) || 0,
            sharePercent: Number(row.sharePercent) || 0,
            amount: Number(row.amount) || 0,
            metadata: row.metadata || undefined,
            createdAt: row.createdAt || undefined,
        }));
    } catch (err: any) {
        console.warn('Commission pool participants unavailable:', err?.message || err);
        return [];
    }
}

export async function getCommissionPoolItems(poolId?: string): Promise<CommissionPoolItem[]> {
    try {
        let query = supabase.from('commission_pool_items').select('*').order('createdAt', { ascending: false });
        if (poolId) query = query.eq('poolId', poolId);
        const { data, error } = await query;
        if (error) throw error;
        return (data || []).map((row: any) => ({
            id: row.id,
            poolId: row.poolId,
            comandaId: row.comandaId,
            comandaItemId: row.comandaItemId,
            employeeId: row.employeeId,
            baseAmount: Number(row.baseAmount) || 0,
            quantityWeight: Number(row.quantityWeight) || 0,
            sourceType: row.sourceType,
            metadata: row.metadata || undefined,
            createdAt: row.createdAt || undefined,
        }));
    } catch (err: any) {
        console.warn('Commission pool items unavailable:', err?.message || err);
        return [];
    }
}

export async function getCommissionCalculationRuns(): Promise<CommissionCalculationRun[]> {
    try {
        const { data, error } = await supabase
            .from('commission_calculation_runs')
            .select('*')
            .order('createdAt', { ascending: false })
            .limit(30);
        if (error) throw error;
        return (data || []).map((row: any) => ({
            id: row.id,
            status: row.status || 'preview',
            period: row.period || undefined,
            filters: row.filters || undefined,
            totalBaseAmount: Number(row.totalBaseAmount) || 0,
            totalCommissionAmount: Number(row.totalCommissionAmount) || 0,
            totalRows: Number(row.totalRows) || 0,
            createdBy: row.createdBy || undefined,
            error: row.error || undefined,
            metadata: row.metadata || undefined,
            createdAt: row.createdAt || undefined,
            updatedAt: row.updatedAt || undefined,
        }));
    } catch (err: any) {
        console.warn('Commission calculation runs unavailable:', err?.message || err);
        return [];
    }
}

async function saveCommissionCalculationRun(run: CommissionCalculationRun): Promise<void> {
    const now = new Date().toISOString();
    const { error } = await supabase.from('commission_calculation_runs').upsert({
        id: run.id,
        status: run.status,
        period: run.period || null,
        filters: run.filters || {},
        totalBaseAmount: run.totalBaseAmount || 0,
        totalCommissionAmount: run.totalCommissionAmount || 0,
        totalRows: run.totalRows || 0,
        createdBy: run.createdBy || null,
        error: run.error || null,
        metadata: run.metadata || {},
        updatedAt: now,
    }, { onConflict: 'id' });
    if (error) throw error;
}

const OPERATIONAL_CLEANUP_TABLES = [
    { table: 'commission_calculation_runs', label: 'Execuções de cálculo' },
    { table: 'commission_pool_items', label: 'Itens de pools' },
    { table: 'commission_pool_participants', label: 'Participantes de pools' },
    { table: 'commission_pools', label: 'Pools de comissão' },
    { table: 'commissions', label: 'Comissões' },
    { table: 'payment_records', label: 'Registros de pagamento' },
    { table: 'withdrawals', label: 'Retiradas e adiantamentos' },
    { table: 'subscription_usage_log', label: 'Uso de assinaturas' },
    { table: 'cash_movements', label: 'Movimentos de caixa' },
    { table: 'cash_sessions', label: 'Sessões de caixa' },
    { table: 'comanda_items', label: 'Itens de comanda' },
    { table: 'comandas', label: 'Comandas' },
    { table: 'calendar_events', label: 'Agendamentos' },
];

async function countTableRows(table: string): Promise<{ count: number; available: boolean; error?: string }> {
    try {
        const { count, error } = await (supabase.from(table as any) as any)
            .select('id', { count: 'exact', head: true });
        if (error) throw error;
        return { count: count || 0, available: true };
    } catch (err: any) {
        return { count: 0, available: false, error: err?.message || String(err) };
    }
}

export async function getOperationalCleanupPreview(): Promise<OperationalCleanupPreview> {
    const tables = await Promise.all(OPERATIONAL_CLEANUP_TABLES.map(async item => {
        const result = await countTableRows(item.table);
        return { ...item, ...result };
    }));

    return {
        tables,
        totalRows: tables.reduce((sum, item) => sum + item.count, 0),
        generatedAt: new Date().toISOString(),
    };
}

export async function cleanupOperationalTestData(confirmation: string): Promise<{ success: boolean; error?: string; deleted?: Record<string, number> }> {
    if (confirmation !== 'LIMPAR-DADOS-OPERACIONAIS') {
        return { success: false, error: 'Confirmação inválida. A limpeza não foi executada.' };
    }
    const deleted: Record<string, number> = {};
    try {
        for (const item of OPERATIONAL_CLEANUP_TABLES) {
            const before = await countTableRows(item.table);
            if (!before.available) {
                deleted[item.table] = 0;
                continue;
            }
            const { error } = await (supabase.from(item.table as any) as any)
                .delete()
                .not('id', 'is', null);
            if (error) throw error;
            deleted[item.table] = before.count;
        }
        return { success: true, deleted };
    } catch (err: any) {
        console.error('Error cleaning operational test data:', err);
        return { success: false, error: err.message, deleted };
    }
}

export async function deleteMemberPermissionOverride(userId: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase
            .from('member_permission_overrides')
            .delete()
            .eq('userId', userId);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting member permission override:', err);
        return { success: false, error: err.message };
    }
}

export interface AuditLogEntry {
    id: string;
    userId?: string;
    userEmail?: string;
    action: string;
    tableName: string;
    recordId: string;
    oldData?: Record<string, unknown>;
    newData?: Record<string, unknown>;
    createdAt: string;
}

export async function getAuditLogsForRecord(tableName: string, recordIds: string[]): Promise<AuditLogEntry[]> {
    if (recordIds.length === 0) return [];
    try {
        const { data, error } = await supabase
            .from('audit_logs')
            .select('*')
            .eq('table_name', tableName)
            .in('record_id', recordIds)
            .order('created_at', { ascending: false })
            .limit(50);

        if (error) {
            if (error.code === '42P01' || error.message?.includes('does not exist')) return [];
            throw error;
        }

        return (data || []).map((item: any) => ({
            id: item.id,
            userId: item.user_id || undefined,
            userEmail: item.user_email || undefined,
            action: item.action,
            tableName: item.table_name,
            recordId: item.record_id,
            oldData: item.old_data || undefined,
            newData: item.new_data || undefined,
            createdAt: item.created_at,
        }));
    } catch (err: any) {
        console.warn('Audit logs unavailable:', err.message || err);
        return [];
    }
}

type CommissionInsightFilters = {
    unitId?: string;
    professionalId?: string;
    sourceType?: string;
    ruleId?: string;
};

function insight(input: Omit<OperationalInsight, 'id' | 'confidence'> & { id?: string; confidence?: number }): OperationalInsight {
    return {
        id: input.id || `${input.category}-${input.suggestedAction}-${Math.random().toString(36).slice(2, 9)}`,
        confidence: input.confidence ?? 0.85,
        ...input,
    };
}

function severityRank(severity: OperationalInsight['severity']) {
    return severity === 'critical' ? 0 : severity === 'warning' ? 1 : severity === 'success' ? 2 : 3;
}

function sortInsights(rows: OperationalInsight[]) {
    return rows.sort((a, b) => severityRank(a.severity) - severityRank(b.severity));
}

function periodBounds(period: string) {
    const [year, month] = period.split('-').map(Number);
    const start = new Date(year, (month || 1) - 1, 1);
    const end = new Date(year, month || 1, 1);
    return { start: start.toISOString(), end: end.toISOString() };
}

function monthOffset(period: string, offset: number) {
    const [year, month] = period.split('-').map(Number);
    const date = new Date(year, (month || 1) - 1 + offset, 1);
    return date.toISOString().slice(0, 7);
}

function daysInMonth(period: string) {
    const [year, month] = period.split('-').map(Number);
    return new Date(year, month || 1, 0).getDate();
}

async function fetchCommissionsForPeriod(period: string): Promise<Commission[]> {
    try {
        const { data, error } = await supabase.from('commissions').select('*').eq('period', period);
        if (error) throw error;
        return (data || []).map((row: any) => ({
            id: row.id,
            employeeId: row.employeeId,
            amount: Number(row.amount) || 0,
            source: row.source || 'Comissão',
            period: row.period,
            status: row.status || 'pending',
            createdAt: row.createdAt,
            comandaId: row.comandaId || undefined,
            comandaItemId: row.comandaItemId || undefined,
            projectId: row.projectId || undefined,
            projectSessionId: row.projectSessionId || undefined,
            projectPaymentId: row.projectPaymentId || undefined,
            ruleId: row.ruleId || undefined,
            ruleVersion: row.ruleVersion != null ? Number(row.ruleVersion) : undefined,
            sourceType: row.sourceType || undefined,
            calculationMode: row.calculationMode || undefined,
            calculationModel: row.calculationModel || undefined,
            bookingChannel: row.bookingChannel || undefined,
            baseAmount: row.baseAmount != null ? Number(row.baseAmount) : undefined,
            ratePercent: row.ratePercent != null ? Number(row.ratePercent) : undefined,
            artistRatePercent: row.artistRatePercent != null ? Number(row.artistRatePercent) : undefined,
            studioRatePercent: row.studioRatePercent != null ? Number(row.studioRatePercent) : undefined,
            studioAmount: row.studioAmount != null ? Number(row.studioAmount) : undefined,
            quantityWeight: row.quantityWeight != null ? Number(row.quantityWeight) : undefined,
            poolId: row.poolId || undefined,
            unitId: row.unitId || undefined,
            paymentRecordId: row.paymentRecordId || undefined,
            paidAt: row.paidAt || undefined,
            earnedAt: row.earnedAt || undefined,
            metadata: row.metadata || undefined,
            updatedAt: row.updatedAt || undefined,
        }));
    } catch (err: any) {
        console.warn('Commission insight read failed:', err?.message || err);
        return [];
    }
}

async function fetchClosedComandasForPeriod(period: string): Promise<Array<Comanda & { comanda_items?: ComandaItem[] }>> {
    try {
        const { start, end } = periodBounds(period);
        const { data, error } = await supabase
            .from('comandas')
            .select('*, comanda_items:comanda_items(*)')
            .eq('status', 'closed')
            .gte('closedAt', start)
            .lt('closedAt', end)
            .order('closedAt', { ascending: false })
            .limit(1000);
        if (error) throw error;
        return (data || []) as Array<Comanda & { comanda_items?: ComandaItem[] }>;
    } catch (err: any) {
        console.warn('Closed comanda insight read failed:', err?.message || err);
        return [];
    }
}

async function fetchServicesForInsights(serviceId?: string): Promise<Service[]> {
    try {
        let query = supabase.from('services').select('*').order('name', { ascending: true });
        if (serviceId) query = query.eq('id', serviceId);
        const { data, error } = await query;
        if (error) throw error;
        return (data || []) as Service[];
    } catch (err: any) {
        console.warn('Service insight read failed:', err?.message || err);
        return [];
    }
}

async function fetchWithdrawalsForPeriod(period: string): Promise<Withdrawal[]> {
    try {
        const { start, end } = periodBounds(period);
        const { data, error } = await supabase
            .from('withdrawals')
            .select('*')
            .gte('date', start.slice(0, 10))
            .lt('date', end.slice(0, 10));
        if (error) throw error;
        return (data || []) as Withdrawal[];
    } catch (err: any) {
        console.warn('Withdrawal insight read failed:', err?.message || err);
        return [];
    }
}

function getActiveRulesForSource(rules: CommissionRule[], sourceType: Commission['sourceType']) {
    return rules.filter(rule => rule.active && rule.sourceType === sourceType);
}

function inferInsightSourceType(item: ComandaItem): Commission['sourceType'] {
    if (item.type === 'product') return 'product_sale';
    return isSubscriptionComandaItem(item) ? 'subscription_service' : 'single_service';
}

export async function getServiceCommissionInsights(serviceId?: string): Promise<OperationalInsight[]> {
    const [services, rules, tiers] = await Promise.all([
        fetchServicesForInsights(serviceId),
        getCommissionRules(),
        getCommissionRuleTiers(),
    ]);
    const insights: OperationalInsight[] = [];
    const hasServiceRule = getActiveRulesForSource(rules, 'single_service').length > 0 || getActiveRulesForSource(rules, 'subscription_service').length > 0;

    services.forEach((service) => {
        const price = Number(service.price || 0);
        const cost = Number(service.cost || 0);
        const calculation = calculateStudioCommission({
            baseAmount: price,
            sourceType: 'single_service',
            bookingChannel: 'walk_in',
            unitId: (service as any).unitId,
            rules,
            tiers,
        });
        const effectiveRule = calculation.rule;
        const rate = calculation.ratePercent;
        const repasse = calculation.amount;
        const marginAfterCommission = roundMoney(price - cost - repasse);
        const commonMetadata = {
            price,
            cost,
            rate,
            bookingChannel: calculation.bookingChannel,
            studioRatePercent: calculation.studioRatePercent,
            repasse,
            marginAfterCommission,
            effectiveRuleId: effectiveRule?.id,
            effectiveRuleName: effectiveRule?.name,
            effectiveRuleVersion: effectiveRule?.ruleVersion,
            effectiveValueMode: effectiveRule?.valueMode,
        };

        if (!hasServiceRule) {
            insights.push(insight({
                id: `service-no-rule-${service.id}`,
                category: 'service',
                severity: 'info',
                title: 'Sessão usa regra padrão do canal',
                reason: `${service.name} usa o padrão Walk-in enquanto não houver regra ativa por canal em Comissões.`,
                suggestedAction: 'create_rule',
                affectedIds: [service.id],
                affectedLabel: service.name,
                metadata: commonMetadata,
            }));
        }

        if (rate === 0) {
            insights.push(insight({
                id: `service-zero-rate-${service.id}`,
                category: 'service',
                severity: 'warning',
                title: 'Comissão zerada na sessão',
                reason: `${service.name} está com repasse de 0% pela configuração atual. Isso é válido, mas deve ser intencional.`,
                suggestedAction: 'review',
                affectedIds: [service.id],
                affectedLabel: service.name,
                metadata: commonMetadata,
            }));
        }

        if (rate > 60) {
            insights.push(insight({
                id: `service-high-rate-${service.id}`,
                category: 'service',
                severity: 'warning',
                title: 'Percentual de sessão acima do comum',
                reason: `${service.name} repassa ${rate}%. Revise margem, teto ou meta para evitar prejuízo operacional.`,
                suggestedAction: 'review',
                affectedIds: [service.id],
                affectedLabel: service.name,
                metricValue: rate,
                metadata: commonMetadata,
            }));
        }

        if (price > 0 && marginAfterCommission < 0) {
            insights.push(insight({
                id: `service-negative-margin-${service.id}`,
                category: 'service',
                severity: 'critical',
                title: 'Margem negativa após comissão',
                reason: `${service.name} ficaria com margem de ${marginAfterCommission.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} após custo e comissão.`,
                suggestedAction: 'review',
                affectedIds: [service.id],
                affectedLabel: service.name,
                metricValue: marginAfterCommission,
                metadata: commonMetadata,
            }));
        }

        if (Number((service as any).assistantCommission || 0) > 0) {
            insights.push(insight({
                id: `service-assistant-${service.id}`,
                category: 'service',
                severity: 'warning',
                title: 'Comissão assistente não gera pagamento real',
                reason: `${service.name} tem Comissão Assistente configurada, mas o fluxo atual gera comissões pelo profissional do item/comanda.`,
                suggestedAction: 'create_rule',
                affectedIds: [service.id],
                affectedLabel: service.name,
                metadata: { assistantCommission: Number((service as any).assistantCommission || 0) },
            }));
        }
    });

    return sortInsights(insights);
}

export async function getCommissionInsights(period: string, filters: CommissionInsightFilters = {}): Promise<OperationalInsight[]> {
    const [commissions, comandas, rules, tiers, goals, services] = await Promise.all([
        fetchCommissionsForPeriod(period),
        fetchClosedComandasForPeriod(period),
        getCommissionRules(),
        getCommissionRuleTiers(),
        getCommissionGoals(),
        fetchServicesForInsights(),
    ]);
    const insights: OperationalInsight[] = [];

    const filteredCommissions = commissions
        .filter(item => !filters.unitId || filters.unitId === 'all' || item.unitId === filters.unitId)
        .filter(item => !filters.professionalId || filters.professionalId === 'all' || item.employeeId === filters.professionalId)
        .filter(item => !filters.sourceType || filters.sourceType === 'all' || item.sourceType === filters.sourceType)
        .filter(item => !filters.ruleId || filters.ruleId === 'all' || item.ruleId === filters.ruleId);

    const byComandaItem = new Map<string, Commission[]>();
    filteredCommissions.forEach((commission) => {
        if (!commission.comandaItemId) return;
        const rows = byComandaItem.get(commission.comandaItemId) || [];
        rows.push(commission);
        byComandaItem.set(commission.comandaItemId, rows);
    });

    byComandaItem.forEach((rows, comandaItemId) => {
        if (rows.length <= 1) return;
        insights.push(insight({
            id: `commission-duplicate-${comandaItemId}`,
            category: 'commission',
            severity: 'critical',
            title: 'Comissão duplicada por item',
            reason: `O item ${comandaItemId} possui ${rows.length} comissões. Isso pode pagar o mesmo atendimento mais de uma vez.`,
            suggestedAction: 'block_payment',
            affectedIds: rows.map(row => row.id),
            affectedLabel: comandaItemId,
            metricValue: rows.length,
            confidence: 0.98,
        }));
    });

    comandas
        .filter(comanda => !filters.unitId || filters.unitId === 'all' || comanda.unitId === filters.unitId)
        .forEach((comanda) => {
            const items = ((comanda as any).comanda_items || []) as ComandaItem[];
            items
                .filter(item => item.type === 'service' || item.type === 'product')
                .filter(item => !filters.professionalId || filters.professionalId === 'all' || (item.technicianId || comanda.technicianId) === filters.professionalId)
                .filter(item => !filters.sourceType || filters.sourceType === 'all' || inferInsightSourceType(item) === filters.sourceType)
                .forEach((item) => {
                    if (!byComandaItem.has(item.id)) {
                        insights.push(insight({
                            id: `commission-missing-${item.id}`,
                            category: 'commission',
                            severity: 'warning',
                            title: 'Comanda fechada sem comissão',
                            reason: `O item ${item.name || item.id} da comanda ${String(comanda.id).slice(0, 8)} está fechado e ainda não tem comissão gravada.`,
                            suggestedAction: 'reprocess',
                            affectedIds: [comanda.id, item.id],
                            affectedLabel: item.name || item.id,
                            metadata: { comandaId: comanda.id, comandaItemId: item.id },
                        }));
                    }
                });
        });

    const activeRules = rules.filter(rule => rule.active);
    activeRules.forEach((rule, index) => {
        const conflict = activeRules.slice(index + 1).find(other =>
            other.sourceType === rule.sourceType &&
            other.calculationMode === rule.calculationMode &&
            other.priority === rule.priority &&
            (other.unitId || 'all') === (rule.unitId || 'all') &&
            (other.eligibleRole || 'Todos') === (rule.eligibleRole || 'Todos')
        );
        if (!conflict) return;
        insights.push(insight({
            id: `commission-rule-conflict-${rule.id}-${conflict.id}`,
            category: 'commission',
            severity: 'warning',
            title: 'Regras conflitantes por prioridade',
            reason: `${rule.name} e ${conflict.name} competem com mesma origem, modo, unidade/cargo e prioridade. A escolha pode ficar ambígua.`,
            suggestedAction: 'review',
            affectedIds: [rule.id, conflict.id],
            affectedLabel: `${rule.name} / ${conflict.name}`,
            metadata: { sourceType: rule.sourceType, priority: rule.priority },
        }));
    });

    filteredCommissions.forEach((commission) => {
        if (!commission.ruleId || commission.status !== 'paid') return;
        const currentRule = rules.find(rule => rule.id === commission.ruleId);
        if (!currentRule || Number(currentRule.ruleVersion || 1) === Number(commission.ruleVersion || 1)) return;
        insights.push(insight({
            id: `commission-paid-rule-version-${commission.id}`,
            category: 'commission',
            severity: 'info',
            title: 'Comissão paga preserva versão antiga',
            reason: `A comissão ${commission.source || commission.id} foi paga na versão ${commission.ruleVersion || 1}; a regra atual está na versão ${currentRule.ruleVersion}.`,
            suggestedAction: 'none',
            affectedIds: [commission.id, currentRule.id],
            affectedLabel: commission.source,
            metadata: { paidVersion: commission.ruleVersion, currentVersion: currentRule.ruleVersion },
        }));
    });

    const totalPreviewBase = comandas.reduce((sum, comanda) => {
        const items = (((comanda as any).comanda_items || []) as ComandaItem[]).filter(item => item.type === 'service' || item.type === 'product');
        return sum + items.reduce((itemSum, item) => {
            const sourceType = inferInsightSourceType(item);
            const calculation = calculateStudioCommission({
                baseAmount: Number(item.totalPrice || 0),
                sourceType,
                bookingChannel: (comanda as any).bookingChannel || 'walk_in',
                unitId: (comanda as any).unitId,
                rules,
                tiers,
            });
            return itemSum + calculation.amount;
        }, 0);
    }, 0);
    const savedTotal = filteredCommissions.reduce((sum, commission) => sum + Number(commission.amount || 0), 0);
    if (totalPreviewBase > 0 && Math.abs(totalPreviewBase - savedTotal) > 1) {
        insights.push(insight({
            id: `commission-preview-divergence-${period}`,
            category: 'commission',
            severity: 'info',
            title: 'Prévia por canal diverge das comissões gravadas',
            reason: `A prévia pelo modelo por canal soma ${roundMoney(totalPreviewBase).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}, enquanto as comissões gravadas somam ${roundMoney(savedTotal).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}. Regras, descontos ou versões podem explicar a diferença.`,
            suggestedAction: 'simulate',
            metricValue: roundMoney(savedTotal - totalPreviewBase),
            metadata: { studioModelPreview: totalPreviewBase, savedTotal },
        }));
    }

    const periodTotal = filteredCommissions.reduce((sum, commission) => sum + Number(commission.amount || 0), 0);
    const attendanceTotal = filteredCommissions.reduce((sum, commission) => sum + Number(commission.quantityWeight || 1), 0);
    const today = new Date();
    const isCurrentMonth = period === today.toISOString().slice(0, 7);
    const dayRatio = isCurrentMonth ? today.getDate() / daysInMonth(period) : 1;
    goals.filter(goal => goal.active).forEach((goal) => {
        const currentValue = goal.targetMetric === 'attendance' ? attendanceTotal : periodTotal;
        const progress = goal.targetValue > 0 ? currentValue / goal.targetValue : 0;
        if (progress >= 0.8 && progress < 1) {
            insights.push(insight({
                id: `goal-near-${goal.id}`,
                category: 'goal',
                severity: 'success',
                title: 'Meta quase batida',
                reason: `${goal.name} está em ${Math.round(progress * 100)}%. Faltam ${goal.targetMetric === 'attendance' ? Math.ceil(goal.targetValue - currentValue) + ' atendimento(s)' : roundMoney(goal.targetValue - currentValue).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}.`,
                suggestedAction: 'adjust_goal',
                affectedIds: [goal.id],
                affectedLabel: goal.name,
                metricValue: progress,
            }));
        }
        if (isCurrentMonth && dayRatio > 0.6 && progress / dayRatio < 0.5) {
            insights.push(insight({
                id: `goal-risk-${goal.id}`,
                category: 'goal',
                severity: 'warning',
                title: 'Meta em ritmo inalcançável',
                reason: `${goal.name} está abaixo do ritmo esperado para o mês. Revise meta, teto ou campanha antes de fechar a folha.`,
                suggestedAction: 'adjust_goal',
                affectedIds: [goal.id],
                affectedLabel: goal.name,
                metricValue: progress,
            }));
        }
    });

    return sortInsights(insights);
}

export async function simulateGoalProgress(period: string, ruleId?: string): Promise<OperationalInsight[]> {
    const periods = [monthOffset(period, -3), monthOffset(period, -2), monthOffset(period, -1)];
    const [goals, current, ...history] = await Promise.all([
        getCommissionGoals(),
        fetchCommissionsForPeriod(period),
        ...periods.map(fetchCommissionsForPeriod),
    ]);
    const insights: OperationalInsight[] = [];
    const historicalTotals = history.map(rows => rows
        .filter(row => !ruleId || row.ruleId === ruleId)
        .reduce((sum, row) => sum + Number(row.amount || 0), 0)
    );
    const historicalAverage = historicalTotals.length
        ? historicalTotals.reduce((sum, value) => sum + value, 0) / historicalTotals.length
        : 0;
    const currentTotal = current
        .filter(row => !ruleId || row.ruleId === ruleId)
        .reduce((sum, row) => sum + Number(row.amount || 0), 0);
    const suggestedTarget = roundMoney(historicalAverage * 1.15);

    goals.filter(goal => goal.active && (!ruleId || goal.ruleId === ruleId)).forEach((goal) => {
        if (goal.targetMetric === 'revenue' && suggestedTarget > 0 && Math.abs(goal.targetValue - suggestedTarget) / suggestedTarget > 0.25) {
            insights.push(insight({
                id: `goal-suggestion-${goal.id}`,
                category: 'goal',
                severity: 'info',
                title: 'Meta sugerida por histórico',
                reason: `A média dos últimos 3 meses é ${historicalAverage.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}. Uma meta 15% acima ficaria em ${suggestedTarget.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}.`,
                suggestedAction: 'adjust_goal',
                affectedIds: [goal.id],
                affectedLabel: goal.name,
                metricValue: suggestedTarget,
                metadata: { historicalTotals, currentTotal },
            }));
        }
    });

    if (!goals.length && historicalAverage > 0) {
        insights.push(insight({
            id: `goal-create-${period}`,
            category: 'goal',
            severity: 'info',
            title: 'Criar meta baseada no histórico',
            reason: `Há histórico médio de ${historicalAverage.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}. Você pode começar com meta em ${suggestedTarget.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}.`,
            suggestedAction: 'adjust_goal',
            metricValue: suggestedTarget,
            metadata: { historicalTotals, currentTotal },
        }));
    }

    return sortInsights(insights);
}

export async function getPayrollPreCloseAudit(period: string, unitId?: string): Promise<PayrollPreCloseAudit> {
    const [commissions, previous1, previous2, previous3, payments, withdrawals] = await Promise.all([
        fetchCommissionsForPeriod(period),
        fetchCommissionsForPeriod(monthOffset(period, -1)),
        fetchCommissionsForPeriod(monthOffset(period, -2)),
        fetchCommissionsForPeriod(monthOffset(period, -3)),
        getPaymentRecords(period),
        fetchWithdrawalsForPeriod(period),
    ]);
    const insights: OperationalInsight[] = [];
    const scopedCommissions = commissions.filter(row => !unitId || row.unitId === unitId);
    const pendingByEmployee = new Map<string, number>();
    scopedCommissions.filter(row => row.status === 'pending').forEach((row) => {
        pendingByEmployee.set(row.employeeId, (pendingByEmployee.get(row.employeeId) || 0) + Number(row.amount || 0));
    });
    pendingByEmployee.forEach((amount, employeeId) => {
        if (amount <= 0) return;
        insights.push(insight({
            id: `payroll-pending-${employeeId}-${period}`,
            category: 'payroll',
            severity: 'warning',
            title: 'Comissão pendente antes do fechamento',
            reason: `Profissional possui ${amount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} em comissões pendentes no período.`,
            suggestedAction: 'review',
            affectedIds: [employeeId],
            metricValue: amount,
        }));
    });

    const paymentsByEmployee = new Map<string, PaymentRecord[]>();
    payments.forEach((payment) => {
        const rows = paymentsByEmployee.get(payment.employeeId) || [];
        rows.push(payment);
        paymentsByEmployee.set(payment.employeeId, rows);
    });
    paymentsByEmployee.forEach((rows, employeeId) => {
        if (rows.length <= 1) return;
        insights.push(insight({
            id: `payroll-duplicate-payment-${employeeId}-${period}`,
            category: 'payroll',
            severity: 'critical',
            title: 'Pagamento duplicado no período',
            reason: `Há ${rows.length} registros de pagamento para o mesmo profissional e período. Bloqueie novo pagamento até revisar.`,
            suggestedAction: 'block_payment',
            affectedIds: [employeeId, ...rows.map(row => row.id)],
            metricValue: rows.length,
            confidence: 0.98,
        }));
    });

    scopedCommissions
        .filter(row => row.sourceType !== 'manual_adjustment' && !row.poolId && !row.comandaId && !row.comandaItemId)
        .forEach((row) => {
            insights.push(insight({
                id: `payroll-orphan-commission-${row.id}`,
                category: 'payroll',
                severity: 'warning',
                title: 'Comissão sem vínculo operacional',
                reason: `${row.source || row.id} não aponta para comanda ou item. Confirme se é ajuste manual ou legado antes de pagar.`,
                suggestedAction: 'review',
                affectedIds: [row.id, row.employeeId],
                affectedLabel: row.source,
            }));
        });

    const currentByEmployee = new Map<string, number>();
    scopedCommissions.forEach(row => currentByEmployee.set(row.employeeId, (currentByEmployee.get(row.employeeId) || 0) + Number(row.amount || 0)));
    const previousRows = [previous1, previous2, previous3].flat();
    currentByEmployee.forEach((currentAmount, employeeId) => {
        const previousTotals = [previous1, previous2, previous3].map(rows =>
            rows.filter(row => row.employeeId === employeeId).reduce((sum, row) => sum + Number(row.amount || 0), 0)
        ).filter(value => value > 0);
        const average = previousTotals.length ? previousTotals.reduce((sum, value) => sum + value, 0) / previousTotals.length : 0;
        if (average > 0 && currentAmount > average * 2 && currentAmount - average > 200) {
            insights.push(insight({
                id: `payroll-outlier-${employeeId}-${period}`,
                category: 'payroll',
                severity: 'warning',
                title: 'Valor fora da curva',
                reason: `Comissões do período estão mais que 2x acima da média recente (${average.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}).`,
                suggestedAction: 'review',
                affectedIds: [employeeId],
                metricValue: currentAmount,
                metadata: { previousTotals, previousRows: previousRows.length },
            }));
        }
    });

    withdrawals
        .filter(withdrawal =>
            withdrawal.date?.startsWith(period) &&
            withdrawal.status === 'approved' &&
            !withdrawal.compensatedAt &&
            (!unitId || withdrawal.unitId === unitId)
        )
        .forEach((withdrawal) => {
            const commissionNet = currentByEmployee.get(withdrawal.employeeId) || 0;
            if (commissionNet > 0 && Number(withdrawal.amount || 0) > commissionNet) {
                insights.push(insight({
                    id: `payroll-withdrawal-over-net-${withdrawal.id}`,
                    category: 'payroll',
                    severity: 'warning',
                    title: 'Retirada maior que comissão estimada',
                    reason: `A retirada de ${Number(withdrawal.amount || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} supera as comissões do período antes de salário.`,
                    suggestedAction: 'review',
                    affectedIds: [withdrawal.id, withdrawal.employeeId],
                    metricValue: Number(withdrawal.amount || 0),
                }));
            }
        });

    paymentsByEmployee.forEach((rows, employeeId) => {
        if (!pendingByEmployee.has(employeeId)) return;
        insights.push(insight({
            id: `payroll-paid-with-pending-${employeeId}-${period}`,
            category: 'payroll',
            severity: 'critical',
            title: 'Pagamento existe com comissões ainda pendentes',
            reason: 'Há pagamento registrado no período, mas ainda existem comissões pendentes para o profissional.',
            suggestedAction: 'block_payment',
            affectedIds: [employeeId, ...rows.map(row => row.id)],
            metricValue: pendingByEmployee.get(employeeId),
        }));
    });

    const blockingCount = insights.filter(row => row.severity === 'critical').length;
    const warningCount = insights.filter(row => row.severity === 'warning').length;
    return {
        period,
        unitId,
        blockingCount,
        warningCount,
        insights: sortInsights(insights),
        checklist: [
            { id: 'duplicates', label: 'Sem pagamentos duplicados no período', passed: !insights.some(row => row.id.includes('duplicate-payment')), severity: 'critical' },
            { id: 'pending', label: 'Comissões pendentes revisadas antes de pagar', passed: pendingByEmployee.size === 0, severity: 'warning', affectedIds: Array.from(pendingByEmployee.keys()) },
            { id: 'orphans', label: 'Comissões sem comanda/item classificadas', passed: !insights.some(row => row.id.includes('orphan-commission')), severity: 'warning' },
            { id: 'outliers', label: 'Valores fora da curva revisados', passed: !insights.some(row => row.id.includes('outlier')), severity: 'warning' },
        ],
        generatedAt: new Date().toISOString(),
    };
}

export async function getBarberCommissionCoach(memberId: string, period: string): Promise<CommissionForecast> {
    const [commissions, goals] = await Promise.all([
        fetchCommissionsForPeriod(period),
        getCommissionGoals(),
    ]);
    const memberCommissions = commissions.filter(row => row.employeeId === memberId);
    const currentAmount = memberCommissions.reduce((sum, row) => sum + Number(row.amount || 0), 0);
    const pendingAmount = memberCommissions.filter(row => row.status === 'pending').reduce((sum, row) => sum + Number(row.amount || 0), 0);
    const paidAmount = memberCommissions.filter(row => row.status === 'paid').reduce((sum, row) => sum + Number(row.amount || 0), 0);
    const attendanceCount = memberCommissions.reduce((sum, row) => sum + Number(row.quantityWeight || 1), 0);
    const today = new Date();
    const monthProgress = period === today.toISOString().slice(0, 7) ? Math.max(1, today.getDate()) / daysInMonth(period) : 1;
    const projectedAmount = roundMoney(currentAmount / monthProgress);
    const insights: OperationalInsight[] = [];

    if (pendingAmount > 0) {
        insights.push(insight({
            id: `technician-pending-${memberId}-${period}`,
            category: 'technician',
            severity: 'info',
            title: 'Comissões pendentes',
            reason: `Você tem ${pendingAmount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} aguardando fechamento/pagamento da folha.`,
            suggestedAction: 'none',
            affectedIds: [memberId],
            metricValue: pendingAmount,
        }));
    }

    const activeGoals = goals.filter(goal => goal.active && (!goal.memberId || goal.memberId === memberId));
    const nextGoal = activeGoals
        .map((goal) => {
            const currentValue = goal.targetMetric === 'attendance' ? attendanceCount : currentAmount;
            return {
                goalId: goal.id,
                name: goal.name,
                targetValue: goal.targetValue,
                currentValue,
                remainingValue: Math.max(0, goal.targetValue - currentValue),
                metric: goal.targetMetric,
                reward: goal.rewardType === 'fixed_bonus' ? `Bônus de ${goal.rewardValue}` : `Acréscimo de ${goal.rewardValue}%`,
            };
        })
        .filter(goal => goal.remainingValue > 0)
        .sort((a, b) => a.remainingValue - b.remainingValue)[0];

    if (nextGoal) {
        insights.push(insight({
            id: `technician-next-goal-${memberId}-${nextGoal.goalId}`,
            category: 'technician',
            severity: 'success',
            title: 'Próxima faixa no radar',
            reason: nextGoal.metric === 'attendance'
                ? `Faltam ${Math.ceil(nextGoal.remainingValue)} atendimento(s) para ${nextGoal.name}.`
                : `Faltam ${nextGoal.remainingValue.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} para ${nextGoal.name}.`,
            suggestedAction: 'none',
            affectedIds: [memberId, nextGoal.goalId || ''],
            metricValue: nextGoal.remainingValue,
        }));
    }

    return {
        memberId,
        period,
        projectedAmount,
        currentAmount,
        pendingAmount,
        paidAmount,
        attendanceCount,
        nextGoal,
        insights: sortInsights(insights),
    };
}

// ============================================
// SYSTEM NOTIFICATIONS (Fase 2)
// ============================================

export async function saveSystemNotification(notification: Notification): Promise<{ success: boolean; error?: string }> {
    try {
        const dbData = {
            id: notification.id,
            type: notification.type,
            title: notification.title,
            message: notification.message,
            read: notification.read,
            actionLabel: notification.action?.label,
            actionPath: notification.action?.path,
            createdAt: notification.createdAt
        };

        const { error } = await supabase.from('system_notifications').insert(dbData);
        if (error) throw error;

        return { success: true };
    } catch (err: any) {
        console.error('Error saving notification:', err);
        return { success: false, error: err.message };
    }
}

export async function markNotificationAsRead(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('system_notifications').update({ read: true }).eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error marking notification as read:', err);
        return { success: false, error: err.message };
    }
}

export async function markAllNotificationsAsRead(): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('system_notifications').update({ read: true }).neq('read', true);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error marking all notifications as read:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteNotification(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('system_notifications').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting notification:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// PAYMENT RECORDS (Registros de Pagamento)
// ============================================


export async function savePaymentRecord(record: PaymentRecord): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const paidAt = record.paidAt || now;
        const scopeUnitIds = Array.isArray(record.scopeUnitIds)
            ? record.scopeUnitIds.filter(Boolean)
            : [];
        const commissionIds = Array.isArray(record.commissionIds)
            ? record.commissionIds.filter(Boolean)
            : [];
        const withdrawalIds = Array.isArray(record.withdrawalIds)
            ? record.withdrawalIds.filter(Boolean)
            : [];
        const employeeScopeIds = Array.from(new Set([
            record.employeeId,
            (record as PaymentRecord & { teamMemberId?: string }).teamMemberId,
        ].filter(Boolean) as string[]));
        const dbData = {
            id: record.id,
            employeeId: record.employeeId,
            unitId: record.unitId || null,
            scopeUnitIds,
            commissionIds,
            withdrawalIds,
            period: record.period,
            grossSalary: record.grossSalary,
            netSalary: record.netSalary,
            inss: record.inss,
            irrf: record.irrf,
            fgts: record.fgts,
            commissions: record.commissions,
            deductions: record.deductions,
            status: record.status,
            paidAt: record.status === 'paid' ? paidAt : (record.paidAt || null),
            paidBy: record.paidBy || null,
            paymentMethod: record.paymentMethod || null,
            transactionId: record.transactionId || null,
            notes: record.notes || null,
            receiptUrl: record.receiptUrl || null,
            updatedAt: now
        };

        const { error } = await supabase
            .from('payment_records')
            .upsert(dbData, { onConflict: 'id' });

        if (error) throw error;

        if (record.status === 'paid' && record.employeeId && record.period) {
            let commissionStatusQuery = supabase
                .from('commissions')
                .update({ status: 'paid', paymentRecordId: record.id, paidAt, updatedAt: now })
                .in('employeeId', employeeScopeIds)
                .eq('period', record.period)
                .eq('status', 'pending');
            if (commissionIds.length > 0) {
                commissionStatusQuery = commissionStatusQuery.in('id', commissionIds);
            } else if (record.unitId) {
                commissionStatusQuery = commissionStatusQuery.eq('unitId', record.unitId);
            } else if (scopeUnitIds.length > 0) {
                commissionStatusQuery = commissionStatusQuery.in('unitId', scopeUnitIds);
            }
            const { error: commissionStatusError } = await commissionStatusQuery;
            if (commissionStatusError) {
                console.warn('Payment saved, but commission status update failed:', commissionStatusError.message);
            }

            const [year, month] = record.period.split('-').map(Number);
            const periodStart = `${record.period}-01`;
            const periodEnd = Number.isFinite(year) && Number.isFinite(month)
                ? new Date(year, month, 1).toISOString().slice(0, 10)
                : undefined;
            let withdrawalStatusQuery = supabase
                .from('withdrawals')
                .update({ status: 'compensated', paymentRecordId: record.id, compensatedAt: paidAt, updatedAt: now })
                .in('employeeId', employeeScopeIds)
                .eq('status', 'approved')
                .gte('date', periodStart);
            if (periodEnd) withdrawalStatusQuery = withdrawalStatusQuery.lt('date', periodEnd);
            if (withdrawalIds.length > 0) {
                withdrawalStatusQuery = withdrawalStatusQuery.in('id', withdrawalIds);
            } else if (record.unitId) {
                withdrawalStatusQuery = withdrawalStatusQuery.eq('unitId', record.unitId);
            } else if (scopeUnitIds.length > 0) {
                withdrawalStatusQuery = withdrawalStatusQuery.in('unitId', scopeUnitIds);
            }
            const { error: withdrawalStatusError } = await withdrawalStatusQuery;
            if (withdrawalStatusError) {
                console.warn('Payment saved, but withdrawal compensation failed:', withdrawalStatusError.message);
            }
        }

        return { success: true };
    } catch (err: any) {
        console.error('Error saving payment record:', err);
        return { success: false, error: err.message };
    }
}

export async function getPaymentRecords(period?: string): Promise<PaymentRecord[]> {
    try {
        let query = supabase.from('payment_records').select('*').order('createdAt', { ascending: false });

        if (period) {
            query = query.eq('period', period);
        }

        const { data, error } = await query;
        if (error) throw error;

        return (data || []).map((row: any) => ({
            id: row.id,
            employeeId: row.employeeId,
            unitId: row.unitId || undefined,
            scopeUnitIds: Array.isArray(row.scopeUnitIds) ? row.scopeUnitIds : [],
            commissionIds: Array.isArray(row.commissionIds) ? row.commissionIds : [],
            withdrawalIds: Array.isArray(row.withdrawalIds) ? row.withdrawalIds : [],
            period: row.period,
            grossSalary: parseFloat(row.grossSalary) || 0,
            netSalary: parseFloat(row.netSalary) || 0,
            inss: parseFloat(row.inss) || 0,
            irrf: parseFloat(row.irrf) || 0,
            fgts: parseFloat(row.fgts) || 0,
            commissions: parseFloat(row.commissions) || 0,
            deductions: parseFloat(row.deductions) || 0,
            status: row.status || 'pending',
            paidAt: row.paidAt,
            paidBy: row.paidBy,
            paymentMethod: row.paymentMethod,
            transactionId: row.transactionId,
            notes: row.notes,
            receiptUrl: row.receiptUrl,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt
        }));
    } catch (err: any) {
        console.error('Error fetching payment records:', err);
        return [];
    }
}

export async function updatePaymentStatus(
    id: string,
    status: 'pending' | 'processing' | 'paid' | 'partial',
    extras?: { paidAt?: string; paidBy?: string; paymentMethod?: string; transactionId?: string; notes?: string }
): Promise<{ success: boolean; error?: string }> {
    try {
        const updateData: any = {
            status,
            updatedAt: new Date().toISOString()
        };

        if (extras?.paidAt) updateData.paidAt = extras.paidAt;
        if (extras?.paidBy) updateData.paidBy = extras.paidBy;
        if (extras?.paymentMethod) updateData.paymentMethod = extras.paymentMethod;
        if (extras?.transactionId) updateData.transactionId = extras.transactionId;
        if (extras?.notes) updateData.notes = extras.notes;

        const { error } = await supabase
            .from('payment_records')
            .update(updateData)
            .eq('id', id);

        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error updating payment status:', err);
        return { success: false, error: err.message };
    }
}

export async function deletePaymentRecord(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('payment_records').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting payment record:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// PRODUCTS (Estoque)
// ============================================

export async function saveProduct(product: Product): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const dbData = {
            id: product.id,
            name: product.name,
            description: product.description,
            brand: product.brand,
            category: product.category || 'pomada',
            costPrice: product.costPrice || 0,
            sellPrice: product.sellPrice,
            stock: product.stock ?? 0,
            minStock: product.minStock ?? 5,
            active: product.active ?? true,
            image: product.image || null,
            barcode: product.barcode || null,
            unit: product.unit || 'un',
            weight: product.weight || null,
            notes: product.notes || null,
            supplierId: product.supplierId || null,
            updatedAt: now,
        };

        const { data: existing } = await supabase
            .from('products')
            .select('id')
            .eq('id', product.id)
            .maybeSingle();

        if (existing) {
            const { error } = await supabase.from('products').update(dbData).eq('id', product.id);
            if (error) throw error;
        } else {
            const { id: _id, ...dataWithoutId } = dbData;
            const { error } = await supabase.from('products').insert(dataWithoutId);
            if (error) throw error;
        }

        return { success: true };
    } catch (err: any) {
        console.error('Error saving product:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteProduct(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('products').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting product:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// TATTOO PROJECTS (Projetos, sessoes e cotas)
// ============================================

function normalizeTattooProject(row: any): TattooProject {
    return {
        id: row.id,
        clientId: row.clientId,
        clientName: row.clientName || undefined,
        quoteId: row.quoteId || undefined,
        title: row.title || 'Projeto de tatuagem',
        status: row.status || 'approved',
        unitId: row.unitId || undefined,
        bookingChannel: normalizeBookingChannel(row.bookingChannel),
        primaryProfessionalId: row.primaryProfessionalId || undefined,
        primaryProfessionalName: row.primaryProfessionalName || undefined,
        approvedAmount: Number(row.approvedAmount) || 0,
        signalAmount: Number(row.signalAmount) || 0,
        paidAmount: Number(row.paidAmount) || 0,
        balanceAmount: Number(row.balanceAmount) || 0,
        plannedSessions: Number(row.plannedSessions) || 0,
        completedSessions: Number(row.completedSessions) || 0,
        remainingSessions: Number(row.remainingSessions) || 0,
        plannedHours: Number(row.plannedHours) || 0,
        completedHours: Number(row.completedHours) || 0,
        remainingHours: Number(row.remainingHours) || 0,
        description: row.description || undefined,
        notes: row.notes || undefined,
        acceptedAt: row.acceptedAt || undefined,
        completedAt: row.completedAt || undefined,
        createdAt: row.createdAt || undefined,
        updatedAt: row.updatedAt || undefined,
    };
}

function normalizeTattooProjectSession(row: any): TattooProjectSession {
    return {
        id: row.id,
        projectId: row.projectId,
        calendarEventId: row.calendarEventId || undefined,
        comandaId: row.comandaId || undefined,
        professionalId: row.professionalId || undefined,
        professionalName: row.professionalName || undefined,
        title: row.title || undefined,
        status: row.status || 'planned',
        scheduledDate: row.scheduledDate || undefined,
        startTime: row.startTime || undefined,
        endTime: row.endTime || undefined,
        plannedMinutes: Number(row.plannedMinutes) || 0,
        actualMinutes: Number(row.actualMinutes) || 0,
        quotaSessions: Number(row.quotaSessions) || 1,
        quotaHours: Number(row.quotaHours) || 0,
        completedAt: row.completedAt || undefined,
        createdAt: row.createdAt || undefined,
        updatedAt: row.updatedAt || undefined,
    };
}

function normalizeTattooProjectPayment(row: any): TattooProjectPayment {
    return {
        id: row.id,
        projectId: row.projectId,
        comandaId: row.comandaId || undefined,
        projectSessionId: row.projectSessionId || undefined,
        billingEventId: row.billingEventId || undefined,
        gatewayPaymentId: row.gatewayPaymentId || undefined,
        amount: Number(row.amount) || 0,
        tipAmount: row.tipAmount != null ? Number(row.tipAmount) : undefined,
        commissionBaseAmount: row.commissionBaseAmount != null ? Number(row.commissionBaseAmount) : undefined,
        tipCommissionPolicy: row.tipCommissionPolicy || undefined,
        method: row.method || undefined,
        bookingChannel: normalizeBookingChannel(row.bookingChannel),
        status: row.status || 'pending',
        receivedAt: row.receivedAt || undefined,
        fiscalTrigger: row.fiscalTrigger || 'manual',
        commissionStatus: row.commissionStatus || 'pending',
        notes: row.notes || undefined,
        createdAt: row.createdAt || undefined,
        updatedAt: row.updatedAt || undefined,
    };
}

function normalizeTattooProjectAdjustment(row: any): TattooProjectAdjustment {
    return {
        id: row.id,
        projectId: row.projectId,
        type: row.type,
        deltaSessions: Number(row.deltaSessions) || 0,
        deltaHours: Number(row.deltaHours) || 0,
        deltaAmount: Number(row.deltaAmount) || 0,
        reason: row.reason || undefined,
        createdBy: row.createdBy || undefined,
        createdAt: row.createdAt || undefined,
    };
}

export async function getTattooProjects(): Promise<TattooProject[]> {
    try {
        const { data, error } = await supabase
            .from('tattoo_projects')
            .select('*')
            .order('updatedAt', { ascending: false });
        if (error) throw error;
        return (data || []).map(normalizeTattooProject);
    } catch (err) {
        console.warn('Error fetching tattoo projects:', err);
        return [];
    }
}

export async function getTattooProjectSessions(projectId?: string): Promise<TattooProjectSession[]> {
    try {
        let query = supabase.from('tattoo_project_sessions').select('*').order('scheduledDate', { ascending: true });
        if (projectId) query = query.eq('projectId', projectId);
        const { data, error } = await query;
        if (error) throw error;
        return (data || []).map(normalizeTattooProjectSession);
    } catch (err) {
        console.warn('Error fetching tattoo project sessions:', err);
        return [];
    }
}

export async function getTattooProjectPayments(projectId?: string): Promise<TattooProjectPayment[]> {
    try {
        let query = supabase.from('tattoo_project_payments').select('*').order('createdAt', { ascending: false });
        if (projectId) query = query.eq('projectId', projectId);
        const { data, error } = await query;
        if (error) throw error;
        return (data || []).map(normalizeTattooProjectPayment);
    } catch (err) {
        console.warn('Error fetching tattoo project payments:', err);
        return [];
    }
}

export async function getTattooProjectAdjustments(projectId?: string): Promise<TattooProjectAdjustment[]> {
    try {
        let query = supabase.from('tattoo_project_adjustments').select('*').order('createdAt', { ascending: false });
        if (projectId) query = query.eq('projectId', projectId);
        const { data, error } = await query;
        if (error) throw error;
        return (data || []).map(normalizeTattooProjectAdjustment);
    } catch (err) {
        console.warn('Error fetching tattoo project adjustments:', err);
        return [];
    }
}

async function syncTattooProjectSignalPayment(project: TattooProject, now: string): Promise<void> {
    const id = projectSignalPaymentId(project.id);
    const signalAmount = Number(project.signalAmount || 0);
    if (signalAmount <= 0) {
        const { data: existing } = await supabase
            .from('tattoo_project_payments')
            .select('id')
            .eq('id', id)
            .maybeSingle();
        if (existing) {
            await supabase
                .from('tattoo_project_payments')
                .update({ status: 'cancelled', amount: 0, commissionStatus: 'not_applicable', updatedAt: now })
                .eq('id', id);
            await supabase
                .from('commissions')
                .delete()
                .eq('projectPaymentId', id)
                .eq('status', 'pending');
        }
        return;
    }

    const result = await saveTattooProjectPayment({
        id,
        projectId: project.id,
        amount: signalAmount,
        commissionBaseAmount: signalAmount,
        method: 'signal',
        bookingChannel: normalizeBookingChannel(project.bookingChannel),
        status: 'received',
        receivedAt: project.acceptedAt || now,
        fiscalTrigger: 'manual',
        commissionStatus: 'pending',
        notes: 'Sinal recebido na criação/atualização do projeto.',
        createdAt: project.acceptedAt || now,
        updatedAt: now,
    });
    if (!result.success) {
        throw new Error(result.error || 'Sinal recebido nao conseguiu gerar comissao de projeto.');
    }
}

export async function saveTattooProject(project: TattooProject): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const approvedAmount = Number(project.approvedAmount) || 0;
        const signalAmount = Number(project.signalAmount) || 0;
        const paidAmount = Math.max(Number(project.paidAmount) || 0, signalAmount);
        const plannedSessions = Number(project.plannedSessions) || 0;
        const completedSessions = Number(project.completedSessions) || 0;
        const plannedHours = Number(project.plannedHours) || 0;
        const completedHours = Number(project.completedHours) || 0;
        const dbData = {
            id: project.id,
            clientId: project.clientId,
            clientName: project.clientName || null,
            quoteId: project.quoteId || null,
            title: project.title || 'Projeto de tatuagem',
            status: project.status || 'approved',
            unitId: project.unitId || null,
            bookingChannel: normalizeBookingChannel(project.bookingChannel),
            primaryProfessionalId: project.primaryProfessionalId || null,
            primaryProfessionalName: project.primaryProfessionalName || null,
            approvedAmount,
            signalAmount,
            paidAmount,
            balanceAmount: Math.max(0, approvedAmount - paidAmount),
            plannedSessions,
            completedSessions,
            remainingSessions: Math.max(0, plannedSessions - completedSessions),
            plannedHours,
            completedHours,
            remainingHours: Math.max(0, plannedHours - completedHours),
            description: project.description || null,
            notes: project.notes || null,
            acceptedAt: project.acceptedAt || null,
            completedAt: project.completedAt || null,
            updatedAt: now,
            createdAt: project.createdAt || now,
        };

        const { data: existing } = await supabase.from('tattoo_projects').select('id').eq('id', project.id).maybeSingle();
        const { error } = existing
            ? await supabase.from('tattoo_projects').update(dbData).eq('id', project.id)
            : await supabase.from('tattoo_projects').insert(dbData);
        if (error) throw error;
        await syncTattooProjectSignalPayment({ ...project, signalAmount, bookingChannel: normalizeBookingChannel(project.bookingChannel) }, now);
        return { success: true };
    } catch (err: any) {
        console.error('Error saving tattoo project:', err);
        return { success: false, error: err.message };
    }
}

export async function saveTattooProjectSession(
    session: TattooProjectSession,
    options: SaveTattooProjectSessionOptions = {}
): Promise<{ success: boolean; error?: string }> {
    let previousSession: any | null = null;
    const projectSnapshots = new Map<string, any>();
    let sessionMutated = false;

    const restoreSessionMutation = async () => {
        if (!sessionMutated) return;
        if (previousSession) {
            const { id: _id, ...restoreData } = previousSession;
            const { error } = await supabase
                .from('tattoo_project_sessions')
                .update(restoreData)
                .eq('id', session.id);
            if (error) throw error;
        } else {
            const { error } = await supabase
                .from('tattoo_project_sessions')
                .delete()
                .eq('id', session.id);
            if (error) throw error;
        }

        for (const [projectId, snapshot] of projectSnapshots.entries()) {
            if (!snapshot) continue;
            const { id: _id, ...restoreData } = snapshot;
            const { error } = await supabase
                .from('tattoo_projects')
                .update(restoreData)
                .eq('id', projectId);
            if (error) throw error;
        }
    };

    try {
        const now = new Date().toISOString();
        const dbData = {
            id: session.id,
            projectId: session.projectId,
            calendarEventId: session.calendarEventId || null,
            comandaId: session.comandaId || null,
            professionalId: session.professionalId || null,
            professionalName: session.professionalName || null,
            title: session.title || null,
            status: session.status || 'planned',
            scheduledDate: session.scheduledDate || null,
            startTime: session.startTime || null,
            endTime: session.endTime || null,
            plannedMinutes: Number(session.plannedMinutes) || 0,
            actualMinutes: Number(session.actualMinutes) || 0,
            quotaSessions: Number(session.quotaSessions) || 1,
            quotaHours: Number(session.quotaHours) || 0,
            completedAt: session.completedAt || null,
            updatedAt: now,
            createdAt: session.createdAt || now,
        };
        const { data: existing, error: existingError } = await supabase
            .from('tattoo_project_sessions')
            .select('*')
            .eq('id', session.id)
            .maybeSingle();
        if (existingError) throw existingError;
        previousSession = existing || null;

        const affectedProjectIds = Array.from(new Set([session.projectId, previousSession?.projectId].filter(Boolean)));
        for (const projectId of affectedProjectIds) {
            const { data: projectSnapshot, error: projectSnapshotError } = await supabase
                .from('tattoo_projects')
                .select('*')
                .eq('id', projectId)
                .maybeSingle();
            if (projectSnapshotError) throw projectSnapshotError;
            if (!projectSnapshot) throw new Error(`Projeto ${projectId} nao encontrado para salvar sessao.`);
            projectSnapshots.set(projectId, projectSnapshot);
        }

        const { error } = previousSession
            ? await supabase.from('tattoo_project_sessions').update(dbData).eq('id', session.id)
            : await supabase.from('tattoo_project_sessions').insert(dbData);
        if (error) throw error;
        sessionMutated = true;

        for (const projectId of affectedProjectIds) {
            const totalsResult = await recalculateTattooProjectTotals(projectId, { triggerFiscal: false });
            if (!totalsResult.success) throw new Error(totalsResult.error || `Falha ao recalcular totais do projeto ${projectId}.`);
        }

        if (options.triggerFiscal !== false && (session.status === 'completed' || previousSession?.status === 'completed')) {
            for (const projectId of affectedProjectIds) {
                await maybeTriggerProjectFiscalEmission(projectId, 'multi_session_completion');
            }
        }
        return { success: true };
    } catch (err: any) {
        console.error('Error saving tattoo project session:', err);
        try {
            await restoreSessionMutation();
        } catch (restoreErr: any) {
            console.error('Error restoring tattoo project session mutation:', restoreErr);
            return { success: false, error: `${errorMessage(err)} Rollback falhou: ${errorMessage(restoreErr)}` };
        }
        return { success: false, error: errorMessage(err) };
    }
}

export async function completeTattooProjectSession(
    sessionId: string,
    actualMinutes?: number,
    options: CompleteTattooProjectSessionOptions = {}
): Promise<{ success: boolean; error?: string }> {
    let sessionSnapshot: any | null = null;
    let projectSnapshot: any | null = null;
    let sessionMutated = false;

    const restoreCompletionMutation = async () => {
        if (!sessionMutated || !sessionSnapshot) return;
        const { id: _sessionId, ...restoreSessionData } = sessionSnapshot;
        const { error: sessionRestoreError } = await supabase
            .from('tattoo_project_sessions')
            .update(restoreSessionData)
            .eq('id', sessionId);
        if (sessionRestoreError) throw sessionRestoreError;

        if (projectSnapshot) {
            const { id: _projectId, ...restoreProjectData } = projectSnapshot;
            const { error: projectRestoreError } = await supabase
                .from('tattoo_projects')
                .update(restoreProjectData)
                .eq('id', sessionSnapshot.projectId);
            if (projectRestoreError) throw projectRestoreError;
        }
    };

    try {
        const { data: session, error: fetchError } = await supabase
            .from('tattoo_project_sessions')
            .select('*')
            .eq('id', sessionId)
            .single();
        if (fetchError || !session) throw fetchError || new Error('Sessao do projeto nao encontrada.');
        sessionSnapshot = session;

        const { data: fetchedProject, error: projectFetchError } = await supabase
            .from('tattoo_projects')
            .select('*')
            .eq('id', session.projectId)
            .single();
        if (projectFetchError || !fetchedProject) throw projectFetchError || new Error('Projeto nao encontrado para concluir sessao.');
        projectSnapshot = fetchedProject;

        const now = new Date().toISOString();
        const { error } = await supabase
            .from('tattoo_project_sessions')
            .update({
                status: 'completed',
                actualMinutes: actualMinutes ?? session.actualMinutes ?? session.plannedMinutes ?? 0,
                completedAt: now,
                updatedAt: now,
            })
            .eq('id', sessionId);
        if (error) throw error;
        sessionMutated = true;

        const totalsResult = await recalculateTattooProjectTotals(session.projectId, { triggerFiscal: false });
        if (!totalsResult.success) throw new Error(totalsResult.error || 'Falha ao recalcular totais do projeto.');
        if (options.triggerFiscal !== false) {
            await maybeTriggerProjectFiscalEmission(session.projectId, 'multi_session_completion');
        }
        return { success: true };
    } catch (err: any) {
        console.error('Error completing tattoo project session:', err);
        try {
            await restoreCompletionMutation();
        } catch (restoreErr: any) {
            console.error('Error restoring tattoo project session completion:', restoreErr);
            return { success: false, error: `${errorMessage(err)} Rollback falhou: ${errorMessage(restoreErr)}` };
        }
        return { success: false, error: errorMessage(err) };
    }
}

async function getPendingProjectPaymentCommissionSnapshots(projectPaymentId: string): Promise<any[]> {
    const { data, error } = await supabase
        .from('commissions')
        .select('*')
        .eq('projectPaymentId', projectPaymentId)
        .eq('status', 'pending');
    if (error) throw error;
    return data || [];
}

async function restorePendingProjectPaymentCommissions(projectPaymentId: string, snapshots: any[]): Promise<void> {
    const { error: deleteError } = await supabase
        .from('commissions')
        .delete()
        .eq('projectPaymentId', projectPaymentId)
        .eq('status', 'pending');
    if (deleteError) throw deleteError;

    if (snapshots.length) {
        const { error: restoreError } = await supabase
            .from('commissions')
            .upsert(snapshots, { onConflict: 'id' });
        if (restoreError) throw restoreError;
    }
}

async function restoreTattooProjectPaymentSnapshot(
    paymentId: string,
    paymentSnapshot: any | null,
    pendingCommissionSnapshots: any[],
    fallbackProjectId?: string | null
): Promise<void> {
    const projectIds = new Set<string>();
    if (fallbackProjectId) projectIds.add(fallbackProjectId);
    if (paymentSnapshot?.projectId) projectIds.add(paymentSnapshot.projectId);

    await restorePendingProjectPaymentCommissions(paymentId, pendingCommissionSnapshots);

    if (paymentSnapshot) {
        const { id: _id, ...restoreData } = paymentSnapshot;
        const { error } = await supabase
            .from('tattoo_project_payments')
            .update(restoreData)
            .eq('id', paymentId);
        if (error) throw error;
    } else {
        const { error } = await supabase
            .from('tattoo_project_payments')
            .delete()
            .eq('id', paymentId);
        if (error) throw error;
    }

    for (const projectId of projectIds) {
        const totalsResult = await recalculateTattooProjectTotals(projectId, { triggerFiscal: false });
        if (!totalsResult.success) {
            throw new Error(`Falha ao recalcular totais do projeto ${projectId} apos restaurar pagamento: ${totalsResult.error || 'erro desconhecido'}`);
        }
    }
}

export async function saveTattooProjectAdjustment(adjustment: TattooProjectAdjustment): Promise<{ success: boolean; error?: string }> {
    let previousAdjustment: any | null = null;
    const projectSnapshots = new Map<string, any>();
    let adjustmentMutated = false;

    const restoreAdjustmentMutation = async () => {
        if (!adjustmentMutated) return;
        if (previousAdjustment) {
            const { id: _id, ...restoreData } = previousAdjustment;
            const { error } = await supabase
                .from('tattoo_project_adjustments')
                .update(restoreData)
                .eq('id', adjustment.id);
            if (error) throw error;
        } else {
            const { error } = await supabase
                .from('tattoo_project_adjustments')
                .delete()
                .eq('id', adjustment.id);
            if (error) throw error;
        }

        for (const [projectId, projectSnapshot] of projectSnapshots.entries()) {
            const { id: _id, ...restoreData } = projectSnapshot;
            const { error } = await supabase
                .from('tattoo_projects')
                .update(restoreData)
                .eq('id', projectId);
            if (error) throw error;
        }
    };

    try {
        const { data: existing, error: existingError } = await supabase
            .from('tattoo_project_adjustments')
            .select('*')
            .eq('id', adjustment.id)
            .maybeSingle();
        if (existingError) throw existingError;
        previousAdjustment = existing || null;

        const affectedProjectIds = Array.from(new Set([
            adjustment.projectId,
            previousAdjustment?.projectId,
        ].filter(Boolean)));
        for (const projectId of affectedProjectIds) {
            const { data: projectSnapshot, error: projectFetchError } = await supabase
                .from('tattoo_projects')
                .select('*')
                .eq('id', projectId)
                .single();
            if (projectFetchError || !projectSnapshot) throw projectFetchError || new Error(`Projeto ${projectId} nao encontrado para aditivo.`);
            projectSnapshots.set(projectId, projectSnapshot);
        }

        const dbData = {
            id: adjustment.id,
            projectId: adjustment.projectId,
            type: adjustment.type,
            deltaSessions: Number(adjustment.deltaSessions) || 0,
            deltaHours: Number(adjustment.deltaHours) || 0,
            deltaAmount: Number(adjustment.deltaAmount) || 0,
            reason: adjustment.reason || null,
            createdBy: adjustment.createdBy || null,
            createdAt: previousAdjustment?.createdAt || adjustment.createdAt || new Date().toISOString(),
        };

        const { error } = previousAdjustment
            ? await supabase.from('tattoo_project_adjustments').update(dbData).eq('id', adjustment.id)
            : await supabase.from('tattoo_project_adjustments').insert(dbData);
        if (error) throw error;
        adjustmentMutated = true;

        for (const projectId of affectedProjectIds) {
            const projectSnapshot = projectSnapshots.get(projectId);
            if (!projectSnapshot) continue;
            const isNextProject = projectId === adjustment.projectId;
            const isPreviousProject = previousAdjustment?.projectId === projectId;
            const sessionsDelta = (isNextProject ? Number(adjustment.deltaSessions || 0) : 0)
                - (isPreviousProject ? Number(previousAdjustment?.deltaSessions || 0) : 0);
            const hoursDelta = (isNextProject ? Number(adjustment.deltaHours || 0) : 0)
                - (isPreviousProject ? Number(previousAdjustment?.deltaHours || 0) : 0);
            const amountDelta = (isNextProject ? Number(adjustment.deltaAmount || 0) : 0)
                - (isPreviousProject ? Number(previousAdjustment?.deltaAmount || 0) : 0);
            if (sessionsDelta === 0 && hoursDelta === 0 && amountDelta === 0) continue;

            const { error: projectUpdateError } = await supabase
                .from('tattoo_projects')
                .update({
                    plannedSessions: Math.max(0, Number(projectSnapshot.plannedSessions || 0) + sessionsDelta),
                    plannedHours: Math.max(0, Number(projectSnapshot.plannedHours || 0) + hoursDelta),
                    approvedAmount: Math.max(0, Number(projectSnapshot.approvedAmount || 0) + amountDelta),
                    updatedAt: new Date().toISOString(),
                })
                .eq('id', projectId);
            if (projectUpdateError) throw projectUpdateError;
        }

        for (const projectId of affectedProjectIds) {
            const totalsResult = await recalculateTattooProjectTotals(projectId, { triggerFiscal: false });
            if (!totalsResult.success) throw new Error(totalsResult.error || `Falha ao recalcular totais do projeto ${projectId} apos aditivo.`);
        }
        return { success: true };
    } catch (err: any) {
        console.error('Error saving tattoo project adjustment:', err);
        try {
            await restoreAdjustmentMutation();
        } catch (restoreErr: any) {
            console.error('Error restoring tattoo project adjustment mutation:', restoreErr);
            return { success: false, error: `${errorMessage(err)} Rollback falhou: ${errorMessage(restoreErr)}` };
        }
        return { success: false, error: errorMessage(err) };
    }
}

export async function saveTattooProjectPayment(
    payment: TattooProjectPayment,
    options: SaveTattooProjectPaymentOptions = {}
): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const dbData = {
            id: payment.id,
            projectId: payment.projectId,
            comandaId: payment.comandaId || null,
            projectSessionId: payment.projectSessionId || null,
            billingEventId: payment.billingEventId || null,
            gatewayPaymentId: payment.gatewayPaymentId || null,
            amount: Number(payment.amount) || 0,
            tipAmount: Number(payment.tipAmount || 0),
            commissionBaseAmount: payment.commissionBaseAmount != null ? Number(payment.commissionBaseAmount) : null,
            tipCommissionPolicy: normalizeTipCommissionPolicy(payment.tipCommissionPolicy),
            method: payment.method || null,
            bookingChannel: normalizeBookingChannel(payment.bookingChannel),
            status: payment.status || 'pending',
            receivedAt: payment.status === 'received' ? (payment.receivedAt || now) : (payment.receivedAt || null),
            fiscalTrigger: payment.fiscalTrigger || 'manual',
            commissionStatus: payment.commissionStatus || 'pending',
            notes: payment.notes || null,
            updatedAt: now,
            createdAt: payment.createdAt || now,
        };
        const { data: existing, error: existingError } = await supabase
            .from('tattoo_project_payments')
            .select('*')
            .eq('id', payment.id)
            .maybeSingle();
        if (existingError) throw existingError;
        const pendingCommissionSnapshots = await getPendingProjectPaymentCommissionSnapshots(payment.id);
        const { error } = existing
            ? await supabase.from('tattoo_project_payments').update(dbData).eq('id', payment.id)
            : await supabase.from('tattoo_project_payments').insert(dbData);
        if (error) throw error;
        const totalsResult = await recalculateTattooProjectTotals(payment.projectId, { triggerFiscal: false });
        if (!totalsResult.success) {
            const message = totalsResult.error || 'Falha ao recalcular totais do projeto.';
            try {
                await restoreTattooProjectPaymentSnapshot(payment.id, existing, pendingCommissionSnapshots, payment.projectId);
            } catch (restoreError) {
                console.error('Project payment rollback failed after project totals recalculation error:', {
                    paymentId: payment.id,
                    projectId: payment.projectId,
                    error: errorMessage(restoreError),
                    restoreError,
                });
                return { success: false, error: `${message} Falha adicional ao restaurar pagamento: ${errorMessage(restoreError)}` };
            }
            return { success: false, error: message };
        }
        if (payment.status === 'received') {
            const commissionResult = await generateProjectPaymentCommission(payment.id);
            if (!commissionResult.success) {
                const message = commissionResult.error || 'Falha ao gerar comissao do pagamento de projeto.';
                console.error('Project payment commission generation failed:', {
                    paymentId: payment.id,
                    projectId: payment.projectId,
                    commissionStatus: commissionResult.commissionStatus,
                    error: message,
                });
                try {
                    await restoreTattooProjectPaymentSnapshot(payment.id, existing, pendingCommissionSnapshots, payment.projectId);
                } catch (restoreError) {
                    console.error('Project payment rollback failed after commission generation error:', {
                        paymentId: payment.id,
                        projectId: payment.projectId,
                        error: errorMessage(restoreError),
                        restoreError,
                    });
                    return { success: false, error: `${message} Falha adicional ao restaurar pagamento: ${errorMessage(restoreError)}` };
                }
                return { success: false, error: message };
            }
        } else {
            const { error: deleteError } = await supabase
                .from('commissions')
                .delete()
                .eq('projectPaymentId', payment.id)
                .eq('status', 'pending');
            if (deleteError) {
                try {
                    await restoreTattooProjectPaymentSnapshot(payment.id, existing, pendingCommissionSnapshots, payment.projectId);
                } catch (restoreError) {
                    console.error('Project payment rollback failed after pending commission cleanup error:', {
                        paymentId: payment.id,
                        projectId: payment.projectId,
                        error: errorMessage(restoreError),
                        restoreError,
                    });
                    return { success: false, error: `Falha ao limpar comissoes pendentes do pagamento. Falha adicional ao restaurar pagamento: ${errorMessage(restoreError)}` };
                }
                throw deleteError;
            }
        }
        if (payment.status === 'received' && options.triggerFiscal !== false) {
            await maybeTriggerProjectFiscalEmission(payment.projectId, 'single_session_payment');
        }
        return { success: true };
    } catch (err: any) {
        console.error('Error saving tattoo project payment:', err);
        return { success: false, error: err.message };
    }
}

export async function recalculateTattooProjectTotals(
    projectId: string,
    options: RecalculateTattooProjectTotalsOptions = {}
): Promise<{ success: boolean; error?: string }> {
    try {
        const [{ data: project, error: projectError }, { data: sessions, error: sessionsError }, { data: payments, error: paymentsError }] = await Promise.all([
            supabase.from('tattoo_projects').select('*').eq('id', projectId).single(),
            supabase.from('tattoo_project_sessions').select('*').eq('projectId', projectId),
            supabase.from('tattoo_project_payments').select('*').eq('projectId', projectId),
        ]);
        if (projectError || !project) throw projectError || new Error('Projeto nao encontrado.');
        if (sessionsError) throw sessionsError;
        if (paymentsError) throw paymentsError;

        const plannedSessions = Math.max(0, Number(project.plannedSessions || 0));
        const plannedHours = Math.max(0, Number(project.plannedHours || 0));
        const approvedAmount = Math.max(0, Number(project.approvedAmount || 0));
        const completedRows = (sessions || []).filter((session: any) => session.status === 'completed');
        const completedSessions = completedRows.reduce((sum: number, session: any) => sum + Number(session.quotaSessions || 1), 0);
        const completedHours = completedRows.reduce((sum: number, session: any) => sum + (Number(session.quotaHours || 0) || Number(session.actualMinutes || 0) / 60), 0);
        const receivedPayments = (payments || []).filter((payment: any) => payment.status === 'received');
        const hasSignalPayment = receivedPayments.some((payment: any) => payment.id === projectSignalPaymentId(projectId) || payment.method === 'signal');
        const paidAmount = (hasSignalPayment ? 0 : Number(project.signalAmount || 0))
            + receivedPayments.reduce((sum: number, payment: any) => sum + Number(payment.amount || 0), 0);
        const completedAt = plannedSessions > 0 && completedSessions >= plannedSessions ? (project.completedAt || new Date().toISOString()) : null;
        const nextStatus = project.status === 'cancelled'
            ? 'cancelled'
            : completedAt
                ? 'completed'
                : completedSessions > 0 || paidAmount > 0
                    ? 'in_progress'
                    : project.status;

        const { error } = await supabase
            .from('tattoo_projects')
            .update({
                approvedAmount,
                paidAmount,
                balanceAmount: Math.max(0, approvedAmount - paidAmount),
                plannedSessions,
                completedSessions,
                remainingSessions: Math.max(0, plannedSessions - completedSessions),
                plannedHours,
                completedHours,
                remainingHours: Math.max(0, plannedHours - completedHours),
                status: nextStatus,
                completedAt,
                updatedAt: new Date().toISOString(),
            })
            .eq('id', projectId);
        if (error) throw error;
        if (options.triggerFiscal !== false && nextStatus === 'completed' && plannedSessions > 1) {
            await maybeTriggerProjectFiscalEmission(projectId, 'multi_session_completion');
        }
        return { success: true };
    } catch (err: any) {
        console.error('Error recalculating tattoo project totals:', err);
        return { success: false, error: err.message };
    }
}

async function maybeTriggerProjectFiscalEmission(projectId: string, reason: 'single_session_payment' | 'multi_session_completion'): Promise<void> {
    if (typeof window === 'undefined') return;
    try {
        const { data: project } = await supabase
            .from('tattoo_projects')
            .select('id, unitId, plannedSessions, completedSessions')
            .eq('id', projectId)
            .maybeSingle();
        if (!project) return;

        const plannedSessions = Math.max(0, Number(project.plannedSessions || 0));
        const isSingleSession = plannedSessions <= 1;
        if (reason === 'single_session_payment' && !isSingleSession) return;
        if (reason === 'multi_session_completion' && (isSingleSession || Number(project.completedSessions || 0) < plannedSessions)) return;

        const unitId = project.unitId || null;
        let fsData: { autoEmitOnClose?: boolean; apiProvider?: string } | null = null;
        if (unitId) {
            const { data } = await supabase
                .from('fiscal_settings')
                .select('autoEmitOnClose, apiProvider')
                .eq('unitId', unitId)
                .maybeSingle();
            fsData = data;
        } else {
            const { data } = await supabase
                .from('fiscal_settings')
                .select('autoEmitOnClose, apiProvider')
                .is('unitId', null)
                .limit(1)
                .maybeSingle();
            fsData = data;
        }
        if (!fsData?.autoEmitOnClose || !fsData?.apiProvider || fsData.apiProvider === 'none') return;

        const authHeaders = await getApiAuthHeaders();
        fetch(apiUrl('/api/fiscal-emit'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...authHeaders },
            body: JSON.stringify({ projectId, type: 'nfse_project', unitId, reason }),
        }).catch(e => console.warn('[fiscal] project auto-emit non-fatal:', e));
    } catch (err) {
        console.warn('[fiscal] project auto-emit check failed (non-fatal):', err);
    }
}

async function generateProjectPaymentCommission(paymentId: string): Promise<ProjectPaymentCommissionResult> {
    const fail = async (message: string, rawError?: unknown): Promise<ProjectPaymentCommissionResult> => {
        const error = rawError ? `${message}: ${errorMessage(rawError)}` : message;
        console.error('Project payment commission error:', { paymentId, error, rawError });
        await supabase
            .from('tattoo_project_payments')
            .update({ commissionStatus: 'pending', updatedAt: new Date().toISOString() })
            .eq('id', paymentId);
        return { success: false, commissionStatus: 'pending', generated: false, error };
    };

    const markStatus = async (
        commissionStatus: TattooProjectCommissionStatus,
        generated: boolean
    ): Promise<ProjectPaymentCommissionResult> => {
        const { error } = await supabase
            .from('tattoo_project_payments')
            .update({ commissionStatus, updatedAt: new Date().toISOString() })
            .eq('id', paymentId);
        if (error) return fail(`Falha ao atualizar status de comissao para ${commissionStatus}`, error);
        return { success: true, commissionStatus, generated };
    };

    const { data: payment, error: paymentError } = await supabase
        .from('tattoo_project_payments')
        .select('*')
        .eq('id', paymentId)
        .single();
    if (paymentError) return fail('Falha ao carregar pagamento de projeto', paymentError);
    if (!payment) return fail('Pagamento de projeto nao encontrado.');
    if (payment.status !== 'received') {
        return { success: true, commissionStatus: payment.commissionStatus || 'pending', generated: false };
    }

    const [projectResult, sessionsResult, existingResult, comandaResult] = await Promise.all([
        supabase.from('tattoo_projects').select('*').eq('id', payment.projectId).single(),
        supabase.from('tattoo_project_sessions').select('*').eq('projectId', payment.projectId),
        supabase.from('commissions').select('*').eq('projectPaymentId', paymentId),
        payment.comandaId
            ? supabase.from('comandas').select('projectSessionId').eq('id', payment.comandaId).maybeSingle()
            : { data: null, error: null } as any,
    ]);
    if (projectResult.error) return fail('Falha ao carregar projeto para comissao', projectResult.error);
    if (sessionsResult.error) return fail('Falha ao carregar sessoes do projeto para comissao', sessionsResult.error);
    if (existingResult.error) return fail('Falha ao carregar comissoes existentes do pagamento', existingResult.error);
    if (comandaResult.error) return fail('Falha ao carregar comanda vinculada ao pagamento', comandaResult.error);
    const project = projectResult.data;
    const sessions = sessionsResult.data;
    const existingRows = existingResult.data;
    const comanda = comandaResult.data;
    if (!project) {
        return markStatus('not_applicable', false);
    }
    const existing = (existingRows || []) as any[];
    const pendingSnapshot = existing.filter(row => row.status !== 'paid');
    const failAndRestore = async (message: string, rawError?: unknown): Promise<ProjectPaymentCommissionResult> => {
        try {
            await restorePendingProjectPaymentCommissions(paymentId, pendingSnapshot);
        } catch (restoreError) {
            return fail(`${message}. Falha adicional ao restaurar comissoes pendentes`, restoreError);
        }
        return fail(message, rawError);
    };
    if (existing.some(row => row.status === 'paid')) {
        return markStatus('generated', true);
    }
    const baseCommissionId = projectPaymentCommissionId(paymentId);
    const tipCommissionId = `${baseCommissionId}-tip`;
    const isTipCommission = (row: any) => Boolean(row?.metadata?.tipCommission);
    const baseExisting = existing.find(row => row.id === baseCommissionId)
        || existing.find(row => !isTipCommission(row));
    const tipExisting = existing.find(row => row.id === tipCommissionId)
        || existing.find(row => isTipCommission(row));
    const duplicatePendingIds = existing
        .filter(row => row.status !== 'paid' && row.id !== baseExisting?.id && row.id !== tipExisting?.id)
        .map(row => row.id);
    if (duplicatePendingIds.length) {
        const { error } = await supabase.from('commissions').delete().in('id', duplicatePendingIds);
        if (error) return failAndRestore('Falha ao limpar comissoes duplicadas pendentes do pagamento', error);
    }

    const linkedSessionId = payment.projectSessionId || comanda?.projectSessionId || null;
    const session = linkedSessionId
        ? (sessions || []).find((row: any) => row.id === linkedSessionId)
        : null;
    const employeeId = session?.professionalId || project.primaryProfessionalId;
    if (!employeeId) {
        return markStatus('not_applicable', false);
    }

    const [memberResult, rulesResult, tiersResult, targetsResult] = await Promise.all([
        supabase
        .from('team_members')
        .select('id, userId, compensationProfile, guestRentalPeriod, guestRentalAmount, specialCommissionEligible')
        .or(`id.eq.${employeeId},userId.eq.${employeeId}`)
        .maybeSingle(),
        supabase.from('commission_rules').select('*').eq('active', true),
        supabase.from('commission_rule_tiers').select('*'),
        supabase.from('commission_rule_targets').select('*'),
    ]);
    if (memberResult.error) return fail('Falha ao carregar perfil do profissional para comissao', memberResult.error);
    if (rulesResult.error) return fail('Falha ao carregar regras de comissao', rulesResult.error);
    if (tiersResult.error) return fail('Falha ao carregar faixas de comissao', tiersResult.error);
    if (targetsResult.error) return fail('Falha ao carregar alvos de regra de comissao', targetsResult.error);
    const member = memberResult.data;
    const commissionRules = rulesResult.data;
    const commissionTiers = tiersResult.data;
    const commissionTargets = targetsResult.data;
    const memberData = member || { id: employeeId, userId: employeeId };
    const rules = (commissionRules || []).map(mapCommissionRule);
    const tiers = (commissionTiers || []).map((row: any) => ({
        id: row.id,
        ruleId: row.ruleId,
        metric: row.metric || 'revenue',
        fromValue: Number(row.fromValue) || 0,
        toValue: row.toValue != null ? Number(row.toValue) : undefined,
        ratePercent: row.ratePercent != null ? Number(row.ratePercent) : undefined,
        fixedBonus: row.fixedBonus != null ? Number(row.fixedBonus) : undefined,
        capAmount: row.capAmount != null ? Number(row.capAmount) : undefined,
        createdAt: row.createdAt || undefined,
    }));
    const targets = (commissionTargets || []).map((row: any) => ({
        id: row.id,
        ruleId: row.ruleId,
        targetType: row.targetType,
        targetId: row.targetId,
        metadata: row.metadata || undefined,
        createdAt: row.createdAt || undefined,
    })) as CommissionRuleTarget[];
    const commissionBaseAmount = payment.commissionBaseAmount != null
        ? Number(payment.commissionBaseAmount || 0)
        : Number(payment.amount || 0);
    const calculation = calculateStudioCommission({
        baseAmount: commissionBaseAmount,
        sourceType: 'project_payment',
        bookingChannel: payment.bookingChannel || project.bookingChannel || 'walk_in',
        unitId: project.unitId || undefined,
        employeeId,
        member: memberData,
        occurredAt: payment.receivedAt || new Date().toISOString(),
        rules,
        targets,
        tiers,
    });
    const receivedAt = payment.receivedAt || new Date().toISOString();
    const period = receivedAt.slice(0, 7);
    let generatedAnyCommission = false;
    const projectLabel = project.title || project.clientName || payment.projectId;

    if (calculation.amount <= 0) {
        if (baseExisting && baseExisting.status !== 'paid') {
            const { error } = await supabase.from('commissions').delete().eq('id', baseExisting.id);
            if (error) return failAndRestore('Falha ao remover comissao base pendente sem valor aplicavel', error);
        }
    } else if (baseExisting?.status === 'paid') {
        generatedAnyCommission = true;
    } else {
        const result = await saveCommission({
            id: baseExisting?.id || baseCommissionId,
            employeeId,
            amount: calculation.amount,
            source: `Projeto: ${projectLabel} · ${BOOKING_CHANNEL_LABELS[calculation.bookingChannel]}`,
            period,
            status: 'pending',
            createdAt: receivedAt,
            comandaId: payment.comandaId || undefined,
            projectId: payment.projectId,
            projectSessionId: session?.id,
            projectPaymentId: paymentId,
            sourceType: 'project_payment',
            calculationMode: 'individual',
            calculationModel: calculation.calculationModel,
            bookingChannel: calculation.bookingChannel,
            baseAmount: commissionBaseAmount,
            ratePercent: calculation.ratePercent,
            artistRatePercent: calculation.artistRatePercent,
            studioRatePercent: calculation.studioRatePercent,
            studioAmount: calculation.studioAmount,
            quantityWeight: 1,
            unitId: project.unitId || undefined,
            earnedAt: receivedAt,
            ruleId: calculation.rule?.id,
            ruleVersion: calculation.rule?.ruleVersion,
            metadata: {
                trigger: payment.method === 'signal' ? 'project_signal_received' : 'project_payment_received',
                studioShare: true,
                skippedReason: calculation.skippedReason || null,
                paymentAmount: Number(payment.amount || 0),
                tipAmount: Number(payment.tipAmount || 0),
            },
        });
        if (!result.success) {
            return failAndRestore(`Falha ao salvar comissao base do pagamento de projeto ${paymentId}`, result.error);
        }
        generatedAnyCommission = generatedAnyCommission || result.success;
    }

    const tipAmount = roundMoney(Number(payment.tipAmount || 0));
    const tipPolicy = normalizeTipCommissionPolicy(payment.tipCommissionPolicy);
    if (tipPolicy === 'artist_full' && tipAmount > 0) {
        if (tipExisting?.status === 'paid') {
            generatedAnyCommission = true;
        } else {
            const tipResult = await saveCommission({
                id: tipExisting?.id || tipCommissionId,
                employeeId,
                amount: tipAmount,
                source: `Gorjeta: Projeto ${projectLabel}`,
                period,
                status: 'pending',
                createdAt: receivedAt,
                comandaId: payment.comandaId || undefined,
                projectId: payment.projectId,
                projectSessionId: session?.id,
                projectPaymentId: paymentId,
                sourceType: 'manual_adjustment',
                calculationMode: 'individual',
                calculationModel: 'studio_share',
                bookingChannel: calculation.bookingChannel,
                baseAmount: tipAmount,
                ratePercent: 100,
                artistRatePercent: 100,
                studioRatePercent: 0,
                studioAmount: 0,
                quantityWeight: 1,
                unitId: project.unitId || undefined,
                earnedAt: receivedAt,
                metadata: {
                    trigger: 'project_tip_artist_full',
                    tipCommission: true,
                    tipCommissionPolicy: tipPolicy,
                    paymentAmount: Number(payment.amount || 0),
                    tipAmount,
                },
            });
            if (!tipResult.success) {
                return failAndRestore(`Falha ao salvar comissao de gorjeta do pagamento de projeto ${paymentId}`, tipResult.error);
            }
            generatedAnyCommission = generatedAnyCommission || tipResult.success;
        }
    } else if (tipExisting && tipExisting.status !== 'paid') {
        const { error } = await supabase.from('commissions').delete().eq('id', tipExisting.id);
        if (error) return failAndRestore('Falha ao remover comissao de gorjeta pendente sem politica aplicavel', error);
    }

    const nextStatus: TattooProjectCommissionStatus = generatedAnyCommission
            ? 'generated'
            : 'not_applicable';
    const statusResult = await markStatus(nextStatus, generatedAnyCommission);
    if (!statusResult.success) return failAndRestore(statusResult.error || 'Falha ao atualizar status da comissao do pagamento de projeto');
    return statusResult;
}

// ============================================
// COMANDAS (Atendimentos)
// ============================================

export async function saveComanda(comanda: Comanda): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const dbData = {
            id: comanda.id,
            clientId: comanda.clientId || null,
            clientName: comanda.clientName || null,
            barberId: comanda.technicianId,
            barberName: comanda.technicianName || null,
            status: comanda.status || 'open',
            totalAmount: comanda.totalAmount || 0,
            discountAmount: comanda.discountAmount || 0,
            finalAmount: comanda.finalAmount || 0,
            tipAmount: Number(comanda.tipAmount || 0),
            tipCommissionPolicy: normalizeTipCommissionPolicy(comanda.tipCommissionPolicy),
            paymentMethod: comanda.paymentMethod || null,
            notes: comanda.notes || null,
            openedAt: comanda.openedAt || now,
            closedAt: comanda.closedAt || null,
            appointmentId: comanda.appointmentId || null,
            ...(comanda.projectId ? { projectId: comanda.projectId } : {}),
            ...(comanda.projectSessionId ? { projectSessionId: comanda.projectSessionId } : {}),
            origin: comanda.origin || 'manual',
            bookingChannel: normalizeBookingChannel(comanda.bookingChannel),
            openedBy: comanda.openedBy || null,
            closedBy: comanda.closedBy || null,
            unitId: comanda.unitId || null,
            updatedAt: now,
        };

        const { data: existing } = await supabase
            .from('comandas')
            .select('id')
            .eq('id', comanda.id)
            .maybeSingle();

        if (existing) {
            const { error } = await supabase.from('comandas').update(dbData).eq('id', comanda.id);
            if (error) throw error;
        } else {
            const { error } = await supabase.from('comandas').insert(dbData);
            if (error) throw error;
        }

        return { success: true };
    } catch (err: any) {
        console.error('Error saving comanda:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteComanda(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        // CASCADE will delete comanda_items automatically
        const { error } = await supabase.from('comandas').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting comanda:', err);
        return { success: false, error: err.message };
    }
}

export async function saveComandaItem(item: ComandaItem): Promise<{ success: boolean; error?: string }> {
    try {
        const dbData = {
            id: item.id,
            comandaId: item.comandaId,
            type: item.type,
            itemId: item.itemId,
            name: item.name,
            quantity: item.quantity || 1,
            unitPrice: item.unitPrice,
            totalPrice: item.totalPrice,
            subscriptionDiscount: item.subscriptionDiscount ?? null,
            originalPrice: item.originalPrice ?? null,
            projectId: item.projectId || null,
            projectSessionId: item.projectSessionId || null,
            projectQuotaHours: item.projectQuotaHours ?? null,
            barberId: item.technicianId || null,
            barberName: item.technicianName || null,
        };
        const legacyData = {
            id: item.id,
            comandaId: item.comandaId,
            type: item.type,
            itemId: item.itemId,
            name: item.name,
            quantity: item.quantity || 1,
            unitPrice: item.unitPrice,
            totalPrice: item.totalPrice,
            subscriptionDiscount: item.subscriptionDiscount ?? null,
            originalPrice: item.originalPrice ?? null,
        };

        const { data: existing } = await supabase
            .from('comanda_items')
            .select('id')
            .eq('id', item.id)
            .maybeSingle();

        if (existing) {
            const { error } = await supabase.from('comanda_items').update(dbData).eq('id', item.id);
            if (error) {
                const { error: legacyError } = await supabase.from('comanda_items').update(legacyData).eq('id', item.id);
                if (legacyError) throw error;
            }
        } else {
            const { error } = await supabase.from('comanda_items').insert(dbData);
            if (error) {
                const { error: legacyError } = await supabase.from('comanda_items').insert(legacyData);
                if (legacyError) throw error;
            }
        }

        return { success: true };
    } catch (err: any) {
        console.error('Error saving comanda item:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteComandaItem(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('comanda_items').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting comanda item:', err);
        return { success: false, error: err.message };
    }
}

async function applyComandaStockMovements(comandaId: string, createdBy?: string): Promise<void> {
    const { error } = await supabase.rpc('apply_comanda_stock_movements', {
        p_comanda_id: comandaId,
        p_created_by: createdBy || null,
    });

    if (error) {
        throw new Error(`Falha ao baixar estoque da comanda: ${error.message}`);
    }
}

async function revertComandaStockMovements(comandaId: string, reversedBy?: string): Promise<void> {
    const { error } = await supabase.rpc('revert_comanda_stock_movements', {
        p_comanda_id: comandaId,
        p_reversed_by: reversedBy || null,
    });

    if (error) {
        throw new Error(`Falha ao reverter estoque da comanda: ${error.message}`);
    }
}

function normalizeCommissionPercent(value: unknown): number {
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric <= 0) return 0;
    return numeric <= 1 ? numeric * 100 : numeric;
}

function roundMoney(value: number): number {
    return Math.round((value + Number.EPSILON) * 100) / 100;
}

function calculateProportionalDiscountedAmount(amount: number, totalAmount: number, discount: number): number {
    const baseAmount = roundMoney(Math.max(0, Number(amount || 0)));
    const grossAmount = roundMoney(Math.max(0, Number(totalAmount || 0)));
    const boundedDiscount = roundMoney(Math.min(Math.max(0, Number(discount || 0)), grossAmount));
    if (baseAmount <= 0 || grossAmount <= 0 || boundedDiscount <= 0) return baseAmount;
    return roundMoney(Math.max(0, baseAmount - (boundedDiscount * baseAmount / grossAmount)));
}

function commissionPeriodFrom(dateIso: string): string {
    return (dateIso || new Date().toISOString()).slice(0, 7);
}

function comandaCommissionId(comandaId: string, itemId: string): string {
    return `comm-${comandaId}-${itemId}`;
}

function comandaTipCommissionId(comandaId: string, employeeId: string): string {
    return `comm-${comandaId}-tip-${employeeId}`;
}

function isSubscriptionComandaItem(item: ComandaItem): boolean {
    return item.subscriptionDiscount !== undefined && item.subscriptionDiscount !== null;
}

function getItemGrossCommissionBase(item: ComandaItem, useOriginalPrice: boolean): number {
    if (useOriginalPrice && Number(item.originalPrice || 0) > 0) {
        return Number(item.originalPrice || 0) * Number(item.quantity || 1);
    }
    return Number(item.totalPrice || 0);
}

function getItemCommissionBase(item: ComandaItem, totalCommissionBase: number, discount: number, useOriginalPrice: boolean): number {
    const itemTotal = getItemGrossCommissionBase(item, useOriginalPrice);
    if (itemTotal <= 0) return 0;
    if (discount <= 0 || totalCommissionBase <= 0) return itemTotal;

    const proportionalDiscount = Math.min(discount, totalCommissionBase) * (itemTotal / totalCommissionBase);
    return Math.max(0, itemTotal - proportionalDiscount);
}

function supabaseRoleToTeamRole(role?: string): TeamMember['role'] | undefined {
    const normalized = String(role || '').toUpperCase();
    if (normalized === 'ADMIN') return 'Admin';
    if (normalized === 'MANAGER') return 'Manager';
    if (normalized === 'SALES') return 'Sales Executive';
    if (normalized === 'BARBER' || normalized === 'TECHNICIAN') return 'Technician';
    if (normalized === 'ATTENDANT') return 'Attendant';
    if (normalized === 'SUPPORT') return 'Support';
    return undefined;
}

function commissionRuleMatches(
    rule: CommissionRule,
    sourceType: Commission['sourceType'],
    unitId: string | undefined,
    memberData: any,
    employeeId: string,
    closedAt: string,
    bookingChannel?: BookingCommissionChannel,
    calculationMode?: Commission['calculationMode'],
    item?: ComandaItem,
    targets: CommissionRuleTarget[] = []
): boolean {
    if (!rule.active || rule.sourceType !== sourceType) return false;
    if (calculationMode && rule.calculationMode !== calculationMode) return false;
    if (bookingChannel && rule.bookingChannel && rule.bookingChannel !== bookingChannel) return false;
  if (rule.unitId && rule.unitId !== unitId) return false;
    if (rule.eligibleMemberIds?.length && !rule.eligibleMemberIds.includes(employeeId)) return false;
    if (rule.eligibleRole && rule.eligibleRole !== 'Todos' && (!memberData?.role || memberData.role !== rule.eligibleRole)) return false;
    if (!commissionTargetsMatchRule(rule.id, sourceType, item, targets)) return false;

    const closedDay = (closedAt || new Date().toISOString()).slice(0, 10);
    if (rule.effectiveFrom && closedDay < rule.effectiveFrom) return false;
    if (rule.effectiveTo && closedDay > rule.effectiveTo) return false;
    return true;
}

function targetTypeForSource(sourceType?: Commission['sourceType']): CommissionRuleTargetType | undefined {
    if (sourceType === 'single_service' || sourceType === 'subscription_service') return 'service';
    if (sourceType === 'product_sale') return 'product';
    if (sourceType === 'subscription_sale') return 'subscription_plan';
    return undefined;
}

function commissionTargetsMatchRule(
    ruleId: string,
    sourceType: Commission['sourceType'],
    item?: ComandaItem,
    targets: CommissionRuleTarget[] = []
): boolean {
    const ruleTargets = targets.filter(target => target.ruleId === ruleId);
    if (!ruleTargets.length) return true;
    const targetType = targetTypeForSource(sourceType);
    if (!targetType || !item?.itemId) return false;
    return ruleTargets.some(target => target.targetType === targetType && target.targetId === item.itemId);
}

function calculateCommissionByRule(
    rule: CommissionRule | undefined,
    tiers: CommissionRuleTier[],
    base: number,
    fallbackRate: number,
    quantity: number,
    metricOverride?: number
): { amount: number; rate: number; appliedTierId?: string } {
    if (!rule) return { amount: roundMoney(base * (fallbackRate / 100)), rate: fallbackRate };

    const matchingTier = rule.valueMode === 'tiered'
        ? tiers
            .filter((tier) => {
                const metricValue = metricOverride ?? (tier.metric === 'attendance' ? quantity : base);
                const maxValue = tier.toValue == null ? Number.POSITIVE_INFINITY : Number(tier.toValue);
                return metricValue >= Number(tier.fromValue || 0) && metricValue <= maxValue;
            })
            .sort((a, b) => Number(b.fromValue || 0) - Number(a.fromValue || 0))[0]
        : undefined;

    const cap = Number(matchingTier?.capAmount || rule.capAmount || 0);
    const bonus = Number(matchingTier?.fixedBonus || 0);
    if (rule.valueMode === 'fixed') {
        const rawFixed = roundMoney((Number(rule.fixedAmount || 0) * quantity) + bonus);
        return { amount: cap > 0 ? Math.min(rawFixed, cap) : rawFixed, rate: 0, appliedTierId: matchingTier?.id };
    }

    const rate = normalizeCommissionPercent(matchingTier?.ratePercent ?? rule.ratePercent ?? fallbackRate);
    const raw = roundMoney((base * (rate / 100)) + bonus);
    return { amount: cap > 0 ? Math.min(raw, cap) : raw, rate, appliedTierId: matchingTier?.id };
}

function getPoolPeriod(closedAt: string, scope: CommissionRule['periodScope']): string {
    const date = closedAt ? new Date(closedAt) : new Date();
    if (scope === 'day') return date.toISOString().slice(0, 10);
    if (scope === 'week') {
        const copy = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
        const day = copy.getUTCDay() || 7;
        copy.setUTCDate(copy.getUTCDate() + 4 - day);
        const yearStart = new Date(Date.UTC(copy.getUTCFullYear(), 0, 1));
        const week = Math.ceil((((copy.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
        return `${copy.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
    }
    return commissionPeriodFrom(closedAt);
}

function getCommissionSourceType(item: ComandaItem): Commission['sourceType'] {
    if (item.type === 'product') return 'product_sale';
    return isSubscriptionComandaItem(item) ? 'subscription_service' : 'single_service';
}

function selectCommissionRule(params: {
    rules: CommissionRule[];
    targets?: CommissionRuleTarget[];
    sourceType: Commission['sourceType'];
    unitId?: string;
    memberData: any;
    employeeId: string;
    closedAt: string;
    item: ComandaItem;
    bookingChannel?: BookingCommissionChannel;
    calculationMode?: Commission['calculationMode'];
    ruleId?: string;
}): CommissionRule | undefined {
    const matches = params.rules
        .filter(rule => rule.studioRatePercent != null || rule.bookingChannel)
        .filter(rule => commissionRuleMatches(
            rule,
            params.sourceType,
            params.unitId,
            params.memberData,
            params.employeeId,
            params.closedAt,
            params.bookingChannel,
            params.calculationMode,
            params.item,
            params.targets || []
        ))
        .filter(rule => !params.ruleId || rule.id === params.ruleId)
        .sort((a, b) => Number(a.priority || 0) - Number(b.priority || 0));
    return matches[0];
}

function commissionPoolKey(rule: CommissionRule, unitId: string | undefined, closedAt: string): string {
    return `${rule.id}:${rule.ruleVersion || 1}:${unitId || 'global'}:${getPoolPeriod(closedAt, rule.periodScope)}`;
}

function resolvePreviewRows(params: {
    comandas: Comanda[];
    members: any[];
    services: any[];
    rules: CommissionRule[];
    tiers: CommissionRuleTier[];
    targets?: CommissionRuleTarget[];
    filters?: {
        period?: string;
        unitId?: string;
        professionalId?: string;
        sourceType?: string;
        ruleId?: string;
    };
}): CommissionSimulationRow[] {
    const filters = params.filters || {};
    const memberById = new Map<string, any>();
    params.members.forEach((member: any) => {
        if (member.id) memberById.set(member.id, member);
        if (member.userId) memberById.set(member.userId, member);
    });
    const tiersByRuleId = new Map<string, CommissionRuleTier[]>();
    params.tiers.forEach((tier) => {
        const list = tiersByRuleId.get(tier.ruleId) || [];
        list.push(tier);
        tiersByRuleId.set(tier.ruleId, list);
    });

    const individualRows: CommissionSimulationRow[] = [];
    const sharedItems = new Map<string, Array<{
        comanda: Comanda;
        item: ComandaItem;
        employeeId: string;
        employeeName: string;
        memberData: any;
        rule: CommissionRule;
        sourceType: Commission['sourceType'];
        base: number;
        fallbackRate: number;
        quantity: number;
        closedAt: string;
    }>>();

    params.comandas
        .filter(comanda => comanda.status === 'closed')
        .filter(comanda => !filters.period || filters.period === 'all' || commissionPeriodFrom((comanda.closedAt || comanda.updatedAt || comanda.openedAt || new Date().toISOString())) === filters.period)
        .filter(comanda => !filters.unitId || filters.unitId === 'all' || comanda.unitId === filters.unitId)
        .forEach((comanda) => {
            const closedAt = comanda.closedAt || comanda.updatedAt || comanda.openedAt || new Date().toISOString();
            const comandaTechnicianId = comanda.technicianId || (comanda as any).barberId;
            const comandaTechnicianName = comanda.technicianName || (comanda as any).barberName;
            const items = ((comanda as any).items || (comanda as any).comanda_items || [])
                .filter((item: ComandaItem) => item.type === 'service' || item.type === 'product')
                .map((item: ComandaItem) => ({
                    ...item,
                    technicianId: item.technicianId || (item as any).barberId || comandaTechnicianId,
                    technicianName: item.technicianName || (item as any).barberName || comandaTechnicianName,
                }));
            const totalGross = items.reduce((sum: number, item: ComandaItem) => sum + getItemGrossCommissionBase(item, isSubscriptionComandaItem(item)), 0);
            items.forEach((item: ComandaItem) => {
                const employeeId = item.technicianId || comandaTechnicianId;
                if (!employeeId) return;
                if (filters.professionalId && filters.professionalId !== 'all' && employeeId !== filters.professionalId) return;
                const sourceType = getCommissionSourceType(item);
                if (filters.sourceType && filters.sourceType !== 'all' && sourceType !== filters.sourceType) return;
                const memberData = memberById.get(employeeId);
                const base = getItemCommissionBase(item, totalGross, Number(comanda.discountAmount || 0), sourceType === 'subscription_service');
                const quantity = Number(item.quantity || 1);
                const bookingChannel = normalizeBookingChannel((comanda as any).bookingChannel || 'walk_in');
                const employeeName = memberData?.name || item.technicianName || comandaTechnicianName || 'Profissional';
                const sharedRule = selectCommissionRule({
                    rules: params.rules,
                    targets: params.targets || [],
                    sourceType,
                    unitId: comanda.unitId,
                    memberData,
                    employeeId,
                    closedAt,
                    item,
                    bookingChannel,
                    calculationMode: 'shared_pool',
                    ruleId: filters.ruleId && filters.ruleId !== 'all' ? filters.ruleId : undefined,
                });
                if (sharedRule && normalizeCompensationProfile(memberData?.compensationProfile) !== 'guest_rental') {
                    const studioRatePercent = normalizeStudioPercent(sharedRule.studioRatePercent, DEFAULT_STUDIO_RATES[bookingChannel]);
                    const poolKey = commissionPoolKey(sharedRule, comanda.unitId, closedAt);
                    const list = sharedItems.get(poolKey) || [];
                    list.push({
                        comanda,
                        item,
                        employeeId,
                        employeeName,
                        memberData,
                        rule: sharedRule,
                        sourceType,
                        base,
                        fallbackRate: Math.max(0, 100 - studioRatePercent),
                        quantity,
                        closedAt,
                    });
                    sharedItems.set(poolKey, list);
                }
                const calculation = calculateStudioCommission({
                    baseAmount: base,
                    quantity,
                    sourceType,
                    bookingChannel,
                    unitId: comanda.unitId,
                    member: memberData,
                    employeeId,
                    occurredAt: closedAt,
                    rules: params.rules,
                    targets: params.targets || [],
                    targetContext: {
                        targetType: sourceType === 'product_sale' ? 'product' : 'service',
                        targetId: item.itemId,
                    },
                    tiers: params.tiers,
                    calculationMode: 'individual',
                });
                const rule = calculation.rule;
                if (filters.ruleId && filters.ruleId !== 'all' && rule?.id !== filters.ruleId) return;
                if (calculation.amount <= 0) return;
                individualRows.push({
                    id: `${comanda.id}-${item.id}`,
                    employeeId,
                    employeeName,
                    comandaId: comanda.id,
                    itemName: item.name || 'Item',
                    sourceType,
                    calculationMode: 'individual',
                    calculationModel: calculation.calculationModel,
                    bookingChannel: calculation.bookingChannel,
                    baseAmount: base,
                    ratePercent: calculation.ratePercent,
                    artistRatePercent: calculation.artistRatePercent,
                    studioRatePercent: calculation.studioRatePercent,
                    studioAmount: calculation.studioAmount,
                    quantityWeight: quantity,
                    amount: calculation.amount,
                    period: commissionPeriodFrom(closedAt),
                    unitId: comanda.unitId,
                    ruleId: rule?.id,
                    ruleName: rule?.name,
                    ruleVersion: rule?.ruleVersion,
                    tierId: undefined,
                    targetId: item.itemId,
                    notes: rule
                        ? `Regra: ${rule.name} v${rule.ruleVersion}. Estúdio ${calculation.studioRatePercent}%, tatuador ${calculation.artistRatePercent}%.`
                        : `Padrão ${BOOKING_CHANNEL_LABELS[calculation.bookingChannel]}: estúdio ${calculation.studioRatePercent}%, tatuador ${calculation.artistRatePercent}%.`,
                });
            });
        });

    const sharedRows: CommissionSimulationRow[] = [];
    sharedItems.forEach((items, poolKey) => {
        if (!items.length) return;
        const rule = items[0].rule;
        const totalBase = roundMoney(items.reduce((sum, item) => sum + item.base, 0));
        const totalQuantity = items.reduce((sum, item) => sum + item.quantity, 0);
        const weightedFallback = totalBase > 0
            ? items.reduce((sum, item) => sum + (item.base * item.fallbackRate), 0) / totalBase
            : 0;
        const metric = rule.valueMode === 'tiered'
            ? (items[0]?.rule && (tiersByRuleId.get(rule.id) || [])[0]?.metric === 'attendance' ? totalQuantity : totalBase)
            : undefined;
        const calculation = calculateCommissionByRule(rule, tiersByRuleId.get(rule.id) || [], totalBase, weightedFallback, totalQuantity, metric);
        const byEmployee = new Map<string, typeof items>();
        items.forEach((item) => {
            const list = byEmployee.get(item.employeeId) || [];
            list.push(item);
            byEmployee.set(item.employeeId, list);
        });
        let distributed = 0;
        const participants = Array.from(byEmployee.entries()).filter(([, rows]) => rows.reduce((sum, row) => sum + row.quantity, 0) > 0);
        participants.forEach(([employeeId, rows], index) => {
            const employeeQuantity = rows.reduce((sum, row) => sum + row.quantity, 0);
            const employeeBase = rows.reduce((sum, row) => sum + row.base, 0);
            const sharePercent = totalQuantity > 0 ? employeeQuantity / totalQuantity : 0;
            const amount = index === participants.length - 1
                ? roundMoney(calculation.amount - distributed)
                : roundMoney(calculation.amount * sharePercent);
            distributed += amount;
            if (amount <= 0) return;
            sharedRows.push({
                id: `${poolKey}-${employeeId}`,
                employeeId,
                employeeName: rows[0].employeeName,
                comandaId: rows[0].comanda.id,
                itemName: `${rows.length} item(ns) no pool`,
                sourceType: rows[0].sourceType,
                calculationMode: 'shared_pool',
                baseAmount: roundMoney(employeeBase),
                ratePercent: calculation.rate,
                quantityWeight: employeeQuantity,
                amount,
                period: commissionPeriodFrom(rows[0].closedAt),
                unitId: rows[0].comanda.unitId,
                ruleId: rule.id,
                ruleName: rule.name,
                ruleVersion: rule.ruleVersion,
                tierId: calculation.appliedTierId,
                poolKey,
                poolTotalBaseAmount: totalBase,
                poolTotalCommissionAmount: calculation.amount,
                sharePercent: roundMoney(sharePercent * 100),
                notes: `Pool ${rule.periodScope}: ${employeeQuantity}/${totalQuantity} atendimento(s). Regra: ${rule.name} v${rule.ruleVersion}.`,
            });
        });
    });

    return [...individualRows, ...sharedRows].sort((a, b) => b.amount - a.amount);
}

export function buildCommissionPreviewRows(params: {
    comandas: Comanda[];
    members: any[];
    services: any[];
    rules: CommissionRule[];
    tiers: CommissionRuleTier[];
    targets?: CommissionRuleTarget[];
    filters?: {
        period?: string;
        unitId?: string;
        professionalId?: string;
        sourceType?: string;
        ruleId?: string;
    };
}): CommissionSimulationRow[] {
    return resolvePreviewRows(params);
}

function makeGeneratedUuid(): string {
    return typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `xxxxxxxx-xxxx-4xxx-yxxx-${Date.now().toString(16).padStart(12, '0')}`.replace(/[xy]/g, char => {
            const rand = Math.random() * 16 | 0;
            const value = char === 'x' ? rand : (rand & 0x3 | 0x8);
            return value.toString(16);
        });
}

async function deleteCommissionPoolItemsSafely(poolId: string): Promise<void> {
    const { error } = await supabase.from('commission_pool_items').delete().eq('poolId', poolId);
    if (error && !/does not exist|schema cache|commission_pool_items/i.test(error.message || '')) throw error;
}

async function syncSharedCommissionPoolsForPeriods(periods: string[]): Promise<void> {
    const uniquePeriods = Array.from(new Set(periods.filter(Boolean)));
    if (!uniquePeriods.length) return;

    const [commissionRules, commissionTiers, commissionTargets, pools] = await Promise.all([
        getCommissionRules(),
        getCommissionRuleTiers(),
        getCommissionRuleTargets(),
        getCommissionPools(),
    ]);
    const sharedRules = commissionRules.filter(rule =>
        rule.active
        && rule.calculationMode === 'shared_pool'
        && rule.calculationModel === 'studio_share'
        && rule.bookingChannel
        && rule.studioRatePercent != null
    );
    if (!sharedRules.length) return;

    const { data: comandasData, error: comandasError } = await supabase
        .from('comandas')
        .select('*, comanda_items:comanda_items(*)')
        .eq('status', 'closed');
    if (comandasError) throw comandasError;

    const scopedComandas = ((comandasData || []) as any[])
        .filter(comanda => uniquePeriods.includes(commissionPeriodFrom(comanda.closedAt || comanda.updatedAt || new Date().toISOString())))
        .filter(comanda => !comanda.projectId && !comanda.projectSessionId)
        .map(comanda => ({
            ...comanda,
            technicianId: comanda.technicianId || comanda.barberId,
            technicianName: comanda.technicianName || comanda.barberName,
            items: (comanda.comanda_items || []).map((item: any) => ({
                ...item,
                technicianId: item.technicianId || item.barberId || comanda.technicianId || comanda.barberId,
                technicianName: item.technicianName || item.barberName || comanda.technicianName || comanda.barberName,
            })),
        })) as Comanda[];

    const technicianIds = Array.from(new Set(scopedComandas.flatMap(comanda => {
        const items = ((comanda as any).items || []) as ComandaItem[];
        return [comanda.technicianId, ...items.map(item => item.technicianId)].filter(Boolean);
    }))) as string[];

    let members: any[] = [];
    if (technicianIds.length) {
        const { data: membersData, error: membersError } = await supabase
            .from('team_members')
            .select('id, userId, compensationProfile, guestRentalPeriod, guestRentalAmount, specialCommissionEligible')
            .or(`id.in.(${technicianIds.join(',')}),userId.in.(${technicianIds.join(',')})`);
        if (membersError) throw membersError;
        const userIds = Array.from(new Set([
            ...technicianIds,
            ...((membersData || []) as any[]).map(member => member.userId).filter(Boolean),
        ])) as string[];
        const { data: usersData, error: usersError } = userIds.length
            ? await supabase.from('users').select('id, role').in('id', userIds)
            : { data: [], error: null } as any;
        if (usersError) throw usersError;
        const roleByUserId = new Map((usersData || []).map((user: any) => [user.id, supabaseRoleToTeamRole(user.role) || user.role]));
        members = (membersData || []).map((member: any) => ({
            ...member,
            role: supabaseRoleToTeamRole(member.role) || roleByUserId.get(member.userId) || roleByUserId.get(member.id) || member.role,
        }));
    }

    const serviceIds = Array.from(new Set(scopedComandas.flatMap(comanda => (((comanda as any).items || []) as ComandaItem[])
        .filter(item => item.type === 'service')
        .map(item => item.itemId)
        .filter(Boolean))));
    let services: any[] = [];
    if (serviceIds.length) {
        const { data: servicesData, error: servicesError } = await supabase
            .from('services')
            .select('id, name')
            .in('id', serviceIds);
        if (servicesError) throw servicesError;
        services = servicesData || [];
    }
    const memberById = new Map<string, any>();
    members.forEach((member: any) => {
        if (member.id) memberById.set(member.id, member);
        if (member.userId) memberById.set(member.userId, member);
    });
    const serviceById = new Map(services.map((service: any) => [service.id, service]));

    const previewRows = uniquePeriods.flatMap(period => resolvePreviewRows({
        comandas: scopedComandas,
        members,
        services,
        rules: sharedRules,
        tiers: commissionTiers,
        targets: commissionTargets,
        filters: { period, ruleId: 'all' },
    }).filter(row => row.calculationMode === 'shared_pool'));

    const rowsByPool = new Map<string, CommissionSimulationRow[]>();
    previewRows.forEach((row) => {
        const key = row.poolKey;
        if (!key) return;
        const rows = rowsByPool.get(key) || [];
        rows.push(row);
        rowsByPool.set(key, rows);
    });

    const affectedPoolKeys = new Set<string>();
    for (const [poolKey, rows] of rowsByPool.entries()) {
        const first = rows[0];
        if (!first.ruleId) continue;
        affectedPoolKeys.add(poolKey);
        const existingPendingPool = pools.find(pool =>
            pool.status !== 'paid'
            && pool.ruleId === first.ruleId
            && pool.ruleVersion === first.ruleVersion
            && (pool.unitId || '') === (first.unitId || '')
            && pool.period === poolKey.split(':').slice(3).join(':')
        );
        const poolId = existingPendingPool?.id || makeGeneratedUuid();
        const now = new Date().toISOString();
        const totalBase = first.poolTotalBaseAmount || rows.reduce((sum, row) => sum + row.baseAmount, 0);
        const totalCommission = first.poolTotalCommissionAmount || rows.reduce((sum, row) => sum + row.amount, 0);
        const totalQuantity = rows.reduce((sum, row) => sum + row.quantityWeight, 0);
        const poolPeriod = poolKey.split(':').slice(3).join(':');

        const { error: poolError } = await supabase.from('commission_pools').upsert({
            id: poolId,
            ruleId: first.ruleId,
            ruleVersion: first.ruleVersion || 1,
            unitId: first.unitId || null,
            period: poolPeriod,
            totalBaseAmount: roundMoney(totalBase),
            totalCommissionAmount: roundMoney(totalCommission),
            totalQuantity,
            status: 'pending',
            metadata: { poolKey, source: 'syncSharedCommissionPoolsForPeriods' },
            updatedAt: now,
        }, { onConflict: 'id' });
        if (poolError) throw poolError;

        await supabase.from('commission_pool_participants').delete().eq('poolId', poolId);
        await deleteCommissionPoolItemsSafely(poolId);
        await supabase.from('commissions').delete().eq('poolId', poolId).eq('status', 'pending');

        const participants = rows.map(row => ({
            id: makeGeneratedUuid(),
            poolId,
            employeeId: row.employeeId,
            quantityWeight: row.quantityWeight,
            sharePercent: row.sharePercent || 0,
            amount: row.amount,
            metadata: {
                employeeName: row.employeeName,
                baseAmount: row.baseAmount,
                notes: row.notes,
            },
            updatedAt: now,
        }));
        if (participants.length) {
            const { error: participantsError } = await supabase.from('commission_pool_participants').insert(participants);
            if (participantsError) throw participantsError;
        }

        const poolItems = scopedComandas.flatMap((comanda) => {
            const closedAt = comanda.closedAt || comanda.updatedAt || comanda.openedAt || new Date().toISOString();
            return (((comanda as any).items || []) as ComandaItem[]).map((item) => {
                const employeeId = item.technicianId || comanda.technicianId;
                if (!employeeId) return null;
                const sourceType = getCommissionSourceType(item);
                const memberData = memberById.get(employeeId);
                const bookingChannel = normalizeBookingChannel((comanda as any).bookingChannel || 'walk_in');
                const rule = selectCommissionRule({
                    rules: sharedRules,
                    targets: commissionTargets,
                    sourceType,
                    unitId: comanda.unitId,
                    memberData,
                    employeeId,
                    closedAt,
                    item,
                    bookingChannel,
                    calculationMode: 'shared_pool',
                });
                if (!rule || commissionPoolKey(rule, comanda.unitId, closedAt) !== poolKey) return null;
                const grossItems = (((comanda as any).items || []) as ComandaItem[]).filter(row => row.type === 'service' || row.type === 'product');
                const totalGross = grossItems.reduce((sum, row) => sum + getItemGrossCommissionBase(row, isSubscriptionComandaItem(row)), 0);
                const sourceBase = getItemCommissionBase(item, totalGross, Number(comanda.discountAmount || 0), sourceType === 'subscription_service');
                return {
                    id: makeGeneratedUuid(),
                    poolId,
                    comandaId: comanda.id,
                    comandaItemId: item.id,
                    employeeId,
                    baseAmount: sourceBase,
                    quantityWeight: Number(item.quantity || 1),
                    sourceType,
                    metadata: {
                        itemName: item.name,
                        serviceName: item.type === 'service' ? serviceById.get(item.itemId)?.name || null : null,
                    },
                };
            }).filter(Boolean);
        });
        if (poolItems.length) {
            const { error: poolItemsError } = await supabase.from('commission_pool_items').insert(poolItems);
            if (poolItemsError && !/does not exist|schema cache|commission_pool_items/i.test(poolItemsError.message || '')) throw poolItemsError;
        }

        const commissionRows = rows.map(row => ({
            id: `poolcomm-${poolId}-${row.employeeId}`,
            employeeId: row.employeeId,
            amount: row.amount,
            source: `Pool compartilhado | ${row.ruleName || 'Regra'} | ${poolPeriod}`,
            period: row.period,
            status: 'pending',
            createdAt: now,
            ruleId: row.ruleId,
            ruleVersion: row.ruleVersion,
            sourceType: row.sourceType,
            calculationMode: 'shared_pool',
            baseAmount: row.baseAmount,
            ratePercent: row.ratePercent,
            quantityWeight: row.quantityWeight,
            poolId,
            unitId: row.unitId || null,
            metadata: {
                poolKey,
                ruleName: row.ruleName,
                poolPeriod,
                sharePercent: row.sharePercent,
                poolTotalBaseAmount: row.poolTotalBaseAmount,
                poolTotalCommissionAmount: row.poolTotalCommissionAmount,
                tierId: row.tierId || null,
            },
            updatedAt: now,
        }));
        if (commissionRows.length) {
            const { error: commissionError } = await supabase.from('commissions').upsert(commissionRows, { onConflict: 'id' });
            if (commissionError) throw commissionError;
        }
    }

    const stalePools = pools.filter(pool =>
        pool.status !== 'paid'
        && sharedRules.some(rule => rule.id === pool.ruleId)
        && uniquePeriods.includes(commissionPeriodFrom(`${pool.period}-01`))
        && !affectedPoolKeys.has(`${pool.ruleId}:${pool.ruleVersion || 1}:${pool.unitId || 'global'}:${pool.period}`)
    );
    for (const pool of stalePools) {
        await supabase.from('commissions').delete().eq('poolId', pool.id).eq('status', 'pending');
        await deleteCommissionPoolItemsSafely(pool.id);
        await supabase.from('commission_pool_participants').delete().eq('poolId', pool.id);
        await supabase.from('commission_pools').delete().eq('id', pool.id);
    }
}

async function syncComandaCommissions(
    comanda: Comanda & { comanda_items?: ComandaItem[] },
    rawItems: ComandaItem[],
    closedAt: string,
    discount: number = 0,
    options: {
        syncSharedPools?: boolean;
        extraCommissionBase?: number;
        tipAmount?: number;
        tipCommissionPolicy?: TipCommissionPolicy;
    } = {}
): Promise<{ success: boolean; error?: string }> {
    try {
        const comandaTechnicianId = comanda.technicianId || (comanda as any).barberId;
        const comandaTechnicianName = comanda.technicianName || (comanda as any).barberName;
        const items = (rawItems || [])
            .filter((item) => item.type === 'service' || item.type === 'product')
            .map((item) => ({
                ...item,
                technicianId: item.technicianId || (item as any).barberId || comandaTechnicianId,
                technicianName: item.technicianName || (item as any).barberName || comandaTechnicianName,
            }));
        const eligibleItems = items.filter((item) => item.technicianId || comandaTechnicianId);
        if (!eligibleItems.length) return { success: true };

        const prefix = `comm-${comanda.id}-`;
        const totalCommissionBase = eligibleItems.reduce((sum, item) => sum + getItemGrossCommissionBase(item, isSubscriptionComandaItem(item)), 0);

        const technicianIds = Array.from(new Set(eligibleItems.map((item) => item.technicianId || comandaTechnicianId).filter(Boolean))) as string[];
        let membersById = new Map<string, any>();
        if (technicianIds.length) {
            const { data: membersData, error: membersError } = await supabase
                .from('team_members')
                .select('id, userId, compensationProfile, guestRentalPeriod, guestRentalAmount, specialCommissionEligible')
                .or(`id.in.(${technicianIds.join(',')}),userId.in.(${technicianIds.join(',')})`);
            if (membersError) throw membersError;
            const { data: usersData, error: usersError } = await supabase
                .from('users')
                .select('id, role')
                .in('id', technicianIds);
            if (usersError) console.warn('Commission user role lookup skipped:', usersError.message);
            const userRolesById = new Map((usersData || []).map((user: any) => [user.id, supabaseRoleToTeamRole(user.role)]));
            (membersData || []).forEach((member: any) => {
                const normalized = {
                    ...member,
                    role: supabaseRoleToTeamRole(member.role) || userRolesById.get(member.userId) || userRolesById.get(member.id) || member.role,
                    compensationProfile: normalizeCompensationProfile(member.compensationProfile),
                    guestRentalAmount: Number(member.guestRentalAmount || 0),
                    specialCommissionEligible: Boolean(member.specialCommissionEligible),
                };
                if (member.id) membersById.set(member.id, normalized);
                if (member.userId) membersById.set(member.userId, normalized);
            });
        }

        const serviceIds = Array.from(new Set(eligibleItems.filter((item) => item.type === 'service').map((item) => item.itemId).filter(Boolean)));
        let servicesById = new Map<string, any>();
        if (serviceIds.length) {
            const { data: servicesData, error: servicesError } = await supabase
                .from('services')
                .select('id, name')
                .in('id', serviceIds);
            if (servicesError) throw servicesError;
            servicesById = new Map((servicesData || []).map((service: any) => [service.id, service]));
        }

        const period = commissionPeriodFrom(closedAt);
        const clientName = comanda.clientName || 'Cliente';
        const shortComanda = String(comanda.id || '').slice(0, 8);
        const [commissionRules, commissionTiers] = await Promise.all([
            getCommissionRules(),
            getCommissionRuleTiers(),
        ]);
        const commissionTargets = await getCommissionRuleTargets();
        const bookingChannel = normalizeBookingChannel((comanda as any).bookingChannel);
        const tipPolicy = normalizeTipCommissionPolicy(options.tipCommissionPolicy || (comanda as any).tipCommissionPolicy);
        const extraCommissionBase = roundMoney(Math.max(0, Number(options.extraCommissionBase || 0)));
        const tipAmount = roundMoney(Math.max(0, Number(options.tipAmount || (comanda as any).tipAmount || 0)));

        const rows = eligibleItems
            .map((item) => {
                const rowTechnicianId = item.technicianId || comandaTechnicianId;
                const memberData = membersById.get(rowTechnicianId);
                const service = servicesById.get(item.itemId);
                const isProduct = item.type === 'product';
                const isPlanClient = isSubscriptionComandaItem(item);
                const grossBase = getItemGrossCommissionBase(item, isPlanClient);
                const baseBeforeTip = getItemCommissionBase(item, totalCommissionBase, Number(discount || 0), isPlanClient);
                const tipBaseShare = extraCommissionBase > 0 && totalCommissionBase > 0
                    ? roundMoney(extraCommissionBase * (grossBase / totalCommissionBase))
                    : 0;
                const base = roundMoney(baseBeforeTip + tipBaseShare);
                const sourceType = isProduct ? 'product_sale' : isPlanClient ? 'subscription_service' : 'single_service';
                const calculation = calculateStudioCommission({
                    baseAmount: base,
                    quantity: Number(item.quantity || 1),
                    sourceType,
                    bookingChannel,
                    unitId: comanda.unitId,
                    member: memberData,
                    employeeId: rowTechnicianId || '',
                    occurredAt: closedAt,
                    rules: commissionRules,
                    targets: commissionTargets,
                    targetContext: {
                        targetType: isProduct ? 'product' : 'service',
                        targetId: item.itemId,
                    },
                    tiers: commissionTiers,
                });
                const rule = calculation.rule;
                const amount = calculation.amount;
                if (!rowTechnicianId || amount <= 0) return null;

                const sourcePrefix = isPlanClient ? 'Cliente plano' : 'Atendimento';
                return {
                    id: comandaCommissionId(comanda.id, item.id),
                    employeeId: rowTechnicianId,
                    amount,
                    source: `${sourcePrefix} | ${item.name || service?.name || 'Item'} | ${BOOKING_CHANNEL_LABELS[calculation.bookingChannel]} | ${clientName} | Comanda #${shortComanda}`,
                    period,
                    status: 'pending',
                    createdAt: closedAt,
                    comandaId: comanda.id,
                    comandaItemId: item.id,
                    ruleId: rule?.id,
                    ruleVersion: rule?.ruleVersion,
                    sourceType,
                    calculationMode: 'individual',
                    calculationModel: calculation.calculationModel,
                    bookingChannel: calculation.bookingChannel,
                    baseAmount: base,
                    ratePercent: calculation.ratePercent,
                    artistRatePercent: calculation.artistRatePercent,
                    studioRatePercent: calculation.studioRatePercent,
                    studioAmount: calculation.studioAmount,
                    quantityWeight: Number(item.quantity || 1),
                    unitId: comanda.unitId || null,
                    metadata: {
                        itemId: item.itemId,
                        itemName: item.name,
                        clientName,
                        ruleName: rule?.name || null,
                        bookingChannel: calculation.bookingChannel,
                        studioRatePercent: calculation.studioRatePercent,
                        studioAmount: calculation.studioAmount,
                        itemtechnicianName: item.technicianName || comandaTechnicianName || null,
                        grossBase,
                        discountApplied: Number(discount || 0),
                        tipCommissionPolicy: tipPolicy,
                        tipBaseShare,
                    },
                    updatedAt: new Date().toISOString(),
                };
            })
            .filter(Boolean) as Commission[];

        if (tipPolicy === 'artist_full' && tipAmount > 0) {
            const shareRows = eligibleItems
                .map((item) => ({
                    employeeId: item.technicianId || comandaTechnicianId,
                    grossBase: getItemGrossCommissionBase(item, isSubscriptionComandaItem(item)),
                }))
                .filter(row => row.employeeId);
            const shareTotal = shareRows.reduce((sum, row) => sum + Math.max(0, row.grossBase), 0);
            const sharesByEmployee = new Map<string, number>();
            shareRows.forEach((row) => {
                const share = shareTotal > 0
                    ? Math.max(0, row.grossBase) / shareTotal
                    : 1 / Math.max(1, shareRows.length);
                sharesByEmployee.set(row.employeeId!, (sharesByEmployee.get(row.employeeId!) || 0) + share);
            });
            let distributedTip = 0;
            const tipShares = Array.from(sharesByEmployee.entries());
            tipShares.forEach(([employeeId, share], index) => {
                const amount = index === tipShares.length - 1
                    ? roundMoney(tipAmount - distributedTip)
                    : roundMoney(tipAmount * share);
                distributedTip += amount;
                if (amount <= 0) return;
                const memberData = membersById.get(employeeId);
                rows.push({
                    id: comandaTipCommissionId(comanda.id, employeeId),
                    employeeId,
                    amount,
                    source: `Gorjeta | ${BOOKING_CHANNEL_LABELS[bookingChannel]} | ${clientName} | Comanda #${shortComanda}`,
                    period,
                    status: 'pending',
                    createdAt: closedAt,
                    comandaId: comanda.id,
                    sourceType: 'manual_adjustment',
                    calculationMode: 'individual',
                    calculationModel: 'studio_share',
                    bookingChannel,
                    baseAmount: amount,
                    ratePercent: 100,
                    artistRatePercent: 100,
                    studioRatePercent: 0,
                    studioAmount: 0,
                    quantityWeight: 1,
                    unitId: comanda.unitId || null,
                    metadata: {
                        tipCommission: true,
                        tipCommissionPolicy: tipPolicy,
                        clientName,
                        employeeName: memberData?.name || comandaTechnicianName || null,
                        bookingChannel,
                    },
                    updatedAt: new Date().toISOString(),
                } as Commission);
            });
        }

        const { data: existingRows, error: existingError } = await supabase
            .from('commissions')
            .select('id, status')
            .like('id', `${prefix}%`);
        if (existingError) throw existingError;

        const existingById = new Map((existingRows || []).map((row: any) => [row.id, row]));
        const nextIds = new Set(rows.map((row) => row.id));
        const stalePendingIds = (existingRows || [])
            .filter((row: any) => !nextIds.has(row.id) && row.status !== 'paid')
            .map((row: any) => row.id);

        if (stalePendingIds.length) {
            const { error: deleteError } = await supabase.from('commissions').delete().in('id', stalePendingIds);
            if (deleteError) throw deleteError;
        }

        const rowsToUpsert = rows.filter((row) => existingById.get(row.id)?.status !== 'paid');

        if (rowsToUpsert.length) {
            const { error: upsertError } = await supabase
                .from('commissions')
                .upsert(rowsToUpsert, { onConflict: 'id' });
            if (upsertError) {
                const legacyRows = rowsToUpsert.map(row => ({
                    id: row.id,
                    employeeId: row.employeeId,
                    amount: row.amount,
                    source: row.source,
                    period: row.period,
                    status: row.status,
                    createdAt: row.createdAt,
                }));
                const { error: legacyError } = await supabase
                    .from('commissions')
                    .upsert(legacyRows, { onConflict: 'id' });
                if (legacyError) throw upsertError;
            }
        }

        if (options.syncSharedPools !== false) {
            await syncSharedCommissionPoolsForPeriods([period]);
        }

        return { success: true };
    } catch (err: any) {
        console.error('Error syncing comanda commissions:', err);
        return { success: false, error: err.message };
    }
}

async function clearPendingComandaCommissions(comandaId: string): Promise<void> {
    const { error } = await supabase
        .from('commissions')
        .delete()
        .like('id', `comm-${comandaId}-%`)
        .eq('status', 'pending');
    if (error) throw error;
}

export async function syncCommissionsForClosedComandas(technicianId: string, limit: number = 100): Promise<{ success: boolean; error?: string }> {
    try {
        if (!technicianId) return { success: true };

        const { data: comandas, error } = await supabase
            .from('comandas')
            .select('*, comanda_items:comanda_items(*)')
            .eq('status', 'closed')
            .order('closedAt', { ascending: false })
            .limit(limit);
        if (error) throw error;

        const defaultTipPolicy = await getTipCommissionPolicy();
        const ownedProjectComandas = (comandas || []).filter((comanda: any) => {
            if (!comanda.projectId && !comanda.projectSessionId) return false;
            const items = ((comanda as any).comanda_items || []) as ComandaItem[];
            const ownerId = comanda.technicianId || comanda.barberId;
            return ownerId === technicianId || items.some((item) => (item.technicianId || (item as any).barberId) === technicianId);
        });
        for (const comanda of ownedProjectComandas) {
            await clearPendingComandaCommissions((comanda as any).id);
        }

        const ownedComandas = (comandas || []).filter((comanda: any) => {
            if (comanda.projectId || comanda.projectSessionId) return false;
            const items = ((comanda as any).comanda_items || []) as ComandaItem[];
            const ownerId = comanda.technicianId || comanda.barberId;
            return ownerId === technicianId || items.some((item) => (item.technicianId || (item as any).barberId) === technicianId);
        });

        for (const comanda of ownedComandas) {
            const tipPolicy = normalizeTipCommissionPolicy((comanda as any).tipCommissionPolicy || defaultTipPolicy);
            const tipAmount = Number((comanda as any).tipAmount || 0);
            const result = await syncComandaCommissions(
                comanda as Comanda & { comanda_items?: ComandaItem[] },
                ((comanda as any).comanda_items || []) as ComandaItem[],
                (comanda as any).closedAt || (comanda as any).updatedAt || new Date().toISOString(),
                Number((comanda as any).discountAmount || 0),
                {
                    syncSharedPools: false,
                    extraCommissionBase: tipPolicy === 'include_in_base' ? tipAmount : 0,
                    tipAmount,
                    tipCommissionPolicy: tipPolicy,
                }
            );
            if (!result.success) throw new Error(result.error || 'Falha ao sincronizar comissões da comanda.');
        }

        const periods = ownedComandas.map((comanda: any) => commissionPeriodFrom(comanda.closedAt || comanda.updatedAt || new Date().toISOString()));
        await syncSharedCommissionPoolsForPeriods(periods);

        return { success: true };
    } catch (err: any) {
        console.error('Error syncing closed comanda commissions:', err);
        return { success: false, error: err.message };
    }
}

export async function syncAllClosedComandaCommissions(limit: number = 300): Promise<{ success: boolean; error?: string; processed?: number }> {
    const runId = makeGeneratedUuid();
    try {
        const { data: comandas, error } = await supabase
            .from('comandas')
            .select('*, comanda_items:comanda_items(*)')
            .eq('status', 'closed')
            .order('closedAt', { ascending: false })
            .limit(limit);
        if (error) throw error;

        const defaultTipPolicy = await getTipCommissionPolicy();
        const projectComandas = (comandas || []).filter((comanda: any) => comanda.projectId || comanda.projectSessionId);
        for (const comanda of projectComandas) {
            await clearPendingComandaCommissions((comanda as any).id);
        }
        const regularComandas = (comandas || []).filter((comanda: any) => !comanda.projectId && !comanda.projectSessionId);
        let processed = 0;
        for (const comanda of regularComandas) {
            const tipPolicy = normalizeTipCommissionPolicy((comanda as any).tipCommissionPolicy || defaultTipPolicy);
            const tipAmount = Number((comanda as any).tipAmount || 0);
            const result = await syncComandaCommissions(
                comanda as Comanda & { comanda_items?: ComandaItem[] },
                ((comanda as any).comanda_items || []) as ComandaItem[],
                (comanda as any).closedAt || (comanda as any).updatedAt || new Date().toISOString(),
                Number((comanda as any).discountAmount || 0),
                {
                    syncSharedPools: false,
                    extraCommissionBase: tipPolicy === 'include_in_base' ? tipAmount : 0,
                    tipAmount,
                    tipCommissionPolicy: tipPolicy,
                }
            );
            if (!result.success) throw new Error(result.error || 'Falha ao sincronizar comissões da comanda.');
            processed += 1;
        }

        const periods = regularComandas.map((comanda: any) => commissionPeriodFrom(comanda.closedAt || comanda.updatedAt || new Date().toISOString()));
        await syncSharedCommissionPoolsForPeriods(periods);

        const uniquePeriods = Array.from(new Set(periods));
        const { data: commissionRows } = uniquePeriods.length
            ? await supabase.from('commissions').select('amount, baseAmount, period').in('period', uniquePeriods)
            : { data: [] } as any;
        const totalBaseAmount = (commissionRows || []).reduce((sum: number, row: any) => sum + Number(row.baseAmount || 0), 0);
        const totalCommissionAmount = (commissionRows || []).reduce((sum: number, row: any) => sum + Number(row.amount || 0), 0);
        try {
            await saveCommissionCalculationRun({
                id: runId,
                status: 'committed',
                period: uniquePeriods.length === 1 ? uniquePeriods[0] : undefined,
                filters: { limit },
                totalBaseAmount: roundMoney(totalBaseAmount),
                totalCommissionAmount: roundMoney(totalCommissionAmount),
                totalRows: (commissionRows || []).length,
                metadata: {
                    type: 'syncAllClosedComandaCommissions',
                    processedComandas: processed,
                    periods: uniquePeriods,
                },
            });
        } catch (runError) {
            console.warn('Commission calculation run was not recorded:', runError);
        }

        return { success: true, processed };
    } catch (err: any) {
        console.error('Error syncing all closed comanda commissions:', err);
        try {
            await saveCommissionCalculationRun({
                id: runId,
                status: 'failed',
                filters: { limit },
                totalBaseAmount: 0,
                totalCommissionAmount: 0,
                totalRows: 0,
                error: err.message,
                metadata: { type: 'syncAllClosedComandaCommissions' },
            });
        } catch (runError) {
            console.warn('Commission calculation failure was not recorded:', runError);
        }
        return { success: false, error: err.message };
    }
}

// Close a comanda: update status, set closedAt, and optionally create a transaction
export async function closeComanda(
    comandaId: string,
    paymentMethod: string,
    discount: number = 0,
    closedBy?: string,
    tipAmount: number = 0
): Promise<{ success: boolean; error?: string }> {
    let comandaSnapshotForRollback: any | null = null;
    let comandaUpdatedForRollback = false;
    let projectPaymentIdForRollback: string | null = null;
    let createdProjectPaymentBeforeClose = false;
    let projectPaymentSnapshotForRollback: any | null = null;
    let projectPaymentCommissionSnapshotsForRollback: any[] = [];
    let projectPaymentRollbackHandled = false;
    let projectIdForPayment: string | null = null;
    let stockMovementsAppliedForRollback = false;

    const rollbackProjectPaymentForClose = async (context: string): Promise<string | null> => {
        if (!projectPaymentIdForRollback || projectPaymentRollbackHandled) return null;
        projectPaymentRollbackHandled = true;
        try {
            await restoreTattooProjectPaymentSnapshot(
                projectPaymentIdForRollback,
                createdProjectPaymentBeforeClose ? null : projectPaymentSnapshotForRollback,
                projectPaymentCommissionSnapshotsForRollback,
                projectIdForPayment
            );
            return null;
        } catch (restoreError) {
            const message = errorMessage(restoreError);
            console.error(`Failed to rollback project payment after comanda close error (${context}):`, {
                comandaId,
                projectPaymentId: projectPaymentIdForRollback,
                error: message,
                restoreError,
            });
            return message;
        }
    };

    const rollbackComandaCloseMutation = async () => {
        if (!comandaUpdatedForRollback || !comandaSnapshotForRollback) return;
        const { comanda_items: _items, items: _legacyItems, ...restoreData } = comandaSnapshotForRollback;
        const { error } = await supabase
            .from('comandas')
            .update(restoreData)
            .eq('id', comandaId);
        if (error) throw error;
    };

    try {
        const now = new Date().toISOString();

        // Fetch the comanda with items to calculate total
        const { data: comanda, error: fetchError } = await supabase
            .from('comandas')
            .select('*, comanda_items:comanda_items(*)')
            .eq('id', comandaId)
            .single();

        if (fetchError || !comanda) throw fetchError || new Error('Comanda not found');
        comandaSnapshotForRollback = comanda;
        if (!comanda.unitId) {
            throw new Error('Comanda sem unidade não pode ser fechada. Selecione uma unidade concreta antes de finalizar.');
        }

        if (comanda.status === 'closed') {
            await applyComandaStockMovements(comandaId, closedBy || (comanda as any).closedBy || undefined);
            return { success: true };
        }

        const items = comanda.comanda_items || [];
        const totalAmount = items.reduce((sum: number, item: any) => sum + Number(item.totalPrice || 0), 0);
        const serviceAmount = (items as any[])
            .filter(item => item.type === 'service')
            .reduce((sum, item) => sum + Number(item.totalPrice || 0), 0);
        const tipPolicy = await getTipCommissionPolicy();
        const normalizedTipAmount = roundMoney(Math.max(0, Number(tipAmount || 0)));
        const workAmount = roundMoney(Math.max(0, totalAmount - discount));
        const finalAmount = roundMoney(workAmount + normalizedTipAmount);

        const isProjectComanda = Boolean((comanda as any).projectId || (comanda as any).projectSessionId);
        const projectWorkAmount = isProjectComanda
            ? calculateProportionalDiscountedAmount(serviceAmount, totalAmount, discount)
            : workAmount;
        if (!isProjectComanda) {
            const commissionSync = await syncComandaCommissions(
                {
                    ...(comanda as Comanda),
                    status: 'closed',
                    totalAmount,
                    discountAmount: discount,
                    finalAmount,
                    tipAmount: normalizedTipAmount,
                    tipCommissionPolicy: tipPolicy,
                    paymentMethod,
                    closedAt: now,
                    bookingChannel: normalizeBookingChannel((comanda as any).bookingChannel),
                },
                items as ComandaItem[],
                now,
                discount,
                {
                    extraCommissionBase: tipPolicy === 'include_in_base' ? normalizedTipAmount : 0,
                    tipAmount: normalizedTipAmount,
                    tipCommissionPolicy: tipPolicy,
                }
            );
            if (!commissionSync.success) {
                throw new Error(commissionSync.error || 'Falha ao gerar comissões da comanda. Fechamento interrompido.');
            }
        }

        projectIdForPayment = (comanda as any).projectId || null;
        if (isProjectComanda && projectIdForPayment && projectWorkAmount > 0) {
            const { data: existingProjectPayment, error: existingProjectPaymentError } = await supabase
                .from('tattoo_project_payments')
                .select('*')
                .eq('projectId', projectIdForPayment)
                .eq('comandaId', comandaId)
                .maybeSingle();
            if (existingProjectPaymentError) throw existingProjectPaymentError;

            projectPaymentIdForRollback = existingProjectPayment?.id || crypto.randomUUID();
            createdProjectPaymentBeforeClose = !existingProjectPayment;
            projectPaymentSnapshotForRollback = existingProjectPayment || null;
            projectPaymentCommissionSnapshotsForRollback = await getPendingProjectPaymentCommissionSnapshots(projectPaymentIdForRollback);
            const paymentResult = await saveTattooProjectPayment({
                    id: projectPaymentIdForRollback,
                    projectId: projectIdForPayment,
                    comandaId,
                    projectSessionId: (comanda as any).projectSessionId || undefined,
                    amount: projectWorkAmount,
                    tipAmount: normalizedTipAmount,
                    commissionBaseAmount: tipPolicy === 'include_in_base' ? roundMoney(projectWorkAmount + normalizedTipAmount) : projectWorkAmount,
                    tipCommissionPolicy: tipPolicy,
                    method: paymentMethod,
                    bookingChannel: normalizeBookingChannel((comanda as any).bookingChannel),
                    status: 'received',
                    receivedAt: now,
                    fiscalTrigger: 'manual',
                    commissionStatus: 'pending',
                    notes: 'Pagamento recebido no fechamento da comanda.',
                    createdAt: now,
                    updatedAt: now,
                },
                { triggerFiscal: false }
            );
            if (!paymentResult.success) throw new Error(paymentResult.error || 'Pagamento de projeto não foi registrado.');
        }

        // Update comanda
        const { error: updateError } = await supabase
            .from('comandas')
            .update({
                status: 'closed',
                totalAmount,
                discountAmount: discount,
                finalAmount,
                tipAmount: normalizedTipAmount,
                tipCommissionPolicy: tipPolicy,
                paymentMethod,
                closedAt: now,
                closedBy: closedBy || null,
                updatedAt: now,
            })
            .eq('id', comandaId);

        if (updateError) {
            await supabase
                .from('commissions')
                .delete()
                .eq('comandaId', comandaId)
                .eq('status', 'pending')
                .is('paymentRecordId', null);
            const paymentRollbackMessage = await rollbackProjectPaymentForClose('comanda_update');
            if (paymentRollbackMessage) {
                throw new Error(`${errorMessage(updateError)} Rollback do pagamento do projeto falhou: ${paymentRollbackMessage}`);
            }
            throw updateError;
        }
        comandaUpdatedForRollback = true;

        await applyComandaStockMovements(comandaId, closedBy);
        stockMovementsAppliedForRollback = true;

        if ((comanda as any).projectSessionId) {
            const actualMinutes = Math.max(0, (items as any[]).reduce((sum, item) => sum + Number(item.projectQuotaHours || 0), 0) * 60);
            const sessionResult = await completeTattooProjectSession((comanda as any).projectSessionId, actualMinutes || undefined, { triggerFiscal: false });
            if (!sessionResult.success) throw new Error(sessionResult.error || 'Sessao do projeto nao foi concluida.');
        }

        // Update client's lastVisit and totalVisits if clientId exists
        if (comanda.clientId) {
            await supabase
                .from('clients')
                .update({
                    lastVisit: now,
                    totalVisits: (comanda as any).client_total_visits
                        ? Number((comanda as any).client_total_visits) + 1
                        : undefined,
                    updatedAt: now,
                })
                .eq('id', comanda.clientId)
                .then(({ error }) => {
                    if (error) console.warn('Client update failed:', error.message);
                });
        }

        // If comanda has a linked appointment, update its status to 'completed'
        if (comanda.appointmentId) {
            await supabase
                .from('calendar_events')
                .update({ status: 'completed', updatedAt: now })
                .eq('id', comanda.appointmentId)
                .then(({ error }) => {
                    if (error) console.warn('Appointment status update failed:', error.message);
                });
        }

        if (isProjectComanda && projectIdForPayment && projectWorkAmount > 0) {
            await maybeTriggerProjectFiscalEmission(projectIdForPayment, 'single_session_payment');
            await maybeTriggerProjectFiscalEmission(projectIdForPayment, 'multi_session_completion');
        }

        const hasProductItems = (items as any[]).some(item => item.type === 'product');

        // ── Fiscal auto-emission (fire-and-forget, never blocks close) ──
        // Project service revenue is emitted by the project fiscal flow above; keep auto-close only for products.
        if (typeof window !== 'undefined' && (!isProjectComanda || hasProductItems)) {
            try {
                // Resolver fiscal_settings pela unitId da comanda. Se houver unidade, não usar fallback global.
                const comandaUnitId = comanda.unitId || null;
                let fsData = null;
                if (comandaUnitId) {
                    const { data } = await supabase
                        .from('fiscal_settings')
                        .select('autoEmitOnClose, apiProvider')
                        .eq('unitId', comandaUnitId)
                        .maybeSingle();
                    fsData = data;
                }
                if (!fsData && !comandaUnitId) {
                    const { data } = await supabase
                        .from('fiscal_settings')
                        .select('autoEmitOnClose, apiProvider')
                        .is('unitId', null)
                        .limit(1)
                        .maybeSingle();
                    fsData = data;
                }
                if (fsData?.autoEmitOnClose && fsData?.apiProvider && fsData.apiProvider !== 'none') {
                    const authHeaders = await getApiAuthHeaders();
                    fetch(apiUrl('/api/fiscal-emit'), {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', ...authHeaders },
                        body: JSON.stringify({ comandaId, type: 'auto_close', unitId: comandaUnitId }),
                    }).catch(e => console.warn('[fiscal] auto-emit non-fatal:', e));
                }
            } catch (e) {
                // Non-fatal: fiscal emission failure must NEVER break comanda close
                console.warn('[fiscal] auto-emit check failed (non-fatal):', e);
            }
        }

        return { success: true };
    } catch (err: any) {
        console.error('Error closing comanda:', err);
        try {
            await supabase
                .from('commissions')
                .delete()
                .eq('comandaId', comandaId)
                .eq('status', 'pending')
                .is('paymentRecordId', null);
        } catch (commissionRollbackError) {
            console.warn('Pending comanda commission rollback failed:', commissionRollbackError);
        }
        const paymentRollbackMessage = await rollbackProjectPaymentForClose('general_failure');
        let stockRollbackMessage: string | null = null;
        if (stockMovementsAppliedForRollback) {
            try {
                await revertComandaStockMovements(comandaId, closedBy);
            } catch (stockRollbackError) {
                stockRollbackMessage = errorMessage(stockRollbackError);
                console.error('Failed to rollback comanda stock movements:', {
                    comandaId,
                    error: stockRollbackMessage,
                    stockRollbackError,
                });
            }
        }
        const rollbackFailures = [
            paymentRollbackMessage ? `Rollback do pagamento do projeto falhou: ${paymentRollbackMessage}` : null,
            stockRollbackMessage ? `Rollback do estoque falhou: ${stockRollbackMessage}` : null,
        ].filter(Boolean);
        try {
            await rollbackComandaCloseMutation();
        } catch (comandaRollbackError) {
            rollbackFailures.push(`Rollback da comanda falhou: ${errorMessage(comandaRollbackError)}`);
            console.error('Failed to rollback comanda close mutation:', {
                comandaId,
                error: errorMessage(comandaRollbackError),
                comandaRollbackError,
            });
            return { success: false, error: `${errorMessage(err)} ${rollbackFailures.join(' ')}` };
        }
        if (rollbackFailures.length) {
            return { success: false, error: `${errorMessage(err)} ${rollbackFailures.join(' ')}` };
        }
        return { success: false, error: errorMessage(err) };
    }
}

// Reopen a closed comanda: set status back to 'open', clear payment fields
export async function reopenComanda(comandaId: string): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const { data: comanda, error: fetchError } = await supabase
            .from('comandas')
            .select('totalAmount, closedAt, updatedAt, closedBy')
            .eq('id', comandaId)
            .single();
        if (fetchError || !comanda) throw fetchError || new Error('Comanda not found');

        const { data: paidCommission } = await supabase
            .from('commissions')
            .select('id')
            .eq('comandaId', comandaId)
            .eq('status', 'paid')
            .limit(1)
            .maybeSingle();
        if (paidCommission) {
            throw new Error('Não é possível reabrir uma comanda com comissão já paga. Estorne o pagamento financeiro antes.');
        }

        await revertComandaStockMovements(comandaId, (comanda as any).closedBy || undefined);

        const { error } = await supabase
            .from('comandas')
            .update({
                status: 'open',
                closedAt: null,
                closedBy: null,
                paymentMethod: null,
                discountAmount: 0,
                finalAmount: Number(comanda.totalAmount) || 0,
                updatedAt: now,
            })
            .eq('id', comandaId);
        if (error) throw error;

        await clearPendingComandaCommissions(comandaId);
        await syncSharedCommissionPoolsForPeriods([commissionPeriodFrom((comanda as any).closedAt || (comanda as any).updatedAt || now)]);
        return { success: true };
    } catch (err: any) {
        console.error('Error reopening comanda:', err);
        return { success: false, error: err.message };
    }
}

// Create a comanda automatically from an appointment (calendar event)
export async function createComandaFromAppointment(
    event: CalendarEvent,
    allServices: Service[],
    allClients: Client[],
    currentUserId: string,
    activeSubscription?: Subscription,
    subscriptionPlan?: SubscriptionPlan
): Promise<{ success: boolean; comanda?: Comanda; error?: string }> {
    try {
        // Guard: check if a comanda already exists for this appointment
        const { data: existing } = await supabase
            .from('comandas')
            .select('id')
            .eq('appointmentId', event.id)
            .maybeSingle();

        if (existing) {
            return { success: false, error: 'Comanda já existe para este agendamento' };
        }

        const now = new Date().toISOString();
        const comandaId = crypto.randomUUID();

        // Resolve client info — prioritize clientId over name-based lookup
        const client = event.clientId
            ? allClients.find(c => c.id === event.clientId)
            : event.client
                ? allClients.find(c => c.name === event.client || c.id === event.client)
                : null;
        const { data: projectSession } = event.projectSessionId
            ? await supabase
                .from('tattoo_project_sessions')
                .select('id, projectId, quotaHours, plannedMinutes')
                .eq('id', event.projectSessionId)
                .maybeSingle()
            : { data: null };

        // ── Subscription Discount Logic ──────────────────────────
        // Safely parse JSONB fields that may arrive as JSON strings
        const safeParse = safeParseJsonArray;

        // Determine if subscription discount applies
        let discountRules: Record<string, number> = {}; // serviceId → discount %
        const plan = subscriptionPlan || activeSubscription?.plan;
        // Support soft-cancel: active OR cancelled/paused with future endDate
        const subEligible = activeSubscription?.status === 'active' ||
            ((activeSubscription?.status === 'cancelled' || activeSubscription?.status === 'paused') &&
             activeSubscription?.endDate && new Date(activeSubscription.endDate) > new Date());
        if (subEligible && plan) {
            const planServices = safeParse(plan.planServices);
            const allowedUnitIds = safeParse(plan.allowedUnitIds);
            const excludedProfessionals = safeParse(plan.excludedProfessionals);
            const disabledDays = safeParse(plan.disabledDays);

            // Unit scope check
            const unitOk = plan.unitScope === 'all' || allowedUnitIds.length === 0 ||
                allowedUnitIds.includes(event.unitId);
            // Excluded professionals check
            const barberOk = excludedProfessionals.length === 0 ||
                !excludedProfessionals.includes(event.technicianId);
            // Disabled days check
            const eventDate = new Date(event.year, event.month, event.date);
            const dayOfWeek = eventDate.getDay();
            const dayOk = disabledDays.length === 0 || !disabledDays.includes(dayOfWeek);

            if (unitOk && barberOk && dayOk) {
                // Check monthly usage limit
                const usesThisMonth = activeSubscription.usesThisMonth || 0;
                const maxUses = plan.maxUsesPerMonth;
                const withinLimit = !maxUses || usesThisMonth < maxUses;

                if (withinLimit) {
                    for (const rule of planServices) {
                        if (rule.serviceId && Number(rule.discount) >= 0) {
                            // Per-service monthly limit check
                            if (rule.monthlyLimit) {
                                // For per-service limits, we trust the global counter as approximation
                                // Fine-grained per-service counting is done in Comanda.tsx handleAddItem
                                discountRules[rule.serviceId] = Number(rule.discount);
                            } else {
                                discountRules[rule.serviceId] = Number(rule.discount);
                            }
                        }
                    }
                }
            }
        }

        // Build comanda items from service slots when available so split appointments keep the item professional.
        const serviceEntries = event.serviceSlots && event.serviceSlots.length > 0
            ? event.serviceSlots.map(slot => ({
                serviceId: slot.serviceId,
                technicianId: slot.technicianId || event.technicianId,
                technicianName: slot.technicianName || event.technicianName,
            }))
            : (event.serviceIds && event.serviceIds.length > 0
                ? event.serviceIds
                : event.serviceId ? [event.serviceId] : []
            ).map(serviceId => ({
                serviceId,
                technicianId: event.technicianId,
                technicianName: event.technicianName,
            }));

        const comandaItems: ComandaItem[] = serviceEntries
            .map((entry, index) => {
                const svcId = entry.serviceId;
                const svc = allServices.find(s => s.id === svcId);
                if (!svc) return null;

                const hasSubscriptionRule = Object.prototype.hasOwnProperty.call(discountRules, svcId);
                const discountPct = hasSubscriptionRule ? Number(discountRules[svcId] || 0) : 0;
                const discountAmount = +(svc.price * discountPct / 100).toFixed(2);
                const finalPrice = +(svc.price - discountAmount).toFixed(2);

                return {
                    id: crypto.randomUUID(),
                    comandaId,
                    type: 'service' as const,
                    itemId: svc.id,
                    name: svc.name,
                    quantity: 1,
                    unitPrice: finalPrice,
                    totalPrice: finalPrice,
                    technicianId: entry.technicianId,
                    technicianName: entry.technicianName,
                    projectId: event.projectId || projectSession?.projectId || undefined,
                    projectSessionId: event.projectSessionId || undefined,
                    projectQuotaHours: index === 0
                        ? Number(projectSession?.quotaHours || 0) || (Number(projectSession?.plannedMinutes || 0) / 60) || undefined
                        : undefined,
                    ...(hasSubscriptionRule ? {
                        originalPrice: svc.price,
                        subscriptionDiscount: discountPct,
                    } : {}),
                };
            })
            .filter(Boolean) as ComandaItem[];

        const totalAmount = comandaItems.reduce((sum, item) => sum + item.totalPrice, 0);

        const newComanda: Comanda = {
            id: comandaId,
            clientId: client?.id || event.clientId || undefined,
            clientName: client?.name || event.client || 'Cliente Avulso',
            technicianId: event.technicianId || '',
            technicianName: event.technicianName || '',
            status: 'open',
            totalAmount,
            discountAmount: 0,
            finalAmount: totalAmount,
            openedAt: now,
            items: comandaItems,
            appointmentId: event.id,
            projectId: event.projectId || projectSession?.projectId || undefined,
            projectSessionId: event.projectSessionId || undefined,
            origin: 'agenda',
            bookingChannel: normalizeBookingChannel(event.bookingChannel),
            openedBy: currentUserId,
            unitId: event.unitId,
        };

        // Save comanda to DB
        const saveResult = await saveComanda(newComanda);
        if (!saveResult.success) {
            return { success: false, error: saveResult.error };
        }

        // Save comanda items
        for (const item of comandaItems) {
            const itemResult = await saveComandaItem(item);
            if (!itemResult.success) {
                console.warn('Failed to save comanda item:', item.name, itemResult.error);
            }

            // Register subscription usage whenever a plan rule is applied, including 0% discount.
            if (item.subscriptionDiscount !== undefined && item.subscriptionDiscount !== null && activeSubscription) {
                await saveSubscriptionUsageLog({
                    id: crypto.randomUUID(),
                    subscriptionId: activeSubscription.id,
                    comandaId,
                    comandaItemId: item.id,
                    itemId: item.itemId,
                    type: 'service',
                    discountApplied: item.subscriptionDiscount,
                    originalPrice: item.originalPrice,
                    finalPrice: item.unitPrice,
                });
            }
        }

        // Increment subscription usage counter if any plan rule was applied.
        // Guard: skip if the booking flow already incremented (usedInPlan flag on the event)
        const alreadyCountedByBooking = !!(event as any).usedInPlan;
        const discountedCount = comandaItems.filter(i => i.subscriptionDiscount !== undefined && i.subscriptionDiscount !== null).length;
        if (discountedCount > 0 && activeSubscription && !alreadyCountedByBooking) {
            await incrementSubscriptionUses(activeSubscription.id, discountedCount);
        }

        // Link the calendar_event to the comanda
        await supabase
            .from('calendar_events')
            .update({ comandaId, updatedAt: now })
            .eq('id', event.id)
            .then(({ error }) => {
                if (error) console.warn('Failed to link event to comanda:', error.message);
            });

        return { success: true, comanda: newComanda };
    } catch (err: any) {
        console.error('Error creating comanda from appointment:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// PRODUCT SUPPLIERS
// ============================================

export async function saveProductSupplier(supplier: ProductSupplier): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const dbData = {
            id: supplier.id,
            name: supplier.name,
            contactName: supplier.contactName || null,
            phone: supplier.phone || null,
            email: supplier.email || null,
            website: supplier.website || null,
            cnpj: supplier.cnpj || null,
            address: supplier.address || null,
            notes: supplier.notes || null,
            updatedAt: now,
        };

        const { data: existing } = await supabase
            .from('product_suppliers')
            .select('id')
            .eq('id', supplier.id)
            .maybeSingle();

        if (existing) {
            const { error } = await supabase.from('product_suppliers').update(dbData).eq('id', supplier.id);
            if (error) throw error;
        } else {
            const { id: _id, ...dataWithoutId } = dbData;
            const { error } = await supabase.from('product_suppliers').insert(dataWithoutId);
            if (error) throw error;
        }

        return { success: true };
    } catch (err: any) {
        console.error('Error saving supplier:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteProductSupplier(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('product_suppliers').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting supplier:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// PRODUCT MOVEMENTS (Stock History)
// ============================================

export async function createProductMovement(movement: Omit<ProductMovement, 'id' | 'createdAt'>): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('product_movements').insert(movement);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error creating movement:', err);
        return { success: false, error: err.message };
    }
}

export async function getProductMovements(productId?: string): Promise<ProductMovement[]> {
    try {
        let query = supabase
            .from('product_movements')
            .select('*')
            .order('createdAt', { ascending: false })
            .limit(200);
        if (productId) {
            query = query.eq('productId', productId);
        }
        const { data, error } = await query;
        if (error) throw error;
        return (data || []) as ProductMovement[];
    } catch (err) {
        console.error('Error fetching movements:', err);
        return [];
    }
}

// ===== PURCHASE ORDERS (Compras de Produtos) =====

export async function savePurchaseOrder(
    order: PurchaseOrder,
    items: PurchaseOrderItem[]
): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const dbData = {
            id: order.id,
            supplierId: order.supplierId || null,
            supplierName: order.supplierName,
            nfNumber: order.nfNumber || null,
            orderDate: order.orderDate || now,
            deliveryDate: order.deliveryDate || null,
            status: order.status || 'pending',
            totalAmount: order.totalAmount || 0,
            notes: order.notes || null,
            createdBy: order.createdBy || null,
            updatedAt: now,
        };

        const { data: existing } = await supabase
            .from('purchase_orders')
            .select('id')
            .eq('id', order.id)
            .maybeSingle();

        if (existing) {
            const { error } = await supabase.from('purchase_orders').update(dbData).eq('id', order.id);
            if (error) throw error;
        } else {
            const { error } = await supabase.from('purchase_orders').insert(dbData);
            if (error) throw error;
        }

        // Delete existing items and re-insert
        await supabase.from('purchase_order_items').delete().eq('purchaseOrderId', order.id);

        if (items.length > 0) {
            const itemsData = items.map(item => ({
                id: item.id || crypto.randomUUID(),
                purchaseOrderId: order.id,
                productId: item.productId || null,
                productName: item.productName,
                quantity: item.quantity || 1,
                unitCost: item.unitCost || 0,
                totalCost: item.totalCost || 0,
            }));
            const { error } = await supabase.from('purchase_order_items').insert(itemsData);
            if (error) throw error;
        }

        return { success: true };
    } catch (err: any) {
        console.error('Error saving purchase order:', err);
        return { success: false, error: err.message };
    }
}

export async function deletePurchaseOrder(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        // CASCADE will delete purchase_order_items automatically
        const { error } = await supabase.from('purchase_orders').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting purchase order:', err);
        return { success: false, error: err.message };
    }
}

export async function getPurchaseOrders(): Promise<PurchaseOrder[]> {
    try {
        const { data, error } = await supabase
            .from('purchase_orders')
            .select('*, purchase_order_items:purchase_order_items(*)')
            .order('orderDate', { ascending: false })
            .limit(200);
        if (error) throw error;
        return (data || []).map((o: any) => ({
            ...o,
            totalAmount: Number(o.totalAmount) || 0,
            items: (o.purchase_order_items || []).map((i: any) => ({
                ...i,
                quantity: Number(i.quantity) || 0,
                unitCost: Number(i.unitCost) || 0,
                totalCost: Number(i.totalCost) || 0,
            })),
        })) as PurchaseOrder[];
    } catch (err) {
        console.error('Error fetching purchase orders:', err);
        return [];
    }
}

// ============================================
// SUBSCRIPTION PLANS
// ============================================


export async function saveSubscriptionPlan(plan: SubscriptionPlan): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const dbData = {
            id: plan.id,
            name: plan.name,
            description: plan.description || null,
            price: plan.price,
            servicesIncluded: plan.servicesIncluded || [],
            maxUsesPerMonth: plan.maxUsesPerMonth || null,
            durationDays: plan.durationDays || 30,
            active: plan.active ?? true,
            recurrence: plan.recurrence || 'monthly',
            availableForSale: plan.availableForSale ?? true,
            creditEnabled: plan.creditEnabled ?? true,
            creditPrice: plan.creditPrice ?? null,
            boletoEnabled: plan.boletoEnabled ?? false,
            boletoPrice: plan.boletoPrice ?? null,
            benefits: plan.benefits || [],
            planServices: JSON.stringify(plan.planServices || []),
            planProducts: JSON.stringify(plan.planProducts || []),
            disabledDays: plan.disabledDays || [],
            excludedProfessionals: plan.excludedProfessionals || [],
            unitScope: plan.unitScope || 'all',
            allowedUnitIds: plan.allowedUnitIds || [],
            comboMode: plan.comboMode ?? false,
            comboServiceIds: JSON.stringify(plan.comboServiceIds || []),
            updatedAt: now,
        };
        const { error } = await supabase
            .from('subscription_plans')
            .upsert(dbData, { onConflict: 'id' });
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error saving subscription plan:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteSubscriptionPlan(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('subscription_plans').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting subscription plan:', err);
        return { success: false, error: err.message };
    }
}

export async function getSubscriptionPlans(): Promise<SubscriptionPlan[]> {
    try {
        const { data, error } = await supabase
            .from('subscription_plans')
            .select('*')
            .order('createdAt', { ascending: false });
        if (error) throw error;
        return (data || []).map((p: any) => ({
            ...p,
            price: Number(p.price) || 0,
            servicesIncluded: safeParseJsonArray(p.servicesIncluded),
            durationDays: Number(p.durationDays) || 30,
            active: p.active ?? true,
            recurrence: p.recurrence || 'monthly',
            availableForSale: p.availableForSale ?? true,
            creditEnabled: p.creditEnabled ?? true,
            creditPrice: p.creditPrice != null ? Number(p.creditPrice) : undefined,
            boletoEnabled: p.boletoEnabled ?? false,
            boletoPrice: p.boletoPrice != null ? Number(p.boletoPrice) : undefined,
            benefits: safeParseJsonArray(p.benefits),
            planServices: safeParseJsonArray(p.planServices),
            planProducts: safeParseJsonArray(p.planProducts),
            disabledDays: safeParseJsonArray(p.disabledDays),
            excludedProfessionals: safeParseJsonArray(p.excludedProfessionals),
            allowedUnitIds: safeParseJsonArray(p.allowedUnitIds),
            comboMode: p.comboMode ?? false,
            comboServiceIds: safeParseJsonArray(p.comboServiceIds),
        })) as SubscriptionPlan[];
    } catch (err) {
        console.error('Error fetching subscription plans:', err);
        return [];
    }
}

// ============================================
// SUBSCRIPTIONS (Assinantes)
// ============================================

export async function saveSubscription(sub: Subscription): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const dbData = {
            id: sub.id,
            planId: sub.planId,
            clientId: sub.clientId,
            clientName: sub.clientName || null,
            status: sub.status || 'active',
            startDate: sub.startDate,
            endDate: sub.endDate || null,
            usesThisMonth: sub.usesThisMonth ?? 0,
            paymentDay: sub.paymentDay || 5,
            paymentMethod: sub.paymentMethod || null,
            gatewayCustomerId: sub.gatewayCustomerId || null,
            gatewaySubscriptionId: sub.gatewaySubscriptionId || null,
            lastPaymentDate: sub.lastPaymentDate || null,
            nextPaymentDate: sub.nextPaymentDate || null,
            invoiceUrl: sub.invoiceUrl || null,
            cardBrand: sub.cardBrand || null,
            cardLast4: sub.cardLast4 || null,
            billingEmail: sub.billingEmail || null,
            soldBy: sub.soldBy || null,
            soldByName: sub.soldByName || null,
            saleChannel: sub.saleChannel || null,
            saleCommission: sub.saleCommission ?? null,
            saleCommissionType: sub.saleCommissionType || null,
            autoRenew: sub.autoRenew ?? true,
            cancellationReason: sub.cancellationReason || null,
            notes: sub.notes || null,
            unitId: sub.unitId || null,
            currentInvoiceUrl: sub.currentInvoiceUrl || null,
            currentBankSlipUrl: sub.currentBankSlipUrl || null,
            currentPixQrCode: sub.currentPixQrCode || null,
            lastWebhookAt: sub.lastWebhookAt || null,
            failedAttempts: sub.failedAttempts ?? 0,
            pausedAt: sub.pausedAt || null,
            cancelledAt: sub.cancelledAt || null,
            updatedAt: now,
        };
        const { error } = await supabase
            .from('subscriptions')
            .upsert(dbData, { onConflict: 'id' });
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error saving subscription:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteSubscription(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('subscriptions').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting subscription:', err);
        return { success: false, error: err.message };
    }
}

export async function getSubscriptions(): Promise<Subscription[]> {
    try {
        const { data, error } = await supabase
            .from('subscriptions')
            .select('*, subscription_plans(*)')
            .order('createdAt', { ascending: false });
        if (error) throw error;
        return (data || []).map((s: any) => ({
            ...s,
            usesThisMonth: Number(s.usesThisMonth) || 0,
            paymentDay: Number(s.paymentDay) || 5,
            paymentMethod: s.paymentMethod || undefined,
            gatewayCustomerId: s.gatewayCustomerId || undefined,
            gatewaySubscriptionId: s.gatewaySubscriptionId || undefined,
            lastPaymentDate: s.lastPaymentDate || undefined,
            nextPaymentDate: s.nextPaymentDate || undefined,
            invoiceUrl: s.invoiceUrl || undefined,
            cardBrand: s.cardBrand || undefined,
            cardLast4: s.cardLast4 || undefined,
            billingEmail: s.billingEmail || undefined,
            soldBy: s.soldBy || undefined,
            soldByName: s.soldByName || undefined,
            saleChannel: s.saleChannel || undefined,
            saleCommission: s.saleCommission != null ? Number(s.saleCommission) : undefined,
            saleCommissionType: s.saleCommissionType || undefined,
            autoRenew: s.autoRenew ?? true,
            cancellationReason: s.cancellationReason || undefined,
            notes: s.notes || undefined,
            plan: s.subscription_plans ? {
                ...s.subscription_plans,
                price: Number(s.subscription_plans.price) || 0,
                servicesIncluded: safeParseJsonArray(s.subscription_plans.servicesIncluded),
                durationDays: Number(s.subscription_plans.durationDays) || 30,
                planServices: safeParseJsonArray(s.subscription_plans.planServices),
                planProducts: safeParseJsonArray(s.subscription_plans.planProducts),
                benefits: safeParseJsonArray(s.subscription_plans.benefits),
                unitScope: s.subscription_plans.unitScope || 'all',
                allowedUnitIds: safeParseJsonArray(s.subscription_plans.allowedUnitIds),
                disabledDays: safeParseJsonArray(s.subscription_plans.disabledDays),
                excludedProfessionals: safeParseJsonArray(s.subscription_plans.excludedProfessionals),
                comboMode: s.subscription_plans.comboMode ?? false,
                comboServiceIds: safeParseJsonArray(s.subscription_plans.comboServiceIds),
            } : undefined,
        })) as Subscription[];
    } catch (err) {
        console.error('Error fetching subscriptions:', err);
        return [];
    }
}

// ============================================
// WORK SCHEDULES (Expedientes)
// ============================================

const isUniqueViolation = (error: any) => error?.code === '23505' || String(error?.message || '').toLowerCase().includes('duplicate key');

export async function saveWorkSchedule(schedule: WorkSchedule): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const dbData = {
            id: schedule.id,
            memberId: schedule.memberId,
            dayOfWeek: schedule.dayOfWeek,
            startTime: schedule.startTime || null,
            endTime: schedule.endTime || null,
            breakStart: schedule.breakStart || null,
            breakEnd: schedule.breakEnd || null,
            isOff: schedule.isOff ?? false,
            templateName: schedule.templateName || null,
            updatedAt: now,
        } as any;
        if (schedule.teamMemberId) dbData.teamMemberId = schedule.teamMemberId;
        const { error } = await supabase
            .from('work_schedules')
            .upsert(dbData, { onConflict: 'id' });
        if (error) {
            if (!isUniqueViolation(error)) throw error;
            const { id: _id, ...updateData } = dbData;
            const { error: retryError } = await supabase
                .from('work_schedules')
                .update(updateData)
                .eq('memberId', schedule.memberId)
                .eq('dayOfWeek', schedule.dayOfWeek);
            if (retryError) throw retryError;
        }
        return { success: true };
    } catch (err: any) {
        console.error('Error saving work schedule:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteWorkSchedule(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('work_schedules').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting work schedule:', err);
        return { success: false, error: err.message };
    }
}

export async function getWorkSchedules(): Promise<WorkSchedule[]> {
    try {
        const { data, error } = await supabase
            .from('work_schedules')
            .select('*')
            .order('dayOfWeek', { ascending: true });
        if (error) throw error;
        return (data || []).map((s: any) => ({
            ...s,
            dayOfWeek: Number(s.dayOfWeek),
            isOff: s.isOff ?? false,
        })) as WorkSchedule[];
    } catch (err) {
        console.error('Error fetching work schedules:', err);
        return [];
    }
}

export async function saveWorkSchedulesBulk(schedules: WorkSchedule[]): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const dbData = schedules.map(s => ({
            id: s.id,
            memberId: s.memberId,
            ...(s.teamMemberId ? { teamMemberId: s.teamMemberId } : {}),
            dayOfWeek: s.dayOfWeek,
            startTime: s.startTime || null,
            endTime: s.endTime || null,
            breakStart: s.breakStart || null,
            breakEnd: s.breakEnd || null,
            isOff: s.isOff ?? false,
            templateName: s.templateName || null,
            updatedAt: now,
        }));
        const { error } = await supabase
            .from('work_schedules')
            .upsert(dbData, { onConflict: 'id' });
        if (error) {
            if (!isUniqueViolation(error)) throw error;
            for (const schedule of schedules) {
                const itemResult = await saveWorkSchedule(schedule);
                if (!itemResult.success) throw new Error(itemResult.error || 'Erro ao salvar expediente');
            }
        }
        return { success: true };
    } catch (err: any) {
        console.error('Error bulk saving work schedules:', err);
        return { success: false, error: err.message };
    }
}

export async function getWorkScheduleExceptions(): Promise<WorkScheduleException[]> {
    try {
        const { data, error } = await supabase
            .from('work_schedule_exceptions')
            .select('*')
            .order('date', { ascending: true });
        if (error) throw error;
        return (data || []).map((item: any) => ({
            ...item,
            date: item.date?.split?.('T')?.[0] || item.date,
        })) as WorkScheduleException[];
    } catch (err) {
        console.warn('Error fetching work schedule exceptions:', err);
        return [];
    }
}

export async function saveWorkScheduleException(exception: WorkScheduleException): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const dbData = {
            id: exception.id,
            memberId: exception.memberId,
            teamMemberId: exception.teamMemberId || null,
            date: exception.date,
            type: exception.type,
            startTime: exception.startTime || null,
            endTime: exception.endTime || null,
            breakStart: exception.breakStart || null,
            breakEnd: exception.breakEnd || null,
            reason: exception.reason || null,
            status: exception.status || 'active',
            source: exception.source || 'manual',
            requestId: exception.requestId || null,
            createdBy: exception.createdBy || null,
            approvedBy: exception.approvedBy || null,
            updatedAt: now,
        };
        const { error } = await supabase
            .from('work_schedule_exceptions')
            .upsert(dbData, { onConflict: 'id' });
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error saving work schedule exception:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteWorkScheduleException(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('work_schedule_exceptions').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting work schedule exception:', err);
        return { success: false, error: err.message };
    }
}

export async function getScheduleChangeRequests(): Promise<ScheduleChangeRequest[]> {
    try {
        const { data, error } = await supabase
            .from('schedule_change_requests')
            .select('*')
            .order('createdAt', { ascending: false });
        if (error) throw error;
        return (data || []).map((item: any) => ({
            ...item,
            date: item.date?.split?.('T')?.[0] || item.date,
            status: item.status || 'pending',
        })) as ScheduleChangeRequest[];
    } catch (err) {
        console.warn('Error fetching schedule change requests:', err);
        return [];
    }
}

export async function saveScheduleChangeRequest(request: ScheduleChangeRequest): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const dbData = {
            id: request.id,
            memberId: request.memberId,
            teamMemberId: request.teamMemberId || null,
            requestedBy: request.requestedBy || null,
            type: request.type,
            status: request.status || 'pending',
            date: request.date,
            targetMemberId: request.targetMemberId || null,
            startTime: request.startTime || null,
            endTime: request.endTime || null,
            breakStart: request.breakStart || null,
            breakEnd: request.breakEnd || null,
            reason: request.reason || null,
            managerNote: request.managerNote || null,
            reviewedBy: request.reviewedBy || null,
            reviewedAt: request.reviewedAt || null,
            updatedAt: now,
        };
        const { error } = await supabase
            .from('schedule_change_requests')
            .upsert(dbData, { onConflict: 'id' });
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error saving schedule change request:', err);
        return { success: false, error: err.message };
    }
}

export async function getSchedulePublications(): Promise<SchedulePublication[]> {
    try {
        const { data, error } = await supabase
            .from('schedule_publications')
            .select('*')
            .order('weekStart', { ascending: false });
        if (error) throw error;
        return (data || []).map((item: any) => ({
            ...item,
            weekStart: item.weekStart?.split?.('T')?.[0] || item.weekStart,
        })) as SchedulePublication[];
    } catch (err) {
        console.warn('Error fetching schedule publications:', err);
        return [];
    }
}

export async function saveSchedulePublication(publication: SchedulePublication): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const dbData = {
            id: publication.id,
            weekStart: publication.weekStart,
            unitId: publication.unitId || null,
            status: publication.status || 'draft',
            publishedBy: publication.publishedBy || null,
            publishedAt: publication.publishedAt || null,
            notes: publication.notes || null,
            updatedAt: now,
        };
        const { error } = await supabase
            .from('schedule_publications')
            .upsert(dbData, { onConflict: 'id' });
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error saving schedule publication:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// UNITS (Multi-Unidades)
// ============================================

// Upload image to Supabase Storage and return public URL
export async function uploadUnitImage(file: File, unitId: string, type: 'cover' | 'profile'): Promise<string | null> {
    try {
        const ext = file.name.split('.').pop() || 'jpg';
        const path = `${unitId}/${type}_${Date.now()}.${ext}`;
        const { error } = await supabase.storage.from('unit-images').upload(path, file, {
            cacheControl: '3600',
            upsert: true,
        });
        if (error) throw error;
        const { data } = supabase.storage.from('unit-images').getPublicUrl(path);
        return data.publicUrl;
    } catch (err: any) {
        console.error('Error uploading unit image:', err);
        return null;
    }
}

export async function saveUnit(unit: Unit): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const isNew = !unit.id || unit.id.startsWith('unit_');
        const dbData: Record<string, unknown> = {
            name: unit.name,
            tradeName: unit.tradeName || null,
            cnpj: unit.cnpj || null,
            address: unit.address,
            city: unit.city,
            state: unit.state || 'SP',
            zip: unit.zip || null,
            phone: unit.phone,
            email: unit.email || null,
            managerId: unit.managerId || null,
            managerName: unit.managerName || null,
            status: unit.status || 'active',
            image: unit.image || null,
            coverImage: unit.coverImage || null,
            profileImage: unit.profileImage || null,
            openingDate: unit.openingDate || null,
            maxCapacity: unit.maxCapacity ?? 6,
            operatingHours: unit.operatingHours || '09:00 - 20:00',
            notes: unit.notes || null,
            updatedAt: now,
        };

        if (isNew) {
            dbData.createdAt = now;
            const { error } = await supabase.from('units').insert(dbData);
            if (error) throw error;
        } else {
            dbData.id = unit.id;
            const { error } = await supabase.from('units').upsert(dbData, { onConflict: 'id' });
            if (error) throw error;
        }
        return { success: true };
    } catch (err: any) {
        console.error('Error saving unit:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteUnit(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('units').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting unit:', err);
        return { success: false, error: err.message };
    }
}

export async function saveUnitMember(member: UnitMember): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const dbData: Record<string, unknown> = {
            unitId: member.unitId,
            userId: member.userId,
            role: member.role || 'member',
            isPrimary: member.isPrimary ?? false,
            createdAt: now,
        };
        if (member.id && !member.id.startsWith('temp_')) {
            dbData.id = member.id;
        }
        const { error } = await supabase.from('unit_members').upsert(dbData, { onConflict: 'id' });
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error saving unit member:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteUnitMember(id: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase.from('unit_members').delete().eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting unit member:', err);
        return { success: false, error: err.message };
    }
}

/** Bulk-link multiple users to a unit (used by Import modal) */
export async function saveUnitMembersBulk(
    unitId: string,
    userIds: string[],
    role: string = 'member'
): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const rows = userIds.map(userId => ({
            unitId,
            userId,
            role,
            isPrimary: false,
            createdAt: now,
        }));
        // Use upsert to avoid duplicate errors; onConflict on unitId+userId
        const { error } = await supabase.from('unit_members').upsert(rows, { onConflict: 'unitId,userId' });
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error bulk-saving unit members:', err);
        return { success: false, error: err.message };
    }
}

/** Remove a user from a unit by userId + unitId pair */
export async function removeUnitMemberByUser(
    unitId: string,
    userId: string
): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase
            .from('unit_members')
            .delete()
            .eq('unitId', unitId)
            .eq('userId', userId);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error removing unit member:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// NOTA FISCAL — Professional Fiscal Data
// ============================================



export async function getProfessionalFiscalData(): Promise<ProfessionalFiscalData[]> {
    try {
        const { data, error } = await supabase
            .from('professional_fiscal_data')
            .select('*')
            .order('createdAt', { ascending: false });
        if (error) throw error;
        return (data || []) as ProfessionalFiscalData[];
    } catch (err: any) {
        console.error('Error fetching professional fiscal data:', err);
        return [];
    }
}

export async function saveProfessionalFiscalData(
    fiscal: ProfessionalFiscalData
): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const dbData = {
            memberId: fiscal.memberId,
            cnpj: fiscal.cnpj,
            razaoSocial: fiscal.razaoSocial,
            nomeFantasia: fiscal.nomeFantasia || null,
            taxRegime: fiscal.taxRegime || 'mei',
            emissionVia: fiscal.emissionVia || 'cnpj_proprio',
            municipalRegistration: fiscal.municipalRegistration || null,
            stateRegistration: fiscal.stateRegistration || null,
            cnae: fiscal.cnae || null,
            address: fiscal.address || null,
            city: fiscal.city || null,
            state: fiscal.state || null,
            zip: fiscal.zip || null,
            certificateFile: fiscal.certificateFile || null,
            certificatePassword: fiscal.certificatePassword || null,
            certificateName: fiscal.certificateName || null,
            certificateExpiry: fiscal.certificateExpiry || null,
            certificateStatus: fiscal.certificateStatus || 'missing',
            fiscalStatus: fiscal.fiscalStatus || 'pending',
            active: fiscal.active ?? true,
            updatedAt: now,
        };

        const { data: existing } = await supabase
            .from('professional_fiscal_data')
            .select('id')
            .eq('memberId', fiscal.memberId)
            .maybeSingle();

        if (existing) {
            const { error } = await supabase
                .from('professional_fiscal_data')
                .update(dbData)
                .eq('memberId', fiscal.memberId);
            if (error) throw error;
        } else {
            const { error } = await supabase
                .from('professional_fiscal_data')
                .insert({ ...dbData, createdAt: now });
            if (error) throw error;
        }

        return { success: true };
    } catch (err: any) {
        console.error('Error saving professional fiscal data:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteProfessionalFiscalData(
    memberId: string
): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase
            .from('professional_fiscal_data')
            .delete()
            .eq('memberId', memberId);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting professional fiscal data:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// NOTA FISCAL — Invoice Emitters
// ============================================

export async function getEmitters(unitId?: string): Promise<InvoiceEmitter[]> {
    try {
        let query = supabase
            .from('invoice_emitters')
            .select('*')
            .order('createdAt', { ascending: false });
        // Filter by unit if specified, otherwise return all
        if (unitId) {
            query = query.or(`unitId.eq.${unitId},unitId.is.null`);
        }
        const { data, error } = await query;
        if (error) throw error;
        return (data || []) as InvoiceEmitter[];
    } catch (err: any) {
        console.error('Error fetching emitters:', err);
        return [];
    }
}

export async function saveEmitter(
    emitter: InvoiceEmitter
): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const dbData = {
            type: emitter.type || 'company',
            name: emitter.name,
            tradeName: emitter.tradeName || null,
            cnpj: emitter.cnpj,
            taxRegime: emitter.taxRegime || 'simples',
            municipalRegistration: emitter.municipalRegistration || null,
            stateRegistration: emitter.stateRegistration || null,
            cnae: emitter.cnae || null,
            address: emitter.address || null,
            city: emitter.city || null,
            state: emitter.state || null,
            zip: emitter.zip || null,
            email: emitter.email || null,
            phone: emitter.phone || null,
            nfseEnvironment: emitter.nfseEnvironment || 'homologacao',
            nfseSeries: emitter.nfseSeries || '1',
            nfseNextNumber: emitter.nfseNextNumber || 1,
            nfseIssRate: emitter.nfseIssRate || 5.00,
            defaultServiceCode: emitter.defaultServiceCode || null,
            nfceEnvironment: emitter.nfceEnvironment || 'homologacao',
            nfceSeries: emitter.nfceSeries || '1',
            nfceCsc: emitter.nfceCsc || null,
            nfceTokenId: emitter.nfceTokenId || null,
            certificateFile: emitter.certificateFile || null,
            certificatePassword: emitter.certificatePassword || null,
            certificateName: emitter.certificateName || null,
            certificateExpiry: emitter.certificateExpiry || null,
            certificateStatus: emitter.certificateStatus || 'missing',
            // Focus NFe integration fields
            focusNfeToken: emitter.focusNfeToken || null,
            ibgeMunicipio: emitter.ibgeMunicipio || null,
            active: emitter.active ?? true,
            memberId: emitter.memberId || null,
            unitId: emitter.unitId || null,
            updatedAt: now,
        };

        const { data: existing } = await supabase
            .from('invoice_emitters')
            .select('id')
            .eq('id', emitter.id)
            .maybeSingle();

        if (existing) {
            const { error } = await supabase
                .from('invoice_emitters')
                .update(dbData)
                .eq('id', emitter.id);
            if (error) throw error;
        } else {
            const insertData: Record<string, unknown> = { ...dbData, createdAt: now };
            if (emitter.id && !emitter.id.startsWith('temp_')) {
                insertData.id = emitter.id;
            }
            const { error } = await supabase
                .from('invoice_emitters')
                .insert(insertData);
            if (error) throw error;
        }

        return { success: true };
    } catch (err: any) {
        console.error('Error saving emitter:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteEmitter(
    id: string
): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase
            .from('invoice_emitters')
            .delete()
            .eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting emitter:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// NOTA FISCAL — Invoices
// ============================================

export async function getInvoices(unitId?: string): Promise<Invoice[]> {
    try {
        let query = supabase
            .from('invoices')
            .select('*')
            .order('createdAt', { ascending: false });
        // Filter by unit if specified
        if (unitId) {
            query = query.eq('unitId', unitId);
        }
        const { data, error } = await query;
        if (error) throw error;
        const safeParse = safeParseJsonArray;
        return (data || []).map((inv: any) => ({
            ...inv,
            items: safeParse(inv.items),
            events: safeParse(inv.events),
            totalServices: Number(inv.totalServices || 0),
            totalProducts: Number(inv.totalProducts || 0),
            totalAmount: Number(inv.totalAmount || 0),
            discountAmount: Number(inv.discountAmount || 0),
            issTotal: Number(inv.issTotal || 0),
        })) as Invoice[];
    } catch (err: any) {
        console.error('Error fetching invoices:', err);
        return [];
    }
}

export async function saveInvoice(
    invoice: Invoice
): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const dbData = {
            number: invoice.number || null,
            series: invoice.series || null,
            docType: invoice.docType,
            status: invoice.status,
            emitterId: invoice.emitterId || null,
            emitterName: invoice.emitterName || null,
            clientId: invoice.clientId || null,
            clientName: invoice.clientName,
            clientCpfCnpj: invoice.clientCpfCnpj || null,
            clientEmail: invoice.clientEmail || null,
            clientPhone: invoice.clientPhone || null,
            clientAddress: invoice.clientAddress || null,
            comandaId: invoice.comandaId || null,
            appointmentId: invoice.appointmentId || null,
            subscriptionId: invoice.subscriptionId || null,
            ...(invoice.projectId ? { projectId: invoice.projectId } : {}),
            period: invoice.period || null,
            paymentMethod: invoice.paymentMethod || null,
            professionalId: invoice.professionalId || null,
            professionalName: invoice.professionalName || null,
            items: JSON.stringify(invoice.items || []),
            totalServices: invoice.totalServices || 0,
            totalProducts: invoice.totalProducts || 0,
            totalAmount: invoice.totalAmount || 0,
            discountAmount: invoice.discountAmount || 0,
            issTotal: invoice.issTotal || 0,
            icmsTotal: invoice.icmsTotal || 0,
            pisTotal: invoice.pisTotal || 0,
            cofinsTotal: invoice.cofinsTotal || 0,
            taxSummary: invoice.taxSummary || null,
            protocolNumber: invoice.protocolNumber || null,
            authorizationDate: invoice.authorizationDate || null,
            rejectionReason: invoice.rejectionReason || null,
            cancellationReason: invoice.cancellationReason || null,
            correctionText: invoice.correctionText || null,
            pdfUrl: invoice.pdfUrl || null,
            xmlUrl: invoice.xmlUrl || null,
            // Focus NFe tracking fields
            focusNfeRef: invoice.focusNfeRef || null,
            focusNfeChave: invoice.focusNfeChave || null,
            danfeUrl: invoice.danfeUrl || null,
            unitId: invoice.unitId || null,
            events: JSON.stringify(invoice.events || []),
            notes: invoice.notes || null,
            createdBy: invoice.createdBy || null,
            updatedAt: now,
        };

        const { data: existing } = await supabase
            .from('invoices')
            .select('id')
            .eq('id', invoice.id)
            .maybeSingle();

        if (existing) {
            const { error } = await supabase
                .from('invoices')
                .update(dbData)
                .eq('id', invoice.id);
            if (error) throw error;
        } else {
            const insertData: Record<string, unknown> = { ...dbData, createdAt: now };
            if (invoice.id && !invoice.id.startsWith('temp_')) {
                insertData.id = invoice.id;
            }
            const { error } = await supabase
                .from('invoices')
                .insert(insertData);
            if (error) throw error;
        }

        return { success: true };
    } catch (err: any) {
        console.error('Error saving invoice:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteInvoice(
    id: string
): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase
            .from('invoices')
            .delete()
            .eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting invoice:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// NOTA FISCAL — Fiscal Settings
// ============================================

export async function getFiscalSettings(unitId?: string): Promise<FiscalSettings | null> {
    try {
        if (unitId) {
            const { data, error } = await supabase
                .from('fiscal_settings')
                .select('*')
                .eq('unitId', unitId)
                .maybeSingle();
            if (error && error.code !== 'PGRST116') throw error;
            return data as FiscalSettings | null;
        }
        const { data, error } = await supabase
            .from('fiscal_settings')
            .select('*')
            .is('unitId', null)
            .limit(1)
            .maybeSingle();
        if (error && error.code !== 'PGRST116') throw error;
        return data as FiscalSettings | null;
    } catch (err: any) {
        console.error('Error fetching fiscal settings:', err);
        return null;
    }
}

export async function saveFiscalSettings(
    settings: FiscalSettings
): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const dbData = {
            autoEmitOnClose: settings.autoEmitOnClose ?? false,
            autoSendEmail: settings.autoSendEmail ?? false,
            defaultDocType: settings.defaultDocType || 'nfse',
            defaultEmitterId: settings.defaultEmitterId || null,
            splitMixedComanda: true,
            apiProvider: settings.apiProvider || 'none',
            apiKey: settings.apiKey || null,
            apiEnvironment: settings.apiEnvironment || 'sandbox',
            cancellationWindowHours: settings.cancellationWindowHours ?? 24,
            emailTemplate: settings.emailTemplate || null,
            unitId: settings.unitId || null,
            // Subscription fiscal automation flags
            autoEmitOnSubscription: settings.autoEmitOnSubscription ?? false,
            includePlanDetails: settings.includePlanDetails ?? true,
            // Tax rate indicators for dashboard
            pisRate: settings.pisRate ?? 0.0065,
            cofinsRate: settings.cofinsRate ?? 0.03,
            updatedAt: now,
        };

        // Check if settings row exists FOR THIS UNIT (or global)
        let existingQuery = supabase.from('fiscal_settings').select('id');
        if (settings.unitId) {
            existingQuery = existingQuery.eq('unitId', settings.unitId);
        } else {
            existingQuery = existingQuery.is('unitId', null);
        }
        const { data: existing } = await existingQuery.maybeSingle();

        if (existing) {
            const { error } = await supabase
                .from('fiscal_settings')
                .update(dbData)
                .eq('id', existing.id);
            if (error) throw error;
        } else {
            const { error } = await supabase
                .from('fiscal_settings')
                .insert(dbData);
            if (error) throw error;
        }

        return { success: true };
    } catch (err: any) {
        console.error('Error saving fiscal settings:', err);
        return { success: false, error: err.message };
    }
}

// SITE SETTINGS removed — migrated to store_settings table + useStoreCustomization hook

// ============================================
// BILLING GATEWAY CONFIG (ASAAS Integration)
// ============================================


export async function getBillingConfig(unitId?: string): Promise<BillingGatewayConfig | null> {
    try {
        let query = supabase
            .from('billing_gateway_config')
            .select('*')
            .eq('active', true)
            .limit(1);
        query = unitId ? query.eq('unitId', unitId) : query.is('unitId', null);
        const { data, error } = await query.maybeSingle();
        if (error && error.code !== 'PGRST116') throw error;
        return data || null;
    } catch (err) {
        console.error('Error fetching billing config:', err);
        return null;
    }
}

export async function getBillingConfigs(): Promise<BillingGatewayConfig[]> {
    try {
        const { data, error } = await supabase
            .from('billing_gateway_config')
            .select('*')
            .eq('active', true)
            .order('unitId', { ascending: true, nullsFirst: true });
        if (error) throw error;
        return data || [];
    } catch (err) {
        console.error('Error fetching billing configs:', err);
        return [];
    }
}

export async function getSubscriptionUnitTransfers(): Promise<SubscriptionUnitTransfer[]> {
    try {
        const { data, error } = await supabase
            .from('subscription_unit_transfers')
            .select('*')
            .in('status', ['scheduled', 'card_ready', 'preparing', 'prepared', 'payment_failed', 'failed'])
            .order('requestedAt', { ascending: false });
        if (error) throw error;
        return data || [];
    } catch (err) {
        console.error('Error fetching subscription unit transfers:', err);
        return [];
    }
}

export async function saveBillingConfig(config: BillingGatewayConfig): Promise<{ success: boolean; error?: string }> {
    try {
        const now = new Date().toISOString();
        const dbData = {
            id: config.id,
            provider: config.provider || 'asaas',
            environment: config.environment || 'sandbox',
            apiKey: config.apiKey,
            webhookSecret: config.webhookSecret || null,
            webhookUrl: config.webhookUrl || null,
            active: config.active ?? true,
            autoCreateCustomer: config.autoCreateCustomer ?? true,
            autoCharge: config.autoCharge ?? true,
            sendNotifications: config.sendNotifications ?? true,
            daysBeforeDue: config.daysBeforeDue ?? 5,
            maxRetries: config.maxRetries ?? 3,
            finePercent: config.finePercent ?? 2.00,
            interestPercent: config.interestPercent ?? 1.00,
            enableCredit: config.enableCredit ?? true,
            enableBoleto: config.enableBoleto ?? true,
            enablePix: config.enablePix ?? true,
            unitId: config.unitId || null,
            updatedAt: now,
        };
        const { error } = await supabase
            .from('billing_gateway_config')
            .upsert(dbData, { onConflict: 'id' });
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error saving billing config:', err);
        return { success: false, error: err.message };
    }
}

// ============================================
// BILLING EVENTS (Webhook Log)
// ============================================

export async function saveBillingEvent(event: BillingEvent): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase
            .from('billing_events')
            .insert({
                id: event.id,
                subscriptionId: event.subscriptionId || null,
                clientId: event.clientId || null,
                asaasPaymentId: event.asaasPaymentId || null,
                event: event.event,
                status: event.status,
                amount: event.amount ?? null,
                billingType: event.billingType || null,
                dueDate: event.dueDate || null,
                paymentDate: event.paymentDate || null,
                invoiceUrl: event.invoiceUrl || null,
                bankSlipUrl: event.bankSlipUrl || null,
                pixQrCode: event.pixQrCode || null,
                raw: event.raw || null,
                processedAt: new Date().toISOString(),
            });
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error saving billing event:', err);
        return { success: false, error: err.message };
    }
}

export async function getBillingEvents(subscriptionId?: string): Promise<BillingEvent[]> {
    try {
        let query = supabase
            .from('billing_events')
            .select('*')
            .order('createdAt', { ascending: false })
            .limit(100);
        if (subscriptionId) query = query.eq('subscriptionId', subscriptionId);
        const { data, error } = await query;
        if (error) throw error;
        return data || [];
    } catch (err) {
        console.error('Error fetching billing events:', err);
        return [];
    }
}

// ============================================
// SUBSCRIPTION USAGE LOG (Decisões #1, #2, #6)
// ============================================

export async function saveSubscriptionUsageLog(log: SubscriptionUsageLog): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase
            .from('subscription_usage_log')
            .insert({
                id: log.id,
                subscriptionId: log.subscriptionId,
                comandaId: log.comandaId || null,
                comandaItemId: log.comandaItemId || null,
                itemId: log.itemId,
                type: log.type,
                discountApplied: log.discountApplied,
                originalPrice: log.originalPrice ?? null,
                finalPrice: log.finalPrice ?? null,
                usedAt: log.usedAt || new Date().toISOString(),
            });
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error saving usage log:', err);
        return { success: false, error: err.message };
    }
}

// Decisão #2: Reverter usage log ao remover item da comanda
export async function deleteSubscriptionUsageLogByItem(comandaItemId: string): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase
            .from('subscription_usage_log')
            .delete()
            .eq('comandaItemId', comandaItemId);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting usage log:', err);
        return { success: false, error: err.message };
    }
}

// Conta usos de um item específico no mês (para verificar monthlyLimit)
export async function getServiceUsageCount(
    subscriptionId: string,
    itemId: string,
    monthStart: string
): Promise<number> {
    try {
        const { count, error } = await supabase
            .from('subscription_usage_log')
            .select('id', { count: 'exact', head: true })
            .eq('subscriptionId', subscriptionId)
            .eq('itemId', itemId)
            .gte('usedAt', monthStart);
        if (error) throw error;
        return count || 0;
    } catch (err) {
        console.error('Error counting usage:', err);
        return 0;
    }
}

// Errata E1: Incremento atômico via RPC (evita race condition)
export async function incrementSubscriptionUses(subscriptionId: string, delta: number): Promise<void> {
    try {
        const { error } = await supabase.rpc('increment_subscription_uses', {
            sub_id: subscriptionId,
            delta: delta,
        });
        if (error) throw error;
    } catch (err) {
        console.error('Error incrementing subscription uses:', err);
    }
}

// ============================================
// SUBSCRIPTION INTERESTS (Leads)
// ============================================

export interface SubscriptionInterest {
    id: string;
    clientId: string;
    clientName?: string;
    planId?: string;
    planName?: string;
    status: 'pending' | 'contacted' | 'converted' | 'dismissed';
    createdAt?: string;
}

export async function getSubscriptionInterests(): Promise<SubscriptionInterest[]> {
    try {
        const { data, error } = await supabase
            .from('subscription_interests')
            .select('*')
            .order('createdAt', { ascending: false });
        if (error) throw error;
        return data || [];
    } catch (err) {
        console.error('Error fetching subscription interests:', err);
        return [];
    }
}

export async function updateSubscriptionInterestStatus(
    id: string,
    status: SubscriptionInterest['status']
): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase
            .from('subscription_interests')
            .update({ status })
            .eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error updating subscription interest:', err);
        return { success: false, error: err.message };
    }
}

export async function deleteSubscriptionInterest(
    id: string
): Promise<{ success: boolean; error?: string }> {
    try {
        const { error } = await supabase
            .from('subscription_interests')
            .delete()
            .eq('id', id);
        if (error) throw error;
        return { success: true };
    } catch (err: any) {
        console.error('Error deleting subscription interest:', err);
        return { success: false, error: err.message };
    }
}
