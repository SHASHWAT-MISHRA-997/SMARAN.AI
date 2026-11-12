import { REMOVED_CLOUD_PROVIDERS } from './providerKinds.js';

/** Remove retired direct-provider settings without touching chats or other keys. */
export function removeRetiredProviderSettings(storage = localStorage) {
  const maps = ['sm_cloud_keys', 'sm_cloud_api_keys', 'sm_cloud_model_choice', 'sm_cloud_provider_models', 'sm_direct_models'];
  for (const name of maps) {
    try {
      const values = JSON.parse(storage.getItem(name) || '{}');
      if (!values || typeof values !== 'object' || Array.isArray(values)) continue;
      let changed = false;
      for (const id of REMOVED_CLOUD_PROVIDERS) {
        if (Object.hasOwn(values, id)) { delete values[id]; changed = true; }
      }
      if (changed) storage.setItem(name, JSON.stringify(values));
    } catch { /* Leave unrelated malformed settings alone. */ }
  }
  try {
    if (REMOVED_CLOUD_PROVIDERS.has(storage.getItem('sm_direct_provider'))) {
      storage.removeItem('sm_direct_provider');
      storage.removeItem('sm_direct_model');
    }
    const selected = JSON.parse(storage.getItem('sm_cloud_selected_models') || '{}');
    if (REMOVED_CLOUD_PROVIDERS.has(selected?.provider)) storage.removeItem('sm_cloud_selected_models');
    const saved = storage.getItem('sm_selected_model') || '';
    if (/^cloud:(together|mistral|cerebras):/.test(saved)) storage.setItem('sm_selected_model', 'auto');
  } catch { /* Storage can be disabled. */ }
}
