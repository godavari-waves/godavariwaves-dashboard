import { Router } from 'express';
import authenticate from '../middlewares/auth.middleware';
import { requireSuperAdmin } from '../middlewares/role.middleware';
import superAdminController from '../controllers/SuperAdmin/superAdmin.controller';

const router = Router();
router.use(authenticate);
router.use(requireSuperAdmin);

router.get('/dashboard', superAdminController.getDashboard);

// Branches & Branch Office Timings
router.get('/branches', superAdminController.listBranches);
router.post('/branches', superAdminController.createBranch);
router.put('/branches/:id', superAdminController.updateBranch);
router.delete('/branches/:id', superAdminController.deleteBranch);
router.put('/branches/:id/timings', superAdminController.updateBranchTimings);

// Admins Lifecycle & Security
router.get('/admins', superAdminController.listAdmins);
router.post('/admins', superAdminController.createAdmin);
router.put('/admins/:id', superAdminController.updateAdmin);
router.patch('/admins/:id/activate', superAdminController.activateAdmin);
router.patch('/admins/:id/deactivate', superAdminController.deactivateAdmin);
router.patch('/admins/:id/lock', superAdminController.lockAdmin);
router.patch('/admins/:id/unlock', superAdminController.unlockAdmin);
router.post('/admins/:id/reset-password', superAdminController.resetAdminPassword);
router.delete('/admins/:id', superAdminController.deleteAdmin);

// Organization Employees & Transfers
router.get('/employees', superAdminController.listEmployees);
router.post('/employees/:id/transfer', superAdminController.transferEmployee);
router.get('/transfers', superAdminController.getTransferHistory);

// Organization Monitoring (Attendance, Leaves, Audit Logs, Settings)
router.get('/attendance', superAdminController.getAttendance);
router.get('/attendance/export-pdf', superAdminController.exportAttendancePdf);
router.get('/leaves', superAdminController.listLeaves);
router.get('/leave-management', superAdminController.getLeaveManagement);
router.get('/leave-management/employees/:employeeId', superAdminController.getEmployeeLeaveSummary);
router.get('/leave-management/currently-on-leave', superAdminController.getCurrentlyOnLeave);
router.patch('/leaves/:id/review', superAdminController.reviewLeave);
router.get('/audit-logs', superAdminController.listAuditLogs);
router.post('/audit-logs/export-pdf', superAdminController.exportAuditLogsPdf);
router.get('/settings', superAdminController.getSettings);
router.put('/settings', superAdminController.updateSettings);

export default router;
