from pathlib import Path
import numpy as np,soundfile as sf,json
def read(f):
    x,s=sf.read('qa/'+f)
    assert s==48000 and x.shape==(360000,2) and np.all(np.isfinite(x))
    return x
rms=lambda x:float(np.sqrt(np.mean(x*x)))
snr=lambda x,y:float(20*np.log10(rms(x)/max(1e-14,rms(x-y))))
ref=read('voice.wav') if Path('qa/voice.wav').is_file() else None
if ref is not None and not np.allclose(read('fixture.wav'),ref+read('back.wav'),atol=2**-21):
    ref=None
results={}
for backend in ['quartet','quartet-cpu']:
    load=lambda id:read('check-'+backend+'-'+str(id))
    original=load('dry')
    tracks=[load(i) for i in range(4)]
    est=sum(tracks)
    stats={
       'frames':len(est),'maxResidual':np.max(abs(original-est)),
       'reconstructionLSB':np.max(abs(original-est))*2**23,
       'noFx':np.max(abs(original-load('sum'))),
       'spatialPeak':np.max(abs(load('mix'))),
       'rms':[rms(d) for d in tracks]}
    if ref is not None:stats['voiceSNRGain']=snr(ref,tracks[0])-snr(ref,original)
    results[backend]=stats
for i in [0,1,2,3,'mix']:
    a,b=[read('check-'+k+'-'+str(i)) for k in ['quartet','quartet-cpu']]
    results['corr-'+str(i)]=np.corrcoef(a.ravel(),b.ravel())[0,1]
for model in ('quartet','quartet-cpu'):
    st=results[model]
    assert st['noFx']==0 and st['reconstructionLSB']==0
    assert 0 < st['spatialPeak'] <= 1 and min(st['rms'])>1e-7
    if ref is not None:assert st['voiceSNRGain']>0, st
for i in (0,1,2,3,'mix'):assert results['corr-'+str(i)]>.98
path=Path('qa/v2')
path.mkdir(exist_ok=True)
(path/'four-quality.json').write_text(json.dumps(results,indent=2),'utf-8')
print(json.dumps(results))
