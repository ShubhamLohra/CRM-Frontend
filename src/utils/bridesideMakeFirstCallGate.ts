import { activitiesApi, type Activity } from '../services/activities';
import { dealsApi } from '../services/deals';

/** Canonical subject we create & match (case‑insensitive; normalized whitespace). */
export const BRIDESIDE_MAKE_FIRST_CALL_SUBJECT = 'Make first call';

function normalizeSubjectForMatch(subject: string | null | undefined): string {
  return String(subject || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/** Whether this activity counts as unfinished for the Prospect gate */
function activityNotDone(activity: Activity): boolean {
  return activity.done !== true;
}

async function fetchActivitiesPagesByDeal(dealId: number): Promise<Activity[]> {
  const all: Activity[] = [];
  const size = 200;
  let page = 0;
  for (;;) {
    const response = await activitiesApi.list({ dealId, page, size });
    const slice = (response.content || []).filter((a) => Number(a.dealId) === Number(dealId));
    all.push(...slice);
    if ((response.content || []).length < size) break;
    page += 1;
    if (page > 50) break;
  }
  return all;
}

/**
 * Merge embedded deal activities (GET /api/deals/:id) with /api/activities?dealId=… pages
 * so we still find tasks if either source is stale or incomplete.
 */
async function loadActivitiesForProspectGate(dealId: number): Promise<Activity[]> {
  const byId = new Map<number, Activity>();

  try {
    const detail = await dealsApi.get(dealId);
    for (const a of detail.activities ?? []) {
      if (a?.id != null && Number(a.dealId) === Number(dealId)) {
        byId.set(a.id, a);
      }
    }
  } catch {
    /* fall through — list pagination may still work */
  }

  try {
    for (const a of await fetchActivitiesPagesByDeal(dealId)) {
      if (a?.id != null) {
        byId.set(a.id, a);
      }
    }
  } catch {
    /* if detail had activities, gate can still evaluate */
  }

  return [...byId.values()];
}

/**
 * True → block moving the deal forward from Prospect until every matching
 * Make-first-call task is marked done.
 */
export async function dealBlocksForwardBridesideMakeFirstCall(dealId: number): Promise<boolean> {
  try {
    const dealActivities = await loadActivitiesForProspectGate(dealId);
    const canonical = normalizeSubjectForMatch(BRIDESIDE_MAKE_FIRST_CALL_SUBJECT);
    const makeFirstCalls = dealActivities.filter(
      (a) => normalizeSubjectForMatch(a.subject) === canonical,
    );
    if (makeFirstCalls.length === 0) {
      return false;
    }
    return makeFirstCalls.some(activityNotDone);
  } catch {
    return true;
  }
}
