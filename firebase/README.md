# Google-belépés a Befektetőknek és a Csomagok oldalon

A befektetői oldalak titkosítva vannak a repóban (`data/i`). A kulcsuk (48 bájt) vagy a jelszóból jön létre, vagy Google-belépésnél a Firestore-ból érkezik. A két út ugyanazt az oldalt nyitja.

- Beállítás: `google-belepes.js` eleje, `FIREBASE_CONFIG`. Ezek nyilvános adatok. Ha bármelyik üres, nincs Google-gomb.
- Szabályok: `firestore.rules`. Firebase Console → Firestore Database → Rules → beillesztés → Publish.
- Adatok: `belepok/{kisbetűs e-mail-cím}` → `k` (a kulcs base64-ben), `nev`, `admin`, `at`, és csak a tulajdonosnál `kp` (a csomagoldal kulcsa).
- Kérések: `kerelmek/{kisbetűs e-mail-cím}` → `nev`, `uzenet`, `at`. Akinek nincs hozzáférése, egyszer kérhet. Jóváhagyáskor és elutasításkor is törlődik; elutasítás után újra lehet kérni. Az e-maileket a `backend/levelkuldo` küldi, ha a `google-belepes.js` elején a `MAIL_URL` ki van töltve.
- A Csomagok oldalt csak az a bejegyzés nyitja, amelyben `kp` is van, tehát csak a tulajdonosé.
- Kezelés: jelszóval belépve, a Befektetők fül alján, „Google-belépés”. A kérések csak a saját Google-fiókoddal belépve látszanak.

## Mit kell tudni a biztonságáról?

- **A `k` olyan, mint a jelszó.** Aki megszerzi a Firestore tartalmát, minden ott szereplő befektetői oldalt megnyithat. A tulajdonos `k` és `kp` kulcsával a mesterlistát (benne a befektetők jelszavait) és a csomagoldalt is, a benne tárolt GitHub-kulccsal együtt. Ezért a tulajdonos Google-fiókján legyen kétlépcsős azonosítás.
- **Az e-mail-cím törlése** a következő Google-belépést tiltja le. Nem változtatja meg a kulcsot: aki már belépett, elmenthette, és a jelszava is működik. Végleges kizáráshoz új jelszó kell (új fájl, a régi törlése). A repó előzményeiben lévő régi, titkosított változatok a régi kulccsal ezután is megnyithatók.
- **Kulcs azért nincs a repóban,** mert a repó nyilvános: a titkosított fájl és a kulcsa egy helyen annyi, mintha nem lenne titkosítva.
- **Bárki beléphet Google-lal, de semmit nem lát:** a szabályok csak a saját e-mail-címhez tartozó bejegyzést adják ki, és hozzáférést adni csak a tulajdonos tud. Egy idegen egyetlen dolgot írhat: egy hozzáférési kérést a saját címéről.
- **A kérésben a név és az üzenet bármi lehet,** csak az e-mail-cím biztos, mert azt a Google ellenőrzi. Mindig a címet nézd, mielőtt jóváhagyod.
- **A hozzáférés nélküli fiókot az oldal törli a Firebase-ből,** amint a kérés elment, vagy az illető mással lép be, illetve bezárja az oldalt. Ez nem mindig sikerül (például ha a böngészőt kilövik, vagy 5 percnél régebben lépett be); az ilyen fiók semmit nem lát, és a Firebase Console → Authentication → Users listából törölhető.
- **App Check nem kell:** a szabályok e nélkül is védenek, az App Check viszont a reCAPTCHA miatt több adatot küldene a Google-nak. Legrosszabb esetben valaki elhasználja az ingyenes napi keretet; a jelszavas belépés akkor is működik.
- **Ha egy befektető jelszava megváltozik,** a kezelőfelületen az e-mail-címe mellett megjelenik az „Új jelszó van: frissítés” gomb. A mesterjelszó változásakor a tulajdonosnak is újra be kell állítania a sajátját.
- **Megszűnt hozzáférésnél** a fiókadatot a Firebase Console → Authentication → Users listából is törölni kell.
