import type { ReportStatus } from "@/types";

export const EXPIRY_HOURS = 4;

interface StatusFields {
  status: ReportStatus;
  lastActivityAt: Date;
  adminLockedAt: Date | null;
}

/** A report is expired once it is marked so, or after EXPIRY_HOURS without activity. */
export function isReportExpired(
  report: Pick<StatusFields, "status" | "lastActivityAt">,
  now = Date.now()
): boolean {
  return (
    report.status === "expired" ||
    report.lastActivityAt.getTime() <= now - EXPIRY_HOURS * 60 * 60 * 1000
  );
}

/**
 * The status to show for a report: expiry first, then an admin-set status,
 * then the status computed from the votes.
 */
export function effectiveStatus(
  report: StatusFields,
  computedStatus: ReportStatus,
  now = Date.now()
): ReportStatus {
  if (isReportExpired(report, now)) return "expired";
  if (report.adminLockedAt) return report.status;
  return computedStatus;
}
