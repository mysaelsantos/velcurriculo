import React from 'react';
import { Truck } from 'lucide-react';
import { Modal } from '../ui/Modal';

interface SupplierModalProps {
  open: boolean;
  onClose: () => void;
  editingId: string | null;
  formData: any;
  setFormData: (f: any) => void;
  onSave: () => Promise<void>;
  isValid: boolean;
}

export const SupplierModal: React.FC<SupplierModalProps> = ({
  open, onClose, editingId, formData, setFormData, onSave, isValid,
}) => {
  const [saving, setSaving] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    await onSave();
    setSaving(false);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingId ? 'Editar Fornecedor' : 'Novo Fornecedor'}
      icon={<Truck className="w-5 h-5 text-primary" />}
      size="sm"
      footer={
        <button
          type="submit"
          form="supplier-form"
          disabled={!isValid || saving}
          className={`w-full h-10 rounded-full font-bold text-sm transition-colors ${
            isValid && !saving
              ? 'bg-primary hover:bg-primary/90 text-white'
              : 'bg-muted-foreground/30 text-muted-foreground cursor-not-allowed'
          }`}
        >
          {saving ? 'Salvando...' : editingId ? 'Salvar Fornecedor' : 'Cadastrar Fornecedor'}
        </button>
      }
    >
      <form id="supplier-form" onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="text-xs text-muted-foreground mb-1 block">Nome da Empresa</label>
          <input type="text" value={formData.name}
            onChange={e => setFormData({ ...formData, name: e.target.value })}
            className="w-full h-9 bg-background border border-input rounded-lg px-2.5 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none"
            placeholder="Ex: Ink Supply Brasil" required />
        </div>

        <div>
          <label className="text-xs text-muted-foreground mb-1 block">Pessoa de Contato</label>
          <input type="text" value={formData.contactName}
            onChange={e => setFormData({ ...formData, contactName: e.target.value })}
            className="w-full h-9 bg-background border border-input rounded-lg px-2.5 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none"
            placeholder="Nome do representante" />
        </div>

        <div>
          <label className="text-xs text-muted-foreground mb-1 block">CNPJ</label>
          <input type="text" value={formData.cnpj || ''}
            onChange={e => setFormData({ ...formData, cnpj: e.target.value })}
            className="w-full h-9 bg-background border border-input rounded-lg px-2.5 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none"
            placeholder="XX.XXX.XXX/XXXX-XX" />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Telefone</label>
            <input type="text" value={formData.phone}
              onChange={e => setFormData({ ...formData, phone: e.target.value })}
              className="w-full h-9 bg-background border border-input rounded-lg px-2.5 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none"
              placeholder="(XX) XXXXX-XXXX" />
          </div>
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">E-mail</label>
            <input type="email" value={formData.email}
              onChange={e => setFormData({ ...formData, email: e.target.value })}
              className="w-full h-9 bg-background border border-input rounded-lg px-2.5 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none"
              placeholder="contato@fornecedor.com.br" />
          </div>
        </div>

        <div>
          <label className="text-xs text-muted-foreground mb-1 block">Website</label>
          <input type="text" value={formData.website}
            onChange={e => setFormData({ ...formData, website: e.target.value })}
            className="w-full h-9 bg-background border border-input rounded-lg px-2.5 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none"
            placeholder="https://fornecedor.com.br" />
        </div>

        <div>
          <label className="text-xs text-muted-foreground mb-1 block">Endereço</label>
          <input type="text" value={formData.address}
            onChange={e => setFormData({ ...formData, address: e.target.value })}
            className="w-full h-9 bg-background border border-input rounded-lg px-2.5 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none"
            placeholder="Rua, número, cidade, estado" />
        </div>

        <div>
          <label className="text-xs text-muted-foreground mb-1 block">Observações</label>
          <textarea value={formData.notes}
            onChange={e => setFormData({ ...formData, notes: e.target.value })}
            rows={2} placeholder="Condições comerciais, prazos..."
            className="w-full bg-background border border-input rounded-lg p-2.5 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none resize-none" />
        </div>
      </form>
    </Modal>
  );
};
