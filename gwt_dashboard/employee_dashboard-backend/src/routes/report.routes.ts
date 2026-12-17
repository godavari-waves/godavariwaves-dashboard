import { Router } from 'express';
import reportsController from '../controllers/Reports/reports.controller';
import authenticate from '../middlewares/auth.middleware';
import { requireAdmin } from '../middlewares/role.middleware';

const router = Router();

router.use(authenticate);
router.post('/export-pdf', requireAdmin, reportsController.exportGenericPdf);

export default router;
