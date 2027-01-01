"""Prepare all fourteen elevation rings as minimum-phase FIRs from the MIT KEMAR diffuse-field set.

Bill Gardner and Keith Martin, MIT Media Laboratory, 1994.
https://sound.media.mit.edu/resources/KEMAR/diffuse.zip
Usage: python tools/prepare-hrtf.py work/diffuse.zip assets/hrtf.json
Build tool only. No Python dependency in the web application.
"""
import sys, io, json, hashlib, zipfile, base64, re
from pathlib import Path
import numpy as np
import soundfile as sf
from scipy.ndimage import gaussian_filter1d

archive = Path(sys.argv[1])
if hashlib.sha256(archive.read_bytes()).hexdigest() != "a48e73137390626ef1e45d1de6a4d98530c6aa570e71b40f7c4442241ed5fa22":
    raise ValueError("Expected the original MIT diffuse.zip")
z = zipfile.ZipFile(archive)
# Each ear is the reflection of the other in the diffuse-field KEMAR archive.
# Store each ring at its original azimuth density (rounded file names are not
# the sampling angles). The zenith has one stereo impulse, averaged for symmetry.
rings=[]
responses=[]
for elev in range(-40,91,10):
    files=sorted(p for p in z.namelist() if re.fullmatch(
        'elev%d/H%de[0-9]{3}a.wav'%(elev,elev),p))
    if not files: raise ValueError(elev)
    measurements=[]
    for p in files:
        x,sr=sf.read(io.BytesIO(z.read(p)))
        if sr!=44100 or x.shape[1]!=2: raise ValueError(p)
        measurements.append(x)
    bank=[a[:,0] for a in measurements]
    if elev==90:
        bank=[measurements[0].mean(axis=1)]
    else:
        # 50-degree elevation has 45 evenly spaced positions, no point at 180.
        rear=files[-1].endswith('180a.wav')
        bank+=[a[:,1] for a in reversed(measurements[1:len(files)-int(rear)])]
    rings.append(len(bank))
    responses.extend(bank)
assert rings[4]==72
base=sum(rings[:4])
N=1024
# Store only the left ear. The right ear mirrors the symmetric measurements.
amp = np.abs(np.fft.rfft(responses, N))
ref = np.maximum(np.mean(amp[base:base+72]**2,axis=0)**.5, 1e-6)
level = np.log(np.maximum(amp/ref,0.06))
level = gaussian_filter1d(level,1.5,axis=-1)
fsrc = np.fft.rfftfreq(N,1/sr)
out = {}
spatial={'counts':rings}
# Compact, constant-stride 16-bit little endian FIRs. Keep the reference
# horizontal plane verbatim for prior sessions and conventional orbit mode.
for rate in (44100,48000):
    f = np.fft.rfftfreq(N,1/rate)
    # Retain binaural spectral cues while avoiding strong tonal coloration.
    fade = np.clip((f-150)/260,0,1) * (1 - .65*np.clip((f-16600)/5400,0,1))
    bank=[]
    for row in level:
        log_mag = .78 * np.interp(f,fsrc,row)*fade
        ceps = np.fft.irfft(log_mag)
        ceps[1:N//2]*=2
        ceps[N//2+1:]=0
        taps = np.fft.irfft(np.exp(np.fft.rfft(ceps)))[:64].copy()
        taps[36:] *= .5+.5*np.cos(np.linspace(0,np.pi,len(taps)-36))
        taps *= (1/np.maximum(taps.sum(),.2))**.65
        bank.append(np.round(taps,7).tolist())
    out[rate] = bank[base:base+72]
    taps=np.array(bank)
    scale=float(np.max(np.abs(taps)))/32767
    spatial[rate]={'scale':scale,'data':base64.b64encode(np.rint(taps/scale).astype('<i2').tobytes()).decode()}
Path(sys.argv[2]).write_text(json.dumps(out,separators=(',',':')), encoding="ascii")
Path(sys.argv[2]).with_name('height.json').write_text(json.dumps(spatial,separators=(',',':')),encoding="ascii")
print('KEMAR positions by elevation', rings)
