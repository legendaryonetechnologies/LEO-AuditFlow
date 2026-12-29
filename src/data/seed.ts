import { cancelAudit, reviewAudit, saveAudit, saveResponse, startAudit, submitAudit } from '@/domain/actions/audits';
import { addComment, makeCtx, type Ctx } from '@/domain/actions/core';
import { saveAction, saveFinding, startAction, submitAction, verifyAction } from '@/domain/actions/findings';
import { decideReport, saveReport, submitReport } from '@/domain/actions/reports';
import { blankItem, createTemplate, decideTemplate, newVersionFrom, saveProgram, saveTemplate, submitTemplate } from '@/domain/actions/templates';
import { shiftDate, todayISO, weekday } from '@/domain/dates';
import { allItems } from '@/domain/scoring';
import { SCHEMA_VERSION, type ChecklistItem, type Database, type ResponseType, type Role, type Section } from '@/domain/types';
import { defaultSettings } from './defaults';

const DEPARTMENTS: [string, string][] = [
  ['Stores & Dispatch', 'Coimbatore Unit'],
  ['Production', 'Coimbatore Unit'],
  ['Quality Lab', 'Coimbatore Unit'],
  ['Maintenance', 'Hosur Plant'],
  ['HR & Administration', 'Chennai Office'],
  ['Accounts Desk', 'Chennai Office'],
  ['IT Support', 'Chennai Office'],
  ['Customer Care', 'Madurai Centre'],
];

/** name, role, department index */
const STAFF: [string, Role, number][] = [
  ['Anitha Krishnan', 'audit_manager', 4],
  ['Karthik Selvan', 'auditor', 2],
  ['Divya Prakash', 'auditor', 6],
  ['Meena Raghavan', 'reviewer', 5],
  ['Senthil Murugan', 'reviewer', 4],
  ['Ravi Shankar', 'dept_owner', 0],
  ['Lakshmi Narayanan', 'dept_owner', 1],
  ['Priya Venkatesh', 'dept_owner', 3],
  ['Farook Ahmed', 'dept_owner', 7],
  ['Vignesh Raja', 'action_owner', 0],
  ['Deepa Mohan', 'action_owner', 1],
  ['Arun Joseph', 'action_owner', 3],
];

type Q = [string, ResponseType?, number?];
interface ProgramSeed {
  name: string;
  dept: number;
  category: string;
  objective: string;
  sections: [string, Q[]][];
}

const PROGRAMS: ProgramSeed[] = [
  {
    name: 'Warehouse Housekeeping & Dispatch',
    dept: 0,
    category: 'Housekeeping',
    objective: 'Review storage order, dispatch paperwork and bay upkeep.',
    sections: [
      ['Storage and aisles', [['Are aisles clear of obstructions?'], ['Are racks labelled with location codes?', 'yes_no_na'], ['Rate the overall tidiness of the storage area', 'rating_1_5', 10]]],
      ['Dispatch records', [['Are dispatch challans signed and filed?', 'pass_fail', 10], ['Pending unrecorded returns (count)', 'numeric', 5], ['Remarks from the dispatch supervisor', 'text', 0]]],
    ],
  },
  {
    name: 'Production Line Discipline',
    dept: 1,
    category: 'Process adherence',
    objective: 'Check that shop-floor routines follow the written work instructions.',
    sections: [
      ['Work instructions', [['Is the current work instruction displayed at each station?', 'pass_fail', 10], ['Are shift handover notes recorded?', 'yes_no_na'], ['Rate adherence observed during walk-through', 'rating_1_5', 10]]],
      ['Line readiness', [['Are first-piece checks recorded?', 'pass_fail', 10], ['Unlabelled containers found (count)', 'numeric'], ['Is scrap segregated in marked bins?', 'yes_no_na']]],
    ],
  },
  {
    name: 'Lab Practice Review',
    dept: 2,
    category: 'Documentation',
    objective: 'Sample lab logbooks and instrument tagging.',
    sections: [
      ['Logbooks', [['Are test logbooks filled in for the sampled days?', 'pass_fail', 10], ['Are corrections initialled and dated?', 'yes_no_na'], ['Rate legibility of records', 'rating_1_5']]],
      ['Instruments', [['Does each instrument carry an internal ID tag?'], ['Instruments past the internal check date (count)', 'numeric', 10], ['Is the sample storage area labelled?', 'yes_no_na']]],
    ],
  },
  {
    name: 'Preventive Maintenance Review',
    dept: 3,
    category: 'Equipment upkeep',
    objective: 'Compare the maintenance plan with completed job cards.',
    sections: [
      ['Planning', [['Is the monthly maintenance plan published?', 'pass_fail', 10], ['Overdue planned jobs (count)', 'numeric', 10], ['Are spares for critical machines listed?', 'yes_no_na']]],
      ['Execution', [['Are job cards closed with technician remarks?'], ['Rate condition of the tool crib', 'rating_1_5'], ['Are lock-out tags available at the panel?', 'pass_fail', 10]]],
    ],
  },
  {
    name: 'Office Administration Review',
    dept: 4,
    category: 'Documentation',
    objective: 'Sample administrative registers and facility routines.',
    sections: [
      ['Registers', [['Is the visitor register complete?', 'pass_fail'], ['Is the courier register up to date?', 'yes_no_na'], ['Rate filing order', 'rating_1_5']]],
      ['Facilities', [['Are emergency contact sheets displayed?', 'pass_fail', 10], ['Pending facility tickets (count)', 'numeric'], ['Is the meeting room booking sheet maintained?', 'yes_no_na']]],
    ],
  },
  {
    name: 'Petty Cash Handling Review',
    dept: 5,
    category: 'Records & cash',
    objective: 'Walk through voucher support and cash box routines (fictional).',
    sections: [
      ['Vouchers', [['Does each sampled voucher have a supporting bill?', 'pass_fail', 10], ['Is each voucher approved before payment?', 'pass_fail', 10], ['Vouchers without a date (count)', 'numeric']]],
      ['Cash box', [['Is the cash count recorded weekly?', 'yes_no_na', 10], ['Is the custodian handover documented?', 'yes_no_na'], ['Rate neatness of the cash register', 'rating_1_5']]],
    ],
  },
  {
    name: 'IT Asset Hygiene',
    dept: 6,
    category: 'Process adherence',
    objective: 'Spot-check asset labels, backup logs and access requests.',
    sections: [
      ['Assets', [['Are sampled laptops labelled and listed?'], ['Unreturned loan devices (count)', 'numeric'], ['Rate cable and rack tidiness', 'rating_1_5']]],
      ['Routines', [['Is the backup log reviewed weekly?', 'pass_fail', 10], ['Are access requests approved in writing?', 'pass_fail', 10], ['Is the software list current?', 'yes_no_na']]],
    ],
  },
  {
    name: 'Customer Service Quality',
    dept: 7,
    category: 'Service quality',
    objective: 'Sample complaint tickets and counter practice.',
    sections: [
      ['Tickets', [['Is every sampled complaint acknowledged?', 'pass_fail', 10], ['Tickets open beyond the internal target (count)', 'numeric', 10], ['Rate clarity of ticket notes', 'rating_1_5']]],
      ['Counter', [['Is the escalation chart displayed?'], ['Are feedback slips collected and filed?', 'yes_no_na'], ['Rate counter readiness', 'rating_1_5']]],
    ],
  },
];

/** cause note, action plan */
const REMEDIES: [string, string][] = [
  ['No named person for the routine on every shift.', 'Name a shift owner and add a sign-off line'],
  ['The checklist copy at the point of use was out of date.', 'Replace the posted copy and brief the team'],
  ['New staff were not walked through the step.', 'Run a short walk-through for both shifts'],
  ['The register has no space to record this entry.', 'Revise the register layout and trial it for a week'],
  ['The weekly follow-up was skipped during a busy period.', 'Add a Friday follow-up to the supervisor diary'],
  ['Labels had worn off and were not reordered.', 'Reprint labels and keep a spare set'],
];

function sectionsFor(p: ProgramSeed, index: number): Section[] {
  return p.sections.map(([title, questions], s) => ({
    id: `sec-${index}-${s}`,
    title,
    items: questions.map(([text, type = 'pass_fail', weight = 5], q): ChecklistItem => ({
      ...blankItem(`${s + 1}.${q + 1}`),
      id: `itm-${index}-${s}-${q}`,
      text,
      responseType: type,
      weight: type === 'text' ? 0 : weight,
      required: type !== 'text',
      noteRequiredOnFail: type !== 'text',
      evidenceRequiredOnFail: s === 1 && q === 0,
      min: type === 'numeric' ? 0 : null,
      max: type === 'numeric' ? 2 : null,
    })),
  }));
}

export function buildSeed(today: string = todayISO()): Database {
  const stamp = `${shiftDate(today, -230)}T04:00:00.000Z`;
  const settings = defaultSettings();
  const base = (ref: string, id: string) => ({ id, ref, createdAt: stamp, updatedAt: stamp, rev: 1, archived: false });
  const pad = (n: number, width: number) => String(n).padStart(width, '0');

  const db: Database = {
    schemaVersion: SCHEMA_VERSION,
    seededAt: today,
    departments: DEPARTMENTS.map(([name, site], i) => ({ ...base(`DEP-${pad(i + 1, 2)}`, `dep-${i}`), name, site, ownerId: 'usr-0', active: true })),
    users: STAFF.map(([name, role, dept], i) => ({
      ...base(`STF-${pad(i + 1, 3)}`, `usr-${i}`),
      name,
      role,
      departmentId: `dep-${dept}`,
      email: `${name.toLowerCase().replace(' ', '.')}@kurinji-demo.example`,
      active: true,
    })),
    programs: [],
    templates: [],
    audits: [],
    findings: [],
    actions: [],
    reports: [],
    comments: [],
    activity: [],
    settings,
  };
  settings.numbering.department.next = DEPARTMENTS.length + 1;
  settings.numbering.user.next = STAFF.length + 1;
  STAFF.forEach(([, role, dept], i) => {
    if (role === 'dept_owner') db.departments[dept]!.ownerId = `usr-${i}`;
  });

  /** A context for a user acting on a given day relative to today. */
  const at = (offset: number, user = 0, hour = 5): Ctx => {
    const date = shiftDate(today, offset);
    return makeCtx(db, db.users[user]!, date, `${date}T${pad(hour, 2)}:30:00.000Z`);
  };
  const workday = (offset: number): number => (weekday(shiftDate(today, offset)) === 0 ? offset + 1 : offset);

  const templateIds: string[] = [];
  const programIds: string[] = [];
  PROGRAMS.forEach((p, i) => {
    const programId = saveProgram(at(-220), { name: p.name, departmentId: `dep-${p.dept}`, objective: p.objective, active: true });
    const templateId = createTemplate(at(-215, 1), programId, `${p.name} checklist`);
    saveTemplate(at(-214, 1), templateId, {
      name: `${p.name} checklist`,
      changeNote: 'Initial version',
      scoring: { passMark: 75, ratingFailAtOrBelow: 2 },
      sections: sectionsFor(p, i),
    });
    submitTemplate(at(-212, 1), templateId);
    decideTemplate(at(-210, 3), templateId, true, 'Agreed for demonstration use');
    programIds.push(programId);
    templateIds.push(templateId);
  });

  // Version history: a second published version, one draft and one awaiting review.
  const v2 = newVersionFrom(at(-190, 1), templateIds[0]!);
  submitTemplate(at(-189, 1), v2);
  decideTemplate(at(-188, 3), v2, true, 'Wording refresh');
  templateIds[0] = v2;
  newVersionFrom(at(-6, 1), templateIds[1]!);
  submitTemplate(at(-3, 1), newVersionFrom(at(-5, 1), templateIds[3]!));

  interface Plan {
    program: number;
    day: number;
    auditor: number;
    reviewer: number;
    stage: 'scheduled' | 'cancelled' | 'in_progress' | 'submitted' | 'returned' | 'approved';
    /** Item positions ("section-question") recorded as nonconforming. */
    fails?: string[];
  }
  const plans: Plan[] = [
    { program: 0, day: -176, auditor: 1, reviewer: 3, stage: 'approved', fails: ['0-0', '1-0'] },
    { program: 1, day: -158, auditor: 2, reviewer: 3, stage: 'approved', fails: ['0-0'] },
    { program: 3, day: -132, auditor: 1, reviewer: 4, stage: 'approved', fails: ['0-1', '1-2'] },
    { program: 5, day: -110, auditor: 2, reviewer: 3, stage: 'approved', fails: ['0-0'] },
    { program: 0, day: -86, auditor: 2, reviewer: 4, stage: 'approved', fails: ['0-0', '0-2'] },
    { program: 7, day: -64, auditor: 1, reviewer: 3, stage: 'approved', fails: ['0-1', '1-0'] },
    { program: 1, day: -44, auditor: 1, reviewer: 4, stage: 'approved', fails: ['0-0', '1-0', '1-2'] },
    { program: 3, day: -24, auditor: 2, reviewer: 3, stage: 'approved', fails: ['0-0', '0-1'] },
    { program: 2, day: -9, auditor: 2, reviewer: 4, stage: 'submitted', fails: ['0-1'] },
    { program: 4, day: -7, auditor: 1, reviewer: 3, stage: 'returned', fails: ['1-0'] },
    { program: 0, day: -2, auditor: 1, reviewer: 4, stage: 'in_progress', fails: ['0-1'] },
    { program: 6, day: -5, auditor: 1, reviewer: 3, stage: 'scheduled' },
    { program: 7, day: 4, auditor: 2, reviewer: 3, stage: 'scheduled' },
    { program: 1, day: 11, auditor: 2, reviewer: 4, stage: 'scheduled' },
    { program: 5, day: 19, auditor: 1, reviewer: 4, stage: 'scheduled' },
    { program: 2, day: -30, auditor: 2, reviewer: 3, stage: 'cancelled' },
  ];

  const auditIds: string[] = [];
  plans.forEach((plan, index) => {
    const p = PROGRAMS[plan.program]!;
    const day = workday(plan.day);
    const planned = shiftDate(today, day);
    const id = saveAudit(at(day - 12), {
      title: `${p.name} — ${index < 8 ? 'periodic review' : 'follow-up review'}`,
      programId: programIds[plan.program]!,
      templateId: templateIds[plan.program]!,
      departmentId: `dep-${p.dept}`,
      auditorId: `usr-${plan.auditor}`,
      reviewerId: `usr-${plan.reviewer}`,
      plannedDate: planned,
      dueDate: shiftDate(planned, plan.stage === 'scheduled' && plan.day < 0 ? 3 : 7),
      scopeNote: `${p.objective} Sample-based walk-through.`,
    });
    auditIds.push(id);
    if (plan.stage === 'scheduled') return;
    if (plan.stage === 'cancelled') {
      cancelAudit(at(day - 2), id, 'Department shutdown for stock-take; to be rescheduled.');
      return;
    }
    startAudit(at(day, plan.auditor, 4), id);
    const audit = db.audits.find((a) => a.id === id)!;
    const items = allItems(audit.snapshot!.sections);
    items.forEach((item, n) => {
      if (plan.stage === 'in_progress' && n > 2) return;
      const [, s, q] = item.id.split('-');
      const failed = plan.fails?.includes(`${s}-${q}`) ?? false;
      const result = {
        pass_fail: failed ? 'fail' : 'pass',
        yes_no_na: failed ? 'no' : 'yes',
        rating_1_5: failed ? '2' : String(4 + ((n + index) % 2)),
        numeric: failed ? '5' : String((n + index) % 3),
        text: 'No additional remarks.',
      }[item.responseType];
      saveResponse(at(day, plan.auditor, 5), id, item.id, {
        result,
        note: failed ? `Observed gap: ${item.text.replace('?', '')} — not met in the sample.` : '',
        evidenceRef: failed && item.evidenceRequiredOnFail ? `Photo log ${audit.ref}/${item.code}` : '',
        evidenceData: '',
      });
    });
    if (plan.stage === 'in_progress') return;
    submitAudit(at(day + 1, plan.auditor), id);
    if (plan.stage === 'approved') reviewAudit(at(day + 3, plan.reviewer), id, true, 'Observations consistent with the sample.');
    if (plan.stage === 'returned') reviewAudit(at(day + 2, plan.reviewer), id, false, 'Please add more detail to the facility observations.');
  });

  interface Raise {
    audit: number;
    item: string;
    severity: string;
    /** Corrective action outcome. */
    outcome: 'closed' | 'pending' | 'reopened' | 'progress' | 'planned' | 'none';
    due: number;
  }
  const raises: Raise[] = [
    { audit: 0, item: '0-0', severity: 'Medium', outcome: 'closed', due: 20 },
    { audit: 0, item: '1-0', severity: 'High', outcome: 'closed', due: 14 },
    { audit: 1, item: '0-0', severity: 'High', outcome: 'closed', due: 14 },
    { audit: 2, item: '0-1', severity: 'Critical', outcome: 'closed', due: 7 },
    { audit: 2, item: '1-2', severity: 'High', outcome: 'closed', due: 21 },
    { audit: 3, item: '0-0', severity: 'Medium', outcome: 'closed', due: 30 },
    { audit: 4, item: '0-0', severity: 'Medium', outcome: 'closed', due: 25 },
    { audit: 4, item: '0-2', severity: 'Low', outcome: 'progress', due: 40 },
    { audit: 5, item: '0-1', severity: 'High', outcome: 'reopened', due: 30 },
    { audit: 5, item: '1-0', severity: 'Low', outcome: 'closed', due: 30 },
    { audit: 6, item: '0-0', severity: 'High', outcome: 'pending', due: 30 },
    { audit: 6, item: '1-0', severity: 'Medium', outcome: 'progress', due: 20 },
    { audit: 6, item: '1-2', severity: 'Low', outcome: 'planned', due: 60 },
    { audit: 7, item: '0-0', severity: 'Medium', outcome: 'pending', due: 45 },
    { audit: 7, item: '0-1', severity: 'Critical', outcome: 'planned', due: 12 },
    { audit: 8, item: '0-1', severity: 'Medium', outcome: 'none', due: 30 },
  ];

  raises.forEach((raise, n) => {
    const audit = db.audits.find((a) => a.id === auditIds[raise.audit])!;
    const plan = plans[raise.audit]!;
    const [s, q] = raise.item.split('-');
    const itemId = `itm-${plan.program}-${s}-${q}`;
    const item = allItems(audit.snapshot!.sections).find((i) => i.id === itemId)!;
    const program = PROGRAMS[plan.program]!;
    const owner = db.departments[program.dept]!.ownerId;
    // Departments without a named action owner keep the action with their department owner.
    const actionOwner = { 0: 9, 1: 10, 3: 11, 7: 8 }[program.dept] ?? 0;
    const [causeNote, actionPlan] = REMEDIES[n % REMEDIES.length]!;
    const day = Math.min(workday(plan.day) + 3, 0);
    const findingId = saveFinding(at(day, plan.auditor, 7), {
      auditId: audit.id,
      itemId,
      category: program.category,
      severity: raise.severity,
      description: `${item.text.replace('?', '')}: the sampled evidence did not meet the checklist expectation.`,
      ownerId: owner,
      targetDate: shiftDate(today, day + raise.due),
    });
    if (raise.outcome === 'none') return;
    const actionId = saveAction(at(day, 0, 8), {
      findingId,
      causeNote,
      actionPlan: `${actionPlan} (item ${item.code}, ${program.name}).`,
      ownerId: `usr-${actionOwner}`,
      dueDate: shiftDate(today, day + raise.due),
      evidenceNote: '',
      evidenceRef: '',
      verifierId: n % 2 ? 'usr-3' : 'usr-4',
    });
    if (raise.outcome === 'planned') return;
    const verifier = n % 2 ? 3 : 4;
    const step = (days: number) => Math.min(day + days, 0);
    startAction(at(step(2), actionOwner), actionId);
    if (raise.outcome === 'progress') return;
    submitAction(at(step(Math.max(3, Math.round(raise.due * 0.6))), actionOwner), actionId, 'Checklist sheet and photos filed by the owner.', `Folder ${audit.ref}`);
    if (raise.outcome === 'pending') return;
    verifyAction(
      at(step(Math.max(5, Math.round(raise.due * 0.6) + (n % 4) * 3)), verifier),
      actionId,
      raise.outcome === 'closed' ? 'effective' : 'not_effective',
      raise.outcome === 'closed' ? 'Spot check confirmed the routine is followed.' : 'Spot check still showed the gap on one shift.',
    );
  });

  auditIds.slice(0, 8).forEach((auditId, i) => {
    const audit = db.audits.find((a) => a.id === auditId)!;
    const day = workday(plans[i]!.day) + 4;
    const reviewer = plans[i]!.reviewer;
    const id = saveReport(at(day), {
      auditId,
      reviewerId: `usr-${reviewer}`,
      periodFrom: shiftDate(audit.plannedDate, -30),
      periodTo: audit.plannedDate,
      includeOpenActions: true,
      resultSummary: `Sample-based review of ${audit.title.split(' — ')[0]}. Gaps were recorded as findings and assigned for correction.`,
    });
    if (i === 7) return;
    submitReport(at(day), id);
    if (i === 6) return;
    decideReport(at(Math.min(day + 2, 0), reviewer), id, true, 'Approved for internal demonstration.');
  });

  addComment(at(-4, 5), 'audit', auditIds[0]!, 'Storage team has been briefed on the recorded gaps.');
  addComment(at(-1, 0), 'finding', db.findings[14]!.id, 'Please prioritise: critical target date is close.');

  db.activity.sort((a, b) => b.at.localeCompare(a.at));
  return db;
}
