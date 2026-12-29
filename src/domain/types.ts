export const SCHEMA_VERSION = 1;

export type ID = string;

export interface BaseRecord {
  id: ID;
  ref: string;
  createdAt: string;
  updatedAt: string;
  /** Optimistic revision counter; a stale edit form is rejected. */
  rev: number;
  archived: boolean;
}

export const ROLES = ['audit_manager', 'auditor', 'dept_owner', 'action_owner', 'reviewer'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  audit_manager: 'Audit manager',
  auditor: 'Auditor (demo)',
  dept_owner: 'Department owner',
  action_owner: 'Corrective action owner',
  reviewer: 'Reviewer',
};

export interface User extends BaseRecord {
  name: string;
  role: Role;
  departmentId: ID;
  email: string;
  active: boolean;
}

export interface Department extends BaseRecord {
  name: string;
  site: string;
  ownerId: ID;
  active: boolean;
}

export interface Program extends BaseRecord {
  name: string;
  departmentId: ID;
  objective: string;
  active: boolean;
}

export const RESPONSE_TYPES = ['pass_fail', 'yes_no_na', 'rating_1_5', 'numeric', 'text'] as const;
export type ResponseType = (typeof RESPONSE_TYPES)[number];
export const RESPONSE_TYPE_LABELS: Record<ResponseType, string> = {
  pass_fail: 'Pass / Fail',
  yes_no_na: 'Yes / No / Not applicable',
  rating_1_5: 'Rating 1–5',
  numeric: 'Numeric range',
  text: 'Free text (unscored)',
};

export interface ChecklistItem {
  id: ID;
  code: string;
  text: string;
  responseType: ResponseType;
  weight: number;
  required: boolean;
  active: boolean;
  noteRequiredOnFail: boolean;
  evidenceRequiredOnFail: boolean;
  min: number | null;
  max: number | null;
  /** Item is shown (and required) only when another item has this result. */
  showIfItemId: ID | null;
  showIfValue: string;
}

export interface Section {
  id: ID;
  title: string;
  items: ChecklistItem[];
}

export interface ScoringScheme {
  passMark: number;
  /** Ratings at or below this value are treated as nonconforming. */
  ratingFailAtOrBelow: number;
}

export type TemplateStatus = 'draft' | 'in_review' | 'published' | 'retired';

export interface TemplateVersion extends BaseRecord {
  programId: ID;
  name: string;
  version: number;
  status: TemplateStatus;
  scoring: ScoringScheme;
  sections: Section[];
  changeNote: string;
  submittedById: ID | null;
  approvedById: ID | null;
  publishedAt: string | null;
}

export type AuditStatus = 'scheduled' | 'in_progress' | 'submitted' | 'returned' | 'approved' | 'cancelled';

export interface StatusEvent {
  at: string;
  byId: ID;
  from: string;
  to: string;
  note: string;
}

export interface TemplateSnapshot {
  templateId: ID;
  templateRef: string;
  name: string;
  version: number;
  scoring: ScoringScheme;
  sections: Section[];
  takenAt: string;
}

export interface ItemResponse {
  itemId: ID;
  result: string;
  note: string;
  evidenceRef: string;
  /** Small local image preview (data URL), optional. */
  evidenceData: string;
  assessorId: ID;
  updatedAt: string;
}

export interface Audit extends BaseRecord {
  title: string;
  programId: ID;
  templateId: ID;
  departmentId: ID;
  auditorId: ID;
  reviewerId: ID;
  plannedDate: string;
  dueDate: string;
  scopeNote: string;
  status: AuditStatus;
  history: StatusEvent[];
  snapshot: TemplateSnapshot | null;
  responses: Record<ID, ItemResponse>;
  startedAt: string | null;
  submittedAt: string | null;
  approvedAt: string | null;
}

export type FindingStatus = 'open' | 'in_action' | 'pending_verification' | 'closed' | 'dismissed';

export interface Finding extends BaseRecord {
  auditId: ID;
  itemId: ID;
  itemCode: string;
  itemText: string;
  category: string;
  severity: string;
  description: string;
  ownerId: ID;
  departmentId: ID;
  targetDate: string;
  status: FindingStatus;
  history: StatusEvent[];
  closedAt: string | null;
}

export type ActionStatus = 'planned' | 'in_progress' | 'pending_verification' | 'verified_closed' | 'reopened' | 'cancelled';
export type ClosureDecision = '' | 'effective' | 'not_effective';

export interface CorrectiveAction extends BaseRecord {
  findingId: ID;
  causeNote: string;
  actionPlan: string;
  ownerId: ID;
  dueDate: string;
  evidenceNote: string;
  evidenceRef: string;
  verifierId: ID;
  closureDecision: ClosureDecision;
  verificationNote: string;
  status: ActionStatus;
  history: StatusEvent[];
  submittedAt: string | null;
  closedAt: string | null;
}

export type ReportStatus = 'draft' | 'in_review' | 'approved' | 'rejected' | 'superseded';

export interface ReportSnapshot {
  takenAt: string;
  auditRef: string;
  auditTitle: string;
  programName: string;
  departmentName: string;
  site: string;
  auditorName: string;
  reviewerName: string;
  templateLabel: string;
  auditDate: string;
  score: number | null;
  passMark: number;
  answered: number;
  total: number;
  sections: { title: string; score: number | null; items: { code: string; text: string; result: string; note: string; evidenceRef: string }[] }[];
  findings: { ref: string; category: string; severity: string; description: string; status: string; owner: string; targetDate: string }[];
  actions: { ref: string; findingRef: string; plan: string; owner: string; dueDate: string; status: string }[];
}

export interface Report extends BaseRecord {
  auditId: ID;
  reviewerId: ID;
  version: number;
  periodFrom: string;
  periodTo: string;
  includeOpenActions: boolean;
  resultSummary: string;
  status: ReportStatus;
  approvedDate: string | null;
  reviewNote: string;
  history: StatusEvent[];
  snapshot: ReportSnapshot | null;
}

export interface Comment {
  id: ID;
  entityType: EntityType;
  entityId: ID;
  at: string;
  authorId: ID;
  text: string;
}

export type EntityType =
  | 'program'
  | 'template'
  | 'audit'
  | 'finding'
  | 'action'
  | 'report'
  | 'department'
  | 'user'
  | 'settings';

export interface Activity {
  id: ID;
  at: string;
  actorId: ID;
  role: Role;
  entityType: EntityType;
  entityId: ID;
  verb: string;
  summary: string;
  /** Field-level prior values for record revisions. */
  changes: { field: string; from: string; to: string }[];
}

export interface Severity {
  name: string;
  targetDays: number;
}

export interface Settings {
  company: { name: string; legalLine: string; address: string; phone: string; email: string; website: string };
  numbering: Record<RefKind, { prefix: string; pad: number; next: number }>;
  categories: string[];
  severities: Severity[];
  sites: string[];
  rules: {
    defaultPassMark: number;
    defaultRatingFail: number;
    maxAuditsPerAuditorPerDay: number;
    blockOwnDepartment: boolean;
    blockDepartmentClash: boolean;
    reminderDays: number;
    requireSeparateTemplateApprover: boolean;
  };
  schedule: { workingDays: number[]; startTime: string; endTime: string; blockNonWorking: boolean };
  notifications: { overdue: boolean; approvals: boolean; upcoming: boolean; reopened: boolean };
  print: { footer: string; showLogo: boolean; showSignatureLines: boolean; paper: 'a4' | 'letter' };
  display: { dateFormat: 'dd MMM yyyy' | 'dd/MM/yyyy' | 'yyyy-MM-dd'; timeFormat: '12h' | '24h'; pageSize: number };
  theme: 'light' | 'dark' | 'system';
  permissions: Record<Role, Permission[]>;
}

export type RefKind = 'program' | 'template' | 'audit' | 'finding' | 'action' | 'report' | 'department' | 'user';

export const PERMISSIONS = [
  'program.write',
  'template.write',
  'template.approve',
  'audit.schedule',
  'audit.execute',
  'audit.review',
  'finding.write',
  'finding.decide',
  'action.write',
  'action.verify',
  'report.write',
  'report.approve',
  'record.archive',
  'data.export',
  'data.import',
  'settings.manage',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export interface Database {
  schemaVersion: number;
  seededAt: string;
  users: User[];
  departments: Department[];
  programs: Program[];
  templates: TemplateVersion[];
  audits: Audit[];
  findings: Finding[];
  actions: CorrectiveAction[];
  reports: Report[];
  comments: Comment[];
  activity: Activity[];
  settings: Settings;
}
