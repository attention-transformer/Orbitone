import {existsSync,mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
mkdirSync('qa',{recursive:true})
const cmd=(...args)=>{
 const r=spawnSync('ffmpeg',['-v','error','-y',...args],{encoding:'utf8'})
 if(r.status!==0)throw Error(r.stderr)
}
const dry='qa/reference-speech.ogg'
const withSpeech=existsSync(dry)&&createHash('sha256').update(readFileSync(dry)).digest('hex')==='a284612b46af0535f7e1873758c4387bb8369f6dbbe192ffdec1f171108f98dd'
const inputs=['-t','7.5','-ar','48000','-ac','2']
cmd('-ss','21','-i','assets/solar.mp3',...inputs,'-map_metadata','-1','-af','volume=0.5','-c:a','pcm_f32le','qa/back.wav')
if(withSpeech){
 cmd('-i',dry,...inputs,'-af','volume=1.0','-c:a','pcm_f32le','qa/voice.wav')
 cmd('-i','qa/back.wav','-i','qa/voice.wav','-filter_complex','amix=inputs=2:normalize=0','-c:a','pcm_s24le','qa/fixture.wav')
}else cmd('-i','qa/back.wav','-c:a','pcm_s24le','qa/fixture.wav')
cmd('-i','qa/fixture.wav','-ar','44100','-b:a','64k','-metadata','artist=离线测试','-metadata','title=巡回列车','qa/lossy.mp3')
cmd('-i','qa/fixture.wav','-ar','44100','-c:a','aac','-b:a','128k','qa/fixture.m4a')
cmd('-i','qa/fixture.wav','-t','3','-ar','44100','-ac','1','-c:a','wmav2','qa/fixture.wma')
cmd('-i','qa/fixture.wav','-ar','44100','-c:a','flac','qa/fixture.flac')
cmd('-i','qa/fixture.wav','-t','3','-ar','44100','-ac','1','-c:a','pcm_s16be','qa/fixture.aiff')
cmd('-i','qa/fixture.wav','-ar','48000','-c:a','libopus','qa/fixture.opus')
cmd('-ss','5','-i','assets/harbor.mp3','-map_metadata','-1','-t','3.2','-ac','1','-ar','32000','-c:a','pcm_s16le','qa/mono.wav')
cmd('-i','qa/mono.wav','-t','0.05','qa/tiny.wav')
writeFileSync('qa/fixture.lrc','[00:00.00]开始测试\n[00:01.00]选择第一段\n[00:03.50]选择第二段\n[00:06.70]结束')
writeFileSync('qa/damaged.mp3','The input data is not audio')
writeFileSync('qa/locked.ncm','This is a format rejection test')
console.log('Prepared short audio fixtures. Speech reference:',withSpeech)
