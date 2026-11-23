import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FRONTEND = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const localPanel = fs.readFileSync(path.join(FRONTEND, 'src', 'components', 'LocalDreamPanel.jsx'), 'utf8');
const cloudStudio = fs.readFileSync(path.join(FRONTEND, 'src', 'components', 'CloudStudio.jsx'), 'utf8');
const phoneStudio = fs.readFileSync(path.join(FRONTEND, 'src', 'components', 'PhoneStudio.jsx'), 'utf8');
const mediaGallery = fs.readFileSync(path.join(FRONTEND, 'src', 'components', 'MediaGallery.jsx'), 'utf8');
const androidCatalog = fs.readFileSync(
  path.join(FRONTEND, 'android', 'app', 'src', 'main', 'java', 'ai', 'smaran', 'app', 'LocalImageModels.java'),
  'utf8',
);
const androidBridge = fs.readFileSync(
  path.join(FRONTEND, 'android', 'app', 'src', 'main', 'java', 'ai', 'smaran', 'app', 'SmaranDevice.java'),
  'utf8',
);
const manifest = fs.readFileSync(
  path.join(FRONTEND, 'android', 'app', 'src', 'main', 'AndroidManifest.xml'),
  'utf8',
);
const sdRuntimeScript = fs.readFileSync(
  path.join(FRONTEND, 'android', 'scripts', 'build_sd_runtime.sh'),
  'utf8',
);
const releaseWorkflow = fs.readFileSync(
  path.join(FRONTEND, '..', '.github', 'workflows', 'release.yml'),
  'utf8',
);
const mnnQnnScript = fs.readFileSync(
  path.join(FRONTEND, 'android', 'scripts', 'build_mnn_qnn_runtime.sh'),
  'utf8',
);
const androidCiWorkflow = fs.readFileSync(
  path.join(FRONTEND, '..', '.github', 'workflows', 'android-ci.yml'),
  'utf8',
);
const androidEngine = fs.readFileSync(
  path.join(FRONTEND, 'android', 'app', 'src', 'main', 'java', 'ai', 'smaran', 'app', 'LocalImageEngine.kt'),
  'utf8',
);

test('CloudStudio and PhoneStudio expose Local Models (Offline) workflow tab in Image Studio', () => {
  assert.match(cloudStudio, /Local Models \(Offline\)/);
  assert.match(cloudStudio, /<LocalDreamPanel mode="pc"/);
  assert.match(phoneStudio, /Local Models \(Offline\)/);
  assert.match(phoneStudio, /<LocalDreamPanel mode="phone"/);
  assert.match(mediaGallery, /if \(p === 'local-dream'\) return 'Local Model \(Offline\)'/);
});

test('LocalDreamPanel provides PC/Mobile model tabs, Add Custom Model, and offline generator', () => {
  assert.match(localPanel, /Local Dream Models/);
  assert.match(localPanel, /Add Custom Model/);
  assert.match(localPanel, /\['cpu', 'CPU Models'\], \['npu', 'NPU Models'\]/);
  assert.match(localPanel, /\['onnx', 'Signed ONNX \(Works on This PC\)'\]/);
  assert.match(localPanel, /Signed ONNX Engine Ready/);
  assert.match(localPanel, /\['sd15', 'Fast SD 1\.5/);
  assert.match(localPanel, /\['sdxl', 'HD SDXL \/ DMD2/);
  assert.match(localPanel, /Generate Offline Image/);
  assert.match(localPanel, /<StudioJobProgress/);
});

test('Android native module defines all 14 Local Dream CPU/NPU models and exposes Capacitor bridge', () => {
  for (const modelName of [
    'Anything V5.0',
    'QteaMix',
    'Absolute Reality',
    'CuteYukiMix',
    'ChilloutMix',
    'Illustrious v16',
    'Illustrious v16 DMD2',
    'CyberRealistic v10',
    'CyberRealistic v10 DMD2',
  ]) {
    assert.ok(androidCatalog.includes(modelName), `Android catalog missing ${modelName}`);
  }
  assert.match(androidCatalog, /xororz\/sd-mnn/);
  assert.match(androidCatalog, /xororz\/sd-qnn/);
  assert.match(androidCatalog, /xororz\/sdxl-qnn/);
  for (const method of [
    'localImageModels',
    'localImageDownload',
    'localImageCancel',
    'localImageDelete',
    'localImageAddCustom',
    'localImageGenerate',
    'localImageStop',
  ]) {
    assert.match(androidBridge, new RegExp(`public void ${method}\\(PluginCall call\\)`));
  }
  assert.match(manifest, /android:name="\.LocalImageDownloadService"/);
  assert.match(sdRuntimeScript, /\$\{ANDROID_HOME\}\/ndk/);
  assert.match(sdRuntimeScript, /libsd_cli\.so/);
  assert.match(mnnQnnScript, /libstable_diffusion_core\.so/);
  assert.match(mnnQnnScript, /qnnlibs/);
  assert.match(androidEngine, /ensureQnnLibsUnpacked/);
  assert.match(androidEngine, /LD_LIBRARY_PATH/);
  assert.match(releaseWorkflow, /build_sd_runtime\.sh/);
  assert.match(releaseWorkflow, /build_mnn_qnn_runtime\.sh/);
  assert.match(androidCiWorkflow, /workflow_dispatch/);
  assert.match(androidCiWorkflow, /assembleDebug/);
});
