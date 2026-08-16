import { supabase } from '../lib/supabase';
import { deleteMember as deleteMemberCompletely } from '../lib/dataService';
import { TeamMember } from '../types';

const TABLE = 'team_members';
const USERS_TABLE = 'users';

const mapDbRoleToTeamRole = (role?: string): TeamMember['role'] => (
    role === 'ADMIN' ? 'Admin' :
        role === 'MANAGER' ? 'Manager' :
            role === 'SALES' ? 'Sales Executive' :
                role === 'BARBER' || role === 'TECHNICIAN' || role === 'technician' ? 'Technician' :
                    role === 'ATTENDANT' ? 'Attendant' : 'Support'
);

const normalizeMemberStatus = (status?: string): TeamMember['status'] => (
    status === 'Inactive' ? 'Inactive' : 'Active'
);

export const teamService = {
    async getAll(): Promise<TeamMember[]> {
        const { data, error } = await supabase
            .from(USERS_TABLE)
            .select(`
        *,
        team_members (*)
      `)
            .order('createdAt', { ascending: false });

        if (error) throw error;

        // Transform to match frontend TeamMember interface
        return (data || []).map(user => ({
            id: user.id,
            name: user.name,
            email: user.email,
            role: mapDbRoleToTeamRole(user.role),
            status: normalizeMemberStatus(user.status),
            phone: user.phone,
            avatar: user.avatar,
            image: user.avatar,
            joinDate: user.team_members?.joinDate || user.createdAt,
            commissionRate: user.team_members?.commissionRate || 0.20,
            baseSalary: user.team_members?.baseSalary || 0,
        })) as TeamMember[];
    },

    async getById(id: string): Promise<TeamMember | null> {
        const { data, error } = await supabase
            .from(USERS_TABLE)
            .select(`
        *,
        team_members (*)
            `)
            .eq('id', id)
            .maybeSingle();

        if (error) throw error;
        if (!data) return null;

        return {
            id: data.id,
            name: data.name,
            email: data.email,
            role: mapDbRoleToTeamRole(data.role),
            status: normalizeMemberStatus(data.status),
            phone: data.phone,
            avatar: data.avatar,
            image: data.avatar,
            joinDate: data.team_members?.joinDate || data.createdAt,
            commissionRate: data.team_members?.commissionRate || 0.20,
            baseSalary: data.team_members?.baseSalary || 0,
        } as TeamMember;
    },

    async create(member: Omit<TeamMember, 'id'>): Promise<TeamMember> {
        // Create user first
        const roleMap: Record<string, string> = {
            'Admin': 'ADMIN',
            'Manager': 'MANAGER',
            'Sales Executive': 'SALES',
            'Support': 'SUPPORT',
            'Technician': 'BARBER',
            'Attendant': 'ATTENDANT'
        };

        const { data: user, error: userError } = await supabase
            .from(USERS_TABLE)
            .insert({
                id: crypto.randomUUID(),
                name: member.name,
                email: member.email,
                role: roleMap[member.role] || 'SUPPORT',
                status: member.status || 'Active',
                phone: member.phone,
                avatar: member.avatar || member.image,
            })
            .select()
            .single();

        if (userError) throw userError;

        // Create team_member record
        const { error: tmError } = await supabase
            .from(TABLE)
            .insert({
                id: crypto.randomUUID(),
                userId: user.id,
                baseSalary: member.baseSalary || 0,
                commissionRate: member.commissionRate || 0.20,
                joinDate: member.joinDate || new Date().toISOString(),
            });

        if (tmError) throw tmError;

        return {
            ...member,
            id: user.id,
        } as TeamMember;
    },

    async update(id: string, updates: Partial<TeamMember>): Promise<TeamMember> {
        const roleMap: Record<string, string> = {
            'Admin': 'ADMIN',
            'Manager': 'MANAGER',
            'Sales Executive': 'SALES',
            'Support': 'SUPPORT',
            'Technician': 'BARBER',
            'Attendant': 'ATTENDANT'
        };

        // Update user
        const { error: userError } = await supabase
            .from(USERS_TABLE)
            .update({
                name: updates.name,
                email: updates.email,
                role: updates.role ? roleMap[updates.role] : undefined,
                status: updates.status,
                phone: updates.phone,
                avatar: updates.avatar || updates.image,
            })
            .eq('id', id);

        if (userError) throw userError;

        // Update team_member if needed
        if (updates.baseSalary !== undefined || updates.commissionRate !== undefined) {
            await supabase
                .from(TABLE)
                .update({
                    baseSalary: updates.baseSalary,
                    commissionRate: updates.commissionRate,
                })
                .eq('userId', id);
        }

        return { id, ...updates } as TeamMember;
    },

    async delete(id: string): Promise<void> {
        const result = await deleteMemberCompletely(id);
        if (!result.success) {
            throw new Error(result.error || 'Não foi possível excluir o membro.');
        }
    }
};
