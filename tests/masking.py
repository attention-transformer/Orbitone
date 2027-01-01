"""SNR by input balance, using only a local isolated speaking reference.
Never interpreted as a singing or subjective listening score.
"""
from pathlib import Path
import json,subprocess,sys
import numpy as np
import soundfile as sf

out=Path('qa/v2')
out.mkdir(exist_ok=True,parents=True)
if not Path('qa/voice.wav').exists():
    sys.exit('Place a known 7.5 second stereo 48 kHz speech calibration at qa/voice.wav.')
voice,fs=sf.read('qa/voice.wav')
back,rate=sf.read('qa/back.wav')
assert fs==rate==48000 and voice.shape==back.shape==(360000,2)
rms=lambda x:float(np.sqrt(np.mean(x*x)))
snr=lambda ref,x:20*np.log10(rms(ref)/max(1e-10,rms(x-ref)))
diffs=[-12,-6,0,6,12]
signals=[]
for p in diffs:
    direct=voice*rms(back)/rms(voice)*10**(p/20)
    full=direct+back
    env=.75/np.amax(abs(full))*np.ones((len(voice),1))
    env[:480,0]=env[-480:,0][::-1]=np.linspace(0,1,480)*env[0,0]
    signals.append((direct*env,full*env))
mix=np.concatenate([v for _,v in signals])
sf.write(out/'masking.wav',mix,fs,subtype='PCM_24')
subprocess.run(['node','tests/engine.mjs','quartet',str(len(mix)/fs),'--masking'],check=True)
def take(part):
    y,s=sf.read(out/('masking-quartet-'+part))
    assert np.isfinite(y).all() and s==fs and y.shape==mix.shape
    return y
estimate=take('0')
dry=take('dry')
error=np.max(abs(dry-sum(take(str(i)) for i in range(4))))
assert error<=2**-23,error
metrics=[]
for i,p in enumerate(diffs):
    ref,x=signals[i]
    chosen=estimate[i*len(voice):(i+1)*len(voice)]
    power=snr(ref,chosen)
    metrics.append(dict(sourceDB=p,afterDB=round(power,2),deltaDB=round(power-snr(ref,x),2),
                        correlation=round(float(np.corrcoef(ref.ravel(),chosen.ravel())[0,1]),5)))
data=dict(frames=len(mix),sampleRate=fs,residualLSB=error*2**23,levels=metrics)
(out/'masking.json').write_text(json.dumps(data,indent=2),'utf8')
print(json.dumps(data))
