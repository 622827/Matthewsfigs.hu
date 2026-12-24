# Levélküldő a Google-belépéshez

Kis Google Apps Script program. Két levelet tud küldeni, mindkettőt Máté Gmail-címéről, „Matthew's Fig Supply Co.” névvel:

- **Új hozzáférési kérés:** Máténak, amikor valaki hozzáférést kér a Befektetőknek oldalon.
- **Jóváhagyás:** a kérőnek, amikor Máté jóváhagyta. Elutasításról nem megy levél.

## Beállítás (egyszer, kb. 5 perc)

Azzal a Google-fiókkal kell belépve lenni, amelyikről a levelek mennek.

1. Nyisd meg: <https://script.google.com> → **Új projekt**. Neve: „matthewsfigs levélküldő”.
2. Projektbeállítások (fogaskerék) → pipáld be: **„appsscript.json” manifestfájl megjelenítése a szerkesztőben**.
3. A szerkesztőben a `Code.gs` tartalmát cseréld le az itteni `Code.gs`-re, az `appsscript.json` tartalmát az itteni `appsscript.json`-ra. Mentés.
4. Felül válaszd ki a `proba` függvényt → **Futtatás** → engedélyezd a hozzáférést. Két engedélyt kér: levélküldés a nevedben, és külső szolgáltatás elérése. Levelet a próba nem küld; a naplóban ennek kell állnia: „Rendben. Ma még ennyi levél küldhető: …”.
5. **Telepítés → Új telepítés → Webalkalmazás**. Végrehajtás: **Saját magamként**. Hozzáférés: **Bárki**. Telepítés.
6. Másold ki a webalkalmazás címét (`https://script.google.com/macros/s/…/exec`). Böngészőben megnyitva ennyit ír ki: `ok`.
7. A címet írd a `google-belepes.js` elején a `MAIL_URL` sorba, és növeld a `google-belepes.js?v=…` számát a `befektetoknek.html`-ben és a `csomagok.html`-ben.

Ha később változik a kód: **Telepítés → Telepítések kezelése → ceruza → Verzió: Új verzió → Telepítés.** Így a cím ugyanaz marad.

**Kikapcsolás:** a `MAIL_URL` legyen üres, vagy a Telepítések kezelése oldalon archiváld a telepítést.

## Miért nem lehet visszaélni vele?

- A hívónak érvényes Google-belépést kell igazolnia, ezt a program a Google-nál ellenőrzi.
- A címzett és a szöveg nem szabadon választható. Értesítés csak Máténak megy, jóváhagyó levél pedig csak akkor, ha Máté kéri, és a cím 15 percen belül valóban hozzáférést kapott a Firestore-ban.
- Egy címről naponta egy levél megy fajtánként, naponta legfeljebb 20 értesítés és 40 jóváhagyás. A Gmail napi keretéből 30 levél mindig megmarad másra.
- Az idegen név és üzenet csak a levél szövegébe kerül, rövidítve, kattintható hivatkozás nélkül.
- E-mail-címet, tokent és üzenetet nem naplóz. Az ismétlések kiszűréséhez csak naponta cserélődő sóval készült lenyomatot tárol, és másnap az első levélnél a tegnapit törli.
- A befektetői oldalak titkos kulcsát a program soha nem kéri le.

Ha a Google Cloud Console-ban egyszer korlátoznád a Firebase API-kulcsot weboldalakra (HTTP referrer), ez a program nem tudná ellenőrizni a belépést, és nem menne levél.
