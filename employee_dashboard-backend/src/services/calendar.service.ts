import { Op } from 'sequelize';
import { Holiday, CalendarEvent, Employee, LeaveRequest, LeaveType } from '../models';
import { AppError } from '../utils/appError.util';
import emitHrmsSync from '../utils/syncEmitter.util';
import auditLogService from './auditLog.service';

export class CalendarService {
  public async getUnifiedEvents(params: {
    startDate: string;
    endDate: string;
    employeeId?: number | null;
    departmentId?: number | null;
    branchId?: number | null;
    isAdmin?: boolean;
  }) {
    const { startDate, endDate, employeeId, departmentId, branchId, isAdmin } = params;

    const empWhere: Record<string, unknown> = {
      employment_status: 'Active',
      is_deleted: false,
      date_of_birth: { [Op.ne]: null },
    };
    if (branchId) empWhere.branch_id = branchId;

    const [holidays, events, employeesWithDob, approvedLeaves] = await Promise.all([
      Holiday.findAll({
        where: {
          date: { [Op.between]: [startDate, endDate] },
          ...(branchId ? { [Op.or]: [{ branch_id: null }, { branch_id: branchId }] } : {}),
        },
        order: [['date', 'ASC']],
      }),
      CalendarEvent.findAll({
        where: {
          start_date: { [Op.lte]: endDate },
          end_date: { [Op.gte]: startDate },
          ...(!isAdmin
            ? {
                [Op.or]: [
                  { department_id: null },
                  ...(departmentId ? [{ department_id: departmentId }] : []),
                ],
              }
            : {}),
        },
        order: [['start_date', 'ASC']],
      }),
      Employee.findAll({
        where: empWhere,
        attributes: ['id', 'full_name', 'date_of_birth'],
      }),
      LeaveRequest.findAll({
        where: {
          status: 'Approved',
          start_date: { [Op.lte]: endDate },
          end_date: { [Op.gte]: startDate },
          ...(!isAdmin && employeeId ? { employee_id: employeeId } : {}),
        },
        include: [
          {
            model: Employee,
            as: 'employee',
            where: branchId ? { branch_id: branchId } : undefined,
            attributes: ['id', 'full_name', 'branch_id'],
          },
          { model: LeaveType, as: 'leaveType', attributes: ['id', 'name', 'code'] },
        ],
      }),
    ]);

    const startYear = parseInt(startDate.slice(0, 4), 10) || new Date().getFullYear();
    const endYear = parseInt(endDate.slice(0, 4), 10) || startYear;
    const years = startYear === endYear ? [startYear] : [startYear, endYear];

    const birthdayItems: Array<Record<string, unknown>> = [];
    for (const emp of employeesWithDob) {
      if (!emp.date_of_birth) continue;
      const md = emp.date_of_birth.slice(5);
      for (const y of years) {
        const bDate = `${y}-${md}`;
        if (bDate >= startDate && bDate <= endDate) {
          birthdayItems.push({
            id: `birthday-${emp.id}-${y}`,
            title: `${emp.full_name}'s Birthday`,
            category: 'Birthday',
            startDate: bDate,
            endDate: bDate,
            isAllDay: true,
            description: `Wish ${emp.full_name} a Happy Birthday!`,
          });
        }
      }
    }

    const holidayItems = holidays.map((h) => ({
      id: `holiday-${h.id}`,
      rawId: h.id,
      title: h.name,
      category: `${h.type} Holiday`,
      holidayType: h.type,
      startDate: h.date,
      endDate: h.date,
      isAllDay: true,
      description: h.description || `${h.type} Holiday`,
    }));

    const eventItems = events.map((e) => ({
      id: `event-${e.id}`,
      rawId: e.id,
      title: e.title,
      category: e.event_type,
      startDate: e.start_date,
      endDate: e.end_date,
      startTime: e.start_time,
      endTime: e.end_time,
      location: e.location,
      isAllDay: e.is_all_day,
      description: e.description || '',
    }));

    const leaveItems = approvedLeaves.map((l) => {
      const emp = l.get('employee') as Employee | undefined;
      const lt = l.get('leaveType') as LeaveType | undefined;
      return {
        id: `leave-${l.id}`,
        rawId: l.id,
        title: `${emp?.full_name || 'Employee'} - ${lt?.name || 'Approved Leave'}`,
        category: 'Approved Leave',
        startDate: l.start_date,
        endDate: l.end_date,
        isAllDay: true,
        description: l.reason,
      };
    });

    return [...holidayItems, ...eventItems, ...birthdayItems, ...leaveItems].sort((a, b) =>
      String(a.startDate).localeCompare(String(b.startDate))
    );
  }

  public async createEvent(
    adminUserId: number,
    dto: {
      title: string;
      description?: string;
      event_type?: 'Holiday' | 'Meeting' | 'Birthday' | 'Company Event' | 'Activity' | 'Training';
      start_date: string;
      end_date?: string;
      start_time?: string;
      end_time?: string;
      location?: string;
      department_id?: number | null;
      is_all_day?: boolean;
    }
  ) {
    if (!dto.title?.trim() || !dto.start_date) {
      throw new AppError('Event title and start date are required.', 400);
    }
    const created = await CalendarEvent.create({
      title: dto.title.trim(),
      description: dto.description?.trim() || null,
      event_type: dto.event_type || 'Company Event',
      start_date: dto.start_date,
      end_date: dto.end_date || dto.start_date,
      start_time: dto.start_time || null,
      end_time: dto.end_time || null,
      location: dto.location || null,
      department_id: dto.department_id ?? null,
      created_by: adminUserId,
      is_all_day: dto.is_all_day ?? false,
    });
    emitHrmsSync('all', 'CALENDAR_EVENT_CREATED', { eventId: created.id });
    return created;
  }

  public async deleteEvent(id: number) {
    const deleted = await CalendarEvent.destroy({ where: { id } });
    if (!deleted) throw new AppError('Calendar event not found.', 404);
    emitHrmsSync('all', 'CALENDAR_EVENT_DELETED', { eventId: id });
    return { deleted: true };
  }

  public async listHolidays(year?: number, branchId?: number | null) {
    const where: Record<string, unknown> = {};
    if (year) where.year = year;
    if (branchId) {
      where[Op.or as unknown as string] = [{ branch_id: null }, { branch_id: branchId }];
    }
    return Holiday.findAll({ where, order: [['date', 'ASC']] });
  }

  public async createHoliday(
    dto: {
      name: string;
      date: string;
      branch_id?: number | null;
      type?: 'National' | 'Festival' | 'Company' | 'Optional';
      description?: string;
      is_optional?: boolean;
    },
    actorUserId?: number,
    enforcedBranchId?: number | null
  ) {
    if (!dto.name?.trim() || !dto.date) {
      throw new AppError('Holiday name and date are required.', 400);
    }
    const branchId = enforcedBranchId !== undefined ? enforcedBranchId : dto.branch_id ?? null;
    const dup = await Holiday.findOne({ where: { date: dto.date, branch_id: branchId } });
    if (dup) {
      throw new AppError(`A holiday already exists for ${dto.date} in this scope.`, 409);
    }
    const year = parseInt(dto.date.slice(0, 4), 10) || new Date().getFullYear();
    const created = await Holiday.create({
      branch_id: branchId,
      name: dto.name.trim(),
      date: dto.date,
      type: dto.type || 'Company',
      description: dto.description?.trim() || null,
      is_optional: dto.is_optional ?? dto.type === 'Optional',
      year,
    });
    if (actorUserId) {
      await auditLogService.log({
        userId: actorUserId,
        action: 'CREATE_HOLIDAY',
        entityType: 'Holiday',
        entityId: created.id,
        module: 'Holidays',
        affectedRecord: `${created.name} (${created.date})`,
        branchId,
        newValues: created.toJSON(),
      });
    }
    emitHrmsSync('all', 'HOLIDAY_CREATED', { holidayId: created.id, ...(branchId ? { branchId } : {}) });
    return created;
  }

  public async deleteHoliday(id: number, actorUserId?: number, branchScopeId?: number | null) {
    const holiday = await Holiday.findByPk(id);
    if (!holiday) throw new AppError('Holiday not found.', 404);
    if (branchScopeId && holiday.branch_id !== branchScopeId) {
      throw new AppError('Forbidden: Admins can only delete holidays belonging to their own branch.', 403);
    }
    const snapshot = holiday.toJSON();
    await holiday.destroy();
    if (actorUserId) {
      await auditLogService.log({
        userId: actorUserId,
        action: 'DELETE_HOLIDAY',
        entityType: 'Holiday',
        entityId: id,
        module: 'Holidays',
        affectedRecord: `${snapshot.name} (${snapshot.date})`,
        branchId: snapshot.branch_id ?? null,
        oldValues: snapshot,
      });
    }
    emitHrmsSync('all', 'HOLIDAY_DELETED', {
      holidayId: id,
      ...(snapshot.branch_id ? { branchId: snapshot.branch_id } : {}),
    });
    return { deleted: true };
  }
}

export default new CalendarService();
