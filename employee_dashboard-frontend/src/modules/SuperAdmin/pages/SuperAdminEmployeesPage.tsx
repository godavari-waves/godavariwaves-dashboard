import { FormEvent, useCallback, useState } from 'react';
import { ArrowRightLeft, Building2, History, Search, X } from 'lucide-react';
import SuperAdminLayout from '../layout/SuperAdminLayout';
import { LoadingSpinner, StatusBadge } from '../../../components/common/UI';
import { useToast } from '../../../providers/ToastProvider';
import { useLiveSync } from '../../../hooks/useLiveSync';
import { extractApiError } from '../../../api/apiClient';
import superAdminApi, { AdminAccountItem, BranchItem } from '../../../services/superAdminApi.service';

export function SuperAdminEmployeesPage() {
  const { showToast } = useToast();
  const [employees, setEmployees] = useState<any[]>([]);
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [admins, setAdmins] = useState<AdminAccountItem[]>([]);
  const [transfers, setTransfers] = useState<any[]>([]);
  const [branchFilter, setBranchFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [transferEmp, setTransferEmp] = useState<any | null>(null);
  const [targetBranchId, setTargetBranchId] = useState('');
  const [targetAdminId, setTargetAdminId] = useState('');
  const [effectiveDate, setEffectiveDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [empList, brList, admList, trList] = await Promise.all([
        superAdminApi.listEmployees({
          branchId: branchFilter ? Number(branchFilter) : undefined,
          status: statusFilter,
          search: search || undefined,
        }),
        superAdminApi.listBranches(),
        superAdminApi.listAdmins(),
        superAdminApi.getTransferHistory(),
      ]);
      setEmployees(empList);
      setBranches(brList);
      setAdmins(admList);
      setTransfers(trList);
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [branchFilter, statusFilter, search, showToast]);

  useLiveSync(loadAll);

  const openTransferModal = (emp: any) => {
    setTransferEmp(emp);
    const otherBranch = branches.find((b) => Number(b.id) !== Number(emp.branch_id)) || branches[0];
    const bId = otherBranch ? String(otherBranch.id) : '';
    setTargetBranchId(bId);
    const branchAdmin = admins.find((a) => Number(a.branch_id) === Number(bId) && a.is_active);
    setTargetAdminId(branchAdmin ? String(branchAdmin.id) : '');
    setReason('');
  };

  const targetBranchAdmins = admins.filter(
    (a) => Number(a.branch_id) === Number(targetBranchId) && a.is_active
  );

  const handleTransfer = async (e: FormEvent) => {
    e.preventDefault();
    if (!transferEmp || !targetBranchId || !targetAdminId) return;
    setSubmitting(true);
    try {
      await superAdminApi.transferEmployee(transferEmp.id, {
        toBranchId: Number(targetBranchId),
        toAdminUserId: Number(targetAdminId),
        effectiveDate,
        reason,
      });
      showToast(`${transferEmp.full_name} transferred successfully. Timings and manager updated.`, 'success');
      setTransferEmp(null);
      await loadAll();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SuperAdminLayout>
      <div className="space-y-6">
        <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="text-xl font-bold text-slate-900">Organization Employees & Branch Transfers</h1>
            <p className="mt-1 text-sm text-slate-500">
              View employees across all branches and transfer staff between branches (updates Branch, Admin, Reporting Manager & Office Timings).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, code, email..."
                className="rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm"
              />
            </div>
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium"
            >
              <option value="">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={String(b.id)}>
                  {b.name}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium"
            >
              <option value="All">All Statuses</option>
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </select>
          </div>
        </div>

        {/* Employees Table */}
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          {loading ? (
            <div className="p-8"><LoadingSpinner label="Loading organization workforce..." /></div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Employee</th>
                    <th className="px-4 py-3">Branch & Office</th>
                    <th className="px-4 py-3">Department / Designation</th>
                    <th className="px-4 py-3">Reporting Manager</th>
                    <th className="px-4 py-3 text-center">Status</th>
                    <th className="px-5 py-3 text-right">Transfer</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {employees.map((emp) => (
                    <tr key={emp.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900">{emp.full_name}</p>
                        <p className="text-xs text-slate-500 font-mono">
                          {emp.employee_code} • {emp.company_email}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-slate-800">{emp.branch?.name || 'Unassigned'}</p>
                        <p className="text-xs text-slate-500">{emp.office_location || emp.branch?.office_location || '-'}</p>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-700">
                        <p className="font-medium">{emp.department?.name || '-'}</p>
                        <p className="text-slate-500">{emp.designation?.title || '-'}</p>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-700">
                        {emp.reportingManager?.full_name || emp.reporting_manager_name || '-'}
                      </td>
                      <td className="px-4 py-3.5 text-center">
                        <StatusBadge status={emp.employment_status} />
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => openTransferModal(emp)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                        >
                          <ArrowRightLeft className="h-3.5 w-3.5" />
                          Transfer Branch
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Transfer History */}
        <section className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
          <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-4">
            <History className="h-4 w-4 text-blue-600" />
            <h2 className="text-base font-semibold text-slate-900">Branch Transfer History</h2>
          </div>
          <div className="divide-y divide-slate-100">
            {transfers.length === 0 ? (
              <p className="p-6 text-center text-sm text-slate-400">No branch transfers recorded yet.</p>
            ) : (
              transfers.map((tr) => (
                <div key={tr.id} className="flex flex-col gap-1 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      {tr.employee?.full_name} ({tr.employee?.employee_code})
                    </p>
                    <p className="text-xs text-slate-500">
                      {tr.fromBranch?.name || 'Origin'} &rarr; <strong className="text-slate-800">{tr.toBranch?.name}</strong> •
                      New Manager: {tr.toAdmin?.employee?.full_name || tr.toAdmin?.email || '-'}
                    </p>
                    {tr.reason && <p className="text-[11px] text-slate-400">Reason: {tr.reason}</p>}
                  </div>
                  <span className="text-xs font-medium text-slate-500">Effective: {tr.effective_date}</span>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Transfer Modal */}
        {transferEmp && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
            <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
              <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <Building2 className="h-5 w-5 text-blue-600" />
                  <h2 className="text-lg font-bold text-slate-900">Transfer Employee Branch</h2>
                </div>
                <button type="button" onClick={() => setTransferEmp(null)}><X className="h-5 w-5 text-slate-400" /></button>
              </div>
              <form onSubmit={handleTransfer} className="space-y-4">
                <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
                  Transferring <strong>{transferEmp.full_name}</strong> ({transferEmp.employee_code}) from{' '}
                  <strong>{transferEmp.branch?.name || 'Current Branch'}</strong>.
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Target Branch *</label>
                  <select
                    required
                    value={targetBranchId}
                    onChange={(e) => {
                      const nextBId = e.target.value;
                      setTargetBranchId(nextBId);
                      const firstAdm = admins.find((a) => Number(a.branch_id) === Number(nextBId) && a.is_active);
                      setTargetAdminId(firstAdm ? String(firstAdm.id) : '');
                    }}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="">Choose Target Branch...</option>
                    {branches.map((b) => (
                      <option key={b.id} value={String(b.id)}>
                        {b.name} ({b.branch_code}) — {b.office_location}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    New Branch Admin / Reporting Manager *
                  </label>
                  <select
                    required
                    value={targetAdminId}
                    onChange={(e) => setTargetAdminId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="">Select Active Branch Admin...</option>
                    {targetBranchAdmins.map((a) => (
                      <option key={a.id} value={String(a.id)}>
                        {a.employee?.full_name || a.email} ({a.email})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Effective Date</label>
                  <input
                    type="date"
                    value={effectiveDate}
                    onChange={(e) => setEffectiveDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Transfer Reason</label>
                  <textarea
                    rows={2}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Branch expansion / team relocation"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setTransferEmp(null)} className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-600">
                    Cancel
                  </button>
                  <button type="submit" disabled={submitting} className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
                    {submitting ? 'Transferring...' : 'Confirm Transfer'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </SuperAdminLayout>
  );
}

export default SuperAdminEmployeesPage;
