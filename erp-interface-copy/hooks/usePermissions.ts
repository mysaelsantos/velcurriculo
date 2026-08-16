import { useMemo, useCallback } from 'react';
import { TeamMember, RolePermission, MemberPermissionOverride, PermissionMatrix } from '../types';
import { useAppData } from '../context/AppDataContext';
import {
    createDefaultPermissionMatrix,
    getPermissionModuleByPath,
    hasPermission,
    mergePermissionMatrix,
    normalizePermissionMatrix,
    normalizePermissionRole,
    type PermissionActionKey,
    type PermissionRole,
} from '../lib/permissions/catalog';

// ===== TYPES =====
export type PermissionAction = 'view' | 'create' | 'edit' | 'delete' | 'manage_users' | 'view_financial';
export type ComponentResource = 'payroll' | 'finance' | 'settings' | 'team' | 'projects';

// Data scoping modes (configurable via Settings > Permissions)
export type DataScopingMode = 'own_only' | 'view_all_edit_own';

type ActionLevel = 'full' | 'read' | 'own';

const OWN_SCOPED_MODULES: Partial<Record<PermissionRole, string[]>> = {
    SALES: ['clients', 'reviews', 'timeBank', 'vacations', 'commissions'],
    SUPPORT: ['reviews', 'timeBank', 'vacations'],
    BARBER: ['commissions'],
    ATTENDANT: ['commissions'],
};

// ===== OLD RESOURCE-BASED PERMISSIONS (backward compat) =====
const RESOURCE_PERMISSIONS: Record<string, Partial<Record<ComponentResource, PermissionAction[]>>> = {
    ADMIN: {
        payroll: ['view', 'create', 'edit', 'delete'],
        finance: ['view', 'create', 'edit', 'delete'],
        settings: ['view', 'edit'],
        team: ['view', 'create', 'edit', 'delete', 'manage_users'],
        projects: ['view', 'create', 'edit', 'delete'],
    },
    MANAGER: {
        payroll: ['view'],
        finance: ['view'],
        settings: ['view', 'edit'],
        team: ['view', 'create', 'edit'],
        projects: ['view', 'create', 'edit'],
    },
    SUPPORT: {
        payroll: [],
        finance: [],
        settings: [],
        team: ['view'],
        projects: ['view', 'create', 'edit'],
    },
    SALES: {
        payroll: [],
        finance: [],
        settings: [],
        team: ['view'],
        projects: ['view', 'create', 'edit'],
    },
    BARBER: {
        payroll: [],
        finance: [],
        settings: [],
        team: ['view'],
        projects: [],
    },
    ATTENDANT: {
        payroll: [],
        finance: [],
        settings: [],
        team: ['view'],
        projects: [],
    }
};

const DEFAULT_RESOURCE_PERMISSIONS: Partial<Record<ComponentResource, PermissionAction[]>> = {
    payroll: [],
    finance: [],
    settings: [],
    team: ['view'],
    projects: ['view']
};

function findRolePermissions(
    contextPermissions: RolePermission[] | undefined,
    roleKey: PermissionRole
): PermissionMatrix | undefined {
    return contextPermissions?.find(item => normalizePermissionRole(item.role) === roleKey)?.permissions;
}

function canPerformInMatrix(matrix: PermissionMatrix, path: string, action: PermissionActionKey): boolean {
    const module = getPermissionModuleByPath(path);
    if (!module || !module.actions.includes(action)) return false;
    return hasPermission(matrix, module.key, action);
}

// ===== MAIN HOOK =====
export function usePermissions(
    user: TeamMember | null,
    contextPermissions?: RolePermission[],
    dataScopingMode?: DataScopingMode,
    memberOverrides?: MemberPermissionOverride[]
) {
    const appData = useAppData();
    const { settings, memberPermissionOverrides: contextMemberOverrides } = appData;
    const effectiveMemberOverrides = memberOverrides || contextMemberOverrides || [];
    const effectiveScopingMode = dataScopingMode || settings?.company?.dataScoping || 'own_only';

    const roleKey = useMemo(() => normalizePermissionRole(user?.role), [user?.role]);
    const scopingMode = effectiveScopingMode;
    const userOverride = useMemo(() =>
        user ? effectiveMemberOverrides.find(item => item.userId === user.id) : undefined,
        [effectiveMemberOverrides, user]
    );

    const effectiveMatrix = useMemo(() => {
        let matrix = createDefaultPermissionMatrix(roleKey);
        const rolePermissions = findRolePermissions(contextPermissions, roleKey);
        if (rolePermissions) {
            matrix = normalizePermissionMatrix(roleKey, rolePermissions);
        }
        if (roleKey !== 'ADMIN' && userOverride?.permissions) {
            matrix = mergePermissionMatrix(matrix, userOverride.permissions);
        }
        return matrix;
    }, [contextPermissions, roleKey, userOverride]);

    const canAccess = useCallback((path: string): boolean => {
        if (!user) return false;
        if (roleKey === 'ADMIN') return true;
        return canPerformInMatrix(effectiveMatrix, path, 'view');
    }, [effectiveMatrix, roleKey, user]);

    const canPerform = useCallback((path: string, action: PermissionActionKey): boolean => {
        if (!user) return false;
        if (roleKey === 'ADMIN') return true;
        if (action !== 'view' && !canAccess(path)) return false;
        return canPerformInMatrix(effectiveMatrix, path, action);
    }, [canAccess, effectiveMatrix, roleKey, user]);

    const getActionLevel = useCallback((path: string): ActionLevel => {
        if (roleKey === 'ADMIN') return 'full';
        if (!canAccess(path)) return 'read';
        const module = getPermissionModuleByPath(path);
        if (module && OWN_SCOPED_MODULES[roleKey]?.includes(module.key)) return 'own';
        const canMutate = canPerform(path, 'create') || canPerform(path, 'edit') || canPerform(path, 'delete');
        return canMutate ? 'full' : 'read';
    }, [canAccess, canPerform, roleKey]);

    const canCreate = useCallback((path: string): boolean => canPerform(path, 'create'), [canPerform]);
    const canEdit = useCallback((path: string): boolean => canPerform(path, 'edit'), [canPerform]);
    const canDelete = useCallback((path: string): boolean => canPerform(path, 'delete'), [canPerform]);
    const canExport = useCallback((path: string): boolean => canPerform(path, 'export'), [canPerform]);

    const isReadOnly = useCallback((path: string): boolean => {
        return canAccess(path) && getActionLevel(path) === 'read';
    }, [canAccess, getActionLevel]);

    const isOwnOnly = useCallback((path: string): boolean => {
        return canAccess(path) && getActionLevel(path) === 'own';
    }, [canAccess, getActionLevel]);

    const isOwner = useCallback((ownerId?: string): boolean => {
        if (!user || !ownerId) return false;
        return user.id === ownerId;
    }, [user]);

    const canViewAllData = useCallback((path: string): boolean => {
        if (roleKey === 'ADMIN' || roleKey === 'MANAGER') return true;
        if (!canAccess(path)) return false;
        const level = getActionLevel(path);
        if (level === 'full' || level === 'read') return true;
        return scopingMode === 'view_all_edit_own';
    }, [canAccess, getActionLevel, roleKey, scopingMode]);

    const isAdmin = roleKey === 'ADMIN';
    const isManager = roleKey === 'MANAGER';
    const isSales = roleKey === 'SALES';
    const isSupport = roleKey === 'SUPPORT';
    const isTechnician = roleKey === 'BARBER';
    const isAttendant = roleKey === 'ATTENDANT';
    const isAdminOrManager = isAdmin || isManager;

    const resourcePerms = useMemo(() => {
        return RESOURCE_PERMISSIONS[roleKey] || DEFAULT_RESOURCE_PERMISSIONS;
    }, [roleKey]);

    const can = useCallback((action: PermissionAction, resource: ComponentResource): boolean => {
        const perms = resourcePerms[resource];
        return perms?.includes(action) || false;
    }, [resourcePerms]);

    const isRole = useCallback((role: string) => {
        return roleKey === normalizePermissionRole(role);
    }, [roleKey]);

    return {
        canAccess,
        canPerform,
        canCreate,
        canEdit,
        canDelete,
        canExport,
        isReadOnly,
        isOwnOnly,
        isOwner,
        canViewAllData,

        isAdmin,
        isManager,
        isSales,
        isSupport,
        isTechnician,
        isAttendant,
        isAdminOrManager,
        getActionLevel,
        effectiveScopingMode,
        effectiveMatrix,

        can,
        isRole,
        role: user?.role,
    };
}
