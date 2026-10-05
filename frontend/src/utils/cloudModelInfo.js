/* A cloud model's published facts (context, prices, abilities) from
   models.dev, read by the phone itself.

   The details panel asked the paired PC (backend app/model_info.py), so on a
   phone with no PC - or a PC it could not reach - "Details of the selected
   model" showed only "Failed to fetch". models.dev allows the request from
   the app (Access-Control-Allow-Origin: *). Same lookup as the PC's
   find_cloud/shape_cloud, so both show the same facts. */

const DIRECTORY = 'https://models.dev/api.json';
const PROVIDER_NAMES = { gemini: 'google', together: 'togetherai' };

let directory = null;

async function loadDirectory(fetchImpl = fetch) {
  if (directory) return directory;
  const res = await fetchImpl(DIRECTORY);
  if (!res.ok) throw new Error(`The cloud model directory (models.dev) answered ${res.status}.`);
  directory = await res.json();
  return directory;
}

/** The models.dev entry for a provider's model id, tolerating prefixes. */
export function findCloud(dir, provider, model) {
  const wanted = [model, model.split('/').slice(1).join('/') || model, model.replace(/^models\//, '')];
  const home = dir[PROVIDER_NAMES[provider] || provider];
  const order = (home ? [home] : []).concat(Object.values(dir).filter((p) => p !== home));
  for (const entry of order) {
    const models = (entry && entry.models) || {};
    for (const candidate of wanted) {
      if (models[candidate]) {
        return { ...models[candidate], _provider: { id: entry.id, name: entry.name, doc: entry.doc } };
      }
    }
  }
  return null;
}

export function shapeCloud(entry, provider, model) {
  const modalities = entry.modalities || {};
  const inputs = modalities.input || [];
  const caps = [];
  if (inputs.includes('image') || entry.attachment) caps.push('Vision');
  if (entry.tool_call) caps.push('Tool Use');
  if (entry.reasoning) caps.push('Reasoning');
  if (inputs.includes('audio')) caps.push('Audio in');
  if (inputs.includes('pdf')) caps.push('PDF');
  const cost = entry.cost || {};
  const limit = entry.limit || {};
  return {
    source: 'cloud',
    provider,
    id: model,
    name: entry.name || model,
    description: entry.description || '',
    family: entry.family || '',
    capabilities: caps,
    modalities: { input: inputs, output: modalities.output || [] },
    open_weights: entry.open_weights,
    context_length: limit.context || null,
    max_output: limit.output || null,
    price_input_per_mtok: cost.input,
    price_output_per_mtok: cost.output,
    price_cache_read_per_mtok: cost.cache_read,
    knowledge: entry.knowledge,
    release_date: entry.release_date,
    last_updated: entry.last_updated,
    listed_by: entry._provider,
    source_url: 'https://models.dev',
  };
}

export async function cloudModelInfo(provider, model, fetchImpl = fetch) {
  const entry = findCloud(await loadDirectory(fetchImpl), provider, model);
  if (!entry) throw new Error(`No published details for ${model} yet.`);
  return shapeCloud(entry, provider, model);
}
