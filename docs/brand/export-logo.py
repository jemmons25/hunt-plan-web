from PIL import Image,ImageDraw,ImageFont
R=Image.LANCZOS; P='/home/user/hunt-plan-web/public/'
full=Image.open('west-1024.png'); m=Image.open('mark.png')
full.resize((512,512),R).save(P+'icon-512.png'); full.resize((192,192),R).save(P+'icon-192.png'); full.resize((180,180),R).save(P+'apple-touch-icon.png')
m.resize((120,120),R).save(P+'logo-120.webp',quality=88); m.resize((480,480),R).save(P+'logo-480.webp',quality=86)
t=full.crop((40,60,984,1004)); t.resize((48,48),R).save(P+'favicon-48.png')
og=Image.new('RGB',(1200,630),(8,28,5)); k=m.resize((500,500),R); og.paste(k,(60,65),k); d=ImageDraw.Draw(og)
import glob,subprocess
b=subprocess.run(['fc-match','-f','%{file}','serif:bold'],capture_output=True,text=True).stdout
d.text((600,220),'HuntPlan',font=ImageFont.truetype(b,96),fill=(246,240,228))
d.text((603,345),'Draw Smarter. Scout Harder.',font=ImageFont.truetype(b,32),fill=(226,178,92)); d.text((603,390),'Hunt More.',font=ImageFont.truetype(b,32),fill=(226,178,92))
og.save(P+'og-image.png')
