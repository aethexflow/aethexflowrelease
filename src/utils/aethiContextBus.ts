/**
 * AethexFlow Unified Context Bus
 * Interconnects all workspace modules, tools, DAG workflows, video projects,
 * and user activity so connected AI models have instant, real-time awareness.
 */

export interface GlobalWorkspaceContext {
  activeTab: string;
  user: {
    username?: string;
    role?: string;
  } | null;
  recentActivities: Array<{ action: string; time: string; status: string }>;
  pinnedTools: string[];
  activeVideoProject?: {
    title: string;
    duration: number;
    aspectRatio: string;
    overlayText: string;
  };
  activeWorkflowsCount: number;
  systemStatus: string;
}

class AethiContextBus {
  private listeners: Array<(ctx: GlobalWorkspaceContext) => void> = [];
  private currentContext: GlobalWorkspaceContext = {
    activeTab: 'home',
    user: null,
    recentActivities: [],
    pinnedTools: [],
    activeWorkflowsCount: 0,
    systemStatus: '100% Secure Local-First Active',
  };

  public updateContext(partial: Partial<GlobalWorkspaceContext>) {
    this.currentContext = {
      ...this.currentContext,
      ...partial,
    };
    this.notify();
  }

  public getContext(): GlobalWorkspaceContext {
    return { ...this.currentContext };
  }

  public getContextPromptSnippet(): string {
    const ctx = this.currentContext;
    return `[AethexFlow Live Workspace State]
- Current Tab: ${ctx.activeTab}
- User Role: ${ctx.user?.role || 'Guest'} (${ctx.user?.username || 'Local'})
- Active Workflows: ${ctx.activeWorkflowsCount}
- Pinned Tools: ${ctx.pinnedTools.join(', ') || 'None'}
- Recent Activities: ${ctx.recentActivities.slice(0, 3).map(a => a.action).join('; ') || 'None'}
- System Status: ${ctx.systemStatus}`;
  }

  public subscribe(listener: (ctx: GlobalWorkspaceContext) => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter(l => l !== listener);
    };
  }

  private notify() {
    for (const l of this.listeners) {
      try {
        l(this.currentContext);
      } catch {
        // ignore
      }
    }
  }
}

export const aethiBus = new AethiContextBus();
