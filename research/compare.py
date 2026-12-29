import gzip,json,glob,collections,bisect,datetime,os,urllib.request
os.makedirs("research/data",exist_ok=True)
for y in range(2009,2026):
 p=f"research/data/{y}.json.gz"
 if not os.path.exists(p):
  urllib.request.urlretrieve(f"https://evtradelabs.com/api/simulator/data/XAUUSD/H1/{y}.json.gz",p)
B=[]
for f in sorted(glob.glob("research/data/*.gz")):
 for x in json.load(gzip.open(f,"rt")):
  b=[x[k] for k in ("o","h","l","c")];a=[x[k] for k in ("ao","ah","al","ac")]
  B.append(dict(t=x["ts"],o=(b[0]+a[0])/2,h=(b[1]+a[1])/2,l=(b[2]+a[2])/2,c=(b[3]+a[3])/2,bo=b[0],bh=b[1],bl=b[2],bc=b[3],ao=a[0],ah=a[1],al=a[2],ac=a[3]))
B=sorted({x["t"]:x for x in B}.values(),key=lambda x:x["t"]);n=len(B)
def ema(v,p):
 z=[None]*len(v)
 if len(v)<p:return z
 q=sum(v[:p])/p;z[p-1]=q;k=2/(p+1)
 for i in range(p,len(v)):q=v[i]*k+q*(1-k);z[i]=q
 return z
c=[x["c"] for x in B];e20=ema(c,20);e50=ema(c,50);e12=ema(c,12);e26=ema(c,26)
m=[None if e12[i] is None or e26[i] is None else e12[i]-e26[i] for i in range(n)]
sig=ema([0 if x is None else x for x in m],9);hist=[None if m[i] is None or sig[i] is None else m[i]-sig[i] for i in range(n)]
tr=[0]+[max(B[i]["h"]-B[i]["l"],abs(B[i]["h"]-c[i-1]),abs(B[i]["l"]-c[i-1])) for i in range(1,n)]
atr=[None]*n
for i in range(14,n):atr[i]=sum(tr[i-13:i+1])/14
g=collections.defaultdict(list)
for x in B:g[x["t"]//14400*14400].append(x)
H=[]
for t,v in sorted(g.items()):
 v=sorted(v,key=lambda x:x["t"])
 if len(v)==4 and all(v[j]["t"]==t+j*3600 for j in range(4)):H.append((t,t+14400,max(x["h"] for x in v),min(x["l"] for x in v),v[-1]["c"]))
hc=[x[4] for x in H];h8=ema(hc,8);h20=ema(hc,20);ends=[x[1] for x in H]
def ht(t):
 j=bisect.bisect_right(ends,t)-1
 return 0 if j<0 or h8[j] is None or h20[j] is None else (1 if h8[j]>h20[j] else -1)
def met(v):
 w=[x for x in v if x>0];l=[x for x in v if x<0];eq=pk=dd=0
 for x in v:eq+=x;pk=max(pk,eq);dd=max(dd,pk-eq)
 return (len(v),round(100*len(w)/len(v),1) if v else 0,round(sum(w)/-sum(l),3) if l else None,round(sum(v),1),round(dd,1))
def run(model,slip):
 out=[];i=100
 while i<n-2:
  a=atr[i]
  if not a or hist[i] is None:i+=1;continue
  t=ht(B[i]["t"]+3600);s=0;d=1.5*a;r=2
  if model in ("old","inverse"):
   raw=1 if e20[i]>e50[i] and t==1 and hist[i]>0 else -1 if e20[i]<e50[i] and t==-1 and hist[i]<0 else 0
   s=raw if model=="old" else -raw
  elif model=="pullback":
   if e20[i] and e20[i-1] and e50[i]:
    if t==1 and e20[i]>e50[i] and c[i-1]<=e20[i-1]<c[i] and hist[i]>0:s=1
    elif t==-1 and e20[i]<e50[i] and c[i-1]>=e20[i-1]>c[i] and hist[i]<0:s=-1
  elif model=="meanrev":
   if e50[i] and c[i]>e50[i]+2*a and c[i]<B[i]["o"] and t!=-1:s=-1;d=1.2*a;r=1.5
   elif e50[i] and c[i]<e50[i]-2*a and c[i]>B[i]["o"] and t!=1:s=1;d=1.2*a;r=1.5
  else:
   lo=min(x["l"] for x in B[i-20:i]);hi=max(x["h"] for x in B[i-20:i])
   if B[i]["l"]<lo and c[i]>lo and t==1:s=1
   elif B[i]["h"]>hi and c[i]<hi and t==-1:s=-1
   if s:d=(c[i]-(B[i]["l"]-.1*a)) if s==1 else (B[i]["h"]+.1*a-c[i]);r=1.5
  if not s or d<=0 or d>4*a:i+=1;continue
  x=B[i+1];entry=(x["ao"] if s==1 else x["bo"])+(slip if s==1 else -slip);sl=entry-s*d;tp=entry+s*d*r;res=None;ex=i+1
  for j in range(i+1,min(i+49,n)):
   z=B[j];hs=z["bl"]<=sl if s==1 else z["ah"]>=sl;htp=z["bh"]>=tp if s==1 else z["al"]<=tp
   if hs:res=s*((sl-slip if s==1 else sl+slip)-entry)/d;ex=j;break
   if htp:res=s*((tp-slip if s==1 else tp+slip)-entry)/d;ex=j;break
  if res is None:
   z=B[min(i+48,n-1)];res=s*((z["bc"]-slip if s==1 else z["ac"]+slip)-entry)/d;ex=min(i+48,n-1)
  out.append((B[i]["t"],s,res));i=ex+1
 return out
for model in ("old","inverse","reversal","pullback","meanrev"):
 for slip in (.1,.2):
  q=run(model,slip);print(model,"slip",slip,"ALL",met([x[2] for x in q]))
  if slip==.1:
   for label,lo,hi in (("train",2010,2019),("validation",2019,2023),("holdout",2023,2026)):
    z=[x[2] for x in q if lo<=datetime.datetime.fromtimestamp(x[0],datetime.timezone.utc).year<hi];print(label,met(z))
print("H1",n,"H4",len(H))
