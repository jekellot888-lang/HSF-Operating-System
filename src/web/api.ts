// Typed client for the Worker API. The browser holds no business rules of its own: it asks, the server decides.

export interface Company { id: string; slug: string; name: string; mark: string; descriptor: string; accent: string; relationship: string; status: string }
export interface SessionUser { id: string; email: string | null; name: string; shortName: string; initials: string; jobTitle: string; isDemo: boolean }
export interface Session { user: SessionUser; organization: { name: string }; environment: string; devAuth: boolean; companies: Company[]; permissions: Record<string, string[]>; roles: { roleId: string; companyId: string | null }[] }

export interface Opportunity {
  id: string; companyId: string; code: string; title: string; entityName: string; procurementRef: string; estimatedValueMinor: number | null; currency: string;
  source: string; sourceUrl: string; publishedOn: string | null; deadlineOn: string | null; prebidOn: string | null; ownerUserId: string | null; location: string;
  stageId: string; evalStep: string; priority: string; procurementType: string; method: string; funding: string; evaluationDays: number; submitted: number | null;
  notes: string; nextAction: string; outcome: string; outcomeReason: string; dataStatus: string; version: number; updatedAt: string;
}
export interface Requirement { id: string; opportunityId: string; companyId: string; name: string; category: 'company' | 'tender'; status: string; note: string; expiresOn: string | null }
export interface Flag { id: string; companyId: string; entityType: string; entityId: string; note: string }
export interface Task {
  id: string; companyId: string; title: string; category: string; counterpart: string; relatedType: string; relatedId: string; ownerUserId: string | null; ownerLabel: string;
  priority: 'routine' | 'watch' | 'critical'; status: 'open' | 'waiting' | 'blocked' | 'closed'; openedOn: string; dueOn: string | null; closedOn: string | null; gapNote: string; version: number; updatedAt: string;
}
export interface Comment { id: string; entityId: string; authorLabel: string; body: string; onDate: string }
export interface Assignment { taskId: string; userId: string; role: string }
export interface Approval { relatedType: string; relatedId: string; id: string; companyId: string; title: string; decisionType: string; supportingInfo: string; status: string; raisedOn: string | null; dueOn: string | null; requesterLabel: string; requesterUserId: string | null; decisionComment: string; decidedAt: string | null }
export interface WeeklyUpdate { id: string; companyId: string; periodLabel: string; periodEnd: string; authorLabel: string; progress: string; issues: string; nextSteps: string; source: string }
export interface Contract { id: string; companyId: string; opportunityId: string | null; reference: string; title: string; clientName: string; valueMinor: number | null; valueHidden?: boolean; currency: string; startOn: string | null; endOn: string | null; status: string; location: string }
export interface Payment { id: string; companyId: string; contractId: string; amountMinor: number; currency: string; receivedOn: string; evidenceRef: string; status: 'recorded' | 'confirmed' | 'rejected'; note: string }
export interface Transaction { id: string; companyId: string; kind: string; category: string; description: string; amountMinor: number; currency: string; payee: string; ownerUserId: string | null; dueOn: string | null; status: string; note: string }
export interface ExecRequest { id: string; companyId: string; title: string; requesterLabel: string; requestedAt: string; asks: string[]; answeredAt: string | null; source: { from?: string; to?: string; cc?: string; date?: string; paragraphs?: [string, string][] } }
export interface RequestItem { id: string; requestId: string; counterpart: string; opportunityId: string | null; submission: string; currentStatus: string; responses: string; outstanding: string; nextSteps: string; ownerUserId: string | null }
export interface Activity { id: string; companyId: string; actorLabel: string; summary: string; kind: string; origin: string; at: string; entityType: string; entityId: string }
export interface Project { id: string; companyId: string | null; title: string; why: string; stage: string; nextStep: string; leadUserId: string | null }
export interface Person { id: string; name: string; shortName: string; initials: string; jobTitle: string; status: string; capacity: number; isDemo: boolean; email?: string | null; companyIds: string[]; roleIds: string[]; groupWide: boolean }
export interface Notification { id: string; title: string; body: string; kind: string; relatedType: string; relatedId: string; readAt: string | null; createdAt: string }

export interface Data {
  opportunities: Opportunity[]; requirements: Requirement[]; flags: Flag[]; tasks: Task[]; taskComments: Comment[]; taskAssignments: Assignment[]; approvals: Approval[]; updates: WeeklyUpdate[];
  contracts: Contract[]; payments: Payment[]; transactions: Transaction[]; requests: ExecRequest[]; requestItems: RequestItem[]; activity: Activity[]; projects: Project[]; people: Person[];
  profiles: CompanyProfile[]; complianceItems: ComplianceItem[]; compliance: ComplianceLine[];
  notifications: Notification[]; cursor: number; serverTime: string;
}
export interface CompanyProfile {
  companyId: string; legalName: string; stage: 'operating' | 'establishing' | 'proposed'; sector: string; summary: string; sectorLicence: string; nextStep: string;
  website: string; email: string; phone: string; office: string; socials: string; onFile: string[]; openPoints: string[]; source: string; updatedAt: string;
}
export interface ComplianceItem { id: string; grp: string; label: string; shortLabel: string; sortOrder: number }
export interface ComplianceLine { companyId: string; itemId: string; status: 'on_file' | 'in_progress' | 'not_on_file' | 'not_required'; evidence: string; note: string; expiresOn: string | null; updatedAt: string }

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly extra: Record<string, unknown> = {}) { super(message); }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-HSF-Client': 'web' }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'offline', 'Cannot reach the server. Check your connection.');
  }
  const json = (await res.json().catch(() => ({}))) as { error?: { code: string; message: string } & Record<string, unknown> } & T;
  if (!res.ok) throw new ApiError(res.status, json.error?.code ?? 'error', json.error?.message ?? `Request failed (${res.status}).`, json.error ?? {});
  return json;
}

export const api = {
  get: <T,>(path: string) => request<T>('GET', path),
  post: <T = { ok: true },>(path: string, body: unknown = {}) => request<T>('POST', path, body),
  patch: <T = { ok: true },>(path: string, body: unknown) => request<T>('PATCH', path, body),
  del: <T = { ok: true },>(path: string) => request<T>('DELETE', path),
};
