"""Az MNB napi euró-középárfolyama a data/arfolyam.json fájlba (tájékoztató euróárakhoz; fizetni forintban kell).

Az MNB nyilvános webszolgáltatása (arfolyamok.asmx, GetCurrentExchangeRates) kulcs nélkül hívható. Ha a válasz hibás vagy gyanús,
a fájl változatlan marad, és a weboldal a 6 napnál régebbi árfolyamot magától elrejti.
"""
import datetime, html, json, os, re, sys, urllib.request

URL = os.environ.get("MNB_URL") or "http://www.mnb.hu/arfolyamok.asmx"   # a szolgáltatás leírt címe http; más cím az MNB_URL változóval adható meg
BODY = ('<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:web="http://www.mnb.hu/webservices/">'
        "<soapenv:Body><web:GetCurrentExchangeRates/></soapenv:Body></soapenv:Envelope>")


def parse(xml: str) -> dict:
    """{ date, eur } a SOAP-válaszból; ValueError, ha bármi nem stimmel."""
    x = html.unescape(xml)
    day = re.search(r'<Day date="(\d{4}-\d\d-\d\d)"', x)
    eur = re.search(r'<Rate unit="1" curr="EUR">(\d{2,4})(?:,(\d{1,4}))?</Rate>', x)
    if not day or not eur:
        raise ValueError("nincs euró-árfolyam a válaszban")
    datetime.date.fromisoformat(day[1])
    v = float(f"{eur[1]}.{eur[2] or 0}")
    if not 200 < v < 1000:
        raise ValueError(f"gyanús árfolyam: {v}")
    return {"date": day[1], "eur": v}


def main(path="data/arfolyam.json"):
    req = urllib.request.Request(URL, BODY.encode(), {"Content-Type": "text/xml; charset=utf-8", "SOAPAction": '"http://www.mnb.hu/webservices/MNBArfolyamServiceSoap/GetCurrentExchangeRates"'})
    with urllib.request.urlopen(req, timeout=30) as r:
        rate = parse(r.read(200_000).decode("utf-8"))
    with open(path, "w", encoding="utf-8") as f:
        json.dump(rate, f)
        f.write("\n")
    print(rate["date"], rate["eur"])


if __name__ == "__main__":
    main(*sys.argv[1:])
