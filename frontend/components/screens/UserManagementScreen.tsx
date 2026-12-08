'use client';

import React, { useEffect, useState } from 'react';
import { INITIAL_USERS, SystemUser } from '@/lib/mockData';
import { UserRole, canManageUsers, ROLE_CONFIGURATIONS } from '@/lib/permissions';
import {
  createAdminUser,
  fetchUserAudit,
  fetchUsers,
  LoginAuditEntry,
  updateAdminUserPassword,
} from '@/lib/api';
import { DataTable, Column } from '../DataTable';
import { StatusIndicator } from '../StatusIndicator';
import { UserAvatar } from '../UserAvatar';
import {
  Users,
  UserPlus,
  Check,
  ArrowRight,
  X,
  ShieldCheck,
  RefreshCw,
  History,
  Eye,
  EyeOff,
  AlertCircle,
  KeyRound,
  CheckCircle2,
} from 'lucide-react';

interface UserManagementScreenProps {
  onNavigate: (screen: string) => void;
  currentUser?: SystemUser;
  onSwitchUser?: (user: SystemUser) => void;
}

export const UserManagementScreen: React.FC<UserManagementScreenProps> = ({
  currentUser,
  onSwitchUser,
}) => {
  const [users, setUsers] = useState<SystemUser[]>(INITIAL_USERS);
  const [showAddModal, setShowAddModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [newRole, setNewRole] = useState<UserRole>('Data Scientist');
  const [addError, setAddError] = useState<string | null>(null);
  const [addingUser, setAddingUser] = useState(false);
  const [auditLogs, setAuditLogs] = useState<LoginAuditEntry[]>([]);
  const [totalAuditEvents, setTotalAuditEvents] = useState<number>(0);
  const [auditLoading, setAuditLoading] = useState<boolean>(false);
  const [passwordTargetUser, setPasswordTargetUser] = useState<SystemUser | null>(null);
  const [adminNewPassword, setAdminNewPassword] = useState('');
  const [showAdminNewPassword, setShowAdminNewPassword] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  const canViewAudit = canManageUsers(currentUser?.role);

  const loadAuditData = async () => {
    if (!canViewAudit) return;
    setAuditLoading(true);
    const [data, liveRoster] = await Promise.all([fetchUserAudit(100), fetchUsers()]);
    if (liveRoster && liveRoster.length > 0) {
      setUsers(
        liveRoster.map((u) => {
          const validRole = (
            Object.keys(ROLE_CONFIGURATIONS).includes(u.role)
              ? u.role
              : 'Radiologist / Clinician'
          ) as UserRole;
          return {
            id: String(u.id),
            name: u.full_name,
            email: u.email,
            role: validRole,
            status: u.is_active ? 'Active' : 'Inactive',
            lastActive: u.last_login_at
              ? new Date(u.last_login_at).toLocaleString()
              : 'Never signed in',
          };
        })
      );
    }
    if (data) {
      setAuditLogs(data.recent_logins);
      setTotalAuditEvents(data.total_events);
      const lastLoginByEmail = new Map<string, string>();
      for (const u of data.active_users) {
        if (u.last_login_at) {
          lastLoginByEmail.set(
            u.email.toLowerCase(),
            new Date(u.last_login_at).toLocaleString()
          );
        }
      }
      setUsers((prev) =>
        prev.map((u) => {
          const liveTime = lastLoginByEmail.get(u.email.toLowerCase());
          return liveTime ? { ...u, lastActive: liveTime } : u;
        })
      );
    }
    setAuditLoading(false);
  };

  useEffect(() => {
    loadAuditData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.role]);

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError(null);
    if (!newName.trim() || !newEmail.trim() || newPassword.length < 8) {
      setAddError('Full name, valid email, and a password of at least 8 characters are required.');
      return;
    }

    setAddingUser(true);
    try {
      const created = await createAdminUser({
        full_name: newName.trim(),
        email: newEmail.trim(),
        username: newUsername.trim() || undefined,
        password: newPassword,
        role: newRole,
      });
      const validRole = (
        Object.keys(ROLE_CONFIGURATIONS).includes(created.role)
          ? created.role
          : newRole
      ) as UserRole;
      const user: SystemUser = {
        id: String(created.id),
        name: created.full_name,
        email: created.email,
        role: validRole,
        status: created.is_active ? 'Active' : 'Inactive',
        lastActive: 'Ready to sign in',
      };
      setUsers((prev) => [user, ...prev.filter((u) => u.email.toLowerCase() !== user.email.toLowerCase())]);
      setNewName('');
      setNewEmail('');
      setNewUsername('');
      setNewPassword('');
      setShowAddModal(false);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Failed to provision user account.');
    } finally {
      setAddingUser(false);
    }
  };

  const handleAdminUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordTargetUser) return;
    setPasswordError(null);
    setPasswordSuccess(null);
    if (adminNewPassword.length < 8) {
      setPasswordError('New password must be at least 8 characters.');
      return;
    }
    const numericId = Number(passwordTargetUser.id);
    if (!Number.isFinite(numericId)) {
      setPasswordError('Cannot update password for an unpersisted local user.');
      return;
    }
    setPasswordSaving(true);
    try {
      await updateAdminUserPassword(numericId, adminNewPassword);
      setPasswordSuccess(`Password updated for ${passwordTargetUser.email}.`);
      setAdminNewPassword('');
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'Failed to update password.');
    } finally {
      setPasswordSaving(false);
    }
  };

  const getRoleBadgeStyle = (role: string) => {
    switch (role) {
      case 'Developer':
        return 'bg-amber-50 text-amber-800 border-amber-300';
      case 'Radiologist / Clinician':
        return 'bg-red-50 text-red-700 border-red-200';
      case 'Medical Researcher':
        return 'bg-purple-50 text-purple-700 border-purple-200';
      case 'Data Scientist':
        return 'bg-blue-50 text-blue-700 border-blue-200';
      case 'Administrator':
        return 'bg-slate-100 text-slate-700 border-slate-300';
      default:
        return 'bg-slate-50 text-slate-700 border-slate-200';
    }
  };

  const columns: Column<SystemUser>[] = [
    {
      header: 'USER NAME & EMAIL',
      accessorKey: (row) => (
        <div className="flex items-center gap-3">
          <UserAvatar role={row.role} size="md" />
          <div className="min-w-0">
            <div className="font-semibold text-[#252525] flex items-center gap-1.5">
              <span>{row.name}</span>
              {currentUser && currentUser.id === row.id && (
                <span className="text-[10px] font-mono font-bold bg-[#A91121] text-white px-1.5 py-0.2 rounded">
                  YOU
                </span>
              )}
            </div>
            <div className="text-xs font-mono text-slate-500">{row.email}</div>
          </div>
        </div>
      ),
    },
    {
      header: 'ROLE',
      accessorKey: (row) => (
        <span className={`font-mono text-xs font-medium px-2 py-0.5 rounded border ${getRoleBadgeStyle(row.role)}`}>
          {row.role}
        </span>
      ),
    },
    { header: 'STATUS', accessorKey: (row) => <StatusIndicator status={row.status} /> },
    { header: 'LAST ACTIVE', accessorKey: 'lastActive', className: 'text-xs text-slate-500 font-mono' },
    {
      header: 'PERSONA ACTION',
      accessorKey: (row) => {
        const isCurrent = currentUser && currentUser.id === row.id;
        const isResearcher = currentUser?.role === 'Medical Researcher';

        if (isResearcher) {
          return (
            <div className="text-right">
              {isCurrent ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-emerald-700 bg-emerald-50 rounded border border-emerald-200">
                  <Check className="w-3.5 h-3.5" /> Active Persona
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-500 bg-slate-50 rounded border border-slate-200">
                  Research Peer
                </span>
              )}
            </div>
          );
        }

        return (
          <div className="flex items-center justify-end gap-2">
            {canManageUsers(currentUser?.role) && (
              <button
                type="button"
                onClick={() => {
                  setPasswordTargetUser(row);
                  setAdminNewPassword('');
                  setPasswordError(null);
                  setPasswordSuccess(null);
                }}
                className="px-2.5 py-1 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors inline-flex items-center gap-1 border border-slate-200 cursor-pointer"
                title={`Change password for ${row.email}`}
              >
                <KeyRound className="w-3 h-3 text-[#A91121]" /> Password
              </button>
            )}
            {isCurrent ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-emerald-700 bg-emerald-50 rounded border border-emerald-200">
                <Check className="w-3.5 h-3.5" /> Active Persona
              </span>
            ) : (
              <button
                onClick={() => onSwitchUser && onSwitchUser(row)}
                className="px-2.5 py-1 text-xs font-semibold text-[#A91121] bg-[#A91121]/10 hover:bg-[#A91121]/20 rounded-md transition-colors inline-flex items-center gap-1 shadow-sm cursor-pointer"
              >
                Switch to Role <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>
        );
      },
      className: 'text-right',
    },
  ];

  const isResearcher = currentUser?.role === 'Medical Researcher';

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-[#252525]">
            {isResearcher ? 'Research Personnel Directory' : 'User & Access Management'}
          </h2>
          <p className="text-xs text-slate-500">
            {isResearcher
              ? 'View authorized research collaborators, clinical investigators, and lab staff'
              : 'Manage investigator privileges, radiology credentials, and lab security access controls'}
          </p>
        </div>
        {canManageUsers(currentUser?.role) && (
          <button
            onClick={() => setShowAddModal(true)}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#A91121] hover:bg-[#800D1B] rounded-lg transition-colors flex items-center gap-1.5 shadow-sm cursor-pointer"
          >
            <UserPlus className="w-4 h-4" /> Add User
          </button>
        )}
      </div>

      {/* Add User Modal with Proper Fixed Backdrop */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xl w-full max-w-md space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-red-50 text-[#A91121]">
                  <UserPlus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#252525]">Provision New User</h3>
                  <p className="text-xs text-slate-500">Assign Role-Based Access Control (RBAC) privileges</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddUser} className="space-y-3.5 text-xs">
              {addError && (
                <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2 text-red-700">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{addError}</span>
                </div>
              )}

              <div className="space-y-1">
                <label className="block font-semibold text-[#252525]">Full Name</label>
                <input
                  type="text"
                  placeholder="e.g. Dr. John Doe"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#A91121]/20 focus:border-[#A91121] transition-all"
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="block font-semibold text-[#252525]">Email Address</label>
                <input
                  type="email"
                  placeholder="e.g. j.doe@stenovision.org"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#A91121]/20 focus:border-[#A91121] transition-all"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block font-semibold text-[#252525]">Username (optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. jdoe"
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#A91121]/20 focus:border-[#A91121] transition-all"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block font-semibold text-[#252525]">Initial Password</label>
                  <div className="relative">
                    <input
                      type={showNewPassword ? 'text' : 'password'}
                      placeholder="Min 8 characters"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      minLength={8}
                      required
                      className="w-full px-3 pr-8 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#A91121]/20 focus:border-[#A91121] transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword(!showNewPassword)}
                      className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showNewPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              </div>

              <div className="space-y-1">
                <label className="block font-semibold text-[#252525]">Assigned RBAC Role</label>
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as any)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#A91121]/20 focus:border-[#A91121] transition-all cursor-pointer"
                >
                  <option value="Developer">Developer (Unrestricted Platform Superuser)</option>
                  <option value="Radiologist / Clinician">Radiologist / Clinician (Diagnostic &amp; Sign-Off Worklist)</option>
                  <option value="Medical Researcher">Medical Researcher (Cohort Studies &amp; QCA Repository)</option>
                  <option value="Data Scientist">Data Scientist (Model Engineering &amp; Benchmarks)</option>
                  <option value="Administrator">Administrator (Audit Logs &amp; Infrastructure)</option>
                </select>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 leading-relaxed">
                <strong className="text-[#252525] block mb-0.5">Role Permission Scope:</strong>
                {newRole === 'Developer' && 'Full platform telemetry, model fine-tuning, system configuration, and user provisioning.'}
                {newRole === 'Radiologist / Clinician' && 'Direct clinical case review, QCA caliper verification, and legal electronic sign-off.'}
                {newRole === 'Medical Researcher' && 'Cohort study querying, multi-case quantitative QCA analysis, and CSV/PDF export.'}
                {newRole === 'Data Scientist' && 'Neural network latency benchmarks, radar trade-off evaluation, and model comparison.'}
                {newRole === 'Administrator' && 'HIPAA compliance audit logs, GPU cluster telemetry, and account management.'}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={addingUser}
                  className="px-4 py-2 text-xs font-bold rounded-lg bg-[#A91121] text-white hover:bg-[#8B0E1B] transition-colors shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {addingUser ? 'Provisioning...' : 'Provision User'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* User Directory Table: Name & Role strictly */}
      <DataTable
        data={users}
        columns={columns}
        keyExtractor={(row) => row.id}
      />

      {/* Admin Change User Password Modal */}
      {passwordTargetUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xl w-full max-w-md space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-red-50 text-[#A91121]">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#252525]">Change User Password</h3>
                  <p className="text-xs text-slate-500">
                    {passwordTargetUser.name} ({passwordTargetUser.email})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPasswordTargetUser(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAdminUpdatePassword} className="space-y-3.5 text-xs">
              {passwordError && (
                <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2 text-red-700">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{passwordError}</span>
                </div>
              )}
              {passwordSuccess && (
                <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center gap-2 text-emerald-700">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{passwordSuccess}</span>
                </div>
              )}

              <div className="space-y-1">
                <label className="block font-semibold text-[#252525]">New Password</label>
                <div className="relative">
                  <input
                    type={showAdminNewPassword ? 'text' : 'password'}
                    value={adminNewPassword}
                    onChange={(e) => setAdminNewPassword(e.target.value)}
                    placeholder="Enter new password (min 8 chars)"
                    minLength={8}
                    required
                    className="w-full px-3 pr-9 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:border-[#A91121]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAdminNewPassword(!showAdminNewPassword)}
                    className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showAdminNewPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setPasswordTargetUser(null)}
                  className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={passwordSaving}
                  className="px-4 py-2 text-xs font-bold rounded-lg bg-[#A91121] text-white hover:bg-[#8B0E1B] shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {passwordSaving ? 'Saving...' : 'Update Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* All-Users Login Audit Log (Administrator & Developer) */}
      {canViewAudit && (
        <div className="space-y-3 pt-2">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-lg bg-red-50 text-[#A91121]">
                <History className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#252525]">
                  User Login Audit Log (All Users)
                </h3>
                <p className="text-xs text-slate-500">
                  Recorded authentication attempts across all roles ({totalAuditEvents} total events)
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={loadAuditData}
              disabled={auditLoading}
              className="px-3 py-1.5 text-xs font-semibold text-[#252525] bg-white hover:bg-slate-50 border border-slate-300 rounded-lg inline-flex items-center gap-1.5 self-start sm:self-auto cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${auditLoading ? 'animate-spin' : ''}`} />
              Refresh Audit Log
            </button>
          </div>

          {auditLogs.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-6 text-center text-xs text-slate-500">
              {auditLoading
                ? 'Loading audit log entries...'
                : 'No login audit entries recorded yet, or sign in with an Administrator / Developer account to view backend logs.'}
            </div>
          ) : (
            <DataTable
              data={auditLogs}
              columns={[
                {
                  header: 'USER',
                  accessorKey: (row) => (
                    <div>
                      <div className="font-semibold text-xs text-[#252525]">
                        {row.full_name || 'Unregistered / Unknown'}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {row.attempted_email_masked}
                      </div>
                    </div>
                  ),
                },
                {
                  header: 'ROLE',
                  accessorKey: (row) => (
                    <span className={`font-mono text-[11px] font-medium px-2 py-0.5 rounded border ${getRoleBadgeStyle(row.user_role)}`}>
                      {row.user_role}
                    </span>
                  ),
                },
                {
                  header: 'OUTCOME',
                  accessorKey: (row) => (
                    <span
                      className={`font-mono text-[11px] font-semibold px-2 py-0.5 rounded border ${
                        row.outcome === 'success'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-red-50 text-red-700 border-red-200'
                      }`}
                    >
                      {row.outcome}
                    </span>
                  ),
                },
                {
                  header: 'CLIENT IP',
                  accessorKey: 'client_ip',
                  className: 'font-mono text-xs text-slate-600',
                },
                {
                  header: 'TIMESTAMP',
                  accessorKey: (row) => (
                    <span className="font-mono text-[11px] text-slate-500">
                      {new Date(row.created_at).toLocaleString()}
                    </span>
                  ),
                },
              ]}
              keyExtractor={(row) => String(row.id)}
            />
          )}
        </div>
      )}
    </div>
  );
};
