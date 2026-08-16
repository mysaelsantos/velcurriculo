export const QR_CONFIG = {
    spacer: { width: 178, height: 112 },

    positions: {
        'template-modern': {
            bottom: 40,
            right: 40,
            safetyPadding: 14,
            horizontalSafetyPadding: 18,
            verticalSafetyPadding: 14,
            overrideSpacer: { width: 178, height: 112 }
        },
        'template-classic': {
            bottom: 50,
            right: 40,
            safetyPadding: 14,
            horizontalSafetyPadding: 18,
            verticalSafetyPadding: 14,
            overrideSpacer: { width: 178, height: 112 }
        },
        'template-minimalist': {
            bottom: 50,
            right: 40,
            safetyPadding: 14,
            horizontalSafetyPadding: 18,
            verticalSafetyPadding: 14,
            overrideSpacer: { width: 178, height: 112 }
        },
    }
} as const;
