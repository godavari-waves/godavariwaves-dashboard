import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';

export interface PdfTableColumn {
  key: string;
  label: string;
  width?: number;
  widthWeight?: number;
  align?: 'left' | 'center' | 'right';
  isStatus?: boolean;
  isBold?: boolean;
  highlightNonZero?: boolean;
}

export interface CorporatePdfPayload {
  companyName: string;
  reportTitle: string;
  subtitleText: string;
  generatedDateTime: string;
  generatedBy: string;
  exportedCount?: number;
  summaryLine?: string;
  activeFilterNote?: string;
  emptyMessage?: string;
  logoMode?: 'full' | 'icon';
  columns: PdfTableColumn[];
  rows: Array<Record<string, unknown>>;
}

const resolveLogoPath = (): string | null => {
  const candidates = [
    path.resolve(__dirname, '../assets/godavari-waves-logo.png'),
    path.resolve(process.cwd(), 'src/assets/godavari-waves-logo.png'),
    path.resolve(process.cwd(), '../employee_dashboard-frontend/public/godavari-waves-logo.png'),
    path.resolve(__dirname, '../../../../employee_dashboard-frontend/public/godavari-waves-logo.png'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
};

const STATUS_COLORS: Record<string, { bg: string; text: string }> = {
  Present: { bg: '#DCFCE7', text: '#15803D' },
  Active: { bg: '#DCFCE7', text: '#15803D' },
  Approved: { bg: '#DCFCE7', text: '#15803D' },
  Submitted: { bg: '#DCFCE7', text: '#15803D' },
  Completed: { bg: '#DCFCE7', text: '#15803D' },
  Reviewed: { bg: '#DBEAFE', text: '#1D4ED8' },
  Enabled: { bg: '#DBEAFE', text: '#1D4ED8' },
  Late: { bg: '#FFEDD5', text: '#C2410C' },
  Pending: { bg: '#FEF3C7', text: '#B45309' },
  'Half Day': { bg: '#FEF3C7', text: '#B45309' },
  'On Leave': { bg: '#F3E8FF', text: '#7E22CE' },
  Holiday: { bg: '#DBEAFE', text: '#1D4ED8' },
  Absent: { bg: '#FEE2E2', text: '#B91C1C' },
  Rejected: { bg: '#FEE2E2', text: '#B91C1C' },
  Missed: { bg: '#FEE2E2', text: '#B91C1C' },
  Terminated: { bg: '#FEE2E2', text: '#B91C1C' },
  Inactive: { bg: '#F1F5F9', text: '#475569' },
  Cancelled: { bg: '#F1F5F9', text: '#475569' },
  Disabled: { bg: '#F1F5F9', text: '#475569' },
  Weekend: { bg: '#F1F5F9', text: '#475569' },
  'Not Logged In': { bg: '#E2E8F0', text: '#334155' },
};

const PAGE_MARGIN = 28;
const FOOTER_RESERVE = 28;
const TABLE_HEADER_HEIGHT = 24;

interface NormalizedColumn {
  key: string;
  label: string;
  width: number;
  align: 'left' | 'center' | 'right';
  isStatus: boolean;
  isBold: boolean;
  highlightNonZero: boolean;
}

const normalizeColumns = (columns: PdfTableColumn[], contentWidth: number): NormalizedColumn[] => {
  if (!columns.length) return [];

  const totalSpecified = columns.reduce((sum, c) => sum + (c.width || c.widthWeight || 1), 0);
  const scale = contentWidth / Math.max(1, totalSpecified);

  const normalized = columns.map((col) => ({
    key: col.key,
    label: col.label,
    width: Math.max(36, Math.floor((col.width || col.widthWeight || 1) * scale)),
    align: col.align || 'left',
    isStatus: Boolean(col.isStatus),
    isBold: Boolean(col.isBold),
    highlightNonZero: Boolean(col.highlightNonZero),
  }));

  // Adjust last column slightly so cumulative column width equals exact contentWidth
  const usedWidth = normalized.reduce((sum, c) => sum + c.width, 0);
  const delta = Math.round(contentWidth) - usedWidth;
  normalized[normalized.length - 1].width += delta;

  return normalized;
};

/**
 * Unified Corporate A4 Landscape PDF generator used across Attendance, Employee Directory,
 * Leave Management, and Daily Work Updates exports.
 */
export const generateCorporatePdfBuffer = async (
  payload: CorporatePdfPayload
): Promise<Buffer> => {
  return new Promise<Buffer>((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        layout: 'landscape',
        margin: PAGE_MARGIN,
        bufferPages: true,
        info: {
          Title: `${payload.companyName} - ${payload.reportTitle}`,
          Author: payload.generatedBy,
          Subject: payload.subtitleText,
        },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const pageWidth = doc.page.width;
      const pageHeight = doc.page.height;
      const contentWidth = pageWidth - PAGE_MARGIN * 2;
      const bottomLimit = pageHeight - PAGE_MARGIN - FOOTER_RESERVE;
      const logoPath = resolveLogoPath();
      const columns = normalizeColumns(payload.columns, contentWidth);

      // 1. Report Header Banner (consistent across all modules)
      let cursorY = PAGE_MARGIN;
      const largeIconLogo = payload.logoMode === 'icon';
      const headerHeight = largeIconLogo ? 80 : 68;

      doc
        .roundedRect(PAGE_MARGIN, cursorY, contentWidth, headerHeight, 6)
        .fillAndStroke('#F8FAFC', '#CBD5E1');

      doc.rect(PAGE_MARGIN, cursorY, 5, headerHeight).fill('#1E3A8A');

      let titleLeftX = PAGE_MARGIN + 16;
      if (logoPath) {
        try {
          if (largeIconLogo) {
            // The source logo is a wide wordmark. Clip it to the left emblem
            // and render that emblem large enough to balance the company name.
            const logoBoxWidth = 62;
            const logoBoxHeight = 62;
            doc.save();
            doc.rect(titleLeftX, cursorY + 9, logoBoxWidth, logoBoxHeight).clip();
            doc.image(logoPath, titleLeftX, cursorY + 9, { height: logoBoxHeight });
            doc.restore();
            titleLeftX += 72;
          } else {
            doc.image(logoPath, titleLeftX, cursorY + 12, {
              fit: [44, 44],
              align: 'center',
              valign: 'center',
            });
            titleLeftX += 54;
          }
        } catch {
          // Graceful fallback if logo fails to decode
        }
      }

      doc
        .fillColor('#0F172A')
        .font('Helvetica-Bold')
        .fontSize(14)
        .text(payload.companyName, titleLeftX, cursorY + 11, { width: 390, ellipsis: true });

      doc
        .fillColor('#1E3A8A')
        .font('Helvetica-Bold')
        .fontSize(11)
        .text(payload.reportTitle, titleLeftX, cursorY + 29, { width: 390 });

      doc
        .fillColor('#334155')
        .font('Helvetica')
        .fontSize(9)
        .text(payload.subtitleText, titleLeftX, cursorY + 45, { width: 410 });

      // Right metadata block (non-overlapping 2-column layout)
      const metaLabelX = PAGE_MARGIN + contentWidth - 265;
      const metaLabelW = 110;
      const metaValueX = metaLabelX + metaLabelW;
      const metaValueW = 143;

      const metaRows: Array<{ label: string; value: string; color: string }> = [
        { label: 'Generated Date & Time:', value: payload.generatedDateTime, color: '#0F172A' },
        { label: 'Generated By:', value: payload.generatedBy, color: '#0F172A' },
        {
          label: 'Exported Records:',
          value: String(payload.exportedCount ?? payload.rows.length),
          color: '#1E3A8A',
        },
      ];

      metaRows.forEach((m, idx) => {
        const y = cursorY + 14 + idx * 16;
        doc
          .fillColor('#475569')
          .font('Helvetica')
          .fontSize(8.5)
          .text(m.label, metaLabelX, y, { width: metaLabelW, align: 'left', lineBreak: false });
        doc
          .fillColor(m.color)
          .font('Helvetica-Bold')
          .fontSize(8.5)
          .text(m.value, metaValueX, y, {
            width: metaValueW,
            align: 'right',
            lineBreak: false,
            ellipsis: true,
          });
      });

      cursorY += headerHeight + 10;

      // Compact single-line summary bar (no cards)
      if (payload.summaryLine) {
        doc
          .fillColor('#1E293B')
          .font('Helvetica-Bold')
          .fontSize(8.5)
          .text(payload.summaryLine, PAGE_MARGIN, cursorY, { width: contentWidth, align: 'left' });
        cursorY += 15;
      }

      if (payload.activeFilterNote) {
        doc
          .fillColor('#475569')
          .font('Helvetica-Oblique')
          .fontSize(8)
          .text(payload.activeFilterNote, PAGE_MARGIN, cursorY, { width: contentWidth });
        cursorY += 13;
      }

      // Helper: Draw table header row
      const drawTableHeader = (yPos: number): number => {
        let x = PAGE_MARGIN;
        doc.rect(PAGE_MARGIN, yPos, contentWidth, TABLE_HEADER_HEIGHT).fill('#1E3A8A');
        columns.forEach((col) => {
          doc
            .strokeColor('#1E40AF')
            .lineWidth(0.5)
            .rect(x, yPos, col.width, TABLE_HEADER_HEIGHT)
            .stroke();
          doc
            .fillColor('#FFFFFF')
            .font('Helvetica-Bold')
            .fontSize(7.5)
            .text(col.label, x + 3, yPos + 8, {
              width: col.width - 6,
              align: col.align,
              lineBreak: false,
              ellipsis: true,
            });
          x += col.width;
        });
        return yPos + TABLE_HEADER_HEIGHT;
      };

      cursorY = drawTableHeader(cursorY);

      if (payload.rows.length === 0) {
        doc.rect(PAGE_MARGIN, cursorY, contentWidth, 44).fillAndStroke('#FFFFFF', '#CBD5E1');
        doc
          .fillColor('#64748B')
          .font('Helvetica')
          .fontSize(9.5)
          .text(
            payload.emptyMessage || 'No records match the selected filters.',
            PAGE_MARGIN,
            cursorY + 16,
            { width: contentWidth, align: 'center' }
          );
      } else {
        payload.rows.forEach((row, index) => {
          doc.font('Helvetica').fontSize(7.5);
          const cellStrings: Record<string, string> = {};
          let maxTextHeight = 12;

          for (const col of columns) {
            const rawVal = row[col.key];
            const strVal =
              rawVal === null || rawVal === undefined || rawVal === '' ? '-' : String(rawVal);
            cellStrings[col.key] = strVal;
            const textH = doc.heightOfString(strVal, { width: col.width - 8 });
            if (textH > maxTextHeight) {
              maxTextHeight = textH;
            }
          }

          const rowHeight = Math.max(20, Math.ceil(maxTextHeight) + 9);

          if (cursorY + rowHeight > bottomLimit) {
            doc.addPage({ size: 'A4', layout: 'landscape', margin: PAGE_MARGIN });
            cursorY = drawTableHeader(PAGE_MARGIN);
          }

          const rowBg = index % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
          doc.rect(PAGE_MARGIN, cursorY, contentWidth, rowHeight).fill(rowBg);

          let x = PAGE_MARGIN;
          for (const col of columns) {
            doc
              .strokeColor('#CBD5E1')
              .lineWidth(0.5)
              .rect(x, cursorY, col.width, rowHeight)
              .stroke();

            const val = cellStrings[col.key];
            if (col.isStatus) {
              const badge = STATUS_COLORS[val] || { bg: '#F1F5F9', text: '#334155' };
              const pillW = Math.max(30, col.width - 10);
              const pillH = 13;
              const pillX = x + 5;
              const pillY = cursorY + Math.max(3, (rowHeight - pillH) / 2);
              doc.roundedRect(pillX, pillY, pillW, pillH, 3).fill(badge.bg);
              doc
                .fillColor(badge.text)
                .font('Helvetica-Bold')
                .fontSize(6.8)
                .text(val, pillX + 2, pillY + 3, {
                  width: pillW - 4,
                  align: 'center',
                  lineBreak: false,
                  ellipsis: true,
                });
            } else {
              const numericVal = parseFloat(val.replace(/[^\d.-]/g, ''));
              const isHighlighted = col.highlightNonZero && !Number.isNaN(numericVal) && numericVal > 0;
              doc
                .fillColor(isHighlighted ? '#C2410C' : '#1E293B')
                .font(col.isBold ? 'Helvetica-Bold' : 'Helvetica')
                .fontSize(7.5)
                .text(val, x + 4, cursorY + 5, {
                  width: col.width - 8,
                  align: col.align,
                });
            }
            x += col.width;
          }

          cursorY += rowHeight;
        });
      }

      // 4. Consistent Footer & Page Numbers
      const range = doc.bufferedPageRange();
      const totalPages = range.count;
      for (let i = range.start; i < range.start + totalPages; i++) {
        doc.switchToPage(i);
        const footerY = pageHeight - PAGE_MARGIN - 12;
        doc
          .strokeColor('#CBD5E1')
          .lineWidth(0.5)
          .moveTo(PAGE_MARGIN, footerY - 5)
          .lineTo(PAGE_MARGIN + contentWidth, footerY - 5)
          .stroke();
        doc
          .fillColor('#64748B')
          .font('Helvetica')
          .fontSize(7.5)
          .text(
            `${payload.companyName} · ${payload.reportTitle} · ${payload.subtitleText}`,
            PAGE_MARGIN,
            footerY,
            { width: contentWidth - 110, align: 'left', lineBreak: false, ellipsis: true }
          );
        doc
          .fillColor('#334155')
          .font('Helvetica-Bold')
          .fontSize(7.5)
          .text(`Page ${i - range.start + 1} of ${totalPages}`, PAGE_MARGIN + contentWidth - 100, footerY, {
            width: 100,
            align: 'right',
          });
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
};
