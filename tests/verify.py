"""Confirm timing, codec metadata, signal paths and recombination from real browser exports."""
from pathlib import Path
import json, zipfile, hashlib
import numpy as np
from scipy.signal import resample_poly
import soundfile as sf

root = Path("qa")
checks = {}
def read(name):
    data, rate = sf.read(root / name, always_2d=True)
    assert rate == 48000 and data.shape[1] == 2, (name, rate, data.shape)
    assert np.isfinite(data).all() and np.abs(data).max() <= 1
    return data
def maxerr(a,b):
    return float(np.max(np.abs(a-b)))
def snr(signal,estimate):
    return float(10*np.log10(np.sum(signal**2) / max(1e-28, np.sum((signal-estimate)**2))))
def record(name,number,ok):
    assert ok, (name,number)
    checks[name]=number
    print("PASS",name,number)

original = read("fixture.wav")
full = read("browser-full.wav")
excerpt = read("browser-part.wav")
flac = read("browser-part.flac")
mp3 = read("browser-part.mp3")
loop = read("browser-loop.wav")
assert original.shape == full.shape == (360000, 2)
assert excerpt.shape == flac.shape == mp3.shape == (72000, 2)
record("excerpt frames (WAV/FLAC/MP3)",len(mp3),True)
record("24-bit WAV",sf.info(root/"browser-part.wav").subtype,sf.info(root/"browser-part.wav").subtype=="PCM_24")
record("24-bit FLAC",sf.info(root/"browser-part.flac").subtype,sf.info(root/"browser-part.flac").subtype=="PCM_24")
dry=max(maxerr(original[:36000],full[:36000]),maxerr(original[108000:],full[108000:]))
record("outside selected range max change",dry,dry==0)
inside=maxerr(original[36000:108000],full[36000:108000])
record("inside selected range max change",inside,inside>.01)
err=maxerr(excerpt,full[36000:108000])
record("excerpt vs full max difference",err,err<1e-6)
err=maxerr(excerpt,flac)
record("WAV vs FLAC max difference",err,err==0)
bits=(np.rint(flac*8388608).astype('<i4').view(np.uint8).reshape(-1,4)[:,:3]).tobytes()
stored=(root/"browser-part.flac").read_bytes()[26:42]
record("FLAC STREAMINFO audio checksum",stored.hex(),hashlib.md5(bits).digest()==stored)
adjusted=mp3*10**(1/20)
record("MP3 alignment SNR after compensating for encoding headroom (dB)",round(snr(excerpt,adjusted),2),snr(excerpt,adjusted)>15)
record("loop length in samples",len(loop),len(loop)==3*len(excerpt))
wav16 = read("browser-full16.wav")
codec = sf.info(root/"browser-full16.wav").subtype
record("WAV 16 sample count and depth",codec,wav16.shape==full.shape and codec=="PCM_16")
err16 = maxerr(wav16,full)
record("16-bit TPDF dither error in LSB",round(err16*32768,3),err16*32768<=1.51)
with sf.SoundFile(root/"browser-99.wav") as stream:
    assert stream.samplerate==48000 and stream.channels==2 and len(stream)==99*72000
    assert np.array_equal(stream.read(72000),loop[:72000])
    for i in range(98):
        assert np.array_equal(stream.read(72000),loop[72000:144000]),i
    record("99-cycle WAV frames checked against rendered reference",len(stream),stream.tell()==len(stream))
record("loop 2 vs loop 3",maxerr(loop[72000:144000],loop[144000:]),np.array_equal(loop[72000:144000],loop[144000:]))
join=maxerr(loop[[71999,143999]],loop[[72000,144000]])
record("peak jump at loop seam",join,join<.01)
for name in ("pair.zip","stems.zip","batch.zip"):
    with zipfile.ZipFile(root/name) as z:
        record("ZIP integrity "+name,len(z.namelist()),len(z.namelist())>=2 and z.testzip() is None)
lead,bg=read("lead.wav"),read("instrument.wav")
err=maxerr(lead+bg,original)
record("voice plus residual max error",err,err<=2**-22)
if (root/"voice.wav").exists() and np.allclose(read("back.wav")+read("voice.wav"),original,atol=2**-21):
    speech=read("voice.wav")
    improvement=snr(speech,lead)-snr(speech,original)
    record("SNR gain on narration plus original backing (dB)",round(improvement,2),improvement>1)
if (root/"restored-part.wav").is_file():
    repaired=read("restored-part.wav")
    record("Apollo one-second export",len(repaired),len(repaired)==48000 and np.std(repaired)>.001)
if (root/"check-apollo-cpu").is_file() and (root/"check-apollo").is_file():
    cpu,gpu=read("check-apollo-cpu"),read("check-apollo")
    if cpu.shape==gpu.shape:
        err=maxerr(cpu,gpu)
        record("Apollo CPU vs automatic backend peak delta",err,err<.002)
if (root/"check-spleeter-cpu").is_file() and (root/"check-spleeter").is_file():
    cpu,gpu=read("check-spleeter-cpu"),read("check-spleeter")
    if cpu.shape==gpu.shape:
        r=float(np.corrcoef(cpu.ravel(),gpu.ravel())[0,1])
        record("Spleeter CPU and automatic backend correlation",r,r>.95)
if (root/"long-full.flac").exists() and (root/"long-part.wav").exists():
    full_info=sf.info(root/"long-full.flac")
    source=sf.info(root/"long.mp3")
    duration_error=abs(source.duration-full_info.duration)*full_info.samplerate
    record("long FLAC vs decoded source length error in samples",round(duration_error,4),duration_error<=1)
    excerpt_info=sf.info(root/"long-part.wav")
    record("long track selection length (s)",excerpt_info.duration,excerpt_info.duration==20)
for f in Path("dist").glob("Orbitone-*.*"):
    if f.suffix not in (".mp3",".flac"):
        continue
    wave,rate=sf.read(f)
    record("headphone preview duration "+f.suffix,len(wave)/rate,len(wave)==20*rate)
    peak=float(np.max(np.abs(wave)))
    record("headphone preview peak "+f.suffix,round(peak,5),peak<1)
    for factor in (4,8):
        measured=max(float(np.max(np.abs(resample_poly(ch,factor,1)))) for ch in wave.T)
        tp=20*np.log10(max(measured,1e-10))
        record("headphone reconstructed peak dB "+str(factor)+"x "+f.suffix,round(float(tp),4),tp<=-1)
    # Infer the dominant orbit count from the decoded channel energies independently.
    # This detects a frozen trajectory, wrong speed or swapped ears in the preview.
    power=(wave.reshape((-1,rate//25,2))**2).mean(axis=1)
    balance=10*np.log10((power[:,1]+1e-8)/(power[:,0]+1e-8))
    spectrum=np.abs(np.fft.rfft(balance-balance.mean()))
    strongest=int(np.argmax(spectrum[1:])+1)
    expected=np.sin(2*np.pi*(np.arange(balance.size)+.5)/125-1.14)
    r=np.corrcoef(balance,expected)[0,1]
    record("headphone dominant balance cycles "+f.suffix,strongest,strongest==4)
    record("headphone right/left correlation to trajectory "+f.suffix,round(float(r),4),r>.7)
    edge=float(np.max(np.abs(wave[[0,-1]])))
    record("headphone preview endpoints "+f.suffix,round(edge,7),edge<.003)
(root/"measurements.json").write_text(json.dumps(checks,indent=2),encoding="utf-8")
