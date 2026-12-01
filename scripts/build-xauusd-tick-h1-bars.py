#!/usr/bin/env python3
"""Build hourly bid/ask OHLC bars from the independently validated raw tick mirror."""
import csv, gzip, glob, os, sys
from datetime import datetime, timezone

ROOT="data/tick-mirror"
OUT="data/tick-mirror/xauusd_bid_ask_h1_2024_2025.csv"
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
