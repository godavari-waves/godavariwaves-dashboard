import { Router } from 'express';
import attendanceController from '../controllers/Attendance/attendance.controller';
import authenticate from '../middlewares/auth.middleware';
import { requireAdmin, requireEmployee, requirePermission } from '../middlewares/role.middleware';
import { PERMISSIONS } from '../constants/permissions.constants';

const router = Router();

router.use(authenticate);

// Employee self-service attendance endpoints
router.post('/punch', requireEmployee, requirePermission(PERMISSIONS.CLOCK_ATTENDANCE), attendanceController.punch);
router.post('/clock-in', requireEmployee, requirePermission(PERMISSIONS.CLOCK_ATTENDANCE), attendanceController.clockIn);
router.post('/clock-out', requireEmployee, requirePermission(PERMISSIONS.CLOCK_ATTENDANCE), attendanceController.clockOut);
router.get('/today', requireEmployee, attendanceController.getToday);
router.get('/history', requireEmployee, attendanceController.getHistory);
router.get('/monthly', requireEmployee, attendanceController.getMonthly);
router.get('/summary', requireEmployee, attendanceController.getSummary);
router.get('/export', requireEmployee, attendanceController.exportMyAttendance);

// Admin attendance view, live range report, PDF/Excel export & direct correction
router.get('/admin/all', requireAdmin, attendanceController.adminList);
router.get('/admin/correction-timing/:employeeId', requireAdmin, attendanceController.adminCorrectionTiming);
router.get('/admin/report', requireAdmin, attendanceController.adminReport);
router.get('/admin/export-pdf', requireAdmin, attendanceController.exportAdminAttendancePdf);
router.post('/admin/export-pdf', requireAdmin, attendanceController.exportAdminAttendancePdf);
router.post('/admin/export', requireAdmin, attendanceController.exportAdminAttendance);
router.post('/admin/correct', requireAdmin, attendanceController.adminDirectCorrect);

export default router;
