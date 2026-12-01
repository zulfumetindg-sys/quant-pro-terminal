#!/usr/bin/env python3
"""Download and independently validate the published 2024/2025 XAUUSD tick mirrors."""
import gzip, json, os, sys, urllib.request

YEARS=("2024","2025")
BASE="https://raw.githubusercontent.com/Touhid-HZ/xauusd-tick-data-{year}/main/"
OUT="data/tick-mirror"
os.makedirs(OUT,exist_ok=True)
summary={"report":"XAUUSD_TICK_MIRROR_INDEPENDENT_VALIDATION","years":{},"source":"Touhid-HZ public GitHub mirrors; underlying quote feed stated as Dukascopy; not XM"}
for year in YEARS:
    base=BASE.format(year=year)
    req=urllib.request.Request(base+"DATA_STATUS.json",headers={"User-Agent":"QUANT-PRO-research/1.0"})
    with urllib.request.urlopen(req,timeout=60) as r: status=json.load(r)
    files=status["years"][year]["files"]
    year_dir=os.path.join(OUT,year);os.makedirs(year_dir,exist_ok=True)
    total=0;bad=[];downloaded=0
    for meta in files:
        name=meta["file"];dest=os.path.join(year_dir,name)
        if not os.path.exists(dest) or os.path.getsize(dest)!=meta["compressed_bytes"]:
            url=base+"data/tick/"+name
            req=urllib.request.Request(url,headers={"User-Agent":"QUANT-PRO-research/1.0"})
            tmp=dest+".part"
            with urllib.request.urlopen(req,timeout=120) as r,open(tmp,"wb") as f:
                while True:
                    chunk=r.read(1024*1024)
                    if not chunk:break
                    f.write(chunk)
            os.replace(tmp,dest)
        downloaded+=os.path.getsize(dest)
        rows=0;prev="";issues=[]
        with gzip.open(dest,"rt",encoding="utf-8",newline="") as f:
            header=f.readline().strip()
            if header!="timestamp,ask,bid,ask_volume,bid_volume":issues.append("bad_header")
            for line in f:
                parts=line.rstrip("\n").split(",")
                if len(parts)!=5:
                    issues.append("bad_columns");continue
                ts,ask,bid,av,bv=parts
                try:a=float(ask);b=float(bid);v1=float(av);v2=float(bv)
                except ValueError:issues.append("non_numeric");continue
                if ts<prev:issues.append("timestamp_decreased")
                prev=ts
                if a<b:issues.append("ask_below_bid")
                if not(1000<=a<=10000 and 1000<=b<=10000):issues.append("price_out_of_range")
                if v1<0 or v2<0:issues.append("negative_volume")
                rows+=1
                if issues:break
        if rows!=meta["rows"]:issues.append("row_count_mismatch")
        total+=rows
        if issues:bad.append({"file":name,"rows":rows,"expected":meta["rows"],"issues":sorted(set(issues))})
        print(f"{year} {name}: {rows:,} rows {'FAIL' if issues else 'OK'}",flush=True)
    expected=status["years"][year]["totals"]["ticks"]
    summary["years"][year]={"files":len(files),"ticks_checked":total,"expected_ticks":expected,"compressed_bytes_downloaded":downloaded,"failures":bad}
    if total!=expected:bad.append({"issue":"year_total_mismatch","actual":total,"expected":expected})
summary["decision"]="SOURCE_FILES_VALIDATED_FOR_TICK_RESEARCH" if all(not x["failures"] and x["ticks_checked"]==x["expected_ticks"] for x in summary["years"].values()) else "SOURCE_VALIDATION_FAILED"
os.makedirs("reports",exist_ok=True)
with open("reports/xauusd-tick-mirror-validation.json","w") as f:json.dump(summary,f,indent=2);f.write("\n")
print(json.dumps(summary,indent=2))
sys.exit(0 if summary["decision"]=="SOURCE_FILES_VALIDATED_FOR_TICK_RESEARCH" else 1)
