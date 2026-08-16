import React, { useRef } from 'react';
import {
  Package, Upload, Trash2, Image as ImageIcon, Truck
} from 'lucide-react';
import { Product, ProductSupplier } from '../../types';
import { CustomDropdown } from '../CustomDropdown';
import { Modal } from '../ui/Modal';
import { uploadBase64Image, isBase64 } from '../../lib/storage';

interface ProductModalProps {
  open: boolean;
  onClose: () => void;
  editingId: string | null;
  formData: any;
  setFormData: (f: any) => void;
  onSave: (imageUrl?: string) => Promise<void>;
  suppliers: ProductSupplier[];
  categories: { value: string; label: string; icon: React.ElementType }[];
  units: { value: string; label: string }[];

  isValid: boolean;
}

export const ProductModal: React.FC<ProductModalProps> = ({
  open, onClose, editingId, formData, setFormData, onSave,
  suppliers, categories, units, isValid,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = React.useState(false);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => setFormData({ ...formData, image: reader.result as string });
      reader.readAsDataURL(file);
    }
  };

  const handleRemoveImage = () => {
    setFormData({ ...formData, image: undefined });
    if (fileRef.current) fileRef.current.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    let imageUrl = formData.image;
    if (formData.image && isBase64(formData.image)) {
      const uploaded = await uploadBase64Image(
        formData.image, 'products',
        `${Date.now()}_${formData.name.replace(/[^a-zA-Z0-9]/g, '_')}`
      );
      imageUrl = uploaded || undefined;
    }
    await onSave(imageUrl);
    setSaving(false);
  };

  const margin = formData.sellPrice > 0
    ? ((formData.sellPrice - formData.costPrice) / formData.sellPrice) * 100
    : 0;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingId ? 'Editar Produto' : 'Novo Produto'}
      icon={<Package className="w-5 h-5 text-primary" />}
      size="md"
      footer={
        <button
          type="submit"
          form="product-form"
          disabled={!isValid || saving}
          className={`w-full h-10 rounded-full font-bold text-sm transition-colors ${
            isValid && !saving
              ? 'bg-primary hover:bg-primary/90 text-white'
              : 'bg-muted-foreground/30 text-muted-foreground cursor-not-allowed'
          }`}
        >
          {saving ? 'Salvando...' : editingId ? 'Salvar Produto' : 'Cadastrar Produto'}
        </button>
      }
    >
      <form id="product-form" onSubmit={handleSubmit} className="space-y-4">
        {/* Image Upload */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 p-3 sm:p-4 rounded-lg border bg-muted/30 border-border">
          <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-lg border border-border flex items-center justify-center overflow-hidden shrink-0 bg-background">
            {formData.image ? (
              <img src={formData.image} alt="Preview" className="w-full h-full object-cover" />
            ) : (
              <ImageIcon size={32} className="text-muted-foreground" />
            )}
          </div>
          <div className="flex-1">
            <label className="block text-sm font-medium text-foreground mb-2">Imagem do Produto</label>
            <div className="flex gap-2">
              <input type="file" accept="image/*" ref={fileRef} onChange={handleFileChange} className="hidden" />
              <button type="button" onClick={() => fileRef.current?.click()}
                className="px-3 py-2 bg-primary/10 hover:bg-primary/20 text-primary border border-primary/50 rounded-lg text-xs font-bold transition-colors flex items-center gap-2">
                <Upload size={14} /> Carregar Imagem
              </button>
              {formData.image && (
                <button type="button" onClick={handleRemoveImage}
                  className="px-3 py-2 bg-red-500/10 hover:bg-red-500/20 text-red-500 border border-red-500/50 rounded-lg text-xs font-bold transition-colors flex items-center gap-2">
                  <Trash2 size={14} /> Remover
                </button>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-2">Formatos suportados: JPG, PNG.</p>
          </div>
        </div>

        {/* Basic Info */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Nome do Produto</label>
            <input type="text" value={formData.name}
              onChange={e => setFormData({ ...formData, name: e.target.value })}
              className="w-full h-9 bg-background border border-input rounded-lg px-2.5 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none"
              placeholder="Ex: Balm cicatrizante" required />
          </div>
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Marca</label>
            <input type="text" value={formData.brand}
              onChange={e => setFormData({ ...formData, brand: e.target.value })}
              className="w-full h-9 bg-background border border-input rounded-lg px-2.5 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none"
              placeholder="Ex: Black Fix, Don Juan" />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Categoria</label>
            <CustomDropdown
              value={formData.category}
              onChange={v => setFormData({ ...formData, category: v })}
              options={categories.map(c => ({ value: c.value, label: c.label }))}
            />
          </div>
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Código de Barras / SKU</label>
            <input type="text" value={formData.barcode || ''}
              onChange={e => setFormData({ ...formData, barcode: e.target.value || undefined })}
              className="w-full h-9 bg-background border border-input rounded-lg px-2.5 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none"
              placeholder="EAN ou código interno" />
          </div>
        </div>

        <div>
          <label className="text-xs text-muted-foreground mb-1 block">Descrição</label>
          <textarea value={formData.description}
            onChange={e => setFormData({ ...formData, description: e.target.value })}
            rows={2} placeholder="Descrição, composição, instruções de uso..."
            className="w-full bg-background border border-input rounded-lg p-2.5 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none resize-none" />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Unidade</label>
            <CustomDropdown
              value={formData.unit || 'un'}
              onChange={v => setFormData({ ...formData, unit: v })}
              options={units}
            />
          </div>
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Peso (g)</label>
            <input type="number" value={formData.weight || ''}
              onChange={e => setFormData({ ...formData, weight: parseFloat(e.target.value) || undefined })}
              className="w-full h-9 bg-background border border-input rounded-lg px-2.5 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none"
              min="0" step="0.01" placeholder="Opcional" />
          </div>
        </div>

        {/* Pricing */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Preço Custo (R$)</label>
            <input type="number" value={formData.costPrice}
              onChange={e => setFormData({ ...formData, costPrice: parseFloat(e.target.value) || 0 })}
              className="w-full h-9 bg-background border border-input rounded-lg px-2.5 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none"
              min="0" step="0.01" />
          </div>
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Preço Venda (R$)</label>
            <input type="number" value={formData.sellPrice}
              onChange={e => setFormData({ ...formData, sellPrice: parseFloat(e.target.value) || 0 })}
              className="w-full h-9 bg-background border border-input rounded-lg px-2.5 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none"
              required min="0" step="0.01" />
          </div>
        </div>

        {/* Stock */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Estoque Atual</label>
            <input type="number" value={formData.stock}
              onChange={e => setFormData({ ...formData, stock: parseInt(e.target.value) || 0 })}
              className="w-full h-9 bg-background border border-input rounded-lg px-2.5 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none"
              min="0" />
          </div>
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Estoque Mínimo</label>
            <input type="number" value={formData.minStock}
              onChange={e => setFormData({ ...formData, minStock: parseInt(e.target.value) || 0 })}
              className="w-full h-9 bg-background border border-input rounded-lg px-2.5 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none"
              min="0" />
          </div>
        </div>

        {/* Margin preview */}
        <div className="p-4 rounded-xl border bg-muted/20 border-border">
          <div className="flex justify-between items-center">
            <span className="text-xs text-muted-foreground">Margem Calculada:</span>
            <span className={`font-bold ${margin < 20 ? 'text-red-500' : 'text-emerald-500'}`}>
              {margin.toFixed(1)}%
            </span>
          </div>
        </div>

        {/* Supplier + Notes */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Fornecedor</label>
            <CustomDropdown
              value={formData.supplierId || ''}
              onChange={v => setFormData({ ...formData, supplierId: v || undefined })}
              options={[
                { value: '', label: 'Sem fornecedor vinculado' },
                ...suppliers.map(s => ({ value: s.id, label: s.name, icon: <Truck size={12} /> }))
              ]}
              placeholder="Sem fornecedor vinculado"
            />
          </div>
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Observações Internas</label>
            <input type="text" value={formData.notes || ''}
              onChange={e => setFormData({ ...formData, notes: e.target.value || undefined })}
              className="w-full h-9 bg-background border border-input rounded-lg px-2.5 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none"
              placeholder="Lote, validade, notas..." />
          </div>
        </div>
      </form>
    </Modal>
  );
};
