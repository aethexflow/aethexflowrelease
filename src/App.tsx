import {ServicesHub} from './components/ServicesHub';
import {TrustPages} from './components/TrustPages';
import {AdminGatewayChat} from './components/AdminGatewayChat';
import {api} from './utils/api';
import {AIStudio} from './components/AIStudio';
import { localStore } from './utils/localStore';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Sidebar, NavTab } from './components/Sidebar';
import { HomeDashboard } from './components/HomeDashboard';
import { ProductCatalog } from './components/ProductCatalog';
import { ToolsLibrary } from './components/ToolsLibrary';
import { VideoStudioEditor } from './components/VideoStudioEditor';
import { SettingsAndSecurity } from './components/SettingsAndSecurity';
import { AIChatAssistant, ExecutedChatAction } from './components/AIChatAssistant';
import { BotRentalCreator } from './components/BotRentalCreator';
import { MasterControlDashboard } from './components/MasterControlDashboard';
import { LocalAuthModal } from './components/LocalAuthModal';
import { AethiHubDashboard } from './components/AethiHubDashboard';
import { CommandPaletteModal } from './components/CommandPaletteModal';
import { BackgroundRemoverModal } from './components/BackgroundRemoverModal';
import { PdfCompressorModal } from './components/PdfCompressorModal';
import { ImageConverterModal } from './components/ImageConverterModal';
import { TextTranslatorModal } from './components/TextTranslatorModal';
import { CryptoVaultModal } from './components/CryptoVaultModal';
import { DataFormatterModal } from './components/DataFormatterModal';
import { RegexMatcherModal } from './components/RegexMatcherModal';
import { AdvancedTaskWorkflowModal } from './components/AdvancedTaskWorkflowModal';
import { WorkflowDagVisualizer } from './components/WorkflowDagVisualizer';
import { ZipAndVisionModal } from './components/ZipAndVisionModal';
import { INITIAL_TOOLS, ToolItem } from './utils/toolsData';
import { useAuth } from './contexts/AuthContext';
import { aethiBus } from './utils/aethiContextBus';
import { Menu, Moon, Sun, LogIn, LogOut, PanelLeft, Download } from 'lucide-react';

interface ActivityItem {
  id: string;
  action: string;
  time: string;
  status: string;
}

const ACTIVITY_STORAGE_KEY = 'aethexflow_activity_v42';

export default function App() {
  const {
    user,
    profile,
    authReady,
    authBusy,
    isLocked,
    isAdmin,
    openSignIn,
    signOutUser,
  } = useAuth();

  const [ownerOpen,setOwnerOpen]=useState(false),[gatewayOpen,setGatewayOpen]=useState(false),[siteConfig,setSiteConfig]=useState<any>({}),[publicStatus,setPublicStatus]=useState<any>(null);
  useEffect(()=>{api('/api/public/status').then(setPublicStatus).catch(()=>setPublicStatus({website:false}));},[]);
  useEffect(()=>{if(user)api('/api/site-config').then(setSiteConfig).catch(()=>{});},[user?.uid]);
  useEffect(()=>{const open=()=>{if(window.location.hash==='#control-vault-master' && isAdmin)setOwnerOpen(true)};open();window.addEventListener('hashchange',open);return()=>window.removeEventListener('hashchange',open)},[isAdmin]);
  const [activeTab, setActiveTab] = useState<NavTab>(()=>new URLSearchParams(location.search).has('connector')?'bots':'home');
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = localStore.getItem('aethexflow_theme');
    return saved === 'dark' ? 'dark' : 'light';
  });
  const [density, setDensity] = useState<'comfortable' | 'compact'>('comfortable');
  const [tools, setTools] = useState<ToolItem[]>(() => {
    const saved = localStore.getItem('aethexflow_tools');
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as ToolItem[];
        const hasLegacy = parsed.some((t) => t.id === 'clean-dubbing' || t.id === 'dag-builder');
        const hasVideoStudio = parsed.some((t) => t.id === 'video-studio');
        const hasWorkflowDag = parsed.some((t) => t.id === 'workflow-dag');
        if (!Array.isArray(parsed) || hasLegacy || !hasVideoStudio || !hasWorkflowDag) {
          return INITIAL_TOOLS;
        }
        return parsed;
      } catch {
        return INITIAL_TOOLS;
      }
    }
    return INITIAL_TOOLS;
  });

  const [activeModal, setActiveModal] = useState<string | null>(null);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState<boolean>(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState<boolean>(false);
  const [isSidebarHidden, setIsSidebarHidden] = useState<boolean>(false);
  const [activityLog, setActivityLog] = useState<ActivityItem[]>(() => {
    try {
      const saved = localStore.getItem(ACTIVITY_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed.slice(0, 12);
      }
    } catch {
      // ignore storage read issue
    }
    return [];
  });
  const [pendingVideoInstruction, setPendingVideoInstruction] = useState<string | null>(null);
  const [pendingChatPrompt, setPendingChatPrompt] = useState<string | null>(null);
  const [pendingWorkflowPreset, setPendingWorkflowPreset] = useState<string | null>(null);
  const [isD1WorkflowsOpen, setIsD1WorkflowsOpen] = useState<boolean>(false);

  const isDark = theme === 'dark';

  useEffect(() => {
    localStore.setItem('aethexflow_tools', JSON.stringify(tools));
  }, [tools]);

  useEffect(() => {
    localStore.setItem('aethexflow_theme', theme);
  }, [theme]);

  // Update unified context bus on state changes
  useEffect(() => {
    aethiBus.updateContext({
      activeTab,
      user: user ? { username: user.username, role: user.role } : null,
      recentActivities: activityLog,
      pinnedTools: tools.filter((t) => t.isPinned).map((t) => t.name),
    });
  }, [activeTab, user, activityLog, tools]);

  // Local storage activity feed load
  useEffect(() => {
    if (!authReady) return;
    try {
      const saved = localStore.getItem(ACTIVITY_STORAGE_KEY);
      setActivityLog(saved ? (JSON.parse(saved) as ActivityItem[]).slice(0, 12) : []);
    } catch {
      setActivityLog([]);
    }
  }, [authReady]);

  // Global hotkeys: Ctrl+K (Command Palette)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === 'k'
      ) {
        e.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const persistPrefs = (
    nextTheme: 'dark' | 'light',
    nextTools: ToolItem[],
    nextDensity: 'comfortable' | 'compact'
  ) => {
    try {
      localStore.setItem('aethexflow_theme', nextTheme);
      localStore.setItem('aethexflow_density', nextDensity);
      localStore.setItem('aethexflow_pinned_tools', JSON.stringify(nextTools.filter((t) => t.isPinned).map((t) => t.id)));
    } catch {
      // ignore
    }
  };

  const handleTogglePin = (toolId: string) => {
    setTools((prev) => {
      const updated = prev.map((t) =>
        t.id === toolId ? { ...t, isPinned: !t.isPinned } : t
      );
      persistPrefs(theme, updated, density);
      return updated;
    });
  };

  const handleOpenTool = (toolId: string) => {
    if (toolId === 'video-studio') {
      setActiveTab('studio');
    } else if (toolId === 'workflow-dag') {
      setActiveTab('workflows');
    } else if (toolId === 'bot-rental') {
      setActiveTab('bots');
    } else if (toolId === 'ed25519-vault') {
      setActiveTab('settings');
    } else {
      setActiveModal(toolId);
    }
  };

  const logActivity = (action: string) => {
    const newItem: ActivityItem = {
      id: `act_${Date.now()}`,
      action,
      time: 'Just now',
      status: 'Recorded',
    };
    setActivityLog((prev) => {
      const updated = [newItem, ...prev.slice(0, 11)];
      try {
        localStore.setItem(ACTIVITY_STORAGE_KEY, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });
  };

  const toggleTheme = () => {
    setTheme((t) => {
      const next = t === 'dark' ? 'light' : 'dark';
      persistPrefs(next, tools, density);
      return next;
    });
  };

  const handleChangeDensity = (nextDensity: 'comfortable' | 'compact') => {
    setDensity(nextDensity);
    persistPrefs(theme, tools, nextDensity);
  };

  const handleExecuteChatActions = (actions: ExecutedChatAction[]) => {
    for (const act of actions) {
      if (act.type === 'toggle_theme') {
        const nextTheme = act.payload.theme === 'light' ? 'light' : 'dark';
        setTheme(nextTheme);
        persistPrefs(nextTheme, tools, density);
      } else if (act.type === 'load_workflow_preset' && act.payload.presetId) {
        setPendingWorkflowPreset(String(act.payload.presetId));
        setActiveTab('workflows');
      } else if (act.type === 'navigate_tab' && act.payload.tab) {
        const validTabs: NavTab[] = ['home', 'chat', 'ai-studio', 'studio', 'workflows', 'tools', 'bots', 'aethi-hub', 'settings'];
        const target = String(act.payload.tab) as NavTab;
        if (validTabs.includes(target)) {
          setActiveTab(target);
        }
      } else if (act.type === 'open_tool' && act.payload.toolId) {
        handleOpenTool(String(act.payload.toolId));
      } else if (act.type === 'draft_video_edit' && act.payload.instruction) {
        setPendingVideoInstruction(String(act.payload.instruction));
      }
    }
  };

  const handleDownloadAethiClient = async () => {
    let url='/downloads/aethi.py';try{const d=await api('/api/v1/aethi/releases/current');if(typeof d.url==='string'&&(d.url.startsWith('/')&&!d.url.startsWith('//')||d.url.startsWith('https://')))url=d.url;}catch{}
    const a=document.createElement('a');a.href=url;a.download='';a.rel='noopener noreferrer';a.click();logActivity('Requested Aethi download');
  };

  return (
    <div
      className={`afx-workspace min-h-screen flex w-full transition-colors duration-300 font-sans ${
        isDark ? 'bg-[#0a0b0f] text-[#f1f3f9]' : 'bg-[#fafafa] text-neutral-900'
      }`}
    >
      {/* Desktop Sidebar */}
      {!isSidebarHidden && (
        <div className="hidden md:block">
          <Sidebar
            activeTab={activeTab}
            onSelectTab={(tab) => {
              setActiveTab(tab);
            }}
            isCompact={density === 'compact'}
            theme={theme}
          />
        </div>
      )}

      {/* Mobile Drawer Navigation */}
      {isMobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-black/80 backdrop-blur-sm"
            onClick={() => setIsMobileMenuOpen(false)}
          />
          <div className="relative z-10 w-72">
            <Sidebar
              activeTab={activeTab}
              onSelectTab={(tab) => {
                setActiveTab(tab);
                setIsMobileMenuOpen(false);
              }}
              theme={theme}
            />
          </div>
        </div>
      )}

      {/* Main App Content Viewport */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Header Bar */}
        <header
          className={`h-16 px-3 sm:px-6 flex items-center justify-between border-b shrink-0 backdrop-blur-xl z-20 ${
            isDark
              ? 'bg-[#0e1017]/90 border-neutral-800/80'
              : 'bg-white/90 border-neutral-200 shadow-sm'
          }`}
        >
          {/* Left: Mobile hamburger & Sidebar toggle */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              title="Open navigation menu"
              className={`p-2 rounded-lg md:hidden ${
                isDark
                  ? 'text-neutral-400 hover:text-white hover:bg-neutral-800'
                  : 'text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100'
              }`}
            >
              <Menu className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setIsSidebarHidden((prev) => !prev)}
              aria-label={isSidebarHidden ? 'Show sidebar' : 'Hide sidebar'}
              title={isSidebarHidden ? 'Show sidebar' : 'Hide sidebar'}
              className={`p-2 rounded-xl border transition-all hidden md:flex items-center justify-center ${
                isDark
                  ? 'border-neutral-800 bg-neutral-900/60 hover:border-neutral-700 text-neutral-400 hover:text-white'
                  : 'border-neutral-200 bg-neutral-50 hover:border-neutral-300 text-neutral-700'
              }`}
            >
              <PanelLeft className="w-4 h-4" />
            </button>
          </div>

          {/* Right Header Controls (Download Aethi button shifted to top right) */}
          <div className="flex items-center gap-1.5 sm:gap-2.5">
            <button
              type="button"
              onClick={handleDownloadAethiClient}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold shadow-sm shadow-red-600/30 transition-all hover:scale-105"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Download Aethi</span><span className="sm:hidden">Aethi</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${isDark ? 'Light' : 'Dark'} mode`}
              title={`Switch to ${isDark ? 'Studio Light' : 'Obsidian Dark'}`}
              className={`p-2 rounded-xl border transition-all ${
                isDark
                  ? 'border-neutral-800 bg-neutral-900/60 hover:border-neutral-700 text-neutral-400 hover:text-white'
                  : 'border-neutral-200 bg-neutral-50 hover:border-neutral-300 text-neutral-700'
              }`}
            >
              {isDark ? (
                <Sun className="w-4 h-4 font-bold text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 font-bold text-neutral-700" />
              )}
            </button>

            {user ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setActiveTab('settings')}
                  className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition-all ${
                    isDark
                      ? 'border-neutral-800 bg-neutral-900/70 hover:border-neutral-700 text-white'
                      : 'border-neutral-200 bg-neutral-50 hover:border-neutral-300 text-neutral-900'
                  }`}
                >
                  <span className="max-w-[110px] truncate">
                    {profile?.displayName || user.displayName || 'Operator'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={signOutUser}
                  aria-label="Sign out"
                  title="Sign out"
                  className={`p-2 rounded-xl border transition-all ${
                    isDark
                      ? 'border-neutral-800 bg-neutral-900/60 hover:border-neutral-700 text-neutral-400 hover:text-white'
                      : 'border-neutral-200 bg-neutral-50 hover:border-neutral-300 text-neutral-600'
                  }`}
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={openSignIn}
                disabled={authBusy}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold shadow-sm transition-all disabled:opacity-50"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>{authBusy ? 'Signing in...' : 'Sign in'}</span>
              </button>
            )}
          </div>
        </header>

        {/* Dynamic Main Body Content */}
        <main className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 relative">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 12, scale: 0.99 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -12, scale: 0.99 }}
              transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
              className="w-full h-full"
            >
              {activeTab==='home'&&publicStatus&&<div className="text-xs flex flex-wrap gap-4 mb-3 text-neutral-500"><span className={publicStatus.website?'text-emerald-600':'text-amber-600'}>{publicStatus.website?'Site online':'Connection unavailable'}</span><span>{publicStatus.maintenance?'Maintenance':'Workspace available'}</span><span>{publicStatus.aiConfigured?'AI configured — live access depends on provider':'AI setup required'}</span></div>}{!user&&<div className="mb-4 p-3 border rounded-xl text-sm flex flex-wrap gap-2 items-center justify-between"><span>Browser tools are available without an account. Sign in for AI, connectors and device tasks.</span><button onClick={openSignIn} className="text-red-500 font-semibold">Sign in</button></div>}{siteConfig.maintenanceMode&&<p className="mb-3 text-sm text-amber-600">Maintenance in progress. Browser tools remain available.</p>}{siteConfig.announcementBanner&&<div className="mb-3 p-3 rounded-xl border border-amber-500/30 text-sm">{siteConfig.announcementBanner}</div>}
              {activeTab === 'home' && (
                <HomeDashboard
                  tools={tools}
                  onOpenTool={handleOpenTool}
                  onNavigateTab={setActiveTab}
                  theme={theme}
                  activityLog={activityLog}
                  onLogActivity={logActivity}
                />
              )}

              {activeTab === 'chat' && (
                <AIChatAssistant
                  theme={theme}
                  onOpenTool={handleOpenTool}
                  onSendToVideoStudio={(instruction) => {
                    setPendingVideoInstruction(instruction);
                    setActiveTab('studio');
                    logActivity('Sent AI Chat brief to Video Studio');
                  }}
                  onExecuteSiteActions={handleExecuteChatActions}
                  siteContext={{
                    pinnedToolIds: tools.filter((t) => t.isPinned).map((t) => t.id),
                    availableTools: tools.map((t) => `${t.id} (${t.name})`),
                    recentActivity: activityLog.slice(0, 4).map((a) => a.action),
                  }}
                  pendingChatPrompt={pendingChatPrompt}
                  onConsumePendingChatPrompt={() => setPendingChatPrompt(null)}
                  onLogActivity={logActivity}
                />
              )}

              {activeTab === 'ai-studio' && <AIStudio theme={theme} onAskChat={text=>{setPendingChatPrompt(text);setActiveTab('chat')}}/>}
              {activeTab === 'studio' && (
                <VideoStudioEditor
                  theme={theme}
                  pendingVideoInstruction={pendingVideoInstruction}
                  onConsumePendingInstruction={() => setPendingVideoInstruction(null)}
                  onAskCopilot={(prompt) => {
                    setPendingChatPrompt(prompt);
                    setActiveTab('chat');
                  }}
                  onLogActivity={logActivity}
                />
              )}

              {activeTab === 'workflows' && (
                <WorkflowDagVisualizer
                  theme={theme}
                  onOpenTool={handleOpenTool}
                  pendingPresetId={pendingWorkflowPreset}
                  onConsumePendingPreset={() => setPendingWorkflowPreset(null)}
                  onLogActivity={logActivity}
                />
              )}

              {activeTab === 'tools' && (<><ToolsLibrary
                  tools={tools}
                  onTogglePin={handleTogglePin}
                  onOpenTool={handleOpenTool}
                  theme={theme}
                /><ProductCatalog/></>
              )}

              {activeTab === 'bots' && (
                <><ServicesHub onOpenTool={handleOpenTool} onAskChat={text=>{setPendingChatPrompt(text);setActiveTab('chat')}}/><details className="mt-6 border rounded-xl p-3"><summary className="font-semibold cursor-pointer">Advanced automation and custom bots</summary><BotRentalCreator theme={theme} onLogActivity={logActivity}/></details></>
              )}

              {activeTab === 'aethi-hub' && (
                <AethiHubDashboard
                  theme={theme}
                  onLogActivity={logActivity}
                  onOpenD1Workflows={() => setIsD1WorkflowsOpen(true)}
                />
              )}

              {activeTab === 'settings' && (
                <SettingsAndSecurity
                  theme={theme}
                  density={density}
                  onChangeDensity={handleChangeDensity}
                  onToggleTheme={toggleTheme}
                  onWorkspaceRepaired={({ tools: nextTools, theme: nextTheme }) => {
                    setTools(nextTools);
                    setTheme(nextTheme);
                  }}
                  onLogActivity={logActivity}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>
        <TrustPages initial={(['privacy','terms','security','contact'].includes(new URLSearchParams(location.search).get('legal')||'')?new URLSearchParams(location.search).get('legal'):undefined) as any}/>
      </div>

      {/* Global ⌘K Command Palette */}
      <CommandPaletteModal
        isOpen={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
        onOpenTool={handleOpenTool}
        onNavigateTab={(tab) => {
          setActiveTab(tab);
        }}
        onToggleTheme={toggleTheme}
        onOpenMasterVault={() => {
          if(isAdmin)setOwnerOpen(true);
        }}
        onLogActivity={logActivity}
      />

      {/* Interactive Real Tool Modals */}
      <BackgroundRemoverModal
        isOpen={activeModal === 'background-remover'}
        onClose={() => setActiveModal(null)}
        theme={theme}
        onLogActivity={logActivity}
      />

      <PdfCompressorModal
        isOpen={activeModal === 'pdf-compressor'}
        onClose={() => setActiveModal(null)}
        theme={theme}
        onLogActivity={logActivity}
      />

      <ImageConverterModal
        isOpen={activeModal === 'image-converter'}
        onClose={() => setActiveModal(null)}
        theme={theme}
        onLogActivity={logActivity}
      />

      <TextTranslatorModal
        isOpen={activeModal === 'text-translator'}
        onClose={() => setActiveModal(null)}
        theme={theme}
        onLogActivity={logActivity}
      />

      <CryptoVaultModal
        isOpen={activeModal === 'crypto-vault'}
        onClose={() => setActiveModal(null)}
        theme={theme}
        onLogActivity={logActivity}
      />

      <DataFormatterModal
        isOpen={activeModal === 'data-formatter'}
        onClose={() => setActiveModal(null)}
        theme={theme}
        onLogActivity={logActivity}
      />

      <RegexMatcherModal
        isOpen={activeModal === 'regex-matcher'}
        onClose={() => setActiveModal(null)}
        theme={theme}
        onLogActivity={logActivity}
      />

      <AdvancedTaskWorkflowModal
        isOpen={isD1WorkflowsOpen}
        onClose={() => setIsD1WorkflowsOpen(false)}
        theme={theme}
        onLogActivity={logActivity}
      />

      <ZipAndVisionModal
        isOpen={activeModal === 'zip-and-vision'}
        onClose={() => setActiveModal(null)}
      />

      {ownerOpen && isAdmin && <div className="fixed inset-0 z-[100] overflow-y-auto bg-[#0b0c10] p-5">{gatewayOpen?<AdminGatewayChat theme={theme} onExit={()=>setGatewayOpen(false)} onLogActivity={logActivity}/>:<MasterControlDashboard theme={theme} onClose={()=>{setOwnerOpen(false);window.location.hash="";}} onOpenTool={id=>{handleOpenTool(id);setOwnerOpen(false)}} onNavigateTab={tab=>{setActiveTab(tab);setOwnerOpen(false)}} onOpenAdminGateway={()=>setGatewayOpen(true)} onLogActivity={logActivity}/>}</div>}

    </div>
  );
}

