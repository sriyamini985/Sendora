import React, { useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import type { NavSection } from './types';
import { LoginPage } from './components/auth/LoginPage';
import { Sidebar } from './components/layout/Sidebar';
import { Header } from './components/layout/Header';
import { DashboardPage } from './components/dashboard/DashboardPage';
import { RecipientsPage } from './components/recipients/RecipientsPage';
import { TemplatesPage } from './components/templates/TemplatesPage';
import { NewCampaignWizard } from './components/campaigns/NewCampaignWizard';
import { CampaignHistoryPage } from './components/campaigns/CampaignHistoryPage';
import { CampaignLiveMonitor } from './components/campaigns/CampaignLiveMonitor';
import { ReportsPage } from './components/reports/ReportsPage';
import { GmailSettingsPage } from './components/settings/GmailSettingsPage';
import { SuppressionPage } from './components/compliance/SuppressionPage';

const SECTION_TITLES: Record<NavSection, string> = {
  dashboard: 'Sendora Dashboard',
  'new-campaign': 'New Bulk Email Campaign',
  recipients: 'Contacts & Recipient Lists',
  templates: 'HTML Email Template Builder',
  history: 'Campaign History',
  reports: 'Delivery Reports & Analytics',
  suppression: 'Suppression & Opt-Out Compliance',
  'gmail-settings': 'Sender, Deliverability & Security',
};

function pathToSection(pathname: string): NavSection {
  if (pathname.startsWith('/gmail-settings')) return 'gmail-settings';
  if (pathname.startsWith('/new-campaign')) return 'new-campaign';
  if (pathname.startsWith('/recipients')) return 'recipients';
  if (pathname.startsWith('/templates')) return 'templates';
  if (pathname.startsWith('/history')) return 'history';
  if (pathname.startsWith('/reports')) return 'reports';
  if (pathname.startsWith('/suppression')) return 'suppression';
  return 'dashboard';
}

const AuthenticatedShell: React.FC = () => {
  const { admin, loading } = useAuth();
  const [section, setSection] = useState<NavSection>(() =>
    pathToSection(window.location.pathname)
  );
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [monitorCampaignId, setMonitorCampaignId] = useState<string | null>(null);
  const [reportCampaignId, setReportCampaignId] = useState<string | null>(null);

  useEffect(() => {
    const onPop = () => setSection(pathToSection(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = (next: NavSection) => {
    setMonitorCampaignId(null);
    setSection(next);
    const nextPath = next === 'dashboard' ? '/' : `/${next}`;
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-500">
        Loading Sendora workspace...
      </div>
    );
  }

  if (!admin) {
    return <LoginPage />;
  }

  const openMonitor = (campaignId: string) => {
    setMonitorCampaignId(campaignId);
    setSection('history');
  };

  const openReport = (campaignId: string) => {
    setMonitorCampaignId(null);
    setReportCampaignId(campaignId);
    setSection('reports');
  };

  return (
    <div className="min-h-screen flex bg-slate-50">
      <Sidebar
        active={section}
        onNavigate={navigate}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <Header
          title={
            monitorCampaignId
              ? 'Campaign Live Queue Monitor'
              : SECTION_TITLES[section]
          }
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
          onNavigate={navigate}
        />

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {monitorCampaignId ? (
            <div className="space-y-4">
              <button
                type="button"
                onClick={() => setMonitorCampaignId(null)}
                className="text-xs font-semibold text-[#0F294A] hover:underline"
              >
                ← Back to Campaign History
              </button>
              <CampaignLiveMonitor
                campaignId={monitorCampaignId}
                onOpenReport={openReport}
              />
            </div>
          ) : section === 'dashboard' ? (
            <DashboardPage
              onNavigate={navigate}
              onOpenCampaignMonitor={openMonitor}
              onOpenCampaignReport={openReport}
            />
          ) : section === 'new-campaign' ? (
            <NewCampaignWizard
              onOpenReport={openReport}
              onNavigateSettings={() => navigate('gmail-settings')}
            />
          ) : section === 'recipients' ? (
            <RecipientsPage />
          ) : section === 'templates' ? (
            <TemplatesPage />
          ) : section === 'history' ? (
            <CampaignHistoryPage
              onNewCampaign={() => navigate('new-campaign')}
              onOpenMonitor={openMonitor}
              onOpenReport={openReport}
            />
          ) : section === 'reports' ? (
            <ReportsPage initialCampaignId={reportCampaignId} />
          ) : section === 'suppression' ? (
            <SuppressionPage />
          ) : (
            <GmailSettingsPage />
          )}
        </main>
      </div>
    </div>
  );
};

export function App() {
  return (
    <AuthProvider>
      <AuthenticatedShell />
    </AuthProvider>
  );
}

export default App;
