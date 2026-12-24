# Google-belépés a Befektetőknek oldalon

A befektetői oldalak titkosítva vannak a repóban (`data/i`). A kulcsuk (48 bájt) vagy a jelszóból jön létre, vagy Google-belépésnél a Firestore-ból érkezik. A két út ugyanazt az oldalt nyitja.

- Beállítás: `google-belepes.js` eleje, `FIREBASE_CONFIG`. Ezek nyilvános adatok. Ha bármelyik üres, nincs Google-gomb.
- Szabályok: `firestore.rules`. Firebase Console → Firestore Database → Rules → beillesztés → Publish.
- Adatok: `belepok/{kisbetűs e-mail-cím}` → `k` (a kulcs base64-ben), `nev`, `admin`, `at`, és csak a tulajdonosnál `kp` (a csomagoldal kulcsa).
- Kezelés: jelszóval belépve, a Befektetők fül alján, „Google-belépés”.

## Mit kell tudni a biztonságáról?

- **A `k` olyan, mint a jelszó.** Aki megszerzi a Firestore tartalmát, minden ott szereplő befektetői oldalt megnyithat. A tulajdonos `k` és `kp` kulcsával a mesterlistát (benne a befektetők jelszavait) és a csomagoldalt is, a benne tárolt GitHub-kulccsal együtt. Ezért a tulajdonos Google-fiókján legyen kétlépcsős azonosítás.
- **Az e-mail-cím törlése** a következő Google-belépést tiltja le. Nem változtatja meg a kulcsot: aki már belépett, elmenthette, és a jelszava is működik. Végleges kizáráshoz új jelszó kell (új fájl, a régi törlése). A repó előzményeiben lévő régi, titkosított változatok a régi kulccsal ezután is megnyithatók.
- **Kulcs azért nincs a repóban,** mert a repó nyilvános: a titkosított fájl és a kulcsa egy helyen annyi, mintha nem lenne titkosítva.
- **Bárki beléphet Google-lal, de semmit nem lát:** a szabályok csak a saját e-mail-címhez tartozó bejegyzést adják ki, és írni csak a tulajdonos tud. A hozzáférés nélküli fiókot az oldal azonnal törli a Firebase-ből.
- **App Check nem kell:** a szabályok e nélkül is védenek, az App Check viszont a reCAPTCHA miatt több adatot küldene a Google-nak. Legrosszabb esetben valaki elhasználja az ingyenes napi keretet; a jelszavas belépés akkor is működik.
- **Ha egy befektető jelszava megváltozik,** a kezelőfelületen az e-mail-címe mellett megjelenik az „Új jelszó van: frissítés” gomb. A mesterjelszó változásakor a tulajdonosnak is újra be kell állítania a sajátját.
- **Megszűnt hozzáférésnél** a fiókadatot a Firebase Console → Authentication → Users listából is törölni kell.
