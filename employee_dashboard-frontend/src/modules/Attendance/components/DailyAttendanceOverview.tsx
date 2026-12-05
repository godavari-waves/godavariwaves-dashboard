import { useState } from 'react';
import { apiClient, extractApiError } from '../../../api/apiClient';
import { StatusBadge } from '../../../components/common/UI';
import { formatLateDuration, formatReportWorkingHours } from '../../../helpers/attendance.helper';
import { useLiveSync } from '../../../hooks/useLiveSync';
import type { AdminAttendanceReportResponse } from '../types/attendance.types';
import { useWorkingHoursClock } from '../hooks/useWorkingHoursClock';

export function DailyAttendanceOverview({ superAdmin = false, branchId }: {
  superAdmin?: boolean;
  branchId?: number;
}) {
  const [report, setReport] = useState<AdminAttendanceReportResponse | null>(null);
  const [error, setError] = useState('');
  const now = useWorkingHoursClock(Boolean(report?.rows.some((row) => row.workingTimerStartedAt)));

  useLiveSync(async () => {
    try {
      const route = superAdmin ? '/super-admin/attendance' : '/attendance/admin/report';
      const { data } = await apiClient.get<{ data: AdminAttendanceReportResponse }>(route, {
        params: superAdmin ? { branchId } : undefined,
      });
      setReport(data.data);
      setError('');
    } catch (err) {
      setError(extractApiError(err, 'Unable to load today’s attendance.'));
    }
  });

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">Today’s Attendance</h2>
      {error && <p className="mt-3 text-sm text-rose-700" role="alert">{error}</p>}
      {!report && !error && <p className="mt-3 text-sm text-slate-500" role="status">Loading attendance…</p>}
      {report?.rows.length === 0 && <p className="mt-3 text-sm text-slate-500">No attendance records today.</p>}
      {report && report.rows.length > 0 && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full whitespace-nowrap text-left text-xs">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                {['Employee', 'Date', 'Morning In', 'Afternoon In', 'Afternoon Out', 'Evening Out', 'Working Hours', 'Late Duration', 'Status'].map((label) => (
                  <th key={label} scope="col" className="px-3 py-2">{label}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {report.rows.map((row) => (
                <tr key={`${row.employee.id}-${row.date}`}>
                  <th scope="row" className="px-3 py-2 font-medium">{row.employee.firstName} {row.employee.lastName}</th>
                  <td className="px-3 py-2">{row.dateFormatted || row.date}</td>
                  <td className="px-3 py-2">{row.loginTime || '—'}</td>
                  <td className="px-3 py-2">{row.afternoonClockIn || '—'}</td>
                  <td className="px-3 py-2">{row.afternoonClockOut || '—'}</td>
                  <td className="px-3 py-2">{row.logoutTime || '—'}</td>
                  <td className="px-3 py-2">{formatReportWorkingHours(row, now)}</td>
                  <td className="px-3 py-2">{formatLateDuration(row.lateMinutes)}</td>
                  <td className="px-3 py-2"><StatusBadge status={row.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
