const assert = require('node:assert/strict');
const { test } = require('node:test');
const sequelize = require('../src/config/db.config').default;
const { Employee, ProfileUpdateRequest, EmployeeHistory, AuditLog, User, initAllModels } = require('../src/models');
const profileService = require('../src/services/profile.service').default;
const notifications = require('../src/services/notification.service').default;
const { getDateOfBirthError } = require('../src/validators/profile.validator');
const { getTodayDateString } = require('../src/utils/dateUtils.util');

initAllModels();

test('DOB validation checks the calendar, future dates, and the exact eighteenth birthday', () => {
  const today = '2026-12-09';
  assert.equal(getDateOfBirthError('2008-12-09', today), null);
  assert.match(getDateOfBirthError('2008-12-10', today), /at least 18/);
  assert.match(getDateOfBirthError('2026-12-10', today), /future/);
  assert.match(getDateOfBirthError('2000-02-30', today), /valid date/);
  assert.match(getDateOfBirthError('09/12/2008', today), /valid date/);
  assert.equal(getDateOfBirthError('2008-02-29', '2026-03-01'), null);
  assert.match(getDateOfBirthError('2008-02-29', '2026-02-28'), /at least 18/);
});

function mockProfileStorage(t) {
  const employee = Employee.build({ id: 1, full_name: 'Test Employee', date_of_birth: '1998-01-01', phone: '123' });
  const transaction = { LOCK: { UPDATE: 'UPDATE' }, afterCommit() {} };
  const audit = [];
  const requests = [];
  t.mock.method(sequelize, 'transaction', async (work) => work(transaction));
  t.mock.method(Employee, 'findByPk', async () => employee);
  t.mock.method(Employee, 'findOne', async () => null);
  t.mock.method(User, 'findByPk', async () => null);
  t.mock.method(employee, 'save', async ({ transaction: tx }) => assert.equal(tx, transaction));
  t.mock.method(ProfileUpdateRequest, 'findAll', async () => requests);
  t.mock.method(ProfileUpdateRequest, 'findByPk', async (id) => requests.find((request) => request.id === id));
  t.mock.method(ProfileUpdateRequest, 'findOne', async () => requests.find((request) => request.status === 'Pending'));
  t.mock.method(ProfileUpdateRequest, 'create', async (values) => {
    const request = ProfileUpdateRequest.build({ ...values, id: requests.length + 1, createdAt: new Date() });
    t.mock.method(request, 'save', async ({ transaction: tx }) => assert.equal(tx, transaction));
    requests.push(request);
    return request;
  });
  t.mock.method(EmployeeHistory, 'create', async () => {});
  t.mock.method(AuditLog, 'create', async (values, options) => {
    audit.push({ ...values, transaction: options.transaction });
    return values;
  });
  t.mock.method(notifications, 'notifyAdmins', async () => {});
  t.mock.method(notifications, 'notifyEmployee', async () => {});
  const submit = (value, field = 'date_of_birth') => profileService.submitUpdateRequest(1, 2, {
    field_name: field, requested_value: value, reason: 'Correct employee records',
  });
  return { employee, audit, requests, submit, transaction };
}

test('DOB submission rejects invalid dates without creating a request', async (t) => {
  const { employee, requests, submit } = mockProfileStorage(t);
  const today = getTodayDateString();
  await assert.rejects(submit('2999-01-01'), /future/);
  await assert.rejects(submit(today), /at least 18/);
  await assert.rejects(submit('not a date'), /valid date/);
  assert.equal(requests.length, 0);
  assert.equal(employee.date_of_birth, '1998-01-01');
});

test('legacy pending requests with invalid DOBs can be rejected but cannot be approved', async (t) => {
  const { employee, submit } = mockProfileStorage(t);
  const request = await submit('1997-12-31');
  request.requested_value = getTodayDateString();

  await assert.rejects(profileService.reviewUpdateRequest(request.id, 3, 'Approved'), /at least 18/);
  assert.equal(request.status, 'Pending');
  assert.equal(employee.date_of_birth, '1998-01-01');
  await profileService.reviewUpdateRequest(request.id, 3, 'Rejected', 'Invalid DOB');
  assert.equal(request.status, 'Rejected');
});

test('DOB approval updates the employee, records an audit in the transaction, and preserves history dates', async (t) => {
  const { formatProfileValue, formatRequestDate } = await import(
    '../../employee_dashboard-frontend/src/modules/Profile/utils/profileDates.ts'
  );
  const { employee, audit, submit, transaction } = mockProfileStorage(t);
  const request = await submit('1997-12-31');
  assert.equal(request.employee_id, 1);
  assert.equal(request.status, 'Pending');
  assert.equal(request.reason, 'Correct employee records');
  assert.equal(employee.date_of_birth, '1998-01-01');
  assert.ok(request.createdAt instanceof Date);
  assert.deepEqual(await profileService.adminListUpdateRequests(), [request]);

  await profileService.reviewUpdateRequest(request.id, 3, 'Approved');
  assert.equal(employee.date_of_birth, '1997-12-31');
  assert.equal(request.status, 'Approved');
  assert.ok(request.reviewed_at instanceof Date);
  const approval = audit.find((entry) => entry.action === 'PROFILE_REQUEST_APPROVED');
  assert.equal(approval.transaction, transaction);
  assert.equal(JSON.parse(approval.old_values).date_of_birth, '1998-01-01');
  assert.equal(JSON.parse(approval.new_values).date_of_birth, '1997-12-31');
  await assert.rejects(profileService.reviewUpdateRequest(request.id, 3, 'Rejected', 'Duplicate'), /already been approved/);

  const { updateRequests: [history] } = await profileService.getMyProfile(1);
  assert.equal(formatProfileValue(history.field_name, history.current_value), '01/01/1998');
  assert.equal(formatProfileValue(history.field_name, history.requested_value), '31/12/1997');
  assert.equal(history.createdAt, request.createdAt);
  assert.equal(history.reviewed_at, request.reviewed_at);
  assert.equal(formatRequestDate('2026-12-08T20:00:00Z', 'Asia/Kolkata'), '09/12/2026');
});

test('rejection saves the remarks and leaves DOB unchanged; other profile fields still work', async (t) => {
  const { employee, submit } = mockProfileStorage(t);
  const request = await submit('1997-12-31');
  await profileService.reviewUpdateRequest(request.id, 3, 'Rejected', 'Proof required');
  assert.equal(employee.date_of_birth, '1998-01-01');
  assert.equal(request.status, 'Rejected');
  assert.equal(request.rejection_reason, 'Proof required');
  assert.ok(request.reviewed_at instanceof Date);

  const phoneRequest = await submit('456', 'phone');
  await profileService.reviewUpdateRequest(phoneRequest.id, 3, 'Approved');
  assert.equal(employee.phone, '456');
});
