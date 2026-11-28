# Korporaatiotalo

[GitHub Pages -sivu](https://korporaatiotalo.github.io/) lataa `index.html`:stä ainoastaan `index.js`:n. Käynnistin rakentaa 23 nimettyä WASM-binaaria selaimen muistissa ja linkittää niiden tuonnit toisten WASM-moduulien vienteihin.

| WASM-moduuli | Tehtävä |
| --- | --- |
| `index.wasm` | Käynnistää istunnon, ohjaa näkymäkoon oikealle asettelulle ja säilyttää viimeisimmän asettelun WASM-muistissa. |
| `entry.wasm`, `exit.wasm` | Käynnistävät istunnon ja nollaavat muistin istunnon päättyessä. |
| `browser.wasm`, `viewport.wasm` | Rajaavat selaimen näkymäkoon ja valitsevat asettelun leveyden perusteella. |
| `desktop.wasm`, `window.wasm` | Laskevat keskitetyn ikkunan vähintään 1 024 CSS-pikselin leveydessä. |
| `tablet.wasm`, `dialog.wasm` | Laskevat keskitetyn dialogin 600–1 023 CSS-pikselin leveydessä. |
| `mobile.wasm`, `dialog.wasm` | Laskevat alareunaan kiinnittyvän dialogin alle 600 CSS-pikselin leveydessä. |
| `passthrough.wasm` | Välittää asettelun yhtenäisessä muodossa `[tila, x, y, leveys, korkeus]`. |

Käynnistin välittää sivun koon WASMille istunnon alussa ja koon muuttuessa. Sama SVG-kartta, lomake ja reittitulos siirtyvät työpöytäikkunan ja ei-modaalisen dialogin välillä. `index.wasm`:n `layout()` määrittää näkymän sijainnin ja koon.

Kukin WASM-binaari ja istunnon päättymisaika tallennetaan omaan AES-256-GCM-salattuun lohkoonsa. Lohkot linkitetään SHA-256-tiivisteillä ja tarkistetaan ennen suoritusta. Käynnistin nollaa puretut tavupuskurit käytön jälkeen. Istunnon 64 KiB:n lineaarinen muisti nollataan viiden minuutin kuluttua tai sivulta poistuttaessa. Välimuistista palautetulle sivulle luodaan uusi istunto. Jos selain viivästyttää taustavälilehden ajastinta, päättymisaika tarkistetaan sivun aktivoituessa.

Sovellus ei kirjoita istuntotietoja pysyvään tallennustilaan. Käyttöjärjestelmä ja selain hallitsevat muistinhallintaa ja staattisten käynnistystiedostojen HTTP-välimuistia.

## Pooli

Poolissa on neljä loogista paikkaa 2 × 2 -ruudukossa. Vuorottelujärjestys on 0 → 1 → 2 → 3 → 0. Reitti etenee yhden viereisen ruudun kerrallaan, ensin vaakasuunnassa ja sitten pystysuunnassa.

| WASM-moduulit | Tehtävä |
| --- | --- |
| `poolchain.wasm`, `poolring.wasm` | Laskevat ketjun seuraavan paikan ja kiertävät lopusta alkuun. |
| `poolgrid.wasm`, `poolmatrix.wasm` | Muuntavat paikkatunnuksen ruudukon koordinaateiksi ja takaisin. |
| `poolmesh.wasm`, `poolbridge.wasm`, `poolpath.wasm` | Laskevat seuraavan askeleen paikallisessa ruudukossa. |
| `pooladapter.wasm` | Tarkistaa paikkatunnukset. |
| `poollane.wasm`, `poolcontroller.wasm` | Etenevät vuorottelussa ja säilyttävät seuraavan paikan WASM-muistissa. |
| `poolroute.wasm` | Yhdistää vuorottelun, reittiaskeleen ja kohteen koordinaatit. |
| `pooltunnel.wasm` | Tarkistaa säietunnukset, torjuu yhteyden itseensä ja muodostaa suunnasta riippumattoman kanavatunnuksen. |

Kullakin 11 poolimoduulilla on oma Web Worker istunnon ajaksi. Työt lähetetään työntekijöille viesteinä, ja eri työntekijöille osoitetut kutsut voivat edetä rinnakkain. Kukin työntekijä linkittää tarvitsemansa WASM-riippuvuudet paikallisesti. `poolcontroller` säilyttää ainoan vuorotteluosoittimen omassa WASM-muistissaan ja käsittelee vuoropyynnöt järjestyksessä.

Poolin asynkroninen `nextPoolRoute(lähtöpaikka)` palauttaa `[kohde, seuraava paikka, kohdesarake, kohderivi]`. `poolHop(lähtöpaikka, kohde)` palauttaa seuraavan paikan olemassa olevalla reitillä. Virheellinen paikkatunnus palauttaa `-1` jokaisessa tuloskentässä ja jättää vuoron ennalleen. Pooli toimii selaimen istunnossa. Paikat ovat loogisia, ja reitit kuvaavat ruudukon askelia.

Työntekijät käynnistyvät istunnon alussa ja odottavat viestejä työpyyntöjen välillä. Istunnon päättyessä käynnistin lopettaa kaikki poolityöntekijät ja hylkää keskeneräiset pyynnöt. Käynnistin ladataan työntekijöihin samasta `index.js`-osoitteesta.

Poolitunneli kytkee kaikki 11 poolisäiettä toisiinsa 55 kaksisuuntaisella `MessageChannel`-yhteydellä. Jokaisella säikeellä on 10 suoraa naapuria. Pyyntö kulkee lähettävästä säikeestä kohdesäikeeseen, ja vastaus palaa samaa kanavaa. Normaali reittipyyntö käyttää tunnelia vuoron varaamiseen ja reitin muodostamiseen. Yhteydet ovat saman välilehden sisäisiä.
