import { Component, lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter, RouterProvider, useRouteError } from 'react-router-dom';
import { ActionBoardPage, ActionDetail, ActionsPage } from './features/capa/ActionPages';
import { NotFound } from './features/common';
import { ExecutionPage, ObservationsPage, WorkbenchPage } from './features/execution/ExecutionPages';
import { FindingDetail, FindingMatrixPage, FindingsPage } from './features/findings/FindingPages';
import { ProgramDetail, ProgramsPage } from './features/programs/ProgramPages';
import { TemplateDetail, TemplatesPage } from './features/programs/TemplatePages';
import { QueuePage, ReportDetail, ReportsPage } from './features/reports/ReportPages';
import { AuditDetail } from './features/schedule/AuditDetail';
import { AuditCalendarPage, AuditsPage } from './features/schedule/AuditPages';
import { SettingsPage } from './features/settings/SettingsPages';
import { AppShell } from './features/shell/AppShell';
import { Empty, Panel } from './ui/base';

// The chart-heavy screens load on demand.
const Dashboard = lazy(() => import('./features/dashboard/Dashboard').then((m) => ({ default: m.Dashboard })));
const AnalyticsPage = lazy(() => import('./features/analytics/Analytics').then((m) => ({ default: m.AnalyticsPage })));

const deferred = (page: ReactNode) => <Suspense fallback={<p role="status" className="p-4 text-muted">Loading…</p>}>{page}</Suspense>;

const Failure = () => (
  <Panel>
    <Empty
      title="This screen could not be displayed"
      hint="Your stored data has not been changed. Reload the page to try again."
      action={
        <button type="button" className="btn" onClick={() => window.location.reload()}>
          Reload
        </button>
      }
    />
  </Panel>
);

function RouteError() {
  console.error(useRouteError());
  return <Failure />;
}

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <Failure /> : this.props.children;
  }
}

const router = createBrowserRouter([
  {
    element: <AppShell />,
    children: [
      {
        errorElement: <RouteError />,
        children: [
          { path: '/', element: deferred(<Dashboard />) },
          { path: '/programs', element: <ProgramsPage /> },
          { path: '/programs/:id', element: <ProgramDetail /> },
          { path: '/templates', element: <TemplatesPage /> },
          { path: '/templates/:id', element: <TemplateDetail /> },
          { path: '/audits', element: <AuditsPage /> },
          { path: '/audits/calendar', element: <AuditCalendarPage /> },
          { path: '/audits/:id', element: <AuditDetail /> },
          { path: '/execution', element: <ExecutionPage /> },
          { path: '/execution/observations', element: <ObservationsPage /> },
          { path: '/execution/:id', element: <WorkbenchPage /> },
          { path: '/findings', element: <FindingsPage /> },
          { path: '/findings/matrix', element: <FindingMatrixPage /> },
          { path: '/findings/:id', element: <FindingDetail /> },
          { path: '/actions', element: <ActionsPage /> },
          { path: '/actions/board', element: <ActionBoardPage /> },
          { path: '/actions/:id', element: <ActionDetail /> },
          { path: '/queue', element: <QueuePage /> },
          { path: '/reports', element: <ReportsPage /> },
          { path: '/reports/:id', element: <ReportDetail /> },
          { path: '/analytics', element: deferred(<AnalyticsPage />) },
          { path: '/settings', element: <SettingsPage /> },
          { path: '/settings/:section', element: <SettingsPage /> },
          { path: '*', element: <NotFound /> },
        ],
      },
    ],
  },
]);

export function App() {
  return (
    <Boundary>
      <RouterProvider router={router} />
    </Boundary>
  );
}
