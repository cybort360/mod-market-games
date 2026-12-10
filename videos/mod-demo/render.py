from pathlib import Path
import subprocess,json
root=Path(__file__).resolve().parent
scenes=json.loads((root/'capture-report.json').read_text());voices=json.loads((root/'timing.json').read_text());out=root/'renders'
def run(args):
    result=subprocess.run(args,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE)
    if result.returncode:
        print(result.stderr.decode(errors='replace')[-6000:],flush=True)
        raise RuntimeError('Render command failed')
run(['node',str(root/'captions.mjs')])
offset=0;metadata=[]
for scene,narration in zip(scenes,voices):
    length=max(narration['voiceSeconds']+1.2,scene['captureSeconds']);filename=out/f'{scene["id"]}.mp4'
    run(['ffmpeg','-y','-ss',str(scene['trimStart']),'-i',scene['source'],'-i',str(root/'assets/audio'/f'{scene["id"]}.wav'),'-f','concat','-safe','0','-i',str(out/f'{scene["id"]}-captions.txt'),'-filter_complex','[0:v]scale=1536:960,pad=1920:1080:192:20:color=0x0F1226,tpad=stop_mode=clone:stop_duration=4[base];[base][2:v]overlay=0:0:eof_action=repeat[v];[1:a]apad=pad_dur=5,loudnorm=I=-16:TP=-1.5:LRA=9[a]','-map','[v]','-map','[a]','-t',str(length),'-c:v','libx264','-preset','fast','-crf','20','-pix_fmt','yuv420p','-r','30','-c:a','aac','-b:a','192k','-movflags','+faststart',str(filename)])
    metadata.append({'scene':scene['id'],'start':round(offset,3),'duration':round(length,3),'browserErrors':scene['errors']});offset+=length;print(scene['id'],length,flush=True)
(out/'concat.txt').write_text('\n'.join(f"file '{out/(s['id']+'.mp4')}'" for s in scenes))
run(['ffmpeg','-y','-f','concat','-safe','0','-i',str(out/'concat.txt'),'-c','copy','-movflags','+faststart',str(out/'mod-hackathon-demo.mp4')])
(root/'verification.json').write_text(json.dumps({'durationSeconds':round(offset,3),'resolution':'1920x1080','fps':30,'actualBrowserRecordings':True,'narration':'Pocket TTS, Marius','publicDataMode':'synthetic sandbox','liveSegmentRecordedLocally':bool(scenes[2].get('liveAvailable')),'scenes':metadata},indent=2));print('Total',offset,flush=True)
