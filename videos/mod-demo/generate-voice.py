from pathlib import Path
import json, numpy as np, soundfile as sf, torch
from pocket_tts import TTSModel
root=Path(__file__).resolve().parent
torch.set_num_threads(2)
torch.manual_seed(42)
model=TTSModel.load_model()
scenes=json.loads((root/'scenes.json').read_text())
for scene in scenes:
    dest=root/'assets/audio'/f"{scene['id']}.wav"
    if not dest.exists():
        state=model.get_state_for_audio_prompt('marius')
        samples=model.generate_audio(state,scene['text'].replace('MOD','Mod').replace('API','A P I')).numpy()
        rms=float(np.sqrt(np.mean(samples*samples)))
        gain=min(0.11/max(rms,0.001),0.93/max(float(np.max(np.abs(samples))),0.001))
        samples=np.concatenate([np.zeros(int(model.sample_rate*0.3)),samples*gain,np.zeros(int(model.sample_rate*0.7))])
        sf.write(dest,samples,model.sample_rate,subtype='PCM_16')
    scene['voiceSeconds']=round(sf.info(dest).duration,3)
    print(scene['id'],scene['voiceSeconds'],flush=True)
(root/'timing.json').write_text(json.dumps(scenes,indent=2))
