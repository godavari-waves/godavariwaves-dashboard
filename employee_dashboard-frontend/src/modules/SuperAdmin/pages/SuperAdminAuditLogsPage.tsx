import { useCallback, useEffect, useState } from 'react';
import { Activity, Download, Eye, Search, X } from 'lucide-react';
import SuperAdminLayout from '../layout/SuperAdminLayout';
import { LoadingSpinner, StatusBadge } from '../../../components/common/UI';
import { useToast } from '../../../providers/ToastProvider';
import { useLiveSync } from '../../../hooks/useLiveSync';
import { extractApiError } from '../../../api/apiClient';
import superAdminApi, {
  AdminAccountItem,
  AuditLogEntry,
  BranchItem,
} from '../../../services/superAdminApi.service';

export function SuperAdminAuditLogsPage() {
  const { showToast } = useToast();
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [admins, setAdmins] = useState<AdminAccountItem[]>([]);
  const [branchId, setBranchId] = useState('');
  const [adminId, setAdminId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [inspectLog, setInspectLog] = useState<AuditLogEntry | null>(null);

  const loadLogs = useCallback(async () => {
    try {
      const [logList, brList, admList] = await Promise.all([
        superAdminApi.listAuditLogs({
          branchId: branchId ? Number(branchId) : undefined,
          adminId: adminId ? Number(adminId) : undefined,
          startDate: startDate || undefined,
          endDate: endDate || undefined,
          search: search || undefined,
          limit: 250,
        }),
        superAdminApi.listBranches(),
        superAdminApi.listAdmins(),
      ]);
      setLogs(logList);
      setBranches(brList);
      setAdmins(admList);
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [branchId, adminId, startDate, endDate, search, showToast]);

  useLiveSync(loadLogs);

  useEffect(() => {
    const onLive = () => {
      void loadLogs();
    };
    window.addEventListener('gw:superadmin-activity', onLive);
    return () => window.removeEventListener('gw:superadmin-activity', onLive);
  }, [loadLogs]);

  const handleExportPdf = async () => {
    setExporting(true);
    try {
      await superAdminApi.exportAuditLogsPdf({
        branchId: branchId ? Number(branchId) : undefined,
        adminId: adminId ? Number(adminId) : undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        search: search || undefined,
      });
      showToast('Audit log corporate PDF downloaded.', 'success');
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <SuperAdminLayout>
      <div className="space-y-6">
        <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="text-xl font-bold text-slate-900">Real-Time Admin Activity & Audit Logs</h1>
            <p className="mt-1 text-sm text-slate-500">
              Complete immutable audit trail with Branch, Office Location, Admin details, and Before/After values.
            </p>
          </div>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExportPdf()}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            {exporting ? 'Exporting PDF...' : 'Export Corporate PDF'}
          </button>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search action, admin, record..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm"
            />
          </div>
          <select value={branchId} onChange={(e) => setBranchId(e.target.value)} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
            <option value="">All Branches</option>
            {branches.map((b) => (
              <option key={b.id} value={String(b.id)}>{b.name}</option>
            ))}
          </select>
          <select value={adminId} onChange={(e) => setAdminId(e.target.value)} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
            <option value="">All Admins</option>
            {admins.map((a) => (
              <option key={a.id} value={String(a.id)}>{a.employee?.full_name || a.email}</option>
            ))}
          </select>
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm" />
          <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm" />
        </div>

        {/* Table */}
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          {loading ? (
            <div className="p-8"><LoadingSpinner label="Loading audit logs..." /></div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Activity ID</th>
                    <th className="px-4 py-3">Date & Time</th>
                    <th className="px-4 py-3">Admin</th>
                    <th className="px-4 py-3">Branch & Location</th>
                    <th className="px-4 py-3">Module / Action</th>
                    <th className="px-4 py-3">Affected Record</th>
                    <th className="px-4 py-3 text-center">Status</th>
                    <th className="px-4 py-3 text-right">Diff</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {logs.map((log) => (
                    <tr key={log.activityId || log.id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-blue-700">{log.activityId}</td>
                      <td className="px-4 py-3 text-xs text-slate-600">{log.date}<br />{log.time}</td>
                      <td className="px-4 py-3 text-xs font-semibold text-slate-900">{log.adminName}</td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        <span className="font-medium text-slate-800">{log.branchName}</span>
                        {log.officeLocation && log.officeLocation !== '-' ? <><br />{log.officeLocation}</> : null}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <span className="font-semibold text-slate-800">{log.action}</span>
                        <br /><span className="text-slate-500">{log.module}</span>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">{log.affectedRecord}</td>
                      <td className="px-4 py-3 text-center"><StatusBadge status={log.status || 'Success'} /></td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setInspectLog(log)}
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                          title="Inspect Previous vs New Values"
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Before / After Diff Inspector Modal */}
        {inspectLog && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
            <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <Activity className="h-5 w-5 text-blue-600" />
                  <h2 className="text-lg font-bold text-slate-900">Activity Snapshot — {inspectLog.activityId}</h2>
                </div>
                <button type="button" onClick={() => setInspectLog(null)}><X className="h-5 w-5 text-slate-400" /></button>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="mb-2 text-xs font-bold uppercase text-slate-500">Previous Value</p>
                  <pre className="overflow-x-auto whitespace-pre-wrap text-xs text-slate-700">
                    {JSON.stringify(inspectLog.oldValuesParsed ?? 'None', null, 2)}
                  </pre>
                </div>
                <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3">
                  <p className="mb-2 text-xs font-bold uppercase text-blue-700">New Value</p>
                  <pre className="overflow-x-auto whitespace-pre-wrap text-xs text-slate-800">
                    {JSON.stringify(inspectLog.newValuesParsed ?? 'None', null, 2)}
                  </pre>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </SuperAdminLayout>
  );
}

export default SuperAdminAuditLogsPage;
