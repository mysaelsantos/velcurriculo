import React, { useState, useMemo, useEffect } from 'react';
import {
    Package, Plus, Pencil, Trash2, Search, DollarSign,
    AlertTriangle, Box, Truck, History,
    ArrowDownCircle, ArrowUpCircle, RotateCcw, ShoppingCart,
    Phone, Mail, Globe, Building, MapPin, User, TrendingUp,
    Tag, Layers, Sparkles, BarChart3, Filter, Receipt, Users,
    LayoutGrid, List
} from 'lucide-react';
import { AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Cell } from 'recharts';
import { Product, ProductSupplier, ProductMovement, PurchaseOrder, PurchaseOrderItem, TeamMember, ComandaItem } from '../types';
import { CustomDropdown } from '../components/CustomDropdown';
import { useConfirm } from '../components/ConfirmModal';
import { useToast } from '../components/Toast';
import { ProductModal } from '../components/products/ProductModal';
import { SupplierModal } from '../components/products/SupplierModal';
import { PurchaseModal } from '../components/products/PurchaseModal';
import { MeasuredChartFrame } from '../components/charts/MeasuredChartFrame';
import {
    saveProduct, deleteProduct, saveProductSupplier, deleteProductSupplier,
    createProductMovement, getProductMovements, savePurchaseOrder, deletePurchaseOrder, getPurchaseOrders
} from '../lib/dataService';
import { usePermissions } from '../hooks/usePermissions';
import { useAppData } from '../context/AppDataContext';
import { useFilteredData } from '../hooks/useFilteredData';
import { supabase } from '../lib/supabase';

interface ProdutosProps {
    currentUser: TeamMember;
}

// Lucide icons per category — zero emojis
const CATEGORIES: { value: string; label: string; icon: React.ElementType }[] = [
    { value: 'pomada', label: 'Aftercare', icon: Package },
    { value: 'gel', label: 'Gel calmante', icon: Sparkles },
    { value: 'shampoo', label: 'Higienização', icon: Sparkles },
    { value: 'condicionador', label: 'Hidratação', icon: Sparkles },
    { value: 'oleo', label: 'Óleo reparador', icon: Sparkles },
    { value: 'cera', label: 'Balm', icon: Layers },
    { value: 'pos-barba', label: 'Pós-Tattoo', icon: Sparkles },
    { value: 'lamina', label: 'Agulhas e descartáveis', icon: Tag },
    { value: 'toalha', label: 'Higiene', icon: Box },
    { value: 'acessorio', label: 'Acessório', icon: Package },
    { value: 'outro', label: 'Outro', icon: Package },
];

const UNITS = [
    { value: 'un', label: 'Unidade' },
    { value: 'ml', label: 'Mililitro (ml)' },
    { value: 'g', label: 'Grama (g)' },
    { value: 'kg', label: 'Quilograma (kg)' },
    { value: 'l', label: 'Litro (l)' },
    { value: 'cx', label: 'Caixa' },
    { value: 'pct', label: 'Pacote' },
];

type PageTab = 'catalog' | 'purchases' | 'sales' | 'analytics' | 'history' | 'suppliers';

const MOVEMENT_TYPES: Record<string, { label: string; color: string; icon: React.ElementType }> = {
    entrada: { label: 'Entrada', color: 'text-emerald-500', icon: ArrowDownCircle },
    saida: { label: 'Saída', color: 'text-red-500', icon: ArrowUpCircle },
    ajuste: { label: 'Ajuste', color: 'text-amber-500', icon: RotateCcw },
    venda: { label: 'Venda', color: 'text-blue-500', icon: ShoppingCart },
};

export const Produtos: React.FC<ProdutosProps> = ({ currentUser }) => {
    const { setProducts, permissions: contextPermissions } = useAppData();
    const { filteredProducts: products, filteredComandas: comandas } = useFilteredData();
    const { canCreate, canEdit, canDelete } = usePermissions(currentUser, contextPermissions);
    const confirm = useConfirm();
    const toast = useToast();

    const [activeTab, setActiveTab] = useState<PageTab>('catalog');
    const [searchQuery, setSearchQuery] = useState('');
    const [categoryFilter, setCategoryFilter] = useState('all');
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [catalogViewMode, setCatalogViewMode] = useState<'list' | 'grid'>('list');
    const [isSupplierModalOpen, setIsSupplierModalOpen] = useState(false);
    const [editingSupplierId, setEditingSupplierId] = useState<string | null>(null);
    const [isPurchaseModalOpen, setIsPurchaseModalOpen] = useState(false);

    const [suppliers, setSuppliers] = useState<ProductSupplier[]>([]);
    const [movements, setMovements] = useState<ProductMovement[]>([]);
    const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
    const [salesItems, setSalesItems] = useState<(ComandaItem & { barberName?: string; clientName?: string; closedAt?: string })[]>([]);

    // Filters for Compras/Vendas
    const [purchaseFilter, setPurchaseFilter] = useState({ dateFrom: '', dateTo: '', nf: '', supplierId: '' });
    const [salesFilter, setSalesFilter] = useState({ dateFrom: '', dateTo: '', productId: '', technicianId: '' });

    useEffect(() => {
        const load = async () => {
            const [sRes, movs, pOrders] = await Promise.all([
                supabase.from('product_suppliers').select('*').order('name'),
                getProductMovements(),
                getPurchaseOrders(),
            ]);
            setSuppliers((sRes.data || []) as ProductSupplier[]);
            setMovements(movs);
            setPurchaseOrders(pOrders);

            // Load product sales from comanda_items
            const { data: ciData } = await supabase
                .from('comanda_items')
                .select('*, comandas:comandaId(barberName, clientName, closedAt, status)')
                .eq('type', 'product')
                .order('createdAt', { ascending: false })
                .limit(500);
            if (ciData) {
                setSalesItems(ciData.map((ci: any) => ({
                    ...ci,
                    technicianName: ci.comandas?.technicianName || 'N/A',
                    clientName: ci.comandas?.clientName || 'Avulso',
                    closedAt: ci.comandas?.closedAt || ci.createdAt,
                })));
            }
        };
        load();
    }, []);

    const formatCurrency = (val: number) =>
        new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val);

    const getCatInfo = (cat?: string) => CATEGORIES.find(c => c.value === cat) || CATEGORIES[10];

    // ===== PRODUCT FORM =====
    const defaultProductForm: Omit<Product, 'id'> = {
        name: '', description: '', brand: '', category: 'pomada',
        costPrice: 0, sellPrice: 0, stock: 0, minStock: 5, active: true,
        image: undefined, barcode: undefined, unit: 'un', weight: undefined,
        notes: undefined, supplierId: undefined,
    };
    const [productForm, setProductForm] = useState(defaultProductForm);

    // ===== SUPPLIER FORM =====
    const defaultSupplierForm: Omit<ProductSupplier, 'id'> = {
        name: '', contactName: '', phone: '', email: '', website: '',
        cnpj: '', address: '', notes: '',
    };
    const [supplierForm, setSupplierForm] = useState(defaultSupplierForm);

    // ===== PURCHASE ORDER FORM =====
    const defaultPurchaseForm = {
        supplierName: '', supplierId: '' as string | undefined, nfNumber: '', orderDate: new Date().toISOString().split('T')[0],
        deliveryDate: '', status: 'pending' as 'pending' | 'received' | 'cancelled', notes: '',
    };
    const [purchaseForm, setPurchaseForm] = useState(defaultPurchaseForm);
    const [purchaseItems, setPurchaseItems] = useState<{ productId?: string; productName: string; quantity: number; unitCost: number }[]>([]);
    const [editingPurchaseId, setEditingPurchaseId] = useState<string | null>(null);

    const filteredProducts = useMemo(() =>
        products.filter(p => {
            if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
            if (searchQuery) {
                const q = searchQuery.toLowerCase();
                return p.name.toLowerCase().includes(q) || (p.brand?.toLowerCase().includes(q)) || (p.barcode?.toLowerCase().includes(q));
            }
            return true;
        }), [products, searchQuery, categoryFilter]
    );

    const stats = useMemo(() => ({
        totalProducts: products.length,
        lowStock: products.filter(p => p.active && p.stock <= p.minStock).length,
        totalValue: products.reduce((sum, p) => sum + (p.sellPrice * p.stock), 0),
        activeCount: products.filter(p => p.active).length,
    }), [products]);

    const isProductFormValid = useMemo(() => productForm.name.trim() !== '' && productForm.sellPrice > 0, [productForm.name, productForm.sellPrice]);
    const isSupplierFormValid = useMemo(() => supplierForm.name.trim() !== '', [supplierForm.name]);

    // ===== PRODUCT CRUD =====
    const openProductModal = (product?: Product) => {
        if (product) {
            setEditingId(product.id);
            setProductForm({
                name: product.name, description: product.description || '', brand: product.brand || '',
                category: product.category, costPrice: product.costPrice, sellPrice: product.sellPrice,
                stock: product.stock, minStock: product.minStock, active: product.active,
                image: product.image, barcode: product.barcode, unit: product.unit || 'un',
                weight: product.weight, notes: product.notes, supplierId: product.supplierId,
            });
        } else {
            setEditingId(null);
            setProductForm({ ...defaultProductForm });
        }
        setIsModalOpen(true);
    };

    const handleDeleteProduct = async (id: string) => {
        const ok = await confirm({ title: 'Excluir Produto', message: 'Tem certeza que deseja excluir este produto? O histórico de movimentações será perdido.', variant: 'danger', confirmLabel: 'Excluir', cancelLabel: 'Cancelar' });
        if (!ok) return;
        const result = await deleteProduct(id);
        if (!result.success) { toast.error('Erro', result.error || ''); return; }
        setProducts((prev: Product[]) => prev.filter(p => p.id !== id));
        toast.success('Produto excluído');
    };

    // ===== SUPPLIER CRUD =====
    const openSupplierModal = (supplier?: ProductSupplier) => {
        if (supplier) {
            setEditingSupplierId(supplier.id);
            setSupplierForm({
                name: supplier.name, contactName: supplier.contactName || '', phone: supplier.phone || '',
                email: supplier.email || '', website: supplier.website || '', cnpj: supplier.cnpj || '',
                address: supplier.address || '', notes: supplier.notes || '',
            });
        } else {
            setEditingSupplierId(null);
            setSupplierForm({ ...defaultSupplierForm });
        }
        setIsSupplierModalOpen(true);
    };

    const handleSaveSupplier = async () => {
        const supplier: ProductSupplier = { id: editingSupplierId || crypto.randomUUID(), ...supplierForm };
        const result = await saveProductSupplier(supplier);
        if (!result.success) { toast.error('Erro', result.error || ''); return; }
        if (editingSupplierId) {
            setSuppliers(prev => prev.map(s => s.id === editingSupplierId ? supplier : s));
            toast.success('Fornecedor atualizado');
        } else {
            setSuppliers(prev => [...prev, supplier]);
            toast.success('Fornecedor adicionado');
        }
        setIsSupplierModalOpen(false);
    };

    const handleDeleteSupplier = async (id: string) => {
        const ok = await confirm({ title: 'Excluir Fornecedor', message: 'Fornecedor será desvinculado dos produtos.', variant: 'danger', confirmLabel: 'Excluir', cancelLabel: 'Cancelar' });
        if (!ok) return;
        const result = await deleteProductSupplier(id);
        if (!result.success) { toast.error('Erro', result.error || ''); return; }
        setSuppliers(prev => prev.filter(s => s.id !== id));
        toast.success('Fornecedor excluído');
    };

    // ===== PURCHASE ORDER CRUD =====
    const openPurchaseModal = (order?: PurchaseOrder) => {
        if (order) {
            setEditingPurchaseId(order.id);
            setPurchaseForm({
                supplierName: order.supplierName, supplierId: order.supplierId,
                nfNumber: order.nfNumber || '', orderDate: order.orderDate?.split('T')[0] || '',
                deliveryDate: order.deliveryDate?.split('T')[0] || '',
                status: order.status, notes: order.notes || '',
            });
            setPurchaseItems((order.items || []).map(i => ({ productId: i.productId, productName: i.productName, quantity: i.quantity, unitCost: i.unitCost })));
        } else {
            setEditingPurchaseId(null);
            setPurchaseForm({ ...defaultPurchaseForm });
            setPurchaseItems([]);
        }
        setIsPurchaseModalOpen(true);
    };

    const purchaseTotal = useMemo(() => purchaseItems.reduce((s, i) => s + (i.quantity * i.unitCost), 0), [purchaseItems]);
    const isPurchaseFormValid = useMemo(() => purchaseForm.supplierName.trim() !== '' && purchaseItems.length > 0 && purchaseItems.every(i => i.productName.trim() !== ''), [purchaseForm, purchaseItems]);

    const handleSavePurchase = async () => {
        const id = editingPurchaseId || crypto.randomUUID();
        const order: PurchaseOrder = {
            id, ...purchaseForm, totalAmount: purchaseTotal,
            supplierId: purchaseForm.supplierId || undefined,
        };
        const items: PurchaseOrderItem[] = purchaseItems.map(i => ({
            id: crypto.randomUUID(), purchaseOrderId: id,
            productId: i.productId, productName: i.productName,
            quantity: i.quantity, unitCost: i.unitCost, totalCost: i.quantity * i.unitCost,
        }));
        const result = await savePurchaseOrder(order, items);
        if (!result.success) { toast.error('Erro', result.error || ''); return; }
        const updated = await getPurchaseOrders();
        setPurchaseOrders(updated);
        toast.success(editingPurchaseId ? 'Compra atualizada' : 'Compra registrada');
        setIsPurchaseModalOpen(false);
    };

    const handleDeletePurchase = async (id: string) => {
        const ok = await confirm({ title: 'Excluir Compra', message: 'Essa ação não pode ser desfeita. Deseja excluir?', variant: 'danger', confirmLabel: 'Excluir', cancelLabel: 'Cancelar' });
        if (!ok) return;
        const result = await deletePurchaseOrder(id);
        if (!result.success) { toast.error('Erro', result.error || ''); return; }
        setPurchaseOrders(prev => prev.filter(p => p.id !== id));
        toast.success('Compra excluída');
    };

    return (
        <div className="animate-in slide-in-from-bottom-4 duration-500 relative pb-16 md:pb-0">

            {/* ===== PRODUCT MODAL ===== */}
            <ProductModal
                open={isModalOpen}
                onClose={() => setIsModalOpen(false)}
                editingId={editingId}
                formData={productForm}
                setFormData={setProductForm}
                onSave={async (imageUrl) => {
                    const product: Product = { id: editingId || crypto.randomUUID(), ...productForm, image: imageUrl };
                    const result = await saveProduct(product);
                    if (!result.success) { toast.error('Erro ao salvar', result.error || ''); return; }
                    if (editingId) {
                        setProducts((prev: Product[]) => prev.map(p => p.id === editingId ? product : p));
                        toast.success('Produto atualizado');
                    } else {
                        setProducts((prev: Product[]) => [...prev, product]);
                        toast.success('Produto adicionado');
                    }
                    setIsModalOpen(false);
                }}
                suppliers={suppliers}
                categories={CATEGORIES}
                units={UNITS}
                isValid={isProductFormValid}
            />

            {/* ===== SUPPLIER MODAL ===== */}
            <SupplierModal
                open={isSupplierModalOpen}
                onClose={() => setIsSupplierModalOpen(false)}
                editingId={editingSupplierId}
                formData={supplierForm}
                setFormData={setSupplierForm}
                onSave={handleSaveSupplier}
                isValid={isSupplierFormValid}
            />

            {/* ===== PURCHASE ORDER MODAL ===== */}
            <PurchaseModal
                open={isPurchaseModalOpen}
                onClose={() => setIsPurchaseModalOpen(false)}
                editingId={editingPurchaseId}
                formData={purchaseForm}
                setFormData={setPurchaseForm}
                items={purchaseItems}
                setItems={setPurchaseItems}
                onSave={handleSavePurchase}
                suppliers={suppliers}
                products={products}
                isValid={isPurchaseFormValid}
            />

            {/* ===== HEADER ===== */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
                <div>
                    <h1 className="text-2xl font-bold text-foreground">Produtos & Estoque</h1>
                    <p className="text-sm text-muted-foreground">Gerencie catálogo, compras, vendas e fornecedores.</p>
                </div>
                <div className="flex flex-wrap gap-3">
                    {activeTab === 'catalog' && (
                        <>
                            <div className="relative flex-1 md:flex-none">
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
                                <input type="text" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} placeholder="Buscar produto..."
                                    className="pl-10 pr-4 h-10 rounded-full border border-input bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary w-full md:w-64 text-sm" />
                            </div>
                            <div className="grid h-10 grid-cols-2 rounded-full border border-border bg-muted/20 p-1 w-[172px]">
                                <button type="button" onClick={() => setCatalogViewMode('list')} className={`flex items-center justify-center gap-1.5 rounded-full text-xs font-semibold transition-all ${catalogViewMode === 'list' ? 'bg-primary text-white shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>
                                    <List size={14} /> Lista
                                </button>
                                <button type="button" onClick={() => setCatalogViewMode('grid')} className={`flex items-center justify-center gap-1.5 rounded-full text-xs font-semibold transition-all ${catalogViewMode === 'grid' ? 'bg-primary text-white shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>
                                    <LayoutGrid size={14} /> Grade
                                </button>
                            </div>
                            {canCreate('/products') && (
                                <button onClick={() => openProductModal()}
                                    className="px-4 h-10 bg-primary hover:bg-primary/90 text-white font-semibold rounded-full text-sm transition-colors flex items-center gap-2 whitespace-nowrap">
                                    <Plus size={18} /> <span className="hidden md:inline">Novo Produto</span>
                                    <span className="md:hidden">Novo</span>
                                </button>
                            )}
                        </>
                    )}
                    {activeTab === 'purchases' && canCreate('/products') && (
                        <button onClick={() => openPurchaseModal()}
                            className="px-4 h-10 bg-primary hover:bg-primary/90 text-white font-semibold rounded-full text-sm transition-colors flex items-center gap-2 whitespace-nowrap">
                            <Plus size={18} /> <span className="hidden md:inline">Nova Compra</span>
                            <span className="md:hidden">Nova</span>
                        </button>
                    )}
                </div>
            </div>

            {/* Stats */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
                {[
                    { label: 'Total', value: stats.totalProducts.toString(), icon: Package, color: 'text-primary', bg: 'bg-primary/15' },
                    { label: 'Ativos', value: stats.activeCount.toString(), icon: Box, color: 'text-emerald-500', bg: 'bg-emerald-500/15' },
                    { label: 'Estoque Baixo', value: stats.lowStock.toString(), icon: AlertTriangle, color: stats.lowStock > 0 ? 'text-amber-500' : 'text-muted-foreground', bg: stats.lowStock > 0 ? 'bg-amber-500/15' : 'bg-muted' },
                    { label: 'Valor em Estoque', value: formatCurrency(stats.totalValue), icon: DollarSign, color: 'text-blue-500', bg: 'bg-blue-500/15' },
                ].map((s, i) => {
                    const Icon = s.icon;
                    return (
                        <div key={i} className="bg-card border border-border rounded-lg p-4 flex items-center gap-3">
                            <div className={`p-2 rounded-lg ${s.bg} ${s.color}`}><Icon size={18} /></div>
                            <div>
                                <p className="text-xs text-muted-foreground">{s.label}</p>
                                <p className="font-bold text-foreground text-sm">{s.value}</p>
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* Tabs */}
            <div className="flex gap-1 mb-6 p-1 rounded-full border border-border bg-muted/20 w-full md:w-fit overflow-x-auto scrollbar-hide">
                {([
                    { id: 'catalog' as PageTab, label: 'Catálogo', icon: Package },
                    { id: 'purchases' as PageTab, label: 'Compras', icon: Receipt },
                    { id: 'sales' as PageTab, label: 'Vendas', icon: ShoppingCart },
                    { id: 'analytics' as PageTab, label: 'Analytics', icon: BarChart3 },
                    { id: 'history' as PageTab, label: 'Histórico', icon: History },
                    { id: 'suppliers' as PageTab, label: 'Fornecedores', icon: Truck },
                ]).map(tab => {
                    const TabIcon = tab.icon;
                    return (
                        <button key={tab.id} onClick={() => setActiveTab(tab.id)}
                            className={`px-3 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${activeTab === tab.id
                                ? 'bg-primary text-white shadow-sm' : 'text-muted-foreground hover:text-foreground hover:bg-card/60'}`}>
                            <TabIcon size={14} /> {tab.label}
                        </button>
                    );
                })}
            </div>

            {/* ===== TAB: CATALOG ===== */}
            {activeTab === 'catalog' && (
                <>
                    {/* Category filter pills */}
                    <div className="mb-6">
                        <div className="flex gap-2 overflow-x-auto pb-1">
                            <button onClick={() => setCategoryFilter('all')}
                                className={`px-4 py-1.5 rounded-full text-xs font-medium border whitespace-nowrap transition-colors ${categoryFilter === 'all' ? 'bg-primary text-white border-primary' : `border-border text-muted-foreground hover:border-primary/50`}`}>
                                Todos
                            </button>
                            {CATEGORIES.map(c => {
                                const CatIcon = c.icon;
                                return (
                                    <button key={c.value} onClick={() => setCategoryFilter(c.value)}
                                        className={`px-4 py-1.5 rounded-full text-xs font-medium border whitespace-nowrap transition-colors flex items-center gap-1.5 ${categoryFilter === c.value ? 'bg-primary text-white border-primary' : `border-border text-muted-foreground hover:border-primary/50`}`}>
                                        <CatIcon size={12} /> {c.label}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {catalogViewMode === 'grid' && (
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                            {filteredProducts.map(p => {
                                const margin = p.sellPrice > 0 ? ((p.sellPrice - p.costPrice) / p.sellPrice) * 100 : 0;
                                const isLow = p.stock <= p.minStock;
                                const cat = getCatInfo(p.category);
                                const CatIcon = cat.icon;
                                const supplier = p.supplierId ? suppliers.find(s => s.id === p.supplierId) : null;
                                return (
                                    <article key={p.id} className="group overflow-hidden rounded-lg border border-border bg-card transition-colors hover:border-primary/40">
                                        <div className="relative aspect-[4/3] overflow-hidden border-b border-border bg-muted/20">
                                            {p.image ? (
                                                <img src={p.image} alt={p.name} className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
                                            ) : (
                                                <div className="flex h-full w-full items-center justify-center text-primary">
                                                    <CatIcon size={42} />
                                                </div>
                                            )}
                                            <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
                                                <span className="inline-flex items-center gap-1 rounded-full border border-border bg-card/90 px-2 py-1 text-[10px] font-bold text-foreground backdrop-blur">
                                                    <CatIcon size={11} /> {cat.label}
                                                </span>
                                                {isLow && <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/25 bg-amber-500/15 px-2 py-1 text-[10px] font-bold text-amber-500 backdrop-blur"><AlertTriangle size={10} /> Baixo</span>}
                                            </div>
                                            {!p.active && <span className="absolute bottom-3 left-3 rounded-full border border-red-500/25 bg-red-500/15 px-2 py-1 text-[10px] font-bold text-red-500 backdrop-blur">Inativo</span>}
                                        </div>
                                        <div className="space-y-3 p-4">
                                            <div>
                                                <h3 className="line-clamp-1 text-sm font-bold text-foreground">{p.name}</h3>
                                                <p className="mt-1 line-clamp-1 text-xs text-muted-foreground">{p.brand || supplier?.name || 'Sem marca informada'}</p>
                                            </div>
                                            <div className="grid grid-cols-3 gap-2 rounded-lg bg-muted/20 p-2">
                                                <div>
                                                    <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Venda</p>
                                                    <p className="text-sm font-bold text-foreground">{formatCurrency(p.sellPrice)}</p>
                                                </div>
                                                <div>
                                                    <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Margem</p>
                                                    <p className={`text-sm font-bold ${margin >= 50 ? 'text-emerald-500' : margin >= 20 ? 'text-amber-500' : 'text-red-500'}`}>{margin.toFixed(0)}%</p>
                                                </div>
                                                <div>
                                                    <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Estoque</p>
                                                    <p className={`text-sm font-bold ${isLow ? 'text-amber-500' : 'text-foreground'}`}>{p.stock}</p>
                                                </div>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                {supplier && <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/20 px-2 py-1 text-[10px] font-bold text-muted-foreground"><Truck size={10} /> {supplier.name}</span>}
                                                {p.barcode && <span className="rounded-full border border-border bg-muted/20 px-2 py-1 text-[10px] font-bold text-muted-foreground">{p.barcode}</span>}
                                            </div>
                                            <div className="flex gap-2 pt-1">
                                                {canEdit('/products') && (
                                                    <button onClick={() => openProductModal(p)} className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full border border-input text-xs font-bold text-foreground transition-colors hover:bg-muted">
                                                        <Pencil size={12} /> Editar
                                                    </button>
                                                )}
                                                {canDelete('/products') && (
                                                    <button onClick={() => handleDeleteProduct(p.id)} className="flex h-9 w-9 items-center justify-center rounded-full border border-red-500/25 text-red-500 transition-colors hover:bg-red-500/10">
                                                        <Trash2 size={12} />
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    </article>
                                );
                            })}
                        </div>
                    )}

                    {/* Mobile Cards */}
                    {catalogViewMode === 'list' && <div className="md:hidden grid grid-cols-1 gap-4">
                        {filteredProducts.map(p => {
                            const margin = p.sellPrice > 0 ? ((p.sellPrice - p.costPrice) / p.sellPrice) * 100 : 0;
                            const isLow = p.stock <= p.minStock;
                            const cat = getCatInfo(p.category);
                            const CatIcon = cat.icon;
                            const supplier = p.supplierId ? suppliers.find(s => s.id === p.supplierId) : null;
                            return (
                                <div key={p.id} className="bg-card border border-border p-4 rounded-lg animate-in fade-in duration-300 active:bg-muted/40 transition-colors">
                                    <div className="flex items-start gap-3 mb-3">
                                        {p.image ? (
                                            <img src={p.image} alt={p.name} className="w-14 h-14 rounded-lg object-cover border border-border" />
                                        ) : (
                                            <div className="w-14 h-14 rounded-lg flex items-center justify-center border border-border bg-muted/30 text-primary">
                                                <CatIcon size={22} />
                                            </div>
                                        )}
                                        <div className="flex-1 min-w-0">
                                            <h3 className={`font-bold text-foreground truncate`}>{p.name}</h3>
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <span className="px-2 py-0.5 rounded text-[10px] border font-medium bg-muted text-muted-foreground border-border">
                                                    {cat.label}
                                                </span>
                                                {p.brand && <span className={`text-xs text-muted-foreground`}>{p.brand}</span>}
                                            </div>
                                            {supplier && <span className={`text-[10px] text-muted-foreground flex items-center gap-1 mt-0.5`}><Truck size={10} />{supplier.name}</span>}
                                        </div>
                                    </div>
                                    <div className="grid grid-cols-3 gap-2 py-3 border-t border-b border-border">
                                        <div>
                                            <span className={`text-[10px] uppercase text-muted-foreground block mb-1`}>Venda</span>
                                            <span className={`font-bold text-foreground text-sm`}>{formatCurrency(p.sellPrice)}</span>
                                        </div>
                                        <div>
                                            <span className={`text-[10px] uppercase text-muted-foreground block mb-1`}>Margem</span>
                                            <span className={`text-sm font-bold ${margin >= 50 ? 'text-emerald-500' : margin >= 20 ? 'text-yellow-500' : 'text-red-500'}`}>{margin.toFixed(0)}%</span>
                                        </div>
                                        <div>
                                            <span className={`text-[10px] uppercase text-muted-foreground block mb-1`}>Estoque</span>
                                            <span className={`text-sm font-bold ${isLow ? 'text-amber-500' : 'text-foreground'}`}>
                                                {p.stock}{isLow && <AlertTriangle size={10} className="inline ml-1" />}
                                            </span>
                                        </div>
                                    </div>
                                    <div className="flex gap-2 pt-3">
                                        {canEdit('/products') && (
                                            <button onClick={() => openProductModal(p)}
                                                className="flex-1 py-2.5 rounded-full text-xs font-bold uppercase tracking-wide border border-border text-muted-foreground hover:bg-muted hover:text-foreground transition-colors flex items-center justify-center gap-1">
                                                <Pencil size={12} /> Editar
                                            </button>
                                        )}
                                        {canDelete('/products') && (
                                            <button onClick={() => handleDeleteProduct(p.id)}
                                                className="py-2.5 px-4 rounded-full text-xs font-bold uppercase tracking-wide border border-red-500/20 text-red-500 hover:bg-red-500/10 transition-colors flex items-center justify-center gap-1">
                                                <Trash2 size={12} />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>}

                    {/* Desktop Table */}
                    {catalogViewMode === 'list' && <div className="hidden md:block bg-card border border-border rounded-lg overflow-hidden">
                        <table className="w-full text-left text-sm">
                            <thead className="bg-muted/50 text-foreground uppercase font-medium text-xs">
                                <tr>
                                    <th className="px-6 py-4">Produto</th>
                                    <th className="px-6 py-4">Categoria</th>
                                    <th className="px-6 py-4">Venda</th>
                                    <th className="px-6 py-4">Custo</th>
                                    <th className="px-6 py-4">Margem</th>
                                    <th className="px-6 py-4">Estoque</th>
                                    <th className="px-6 py-4">Fornecedor</th>
                                    <th className="px-6 py-4 text-right">Ações</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                                {filteredProducts.map(p => {
                                    const margin = p.sellPrice > 0 ? ((p.sellPrice - p.costPrice) / p.sellPrice) * 100 : 0;
                                    const isLow = p.stock <= p.minStock;
                                    const cat = getCatInfo(p.category);
                                    const CatIcon = cat.icon;
                                    const supplier = p.supplierId ? suppliers.find(s => s.id === p.supplierId) : null;
                                    return (
                                        <tr key={p.id} className="hover:bg-muted/50 transition-colors">
                                            <td className="px-6 py-4">
                                                <div className="flex items-center gap-3">
                                                    {p.image ? (
                                                        <img src={p.image} alt="" className="w-10 h-10 rounded-lg object-cover border border-border" />
                                                    ) : (
                                                        <div className="w-10 h-10 rounded-lg flex items-center justify-center border border-border bg-muted/30 text-primary">
                                                            <CatIcon size={18} />
                                                        </div>
                                                    )}
                                                    <div>
                                                        <span className={`font-medium text-foreground`}>{p.name}</span>
                                                        {p.brand && <span className={`text-xs text-muted-foreground block`}>{p.brand}</span>}
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="px-6 py-4"><span className="px-2 py-1 rounded text-xs border bg-muted text-muted-foreground border-border">{cat.label}</span></td>
                                            <td className={`px-6 py-4 font-medium text-foreground`}>{formatCurrency(p.sellPrice)}</td>
                                            <td className={`px-6 py-4 text-muted-foreground`}>{formatCurrency(p.costPrice)}</td>
                                            <td className="px-6 py-4">
                                                <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${margin >= 50 ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20' : margin >= 20 ? 'bg-yellow-500/10 text-yellow-500 border border-yellow-500/20' : 'bg-red-500/10 text-red-500 border border-red-500/20'}`}>
                                                    {margin.toFixed(0)}%
                                                </span>
                                            </td>
                                            <td className="px-6 py-4"><span className={`font-medium ${isLow ? 'text-amber-500' : 'text-foreground'}`}>{p.stock}{isLow && <AlertTriangle size={12} className="inline ml-1 text-amber-500" />}</span></td>
                                            <td className={`px-6 py-4 text-muted-foreground text-xs`}>{supplier?.name || '—'}</td>
                                            <td className="px-6 py-4 text-right">
                                                <div className="flex justify-end gap-2">
                                                    {canEdit('/products') && <button onClick={() => openProductModal(p)} className="text-primary hover:text-primary/80 font-medium text-xs transition-colors">Editar</button>}
                                                    {canDelete('/products') && <button onClick={() => handleDeleteProduct(p.id)} className="text-red-500 hover:text-red-400 font-medium text-xs hover:underline">Excluir</button>}
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>}

                    {filteredProducts.length === 0 && (
                        <div className={`p-8 text-center text-muted-foreground`}>
                            <Package size={48} className="mx-auto mb-3 opacity-20" />
                            <p>Nenhum produto encontrado{searchQuery ? ` para "${searchQuery}"` : ''}.</p>
                        </div>
                    )}
                </>
            )}

            {/* ===== TAB: PURCHASES (Compras) ===== */}
            {activeTab === 'purchases' && (() => {
                const filtered = purchaseOrders.filter(po => {
                    if (purchaseFilter.nf && !po.nfNumber?.toLowerCase().includes(purchaseFilter.nf.toLowerCase())) return false;
                    if (purchaseFilter.supplierId && po.supplierId !== purchaseFilter.supplierId) return false;
                    if (purchaseFilter.dateFrom && po.orderDate < purchaseFilter.dateFrom) return false;
                    if (purchaseFilter.dateTo && po.orderDate > purchaseFilter.dateTo + 'T23:59:59') return false;
                    return true;
                });
                return (
                    <>
                        <div className={`bg-card border border-border rounded-lg p-4 mb-4 shadow-sm`}>
                            <div className="flex items-center gap-2 mb-3">
                                <Filter size={14} className="text-primary" />
                                <span className={`text-xs font-bold text-foreground`}>Filtros</span>
                            </div>
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                                <input type="date" value={purchaseFilter.dateFrom} onChange={e => setPurchaseFilter(p => ({ ...p, dateFrom: e.target.value }))}
                                    className={`bg-background border border-border rounded-lg p-2 text-xs text-foreground focus:ring-1 focus:ring-primary outline-none`} />
                                <input type="date" value={purchaseFilter.dateTo} onChange={e => setPurchaseFilter(p => ({ ...p, dateTo: e.target.value }))}
                                    className={`bg-background border border-border rounded-lg p-2 text-xs text-foreground focus:ring-1 focus:ring-primary outline-none`} />
                                <input type="text" placeholder="N\u00ba NF" value={purchaseFilter.nf} onChange={e => setPurchaseFilter(p => ({ ...p, nf: e.target.value }))}
                                    className={`bg-background border border-border rounded-lg p-2 text-xs text-foreground focus:ring-1 focus:ring-primary outline-none`} />
                                <CustomDropdown
                                    value={purchaseFilter.supplierId}
                                    onChange={v => setPurchaseFilter(p => ({ ...p, supplierId: v }))}
                                    options={[
                                        { value: '', label: 'Todos Fornecedores' },
                                        ...suppliers.map(s => ({ value: s.id, label: s.name }))
                                    ]}
                                    placeholder="Todos Fornecedores"
                                />
                            </div>
                        </div>
                        <div className="md:hidden space-y-3">
                            {filtered.length === 0 ? (
                                <div className="p-8 text-center text-muted-foreground">
                                    <Receipt size={40} className="mx-auto mb-3 opacity-20" />
                                    <p>Nenhuma compra registrada.</p>
                                </div>
                            ) : filtered.map(po => (
                                <div key={po.id} className="rounded-lg border border-border bg-card p-4 active:bg-muted/40 transition-colors">
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0">
                                            <p className="text-sm font-semibold text-foreground truncate">{po.supplierName}</p>
                                            <p className="text-xs text-muted-foreground">
                                                {new Date(po.orderDate).toLocaleDateString('pt-BR')} · {po.nfNumber || 'Sem NF'}
                                            </p>
                                        </div>
                                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${po.status === 'received' ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25' :
                                            po.status === 'cancelled' ? 'bg-red-500/15 text-red-400 border-red-500/25' :
                                                'bg-yellow-500/15 text-yellow-400 border-yellow-500/25'
                                            }`}>
                                            {po.status === 'received' ? 'Recebido' : po.status === 'cancelled' ? 'Cancelado' : 'Pendente'}
                                        </span>
                                    </div>
                                    <div className="mt-3 flex items-center justify-between border-t border-border pt-3">
                                        <span className="text-xs text-muted-foreground">{po.items?.length || 0} itens</span>
                                        <span className="text-sm font-bold text-foreground">{formatCurrency(po.totalAmount)}</span>
                                    </div>
                                    <div className="mt-3 flex gap-2">
                                        <button onClick={() => openPurchaseModal(po)} className="flex-1 py-2.5 rounded-full text-xs font-bold uppercase tracking-wide border border-border text-muted-foreground hover:bg-muted hover:text-foreground transition-colors">
                                            Editar
                                        </button>
                                        <button onClick={() => handleDeletePurchase(po.id)} className="py-2.5 px-4 rounded-full text-xs font-bold uppercase tracking-wide border border-red-500/20 text-red-500 hover:bg-red-500/10 transition-colors">
                                            Excluir
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                        <div className="hidden md:block bg-card border border-border rounded-lg overflow-hidden">
                            <table className="w-full text-left text-sm">
                                <thead className="bg-muted/50 text-foreground uppercase font-medium text-xs">
                                    <tr>
                                        <th className="px-6 py-4">Data</th>
                                        <th className="px-6 py-4">NF</th>
                                        <th className="px-6 py-4">Fornecedor</th>
                                        <th className="px-6 py-4">Itens</th>
                                        <th className="px-6 py-4">Total</th>
                                        <th className="px-6 py-4">Status</th>
                                        <th className="px-6 py-4 text-right">Ações</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border">
                                    {filtered.length === 0 ? (
                                        <tr><td colSpan={7} className={`px-6 py-12 text-center text-muted-foreground`}>
                                            <Receipt size={32} className="mx-auto mb-2 opacity-30" />Nenhuma compra registrada.
                                        </td></tr>
                                    ) : filtered.map(po => (
                                        <tr key={po.id} className="hover:bg-muted/50 transition-colors">
                                            <td className={`px-6 py-3 text-xs text-muted-foreground`}>{new Date(po.orderDate).toLocaleDateString('pt-BR')}</td>
                                            <td className={`px-6 py-3 font-medium text-foreground`}>{po.nfNumber || '—'}</td>
                                            <td className={`px-6 py-3 text-muted-foreground`}>{po.supplierName}</td>
                                            <td className={`px-6 py-3 text-muted-foreground`}>{po.items?.length || 0}</td>
                                            <td className={`px-6 py-3 font-bold text-foreground`}>{formatCurrency(po.totalAmount)}</td>
                                            <td className="px-6 py-3">
                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${po.status === 'received' ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25' :
                                                    po.status === 'cancelled' ? 'bg-red-500/15 text-red-400 border-red-500/25' :
                                                        'bg-yellow-500/15 text-yellow-400 border-yellow-500/25'
                                                    }`}>{po.status === 'received' ? 'Recebido' : po.status === 'cancelled' ? 'Cancelado' : 'Pendente'}</span>
                                            </td>
                                            <td className="px-6 py-3 text-right">
                                                <div className="flex justify-end gap-2">
                                                    <button onClick={() => openPurchaseModal(po)} className="text-primary hover:text-primary/80 font-medium text-xs transition-colors">Editar</button>
                                                    <button onClick={() => handleDeletePurchase(po.id)} className="text-red-500 hover:text-red-400 font-medium text-xs hover:underline">Excluir</button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </>
                );
            })()}

            {/* ===== TAB: SALES (Vendas) ===== */}
            {activeTab === 'sales' && (() => {
                const technicians = [...new Set(salesItems.map(s => s.technicianName).filter(Boolean))];
                const filtered = salesItems.filter(si => {
                    if (salesFilter.productId && si.itemId !== salesFilter.productId) return false;
                    if (salesFilter.technicianId && si.technicianName !== salesFilter.technicianId) return false;
                    if (salesFilter.dateFrom && (si.closedAt || '') < salesFilter.dateFrom) return false;
                    if (salesFilter.dateTo && (si.closedAt || '') > salesFilter.dateTo + 'T23:59:59') return false;
                    return true;
                });
                const totalRevenue = filtered.reduce((s, i) => s + i.totalPrice, 0);
                const totalQty = filtered.reduce((s, i) => s + i.quantity, 0);
                return (
                    <>
                        <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mb-4">
                            <div className={`bg-card border border-border rounded-lg p-4 flex items-center gap-3`}>
                                <div className={`p-2 rounded-lg bg-muted/30 text-primary`}><DollarSign size={18} /></div>
                                <div><p className={`text-xs text-muted-foreground`}>Faturamento</p><p className={`font-bold text-foreground text-sm`}>{formatCurrency(totalRevenue)}</p></div>
                            </div>
                            <div className={`bg-card border border-border rounded-lg p-4 flex items-center gap-3`}>
                                <div className={`p-2 rounded-lg bg-muted/30 text-emerald-500`}><ShoppingCart size={18} /></div>
                                <div><p className={`text-xs text-muted-foreground`}>Itens Vendidos</p><p className={`font-bold text-foreground text-sm`}>{totalQty}</p></div>
                            </div>
                            <div className={`bg-card border border-border rounded-lg p-4 flex items-center gap-3`}>
                                <div className={`p-2 rounded-lg bg-muted/30 text-blue-500`}><TrendingUp size={18} /></div>
                                <div><p className={`text-xs text-muted-foreground`}>Ticket Médio</p><p className={`font-bold text-foreground text-sm`}>{totalQty > 0 ? formatCurrency(totalRevenue / totalQty) : 'R$ 0'}</p></div>
                            </div>
                        </div>
                        <div className={`bg-card border border-border rounded-lg p-4 mb-4 shadow-sm`}>
                            <div className="flex items-center gap-2 mb-3"><Filter size={14} className="text-primary" /><span className={`text-xs font-bold text-foreground`}>Filtros</span></div>
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                                <input type="date" value={salesFilter.dateFrom} onChange={e => setSalesFilter(p => ({ ...p, dateFrom: e.target.value }))}
                                    className={`bg-background border border-border rounded-lg p-2 text-xs text-foreground focus:ring-1 focus:ring-primary outline-none`} />
                                <input type="date" value={salesFilter.dateTo} onChange={e => setSalesFilter(p => ({ ...p, dateTo: e.target.value }))}
                                    className={`bg-background border border-border rounded-lg p-2 text-xs text-foreground focus:ring-1 focus:ring-primary outline-none`} />
                                <CustomDropdown
                                    value={salesFilter.productId}
                                    onChange={v => setSalesFilter(p => ({ ...p, productId: v }))}
                                    options={[
                                        { value: '', label: 'Todos Produtos' },
                                        ...products.map(p => ({ value: p.id, label: p.name }))
                                    ]}
                                    placeholder="Todos Produtos"
                                />
                                <CustomDropdown
                                    value={salesFilter.technicianId}
                                    onChange={v => setSalesFilter(p => ({ ...p, technicianId: v }))}
                                    options={[
                                        { value: '', label: 'Todos Técnicoes' },
                                        ...technicians.map(b => ({ value: b!, label: b! }))
                                    ]}
                                    placeholder="Todos Técnicoes"
                                />
                            </div>
                        </div>
                        <div className="md:hidden space-y-3">
                            {filtered.length === 0 ? (
                                <div className="p-8 text-center text-muted-foreground">
                                    <ShoppingCart size={40} className="mx-auto mb-3 opacity-20" />
                                    <p>Nenhuma venda registrada.</p>
                                </div>
                            ) : filtered.slice(0, 100).map((si, i) => (
                                <div key={si.id || i} className="rounded-lg border border-border bg-card p-4 active:bg-muted/40 transition-colors">
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0">
                                            <p className="text-sm font-semibold text-foreground truncate">{si.name}</p>
                                            <p className="text-xs text-muted-foreground">
                                                {si.closedAt ? new Date(si.closedAt).toLocaleDateString('pt-BR') : 'Sem data'} · {si.clientName}
                                            </p>
                                        </div>
                                        <span className="text-sm font-bold text-emerald-500">{formatCurrency(si.totalPrice)}</span>
                                    </div>
                                    <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border pt-3">
                                        <div>
                                            <span className="text-[10px] uppercase text-muted-foreground block">Qtd</span>
                                            <span className="text-sm font-medium text-foreground">{si.quantity}</span>
                                        </div>
                                        <div>
                                            <span className="text-[10px] uppercase text-muted-foreground block">Técnico</span>
                                            <span className="text-sm font-medium text-foreground truncate block">{si.technicianName}</span>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                        <div className="hidden md:block bg-card border border-border rounded-lg overflow-hidden">
                            <table className="w-full text-left text-sm">
                                <thead className="bg-muted/50 text-foreground uppercase font-medium text-xs">
                                    <tr><th className="px-6 py-4">Data</th><th className="px-6 py-4">Produto</th><th className="px-6 py-4">Qtd</th><th className="px-6 py-4">Valor</th><th className="px-6 py-4">Técnico</th><th className="px-6 py-4">Cliente</th></tr>
                                </thead>
                                <tbody className="divide-y divide-border">
                                    {filtered.length === 0 ? (
                                        <tr><td colSpan={6} className={`px-6 py-12 text-center text-muted-foreground`}><ShoppingCart size={32} className="mx-auto mb-2 opacity-30" />Nenhuma venda registrada.</td></tr>
                                    ) : filtered.slice(0, 100).map((si, i) => (
                                        <tr key={si.id || i} className="hover:bg-muted/50 transition-colors">
                                            <td className={`px-6 py-3 text-xs text-muted-foreground`}>{si.closedAt ? new Date(si.closedAt).toLocaleDateString('pt-BR') : '—'}</td>
                                            <td className={`px-6 py-3 font-medium text-foreground`}>{si.name}</td>
                                            <td className={`px-6 py-3 text-muted-foreground`}>{si.quantity}</td>
                                            <td className={`px-6 py-3 font-bold text-emerald-500`}>{formatCurrency(si.totalPrice)}</td>
                                            <td className={`px-6 py-3 text-muted-foreground`}>{si.technicianName}</td>
                                            <td className={`px-6 py-3 text-muted-foreground`}>{si.clientName}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </>
                );
            })()}

            {/* ===== TAB: ANALYTICS ===== */}
            {activeTab === 'analytics' && (() => {
                const now = new Date();
                const thisMonth = now.getMonth();
                const thisYear = now.getFullYear();
                const monthSales = salesItems.filter(si => { const d = new Date(si.closedAt || ''); return d.getMonth() === thisMonth && d.getFullYear() === thisYear; });
                const monthRevenue = monthSales.reduce((s, i) => s + i.totalPrice, 0);
                const monthQty = monthSales.reduce((s, i) => s + i.quantity, 0);
                const avgMargin = products.length > 0 ? products.reduce((s, p) => s + (p.sellPrice > 0 ? ((p.sellPrice - p.costPrice) / p.sellPrice) * 100 : 0), 0) / products.length : 0;
                const totalStock = products.reduce((s, p) => s + p.stock, 0);
                const totalSalesQty = salesItems.reduce((s, i) => s + i.quantity, 0);
                const turnover = totalStock > 0 ? (totalSalesQty / totalStock).toFixed(1) : '0';

                // Monthly chart (12 months)
                const months = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
                const chartData = months.map((name, idx) => {
                    const ms = salesItems.filter(si => { const d = new Date(si.closedAt || ''); return d.getMonth() === idx && d.getFullYear() === thisYear; });
                    return { name, receita: ms.reduce((s, i) => s + i.totalPrice, 0) };
                });

                // Top 5 products
                const prodMap: Record<string, { name: string; qty: number; revenue: number }> = {};
                salesItems.forEach(si => {
                    if (!prodMap[si.itemId]) prodMap[si.itemId] = { name: si.name, qty: 0, revenue: 0 };
                    prodMap[si.itemId].qty += si.quantity;
                    prodMap[si.itemId].revenue += si.totalPrice;
                });
                const topProducts = Object.values(prodMap).sort((a, b) => b.revenue - a.revenue).slice(0, 5);
                const topColors = ['#00bf62', '#3b82f6', '#f59e0b', '#8b5cf6', '#ef4444'];

                // technician ranking
                const technicianMap: Record<string, { name: string; qty: number; revenue: number }> = {};
                salesItems.forEach(si => {
                    const bn = si.technicianName || 'N/A';
                    if (!technicianMap[bn]) technicianMap[bn] = { name: bn, qty: 0, revenue: 0 };
                    technicianMap[bn].qty += si.quantity;
                    technicianMap[bn].revenue += si.totalPrice;
                });
                const barberRanking = Object.values(technicianMap).sort((a, b) => b.revenue - a.revenue);

                // Category distribution
                const catMap: Record<string, number> = {};
                salesItems.forEach(si => {
                    const prod = products.find(p => p.id === si.itemId);
                    const cat = prod?.category || 'outro';
                    catMap[cat] = (catMap[cat] || 0) + si.totalPrice;
                });
                const catData = Object.entries(catMap).map(([cat, val]) => ({ name: (CATEGORIES.find(c => c.value === cat)?.label || cat), value: val })).sort((a, b) => b.value - a.value);

                // Idle products (no sales in last 30 days)
                const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
                const recentSoldIds = new Set(salesItems.filter(si => (si.closedAt || '') >= thirtyDaysAgo).map(si => si.itemId));
                const idleProducts = products.filter(p => p.active && !recentSoldIds.has(p.id));

                return (
                    <div className="space-y-6">
                        {/* KPI Cards */}
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                            {[
                                { label: 'Faturamento (Mês)', value: formatCurrency(monthRevenue), icon: DollarSign, color: 'text-primary' },
                                { label: 'Itens Vendidos (Mês)', value: monthQty.toString(), icon: ShoppingCart, color: 'text-emerald-500' },
                                { label: 'Giro de Estoque', value: turnover + 'x', icon: RotateCcw, color: 'text-blue-500' },
                                { label: 'Margem Média', value: avgMargin.toFixed(1) + '%', icon: TrendingUp, color: avgMargin >= 30 ? 'text-emerald-500' : 'text-amber-500' },
                            ].map((kpi, i) => {
                                const Icon = kpi.icon; return (
                                    <div key={i} className={`bg-card border border-border rounded-lg p-4 flex items-center gap-3`}>
                                        <div className={`p-2 rounded-lg bg-muted/30 ${kpi.color}`}><Icon size={18} /></div>
                                        <div><p className={`text-xs text-muted-foreground`}>{kpi.label}</p><p className={`font-bold text-foreground text-sm`}>{kpi.value}</p></div>
                                    </div>
                                );
                            })}
                        </div>

                        {/* Charts Grid */}
                        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                            {/* Revenue Chart */}
                            <div className={`bg-card border border-border p-6 rounded-lg shadow-sm`}>
                                <h3 className={`text-sm font-bold text-foreground mb-4 flex items-center gap-2`}><BarChart3 size={16} className="text-primary" /> Faturamento Mensal — {thisYear}</h3>
                                <MeasuredChartFrame height={224}>
                                    {({ width, height }) => (
                                        <AreaChart width={width} height={height} data={chartData}>
                                            <defs><linearGradient id="colorRev" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#00bf62" stopOpacity={0.15} /><stop offset="95%" stopColor="#00bf62" stopOpacity={0} /></linearGradient></defs>
                                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#27272a" opacity={0.3} />
                                            <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                                            <YAxis axisLine={false} tickLine={false} tick={{ fill: '#94a3b8', fontSize: 11 }} tickFormatter={v => `${(v / 1000).toFixed(0)}k`} />
                                            <Tooltip contentStyle={{ backgroundColor: '#18181b', borderRadius: '8px', border: '1px solid #27272a', color: '#fff', fontSize: 12 }} formatter={(v: number) => [formatCurrency(v), 'Receita']} />
                                            <Area type="monotone" dataKey="receita" stroke="#00bf62" strokeWidth={2} fillOpacity={1} fill="url(#colorRev)" />
                                        </AreaChart>
                                    )}
                                </MeasuredChartFrame>
                            </div>

                            {/* Top Products Bar Chart */}
                            <div className={`bg-card border border-border p-6 rounded-lg shadow-sm`}>
                                <h3 className={`text-sm font-bold text-foreground mb-4 flex items-center gap-2`}><Package size={16} className="text-primary" /> Top 5 Produtos (Receita)</h3>
                                {topProducts.length === 0 ? (
                                    <div className={`h-56 flex items-center justify-center text-muted-foreground`}><ShoppingCart size={32} className="opacity-20 mr-2" /> Sem dados de vendas</div>
                                ) : (
                                    <MeasuredChartFrame height={224}>
                                        {({ width, height }) => (
                                            <BarChart width={width} height={height} data={topProducts} layout="vertical">
                                                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#27272a" opacity={0.3} />
                                                <XAxis type="number" axisLine={false} tickLine={false} tick={{ fill: '#94a3b8', fontSize: 11 }} tickFormatter={v => `${(v / 1000).toFixed(0)}k`} />
                                                <YAxis type="category" dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#94a3b8', fontSize: 11 }} width={100} />
                                                <Tooltip contentStyle={{ backgroundColor: '#18181b', borderRadius: '8px', border: '1px solid #27272a', color: '#fff', fontSize: 12 }} formatter={(v: number) => [formatCurrency(v), 'Receita']} />
                                                <Bar dataKey="revenue" radius={[0, 4, 4, 0]}>{topProducts.map((_, i) => <Cell key={i} fill={topColors[i]} />)}</Bar>
                                            </BarChart>
                                        )}
                                    </MeasuredChartFrame>
                                )}
                            </div>
                        </div>

                        {/* Rankings */}
                        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                            {/* Professional Ranking */}
                            <div className={`bg-card border border-border p-6 rounded-lg shadow-sm`}>
                                <h3 className={`text-sm font-bold text-foreground mb-4 flex items-center gap-2`}><Users size={16} className="text-primary" /> Ranking Técnicoes (Vendas de Produto)</h3>
                                {barberRanking.length === 0 ? (
                                    <p className={`text-xs text-muted-foreground text-center py-6`}>Sem dados</p>
                                ) : (
                                    <div className="space-y-3">
                                        {barberRanking.slice(0, 8).map((b, i) => (
                                            <div key={b.name} className="flex items-center gap-3">
                                                <span className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold ${i === 0 ? 'bg-amber-500/20 text-amber-500' : i === 1 ? 'bg-slate-300/20 text-slate-400' : i === 2 ? 'bg-amber-700/20 text-amber-700' : 'bg-muted text-muted-foreground'}`}>{i + 1}</span>
                                                <div className="flex-1">
                                                    <div className="flex justify-between items-baseline">
                                                        <span className={`text-sm font-medium text-foreground`}>{b.name}</span>
                                                        <span className="text-xs font-bold text-primary">{formatCurrency(b.revenue)}</span>
                                                    </div>
                                                    <div className="h-1.5 mt-1 rounded-full overflow-hidden bg-muted">
                                                        <div className="h-full bg-primary rounded-full" style={{ width: `${barberRanking[0].revenue > 0 ? (b.revenue / barberRanking[0].revenue) * 100 : 0}%` }} />
                                                    </div>
                                                </div>
                                                <span className={`text-[10px] text-muted-foreground`}>{b.qty} un</span>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* Category Distribution + Idle Products */}
                            <div className="space-y-6">
                                {/* Categories */}
                                <div className={`bg-card border border-border p-6 rounded-lg shadow-sm`}>
                                    <h3 className={`text-sm font-bold text-foreground mb-4 flex items-center gap-2`}><Layers size={16} className="text-primary" /> Vendas por Categoria</h3>
                                    {catData.length === 0 ? (
                                        <p className={`text-xs text-muted-foreground text-center py-4`}>Sem dados</p>
                                    ) : (
                                        <div className="space-y-2">
                                            {catData.slice(0, 6).map((c, i) => {
                                                const total = catData.reduce((s, v) => s + v.value, 0);
                                                const pct = total > 0 ? (c.value / total * 100) : 0;
                                                return (
                                                    <div key={c.name} className="flex items-center gap-3">
                                                        <span className={`text-xs w-24 truncate text-muted-foreground`}>{c.name}</span>
                                                        <div className="flex-1 h-2 rounded-full overflow-hidden bg-muted">
                                                            <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: topColors[i % topColors.length] }} />
                                                        </div>
                                                        <span className={`text-xs font-bold text-foreground w-16 text-right`}>{formatCurrency(c.value)}</span>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>

                                {/* Idle Products */}
                                <div className={`bg-card border border-border p-6 rounded-lg shadow-sm`}>
                                    <h3 className={`text-sm font-bold text-foreground mb-3 flex items-center gap-2`}><AlertTriangle size={16} className="text-amber-500" /> Produtos Parados ({idleProducts.length})</h3>
                                    <p className={`text-[10px] text-muted-foreground mb-3`}>Sem vendas nos últimos 30 dias</p>
                                    {idleProducts.length === 0 ? (
                                        <p className={`text-xs text-emerald-500 text-center py-2`}>Todos os produtos tiveram vendas recentemente!</p>
                                    ) : (
                                        <div className="space-y-2 max-h-48 overflow-y-auto custom-scrollbar">
                                            {idleProducts.slice(0, 10).map(p => (
                                                <div key={p.id} className="flex items-center justify-between py-1.5 px-2 rounded hover:bg-muted/50">
                                                    <span className={`text-xs text-foreground truncate flex-1`}>{p.name}</span>
                                                    <span className={`text-[10px] text-muted-foreground ml-2`}>Estoque: {p.stock}</span>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                );
            })()}

            {/* ===== TAB: HISTORY ===== */}
            {activeTab === 'history' && (
                <div className="bg-card border border-border rounded-lg overflow-hidden">
                    <table className="w-full text-left text-sm">
                        <thead className="bg-muted/50 text-foreground uppercase font-medium text-xs">
                            <tr>
                                <th className="px-6 py-4">Data</th>
                                <th className="px-6 py-4">Produto</th>
                                <th className="px-6 py-4">Tipo</th>
                                <th className="px-6 py-4">Qtd</th>
                                <th className="px-6 py-4">Anterior</th>
                                <th className="px-6 py-4">Novo</th>
                                <th className="px-6 py-4">Motivo</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                            {movements.length === 0 ? (
                                <tr><td colSpan={7} className={`px-6 py-12 text-center text-muted-foreground`}>
                                    <History size={32} className="mx-auto mb-2 opacity-30" />
                                    Nenhuma movimentação registrada.
                                </td></tr>
                            ) : movements.map(m => {
                                const mt = MOVEMENT_TYPES[m.type] || MOVEMENT_TYPES.ajuste;
                                const MIcon = mt.icon;
                                const product = products.find(p => p.id === m.productId);
                                return (
                                    <tr key={m.id} className="hover:bg-muted/50 transition-colors">
                                        <td className={`px-6 py-3 text-xs text-muted-foreground`}>{new Date(m.createdAt || '').toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })}</td>
                                        <td className={`px-6 py-3 font-medium text-foreground`}>{product?.name || m.productId.slice(0, 8)}</td>
                                        <td className="px-6 py-3"><span className={`flex items-center gap-1 text-xs font-medium ${mt.color}`}><MIcon size={14} />{mt.label}</span></td>
                                        <td className={`px-6 py-3 font-bold ${m.quantity > 0 ? 'text-emerald-500' : 'text-red-500'}`}>{m.quantity > 0 ? '+' : ''}{m.quantity}</td>
                                        <td className={`px-6 py-3 text-muted-foreground`}>{m.previousStock}</td>
                                        <td className={`px-6 py-3 font-medium text-foreground`}>{m.newStock}</td>
                                        <td className={`px-6 py-3 text-xs text-muted-foreground`}>{m.reason || '—'}</td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}

            {/* ===== TAB: SUPPLIERS ===== */}
            {activeTab === 'suppliers' && (
                <>
                    <div className="flex justify-end mb-4">
                        <button onClick={() => openSupplierModal()}
                            className="px-4 h-10 bg-primary hover:bg-primary/90 text-white font-semibold rounded-full text-sm flex items-center gap-2">
                            <Plus size={18} /> Novo Fornecedor
                        </button>
                    </div>
                    {suppliers.length === 0 ? (
                        <div className={`p-8 text-center text-muted-foreground`}>
                            <Truck size={48} className="mx-auto mb-3 opacity-20" />
                            <p>Nenhum fornecedor cadastrado.</p>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {suppliers.map(s => {
                                const linkedProducts = products.filter(p => p.supplierId === s.id).length;
                                return (
                                    <div key={s.id} className={`bg-card border border-border rounded-lg p-5 shadow-sm animate-in fade-in duration-300`}>
                                        <div className="flex items-start justify-between mb-3">
                                            <div className="flex items-center gap-3">
                                                <div className="w-10 h-10 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center font-bold text-sm text-primary">
                                                    {s.name[0]?.toUpperCase()}
                                                </div>
                                                <div>
                                                    <h3 className={`font-bold text-foreground`}>{s.name}</h3>
                                                    {s.contactName && <p className={`text-xs text-muted-foreground flex items-center gap-1`}><User size={10} />{s.contactName}</p>}
                                                </div>
                                            </div>
                                            <div className="flex gap-1">
                                                <button onClick={() => openSupplierModal(s)} className="p-2 rounded-lg text-muted-foreground hover:text-primary hover:bg-muted transition-colors">
                                                    <Pencil size={14} />
                                                </button>
                                                <button onClick={() => handleDeleteSupplier(s.id)} className="p-2 rounded-lg text-muted-foreground hover:text-red-500 hover:bg-red-500/10 transition-colors">
                                                    <Trash2 size={14} />
                                                </button>
                                            </div>
                                        </div>
                                        <div className="space-y-1.5">
                                            {s.phone && <p className={`text-xs text-muted-foreground flex items-center gap-2`}><Phone size={12} />{s.phone}</p>}
                                            {s.email && <p className={`text-xs text-muted-foreground flex items-center gap-2`}><Mail size={12} />{s.email}</p>}
                                            {s.cnpj && <p className={`text-xs text-muted-foreground flex items-center gap-2`}><Building size={12} />{s.cnpj}</p>}
                                            {s.website && <p className="text-xs text-primary flex items-center gap-2"><Globe size={12} />{s.website}</p>}
                                            {s.address && <p className={`text-xs text-muted-foreground flex items-center gap-2`}><MapPin size={12} />{s.address}</p>}
                                        </div>
                                        <div className="mt-3 pt-3 border-t border-border">
                                            <span className={`text-xs text-muted-foreground flex items-center gap-1`}>
                                                <Package size={10} /> {linkedProducts} produto{linkedProducts !== 1 ? 's' : ''} vinculado{linkedProducts !== 1 ? 's' : ''}
                                            </span>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </>
            )}
        </div>
    );
};
