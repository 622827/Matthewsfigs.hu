# Rendeléskezelő és webshop: beállítás

Minden rendelés egy Google-táblázatban van. A táblázathoz tartozó program (Apps Script) fogadja a webshop rendeléseit, behúzza a BrickLinket, követi a Foxpost-csomagokat, és kiszolgálja az Admin oldalt (`befektetoknek.html`).

## 1. Táblázat és program (egyszer)

1. Az **eladó** Google-fiókjában hozz létre egy új táblázatot, például „MF rendelések” néven. A táblázatot ne oszd meg mással: vevői adat lesz benne.
2. **Bővítmények → Apps Script**. Hozz létre négy szkriptfájlt, és másold beléjük az `apps-script/` mappa tartalmát: `Code`, `Rendeleskezelo`, `BrickLink`, `Foxpost`.
3. **Projektbeállítások**: kapcsold be az „appsscript.json megjelenítése” beállítást, és másold be az `appsscript.json` tartalmát is.
4. **Projektbeállítások → Szkripttulajdonságok**: vedd fel az alábbiakat.
5. Válaszd ki felül a `beallitas` függvényt, és nyomd meg a **Futtatás** gombot. Engedélyezd a hozzáférést. A napló kiírja, mi van kész, és mi hiányzik. Bármikor újra futtatható.
6. **Telepítés → Új telepítés → Webalkalmazás**. Végrehajtás: **saját magamként**. Hozzáférés: **bárki**. Másold ki az `/exec` végű címet.
7. A `data/shop.json` fájlban az `"endpoint"` legyen ez a cím.

Ha később változik a kód: **Telepítések kezelése → Szerkesztés → Új verzió**. Így a cím ugyanaz marad.

### Szkripttulajdonságok

| Név | Mi ez? |
|---|---|
| `ELADO_NEV`, `ELADO_CIM`, `ELADO_NYILV`, `ELADO_ADOSZAM`, `ELADO_EMAIL`, `ELADO_TEL` | Az eladó hivatalos adatai. Ő szerződik a vevővel, az ő neve van a leveleken. |
| `LEBONYOLITO_NEV` | Aki a csomagokat feladja, és akié a Foxpost-fiók. Ha ugyanaz, írd be újra az eladó nevét. |
| `BANK_ACCOUNT`, `BANK_NAME` | Az eladó bankszámlája, ez kerül az átutalási útmutatóba. |
| `OWNER_EMAIL` | Ide jön az értesítés az új rendelésekről. |
| `GO_LIVE` | Az induló nap, például `2027-01-05`. Az ettől leadott BrickLink-rendelések jönnek be. |
| `BL_CONSUMER_KEY`, `BL_CONSUMER_SECRET`, `BL_TOKEN`, `BL_TOKEN_SECRET` | A négy BrickLink-kulcs, ugyanaz, mint a GitHubon. |
| `FOXPOST_USER`, `FOXPOST_PASS`, `FOXPOST_APIKEY` | A Foxpost API-hozzáférés. |
| `ADMIN_USER_1`, `ADMIN_USER_2` … | Aki beléphet. Az értéket az Admin oldal készíti el, lásd lent. |

Amíg az eladó, a lebonyolító vagy a bankszámla adata hiányzik, a vevőnek nem megy levél, és a pénztár nem fogad rendelést.

## 2. Belépés

1. Lépj be az Admin oldalon az admin jelszóval. Az első alkalommal a **Rendelések** fül kiír egy sort.
2. Ezt másold be az `ADMIN_USER_1` tulajdonságba, majd nyomd meg a **Kész, belépek** gombot.
3. A második ember kódját a **Beállítások → Új hozzáférés** résznél készítsétek el. A saját jelszavát ő írja be. Az ő sora az `ADMIN_USER_2`.

A jelszó nem megy el sehova, a sorban csak egy ellenőrző kód van. Ha valakit ki kell zárni, töröld a sorát: azonnal kiesik.

## 3. Próbaüzem, aztán élesítés

Induláskor próbaüzem van (`DRY_RUN` = `true`). A készletlevonás és a feladási levél ilyenkor csak naplózódik. **A csomagcímke és a webshop visszaigazolása próbaüzemben is valódi.**

1. Vegyél fel egy próbarendelést, és nézd meg a Naplót.
2. **Beállítások → Éles mód bekapcsolása**. Ami a próbaüzemben történt, az utólag nem hajtódik végre.
3. A webshop a `data/shop.json` szerint nyit: `"open": true`, vagy magától a `launch` napon, ha az `endpoint` ki van töltve. Előtte ellenőrizd a díjakat.

Az ÁSZF-ben, az adatkezelési tájékoztatóban és az impresszumban indulás előtt az eladó neve legyen. A `beallitas` ezt is ellenőrzi.

## 4. Korábbi BrickLink-rendelések

Maguktól nem jönnek be. Ha jogilag rendben van, add meg az `IMPORT_FROM` tulajdonságot (például `2022-01-01`). A megőrzési időnél (5 év) régebbi rendelés ekkor sem kerül be. A behúzás részletekben, magától halad.

## 5. Adatmegőrzés

- `RETENTION_YEARS` (5): ennyi évvel a lezárás után törlődnek a személyes adatok. Az összeg és a tételek megmaradnak.
- `TRACK_RETENTION_YEARS` (1): ennyi év után törlődik a csomagszám és a csomag útja.
- `RETENTION_AUTO`: `false` mellett a napi futás csak listát készít a **Törlésre vár** lapra, és az Admin oldal szól. `true` mellett magától töröl.
- A vevő adatainak kiadása és törlése a rendelés alján, az **Adatkezelés** résznél van.
- A **Hozzáférési napló** lap mutatja, ki, mikor nyitott meg, töltött le vagy módosított vevői adatot.
- A Gmailben maradt leveleket ez nem törli, azokat kézzel kell.

## Jó tudni

- A táblázatban kézzel is javíthatsz, és saját oszlopot is felvehetsz. A fejléceket és a „(gépi)” oszlopokat ne írd át.
- Webshop előnézete a saját böngésződben: `szettek.html?shop=preview`, kikapcsolás: `?shop=off`.
- Hátravan: a Stripe bekötése a kártyás fizetéshez.
