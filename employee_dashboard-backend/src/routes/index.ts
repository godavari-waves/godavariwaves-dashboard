import { Router } from 'express';
import sequelize from '../config/db.config';
import { logger } from '../utils/logger.util';
import authRoutes from './auth.routes';
import employeeRoutes from './employee.routes';
import departmentRoutes from './department.routes';
import departmentController from '../controllers/Department/department.controller';
import authenticate from '../middlewares/auth.middleware';
import roleRoutes from './role.routes';
import attendanceRoutes from './attendance.routes';
import attendanceCorrectionRoutes from './attendanceCorrection.routes';
import leaveRoutes from './leave.routes';
import teamLeaveRuleRoutes from './teamLeaveRule.routes';
import taskRoutes from './task.routes';
import workUpdateRoutes from './workUpdate.routes';
import calendarRoutes from './calendar.routes';
import holidayRoutes from './holiday.routes';
import announcementRoutes from './announcement.routes';
import notificationRoutes from './notification.routes';
import historyRoutes from './history.routes';
import profileRoutes from './profile.routes';
import settingsRoutes from './settings.routes';
import reportRoutes from './report.routes';
import superAdminRoutes from './superAdmin.routes';

const router = Router();

router.get('/health', async (_req, res) => {
  try {
    await sequelize.authenticate();
  } catch (error) {
    logger.error('Database health check failed:', error);
    res.status(503).json({
      success: false,
      message: 'Database is unavailable.',
      database: { status: 'disconnected' },
    });
    return;
  }

  res.status(200).json({
    success: true,
    message: 'Godavari Wave EMS API is running',
    version: '1.0.2',
    timestamp: new Date().toISOString(),
    database: { status: 'connected' },
  });
});

router.use('/auth', authRoutes);
router.use('/employees', employeeRoutes);
router.use('/departments', departmentRoutes);
router.get('/designations', authenticate, departmentController.listDesignations);
router.use('/roles', roleRoutes);
router.use('/attendance', attendanceRoutes);
router.use('/attendance-corrections', attendanceCorrectionRoutes);
router.use('/leaves', leaveRoutes);
router.use('/team-leave-rules', teamLeaveRuleRoutes);
router.use('/tasks', taskRoutes);
router.use('/work-updates', workUpdateRoutes);
router.use('/calendar', calendarRoutes);
router.use('/holidays', holidayRoutes);
router.use('/announcements', announcementRoutes);
router.use('/notifications', notificationRoutes);
router.use('/history', historyRoutes);
router.use('/profile', profileRoutes);
router.use('/settings', settingsRoutes);
router.use('/reports', reportRoutes);
router.use('/super-admin', superAdminRoutes);

export default router;
