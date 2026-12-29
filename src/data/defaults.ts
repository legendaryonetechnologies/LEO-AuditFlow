import { DEFAULT_PERMISSIONS } from '@/domain/permissions';
import type { Settings } from '@/domain/types';

export const defaultSettings = (): Settings => ({
  company: {
    name: 'Kurinji Components (fictional)',
    legalLine: 'Fictional business used for demonstration only',
    address: 'Plot 14, Demo Industrial Estate, Coimbatore 641021, Tamil Nadu',
    phone: '+91 90000 00000',
    email: 'audits@kurinji-demo.example',
    website: 'https://www.legendaryone.in',
  },
  numbering: {
    program: { prefix: 'PRG-', pad: 3, next: 1 },
    template: { prefix: 'TPL-', pad: 3, next: 1 },
    audit: { prefix: 'AUD-', pad: 3, next: 1 },
    finding: { prefix: 'FND-', pad: 3, next: 1 },
    action: { prefix: 'CAP-', pad: 3, next: 1 },
    report: { prefix: 'RPT-', pad: 3, next: 1 },
    department: { prefix: 'DEP-', pad: 2, next: 1 },
    user: { prefix: 'STF-', pad: 3, next: 1 },
  },
  categories: ['Housekeeping', 'Documentation', 'Process adherence', 'Safety practice', 'Equipment upkeep', 'Records & cash', 'Service quality'],
  severities: [
    { name: 'Low', targetDays: 45 },
    { name: 'Medium', targetDays: 30 },
    { name: 'High', targetDays: 14 },
    { name: 'Critical', targetDays: 7 },
  ],
  sites: ['Coimbatore Unit', 'Hosur Plant', 'Chennai Office', 'Madurai Centre'],
  rules: {
    defaultPassMark: 75,
    defaultRatingFail: 2,
    maxAuditsPerAuditorPerDay: 1,
    blockOwnDepartment: true,
    blockDepartmentClash: false,
    reminderDays: 14,
    requireSeparateTemplateApprover: true,
  },
  schedule: { workingDays: [1, 2, 3, 4, 5, 6], startTime: '09:30', endTime: '18:00', blockNonWorking: true },
  notifications: { overdue: true, approvals: true, upcoming: true, reopened: true },
  print: { footer: 'Fictional demonstration report. Not a certification or compliance determination.', showLogo: true, showSignatureLines: true, paper: 'a4' },
  display: { dateFormat: 'dd MMM yyyy', timeFormat: '12h', pageSize: 10 },
  theme: 'light',
  permissions: structuredClone(DEFAULT_PERMISSIONS),
});
