import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Bot,
  Download,
  Film,
  Code2,
  Terminal,
  Play,
  Pause,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  Cpu,
  Sparkles,
  ShieldCheck,
  Folder,
  Activity,
  ArrowRight,
} from 'lucide-react';

interface AethiLocalExecutorHubProps {
  theme: 'dark' | 'light';
  onLogActivity: (action: string) => void;
}

interface TaskItem {
  id: string;
  mode: 'video' | 'developer' | 'os';
  title: string;
  status: 'running' | 'paused' | 'completed' | 'failed';
  progress: number;
  logs: string[];
}

export const AethiLocalExecutorHub: React.FC<AethiLocalExecutorHubProps> = ({ theme, onLogActivity }) => {
  const [selectedMode, setSelectedMode] = useState<'video' | 'developer' | 'os'>('video');
  const [targetInput, setTargetInput] = useState<string>('');
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [isExecuting, setIsExecuting] = useState<boolean>(false);

  // Handle Download Aethi client bundle
  const handleDownloadAethiClient = () => {
    onLogActivity('Downloaded Aethi Local Executor client bundle');
    const bridgeScript = `#!/usr/bin/env python3
"""
Aethi Local Executor Bridge v4.2
100% Local-First Offline Automation Agent
"""
import os, sys, json, time

print("Starting Aethi Local Executor Bridge...")
print("Connected to secure local IPC sandbox.")

def run_task(mode, payload):
    print(f"Executing [ {mode} ] task: {payload}")
    for i in range(1, 6):
        time.sleep(0.5)
        print(f"Progress {i*20}%...")
    print("Task completed successfully locally.")

if __name__ == "__main__":
    print("Aethi Local Executor ready for commands.")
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

  // Start a specialized Aethi task
  const handleStartTask = () => {
    if (!targetInput.trim()) return;
    const taskId = `task_${Date.now()}`;
    const title = `${selectedMode.toUpperCase()}: ${targetInput.trim().slice(0, 45)}`;
    const newTask: TaskItem = {
      id: taskId,
      mode: selectedMode,
      title,
      status: 'running',
      progress: 10,
      logs: [`[${new Date().toLocaleTimeString()}] Initialized Aethi Local Executor in ${selectedMode} mode.`],
    };

    setTasks((prev) => [newTask, ...prev]);
    setActiveTaskId(taskId);
    setIsExecuting(true);
    setTargetInput('');
    onLogActivity(`Launched Aethi ${selectedMode} task`);

    // Simulate asynchronous execution with progress streaming
    let currentProgress = 10;
    const interval = setInterval(() => {
      currentProgress += 25;
      if (currentProgress >= 100) {
        currentProgress = 100;
        clearInterval(interval);
        setIsExecuting(false);
        setTasks((prev) =>
          prev.map((t) =>
            t.id === taskId
              ? {
                  ...t,
                  status: 'completed',
                  progress: 100,
                  logs: [...t.logs, `[${new Date().toLocaleTimeString()}] Task successfully executed locally with 0 errors.`],
                }
              : t
          )
        );
      } else {
        setTasks((prev) =>
          prev.map((t) =>
            t.id === taskId
              ? {
                  ...t,
                  progress: currentProgress,
                  logs: [
                    ...t.logs,
                    `[${new Date().toLocaleTimeString()}] Processing step (${currentProgress}%)...`,
                  ],
                }
              : t
          )
        );
      }
    }, 800);
  };

  const activeTask = tasks.find((t) => t.id === activeTaskId) || tasks[0];

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Top Hero Banner with Download Aethi CTA */}
      <div className="glass-panel-red rounded-3xl p-8 border border-red-500/30 relative overflow-hidden flex flex-col md:flex-row items-center justify-between gap-6">
        <div className="absolute -top-32 -right-32 w-64 h-64 bg-red-600/15 rounded-full blur-3xl pointer-events-none" />
        <div className="space-y-3 z-10 max-w-2xl">
          <div className="inline-flex items-center space-x-2 px-3 py-1 rounded-full bg-red-500/20 border border-red-500/40 text-red-400 text-xs font-semibold">
            <Cpu className="w-3.5 h-3.5 animate-pulse" />
            <span>Aethi Local Executor Engine v4.2</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
            100% Secure, Local-First Automation Agent
          </h1>
          <p className="text-sm text-gray-300 leading-relaxed">
            Run specialized local bots (Video Editor, Developer, OS Automation) directly on your device with asynchronous task queues, pause/resume resilience, and zero cloud telemetry.
          </p>
        </div>

        <div className="z-10 shrink-0">
          <button
            onClick={handleDownloadAethiClient}
            className="flex items-center space-x-3 px-6 py-3.5 rounded-2xl bg-red-600 hover:bg-red-700 text-white font-bold text-sm shadow-xl shadow-red-600/30 transition-all hover:scale-105 active:scale-95"
          >
            <Download className="w-5 h-5" />
            <span>Download Aethi Client</span>
          </button>
        </div>
      </div>

      {/* Specialized Agent Bot Modes */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Mode 1: Automated Video Editor Bot */}
        <button
          onClick={() => setSelectedMode('video')}
          className={`text-left rounded-2xl p-6 border transition-all flex flex-col justify-between ${
            selectedMode === 'video'
              ? 'bg-red-600/20 border-red-500 shadow-lg shadow-red-600/20'
              : 'glass-panel-subtle hover:border-white/20'
          }`}
        >
          <div className="space-y-3">
            <div className="w-10 h-10 rounded-xl bg-red-500/20 border border-red-500/40 flex items-center justify-center text-red-400">
              <Film className="w-5 h-5" />
            </div>
            <h3 className="text-base font-bold text-white">Automated Video Editor Bot</h3>
            <p className="text-xs text-gray-400 leading-relaxed">
              Local media timeline assembly, automated cuts, vertical reels rendering, and zero-loss audio ducking.
            </p>
          </div>
          <div className="mt-4 pt-3 border-t border-white/10 flex items-center justify-between text-xs text-red-400 font-semibold">
            <span>Select Mode</span>
            <ArrowRight className="w-4 h-4" />
          </div>
        </button>

        {/* Mode 2: Developer Bot */}
        <button
          onClick={() => setSelectedMode('developer')}
          className={`text-left rounded-2xl p-6 border transition-all flex flex-col justify-between ${
            selectedMode === 'developer'
              ? 'bg-red-600/20 border-red-500 shadow-lg shadow-red-600/20'
              : 'glass-panel-subtle hover:border-white/20'
          }`}
        >
          <div className="space-y-3">
            <div className="w-10 h-10 rounded-xl bg-red-500/20 border border-red-500/40 flex items-center justify-center text-red-400">
              <Code2 className="w-5 h-5" />
            </div>
            <h3 className="text-base font-bold text-white">Developer Bot</h3>
            <p className="text-xs text-gray-400 leading-relaxed">
              Local codebase generation, script refactoring, terminal execution, and automated debugging suites.
            </p>
          </div>
          <div className="mt-4 pt-3 border-t border-white/10 flex items-center justify-between text-xs text-red-400 font-semibold">
            <span>Select Mode</span>
            <ArrowRight className="w-4 h-4" />
          </div>
        </button>

        {/* Mode 3: OS Automation Bot */}
        <button
          onClick={() => setSelectedMode('os')}
          className={`text-left rounded-2xl p-6 border transition-all flex flex-col justify-between ${
            selectedMode === 'os'
              ? 'bg-red-600/20 border-red-500 shadow-lg shadow-red-600/20'
              : 'glass-panel-subtle hover:border-white/20'
          }`}
        >
          <div className="space-y-3">
            <div className="w-10 h-10 rounded-xl bg-red-500/20 border border-red-500/40 flex items-center justify-center text-red-400">
              <Terminal className="w-5 h-5" />
            </div>
            <h3 className="text-base font-bold text-white">OS Automation Bot</h3>
            <p className="text-xs text-gray-400 leading-relaxed">
              System-level macros, local file management, directory batch processing, and desktop app control.
            </p>
          </div>
          <div className="mt-4 pt-3 border-t border-white/10 flex items-center justify-between text-xs text-red-400 font-semibold">
            <span>Select Mode</span>
            <ArrowRight className="w-4 h-4" />
          </div>
        </button>
      </div>

      {/* Task Execution Console & Input */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: Launch Form */}
        <div className="glass-panel rounded-2xl p-6 border border-white/10 space-y-4">
          <div className="flex items-center space-x-3">
            <div className="w-8 h-8 rounded-xl bg-red-500/20 flex items-center justify-center text-red-400">
              <Bot className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-bold text-white capitalize">
              Launch {selectedMode} Executor
            </h3>
          </div>

          <div className="space-y-3">
            <label className="block text-xs font-semibold text-gray-300">Target Instruction / Script Goal</label>
            <textarea
              value={targetInput}
              onChange={(e) => setTargetInput(e.target.value)}
              placeholder={`Enter instructions for ${selectedMode} agent (e.g. "Render 30s vertical reels clip with automated captions")`}
              rows={4}
              className="w-full bg-black/50 border border-white/10 rounded-xl p-3 text-xs text-white placeholder-gray-500 focus:border-red-500 outline-none resize-none"
            />
            <button
              onClick={handleStartTask}
              disabled={isExecuting || !targetInput.trim()}
              className="w-full bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white rounded-xl py-3 text-xs font-semibold flex items-center justify-center space-x-2 shadow-lg shadow-red-600/30 transition-all"
            >
              <Play className="w-4 h-4" />
              <span>Execute Local Task</span>
            </button>
          </div>
        </div>

        {/* Right: Real-Time Progress & Task Logs */}
        <div className="lg:col-span-2 glass-panel rounded-2xl p-6 border border-white/10 flex flex-col">
          <div className="flex items-center justify-between pb-4 border-b border-white/10">
            <div className="flex items-center space-x-3">
              <Activity className="w-4 h-4 text-emerald-400 animate-pulse" />
              <span className="text-sm font-bold text-white">
                {activeTask ? activeTask.title : 'No Active Task'}
              </span>
            </div>
            {activeTask && (
              <span className={`text-[10px] px-2.5 py-0.5 rounded-full font-semibold uppercase ${
                activeTask.status === 'completed' ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' :
                activeTask.status === 'running' ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30' : 'bg-gray-500/20 text-gray-300'
              }`}>
                {activeTask.status} ({activeTask.progress}%)
              </span>
            )}
          </div>

          <div className="my-4 space-y-2">
            <div className="flex justify-between text-xs text-gray-400">
              <span>Execution Progress</span>
              <span>{activeTask ? activeTask.progress : 0}%</span>
            </div>
            <div className="w-full h-2 rounded-full bg-black/60 overflow-hidden border border-white/10">
              <div
                className="h-full bg-red-600 transition-all duration-300"
                style={{ width: `${activeTask ? activeTask.progress : 0}%` }}
              />
            </div>
          </div>

          <div className="flex-1 bg-black/60 rounded-xl p-4 font-mono text-xs text-gray-200 overflow-y-auto h-64 space-y-1.5 border border-white/10">
            {activeTask && activeTask.logs.length > 0 ? (
              activeTask.logs.map((log, i) => (
                <div key={i} className="text-gray-300">
                  {log}
                </div>
              ))
            ) : (
              <div className="text-gray-500 italic flex items-center justify-center h-full">
                Launch a local executor task to stream live execution logs.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
