import re,sys,types
import numpy as np
g=types.ModuleType('geo'); g.projected=None; sys.modules['geo']=g
sys.argv=['x']
import make_icons as M
from PIL import Image, ImageDraw, ImageFilter
src=open('/home/user/hunt-plan-web/src/charts-home.mjs').read()
polys=[]
for name,d in re.findall(r"'([a-z-]+)': \{ at: \[[^\]]*\], d: '([^']*)'",src):
    if name=='alaska': continue
    for sub in re.findall(r'M([^Mz]*)',d):
        head,*rest=re.split(r'(?=[a-zA-Z])',sub)
        mode=None; n=[float(v) for v in re.findall(r'-?\d+\.?\d*',head)]; x,y=n[0],n[1]; pts=[(x,y)]
        for a,b in zip(n[2::2],n[3::2]): x,y=a,b; pts.append((x,y))
        for seg in rest:
            assert seg[0]=='l',seg
            n=[float(v) for v in re.findall(r'-?\d+\.?\d*',seg)]
            for a,b in zip(n[::2],n[1::2]): x+=a;y+=b; pts.append((x,y))
        polys.append(pts)
xs=[p[0] for q in polys for p in q]; ys=[p[1] for q in polys for p in q]
bb=(min(xs),min(ys),max(xs),max(ys)); SS=4;W=H=1024
def mask(scale):
    asp=(bb[2]-bb[0])/(bb[3]-bb[1]); h=(M.BOT-M.TOP)*scale; w=h*asp
    X0=512-w/2; Y0=M.TOP-8+(1-scale)*30
    f=lambda p:((X0+(p[0]-bb[0])/(bb[2]-bb[0])*w)*SS,(Y0+(p[1]-bb[1])/(bb[3]-bb[1])*h)*SS)
    m=Image.new('L',(W*SS,H*SS),0); d=ImageDraw.Draw(m)
    for q in polys:
        pts=[f(p) for p in q]; d.polygon(pts,fill=255); d.line(pts+[pts[0]],fill=255,width=10)
    # borders between states closed up
    return m.resize((W,H),Image.LANCZOS),(int(X0),int(Y0),int(X0+w),int(Y0+h))
s=1.05
while True:
    m,b=mask(s)
    if not ((np.array(m)>40)&M.antler_d).any() or s<.6: break
    s-=.02
print('scale',round(s,2),b)
# remove small islands left from the old state's outline (connected pieces under 400 px away from antlers, ring, arrow)
P=np.array(M.plate); fg=(np.abs(P[...,:3].astype(float)-M.BG).sum(2)>24); seen=np.zeros_like(fg); n=0
ys_,xs_=np.nonzero(fg[560:640,280:760]); 
for y0,x0 in zip(ys_+560,xs_+280):
    if seen[y0,x0]: continue
    st=[(y0,x0)]; comp=[]; seen[y0,x0]=True
    while st:
        y,x=st.pop(); comp.append((y,x))
        for dy in(-1,0,1):
            for dx in(-1,0,1):
                v,u=y+dy,x+dx
                if 0<=v<H and 0<=u<W and fg[v,u] and not seen[v,u]: seen[v,u]=True; st.append((v,u))
    if len(comp)<900:
        n+=1
        for y,x in comp: P[max(0,y-2):y+3,max(0,x-2):x+3,:3]=M.BG.astype(np.uint8)
print('specks removed',n); M.plate=Image.fromarray(P,'RGBA')
Q=np.array(M.antler); 
w,h=b[2]-b[0]+4,b[3]-b[1]+4
layer=Image.new('RGBA',(W,H),(0,0,0,0)); layer.paste(M.texture(w,h),(b[0]-2,b[1]-2))
sh=Image.new('RGBA',(W,H),(0,0,0,0)); sh.putalpha(m.filter(ImageFilter.GaussianBlur(7)).point(lambda v:int(v*.75)))
out=Image.alpha_composite(M.plate,sh); layer.putalpha(m); out=Image.alpha_composite(out,layer)
rim=Image.new('RGBA',(W,H),(196,156,84,0)); rim.putalpha(Image.fromarray(np.clip(np.array(m.filter(ImageFilter.FIND_EDGES)).astype(float)*.45,0,110).astype(np.uint8))); out=Image.alpha_composite(out,rim)
keep=M.antler&(np.abs(P[...,:3].astype(float)-M.BG).sum(2)>10)
ant=M.base.copy(); ant.putalpha(Image.fromarray((keep*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(.7))); out=Image.alpha_composite(out,ant)
rgb=out.convert('RGB'); rgb.save('west-1024.png')
# transparent mark: alpha from distance to background, state shape solid
a=np.array(rgb).astype(float); dist=np.abs(a-M.BG).sum(2)
alpha=np.clip((dist-14)/50,0,1); alpha=np.maximum(alpha,np.array(m)/255.)
un=np.where(alpha[...,None]>.02,(a-M.BG*(1-alpha[...,None]))/np.maximum(alpha[...,None],.02),0)
Image.fromarray(np.dstack([np.clip(un,0,255),alpha*255]).astype(np.uint8),'RGBA').crop((52,60,972,980)).save('mark.png')
