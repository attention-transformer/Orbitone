import {spawnSync} from 'node:child_process'
import {load} from './modules.mjs'
const {analyze,pulse}=await load(['analysis','beat'])
const input=process.argv.slice(2)
for(const path of input.length?input:['assets/solar.mp3','assets/harbor.mp3','qa/fixture.wav']){
 const sr=48000
 const wav=spawnSync('ffmpeg',['-v','error','-i',path,'-ar',String(sr),'-ac','1','-f','f32le','-'],{maxBuffer:96*1024*1024})
 if(wav.status!==0)throw Error(wav.stderr.toString())
 const {buffer,byteOffset,length}=wav.stdout
 const x=new Float32Array(buffer,byteOffset,length/4)
 const start=performance.now(),result=analyze([x,x],sr)
 console.log(path, Math.round(performance.now()-start)+'ms', JSON.stringify(result.pulse||pulse([x,x],sr)),JSON.stringify(result.regions))
}
