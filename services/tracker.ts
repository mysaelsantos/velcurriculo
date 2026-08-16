import { ResumeData } from '../types';

const getTodayStr = () => {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};

const postTrack = async (payload: Record<string, unknown>) => {
    await fetch('/api/analytics/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
    }).catch(error => {
        console.warn('[Tracker] Evento não enviado.', error);
    });
};

export const trackVisitor = async () => {
    if (typeof window === 'undefined') return;

    const today = getTodayStr();
    const sessionKey = `visitor_counted_${today}`;
    if (sessionStorage.getItem(sessionKey)) return;

    await postTrack({ event: 'visitor' });
    sessionStorage.setItem(sessionKey, 'true');
};

export const trackResumeGenerated = async (data?: ResumeData) => {
    await postTrack({ event: 'resume_generated', resume: data });
};

export const trackSale = async (amount: number, customerName: string, paymentId: string) => {
    await postTrack({
        event: 'sale',
        amount,
        paymentId,
        resume: {
            personalInfo: { name: customerName },
            style: {}
        }
    });
};

export const trackEvent = async (eventName: string) => {
    await postTrack({ event: eventName });
};
