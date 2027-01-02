import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Shield,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X,
} from 'lucide-react';
import { adminFetch } from '../../lib/clientStore';
import {
  ADMIN_ROLE_PRESETS,
  ADMIN_ROLES,
  ALL_ADMIN_PERMISSIONS,
  PERMISSION_GROUPS,
  resolveEffectivePermissions,
  type AdminPermission,
  type AdminRole,
} from '../../shared/permissions';
import type { AdminSessionUser, AdminStaffMember } from '../../shared/types';
import {
  ConfirmModal,
  EmptyState,
  extractErrorMessage,
  formatDateTime,
  parseJsonSafe,
  type NotifyFn,
} from './AdminShared';

interface AdminStaffTabProps {
  currentAdmin: AdminSessionUser;
  refreshTick: number;
  onNotify: NotifyFn;
}

function generateStrongPassword(length = 14): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*?';
  const all = upper + lower + digits + symbols;
  const pick = (pool: string) => {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return pool[arr[0] % pool.length];
  };
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  for (let i = chars.length; i < length; i++) {
    chars.push(pick(all));
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    const j = arr[0] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

export function AdminStaffTab({ currentAdmin, refreshTick, onNotify }: AdminStaffTabProps) {
  const [staff, setStaff] = useState<AdminStaffMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [roleFilter, setRoleFilter] = useState<'all' | AdminRole>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended'>('all');

  // Add / Edit modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<AdminStaffMember | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [roleInput, setRoleInput] = useState<AdminRole>('call_agent');
  const [passwordInput, setPasswordInput] = useState('');
  const [isActiveInput, setIsActiveInput] = useState(true);
  const [useCustomInput, setUseCustomInput] = useState(false);
  const [customPermsInput, setCustomPermsInput] = useState<AdminPermission[]>([]);
  const [saving, setSaving] = useState(false);
  const [copiedPass, setCopiedPass] = useState(false);

  // Reset password modal
  const [resetTarget, setResetTarget] = useState<AdminStaffMember | null>(null);
  const [resetPasswordInput, setResetPasswordInput] = useState('');
  const [resetting, setResetting] = useState(false);
  const [copiedResetPass, setCopiedResetPass] = useState(false);

  // Delete confirm modal
  const [deleteTarget, setDeleteTarget] = useState<AdminStaffMember | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const isCurrentOwner = currentAdmin.role === 'owner';

  const loadStaff = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminFetch('/api/v1/admin/staff');
      const json = await parseJsonSafe<{ items?: AdminStaffMember[] }>(res);
      if (!res.ok) {
        onNotify(extractErrorMessage(json, 'Failed to load staff accounts.'), 'error');
        return;
      }
      setStaff(json?.items ?? []);
    } catch {
      onNotify('Network error loading staff accounts.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadStaff();
  }, [loadStaff, refreshTick]);

  const stats = useMemo(() => {
    const activeCount = staff.filter((s) => s.isActive).length;
    const suspendedCount = staff.length - activeCount;
    const customCount = staff.filter((s) => s.useCustomPermissions).length;
    const ownerCount = staff.filter((s) => s.role === 'owner' && s.isActive).length;
    return { total: staff.length, activeCount, suspendedCount, customCount, ownerCount };
  }, [staff]);

  const filteredStaff = useMemo(() => {
    return staff.filter((s) => {
      if (roleFilter !== 'all' && s.role !== roleFilter) return false;
      if (statusFilter === 'active' && !s.isActive) return false;
      if (statusFilter === 'suspended' && s.isActive) return false;
      return true;
    });
  }, [staff, roleFilter, statusFilter]);

  const openCreateModal = () => {
    setEditingMember(null);
    setNameInput('');
    setEmailInput('');
    setPhoneInput('');
    setRoleInput('call_agent');
    setPasswordInput(generateStrongPassword());
    setIsActiveInput(true);
    setUseCustomInput(false);
    setCustomPermsInput([...ADMIN_ROLE_PRESETS.call_agent.permissions]);
    setCopiedPass(false);
    setEditorOpen(true);
  };

  const openEditModal = (member: AdminStaffMember) => {
    setEditingMember(member);
    setNameInput(member.name);
    setEmailInput(member.email);
    setPhoneInput(member.phone ?? '');
    setRoleInput(member.role);
    setPasswordInput('');
    setIsActiveInput(member.isActive);
    setUseCustomInput(member.role === 'owner' ? false : member.useCustomPermissions);
    setCustomPermsInput(
      member.useCustomPermissions
        ? [...member.customPermissions]
        : [...ADMIN_ROLE_PRESETS[member.role].permissions]
    );
    setCopiedPass(false);
    setEditorOpen(true);
  };

  const handleRoleChange = (nextRole: AdminRole) => {
    setRoleInput(nextRole);
    if (nextRole === 'owner') {
      setUseCustomInput(false);
      setCustomPermsInput([...ALL_ADMIN_PERMISSIONS]);
    } else if (!useCustomInput) {
      setCustomPermsInput([...ADMIN_ROLE_PRESETS[nextRole].permissions]);
    }
  };

  const handleToggleCustomMode = (enabled: boolean) => {
    if (roleInput === 'owner') return;
    setUseCustomInput(enabled);
    if (enabled && customPermsInput.length === 0) {
      setCustomPermsInput([...ADMIN_ROLE_PRESETS[roleInput].permissions]);
    }
  };

  const togglePermission = (perm: AdminPermission) => {
    if (roleInput === 'owner') return;
    if (!isCurrentOwner && perm === 'staff.manage') return;
    setUseCustomInput(true);
    setCustomPermsInput((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]
    );
  };

  const toggleGroupPermissions = (groupPerms: AdminPermission[]) => {
    if (roleInput === 'owner') return;
    const allowedPerms = isCurrentOwner
      ? groupPerms
      : groupPerms.filter((p) => p !== 'staff.manage');
    const allSelected = allowedPerms.every((p) => customPermsInput.includes(p));
    setUseCustomInput(true);
    setCustomPermsInput((prev) => {
      if (allSelected) {
        return prev.filter((p) => !allowedPerms.includes(p));
      }
      return Array.from(new Set([...prev, ...allowedPerms]));
    });
  };

  const effectivePreviewPerms = useMemo(() => {
    return resolveEffectivePermissions(roleInput, useCustomInput, customPermsInput);
  }, [roleInput, useCustomInput, customPermsInput]);

  const handleSaveMember = async (e: FormEvent) => {
    e.preventDefault();
    if (!nameInput.trim()) {
      onNotify('Staff name is required.', 'error');
      return;
    }
    if (!editingMember && (!emailInput.trim() || passwordInput.length < 10)) {
      onNotify('Valid email and password (min 10 characters) are required.', 'error');
      return;
    }

    setSaving(true);
    try {
      if (editingMember) {
        const res = await adminFetch(`/api/v1/admin/staff/${editingMember.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: nameInput.trim(),
            phone: phoneInput.trim() || null,
            role: roleInput,
            isActive: isActiveInput,
            useCustomPermissions: roleInput === 'owner' ? false : useCustomInput,
            customPermissions: roleInput === 'owner' ? [] : customPermsInput,
          }),
        });
        const json = await parseJsonSafe<{ item?: AdminStaffMember }>(res);
        if (!res.ok) {
          onNotify(extractErrorMessage(json, 'Failed to update staff account.'), 'error');
          return;
        }
        onNotify(`Updated ${nameInput.trim()} (${ADMIN_ROLE_PRESETS[roleInput].shortLabel}).`, 'success');
      } else {
        const res = await adminFetch('/api/v1/admin/staff', {
          method: 'POST',
          body: JSON.stringify({
            name: nameInput.trim(),
            email: emailInput.trim().toLowerCase(),
            phone: phoneInput.trim() || null,
            role: roleInput,
            password: passwordInput,
            isActive: isActiveInput,
            useCustomPermissions: roleInput === 'owner' ? false : useCustomInput,
            customPermissions: roleInput === 'owner' ? [] : customPermsInput,
          }),
        });
        const json = await parseJsonSafe<{ item?: AdminStaffMember }>(res);
        if (!res.ok) {
          onNotify(extractErrorMessage(json, 'Failed to create staff account.'), 'error');
          return;
        }
        onNotify(`Created staff account for ${nameInput.trim()}.`, 'success');
      }
      setEditorOpen(false);
      await loadStaff();
    } catch {
      onNotify('Network error saving staff account.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (member: AdminStaffMember) => {
    setTogglingId(member.id);
    try {
      const res = await adminFetch(`/api/v1/admin/staff/${member.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !member.isActive }),
      });
      const json = await parseJsonSafe(res);
      if (!res.ok) {
        onNotify(extractErrorMessage(json, 'Failed to update staff status.'), 'error');
        return;
      }
      onNotify(
        member.isActive
          ? `Suspended ${member.name} and revoked active sessions.`
          : `Reactivated ${member.name}.`,
        'success'
      );
      await loadStaff();
    } catch {
      onNotify('Network error updating staff status.', 'error');
    } finally {
      setTogglingId(null);
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetTarget || resetPasswordInput.length < 10) {
      onNotify('Password must be at least 10 characters.', 'error');
      return;
    }
    setResetting(true);
    try {
      const res = await adminFetch(`/api/v1/admin/staff/${resetTarget.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ newPassword: resetPasswordInput }),
      });
      const json = await parseJsonSafe(res);
      if (!res.ok) {
        onNotify(extractErrorMessage(json, 'Failed to reset password.'), 'error');
        return;
      }
      onNotify(
        `Password reset for ${resetTarget.name}. Active sessions have been logged out.`,
        'success'
      );
      setResetTarget(null);
      setResetPasswordInput('');
    } catch {
      onNotify('Network error resetting password.', 'error');
    } finally {
      setResetting(false);
    }
  };

  const handleDeleteMember = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await adminFetch(`/api/v1/admin/staff/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      const json = await parseJsonSafe(res);
      if (!res.ok) {
        onNotify(extractErrorMessage(json, 'Failed to delete staff account.'), 'error');
        return;
      }
      onNotify(`Deleted staff account ${deleteTarget.email}.`, 'success');
      setDeleteTarget(null);
      await loadStaff();
    } catch {
      onNotify('Network error deleting staff account.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const copyToClipboard = async (text: string, which: 'create' | 'reset') => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'create') {
        setCopiedPass(true);
        setTimeout(() => setCopiedPass(false), 2000);
      } else {
        setCopiedResetPass(true);
        setTimeout(() => setCopiedResetPass(false), 2000);
      }
    } catch {
      onNotify('Copy failed — please select and copy manually.', 'info');
    }
  };

  const availableRoles: AdminRole[] = isCurrentOwner
    ? [...ADMIN_ROLES]
    : ADMIN_ROLES.filter((r) => r !== 'owner');

  return (
    <div className="space-y-5">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-2xl border border-[#E4EBF0] p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[#5A6D78]">
            <span>Total Team</span>
            <Users className="w-4 h-4 text-[#06718B]" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-[#11222B] tabular-nums">{stats.total}</div>
          <p className="text-[11px] text-[#5A6D78] mt-0.5">{stats.ownerCount} active Owner(s)</p>
        </div>
        <div className="bg-white rounded-2xl border border-[#E4EBF0] p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[#5A6D78]">
            <span>Active Staff</span>
            <UserCheck className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-emerald-700 tabular-nums">
            {stats.activeCount}
          </div>
          <p className="text-[11px] text-[#5A6D78] mt-0.5">Can sign in right now</p>
        </div>
        <div className="bg-white rounded-2xl border border-[#E4EBF0] p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[#5A6D78]">
            <span>Suspended</span>
            <UserX className="w-4 h-4 text-[#CF2345]" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-[#CF2345] tabular-nums">
            {stats.suspendedCount}
          </div>
          <p className="text-[11px] text-[#5A6D78] mt-0.5">Sessions immediately revoked</p>
        </div>
        <div className="bg-white rounded-2xl border border-[#E4EBF0] p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[#5A6D78]">
            <span>Custom Permissions</span>
            <Shield className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-indigo-700 tabular-nums">
            {stats.customCount}
          </div>
          <p className="text-[11px] text-[#5A6D78] mt-0.5">Fine-tuned per-user overrides</p>
        </div>
      </div>

      {/* Filter Toolbar & Add Staff CTA */}
      <div className="bg-white rounded-2xl border border-[#E4EBF0] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as 'all' | AdminRole)}
            className="rounded-lg border border-[#D5DFE6] bg-white px-3 py-1.5 text-xs font-medium text-[#11222B]"
          >
            <option value="all">All Roles</option>
            {ADMIN_ROLES.map((r) => (
              <option key={r} value={r}>
                {ADMIN_ROLE_PRESETS[r].label}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'suspended')}
            className="rounded-lg border border-[#D5DFE6] bg-white px-3 py-1.5 text-xs font-medium text-[#11222B]"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active Only</option>
            <option value="suspended">Suspended Only</option>
          </select>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055A70] transition-colors shadow-xs"
        >
          <UserPlus className="w-3.5 h-3.5" />
          <span>Add Staff Member</span>
        </button>
      </div>

      {/* Staff Table */}
      <div className="bg-white rounded-2xl border border-[#E4EBF0] overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-xs text-[#5A6D78]">Loading team accounts…</div>
        ) : filteredStaff.length === 0 ? (
          <EmptyState
            title="No staff accounts match"
            description="Adjust your filters or add a new team member with a role preset or custom permissions."
            action={
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#06718B] text-white text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Staff Member
              </button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E4EBF0] text-[11px] font-bold uppercase tracking-wider text-[#5A6D78]">
                  <th className="py-3 px-4">Staff Member</th>
                  <th className="py-3 px-4">Role & Access</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Last Login</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF3F6] text-xs">
                {filteredStaff.map((member) => {
                  const preset = ADMIN_ROLE_PRESETS[member.role] ?? ADMIN_ROLE_PRESETS.call_agent;
                  const isSelf = member.id === currentAdmin.id;
                  const lockedByOwner = !isCurrentOwner && member.role === 'owner';
                  return (
                    <tr key={member.id} className="hover:bg-[#FAFBFD] transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-full bg-[#06718B]/10 text-[#06718B] font-bold flex items-center justify-center shrink-0">
                            {member.name.slice(0, 1).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-[#11222B] flex items-center gap-1.5">
                              <span className="truncate">{member.name}</span>
                              {isSelf && (
                                <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#06718B]/10 text-[#06718B]">
                                  You
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[#5A6D78] truncate">
                              {member.email}
                              {member.phone ? ` · ${member.phone}` : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${preset.badgeClass}`}
                          >
                            {member.role === 'owner' && <ShieldCheck className="w-3 h-3" />}
                            {preset.shortLabel}
                          </span>
                          {member.useCustomPermissions && member.role !== 'owner' && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-violet-50 text-violet-700 border border-violet-200">
                              Custom
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#5A6D78] mt-1">
                          {member.effectivePermissions.length} / {ALL_ADMIN_PERMISSIONS.length} permissions
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        {member.isActive ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-[#CF2345] border border-rose-200">
                            Suspended
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-[#5A6D78]">
                        <div>{member.lastLoginAt ? formatDateTime(member.lastLoginAt) : 'Never signed in'}</div>
                        {member.createdBy && (
                          <div className="text-[10px] text-[#7A8D98] mt-0.5">
                            Added by {member.createdBy}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={lockedByOwner}
                            onClick={() => openEditModal(member)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D5DFE6] bg-white hover:bg-[#F4F6F8] text-[11px] font-semibold text-[#11222B] disabled:opacity-40"
                            title="Edit role & permissions"
                          >
                            <Pencil className="w-3 h-3" />
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={lockedByOwner}
                            onClick={() => {
                              setResetTarget(member);
                              setResetPasswordInput(generateStrongPassword());
                              setCopiedResetPass(false);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D5DFE6] bg-white hover:bg-[#F4F6F8] text-[11px] font-semibold text-[#334B57] disabled:opacity-40"
                            title="Reset password"
                          >
                            <KeyRound className="w-3 h-3" />
                            Reset PW
                          </button>
                          {!isSelf && !lockedByOwner && (
                            <>
                              <button
                                type="button"
                                disabled={togglingId === member.id}
                                onClick={() => void handleToggleActive(member)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors ${
                                  member.isActive
                                    ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                                    : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                }`}
                              >
                                {member.isActive ? 'Suspend' : 'Activate'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(member)}
                                className="p-1.5 rounded-lg border border-rose-200 text-[#CF2345] hover:bg-rose-50"
                                title="Delete staff account"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Staff Modal */}
      {editorOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#11222B]/50 p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-[#E4EBF0] shadow-xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E4EBF0] flex items-center justify-between shrink-0">
              <div>
                <h2 className="text-base font-bold text-[#11222B]">
                  {editingMember ? `Edit Staff: ${editingMember.name}` : 'Add New Staff Member'}
                </h2>
                <p className="text-xs text-[#5A6D78]">
                  Assign a role preset or customize exact permissions across modules.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="p-1.5 rounded-lg text-[#5A6D78] hover:bg-[#F4F6F8]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveMember} className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Basic Info */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-xs font-semibold text-[#334B57]">
                  Full Name *
                  <input
                    required
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder="e.g. Rahim Uddin"
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs text-[#11222B]"
                  />
                </label>
                <label className="block text-xs font-semibold text-[#334B57]">
                  Email Address *
                  <input
                    required
                    type="email"
                    disabled={Boolean(editingMember)}
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="rahim@fsglobalmart.com"
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs text-[#11222B] disabled:bg-[#F4F6F8] disabled:text-[#5A6D78]"
                  />
                </label>
                <label className="block text-xs font-semibold text-[#334B57]">
                  Phone (optional)
                  <input
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    placeholder="017XXXXXXXX"
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs text-[#11222B]"
                  />
                </label>
                {!editingMember ? (
                  <div className="block text-xs font-semibold text-[#334B57]">
                    Initial Password (min 10 chars) *
                    <div className="mt-1 flex items-center gap-1.5">
                      <input
                        required
                        minLength={10}
                        value={passwordInput}
                        onChange={(e) => setPasswordInput(e.target.value)}
                        className="flex-1 rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs font-mono text-[#11222B]"
                      />
                      <button
                        type="button"
                        onClick={() => setPasswordInput(generateStrongPassword())}
                        className="p-2 rounded-lg border border-[#D5DFE6] hover:bg-[#F4F6F8] text-[#334B57]"
                        title="Generate strong password"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void copyToClipboard(passwordInput, 'create')}
                        className="p-2 rounded-lg border border-[#D5DFE6] hover:bg-[#F4F6F8] text-[#334B57]"
                        title="Copy password"
                      >
                        {copiedPass ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                ) : (
                  <label className="flex items-center gap-2 text-xs font-semibold text-[#334B57] self-end pb-2 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={editingMember.id === currentAdmin.id}
                      checked={isActiveInput}
                      onChange={(e) => setIsActiveInput(e.target.checked)}
                      className="h-4 w-4 accent-[#06718B]"
                    />
                    Account Active (uncheck to suspend & revoke sessions)
                  </label>
                )}
              </div>

              {/* Role Preset Selector */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-[#11222B]">Role Preset</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {availableRoles.map((r) => {
                    const meta = ADMIN_ROLE_PRESETS[r];
                    const selected = roleInput === r;
                    const disabledSelfRole =
                      Boolean(editingMember) &&
                      editingMember!.id === currentAdmin.id &&
                      editingMember!.role !== r;
                    return (
                      <button
                        key={r}
                        type="button"
                        disabled={disabledSelfRole}
                        onClick={() => handleRoleChange(r)}
                        className={`text-left p-3 rounded-xl border transition-all disabled:opacity-45 ${
                          selected
                            ? 'border-[#06718B] bg-[#06718B]/5 ring-1 ring-[#06718B]'
                            : 'border-[#DCE5EC] bg-white hover:border-[#9EB5C4]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#11222B]">{meta.shortLabel}</span>
                          <span className="text-[10px] font-semibold text-[#5A6D78]">
                            {meta.permissions.length} perms
                          </span>
                        </div>
                        <p className="text-[11px] text-[#5A6D78] mt-1 leading-snug">
                          {meta.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Custom Permissions Toggle & Grouped Permission Matrix */}
              <div className="rounded-xl border border-[#DCE5EC] bg-[#F8FAFC] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-[#11222B] flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-[#06718B]" />
                      <span>
                        Effective Permissions ({effectivePreviewPerms.length} /{' '}
                        {ALL_ADMIN_PERMISSIONS.length})
                      </span>
                    </div>
                    <p className="text-[11px] text-[#5A6D78]">
                      {roleInput === 'owner'
                        ? 'Owner accounts always have unrestricted access to all permissions.'
                        : useCustomInput
                          ? 'Custom per-user permissions active. Check or uncheck individual capabilities below.'
                          : `Using default "${ADMIN_ROLE_PRESETS[roleInput].shortLabel}" preset. Enable custom permissions to override.`}
                    </p>
                  </div>
                  {roleInput !== 'owner' && (
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#06718B] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={useCustomInput}
                        onChange={(e) => handleToggleCustomMode(e.target.checked)}
                        className="h-4 w-4 accent-[#06718B]"
                      />
                      Customize Permissions
                    </label>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {PERMISSION_GROUPS.map((group) => {
                    const groupKeys = group.permissions.map((p) => p.key);
                    const allChecked = groupKeys.every((k) => effectivePreviewPerms.includes(k));
                    return (
                      <div
                        key={group.id}
                        className="bg-white rounded-xl border border-[#E4EBF0] p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#EEF3F6]">
                          <span className="text-xs font-bold text-[#11222B]">{group.title}</span>
                          {roleInput !== 'owner' && (
                            <button
                              type="button"
                              onClick={() => toggleGroupPermissions(groupKeys)}
                              className="text-[10px] font-semibold text-[#06718B] hover:underline"
                            >
                              {allChecked ? 'Clear group' : 'Select all'}
                            </button>
                          )}
                        </div>
                        <div className="space-y-1.5">
                          {group.permissions.map((perm) => {
                            const checked = effectivePreviewPerms.includes(perm.key);
                            const disabled =
                              roleInput === 'owner' ||
                              (!isCurrentOwner && perm.key === 'staff.manage');
                            return (
                              <label
                                key={perm.key}
                                className={`flex items-start gap-2 text-xs ${
                                  disabled ? 'opacity-65 cursor-not-allowed' : 'cursor-pointer'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={disabled}
                                  onChange={() => togglePermission(perm.key)}
                                  className="mt-0.5 h-3.5 w-3.5 accent-[#06718B] shrink-0"
                                />
                                <div className="min-w-0">
                                  <div className="font-semibold text-[#11222B] flex items-center gap-1.5">
                                    <span>{perm.label}</span>
                                    {perm.sensitive && (
                                      <span className="text-[9px] font-bold uppercase px-1.5 py-0.2 rounded bg-amber-50 text-amber-800 border border-amber-200">
                                        Sensitive
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-[#5A6D78] leading-snug">
                                    {perm.description}
                                  </div>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E4EBF0]">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="px-4 py-2 rounded-lg border border-[#D5DFE6] text-xs font-semibold text-[#425560]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055A70] disabled:opacity-50"
                >
                  {saving
                    ? 'Saving...'
                    : editingMember
                      ? 'Save Changes'
                      : 'Create Staff Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#11222B]/50 p-4">
          <div className="bg-white rounded-2xl border border-[#E4EBF0] shadow-xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#11222B]">
                Reset Password: {resetTarget.name}
              </h3>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="p-1 rounded-lg text-[#5A6D78] hover:bg-[#F4F6F8]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#5A6D78]">
              Setting a new password will immediately log out all active sessions for{' '}
              <span className="font-semibold text-[#11222B]">{resetTarget.email}</span>.
            </p>
            <form onSubmit={handleResetPassword} className="space-y-4">
              <div className="text-xs font-semibold text-[#334B57]">
                New Password (min 10 characters)
                <div className="mt-1 flex items-center gap-1.5">
                  <input
                    required
                    minLength={10}
                    value={resetPasswordInput}
                    onChange={(e) => setResetPasswordInput(e.target.value)}
                    className="flex-1 rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs font-mono text-[#11222B]"
                  />
                  <button
                    type="button"
                    onClick={() => setResetPasswordInput(generateStrongPassword())}
                    className="p-2 rounded-lg border border-[#D5DFE6] hover:bg-[#F4F6F8]"
                    title="Generate strong password"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyToClipboard(resetPasswordInput, 'reset')}
                    className="p-2 rounded-lg border border-[#D5DFE6] hover:bg-[#F4F6F8]"
                    title="Copy password"
                  >
                    {copiedResetPass ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E4EBF0]">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="px-3.5 py-2 rounded-lg border border-[#D5DFE6] text-xs font-semibold text-[#425560]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={resetting}
                  className="px-3.5 py-2 rounded-lg bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055A70] disabled:opacity-50"
                >
                  {resetting ? 'Resetting...' : 'Set New Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Staff Confirm Modal */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Staff Account?"
        message={
          deleteTarget
            ? `Permanently delete ${deleteTarget.name} (${deleteTarget.email}) and revoke all active sessions? Historical order call logs and stock movements will be preserved.`
            : ''
        }
        confirmLabel="Delete Account"
        danger
        busy={deleting}
        onConfirm={() => void handleDeleteMember()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
