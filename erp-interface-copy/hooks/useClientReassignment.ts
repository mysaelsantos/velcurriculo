import { useEffect, useCallback, useState } from 'react';
import { useAppData } from '../context/AppDataContext';
import { saveClient } from '../lib/dataService';
import { CalendarEvent, ClientUnitSettings, Client, Comanda } from '../types';

const SETTINGS_KEY = 'client_unit_settings_v1';
const FAVORITE_BARBER_WINDOW_DAYS = 60;

const DEFAULT_SETTINGS: ClientUnitSettings = {
    autoReassignEnabled: true,
    reassignWindowDays: 60,
    reassignMinAppointments: 3,
    reassignThresholdPercent: 60,
    notifyOnReassign: true,
};

export function getClientUnitSettings(): ClientUnitSettings {
    try {
        const raw = localStorage.getItem(SETTINGS_KEY);
        if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    } catch { /* ignore */ }
    return { ...DEFAULT_SETTINGS };
}

export function saveClientUnitSettings(settings: ClientUnitSettings): void {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

function getEventDate(event: CalendarEvent): Date {
    return new Date(event.year, event.month, event.date);
}

function eventBelongsToClient(event: CalendarEvent, client: Client): boolean {
    return event.clientId === client.id ||
        event.client === client.id ||
        event.client === client.name ||
        event.clientName === client.name;
}

function resolveEventClientId(event: CalendarEvent, clients: Client[]): string | undefined {
    if (event.clientId) return event.clientId;
    return clients.find(client => eventBelongsToClient(event, client))?.id;
}

function isServiceAppointment(event: CalendarEvent): boolean {
    return event.type === 'appointment' ||
        !!event.serviceId ||
        !!event.serviceName ||
        !!event.comandaId ||
        !!event.serviceIds?.length ||
        !!event.serviceSlots?.length;
}

function countComandaServices(comanda: Comanda): number {
    const serviceItems = (comanda.items || []).filter(item => item.type === 'service');
    if (serviceItems.length === 0) return 1;
    return serviceItems.reduce((sum, item) => sum + Math.max(1, Number(item.quantity) || 1), 0);
}

function addBarberScore(
    scores: Map<string, Map<string, { count: number; lastAt: number }>>,
    clientId: string,
    technicianId: string | undefined,
    count: number,
    date: Date
): void {
    if (!clientId || !technicianId || count <= 0) return;
    const clientScores = scores.get(clientId) || new Map<string, { count: number; lastAt: number }>();
    const current = clientScores.get(technicianId) || { count: 0, lastAt: 0 };
    clientScores.set(technicianId, {
        count: current.count + count,
        lastAt: Math.max(current.lastAt, date.getTime()),
    });
    scores.set(clientId, clientScores);
}

function getBesttechnicianId(scores?: Map<string, { count: number; lastAt: number }>): string | undefined {
    if (!scores || scores.size === 0) return undefined;
    return [...scores.entries()]
        .sort((a, b) => b[1].count - a[1].count || b[1].lastAt - a[1].lastAt)[0]?.[0];
}

/**
 * Hook that runs the client auto-reassignment logic.
 * Runs every 5 minutes (or on-demand).
 * 
 * Algorithm:
 * 1. For each client with unitId defined
 * 2. Get appointments from the last [reassignWindowDays] days
 * 3. Group by unitId of the appointment
 * 4. If the unit with most appointments != client's unitId:
 *    a. Count >= reassignMinAppointments?
 *    b. Percentage >= reassignThresholdPercent?
 *    c. If both YES -> update client.unitId
 */
export function useClientReassignment(
    onReassign?: (client: Client, fromUnit: string, toUnit: string) => void
) {
    const { clients, calendarEvents, comandas, subscriptions, setClients } = useAppData();
    const [lastRunResult, setLastRunResult] = useState<{
        checked: number;
        reassigned: number;
        preferredBarbersUpdated: number;
        timestamp: string;
    } | null>(null);

    const runReassignment = useCallback(async () => {
        const settings = getClientUnitSettings();

        const now = new Date();
        const windowStart = new Date(now);
        windowStart.setDate(windowStart.getDate() - settings.reassignWindowDays);
        const favoriteWindowStart = new Date(now);
        favoriteWindowStart.setDate(favoriteWindowStart.getDate() - FAVORITE_BARBER_WINDOW_DAYS);
        const pendingUpdates = new Map<string, Client>();
        const unitReassignments: { clientId: string; oldUnit: string; newUnit: string }[] = [];

        let reassignedCount = 0;
        let preferredBarbersUpdated = 0;

        if (settings.autoReassignEnabled) {
            const activeSubscriberIds = new Set(
                subscriptions
                    .filter(sub => sub.status === 'active' && !!sub.unitId)
                    .map(sub => sub.clientId)
            );
            // Past appointments within the configured window, excluding cancellations/no-shows.
            const recentEvents = calendarEvents.filter(event => {
                if (!event.unitId || !isServiceAppointment(event) || event.status === 'cancelled' || event.status === 'no_show') return false;
                const eventDate = getEventDate(event);
                return eventDate >= windowStart && eventDate <= now;
            });

            for (const client of clients) {
                if (!client.unitId) continue;
                if (activeSubscriberIds.has(client.id)) continue;

                const clientEvents = recentEvents.filter(event => eventBelongsToClient(event, client));
                if (clientEvents.length === 0) continue;

                const unitCounts: Record<string, number> = {};
                for (const event of clientEvents) {
                    if (event.unitId) {
                        unitCounts[event.unitId] = (unitCounts[event.unitId] || 0) + 1;
                    }
                }

                let maxUnit = client.unitId;
                let maxCount = 0;
                for (const [unitId, count] of Object.entries(unitCounts)) {
                    if (count > maxCount) {
                        maxCount = count;
                        maxUnit = unitId;
                    }
                }

                if (maxUnit === client.unitId) continue;
                if (maxCount < settings.reassignMinAppointments) continue;

                const percentage = (maxCount / clientEvents.length) * 100;
                if (percentage < settings.reassignThresholdPercent) continue;

                const currentClient = pendingUpdates.get(client.id) || client;
                pendingUpdates.set(client.id, { ...currentClient, unitId: maxUnit });
                unitReassignments.push({ clientId: client.id, oldUnit: client.unitId, newUnit: maxUnit });
            }
        }

        const barberScores = new Map<string, Map<string, { count: number; lastAt: number }>>();
        const closedComandaIds = new Set<string>();
        const closedAppointmentIds = new Set<string>();

        for (const comanda of comandas) {
            if (comanda.status !== 'closed' || !comanda.clientId || !comanda.technicianId) continue;
            const serviceDate = new Date(comanda.closedAt || comanda.openedAt || comanda.createdAt || 0);
            if (Number.isNaN(serviceDate.getTime()) || serviceDate < favoriteWindowStart || serviceDate > now) continue;
            closedComandaIds.add(comanda.id);
            if (comanda.appointmentId) closedAppointmentIds.add(comanda.appointmentId);
            addBarberScore(barberScores, comanda.clientId, comanda.technicianId, countComandaServices(comanda), serviceDate);
        }

        for (const event of calendarEvents) {
            if (event.status !== 'completed') continue;
            if (!isServiceAppointment(event)) continue;
            if ((event.comandaId && closedComandaIds.has(event.comandaId)) || closedAppointmentIds.has(event.id)) continue;

            const serviceDate = getEventDate(event);
            if (serviceDate < favoriteWindowStart || serviceDate > now) continue;

            const clientId = resolveEventClientId(event, clients);
            if (!clientId) continue;

            if (event.serviceSlots?.length) {
                for (const slot of event.serviceSlots) {
                    if (slot.status === 'cancelled' || slot.status === 'no_show') continue;
                    addBarberScore(barberScores, clientId, slot.technicianId || event.technicianId, 1, serviceDate);
                }
            } else {
                addBarberScore(barberScores, clientId, event.technicianId, Math.max(1, event.serviceIds?.length || 1), serviceDate);
            }
        }

        for (const client of clients) {
            const besttechnicianId = getBesttechnicianId(barberScores.get(client.id));
            if (!besttechnicianId || client.preferredTechnicianId === besttechnicianId) continue;
            const currentClient = pendingUpdates.get(client.id) || client;
            pendingUpdates.set(client.id, { ...currentClient, preferredTechnicianId: besttechnicianId });
        }

        const savedClients: Client[] = [];
        for (const updatedClient of pendingUpdates.values()) {
            const originalClient = clients.find(client => client.id === updatedClient.id);
            const result = await saveClient(updatedClient);
            if (result.success) {
                savedClients.push(updatedClient);
                if (originalClient?.preferredTechnicianId !== updatedClient.preferredTechnicianId) {
                    preferredBarbersUpdated++;
                }
            }
        }

        if (savedClients.length > 0) {
            reassignedCount = unitReassignments.filter(unitUpdate =>
                savedClients.some(client => client.id === unitUpdate.clientId)
            ).length;

            setClients(prev => prev.map(c => {
                const updated = savedClients.find(u => u.id === c.id);
                return updated || c;
            }));

            for (const unitUpdate of unitReassignments) {
                const updatedClient = savedClients.find(client => client.id === unitUpdate.clientId);
                if (updatedClient) onReassign?.(updatedClient, unitUpdate.oldUnit, unitUpdate.newUnit);
            }
        }

        setLastRunResult({
            checked: clients.filter(c => !!c.unitId).length,
            reassigned: reassignedCount,
            preferredBarbersUpdated,
            timestamp: now.toISOString(),
        });
    }, [clients, calendarEvents, comandas, subscriptions, setClients, onReassign]);

    // Auto-run every 5 minutes
    useEffect(() => {
        // Initial run after data has had a moment to settle.
        const initialTimeout = setTimeout(() => {
            runReassignment();
        }, 2_000);

        // Then every 5 minutes
        const interval = setInterval(() => {
            runReassignment();
        }, 5 * 60 * 1000);

        return () => {
            clearTimeout(initialTimeout);
            clearInterval(interval);
        };
    }, [runReassignment]);

    return {
        runReassignment,
        lastRunResult,
        settings: getClientUnitSettings(),
    };
}
