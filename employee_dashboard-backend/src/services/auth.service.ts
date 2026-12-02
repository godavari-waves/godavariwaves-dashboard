import crypto from 'crypto';
import { User, Role, Permission, Employee, Department, Designation } from '../models';
import { AppError } from '../utils/appError.util';
import { comparePassword, hashPassword } from '../utils/password.util';
import {
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
  JwtUserPayload,
} from '../utils/jwt.util';
import { validateLoginEmail, validateLoginPassword } from '../validators/auth.validator';
import auditLogService from './auditLog.service';

const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOGIN_LOCK_WINDOW_MS = 15 * 60 * 1000;

interface FailedAttemptState {
  count: number;
  firstAttemptAt: number;
  lockedUntil?: number;
}

const failedLoginTracker = new Map<string, FailedAttemptState>();

export class AuthService {
  private buildSafeUserResponse(user: User) {
    const roleObj = user.get('role') as (Role & { permissions?: Permission[] }) | undefined;
    const empObj = user.get('employee') as
      | (Employee & { department?: Department; designation?: Designation; reportingManager?: Employee })
      | undefined;

    const permissions = (roleObj?.permissions || []).map((p) => p.name);

    return {
      id: user.id,
      email: user.email,
      role: roleObj?.name || 'Employee',
      roleId: user.role_id,
      dashboardAccess: user.dashboard_access,
      isActive: user.is_active,
      lastLoginAt: user.last_login_at,
      permissions,
      employee: empObj
        ? {
            id: empObj.id,
            employeeCode: empObj.employee_code,
            firstName: empObj.first_name,
            lastName: empObj.last_name,
            fullName: empObj.full_name,
            companyEmail: empObj.company_email,
            phone: empObj.phone,
            profilePicture: empObj.profile_picture,
            departmentId: empObj.department_id,
            departmentName: empObj.department?.name || null,
            designationId: empObj.designation_id,
            designationTitle: empObj.designation?.title || null,
            reportingManagerId: empObj.reporting_manager_id,
            reportingManagerName: empObj.reportingManager?.full_name || null,
            joiningDate: empObj.joining_date,
            employmentType: empObj.employment_type,
            employmentStatus: empObj.employment_status,
          }
        : null,
    };
  }

  private async loadFullUser(where: Record<string, unknown>) {
    return User.findOne({
      where,
      include: [
        { model: Role, as: 'role', include: [{ model: Permission, as: 'permissions' }] },
        {
          model: Employee,
          as: 'employee',
          include: [
            { model: Department, as: 'department' },
            { model: Designation, as: 'designation' },
            { model: Employee, as: 'reportingManager', attributes: ['id', 'full_name', 'employee_code'] },
          ],
        },
      ],
    });
  }

  private recordFailedAttempt(
    key: string,
    email: string,
    reason: string,
    userId: number | null,
    portal?: string,
    ipAddress?: string,
    userAgent?: string
  ): void {
    const now = Date.now();
    const existing = failedLoginTracker.get(key);
    let nextState: FailedAttemptState;
    if (!existing || now - existing.firstAttemptAt > LOGIN_LOCK_WINDOW_MS) {
      nextState = { count: 1, firstAttemptAt: now };
    } else {
      const count = existing.count + 1;
      nextState = {
        count,
        firstAttemptAt: existing.firstAttemptAt,
        lockedUntil: count >= MAX_FAILED_LOGIN_ATTEMPTS ? now + LOGIN_LOCK_WINDOW_MS : undefined,
      };
    }
    failedLoginTracker.set(key, nextState);

    void auditLogService.log({
      userId,
      action: nextState.lockedUntil ? 'LOGIN_LOCKED' : 'LOGIN_FAILED',
      entityType: 'User',
      entityId: userId,
      newValues: {
        email,
        reason,
        attemptCount: nextState.count,
        portal: portal || 'auto',
      },
      ipAddress,
      userAgent,
    });
  }

  public async login(
    email: string,
    password: string,
    portal?: 'admin' | 'employee',
    ipAddress?: string,
    userAgent?: string
  ) {
    const emailErr = validateLoginEmail(email);
    if (emailErr) {
      throw new AppError(emailErr, 400);
    }
    const passErr = validateLoginPassword(password);
    if (passErr) {
      throw new AppError(passErr, 400);
    }

    const normalizedEmail = email.trim().toLowerCase();
    const trackerKey = `${normalizedEmail}:${ipAddress || 'unknown'}`;
    const currentAttempt = failedLoginTracker.get(trackerKey);
    if (currentAttempt?.lockedUntil && Date.now() < currentAttempt.lockedUntil) {
      const minutesLeft = Math.ceil((currentAttempt.lockedUntil - Date.now()) / 60000);
      await auditLogService.log({
        userId: null,
        action: 'LOGIN_FAILED',
        entityType: 'User',
        entityId: null,
        newValues: { email: normalizedEmail, reason: 'Account temporarily locked', portal: portal || 'auto' },
        ipAddress,
        userAgent,
      });
      throw new AppError(
        `Too many failed login attempts. Please try again in ${minutesLeft} minute(s).`,
        429
      );
    }

    const user = await this.loadFullUser({ email: normalizedEmail });

    if (!user) {
      this.recordFailedAttempt(trackerKey, normalizedEmail, 'Invalid email', null, portal, ipAddress, userAgent);
      throw new AppError('Invalid company email or password.', 401);
    }

    if (!user.is_active) {
      this.recordFailedAttempt(trackerKey, normalizedEmail, 'Account inactive or access disabled', user.id, portal, ipAddress, userAgent);
      throw new AppError('Dashboard access is disabled or your account has been deactivated. Contact HR/Admin.', 403);
    }

    const linkedEmployee = user.get('employee') as Employee | undefined;
    if (linkedEmployee && (linkedEmployee.is_deleted || linkedEmployee.employment_status === 'Inactive' || linkedEmployee.employment_status === 'Terminated')) {
      this.recordFailedAttempt(trackerKey, normalizedEmail, 'Employee account inactive', user.id, portal, ipAddress, userAgent);
      throw new AppError('Your employee account is inactive. Login is not permitted.', 403);
    }

    const isPasswordValid = await comparePassword(password, user.password_hash);
    if (!isPasswordValid) {
      this.recordFailedAttempt(trackerKey, normalizedEmail, 'Incorrect password', user.id, portal, ipAddress, userAgent);
      throw new AppError('Invalid company email or password.', 401);
    }

    const safeUser = this.buildSafeUserResponse(user);

    if (portal === 'admin' && safeUser.dashboardAccess === 'employee') {
      this.recordFailedAttempt(trackerKey, normalizedEmail, 'No admin dashboard access', user.id, portal, ipAddress, userAgent);
      throw new AppError('You do not have Admin Dashboard access. Please use Employee Login.', 403);
    }
    if (portal === 'employee' && safeUser.dashboardAccess === 'admin') {
      this.recordFailedAttempt(trackerKey, normalizedEmail, 'Restricted to admin dashboard', user.id, portal, ipAddress, userAgent);
      throw new AppError('This account is restricted to Admin Dashboard access.', 403);
    }

    failedLoginTracker.delete(trackerKey);

    const loginTimestamp = Date.now();
    const sessionId = crypto.randomUUID();
    const jwtPayload: JwtUserPayload = {
      userId: user.id,
      employeeId: safeUser.employee?.id ?? null,
      email: user.email,
      role: safeUser.role,
      dashboardAccess: user.dashboard_access,
      permissions: safeUser.permissions,
      loginTimestamp,
      sessionId,
    };

    const accessToken = generateAccessToken(jwtPayload);
    const refreshToken = generateRefreshToken(jwtPayload);

    user.last_login_at = new Date(loginTimestamp);
    user.active_session_id = sessionId;
    user.refresh_token_hash = await hashPassword(refreshToken);
    await user.save();

    await auditLogService.log({
      userId: user.id,
      action: 'LOGIN',
      entityType: 'User',
      entityId: user.id,
      newValues: { email: user.email, role: safeUser.role, portal: portal || 'auto' },
      ipAddress,
      userAgent,
    });

    return {
      accessToken,
      refreshToken,
      user: safeUser,
    };
  }

  public async getCurrentUser(userId: number) {
    const user = await this.loadFullUser({ id: userId });
    if (!user) throw new AppError('User not found.', 404);
    return this.buildSafeUserResponse(user);
  }

  public async refreshToken(token: string) {
    if (!token) throw new AppError('Refresh token is required.', 400);
    let decoded: JwtUserPayload;
    try {
      decoded = verifyRefreshToken(token);
    } catch {
      throw new AppError('Invalid or expired refresh token.', 401);
    }

    const user = await this.loadFullUser({ id: decoded.userId });
    if (!user || !user.is_active || !user.refresh_token_hash) {
      throw new AppError('Session has expired. Please log in again.', 401);
    }

    const valid = await comparePassword(token, user.refresh_token_hash);
    if (!valid) {
      throw new AppError('Refresh token mismatch.', 401);
    }

    if (user.active_session_id && decoded.sessionId && decoded.sessionId !== user.active_session_id) {
      throw new AppError(
        'Your session has expired because you logged in from another device. Please log in again.',
        401
      );
    }

    const safeUser = this.buildSafeUserResponse(user);
    const jwtPayload: JwtUserPayload = {
      userId: user.id,
      employeeId: safeUser.employee?.id ?? null,
      email: user.email,
      role: safeUser.role,
      dashboardAccess: user.dashboard_access,
      permissions: safeUser.permissions,
      loginTimestamp: decoded.loginTimestamp,
      sessionId: user.active_session_id || decoded.sessionId,
    };

    const accessToken = generateAccessToken(jwtPayload);
    return { accessToken, user: safeUser };
  }

  public async logout(userId: number, ipAddress?: string) {
    await User.update(
      { refresh_token_hash: null, active_session_id: null },
      { where: { id: userId } }
    );
    await auditLogService.log({
      userId,
      action: 'LOGOUT',
      entityType: 'User',
      entityId: userId,
      ipAddress,
    });
    return { loggedOut: true };
  }

  public async forgotPassword(email: string) {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await User.findOne({ where: { email: normalizedEmail } });
    if (!user) {
      // Prevent account enumeration
      return {
        message: 'If an account matches this email, password reset instructions have been initiated.',
      };
    }

    const resetToken = crypto.randomBytes(24).toString('hex');
    user.reset_token = resetToken;
    user.reset_token_expires = new Date(Date.now() + 60 * 60 * 1000); // 1 hour
    await user.save();

    return {
      message: 'Password reset instructions have been initiated. Contact Admin if you need immediate reset.',
    };
  }

  public async changePassword(
    userId: number,
    currentPassword: string,
    newPassword: string,
    confirmPassword?: string
  ) {
    const user = await User.findByPk(userId, {
      include: [{ model: Employee, as: 'employee', attributes: ['full_name'] }],
    });
    if (!user) throw new AppError('User not found.', 404);

    const valid = await comparePassword(currentPassword, user.password_hash);
    if (!valid) throw new AppError('Current password is incorrect.', 400);

    if (newPassword === currentPassword) {
      throw new AppError('New password cannot be the same as the current password.', 400);
    }

    const passwordError = validateLoginPassword(newPassword);
    if (passwordError) throw new AppError(passwordError, 400);

    if (confirmPassword !== undefined && confirmPassword !== newPassword) {
      throw new AppError('Passwords do not match.', 400);
    }

    user.password_hash = await hashPassword(newPassword);
    user.refresh_token_hash = null;
    await user.save();

    const employee = user.get('employee') as Employee | undefined;
    const changedAt = new Date();
    await auditLogService.log({
      userId,
      action: 'PASSWORD_CHANGED',
      entityType: 'User',
      entityId: userId,
      newValues: {
        adminName: employee?.full_name || user.email,
        changedAt: changedAt.toISOString(),
        action: 'Password Changed',
      },
    });
    return { changed: true };
  }
}

export default new AuthService();
