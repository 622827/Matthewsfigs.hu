#!/usr/bin/env python3
"""Lower/raise the quantity of many BrickLink lots in one run.

    python scripts/bl_qty_many.py "573695897:16:0 538926434:2:1"

Each entry is <lot id>:<quantity we expect now>:<new quantity>. A lot is only touched when its
quantity on BrickLink is still the expected one, so running the same list twice, or a sale that
came in meanwhile, can never deduct twice. A lot that goes to 0 is moved to the hidden stockroom and kept
(is_retain) with its price and description instead of being deleted. The result is written to data/bl_qty_last.json.
"""
import json, re, sys, time, urllib.error
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from sync_bricklink import API, oauth_get   # noqa: E402
from bl_price import oauth_put              # noqa: E402

OUT = Path(__file__).resolve().parent.parent / "data" / "bl_qty_last.json"


def parse(text):
    rows, seen = [], set()
    for part in text.split():
        m = re.fullmatch(r"(\d{6,12}):(\d{1,5}):(\d{1,5})", part)
        if not m or m.group(1) in seen:
            sys.exit("Hibás vagy kétszer szereplő tétel a listában.")
        seen.add(m.group(1))
        rows.append((m.group(1), int(m.group(2)), int(m.group(3))))
    if not rows or len(rows) > 200:
        sys.exit("Üres vagy túl hosszú lista.")
    return rows


def change(lot, expect, target, get=oauth_get, put=oauth_put):
    res = {"lot": lot, "target": target}
    try:
        cur = get(f"{API}/inventories/{lot}")
        now = int(cur.get("quantity", 0))
        res.update(no=(cur.get("item") or {}).get("no"), before=now)
        if now == target:
            return {**res, "ok": True, "after": now, "note": "már rendben volt"}
        if now != expect:
            return {**res, "ok": False, "error": f"közben változott: {expect} helyett {now} db"}
        body = {"quantity": f"{target - now:+d}"}
        if target == 0:
            body.update(is_retain=True, is_stock_room=True, stock_room_id="A")   # 0 db csak a (rejtett) stockroomban lehet
        put(f"{API}/inventories/{lot}", body)
        after = int(get(f"{API}/inventories/{lot}").get("quantity", -1))
        return {**res, "ok": after == target, "after": after}
    except SystemExit as e:
        return {**res, "ok": False, "error": str(e)[:300]}
    except urllib.error.HTTPError as e:
        return {**res, "ok": False, "error": f"HTTP {e.code}: {e.read()[:200].decode('utf-8', 'replace')}"}
    except Exception as e:
        return {**res, "ok": False, "error": repr(e)[:200]}


def main():
    out = []
    for row in parse(sys.argv[1]):
        out.append(change(*row))
        print(out[-1])
        time.sleep(0.4)
    bad = [r for r in out if not r["ok"]]
    OUT.write_text(json.dumps({"at": time.strftime("%Y-%m-%d %H:%M:%S"), "ok": not bad, "lots": out}, ensure_ascii=False) + "\n")
    print(f"{len(out) - len(bad)} rendben, {len(bad)} hiba")
    if bad:
        sys.exit(1)


if __name__ == "__main__":
    main()
