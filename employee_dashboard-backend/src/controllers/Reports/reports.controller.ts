import { Request, Response, NextFunction } from 'express';
import { Op } from 'sequelize';
import { Employee, Setting, User } from '../../models';
import { generateCorporatePdfBuffer, PdfTableColumn } from '../../utils/corporatePdf.util';
import { formatGeneratedDateTime } from '../../utils/dateUtils.util';
import { AppError } from '../../utils/appError.util';

export class ReportsController {
  public async exportGenericPdf(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const {
        reportTitle,
        subtitleText,
        filename,
        summaryLine,
        activeFilterNote,
        emptyMessage,
        columns,
        rows,
      } = req.body || {};

      if (!reportTitle || !Array.isArray(columns) || columns.length === 0) {
        throw new AppError('reportTitle and non-empty columns array are required', 400);
      }

      const [companySetting, adminUser] = await Promise.all([
        Setting.findOne({ where: { key: 'company_name', group: { [Op.in]: ['general', 'company'] } } }),
        req.user?.userId
          ? User.findByPk(req.user.userId, {
              include: [{ model: Employee, as: 'employee', attributes: ['full_name'] }],
            })
          : Promise.resolve(null),
      ]);

      const companyName =
        companySetting?.value || 'Godavari Wave Technologies Pvt. Ltd.';

      let generatedBy = 'Admin';
      if (adminUser) {
        const empRel = (adminUser.toJSON() as unknown as Record<string, any>).employee;
        if (empRel?.full_name) {
          generatedBy = String(empRel.full_name);
        } else if (adminUser.email) {
          const prefix = adminUser.email.split('@')[0] || 'Admin';
          generatedBy = prefix
            .split(/[._-]+/)
            .filter(Boolean)
            .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
            .join(' ');
        }
      }

      const safeFilename =
        String(filename || `${reportTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`).replace(
          /[^a-zA-Z0-9._-]/g,
          '-'
        );

      const buffer = await generateCorporatePdfBuffer({
        companyName,
        reportTitle: String(reportTitle),
        subtitleText: String(subtitleText || 'Report Export'),
        generatedDateTime: formatGeneratedDateTime(new Date()),
        generatedBy,
        summaryLine: summaryLine ? String(summaryLine) : undefined,
        activeFilterNote: activeFilterNote ? String(activeFilterNote) : undefined,
        emptyMessage: emptyMessage ? String(emptyMessage) : undefined,
        columns: columns as PdfTableColumn[],
        rows: Array.isArray(rows) ? rows : [],
      });

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${safeFilename.endsWith('.pdf') ? safeFilename : `${safeFilename}.pdf`}"`
      );
      res.setHeader('Cache-Control', 'no-store');
      res.send(buffer);
    } catch (error) {
      next(error);
    }
  }
}

export default new ReportsController();
