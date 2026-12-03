export type CalendarExportEvent = {
  id: string;
  type: "production" | "publication";
  recordId: string;
  contentId: string | null;
  clientId: string | null;
  clientName: string;
  title: string;
  contentTitle: string | null;
  contentType: string | null;
  platform: string | null;
  description?: string;
  startAt: string;
  endAt: string | null;
  picName: string;
  collaboratorNames: string[];
  status: string;
  priority: string | null;
  approvalStatus: string | null;
  taskCode: string | null;
};

export type CalendarExportMetadata = {
  clientName?: string;
  dateRange?: string;
  generatedAt?: string;
};

export function buildCalendarCsv(events: CalendarExportEvent[]): string;
export function buildCalendarIcs(events: CalendarExportEvent[], generatedAt?: Date): string;
export function buildCalendarXlsx(events: CalendarExportEvent[], metadata?: CalendarExportMetadata): Uint8Array;
export function buildCalendarPdf(events: CalendarExportEvent[], metadata?: CalendarExportMetadata): Promise<Uint8Array>;
export function buildCalendarPng(events: CalendarExportEvent[], metadata?: CalendarExportMetadata): Promise<Blob>;
