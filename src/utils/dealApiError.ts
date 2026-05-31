/** Normalize backend deal/stage API errors (structured `data.code` when present). */
export function formatDealApiErrorMessage(err: unknown): string {
  const e = err as {
    response?: { data?: { message?: string; data?: { code?: string }; code?: string } };
    message?: string;
  };
  const payload = e?.response?.data;
  const message = payload?.message ?? e?.message ?? 'Request failed.';
  const code = payload?.data?.code ?? payload?.code;

  if (code === 'RM_MEETING_SCHEDULED_SERVICE_INTEREST_REQUIRED') {
    return typeof message === 'string'
      ? message
      : 'Select at least one service interest (Planning, Decor, or Venue) before Meeting Scheduled or any later stage.';
  }
  if (code === 'TBS_SERVICE_MANAGER_NOT_CONFIGURED') {
    return typeof message === 'string'
      ? message
      : 'No active Service Manager is configured for one of the selected services. Contact an administrator.';
  }
  if (
    code === 'RM_SERVICE_WON_SELECTION_REQUIRED' ||
    code === 'RM_SERVICE_LOST_SELECTION_REQUIRED'
  ) {
    return 'Please select at least one service outcome before marking deal WON/LOST.';
  }

  return typeof message === 'string' ? message : String(message);
}
