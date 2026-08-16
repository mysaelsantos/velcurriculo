export const getCanvaQrExportMissingAssetId = (nodeId: string, itemId: string, kind: 'icon' | 'qr') => `${nodeId}.${itemId}.${kind}`;
