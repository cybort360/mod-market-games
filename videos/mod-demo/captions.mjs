import {chromium} from '@playwright/test';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
const root=resolve('videos/mod-demo'),out=resolve(root,'renders');mkdirSync(out,{recursive:true});
const scenes=JSON.parse(readFileSync(resolve(root,'capture-report.json'),'utf8')),voices=JSON.parse(readFileSync(resolve(root,'timing.json'),'utf8'));
const browser=await chromium.launch(),ctx=await browser.newContext({viewport:{width:1920,height:1080}}),page=await ctx.newPage();
await page.setContent(`<style>*{box-sizing:border-box}body{margin:0;background:transparent}.caption{position:absolute;inset:980px 0 0;background:#0b0e1e;color:#eef0f8;font:30px Arial;display:flex;align-items:center;justify-content:center;text-align:center;padding:12px 110px}.badge{position:absolute;top:32px;left:204px;padding:10px 16px;background:#0b0e1e;color:#eef0f8;font:22px Arial}</style><div class="caption" id="caption"></div><div class="badge" id="badge" hidden>Local live-data recording. Public demo uses synthetic sandbox.</div>`);
const stamp=t=>{const m=Math.round(t*1000);return `${String(Math.floor(m/3600000)).padStart(2,'0')}:${String(Math.floor(m/60000)%60).padStart(2,'0')}:${String(Math.floor(m/1000)%60).padStart(2,'0')},${String(m%1000).padStart(3,'0')}`};
let offset=0,all=[];
for(let i=0;i<scenes.length;i++){
 const scene=scenes[i],voice=voices[i],duration=Math.max(voice.voiceSeconds+1.2,scene.captureSeconds),words=scene.text.split(' '),chunks=[];
 for(let j=0;j<words.length;j+=11)chunks.push(words.slice(j,j+11).join(' '));
 const pieces=[{text:scene.title,duration:0.3}],srt=[];let cursor=0.3;
 for(const [k,text] of chunks.entries()){const span=(voice.voiceSeconds-0.8)*text.split(' ').length/words.length;pieces.push({text,duration:span});srt.push(`${k+1}\n${stamp(cursor)} --> ${stamp(cursor+span)}\n${text}\n`);all.push({start:offset+cursor,end:offset+cursor+span,text});cursor+=span;}
 pieces.push({text:scene.title,duration:duration-cursor});const manifest=[];let last;
 for(const [j,piece]of pieces.entries()){await page.evaluate(({text,live})=>{document.querySelector('#caption').textContent=text;document.querySelector('#badge').hidden=!live},{text:piece.text,live:i===2});last=resolve(out,`${scene.id}-caption-${j}.png`);await page.screenshot({path:last,omitBackground:true});manifest.push(`file '${last}'\nduration ${piece.duration.toFixed(6)}`);}
 manifest.push(`file '${last}'`);writeFileSync(resolve(out,`${scene.id}-captions.txt`),manifest.join('\n'));writeFileSync(resolve(out,`${scene.id}.srt`),srt.join('\n'));offset+=duration;
}writeFileSync(resolve(out,'mod-hackathon-demo.srt'),all.map((s,i)=>`${i+1}\n${stamp(s.start)} --> ${stamp(s.end)}\n${s.text}\n`).join('\n'));await browser.close();
