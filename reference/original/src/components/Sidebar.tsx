import React from 'react';
import {
  LayoutDashboard,
  MessageSquare,
  Film,
  LayoutGrid,
  Zap,
  GitBranch,
  Settings,
  Shield,
  LogIn,
  LogOut,
  Lock,
  Download,
  Bot,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

export type NavTab =
  | 'home'
  | 'chat'
  | 'studio'
  | 'workflows'
  | 'tools'
  | 'bots'
  | 'aethi-hub'
  | 'settings';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  isCompact?: boolean;
  theme: 'dark' | 'light';
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'AF';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  isCompact = false,
  theme,
}) => {
  const isDark = theme === 'dark';
  const { user, authBusy, isAdmin, signOutUser, lockSession } = useAuth();

  const displayName = user?.displayName || 'Local Operator';
  const initials = getInitials(displayName);

  const handleDownloadAethiClient = () => {
    const bridgeScript = `#!/usr/bin/env python3
"""
Aethi Local Executor Bridge v4.2
100% Local-First Offline Automation Agent
"""
import os, sys, time
print("Starting Aethi Local Executor Bridge...")
`;
    const blob = new Blob([bridgeScript], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'aethi_local_executor_v42.py';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const navBtnClass = (isActive: boolean) =>
    `w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-all group whitespace-nowrap ${
      isActive
        ? isDark
          ? 'bg-red-600/15 text-red-400 border border-red-500/30 shadow-sm shadow-red-950'
          : 'bg-red-600 text-white font-semibold shadow-md shadow-red-200'
        : isDark
        ? 'hover:bg-neutral-800/60 text-neutral-400 hover:text-white'
        : 'hover:bg-neutral-100 text-neutral-600 hover:text-neutral-900'
    }`;

  const navTabsList: NavTab[] = ['home', 'chat', 'studio', 'workflows', 'tools', 'bots', 'aethi-hub', 'settings'];
  const navRefs = React.useRef<Record<string, HTMLButtonElement | null>>({});

  const handleNavKeyDown = (e: React.KeyboardEvent, currentTab: NavTab) => {
    const idx = navTabsList.indexOf(currentTab);
    if (idx === -1) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      e.preventDefault();
      const nextIdx = (idx + 1) % navTabsList.length;
      const nextTab = navTabsList[nextIdx];
      onSelectTab(nextTab);
      navRefs.current[nextTab]?.focus();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const prevIdx = (idx - 1 + navTabsList.length) % navTabsList.length;
      const prevTab = navTabsList[prevIdx];
      onSelectTab(prevTab);
      navRefs.current[prevTab]?.focus();
    }
  };

  return (
    <aside
      className={`h-screen flex flex-col justify-between shrink-0 transition-all duration-300 z-30 select-none ${
        isCompact ? 'w-20' : 'w-72'
      } ${
        isDark
          ? 'bg-[#0f1118]/90 border-r border-neutral-800/80 text-neutral-300'
          : 'bg-white/95 border-r border-neutral-200 text-neutral-700 shadow-sm'
      } backdrop-blur-xl`}
    >
      {/* Top Header / Branding */}
      <div className="p-5 pb-3">
        <button
          type="button"
          onClick={() => onSelectTab('home')}
          className="flex items-center gap-3.5 mb-4 text-left w-full cursor-pointer"
        >
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-red-500 to-red-700 flex items-center justify-center shadow-lg shadow-red-600/25 font-bold text-xl text-white tracking-wider shrink-0">
            A
          </div>

          {!isCompact && (
            <div className="flex flex-col min-w-0">
              <div className="flex items-center gap-1.5">
                <span className={`font-bold text-lg tracking-tight ${isDark ? 'text-white' : 'text-neutral-900'}`}>
                  AethexFlow
                </span>
              </div>
              <span className="text-[10px] tracking-wider font-semibold text-neutral-400 uppercase truncate">
                Local-First Edge Studio
              </span>
            </div>
          )}
        </button>

        {/* Download Aethi CTA Button */}
        {!isCompact && (
          <button
            onClick={handleDownloadAethiClient}
            className="w-full mb-3 py-2 px-3 rounded-xl bg-red-600/20 hover:bg-red-600/30 border border-red-500/40 text-red-300 hover:text-white text-xs font-bold flex items-center justify-center gap-2 transition-all shadow-sm"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download Aethi Client</span>
          </button>
        )}
      </div>

      {/* Navigation Sections */}
      <nav aria-label="Main workspace navigation" className="flex-1 overflow-y-auto px-3.5 space-y-6">
        {/* Core Platform */}
        <div>
          {!isCompact && (
            <p className="px-3 text-[10px] font-bold uppercase tracking-wider text-neutral-400 mb-2">
              Core Platform
            </p>
          )}
          <div className="space-y-1">
            <button
              type="button"
              ref={(el) => {
                navRefs.current['home'] = el;
              }}
              onClick={() => onSelectTab('home')}
              onKeyDown={(e) => handleNavKeyDown(e, 'home')}
              className={navBtnClass(activeTab === 'home')}
              title="Home Dashboard (Arrow keys to navigate)"
            >
              <div className="flex items-center gap-3">
                <LayoutDashboard
                  className={`w-4 h-4 transition-transform group-hover:scale-110 ${
                    activeTab === 'home' ? (isDark ? 'text-red-400' : 'text-white') : 'text-neutral-400'
                  }`}
                />
                {!isCompact && <span>Home Dashboard</span>}
              </div>
            </button>

            <button
              type="button"
              ref={(el) => {
                navRefs.current['chat'] = el;
              }}
              onClick={() => onSelectTab('chat')}
              onKeyDown={(e) => handleNavKeyDown(e, 'chat')}
              className={navBtnClass(activeTab === 'chat')}
              title="AI Chat Assistant (Arrow keys to navigate)"
            >
              <div className="flex items-center gap-3">
                <MessageSquare
                  className={`w-4 h-4 transition-transform group-hover:scale-110 ${
                    activeTab === 'chat' ? (isDark ? 'text-red-400' : 'text-white') : 'text-neutral-400'
                  }`}
                />
                {!isCompact && <span>AI Chat Assistant</span>}
              </div>
            </button>
          </div>
        </div>

        {/* Studios & AI Tools */}
        <div>
          {!isCompact && (
            <p className="px-3 text-[10px] font-bold uppercase tracking-wider text-neutral-400 mb-2">
              Studios & AI Tools
            </p>
          )}
          <div className="space-y-1">
            <button
              type="button"
              ref={(el) => {
                navRefs.current['studio'] = el;
              }}
              onClick={() => onSelectTab('studio')}
              onKeyDown={(e) => handleNavKeyDown(e, 'studio')}
              className={navBtnClass(activeTab === 'studio')}
              title="Video & Photo Studio (Arrow keys to navigate)"
            >
              <div className="flex items-center gap-3">
                <Film
                  className={`w-4 h-4 transition-transform group-hover:scale-110 ${
                    activeTab === 'studio' ? (isDark ? 'text-red-400' : 'text-white') : 'text-neutral-400'
                  }`}
                />
                {!isCompact && <span>Video & Photo Studio</span>}
              </div>
            </button>

            <button
              type="button"
              ref={(el) => {
                navRefs.current['workflows'] = el;
              }}
              onClick={() => onSelectTab('workflows')}
              onKeyDown={(e) => handleNavKeyDown(e, 'workflows')}
              className={navBtnClass(activeTab === 'workflows')}
              title="Workflow DAG Visualizer (Arrow keys to navigate)"
            >
              <div className="flex items-center gap-3">
                <GitBranch
                  className={`w-4 h-4 transition-transform group-hover:scale-110 ${
                    activeTab === 'workflows' ? (isDark ? 'text-red-400' : 'text-white') : 'text-neutral-400'
                  }`}
                />
                {!isCompact && <span>Workflow DAG</span>}
              </div>
            </button>

            <button
              type="button"
              ref={(el) => {
                navRefs.current['tools'] = el;
              }}
              onClick={() => onSelectTab('tools')}
              onKeyDown={(e) => handleNavKeyDown(e, 'tools')}
              className={navBtnClass(activeTab === 'tools')}
              title="Tools & Utilities Grid (Arrow keys to navigate)"
            >
              <div className="flex items-center gap-3">
                <LayoutGrid
                  className={`w-4 h-4 transition-transform group-hover:scale-110 ${
                    activeTab === 'tools' ? (isDark ? 'text-red-400' : 'text-white') : 'text-neutral-400'
                  }`}
                />
                {!isCompact && <span>Tools & Utilities</span>}
              </div>
            </button>

            <button
              type="button"
              ref={(el) => {
                navRefs.current['bots'] = el;
              }}
              onClick={() => onSelectTab('bots')}
              onKeyDown={(e) => handleNavKeyDown(e, 'bots')}
              className={navBtnClass(activeTab === 'bots')}
              title="Aethi Local Executor Hub (Arrow keys to navigate)"
            >
              <div className="flex items-center gap-3">
                <Zap
                  className={`w-4 h-4 transition-transform group-hover:scale-110 ${
                    activeTab === 'bots' ? (isDark ? 'text-red-400' : 'text-white') : 'text-neutral-400'
                  }`}
                />
                {!isCompact && <span>Aethi Local Executor</span>}
              </div>
            </button>

            <button
              type="button"
              ref={(el) => {
                navRefs.current['aethi-hub'] = el;
              }}
              onClick={() => onSelectTab('aethi-hub')}
              onKeyDown={(e) => handleNavKeyDown(e, 'aethi-hub')}
              className={navBtnClass(activeTab === 'aethi-hub')}
              title="Aethi Hub & Bot Control Center (Arrow keys to navigate)"
            >
              <div className="flex items-center gap-3">
                <Bot
                  className={`w-4 h-4 transition-transform group-hover:scale-110 ${
                    activeTab === 'aethi-hub' ? (isDark ? 'text-red-400' : 'text-white') : 'text-neutral-400'
                  }`}
                />
                {!isCompact && <span>Aethi Hub (Bot)</span>}
              </div>
            </button>
          </div>
        </div>

        {/* System */}
        <div>
          {!isCompact && (
            <p className="px-3 text-[10px] font-bold uppercase tracking-wider text-neutral-400 mb-2">
              System
            </p>
          )}
          <div className="space-y-1">
            <button
              type="button"
              ref={(el) => {
                navRefs.current['settings'] = el;
              }}
              onClick={() => onSelectTab('settings')}
              onKeyDown={(e) => handleNavKeyDown(e, 'settings')}
              className={navBtnClass(activeTab === 'settings')}
              title="Settings & Security (Arrow keys to navigate)"
            >
              <div className="flex items-center gap-3">
                <Settings
                  className={`w-4 h-4 transition-transform group-hover:scale-110 ${
                    activeTab === 'settings' ? (isDark ? 'text-red-400' : 'text-white') : 'text-neutral-400'
                  }`}
                />
                {!isCompact && <span>Settings & Security</span>}
              </div>
              {!isCompact && (
                <Shield className={`w-3.5 h-3.5 ${activeTab === 'settings' && !isDark ? 'text-white' : 'text-red-400'}`} />
              )}
            </button>
          </div>
        </div>
      </nav>

      {/* Local Vault Account Footer */}
      <div className={`p-4 border-t ${isDark ? 'border-neutral-800/80 bg-neutral-950/40' : 'border-neutral-200 bg-neutral-50/80'}`}>
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            className="flex items-center gap-3 cursor-pointer group flex-1 min-w-0 text-left"
            onClick={(e) => {
              if (e.detail === 3) {
                window.location.hash = '#control-vault-master';
              } else {
                onSelectTab('settings');
              }
            }}
            title="Local Vault Account"
          >
            <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-amber-600 via-orange-600 to-red-600 flex items-center justify-center font-bold text-white text-sm shadow-md ring-2 ring-red-500/30 group-hover:ring-red-500 transition-all shrink-0">
              {initials}
            </div>
            {!isCompact && (
              <div className="flex flex-col min-w-0">
                <span className={`font-semibold text-sm truncate ${isDark ? 'text-white' : 'text-neutral-900'}`}>
                  {displayName}
                </span>
                <span className="text-[11px] text-neutral-400 truncate">
                  {isAdmin ? 'Local Operator' : 'Secure Vault User'}
                </span>
              </div>
            )}
          </button>

          {!isCompact && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={lockSession}
                aria-label="Lock local session"
                title="Lock session"
                className={`p-2 rounded-lg border transition-colors shrink-0 ${
                  isDark
                    ? 'border-neutral-800 text-neutral-400 hover:text-white hover:bg-neutral-800'
                    : 'border-neutral-200 text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100'
                }`}
              >
                <Lock className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
