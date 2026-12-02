export type Phase = 'idle' | 'confirm' | 'running'

declare module 'claude-code' {
  interface PluginState {
    'merge-all': { phase: Phase; report: string }
  }
}
