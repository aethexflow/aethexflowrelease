import {DeviceControlPanel} from './DeviceControlPanel';
import {AethiLocalExecutorHub} from './AethiLocalExecutorHub';
import {api} from '../utils/api';
import React, { useState,useEffect } from 'react';
import { Bot, Terminal, Shield, Cpu, Database, Play, CheckCircle2, RefreshCw, Key, HardDrive, Lock } from 'lucide-react';

interface AethiHubDashboardProps {
  theme: 'dark' | 'light';
  onLogActivity?: (action: string) => void;
  onOpenD1Workflows: () => void;
}

export const AethiHubDashboard: React.FC<AethiHubDashboardProps> = ({
  theme,
  onLogActivity,
  onOpenD1Workflows,
}) => {
  const isDark = theme === 'dark';
  const [deviceId,setDeviceId]=useState('');
  const [online,setOnline]=useState(false);
  const [connectionState,setConnectionState]=useState<'checking'|'ready'|'error'>('checking');
  const workerUrl=window.location.origin;
  const [activeSubTab,setActiveSubTab]=useState<'overview'|'tasks'|'storage'|'client'|'executor'>('overview');
  useEffect(()=>{let alive=true;const refresh=async()=>{try{const d=await api('/api/devices');if(alive){const dev=d.devices.find((x:any)=>x.online);setOnline(!!dev);setDeviceId(dev?.id||'');setConnectionState('ready');}}catch{if(alive){setOnline(false);setConnectionState('error');}}};void refresh();const timer=setInterval(refresh,5000);return()=>{alive=false;clearInterval(timer)}},[]);
  return (
    <div className="space-y-6 max-w-5xl mx-auto animate-in fade-in duration-300 pb-12">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-red-600/10 border border-red-500/20 text-xs font-bold text-red-500 mb-2">
            <Bot className="w-3.5 h-3.5" />
            Your connected workspace
          </div>
          <h1 className={`text-2xl sm:text-3xl font-black tracking-tight ${isDark ? 'text-white' : 'text-neutral-900'}`}>
            Aethi Devices
          </h1>
          <p className={`text-xs ${isDark ? 'text-neutral-400' : 'text-neutral-600'}`}>
            Connect your computer and let Aethi complete tasks on your device.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenD1Workflows}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-red-600 to-red-700 hover:from-red-500 text-white font-semibold text-xs flex items-center gap-2 shadow-md shadow-red-950/30 transition-all"
          >
            <Database className="w-4 h-4" />
            <span>Workflows</span>
          </button>

          <span className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border ${online&&connectionState==='ready'?'bg-emerald-500/15 text-emerald-600 border-emerald-500/30':'bg-neutral-500/10 text-neutral-500 border-neutral-500/30'}`}>
            <span className="w-2 h-2 rounded-full bg-neutral-400"></span>
            {connectionState==='checking'?"Connecting…":connectionState==='error'?"Connection unavailable":online?"Aethi online":"No online device"}
          </span>
        </div>
      </div>

      {/* Sub Tabs */}
      <div className="flex flex-wrap gap-2 p-1 rounded-2xl bg-neutral-900/40 border border-neutral-800 text-xs font-semibold w-fit">
        <button
          type="button"
          onClick={() => setActiveSubTab('overview')}
          className={`px-4 py-2 rounded-xl transition-all ${
            activeSubTab === 'overview' ? 'bg-red-600 text-white font-bold' : 'text-neutral-400 hover:text-white'
          }`}
        >
          Overview &amp; Config
        </button>
        <button
          type="button"
          onClick={() => setActiveSubTab('tasks')}
          className={`px-4 py-2 rounded-xl transition-all ${
            activeSubTab === 'tasks' ? 'bg-red-600 text-white font-bold' : 'text-neutral-400 hover:text-white'
          }`}
        >
          Task Dispatcher
        </button>
        <button
          type="button"
          onClick={() => setActiveSubTab('storage')}
          className={`px-4 py-2 rounded-xl transition-all ${
            activeSubTab === 'storage' ? 'bg-red-600 text-white font-bold' : 'text-neutral-400 hover:text-white'
          }`}
        >
          Hidden Storage &amp; DPAPI
        </button>
        <button
          type="button"
          onClick={() => setActiveSubTab('client')}
          className={`px-4 py-2 rounded-xl transition-all ${
            activeSubTab === 'client' ? 'bg-red-600 text-white font-bold' : 'text-neutral-400 hover:text-white'
          }`}
        >
          JS Client Bridge (`aethi_client.js`)
        </button>
        <button type="button" onClick={()=>setActiveSubTab('executor')} className={"px-4 py-2 rounded-xl "+(activeSubTab==='executor'?'bg-red-600 text-white':'text-neutral-400')}>Specialized executor</button>
      </div>

      {/* Tab Content: Overview */}
      {activeSubTab === 'overview' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className={`p-5 rounded-2xl border space-y-3 ${isDark ? 'bg-neutral-900/60 border-neutral-800' : 'bg-white border-neutral-200 shadow-sm'}`}>
            <div className="w-10 h-10 rounded-xl bg-red-600/15 text-red-500 flex items-center justify-center border border-red-500/30">
              <Shield className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-sm">HMAC &amp; Nonce Replay Guard</h3>
            <p className="text-xs text-neutral-400 leading-relaxed">
              Every command envelope dispatched to the bot is cryptographically signed and verified against replay attacks within a 300s window.
            </p>
          </div>

          <div className={`p-5 rounded-2xl border space-y-3 ${isDark ? 'bg-neutral-900/60 border-neutral-800' : 'bg-white border-neutral-200 shadow-sm'}`}>
            <div className="w-10 h-10 rounded-xl bg-red-600/15 text-red-500 flex items-center justify-center border border-red-500/30">
              <HardDrive className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-sm">Non-OS Partition Priority</h3>
            <p className="text-xs text-neutral-400 leading-relaxed">
              Automatically discovers non-OS storage drives to store DPAPI-protected credentials and local `.AethexFlowAethi` hidden data and SQLite stores, with OS drive fallback.
            </p>
          </div>

          <div className={`p-5 rounded-2xl border space-y-3 ${isDark ? 'bg-neutral-900/60 border-neutral-800' : 'bg-white border-neutral-200 shadow-sm'}`}>
            <div className="w-10 h-10 rounded-xl bg-red-600/15 text-red-500 flex items-center justify-center border border-red-500/30">
              <Cpu className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-sm">Local Windows Automation</h3>
            <p className="text-xs text-neutral-400 leading-relaxed">
              Executes PyAutoGUI desktop clicks, keyboard inputs, app launchers, and local FFmpeg media pipelines with automatic repair fallbacks.
            </p>
          </div>
        </div>
      )}

      {activeSubTab==='tasks'&&<DeviceControlPanel theme={theme} onLogActivity={onLogActivity} onOpenD1Workflows={onOpenD1Workflows}/>}
      {activeSubTab==='executor'&&<AethiLocalExecutorHub theme={theme} onLogActivity={onLogActivity||(()=>{})}/>}
      {/* Tab Content: Storage */}
      {activeSubTab === 'storage' && (
        <div className={`p-6 rounded-2xl border space-y-4 ${isDark ? 'bg-neutral-900/60 border-neutral-800' : 'bg-white border-neutral-200 shadow-sm'}`}>
          <div className="flex items-center gap-3">
            <Lock className="w-6 h-6 text-red-500" />
            <div>
              <h3 className="font-bold text-base">Windows DPAPI &amp; Hidden Directory Storage</h3>
              <p className="text-xs text-neutral-400">`aethi_hub` protects local sensitive tokens using Windows Data Protection API (`CryptProtectData`).</p>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-neutral-950 border border-neutral-800 font-mono text-xs space-y-2 text-neutral-300">
            <p className="text-red-400 font-bold"># Storage Path Strategy:</p>
            <p>1. Scan non-OS drives (D:, E:, etc.) for writable `.AethexFlowAethi` folder.</p>
            <p>2. Set Windows File Attribute `FILE_ATTRIBUTE_HIDDEN` (`0x02`).</p>
            <p>3. Fallback to `%APPDATA%\.AethexFlowAethi` if non-OS drive unavailable.</p>
            <p>4. SQLite database (`aethi_chat.db`) stores thread metadata and message queues locally.</p>
          </div>
        </div>
      )}

      {/* Tab Content: Client */}
      {activeSubTab === 'client' && (
        <div className={`p-6 rounded-2xl border space-y-4 ${isDark ? 'bg-neutral-900/60 border-neutral-800' : 'bg-white border-neutral-200 shadow-sm'}`}>
          <div className="flex items-center gap-3">
            <Terminal className="w-6 h-6 text-red-500" />
            <div>
              <h3 className="font-bold text-base">AethexFlow JavaScript Client Bridge (`aethi_client.js`)</h3>
              <p className="text-xs text-neutral-400">Authenticated same-origin D1 backend endpoints for chat thread sync and command dispatching.</p>
            </div>
          </div>

          <pre className="p-4 rounded-xl bg-black/80 border border-neutral-800 text-blue-300 text-xs font-mono overflow-x-auto">
{`// From the signed-in website
const titles = await fetch("/api/chat/titles").then(r => r.json());
const job = await fetch("/api/command/dispatch", {
  method: "POST", headers: {"Content-Type":"application/json"},
  body: JSON.stringify({device_id: "${deviceId}", kind: "task", data: {steps:[{action:"env_scan"}]}})
}).then(r => r.json());`}
          </pre>
        </div>
      )}
    </div>
  );
};
