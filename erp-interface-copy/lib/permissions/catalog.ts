import { PermissionMatrix } from '../../types';

export type PermissionRole = 'ADMIN' | 'MANAGER' | 'SALES' | 'SUPPORT' | 'BARBER' | 'ATTENDANT';

export type PermissionActionKey =
  | 'view'
  | 'create'
  | 'edit'
  | 'delete'
  | 'export'
  | 'manage'
  | 'viewFinancial'
  | 'applyDiscount'
  | 'closeComanda'
  | 'issueInvoice'
  | 'cancelInvoice'
  | 'publishSchedule'
  | 'approveRequest'
  | 'manageUsers'
  | 'managePermissions'
  | 'manageBranding'
  | 'manageUnits'
  | 'manageIntegrations';

export interface PermissionActionDefinition {
  key: PermissionActionKey;
  label: string;
  description: string;
  critical?: boolean;
}

export interface PermissionModuleDefinition {
  key: string;
  path: string;
  label: string;
  section: 'Principal' | 'Comercial' | 'Financeiro' | 'Equipe' | 'Sistema';
  actions: PermissionActionKey[];
}

export const PERMISSION_ROLES: PermissionRole[] = ['ADMIN', 'MANAGER', 'SALES', 'SUPPORT', 'BARBER', 'ATTENDANT'];

export const ROLE_LABELS: Record<PermissionRole, string> = {
  ADMIN: 'Admin',
  MANAGER: 'Manager',
  SALES: 'Sales Executive',
  SUPPORT: 'Support',
  BARBER: 'Técnico',
  ATTENDANT: 'Attendant',
};

export const PERMISSION_ACTIONS: Record<PermissionActionKey, PermissionActionDefinition> = {
  view: { key: 'view', label: 'Ver', description: 'Acessar a tela e consultar registros.' },
  create: { key: 'create', label: 'Criar', description: 'Adicionar novos registros.' },
  edit: { key: 'edit', label: 'Editar', description: 'Alterar registros existentes.' },
  delete: { key: 'delete', label: 'Excluir', description: 'Remover registros.', critical: true },
  export: { key: 'export', label: 'Exportar', description: 'Baixar ou exportar dados.' },
  manage: { key: 'manage', label: 'Gerenciar', description: 'Executar configurações avançadas.', critical: true },
  viewFinancial: { key: 'viewFinancial', label: 'Valores', description: 'Ver valores financeiros sensíveis.', critical: true },
  applyDiscount: { key: 'applyDiscount', label: 'Desconto', description: 'Aplicar descontos na comanda.' },
  closeComanda: { key: 'closeComanda', label: 'Fechar', description: 'Finalizar comandas.' },
  issueInvoice: { key: 'issueInvoice', label: 'Emitir NF', description: 'Emitir notas fiscais.', critical: true },
  cancelInvoice: { key: 'cancelInvoice', label: 'Cancelar NF', description: 'Cancelar notas fiscais.', critical: true },
  publishSchedule: { key: 'publishSchedule', label: 'Publicar', description: 'Publicar escalas e horários.' },
  approveRequest: { key: 'approveRequest', label: 'Aprovar', description: 'Aprovar solicitações internas.' },
  manageUsers: { key: 'manageUsers', label: 'Usuários', description: 'Gerenciar membros e cargos.', critical: true },
  managePermissions: { key: 'managePermissions', label: 'Permissões', description: 'Alterar matriz de permissões.', critical: true },
  manageBranding: { key: 'manageBranding', label: 'Marca', description: 'Alterar identidade visual dos apps.' },
  manageUnits: { key: 'manageUnits', label: 'Unidades', description: 'Gerenciar unidades e vínculos.', critical: true },
  manageIntegrations: { key: 'manageIntegrations', label: 'Integrações', description: 'Alterar integrações e credenciais.', critical: true },
};

export const PERMISSION_MODULES: PermissionModuleDefinition[] = [
  { key: 'dashboard', path: '/', label: 'Dashboard', section: 'Principal', actions: ['view', 'export'] },
  { key: 'agenda', path: '/agenda', label: 'Agenda', section: 'Principal', actions: ['view', 'create', 'edit', 'delete', 'publishSchedule'] },
  { key: 'tasks', path: '/tasks', label: 'Tarefas', section: 'Principal', actions: ['view', 'create', 'edit', 'delete'] },
  { key: 'comanda', path: '/comanda', label: 'Comanda', section: 'Principal', actions: ['view', 'create', 'edit', 'delete', 'applyDiscount', 'closeComanda'] },
  { key: 'clients', path: '/clients', label: 'Clientes', section: 'Comercial', actions: ['view', 'create', 'edit', 'delete', 'export'] },
  { key: 'services', path: '/services', label: 'Serviços', section: 'Comercial', actions: ['view', 'create', 'edit', 'delete'] },
  { key: 'products', path: '/products', label: 'Produtos', section: 'Comercial', actions: ['view', 'create', 'edit', 'delete', 'export'] },
  { key: 'projects', path: '/projetos', label: 'Projetos', section: 'Comercial', actions: ['view', 'create', 'edit', 'delete', 'manage'] },
  { key: 'notificacoes', path: '/notificacoes', label: 'Notificações', section: 'Comercial', actions: ['view', 'create', 'edit', 'delete', 'manage'] },
  { key: 'finance', path: '/finance', label: 'Financeiro', section: 'Financeiro', actions: ['view', 'create', 'edit', 'delete', 'export', 'viewFinancial'] },
  { key: 'bankAccounts', path: '/contas-bancarias', label: 'Contas Bancárias', section: 'Financeiro', actions: ['view', 'create', 'edit', 'delete', 'viewFinancial'] },
  { key: 'accountsPayable', path: '/contas-pagar', label: 'Contas a Pagar', section: 'Financeiro', actions: ['view', 'create', 'edit', 'delete', 'approveRequest', 'viewFinancial'] },
  { key: 'currentAssets', path: '/ativos-circulantes', label: 'Ativos Circulantes', section: 'Financeiro', actions: ['view', 'create', 'edit', 'delete', 'export', 'viewFinancial'] },
  { key: 'currentLiabilities', path: '/passivo-circulante', label: 'Passivo Circulante', section: 'Financeiro', actions: ['view', 'create', 'edit', 'delete', 'export', 'viewFinancial'] },
  { key: 'invoices', path: '/nota-fiscal', label: 'Nota Fiscal', section: 'Financeiro', actions: ['view', 'create', 'edit', 'export', 'issueInvoice', 'cancelInvoice'] },
  { key: 'workSchedules', path: '/expedientes', label: 'Expedientes', section: 'Equipe', actions: ['view', 'create', 'edit', 'delete', 'publishSchedule', 'approveRequest'] },
  { key: 'team', path: '/team', label: 'Membros', section: 'Equipe', actions: ['view', 'create', 'edit', 'delete', 'manageUsers'] },
  { key: 'reviews', path: '/avaliacoes', label: 'Avaliações', section: 'Equipe', actions: ['view', 'create', 'edit', 'delete'] },
  { key: 'timeBank', path: '/banco-horas', label: 'Banco de Horas', section: 'Equipe', actions: ['view', 'create', 'edit', 'delete', 'approveRequest'] },
  { key: 'vacations', path: '/ferias', label: 'Férias', section: 'Equipe', actions: ['view', 'create', 'edit', 'delete', 'approveRequest'] },
  { key: 'payroll', path: '/folha-pagamento', label: 'Folha de Pagamento', section: 'Equipe', actions: ['view', 'create', 'edit', 'delete', 'export', 'viewFinancial'] },
  { key: 'commissions', path: '/comissoes', label: 'Comissões', section: 'Equipe', actions: ['view', 'create', 'edit', 'delete', 'approveRequest', 'viewFinancial'] },
  { key: 'reports', path: '/relatorios', label: 'Relatórios', section: 'Sistema', actions: ['view', 'export', 'viewFinancial'] },
  { key: 'units', path: '/unidades', label: 'Unidades', section: 'Sistema', actions: ['view', 'create', 'edit', 'delete', 'manageUnits'] },
  { key: 'clientApp', path: '/personalizar', label: 'App do Cliente', section: 'Sistema', actions: ['view', 'edit', 'manageBranding'] },
  { key: 'instagramFeed', path: '/integracoes/instagram-feed', label: 'Instagram Feed', section: 'Sistema', actions: ['view', 'edit', 'manageIntegrations'] },
  { key: 'barberApp', path: '/app-profissional', label: 'App do Profissional', section: 'Sistema', actions: ['view', 'edit', 'manageBranding'] },
  { key: 'settings', path: '/settings', label: 'Configurações', section: 'Sistema', actions: ['view', 'edit', 'managePermissions', 'manageIntegrations'] },
  { key: 'fiscalSettings', path: '/configuracao-fiscal', label: 'Configuração Fiscal', section: 'Sistema', actions: ['view', 'edit', 'manageIntegrations'] },
];

const ROUTE_TO_MODULE = new Map(PERMISSION_MODULES.map(module => [module.path, module]));

const ROLE_ALLOWED_MODULES: Record<PermissionRole, string[] | '*'> = {
  ADMIN: '*',
  MANAGER: '*',
  SALES: ['dashboard', 'agenda', 'tasks', 'clients', 'services', 'products', 'projects', 'notificacoes', 'team', 'reviews', 'timeBank', 'vacations', 'commissions'],
  SUPPORT: ['dashboard', 'agenda', 'tasks', 'clients', 'services', 'notificacoes', 'team', 'reviews', 'timeBank', 'vacations'],
  BARBER: ['dashboard', 'agenda', 'commissions'],
  ATTENDANT: ['dashboard', 'agenda', 'tasks', 'clients', 'services', 'comanda', 'products', 'projects', 'commissions'],
};

const READ_ONLY_BY_ROLE: Partial<Record<PermissionRole, string[]>> = {
  MANAGER: ['bankAccounts', 'accountsPayable', 'currentAssets', 'currentLiabilities', 'reports', 'payroll', 'commissions'],
  SALES: ['services', 'team'],
  SUPPORT: ['clients', 'services', 'team', 'notificacoes'],
  BARBER: ['commissions'],
  ATTENDANT: ['clients', 'services', 'products', 'commissions'],
};

const OWN_ONLY_BY_ROLE: Partial<Record<PermissionRole, string[]>> = {
  SALES: ['reviews', 'timeBank', 'vacations', 'commissions'],
  SUPPORT: ['reviews', 'timeBank', 'vacations'],
};

const MANAGER_DENIED_ACTIONS: Partial<Record<string, PermissionActionKey[]>> = {
  settings: ['managePermissions'],
};

export function normalizePermissionRole(role?: string): PermissionRole {
  const value = (role || '').toUpperCase();
  if (value === 'ADMIN') return 'ADMIN';
  if (value === 'MANAGER') return 'MANAGER';
  if (value === 'SALES' || value === 'SALES EXECUTIVE') return 'SALES';
  if (value === 'BARBER') return 'BARBER';
  if (value === 'ATTENDANT') return 'ATTENDANT';
  return 'SUPPORT';
}

export function getPermissionModuleByPath(path: string): PermissionModuleDefinition | undefined {
  return ROUTE_TO_MODULE.get(path);
}

export function getPermissionModuleByKey(key: string): PermissionModuleDefinition | undefined {
  return PERMISSION_MODULES.find(module => module.key === key);
}

export function createDefaultPermissionMatrix(roleInput: string): PermissionMatrix {
  const role = normalizePermissionRole(roleInput);
  const allowedModules = ROLE_ALLOWED_MODULES[role];

  return PERMISSION_MODULES.reduce<PermissionMatrix>((matrix, module) => {
    const allowed = allowedModules === '*' || allowedModules.includes(module.key);
    const readOnly = READ_ONLY_BY_ROLE[role]?.includes(module.key) || false;
    const ownOnly = OWN_ONLY_BY_ROLE[role]?.includes(module.key) || false;
    const deniedActions = role === 'MANAGER' ? MANAGER_DENIED_ACTIONS[module.key] || [] : [];

    matrix[module.key] = Object.fromEntries(module.actions.map(action => {
      if (!allowed) return [action, false];
      if (deniedActions.includes(action)) return [action, false];
      if (action === 'view') return [action, true];
      if (readOnly || ownOnly) return [action, false];
      return [action, true];
    }));

    return matrix;
  }, {});
}

export function createDefaultPermissionsByRole(): Record<PermissionRole, PermissionMatrix> {
  return Object.fromEntries(
    PERMISSION_ROLES.map(role => [role, createDefaultPermissionMatrix(role)])
  ) as Record<PermissionRole, PermissionMatrix>;
}

export function getStoredPermissionValue(
  matrix: PermissionMatrix | undefined,
  moduleKey: string,
  action: PermissionActionKey
): boolean | undefined {
  if (!matrix) return undefined;
  if (matrix.all === true) return true;

  const moduleValue = matrix[moduleKey];
  if (typeof moduleValue === 'boolean') return action === 'view' ? moduleValue : undefined;
  if (moduleValue && typeof moduleValue === 'object' && !Array.isArray(moduleValue)) {
    const actionValue = (moduleValue as Record<string, boolean | undefined>)[action];
    if (typeof actionValue === 'boolean') return actionValue;
  }

  const module = getPermissionModuleByKey(moduleKey);
  if (module) {
    const routeValue = matrix[module.path];
    if (typeof routeValue === 'boolean') return action === 'view' ? routeValue : undefined;

    const pages = matrix.pages;
    if (pages && typeof pages === 'object' && !Array.isArray(pages)) {
      const pageValue = (pages as Record<string, boolean | undefined>)[module.path];
      if (typeof pageValue === 'boolean') return action === 'view' ? pageValue : undefined;
    }
  }

  return undefined;
}

export function normalizePermissionMatrix(roleInput: string, raw?: PermissionMatrix): PermissionMatrix {
  const normalized = createDefaultPermissionMatrix(roleInput);
  if (!raw) return normalized;

  for (const module of PERMISSION_MODULES) {
    const routeValue = raw[module.path];
    const pageValue = raw.pages && typeof raw.pages === 'object' && !Array.isArray(raw.pages)
      ? (raw.pages as Record<string, boolean | undefined>)[module.path]
      : undefined;
    const legacyValue = typeof routeValue === 'boolean' ? routeValue : pageValue;

    if (typeof legacyValue === 'boolean') {
      normalized[module.key] = {
        ...(normalized[module.key] as Record<string, boolean>),
        view: legacyValue,
      };
      if (!legacyValue) {
        normalized[module.key] = Object.fromEntries(module.actions.map(action => [action, false]));
      }
    }

    const storedModule = raw[module.key];
    if (storedModule && typeof storedModule === 'object' && !Array.isArray(storedModule)) {
      normalized[module.key] = {
        ...(normalized[module.key] as Record<string, boolean>),
        ...(storedModule as Record<string, boolean>),
      };
    }
  }

  return normalized;
}

export function mergePermissionMatrix(base: PermissionMatrix, override?: PermissionMatrix): PermissionMatrix {
  if (!override) return base;

  const merged = PERMISSION_MODULES.reduce<PermissionMatrix>((matrix, module) => {
    const current = base[module.key];
    matrix[module.key] = {
      ...((current && typeof current === 'object' && !Array.isArray(current)) ? current : {}),
    };

    const legacyRouteValue = override[module.path];
    const legacyPageValue = override.pages && typeof override.pages === 'object' && !Array.isArray(override.pages)
      ? (override.pages as Record<string, boolean | undefined>)[module.path]
      : undefined;
    const viewOverride = typeof legacyRouteValue === 'boolean' ? legacyRouteValue : legacyPageValue;

    if (typeof viewOverride === 'boolean') {
      (matrix[module.key] as Record<string, boolean>).view = viewOverride;
      if (!viewOverride) {
        matrix[module.key] = Object.fromEntries(module.actions.map(action => [action, false]));
      }
    }

    const actionOverrides = override[module.key];
    if (actionOverrides && typeof actionOverrides === 'object' && !Array.isArray(actionOverrides)) {
      matrix[module.key] = {
        ...(matrix[module.key] as Record<string, boolean>),
        ...(actionOverrides as Record<string, boolean>),
      };
    }

    return matrix;
  }, {});

  if (override.all === true) {
    return PERMISSION_MODULES.reduce<PermissionMatrix>((matrix, module) => {
      matrix[module.key] = Object.fromEntries(module.actions.map(action => [action, true]));
      return matrix;
    }, {});
  }

  return merged;
}

export function hasPermission(matrix: PermissionMatrix | undefined, moduleKey: string, action: PermissionActionKey): boolean {
  return getStoredPermissionValue(matrix, moduleKey, action) === true;
}
