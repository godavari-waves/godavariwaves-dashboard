import { apiClient } from '../api/apiClient';

export interface AttendancePdfExportParams {
  startDate: string;
  endDate: string;
  dateRangeLabel?: string;
  department?: string;
  designation?: string;
  status?: string;
  search?: string;
  reportType?: string;
  activeSummary?: string;
}

export interface CorporatePdfColumn {
  key: string;
  label: string;
  width?: number;
  widthWeight?: number;
  align?: 'left' | 'center' | 'right';
  isStatus?: boolean;
  isBold?: boolean;
  highlightNonZero?: boolean;
}

export interface CorporatePdfExportPayload {
  reportTitle: string;
  subtitleText: string;
  filename?: string;
  summaryLine?: string;
  activeFilterNote?: string;
  emptyMessage?: string;
  columns: CorporatePdfColumn[];
  rows: Array<Record<string, unknown>>;
}

const triggerPdfDownload = (blobData: BlobPart, fallbackName: string, contentDisposition?: unknown): string => {
  const disposition = String(contentDisposition || '');
  const filenameMatch = disposition.match(/filename="?([^"]+)"?/i);
  const filename = filenameMatch?.[1] || fallbackName;

  const blob = new Blob([blobData], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);

  return filename;
};

/**
 * Downloads an A4 Landscape PDF attendance report generated from live MySQL records on the backend.
 */
export const downloadAdminAttendancePdf = async (
  params: AttendancePdfExportParams
): Promise<string> => {
  const response = await apiClient.post('/attendance/admin/export-pdf', params, {
    responseType: 'blob',
  });

  const safeSpan =
    params.startDate === params.endDate
      ? params.startDate
      : `${params.startDate}_to_${params.endDate}`;

  return triggerPdfDownload(
    response.data,
    `attendance-report-${safeSpan}.pdf`,
    response.headers?.['content-disposition']
  );
};

/**
 * Downloads a unified corporate A4 Landscape PDF (shared header, logo, metadata,
 * single-line summary, navy table headers, alternating rows, page footers).
 */
export const downloadCorporatePdf = async (
  payload: CorporatePdfExportPayload
): Promise<string> => {
  const response = await apiClient.post('/reports/export-pdf', payload, {
    responseType: 'blob',
  });

  const fallbackName =
    payload.filename ||
    `${payload.reportTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`;

  return triggerPdfDownload(
    response.data,
    fallbackName,
    response.headers?.['content-disposition']
  );
};
