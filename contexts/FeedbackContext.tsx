import React, { createContext, useCallback, useContext, useEffect, useRef, useState, ReactNode } from 'react';

type FeedbackStatus = 'idle' | 'open' | 'submitting' | 'thank_you';

interface FeedbackContextData {
    status: FeedbackStatus;
    triggerFeedback: () => void;
    openFeedback: () => void;
    closeFeedback: () => void;
    submitFeedback: (data: { rating: number; text: string; author: string; email: string }) => Promise<void>;
}

interface FeedbackProviderProps {
    children: ReactNode;
}

const FeedbackContext = createContext<FeedbackContextData>({} as FeedbackContextData);

export const FeedbackProvider: React.FC<FeedbackProviderProps> = ({ children }) => {
    const [status, setStatus] = useState<FeedbackStatus>('idle');
    const autoOpenTimerRef = useRef<number | null>(null);
    const thankYouTimerRef = useRef<number | null>(null);
    const submitAttemptRef = useRef(0);

    const clearAutoOpenTimer = useCallback(() => {
        if (!autoOpenTimerRef.current) return;
        window.clearTimeout(autoOpenTimerRef.current);
        autoOpenTimerRef.current = null;
    }, []);

    const clearThankYouTimer = useCallback(() => {
        if (!thankYouTimerRef.current) return;
        window.clearTimeout(thankYouTimerRef.current);
        thankYouTimerRef.current = null;
    }, []);

    const clearAllTimers = useCallback(() => {
        clearAutoOpenTimer();
        clearThankYouTimer();
    }, [clearAutoOpenTimer, clearThankYouTimer]);

    const triggerFeedback = useCallback(() => {
        if (status !== 'idle') return;
        if (autoOpenTimerRef.current) return;

        clearThankYouTimer();
        autoOpenTimerRef.current = window.setTimeout(() => {
            autoOpenTimerRef.current = null;
            setStatus(prev => prev === 'idle' ? 'open' : prev);
        }, 3000);
    }, [clearThankYouTimer, status]);

    const openFeedback = useCallback(() => {
        submitAttemptRef.current += 1;
        clearAllTimers();
        setStatus('open');
    }, [clearAllTimers]);

    const closeFeedback = useCallback(() => {
        submitAttemptRef.current += 1;
        clearAllTimers();
        setStatus('idle');
    }, [clearAllTimers]);

    const submitFeedback = useCallback(async ({ rating, text, author, email }: any) => {
        const submitAttempt = submitAttemptRef.current + 1;
        submitAttemptRef.current = submitAttempt;
        clearAutoOpenTimer();
        clearThankYouTimer();
        setStatus('submitting');

        try {
            const response = await fetch('/api/reviews', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    author: author || 'Anonimo',
                    email: email || 'nao-informado',
                    rating,
                    text,
                    approved: false,
                    created_at: undefined,
                }),
            });

            if (!response.ok) throw new Error('Falha ao enviar avaliacao.');
            if (submitAttemptRef.current !== submitAttempt) return;

            setStatus('thank_you');
            clearThankYouTimer();
            thankYouTimerRef.current = window.setTimeout(() => {
                thankYouTimerRef.current = null;
                setStatus(prev => prev === 'thank_you' ? 'idle' : prev);
            }, 5000);
        } catch (error) {
            if (submitAttemptRef.current !== submitAttempt) return;
            console.error('Erro ao enviar avaliacao:', error);
            alert('Houve um erro ao enviar. Tente novamente.');
            clearThankYouTimer();
            setStatus('open');
        }
    }, [clearAutoOpenTimer, clearThankYouTimer]);

    useEffect(() => () => {
        submitAttemptRef.current += 1;
        clearAllTimers();
    }, [clearAllTimers]);

    return (
        <FeedbackContext.Provider value={{ status, triggerFeedback, openFeedback, closeFeedback, submitFeedback }}>
            {children}
        </FeedbackContext.Provider>
    );
};

export const useFeedback = () => {
    const context = useContext(FeedbackContext);
    if (!context) {
        throw new Error('useFeedback deve ser usado dentro de um FeedbackProvider');
    }
    return context;
};
