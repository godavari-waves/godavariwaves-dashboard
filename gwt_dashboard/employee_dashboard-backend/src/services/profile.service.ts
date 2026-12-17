import sequelize from '../config/db.config';
import { Op } from 'sequelize';
import {
  Employee,
  Department,
  Designation,
  User,
  Role,
  ProfileUpdateRequest,
  EmployeeHistory,
} from '../models';
import { AppError } from '../utils/appError.util';
import notificationService from './notification.service';
import auditLogService from './auditLog.service';
import emitHrmsSync from '../utils/syncEmitter.util';
import { getDateOfBirthError, SubmitProfileUpdateRequestDto } from '../validators/profile.validator';
import { OFFICE_TIMEZONE } from '../utils/dateUtils.util';

// Protected fields that employees CANNOT directly edit (must go through Admin or are immutable)
const PROTECTED_FIELDS = new Set([
  'id',
  'user_id',
  'employee_code',
  'role_id',
  'department_id',
  'designation_id',
  'salary',
  'dashboard_access',
  'is_active',
]);

// Fields permitted for Profile Update Request workflow
const REQUESTABLE_PROFILE_FIELDS: Record<string, string> = {
  full_name: 'Full Name',
  phone: 'Phone Number',
  personal_email: 'Personal Email',
  address: 'Residential Address',
  emergency_contact_name: 'Emergency Contact Name',
  emergency_contact_phone: 'Emergency Contact Phone',
  date_of_birth: 'Date of Birth',
  bio: 'Bio',
  skills: 'Skills',
  company_email: 'Company Email',
  gender: 'Gender',
  joining_date: 'Joining Date',
  employment_type: 'Employment Type',
  employment_status: 'Employment Status',
  department: 'Department',
  designation: 'Designation',
  reporting_manager_name: 'Reporting Manager',
};

export class ProfileService {
  public async getMyProfile(employeeId: number) {
    const employee = await Employee.findByPk(employeeId, {
      attributes: { exclude: ['salary'] },
      include: [
        { model: Department, as: 'department' },
        { model: Designation, as: 'designation' },
        { model: Employee, as: 'reportingManager', attributes: ['id', 'employee_code', 'full_name', 'company_email'] },
        {
          model: User,
          as: 'user',
          attributes: ['id', 'email', 'dashboard_access', 'is_active', 'last_login_at'],
          include: [{ model: Role, as: 'role', attributes: ['id', 'name'] }],
        },
      ],
    });
    if (!employee) throw new AppError('Employee profile not found.', 404);

    const requests = await ProfileUpdateRequest.findAll({
      where: { employee_id: employeeId },
      order: [['createdAt', 'DESC']],
    });

    return {
      profile: employee,
      updateRequests: requests,
      officeTimeZone: OFFICE_TIMEZONE,
      requestableFields: Object.entries(REQUESTABLE_PROFILE_FIELDS).map(([key, label]) => ({
        key,
        label,
      })),
    };
  }

  public async updateProfilePicture(employeeId: number, userId: number, pictureUrl: string) {
    const emp = await Employee.findByPk(employeeId);
    if (!emp) throw new AppError('Employee not found.', 404);
    emp.profile_picture = pictureUrl;
    await emp.save();

    await auditLogService.log({
      userId,
      action: 'UPDATE_PROFILE_PICTURE',
      entityType: 'Employee',
      entityId: employeeId,
    });
    emitHrmsSync('employee', 'AVATAR_UPDATED', { employeeId });
    return { profile_picture: pictureUrl };
  }

  public async submitUpdateRequest(
    employeeId: number,
    userId: number,
    dto: SubmitProfileUpdateRequestDto
  ) {
    const field = typeof dto?.field_name === 'string' ? dto.field_name.trim() : '';
    const requestedValue = typeof dto?.requested_value === 'string' ? dto.requested_value.trim() : '';
    const reason = typeof dto?.reason === 'string' ? dto.reason.trim() : '';
    if (!field || !requestedValue || !reason) {
      throw new AppError('Field name, requested new value, and reason are required.', 400);
    }

    if (PROTECTED_FIELDS.has(field) || !Object.hasOwn(REQUESTABLE_PROFILE_FIELDS, field)) {
      throw new AppError(
        `Field "${field}" is protected or cannot be requested through employee self-service. Please contact HR.`,
        403
      );
    }

    const { emp, reqRecord } = await sequelize.transaction(async (t) => {
      const emp = await Employee.findByPk(employeeId, { transaction: t, lock: t.LOCK.UPDATE });
      if (!emp) throw new AppError('Employee not found.', 404);

      if (field === 'date_of_birth') {
        const error = getDateOfBirthError(requestedValue);
        if (error) throw new AppError(error, 400);
        if (requestedValue === emp.date_of_birth) {
          throw new AppError('Choose a date of birth different from your current one.', 400);
        }
      }
    if (field === 'joining_date') {
      const parsed = new Date(`${requestedValue}T00:00:00Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(requestedValue) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== requestedValue) {
        throw new AppError('Enter a valid joining date.', 400);
      }
    }

      const existingPending = await ProfileUpdateRequest.findOne({
        where: { employee_id: employeeId, field_name: field, status: 'Pending' },
        transaction: t,
      });
      if (existingPending) {
        throw new AppError(`You already have a pending update request for ${REQUESTABLE_PROFILE_FIELDS[field]}.`, 409);
      }

      const relatedValue = field === 'department'
        ? (emp.department_id ? (await Department.findByPk(emp.department_id, { transaction: t }))?.name : '') || ''
        : field === 'designation'
          ? (emp.designation_id ? (await Designation.findByPk(emp.designation_id, { transaction: t }))?.title : '') || ''
          : null;
      const currentValue = relatedValue ?? String((emp as unknown as Record<string, unknown>)[field] ?? '');
      const reqRecord = await ProfileUpdateRequest.create({
        employee_id: employeeId,
        field_name: field,
        current_value: field === 'date_of_birth' ? emp.date_of_birth ?? null : currentValue || 'Not Set',
        requested_value: requestedValue,
        reason,
        status: 'Pending',
      }, { transaction: t });
      return { emp, reqRecord };
    });

    await notificationService.notifyAdmins(
      'Profile',
      'New Profile Update Request',
      `${emp.full_name} requested to update ${REQUESTABLE_PROFILE_FIELDS[field]}.`,
      '/admin/profile-requests',
      emp.branch_id ?? null
    );

    await auditLogService.log({
      userId,
      action: 'SUBMIT_PROFILE_UPDATE_REQUEST',
      entityType: 'ProfileUpdateRequest',
      entityId: reqRecord.id,
      module: 'Profile Requests',
      affectedRecord: `${emp.full_name} (${field})`,
      branchId: emp.branch_id ?? null,
      newValues: { field, requestedValue: dto.requested_value },
    });

    emitHrmsSync('employee', 'PROFILE_REQUEST_SUBMITTED', {
      employeeId,
      branchId: emp.branch_id ?? null,
      requestId: reqRecord.id,
    });
    return reqRecord;
  }

  public async adminListUpdateRequests(status?: string, branchId?: number | null) {
    const where: Record<string, unknown> = {};
    if (status && status !== 'All') where.status = status;

    return ProfileUpdateRequest.findAll({
      where,
      include: [
        {
          model: Employee,
          as: 'employee',
          where: branchId ? { branch_id: branchId, is_deleted: false } : undefined,
          attributes: ['id', 'employee_code', 'full_name', 'company_email', 'branch_id', 'profile_picture'],
          include: [{ model: Department, as: 'department', attributes: ['id', 'name'] }],
        },
      ],
      order: [['createdAt', 'DESC']],
    });
  }

  public async reviewUpdateRequest(
    requestId: number,
    adminUserId: number,
    action: 'Approved' | 'Rejected',
    rejectionReason?: string,
    branchIdScope?: number | null
  ) {
    const { reqRecord, emp, reviewAudit, auditWritten } = await sequelize.transaction(async (t) => {
      const reqRecord = await ProfileUpdateRequest.findByPk(requestId, { transaction: t, lock: t.LOCK.UPDATE });
      if (!reqRecord) throw new AppError('Profile update request not found.', 404);
      const emp = await Employee.findByPk(reqRecord.employee_id, { transaction: t, lock: t.LOCK.UPDATE });
      if (!emp) throw new AppError('Employee not found.', 404);
      if (branchIdScope && Number(emp.branch_id) !== Number(branchIdScope)) {
        throw new AppError('Forbidden: Cannot review profile request from another branch.', 403);
      }
      if (reqRecord.status !== 'Pending') {
        throw new AppError(`Request has already been ${reqRecord.status.toLowerCase()}.`, 400);
      }
      if (action === 'Rejected' && (typeof rejectionReason !== 'string' || !rejectionReason.trim())) {
        throw new AppError('Please enter a rejection reason.', 400);
      }

      const approvingDob = action === 'Approved' && reqRecord.field_name === 'date_of_birth';
      const previousDob = emp.date_of_birth ?? null;
      if (approvingDob) {
        const error = getDateOfBirthError(reqRecord.requested_value);
        if (error) throw new AppError(error, 400);
      }

      reqRecord.status = action;
      reqRecord.reviewed_by = adminUserId;
      reqRecord.reviewed_at = new Date();
      reqRecord.rejection_reason = action === 'Rejected' ? rejectionReason!.trim() : null;
      await reqRecord.save({ transaction: t });

      if (action === 'Approved' && Object.hasOwn(REQUESTABLE_PROFILE_FIELDS, reqRecord.field_name)) {
        if (reqRecord.field_name === 'full_name') {
          const parts = reqRecord.requested_value.trim().split(/\s+/);
          emp.first_name = parts[0] || emp.first_name;
          emp.last_name = parts.slice(1).join(' ') || emp.last_name;
          emp.full_name = reqRecord.requested_value.trim();
        } else if (reqRecord.field_name === 'company_email') {
          const email = reqRecord.requested_value.trim().toLowerCase();
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            throw new AppError('Requested company email is invalid.', 400);
          }
          const duplicate = await User.findOne({ where: { email, id: { [Op.ne]: emp.user_id } }, transaction: t });
          if (duplicate) throw new AppError('Requested company email is already in use.', 409);
          emp.company_email = email;
          const user = await User.findByPk(emp.user_id, { transaction: t, lock: t.LOCK.UPDATE });
          if (user) {
            user.email = email;
            await user.save({ transaction: t });
          }
        } else if (reqRecord.field_name === 'department') {
          const department = await Department.findOne({ where: { name: reqRecord.requested_value.trim(), branch_id: emp.branch_id }, transaction: t });
          if (!department) throw new AppError(`Department "${reqRecord.requested_value}" does not exist.`, 400);
          emp.department_id = department.id;
          emp.designation_id = null;
        } else if (reqRecord.field_name === 'designation') {
          if (!emp.department_id) throw new AppError('Assign a department before requesting a designation.', 400);
          const designation = await Designation.findOne({ where: { title: reqRecord.requested_value.trim(), department_id: emp.department_id }, transaction: t });
          if (!designation) throw new AppError(`Designation "${reqRecord.requested_value}" does not exist for the employee's department.`, 400);
          emp.designation_id = designation.id;
        } else {
          (emp as unknown as Record<string, unknown>)[reqRecord.field_name] = reqRecord.requested_value;
        }
        await emp.save({ transaction: t });

        await EmployeeHistory.create(
          {
            employee_id: emp.id,
            event_type: 'ProfileUpdated',
            title: `Profile Field Updated: ${REQUESTABLE_PROFILE_FIELDS[reqRecord.field_name]}`,
            description: `Approved profile change requested by employee.`,
            old_value: approvingDob ? previousDob ?? '' : reqRecord.current_value || '',
            new_value: reqRecord.requested_value,
            performed_by: adminUserId,
          },
          { transaction: t }
        );
      }

      const reviewAudit = {
        userId: adminUserId,
        action: `PROFILE_REQUEST_${action.toUpperCase()}`,
        entityType: 'ProfileUpdateRequest',
        entityId: reqRecord.id,
        module: 'Profile Requests',
        affectedRecord: `${emp.full_name} (${reqRecord.field_name})`,
        branchId: emp.branch_id ?? null,
        oldValues: approvingDob ? { date_of_birth: previousDob } : undefined,
        newValues: {
          status: action,
          rejectionReason,
          ...(approvingDob ? { date_of_birth: reqRecord.requested_value } : {}),
        },
      };
      if (approvingDob) await auditLogService.log(reviewAudit, t);
      return { reqRecord, emp, reviewAudit, auditWritten: approvingDob };
    });

    await notificationService.notifyEmployee(
      reqRecord.employee_id,
      'Profile',
      `Profile Update ${action}`,
      action === 'Approved'
        ? `Your request to update ${REQUESTABLE_PROFILE_FIELDS[reqRecord.field_name] || reqRecord.field_name} has been approved.`
        : `Your profile update request was rejected. Reason: ${rejectionReason}`,
      '/employee/profile'
    );

    if (!auditWritten) await auditLogService.log(reviewAudit);

    emitHrmsSync('employee', `PROFILE_${action.toUpperCase()}`, {
      employeeId: reqRecord.employee_id,
      branchId: emp.branch_id ?? null,
      requestId: reqRecord.id,
    });
    return reqRecord;
  }
}

export default new ProfileService();
