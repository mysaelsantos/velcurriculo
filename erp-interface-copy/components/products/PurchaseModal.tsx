import React from 'react';
import { ShoppingCart, Plus, Trash2, Package } from 'lucide-react';
import { Product, ProductSupplier } from '../../types';
import { CustomDropdown } from '../CustomDropdown';
import { Modal } from '../ui/Modal';

interface PurchaseModalProps {
  open: boolean;
  onClose: () => void;
  editingId: string | null;
  formData: any;
  setFormData: (f: any) => void;
  items: { productId?: string; productName: string; quantity: number; unitCost: number }[];
  setItems: (items: any[]) => void;
  onSave: () => Promise<void>;
  suppliers: ProductSupplier[];
  products: Product[];
  isValid: boolean;

}

const STATUS_OPTIONS = [
  { value: 'pending', label: 'Pendente' },
  { value: 'received', label: 'Recebido' },
  { value: 'cancelled', label: 'Cancelado' },
];

export const PurchaseModal: React.FC<PurchaseModalProps> = ({
  open, onClose, editingId, formData, setFormData,
  items, setItems, onSave, suppliers, products, isValid,
}) => {
  const [saving, setSaving] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    await onSave();
    setSaving(false);
  };

  const addItem = () => setItems([...items, { productName: '', quantity: 1, unitCost: 0 }]);
  const removeItem = (idx: number) => setItems(items.filter((_, i) => i !== idx));
  const updateItem = (idx: number, patch: Partial<typeof items[number]>) =>
    setItems(items.map((item, i) => i === idx ? { ...item, ...patch } : item));

  const total = items.reduce((s, i) => s + (i.quantity * i.unitCost), 0);
  const fmt = (v: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingId ? 'Editar Compra' : 'Nova Compra'}
      icon={<ShoppingCart className="w-5 h-5 text-primary" />}
      size="md"
      footer={
        <button
          type="submit"
          form="purchase-form"
          disabled={!isValid || saving}
          className={`w-full h-10 rounded-full font-bold text-sm transition-colors ${
            isValid && !saving
              ? 'bg-primary hover:bg-primary/90 text-white'
              : 'bg-muted-foreground/30 text-muted-foreground cursor-not-allowed'
          }`}
        >
          {saving ? 'Salvando...' : editingId ? 'Salvar Compra' : 'Registrar Compra'}
        </button>
      }
    >
      <form id="purchase-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Fornecedor</label>
            <CustomDropdown
              value={formData.supplierId || ''}
              onChange={v => {
                const supplier = suppliers.find(s => s.id === v);
                setFormData({ ...formData, supplierId: v || undefined, supplierName: supplier?.name || formData.supplierName });
              }}
              options={[
                { value: '', label: 'Selecionar fornecedor...' },
                ...suppliers.map(s => ({ value: s.id, label: s.name })),
              ]}
              placeholder="Selecionar fornecedor..."
            />
          </div>
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Nome (se não cadastrado)</label>
            <input type="text" value={formData.supplierName}
              onChange={e => setFormData({ ...formData, supplierName: e.target.value })}
              className="w-full h-9 bg-background border border-input rounded-lg px-2.5 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none"
              placeholder="Nome do fornecedor" />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Nº Nota Fiscal</label>
            <input type="text" value={formData.nfNumber || ''}
              onChange={e => setFormData({ ...formData, nfNumber: e.target.value })}
              className="w-full h-9 bg-background border border-input rounded-lg px-2.5 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none"
              placeholder="NF-e" />
          </div>
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Status</label>
            <CustomDropdown
              value={formData.status}
              onChange={v => setFormData({ ...formData, status: v })}
              options={STATUS_OPTIONS}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Data do Pedido</label>
            <input type="date" value={formData.orderDate}
              onChange={e => setFormData({ ...formData, orderDate: e.target.value })}
              className="w-full h-9 bg-background border border-input rounded-lg px-2.5 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none" />
          </div>
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Previsão de Entrega</label>
            <input type="date" value={formData.deliveryDate || ''}
              onChange={e => setFormData({ ...formData, deliveryDate: e.target.value })}
              className="w-full h-9 bg-background border border-input rounded-lg px-2.5 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none" />
          </div>
        </div>

        {/* Items */}
        <div className="border border-border rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Package className="w-4 h-4 text-primary" />
              <h4 className="text-sm font-semibold text-foreground">Itens da Compra</h4>
            </div>
            <button type="button" onClick={addItem}
              className="px-3 py-1.5 bg-primary/10 hover:bg-primary/20 text-primary rounded-full text-xs font-bold transition-colors flex items-center gap-1">
              <Plus size={12} /> Adicionar Item
            </button>
          </div>

          {items.length === 0 ? (
            <p className="text-xs text-muted-foreground italic py-2">Nenhum item adicionado. Clique em "Adicionar Item" para começar.</p>
          ) : (
            <div className="space-y-2">
              {items.map((item, idx) => (
                <div key={idx} className="flex flex-col sm:flex-row gap-2 p-3 rounded-lg border border-border bg-muted/20">
                  <div className="flex-1">
                    <label className="text-[10px] text-muted-foreground mb-1 block">Produto</label>
                    <CustomDropdown
                      value={item.productId || ''}
                      onChange={v => {
                        const prod = products.find(p => p.id === v);
                        updateItem(idx, prod
                          ? { productId: prod.id, productName: prod.name, unitCost: prod.costPrice }
                          : { productId: undefined }
                        );
                      }}
                      options={[
                        { value: '', label: 'Produto manual / não cadastrado' },
                        ...products.map(p => ({ value: p.id, label: p.name })),
                      ]}
                      placeholder="Selecionar produto..."
                      searchable
                    />
                    {!item.productId && (
                      <input
                        type="text"
                        value={item.productName}
                        onChange={e => updateItem(idx, { productName: e.target.value })}
                        className="mt-2 w-full h-9 bg-background border border-input rounded-lg px-2.5 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none"
                        placeholder="Nome do produto"
                      />
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:w-48 shrink-0">
                    <div>
                      <label className="text-[10px] text-muted-foreground mb-1 block">Qtd</label>
                      <input type="number" value={item.quantity}
                        onChange={e => updateItem(idx, { quantity: parseInt(e.target.value) || 0 })}
                        className="w-full h-9 bg-background border border-input rounded-lg px-2 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none"
                        min="1" />
                    </div>
                    <div>
                      <label className="text-[10px] text-muted-foreground mb-1 block">Custo Un.</label>
                      <input type="number" value={item.unitCost}
                        onChange={e => updateItem(idx, { unitCost: parseFloat(e.target.value) || 0 })}
                        className="w-full h-9 bg-background border border-input rounded-lg px-2 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none"
                        min="0" step="0.01" />
                    </div>
                  </div>
                  <div className="flex items-end justify-between gap-3 sm:w-28 sm:justify-end">
                    <div className="sm:text-right">
                      <span className="text-[10px] text-muted-foreground block">Subtotal</span>
                      <span className="text-xs font-semibold text-foreground">{fmt(item.quantity * item.unitCost)}</span>
                    </div>
                    <button type="button" onClick={() => removeItem(idx)}
                      className="p-2 rounded-lg text-red-500 hover:bg-red-500/10 transition-colors">
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {items.length > 0 && (
            <div className="flex justify-end pt-2 border-t border-border">
              <span className="text-sm font-bold text-foreground">
                Total: <span className="text-primary">{fmt(total)}</span>
              </span>
            </div>
          )}
        </div>

        <div>
          <label className="text-xs text-muted-foreground mb-1 block">Observações</label>
          <textarea value={formData.notes}
            onChange={e => setFormData({ ...formData, notes: e.target.value })}
            rows={2} placeholder="Condições de pagamento, frete..."
            className="w-full bg-background border border-input rounded-lg p-2.5 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none resize-none" />
        </div>
      </form>
    </Modal>
  );
};
