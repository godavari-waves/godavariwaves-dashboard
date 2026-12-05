import { FormEvent, useCallback, useState } from 'react';
import { CalendarDays, Plus, Save, Settings, Trash2 } from 'lucide-react';
import SuperAdminLayout from '../layout/SuperAdminLayout';
import { LoadingSpinner } from '../../../components/common/UI';
import { useToast } from '../../../providers/ToastProvider';
import { useLiveSync } from '../../../hooks/useLiveSync';
import { extractApiError } from '../../../api/apiClient';
import superAdminApi, { BranchItem } from '../../../services/superAdminApi.service';

export function SuperAdminSettingsPage() {
  const { showToast } = useToast();
  const [companyName, setCompanyName] = useState('Godavari Wave Technologies Pvt. Ltd.');
  const [holidays, setHolidays] = useState<any[]>([]);
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [holidayForm, setHolidayForm] = useState({
    name: '',
    date: '',
    type: 'Company',
    branch_id: '',
    description: '',
  });

  const loadSettings = useCallback(async () => {
    try {
      const [res, brList] = await Promise.all([
        superAdminApi.getSettings(),
        superAdminApi.listBranches(),
      ]);
      const nameSetting = (res?.settings || []).find((s: any) => s.key === 'company_name');
      if (nameSetting?.value) setCompanyName(nameSetting.value);
      setHolidays(res?.holidays || []);
      setBranches(brList);
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useLiveSync(loadSettings);

  const handleSaveCompany = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await superAdminApi.updateSettings([
        { key: 'company_name', value: companyName, group: 'company', description: 'Official company name' },
      ]);
      showToast('Company-wide settings updated.', 'success');
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAddHoliday = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await superAdminApi.createHoliday({
        name: holidayForm.name,
        date: holidayForm.date,
        type: holidayForm.type,
        branch_id: holidayForm.branch_id ? Number(holidayForm.branch_id) : null,
        description: holidayForm.description,
      });
      setHolidayForm({ name: '', date: '', type: 'Company', branch_id: '', description: '' });
      showToast('Holiday created.', 'success');
      await loadSettings();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  const handleDeleteHoliday = async (id: number) => {
    try {
      await superAdminApi.deleteHoliday(id);
      showToast('Holiday deleted.', 'success');
      await loadSettings();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  return (
    <SuperAdminLayout>
      <div className="space-y-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h1 className="text-xl font-bold text-slate-900">Company-Wide Settings & Holiday Governance</h1>
          <p className="mt-1 text-sm text-slate-500">
            Configure organization identity and manage company-wide or branch-specific holidays.
          </p>
        </div>

        {loading ? (
          <LoadingSpinner label="Loading company settings..." />
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <form onSubmit={handleSaveCompany} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <Settings className="h-5 w-5 text-blue-600" />
                <h2 className="text-base font-bold text-slate-900">Organization Settings</h2>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Official Company Name</label>
                <input
                  required
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
              >
                <Save className="h-4 w-4" />
                {saving ? 'Saving...' : 'Save Organization Settings'}
              </button>
            </form>

            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <CalendarDays className="h-5 w-5 text-blue-600" />
                <h2 className="text-base font-bold text-slate-900">Add Holiday (Company or Branch-Wise)</h2>
              </div>
              <form onSubmit={handleAddHoliday} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  required
                  placeholder="Holiday Name"
                  value={holidayForm.name}
                  onChange={(e) => setHolidayForm({ ...holidayForm, name: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  required
                  type="date"
                  value={holidayForm.date}
                  onChange={(e) => setHolidayForm({ ...holidayForm, date: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <select
                  value={holidayForm.branch_id}
                  onChange={(e) => setHolidayForm({ ...holidayForm, branch_id: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">All Branches (Company-wide)</option>
                  {branches.map((b) => (
                    <option key={b.id} value={String(b.id)}>{b.name}</option>
                  ))}
                </select>
                <button type="submit" className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">
                  <Plus className="h-4 w-4" /> Add Holiday
                </button>
              </form>

              <div className="max-h-64 divide-y divide-slate-100 overflow-y-auto pt-2">
                {holidays.map((h) => (
                  <div key={h.id} className="flex items-center justify-between py-2.5 text-sm">
                    <div>
                      <p className="font-semibold text-slate-800">{h.name}</p>
                      <p className="text-xs text-slate-500">
                        {h.date} • {h.branch_id ? branches.find((b) => Number(b.id) === Number(h.branch_id))?.name || `Branch #${h.branch_id}` : 'All Branches'}
                      </p>
                    </div>
                    <button type="button" onClick={() => void handleDeleteHoliday(h.id)} className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </SuperAdminLayout>
  );
}

export default SuperAdminSettingsPage;
