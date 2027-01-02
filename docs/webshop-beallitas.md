# Rendeléskezelő és webshop: beállítás

Minden rendelés egy Google-táblázatban van. A táblázathoz tartozó program (Apps Script) fogadja a webshop rendeléseit, kezeli a fizetést, behúzza a BrickLinket, követi a Foxpost-csomagokat, és kiszolgálja az Admin oldalt (`befektetoknek.html`).

**Ki kicsoda?** Az eladó, a számlakiállító, a készlet tulajdonosa és az adatkezelő Csikós Máté egyéni vállalkozó, a webshopban és a BrickLinken is. A The Financial Company Kft. a lebonyolító: csomagol, felad, kezeli a domaint és a Foxpost-fiókot. Ő adatfeldolgozó.

Kulcsot, bankszámlaszámot és vevői adatot soha ne írd fájlba vagy csevegésbe: ez a tárhely nyilvános. Ezek helye csak a szkripttulajdonságok között van.

## 1. Táblázat és program (egyszer)

1. Az eladó Google-fiókjában hozz létre egy új táblázatot, például „MF rendelések” néven. Ne oszd meg: vevői adat lesz benne.
2. **Bővítmények → Apps Script**. Hozz létre nyolc szkriptfájlt, és másold beléjük az `apps-script/` mappa tartalmát: `Code`, `Rendeleskezelo`, `Fizetes`, `Levelek`, `Fiok`, `Elallas`, `BrickLink`, `Foxpost`.
3. **Projektbeállítások**: kapcsold be az „appsscript.json megjelenítése” beállítást, és másold be az `appsscript.json` tartalmát is.
4. **Projektbeállítások → Szkripttulajdonságok**: vedd fel az alábbiakat.
5. Válaszd ki a `beallitas` függvényt, és nyomd meg a **Futtatás** gombot. Engedélyezd a hozzáférést. A napló kiírja, mi van kész, és mi hiányzik. Bármikor újra futtatható.
6. **Telepítés → Új telepítés → Webalkalmazás**. Végrehajtás: **saját magamként**. Hozzáférés: **bárki**. Másold ki az `/exec` végű címet.
7. A `data/shop.json` fájlban az `"endpoint"` legyen ez a cím.

Ha később változik a kód: **Telepítések kezelése → Szerkesztés → Új verzió**. Így a cím ugyanaz marad.

### Szkripttulajdonságok

| Név | Mi ez? | Kell a nyitáshoz? |
|---|---|---|
| `VISSZA_CIM` | A postai visszaküldés teljes címe emelettel és ajtóval. Csak az elállást igazoló levélben látszik, a nyilvános oldalon nem. | igen |
| `ELADO_NEV`, `ELADO_CIM`, `ELADO_NYILV`, `ELADO_ADOSZAM`, `ELADO_EMAIL`, `ELADO_TEL` | Az eladó hivatalos adatai, ugyanúgy, ahogy az impresszumban vannak. | igen |
| `LEBONYOLITO_NEV` | The Financial Company Kft. | igen |
| `BL_CONSUMER_KEY`, `BL_CONSUMER_SECRET`, `BL_TOKEN`, `BL_TOKEN_SECRET` | A négy BrickLink-kulcs. Ezekkel foglaljuk le a készletet. | igen |
| `BANK_ACCOUNT`, `BANK_NAME` | Az eladó bankszámlája. Csak levélben jut el a vevőhöz. | átutaláshoz és utánvéthez |
| `STRIPE_KEY` | Korlátozott Stripe-kulcs, `rk_live_` kezdettel. | bankkártyához |
| `OWNER_EMAIL` | Ide jönnek az értesítések és a riasztások, például `rendeles@matthewsfigs.hu`. | ajánlott |
| `MAIL_FROM` | Csak akkor kell, ha a vevői levelek nem a `rendeles@matthewsfigs.hu` címről mennek. Lásd a 3. pontot. | nem |
| `MAIL_NAPI` | Ennyi levelet küldhet a program egy nap (alapból 90). Az utolsó 30%-ot a rendelések leveleinek tartja fenn. | nem |
| `GO_LIVE` | Az induló nap, például `2027-01-05`. Az ettől leadott BrickLink-rendelések jönnek be, és ezekhez kér számlát a rendszer. | ajánlott |
| `FOXPOST_USER`, `FOXPOST_PASS`, `FOXPOST_APIKEY` | A Foxpost API-hozzáférés. | címkéhez |
| `PROBA_KOD` | Legalább 16 jelű, kitalált kód a próbarendeléshez. Indulás után töröld. | nem |
| `ADMIN_USER_1` … | Jelszavas belépés, lásd lent. | nem |
| `ADMIN_GOOGLE` | Csak akkor kell, ha nem a tulajdonos megszokott Google-címe lép be. A `nem` érték kikapcsolja a Google-belépést. | nem |

## 2. Belépés

- **Google-fiókkal**: a tulajdonosnak nincs teendője. A program a Google-lel ellenőrizteti, hogy tényleg ő lépett be.
- **Jelszóval**: lépj be az Admin oldalon. A **Rendelések** fül kiír egy sort, ezt másold az `ADMIN_USER_1` tulajdonságba.
- **Más embernek**: **Beállítások → Új hozzáférés**. A jelszavát ő írja be, az ő sora az `ADMIN_USER_2`.

A jelszó nem megy el sehova. Ha valakit ki kell zárni, töröld a sorát: azonnal kiesik.

## 3. Levelek

1. Annak a Google-fióknak a Gmailjében, amelyikben a program fut: **Beállítások → Fiókok → Küldés mint**. Vedd fel és erősítsd meg a `rendeles@matthewsfigs.hu` címet.
2. Amíg a cím nincs megerősítve, a levelek a fiók saját címéről mennek, és az indulási ellenőrzés szól.
3. Nézd meg, hogy egy próbalevél nem a levélszemétbe érkezik-e. Ehhez a domainnél az SPF- és a DKIM-beállításnak rendben kell lennie.

Ezek mennek ki maguktól, magyarul vagy angolul:

| Mikor? | Levél |
|---|---|
| Megrendeléskor | Visszaigazolás, utalásnál a számlaszámmal és a határidővel |
| Fizetés vagy elfogadás után | Megérkezett a fizetés, elfogadtuk a rendelést |
| Feladáskor | Úton van a csomag, követési linkkel |
| Automatába érkezéskor, személyes átvételnél az Admin gombjára | Átvehető |
| Átvétel után | Értékeléskérés, csak ha a `data/shop.json` fájlban van `review_url` |
| Lejárt kártyás fizetésnél | Egyetlen levél 24 órán belül, kedvezmény nélkül, linkkel a kosárhoz |
| Ha egy várt termék megérkezik | Egyszeri értesítés az előrendelőknek és a feliratkozóknak |

A Foxpost programja nem adja át a nyitókódot, ezért a levél azt írja, hogy a kódot a Foxpost küldi.

## 4. Stripe

1. A Stripe-fiók az eladóé legyen (egyéni vállalkozó), és a kifizetés az ő bankszámlájára menjen.
2. **Settings → Payment methods**: a kártya, az Apple Pay és a Google Pay legyen bekapcsolva.
3. **Developers → API keys → Create secret key → egyéni jogosultságok**. Csak ezek kellenek, minden más **None**:
   - **Checkout Sessions: Write**
   - **PaymentIntents: Read**
   - **Charges: Read**
   - **Events: Read** (csak ha webhook is lesz)
4. A kulcsot a `STRIPE_KEY` tulajdonságba másold. A teljes jogú `sk_live_` kulcsot a program nem fogadja el.
5. **Webhook (nem kötelező)**. Nélküle is minden fizetés beérkezik: amikor a vevő visszaér az oldalra, és tízpercenként az időzítővel. Ha szeretnéd: **Developers → Webhooks**, a cím az `/exec` végű webcím, az események: `checkout.session.completed`, `checkout.session.expired`, `charge.refunded`, `charge.dispute.created`. Ha a Stripe sikertelen kézbesítést jelez, töröld a webhookot.

A program visszatérítést soha nem indít. Visszatéríteni a Stripe oldalán lehet, az Admin csak mutatja.

## 5. Szállítás és árak (`data/shop.json`)

- `fee`: a díj Magyarországra, forintban. **Ahol `null`, az a mód itthon nem választható.** Az ár nélküli módokat az indulási ellenőrzés felsorolja.
- `letter`: mi mehet postai levélként. Most csak minifigura (`MINIFIG`), legfeljebb 6 darab. A levél a postaládához legfeljebb 324 × 229 × 24 mm és 2 kg lehet, ezért a vastagságra figyelj.
- `free_shipping_from`: ekkora részösszegtől ingyenes a szállítás. `null` = kikapcsolva.
- `countries` (a módon belül): a díj országonként, forintban, például `"countries": {"SK": 3490, "AT": 3990}`. Csak az az ország jelenik meg a pénztárban, amelyiknek van ára. Ha van `countries_eur` is, akkor az euróárat ott írd át: a forintdíjat a hétköznapi árfolyamfrissítés (`mnb-rate.yml`) számolja belőle. Külföldre most csak Packeta megy. Ajánlott levélben külföldre árut a Posta nem enged, utánvét és ingyenes szállítás pedig csak itthon van.
- `cod_fee`: az utánvét díja. `card_minutes`: ennyi percig tartjuk a darabokat kártyás fizetésnél.
- `transfer_workdays`: ennyi munkanap van utalni (3). A magyar ünnepnapokat a program tudja. Az áthelyezett napokat a `workdays` részbe írd: `off` a pihenőnap, `on` a ledolgozott szombat, például `"off": ["2027-12-24"]`. **Minden évben nézd meg a rendeletet.**
- `hold`: a kosárba tett darab ennyi percig (20) van félretéve. `max_pcs`: egy látogató legfeljebb ennyi darabot foglalhat.
- `pickup_address`: a személyes átvétel nyilvános címe. Ha változik, itt írd át, és az ÁSZF-ben, az adatkezelésben és az impresszumban is.
- `review_url`: a Google-értékelés linkje. Üresen nem megy ki ilyen levél.

**Euróár:** a *Euró-árfolyam (MNB)* GitHub-folyamat munkanaponként frissíti a `data/arfolyam.json` fájlt. Az első alkalommal indítsd el kézzel: **Actions → Euró-árfolyam (MNB) → Run workflow**. Ha az árfolyam 6,5 napnál régebbi vagy hiányzik, az euróár eltűnik, a bolt forintban megy tovább. Fizetni mindig forintban kell.

Feladáskor a postai levélhez az Admin a másolható címet adja. Ajánlott levélnél a szám a **Feladtam** gombnál írható be.

## 6. Vásárlói fiók, hírlevél, előrendelés

- **Bekapcsolás**: a Firebase-konzolban (`matthewsfigs` projekt) **Authentication → Sign-in method → Email/Password → Enable**. Az **Email link** maradjon kikapcsolva. Az **Authorized domains** listán legyen ott a `matthewsfigs.hu`.
- A fiók nem kötelező. Korábbi vendégrendelés csak akkor jelenik meg benne, ha a vevő a tőlünk kapott levélben megerősítette a címét.
- A vásárlói fióknak semmi köze az Admin- és a befektetői belépéshez, oda nem enged be.
- **Hírlevél**: csak az kap, aki a megerősítő levélben is rákattintott. A hozzájárulások az **Ajánlatok e-mailben** lapon vannak. Hírlevelet a program még nem küld, csak gyűjti a címeket.
- **Előrendelés** és **Szólj, ha megérkezik**: **Rendelések → Előrendelések**. Nincs előleg, és senkit nem köt. Ha a termék újra készleten van, a rendszer egyszer magától ír.
- **Törzsvásárló**: akinek van kifizetett és átvett rendelése. Kézzel is állítható a rendelésben, a vevő adatainál.

## 7. Elállás, szavatosság, jótállás

- **Elállás**: minden oldal alján ott az „Elállás a szerződéstől” hivatkozás, belépés nélkül. Zárt boltnál is működik, amint a `data/shop.json` fájlban van `endpoint`. Addig az oldal kész e-mailt ad a vevőnek. Ez a funkció 2026. június 19. óta kötelező, ne vedd le.
- Ha elállás érkezik, levelet kapsz, és az Admin piros teendőt mutat a 14 napos határidővel. A lista: **Rendelések → Elállások**. A vevő magától kap igazolást a nyilatkozat tartalmával és időpontjával.
- **A pénzt te küldöd vissza**, a Stripe oldalán vagy utalással, utána jelöld be: **Visszatérítettem**. Addig várhatsz, amíg az áru vissza nem ér, vagy a vevő nem igazolja a feladást.
- Ha a rendelés nem található, vagy más e-mail-cím szerepel benne, az Admin kiírja. Ilyenkor előbb egyeztess a vevővel.
- Egy címre naponta 3, ismeretlen címekre összesen 30 igazolás megy ki magától, hogy ne lehessen vele levélbombázni. A nyilatkozat akkor is megmarad, és az Admin jelzi, ha az igazolás még nem ment el.
- **Uniós tájékoztató**: `assets/szavatossag-hu.jpg` és `-en.jpg`. Ezeket nem szabad átméretezni, vágni vagy átszínezni. A visszaigazoló levélhez csatoljuk.
- **Jótállási jegy**: 100 000 Ft feletti új, bontatlan szettnél a feladásról (személyes átvételnél az átvehetőségről) és az átvételről szóló levélhez magától csatoljuk. Az Adminban a **Jótállási jegy** gombbal letölthető, 10 000 Ft-tól. Csak forintos rendelésnél működik: eurós BrickLink-rendelésnél kézzel kell kiállítani.

## 8. Próba, aztán nyitás

1. Tegyél be **tesztkulcsot** (`rk_test_…`) a `STRIPE_KEY` helyére, és adj meg egy `PROBA_KOD` értéket. Maradjon próbaüzem (`DRY_RUN` = `true`) és `"open": false`.
2. Nyisd meg: `kosar.html#proba=A-KÓDOD`. Az oldal kiírja, hogy teszt. Rendelj, és fizess a Stripe tesztkártyájával (4242 4242 4242 4242). **A levelek valódiak, ezért a saját címedet add meg.**
3. Nézd meg az Admin oldalon, hogy **Fizetve** lett-e. Próbálj ki egy átutalást és egy lejárt fizetést is.
4. Cseréld a kulcsot az élesre, töröld a `PROBA_KOD` értékét, és az Admin **Beállítások** részében kapcsold be az éles módot.
5. **Beállítások → Indulási ellenőrzés**: itt látod, mi hiányzik még.
6. Ha minden kész, a `data/shop.json` fájlban `"open": true`. **Dátumra magától semmi nem nyílik ki.** Ha egy szükséges adat hiányzik, a bolt nyitott állapotban sem fogad rendelést.
7. Bezárás bármikor: `"open": false`.

## 9. Így működik

- **Kosár**: a darab 20 percig félre van téve, de csak a webshopban. A BrickLinken ekkor még megvehető.
- **Megrendelés**: a darab a webshopban foglalt marad a fizetésig. Fizetés előtt a program újra megnézi az élő BrickLink-készletet.
- **BrickLink-levonás**: csak a fizetés után, utánvétnél és személyes átvételnél az **Elfogadom** gombra.
- **Ha közben elkelt**: piros riasztást és levelet kapsz, a vevőnek szóló levél pedig vázlatként vár a Gmailedben. Te küldöd el, és a pénzt is te adod vissza.
- **Rendelésszám**: `MF-0001`-től folyamatosan. A próbarendelés `PR-0001`. Ha megszakad egy rendelés leadása, a száma újra kiosztható.
- **Készlet az oldalon**: csak annyi látszik, hogy „Készleten”.
- **Bankkártya**: a vevőnek kb. egy órája van fizetni. Ha nem fizet, a rendelés törlődik, és a darab visszakerül.
- **Átutalás**: a határidő előtti napon te is és a vevő is kap levelet. **Ha megjött a pénz, nyomd meg a „Fizetve” gombot**, különben a rendelés a határidő után törlődik.
- **Utánvét**: csak törzsvásárlónak, ugyanazzal az e-mail-címmel és telefonszámmal. Aki nem ilyen, annak a levele átutalást kér. Az oldal ezt nem árulja el, hogy idegen ne tudja kideríteni, ki a vevőd.
- **Elfogadás**: a szerződés az elfogadó levéllel jön létre (ÁSZF 4. pont). Az **Elfogadom** gomb küldi el, 48 órán belül.
- **Fizetési gond**: piros jelzés és levél, ha eltérő összeg jött, kétszer fizettek, lemondott rendelésre fizettek, vagy közben elfogyott a termék.
- **Számla**: a program nem állít ki számlát, csak jelzi, hogy **Számla kiállítandó**, amíg be nem írod a számlaszámot.
- **Védelem a hamis rendelések ellen**: vevőnként 3, egy nap alatt összesen 30 kifizetetlen rendelés lehet nyitva. Ha betelik, levelet kapsz.

## 10. Korábbi BrickLink-rendelések

Maguktól nem jönnek be. Ha jogilag rendben van, add meg az `IMPORT_FROM` tulajdonságot (például `2022-01-01`). A megőrzési időnél (5 év) régebbi rendelés ekkor sem kerül be.

## 11. Adatmegőrzés

- `RETENTION_YEARS` (5): ennyi évvel a lezárás után törlődnek a személyes adatok. Az összeg és a tételek megmaradnak.
- `TRACK_RETENTION_YEARS` (1): ennyi év után törlődik a csomagszám és a csomag útja.
- `RETENTION_AUTO`: `false` mellett a napi futás csak listát készít a **Törlésre vár** lapra, és az Admin oldal szól. `true` mellett magától töröl.
- A vevő adatainak kiadása és törlése a rendelés alján, az **Adatkezelés** résznél van.
- A **Hozzáférési napló** lap mutatja, ki, mikor nyitott meg, töltött le vagy módosított vevői adatot.
- A Gmailben maradt leveleket és a Stripe adatait ez nem törli.

## Jó tudni

- A táblázatban kézzel is javíthatsz, és saját oszlopot is felvehetsz. A fejléceket és a „(gépi)” oszlopokat ne írd át.
- Előnézet a saját böngésződben, rendelés nélkül: `szettek.html?shop=preview`, kikapcsolás: `?shop=off`.
- Próbák a fejlesztőnek: `tests/bolt/` (`node test.js`, `node bolt.test.js`, `node bolt.e2e.js`, `node ui.js`, `node ui2.js`, `python3 mnb_test.py`). A `node levelek.js MAPPA` kirajzolja az összes levelet. Csak hamis szolgáltatásokkal futnak.
