"""Optional external Python worker. Inference is offline; weights are installed separately."""
import json
import sys

def emit(kind, **values):
    print(json.dumps({'type': kind, **values}), flush=True)

def main():
    request = json.load(sys.stdin)
    import torch
    from diffusers import StableDiffusionXLPipeline, StableDiffusionXLImg2ImgPipeline
    if not torch.cuda.is_available():
        emit('error', code='gpu_unavailable')
        return 1
    # Leave dedicated GPU memory for Windows and the user's other apps;
    # refuse allocator pressure rather than spilling into shared system RAM.
    torch.cuda.set_per_process_memory_fraction(.8,0)
    emit('loading')
    pipeline_type=StableDiffusionXLImg2ImgPipeline if request.get('reference_path') else StableDiffusionXLPipeline
    pipe = pipeline_type.from_pretrained(request['model_path'],
        torch_dtype=torch.float16, variant='fp16', use_safetensors=True,
        local_files_only=True)
    # Refuse silent CLIP truncation: a long story is not one image prompt.
    for tokenizer in (pipe.tokenizer, pipe.tokenizer_2):
        if len(tokenizer(request['prompt']).input_ids) > tokenizer.model_max_length:
            emit('error', code='prompt_too_long')
            return 1
    if torch.cuda.get_device_properties(0).total_memory < 8*1024**3:
        pipe.enable_sequential_cpu_offload()
    else:
        pipe.enable_model_cpu_offload()
    pipe.enable_attention_slicing()
    pipe.vae.enable_tiling()
    pipe.set_progress_bar_config(disable=True)
    extra={'width':request['width'],'height':request['height']}
    total=request['steps']
    if request.get('reference_path'):
        from PIL import Image,ImageOps
        reference=Image.open(request['reference_path']).convert('RGB')
        reference=ImageOps.pad(reference,(request['width'],request['height']),color='#18181b')
        strength=max(.15,min(.65,float(request.get('reference_strength',.3))))
        extra={'image':reference,'strength':strength}
        total=max(1,int(request['steps']*strength))
    def progress(_pipe, step, _time, values):
        emit('progress', step=step+1, total=total)
        return values
    result = pipe(prompt=request['prompt'], negative_prompt=request['negative'],
        num_inference_steps=request['steps'], guidance_scale=6.5,
        generator=torch.Generator(device='cpu').manual_seed(request['seed']),
        callback_on_step_end=progress,**extra).images[0]
    from PIL.PngImagePlugin import PngInfo
    metadata=PngInfo()
    metadata.add_text('Software','SMARAN.AI · local SDXL')
    metadata.add_text('AI-generated','true')
    result.save(request['output'], format='PNG', pnginfo=metadata)
    emit('complete')
    return 0

if __name__ == '__main__':
    try:
        raise SystemExit(main())
    except Exception as error:
        # Do not expose prompts, local paths or environment in UI errors.
        emit('error', code='out_of_memory' if 'OutOfMemory' in type(error).__name__ else 'runtime_failed')
        raise SystemExit(1)
