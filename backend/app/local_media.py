"""Optional no-API-fee PC image engine. No cloud fallback and no embedded model weights."""
import json
import os
from pathlib import Path
import queue
import subprocess
import threading
import time

_gpu_lock = threading.Lock()
SIZES = {'1:1':(768,768), '16:9':(1024,576), '9:16':(576,1024)}

def _worker_path():
    return Path(__file__).with_name('local_image_worker.py')

def configuration():
    from app.config import settings
    path = Path(settings.DATA_DIR) / 'local_media.json'
    try:
        if path.stat().st_size > 8192:
            return None
        data = json.loads(path.read_text(encoding='utf-8'))
        python = Path(data['python'])
        model = Path(data['model_path'])
        if not python.is_absolute() or not python.is_file() or python.name.lower() not in ('python.exe','python','python3'):
            return None
        if not model.is_absolute() or not (model/'model_index.json').is_file() or data.get('verified_cuda') is not True:
            return None
        return {**data, 'python':str(python), 'model_path':str(model)}
    except (OSError, ValueError, KeyError, TypeError):
        return None

def provider():
    if not configuration():
        return None
    return {'id':'local','label':'This PC · SDXL','ready':True,'cost':'no API fee',
        'why':'Runs on this computer; no cloud quota. PC must stay on.',
        'models':[{'id':'sdxl-base-1.0','label':'Local SDXL','note':'768px square / 1024×576 wide; runs on your GPU'}]}

def generate_image(model, prompt, aspect, output, note, quality, seed, should_stop=None, reference_path=None, reference_strength=.3):
    from app.cloud_media import CloudMediaError, _check_stopped
    from app.prompt_fit import split_negative
    from app.resource_budget import MemoryBudget,MemoryPressure
    config = configuration()
    if not config or model != 'sdxl-base-1.0':
        raise CloudMediaError('The local image engine is not configured on this PC.',retryable=False)
    _check_stopped(should_stop)
    began = time.monotonic()
    note('Waiting for this PC’s image engine…')
    while not _gpu_lock.acquire(timeout=0.2):
        _check_stopped(should_stop)
        if time.monotonic()-began > 900:
            raise CloudMediaError('The local GPU is busy. Stop another generation and retry.',retryable=False)
    process = None
    try:
        _check_stopped(should_stop)
        budget=MemoryBudget()
        budget.before_start()
        positive, negative = split_negative(prompt)
        width,height = SIZES.get(aspect,SIZES['1:1'])
        steps = {'speed':12,'standard':24,'quality':32}.get(quality,24)
        request = {'model_path':config['model_path'],'prompt':positive,
            'negative':negative or 'blurry, low quality, distorted anatomy, collage, text, watermark',
            'output':str(Path(output).resolve()),'width':width,'height':height,'steps':steps,'seed':seed}
        if reference_path:
            request.update(reference_path=str(reference_path),reference_strength=float(reference_strength))
        # The worker gets no cloud credentials and cannot download remote code/models.
        env = {key:value for key,value in os.environ.items() if not key.endswith('_API_KEY') and key not in ('HF_TOKEN','HUGGING_FACE_HUB_TOKEN')}
        env.update(HF_HUB_OFFLINE='1',HF_HUB_DISABLE_TELEMETRY='1',DO_NOT_TRACK='1',TOKENIZERS_PARALLELISM='false')
        process = subprocess.Popen([config['python'],str(_worker_path())],
            stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True,encoding='utf-8',
            env=env,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        process.stdin.write(json.dumps(request)); process.stdin.close()
        events = queue.Queue()
        def read():
            for line in process.stdout:
                try: events.put(json.loads(line))
                except ValueError: pass
            events.put(None)
        reader_thread=threading.Thread(target=read,daemon=True)
        reader_thread.start()
        finished = False
        errors = {'gpu_unavailable':'The local NVIDIA GPU is unavailable.',
            'prompt_too_long':'Local SDXL needs a shorter, single-scene prompt. No words were silently dropped.',
            'out_of_memory':'The GPU ran out of memory. Close other GPU apps and retry.',
            'runtime_failed':'The local image runtime could not finish. No cloud fallback was used.'}
        while True:
            _check_stopped(should_stop)
            budget.check()
            if time.monotonic()-began > 900:
                raise CloudMediaError('Local generation timed out. No cloud request was made.',retryable=False)
            try: event=events.get(timeout=0.2)
            except queue.Empty: continue
            if event is None: break
            if event.get('type')=='error':
                raise CloudMediaError(errors.get(event.get('code'),errors['runtime_failed']),retryable=False)
            if event.get('type')=='loading': note('Loading SDXL on this PC. Your prompt stays here; no API credits are used.')
            if event.get('type')=='progress': note(f"Local image: step {event.get('step')} of {event.get('total')}.")
            if event.get('type')=='complete': finished=True
        if process.wait(timeout=5) != 0 or not finished or not Path(output).is_file():
            raise CloudMediaError(errors['runtime_failed'],retryable=False)
        _check_stopped(should_stop)
        return {'path':output,'used':('local',model)}
    except MemoryPressure as error:
        raise CloudMediaError(str(error),retryable=False) from None
    except OSError:
        raise CloudMediaError('The local runtime could not start or write its result. No cloud fallback was used.',retryable=False) from None
    finally:
        if process is not None:
            if process.poll() is None:
                process.terminate()
                try: process.wait(timeout=5)
                except subprocess.TimeoutExpired: process.kill(); process.wait(timeout=5)
            if 'reader_thread' in locals(): reader_thread.join(timeout=1)
            if process.stdout: process.stdout.close()
        _gpu_lock.release()
