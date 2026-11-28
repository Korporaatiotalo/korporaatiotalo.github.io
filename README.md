# Korporaatiotalo

[GitHub Pages -sivu](https://korporaatiotalo.github.io/) lataa `index.html`:stä ainoastaan `index.js`:n. Käynnistin rakentaa yksitoista nimettyä WASM-binaaria selaimen muistissa ja linkittää niiden tuonnit toisten WASM-moduulien vienteihin.

| WASM-moduuli | Tehtävä |
| --- | --- |
| `index.wasm` | Käynnistää istunnon, ohjaa näkymäkoon oikealle asettelulle ja säilyttää viimeisimmän asettelun WASM-muistissa. |
| `entry.wasm`, `exit.wasm` | Käynnistävät istunnon ja nollaavat muistin istunnon päättyessä. |
| `browser.wasm`, `viewport.wasm` | Rajaavat selaimen näkymäkoon ja valitsevat asettelun leveyden perusteella. |
| `desktop.wasm`, `window.wasm` | Laskevat keskitetyn ikkunan vähintään 1 024 CSS-pikselin leveydessä. |
| `tablet.wasm`, `dialog.wasm` | Laskevat keskitetyn dialogin 600–1 023 CSS-pikselin leveydessä. |
| `mobile.wasm`, `dialog.wasm` | Laskevat alareunaan kiinnittyvän dialogin alle 600 CSS-pikselin leveydessä. |
| `passthrough.wasm` | Välittää asettelun yhtenäisessä muodossa `[tila, x, y, leveys, korkeus]`. |

Käynnistin välittää sivun koon WASMille istunnon alussa ja koon muuttuessa. Sivu näkyy tyhjänä. `index.wasm`:n `layout()` palauttaa lasketun asettelun tulevalle käyttöliittymälle.

Kukin WASM-binaari ja istunnon päättymisaika tallennetaan omaan AES-256-GCM-salattuun lohkoonsa. Lohkot linkitetään SHA-256-tiivisteillä ja tarkistetaan ennen suoritusta. Käynnistin nollaa puretut tavupuskurit käytön jälkeen. Istunnon 64 KiB:n lineaarinen muisti nollataan viiden minuutin kuluttua tai sivulta poistuttaessa. Välimuistista palautetulle sivulle luodaan uusi istunto. Jos selain viivästyttää taustavälilehden ajastinta, päättymisaika tarkistetaan sivun aktivoituessa.

Sovellus ei kirjoita istuntotietoja pysyvään tallennustilaan. Käyttöjärjestelmä ja selain hallitsevat muistinhallintaa ja staattisten käynnistystiedostojen HTTP-välimuistia.
