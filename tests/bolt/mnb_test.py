"""Az MNB-válasz értelmezése kitalált SOAP-mintákkal; hálózatot nem használ."""
import os, sys
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "../../scripts"))
import mnb_rate as m

def xml(day="2027-01-05", rate='<Rate unit="1" curr="EUR">400,12</Rate>'):
    return f'<s:Envelope><r>&lt;MNBCurrentExchangeRates&gt;&lt;Day date="{day}"&gt;{rate.replace("<", "&lt;").replace(">", "&gt;")}&lt;/Day&gt;</r></s:Envelope>'

assert m.parse(xml()) == {"date": "2027-01-05", "eur": 400.12}
for bad in ["", xml(day="x"), xml(rate=""), xml(rate='<Rate unit="1" curr="EUR">4,12</Rate>'), xml(rate='<Rate unit="1" curr="EUR">99,12</Rate>'), xml(rate='<Rate unit="1" curr="USD">400,12</Rate>'), xml(day="2027-13-40")]:
    try:
        m.parse(bad)
    except ValueError:
        continue
    raise SystemExit("elfogadta: " + bad)
print("MNB-értelmezés rendben")
