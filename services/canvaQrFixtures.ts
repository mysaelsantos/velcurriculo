import type { CanvasDocument, CanvasNode, CanvasQrGroupNode } from './canvaDocument';

const breakQrNode = (node: CanvasQrGroupNode): CanvasQrGroupNode => {
  const [firstItem, ...restItems] = node.items;
  if (!firstItem) return node;
  return {
    ...node,
    items: [
      {
        ...firstItem,
        iconSrc: '',
        dataUrl: undefined,
        qrDataUrl: undefined,
        skipQrHydration: true,
      },
      ...restItems,
    ],
  };
};

const breakFirstQrNode = (node: CanvasNode, state: { broken: boolean }): CanvasNode => {
  if (state.broken) return node;
  if (node.type === 'qrGroup') {
    state.broken = true;
    return breakQrNode(node);
  }
  if (node.type === 'group') {
    return {
      ...node,
      children: node.children.map(child => breakFirstQrNode(child, state)),
    };
  }
  return node;
};

export const createMissingQrAssetsFixture = (documentModel: CanvasDocument): CanvasDocument => {
  const state = { broken: false };
  return {
    ...documentModel,
    title: `${documentModel.title} - Fixture QR quebrado`,
    metadata: {
      ...documentModel.metadata,
      updatedAt: new Date().toISOString(),
    },
    pages: documentModel.pages.map(page => ({
      ...page,
      nodes: page.nodes.map(node => breakFirstQrNode(node, state)),
    })),
  };
};
