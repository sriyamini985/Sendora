import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  LogOut,
  Menu,
  MailWarning,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type { NavSection } from '../../types';

interface HeaderProps {
  title: string;
  onOpenMobileSidebar: () => void;
  onNavigate: (section: NavSection) => void;
}

export const Header: React.FC<HeaderProps> = ({
  title,
  onOpenMobileSidebar,
  onNavigate,
}) => {
  const { admin, gmailStatus, logout } = useAuth();

  const renderGmailBadge = () => {
    if (!gmailStatus) return null;

    if (!gmailStatus.configured) {
      return (
        <button
          type="button"
          onClick={() => onNavigate('gmail-settings')}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100"
        >
          <AlertTriangle className="w-3.5 h-3.5" />
          <span>OAuth Setup Required</span>
        </button>
      );
    }

    if (!gmailStatus.connected) {
      return (
        <button
          type="button"
          onClick={() => onNavigate('gmail-settings')}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100"
        >
          <MailWarning className="w-3.5 h-3.5" />
          <span>Gmail Disconnected</span>
        </button>
      );
    }

    if (!gmailStatus.accountMatchesExpected) {
      return (
        <button
          type="button"
          onClick={() => onNavigate('gmail-settings')}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100"
        >
          <AlertTriangle className="w-3.5 h-3.5" />
          <span>Wrong Account ({gmailStatus.connectedEmail})</span>
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={() => onNavigate('gmail-settings')}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-teal-50 text-teal-800 border border-teal-200 hover:bg-teal-100"
      >
        <CheckCircle2 className="w-3.5 h-3.5 text-teal-600" />
        <span className="hidden sm:inline">Connected:</span>
        <span>{gmailStatus.connectedEmail}</span>
      </button>
    );
  };

  return (
    <header className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4 sticky top-0 z-20">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileSidebar}
          className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
        >
          <Menu className="w-5 h-5" />
        </button>
        <h1 className="text-lg sm:text-xl font-bold text-[#0F294A] tracking-tight">{title}</h1>
      </div>

      <div className="flex items-center gap-3">
        {renderGmailBadge()}

        <div className="hidden md:flex flex-col items-end text-xs">
          <span className="font-semibold text-slate-800">{admin?.name}</span>
          <span className="text-slate-500">{admin?.email}</span>
        </div>

        <button
          type="button"
          onClick={() => void logout()}
          title="Sign Out"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-200"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Sign Out</span>
        </button>
      </div>
    </header>
  );
};
