# 正解がわかっているテスト用ステム（BPM100、最初の拍0.48秒、8小節）
import numpy as np, json, zipfile, io, wave
SR=44100; BPM=100; OFF=0.48; BEAT=60/BPM; BARS=8; DUR=OFF+BARS*4*BEAT+1.5
N=int(SR*DUR); rng=np.random.default_rng(1)
def f(m): return 440*2**((m-69)/12)
def tone(m,start,dur,amp=0.3,harm=(1,.5,.33,.25,.2),decay=2.5,vib=0):
    n=int(dur*SR); t=np.arange(n)/SR; ph=2*np.pi*f(m)*t
    if vib: ph+=vib*np.sin(2*np.pi*5.5*t)*2*np.pi*f(m)*0.004/ (2*np.pi*5.5)*2*np.pi
    y=sum(a*np.sin(ph*(k+1)) for k,a in enumerate(harm))
    env=np.exp(-decay*t)*np.minimum(1,t/0.005)*np.minimum(1,(dur-t)/0.02)
    return int(start*SR), amp*y*env
def mix(events):
    out=np.zeros(N)
    for s,y in events: out[s:s+len(y)]+=y[:max(0,N-s)]
    return out
T=lambda beat: OFF+beat*BEAT
truth={}
# 和音（1小節ずつ）
chords=[[60,64,67,72],[57,60,64,69],[53,57,60,65],[55,59,62,67]]*2
ev=[];tk=[]
for b,c in enumerate(chords):
    for m in c: ev.append(tone(m,T(b*4),4*BEAT*0.95,0.15,decay=0.6)); tk.append([m,T(b*4),4*BEAT*0.95])
keys=mix(ev); truth["Keyboard"]=tk
# メロディ（単音）
mel=[(72,0,1),(74,1,1),(76,2,2),(79,4,1),(77,5,.5),(76,5.5,.5),(74,6,2),(72,8,1.5),(71,9.5,.5),(72,10,2),(67,12,4),
     (76,16,1),(77,17,1),(79,18,2),(81,20,1),(79,21,1),(77,22,2),(76,24,1),(74,25,1),(72,26,2),(72,28,4)]
ev=[];tv=[]
for m,b,l in mel:
    ev.append(tone(m-12,T(b),l*BEAT*0.92,0.3,harm=(1,.6,.4,.2,.1,.05),decay=0.3,vib=1)); tv.append([m-12,T(b),l*BEAT*0.92])
voc=mix(ev); truth["Vocals"]=tv
# ベース（4分音符）
roots=[36,33,29,31]*2; ev=[];tb=[]
for b,r in enumerate(roots):
    for q in range(4):
        m=r if q!=3 else r+7
        ev.append(tone(m,T(b*4+q),BEAT*0.85,0.4,harm=(1,.7,.3,.15),decay=1.5)); tb.append([m,T(b*4+q),BEAT*0.85])
bass=mix(ev); truth["Bass"]=tb
# ドラム
def kick(s):
    n=int(.3*SR);t=np.arange(n)/SR; fr=50+80*np.exp(-t*30); y=np.sin(2*np.pi*np.cumsum(fr)/SR)*np.exp(-t*9)
    y[:60]+=rng.normal(0,.3,60); return int(s*SR),0.8*y
def snare(s):
    n=int(.25*SR);t=np.arange(n)/SR; nz=rng.normal(0,1,n); nz=np.convolve(nz,[1,-1],'same')
    y=0.5*nz*np.exp(-t*18)+0.4*np.sin(2*np.pi*190*t)*np.exp(-t*25); return int(s*SR),0.5*y
def hat(s):
    n=int(.06*SR);t=np.arange(n)/SR; nz=rng.normal(0,1,n); 
    for _ in range(3): nz=np.diff(nz,prepend=0)
    y=nz/np.abs(nz).max()*np.exp(-t*70); return int(s*SR),0.25*y
ev=[];td=[]
for b in range(BARS*4):
    if b%4 in (0,2): ev.append(kick(T(b))); td.append([36,T(b)])
    if b%4 in (1,3): ev.append(snare(T(b))); td.append([38,T(b)])
    for h in (0,.5): ev.append(hat(T(b+h))); td.append([42,T(b+h)])
drums=mix(ev); truth["Drums"]=td
def wav(x):
    x=np.clip(x/max(1e-9,np.abs(x).max())*0.8,-1,1); b=io.BytesIO(); w=wave.open(b,'wb'); w.setnchannels(1);w.setsampwidth(2);w.setframerate(SR); w.writeframes((x*32767).astype('<i2').tobytes()); w.close(); return b.getvalue()
with zipfile.ZipFile('./TestSong_stems.zip','w') as z:
    for k,x in [("Vocals",voc),("Keyboard",keys),("Bass",bass),("Drums",drums),("FX",np.zeros(N))]: z.writestr(f"TestSong - {k}.wav",wav(x) if k!="FX" else wav(np.zeros(N)+1e-9))
json.dump({"bpm":BPM,"offset":OFF,"truth":truth},open('./truth.json','w'))
print("ok")
