import React from 'react';
import {
  LayoutDashboard,
  Send,
  Users,
  FileCode2,
  History,
  FileSpreadsheet,
  ShieldBan,
  Settings,
  X,
} from 'lucide-react';
import type { NavSection } from '../../types';
import { useAuth } from '../../context/AuthContext';

interface SidebarProps {
  active: NavSection;
  onNavigate: (section: NavSection) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: React.FC<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'new-campaign', label: 'New Campaign', icon: Send },
  { id: 'recipients', label: 'Contacts & Lists', icon: Users },
  { id: 'templates', label: 'Email Templates', icon: FileCode2 },
  { id: 'history', label: 'Campaign History', icon: History },
  { id: 'reports', label: 'Reports', icon: FileSpreadsheet },
  { id: 'suppression', label: 'Suppression & Opt-Outs', icon: ShieldBan },
  { id: 'gmail-settings', label: 'Sender & Security', icon: Settings },
];

export const Sidebar: React.FC<SidebarProps> = ({
  active,
  onNavigate,
  mobileOpen,
  onCloseMobile,
}) => {
  const { gmailStatus } = useAuth();

  const navContent = (
    <div className="flex flex-col h-full bg-[#0F294A] text-white w-64">
      <div className="px-5 py-5 border-b border-white/10 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-teal-500/20 border border-teal-400/30 flex items-center justify-center shrink-0">
            <svg viewBox="0 0 64 64" className="w-6 h-6" fill="none">
              <path d="M10 20L54 11L42 53L31 35L10 20Z" fill="#0D9488" />
              <path d="M54 11L31 35L25 45L26 31L54 11Z" fill="#5EEAD4" />
            </svg>
          </div>
          <div>
            <div className="text-base font-bold leading-tight tracking-tight">Sendora</div>
            <div className="text-[10px] text-teal-300 font-medium tracking-wide">
              Send Smarter. Reach Further.
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden text-slate-300 hover:text-white p-1"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-5 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = active === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onNavigate(item.id);
                onCloseMobile();
              }}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                isActive
                  ? 'bg-[#0D9488] text-white shadow-sm'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Icon className={`w-4 h-4 ${isActive ? 'text-white' : 'text-teal-300'}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-white/10 text-[11px] text-slate-300">
        <div className="font-semibold text-teal-300 mb-0.5">Verified Sender</div>
        <div className="truncate text-slate-200">
          {gmailStatus?.expectedSenderEmail ?? 'Not configured'}
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block shrink-0">{navContent}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/50" onClick={onCloseMobile} />
          <div className="relative z-10">{navContent}</div>
        </div>
      )}
    </>
  );
};
