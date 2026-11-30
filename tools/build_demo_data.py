#!/usr/bin/env python3
"""Write assets/data/demo.json: the Demo account, for the public demo.

The no-sign-in preview (dashboard.html?preview=1) and the home-page card read this file:
the fund's real NAV and benchmark, its holdings, and the Demo account's subscriptions and
redemptions (profiles.is_demo, set by AlgoTrading's publish_track_record.py). Those amounts
become public: that is the point of the Demo account. No other client's data is read.

    SUPABASE_PROJECT_ID=... SUPABASE_DB_PASSWORD=... python3 tools/build_demo_data.py
    SUPABASE_DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres python3 tools/build_demo_data.py

.github/workflows/demo-data.yml runs it every weekday evening, after AlgoTrading's Market
data workflow has published the NAV, and commits the file. Needs psycopg2.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import sys
from pathlib import Path

import psycopg2

SITE = Path(__file__).resolve().parent.parent
OUT = SITE / "assets" / "data" / "demo.json"
POOLER_HOST = "aws-1-eu-west-2.pooler.supabase.com"   # same as .github/workflows/supabase.yml


def connect():
    url = os.environ.get("SUPABASE_DB_URL")
    if url:
        return psycopg2.connect(url, connect_timeout=15)
    project, password = os.environ.get("SUPABASE_PROJECT_ID"), os.environ.get("SUPABASE_DB_PASSWORD")
    if not (project and password):
        sys.exit("error: set SUPABASE_PROJECT_ID and SUPABASE_DB_PASSWORD (or SUPABASE_DB_URL)")
    return psycopg2.connect(host=os.environ.get("SUPABASE_POOLER_HOST", POOLER_HOST), port=5432, dbname="postgres",
                            user=f"postgres.{project}", password=password, sslmode="require", connect_timeout=15)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("-o", "--out", default=str(OUT))
    args = ap.parse_args()

    with connect() as conn, conn.cursor() as cur:
        cur.execute("select date::text, nav::float, benchmark::float from public.fund_nav order by date")
        nav = [{"date": d, "nav": n, "benchmark": b} for d, n, b in cur.fetchall()]
        cur.execute("""select a.symbol, a.name, a.region, a.asset_class, h.weight::float
                       from public.fund_holdings h join public.assets a on a.id = h.asset_id
                       order by h.weight desc, a.symbol""")
        holdings = [{"ticker": s, "name": n, "region": r, "asset_class": c, "weight": w}
                    for s, n, r, c, w in cur.fetchall()]
        cur.execute("""select t.trade_date::text, t.type, t.amount::float, t.units::float
                       from public.client_transactions t join public.profiles p on p.id = t.user_id
                       where p.is_demo order by t.trade_date, t.id""")
        transactions = [{"trade_date": d, "type": k, "amount": a, "units": u} for d, k, a, u in cur.fetchall()]
    if not nav:
        sys.exit("error: fund_nav is empty; nothing written")

    if not transactions:
        print("warning: no Demo account (profiles.is_demo); the preview will use illustrative subscriptions")
    data = {"source": "Supabase: fund_nav, fund_holdings, the Demo account's client_transactions",
            "nav": nav, "holdings": holdings, "transactions": transactions}
    out = Path(args.out)
    old = json.loads(out.read_text()) if out.exists() else {}
    if {k: old.get(k) for k in data} == data:
        print(f"{out.relative_to(SITE) if out.is_relative_to(SITE) else out}: unchanged")
        return 0
    data["generated"] = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    out.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n")
    print(f"wrote {out}: {len(nav)} NAV days ({nav[0]['date']} .. {nav[-1]['date']}), {len(holdings)} holdings, "
          f"{len(transactions)} Demo account transactions")
    return 0


if __name__ == "__main__":
    sys.exit(main())
