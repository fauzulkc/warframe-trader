// Tauri entry for the unchanged React UI in ../../../src.
// The spike backend implements one real command (price_lookup); everything else still
// comes from the browser-preview mock until it is ported.
import { installMockApi } from '@/dev/mockApi';

type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<any>;
const invoke: Invoke | undefined = (window as any).__TAURI__?.core?.invoke;

installMockApi();
const api = (window as any).electronAPI;
if (invoke) {
  api.syncItemPrice = (slug: string) => invoke('price_lookup', { name: slug, force: true });
  api.lookupPrice = (name: string, force = false) => invoke('price_lookup', { name, force });
}

await import('@/main');
