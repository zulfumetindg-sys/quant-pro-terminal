#!/usr/bin/env python3
"""Build hourly bid/ask OHLC bars from the independently validated raw tick mirror."""
import csv, gzip, glob, os, sys
from datetime import datetime, timezone

ROOT="data/tick-mirror"
OUT="data/tick-mirror/xauusd_bid_ask_h1_2024_2025.csv"
OUT_H4="data/tick-mirror/xauusd_bid_ask_h4_2024_2025.csv"
OUT_BID="data/tick-mirror/xauusd_bid_h1_2024_2025.csv"
OUT_ASK="data/tick-mirror/xauusd_ask_h1_2024_2025.csv"
def parse_ts(value):
    value=value.strip()
    if value.isdigit():
        n=int(value)
        if n>10**14: n=n/1000
        elif n>10**11: n=n/1000
        return datetime.fromtimestamp(n,timezone.utc)
    return datetime.fromisoformat(value.replace("Z","+00:00")).astimezone(timezone.utc)

bars={}
files=sorted(glob.glob(os.path.join(ROOT,"20*","*.csv.gz")))
if not files: raise SystemExit("NO_TICK_FILES")
for fi,path in enumerate(files,1):
    with gzip.open(path,"rt",encoding="utf-8",newline="") as f:
        reader=csv.DictReader(f)
        required={"timestamp","ask","bid"}
        if not required.issubset(reader.fieldnames or []): raise ValueError(f"BAD_HEADER:{path}")
        for row in reader:
            dt=parse_ts(row["timestamp"])
            hour=int(dt.timestamp()//3600)
            bid=float(row["bid"]); ask=float(row["ask"])
            if ask<bid: raise ValueError(f"CROSSED_MARKET:{path}:{row['timestamp']}")
            b=bars.get(hour)
            if b is None:
                bars[hour]=[bid,bid,bid,bid,ask,ask,ask,ask,1]
            else:
                b[1]=max(b[1],bid); b[2]=min(b[2],bid); b[3]=bid
                b[5]=max(b[5],ask); b[6]=min(b[6],ask); b[7]=ask; b[8]+=1
    print(f"Aggregated {fi}/{len(files)}: {os.path.basename(path)}",flush=True)
os.makedirs(os.path.dirname(OUT),exist_ok=True)
with open(OUT,"w",newline="",encoding="utf-8") as f:
    w=csv.writer(f);w.writerow(["time","bid_open","bid_high","bid_low","bid_close","ask_open","ask_high","ask_low","ask_close","ticks"])
    for hour,b in sorted(bars.items()):
        w.writerow([datetime.fromtimestamp(hour*3600,timezone.utc).isoformat().replace("+00:00","Z"),*b])
print(f"H1_BID_ASK_BARS={len(bars)}")
print(f"OUTPUT={OUT}")

# Emit standard OHLC CSVs consumed by the paired-side execution backtester.
for filename, offset in ((OUT_BID, 0), (OUT_ASK, 4)):
    with open(filename, "w", newline="", encoding="utf-8") as f:
        w=csv.writer(f); w.writerow(["timestamp","open","high","low","close","volume"])
        for hour,b in sorted(bars.items()):
            q=b[offset:offset+4]
            w.writerow([datetime.fromtimestamp(hour*3600,timezone.utc).isoformat().replace("+00:00","Z"),*q,b[8]])
    print(f"OUTPUT={filename}")

# Aggregate only complete UTC-aligned groups of four H1 bars; never fill missing hours.
h4={}
for hour,b in sorted(bars.items()):
    group=hour//4
    slot=hour%4
    entry=h4.setdefault(group,{"slots":{},"ticks":0})
    entry["slots"][slot]=b
    entry["ticks"]+=b[8]
complete=[]
for group,entry in sorted(h4.items()):
    slots=entry["slots"]
    if len(slots)!=4 or sorted(slots)!=[0,1,2,3]:
        continue
    seq=[slots[x] for x in range(4)]
    bid=[seq[0][0],max(x[1] for x in seq),min(x[2] for x in seq),seq[-1][3]]
    ask=[seq[0][4],max(x[5] for x in seq),min(x[6] for x in seq),seq[-1][7]]
    complete.append((group,bid,ask,entry["ticks"]))
with open(OUT_H4,"w",newline="",encoding="utf-8") as f:
    w=csv.writer(f);w.writerow(["time","bid_open","bid_high","bid_low","bid_close","ask_open","ask_high","ask_low","ask_close","ticks"])
    for group,bid,ask,ticks in complete:
        w.writerow([datetime.fromtimestamp(group*4*3600,timezone.utc).isoformat().replace("+00:00","Z"),*bid,*ask,ticks])
print(f"H4_COMPLETE_BID_ASK_BARS={len(complete)}")
print(f"OUTPUT_H4={OUT_H4}")
