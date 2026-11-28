# Korporaatiotalo

[GitHub Pages -sivu](https://korporaatiotalo.github.io/) avaa lyhytkestoisen istunnon tyhjällä sivulla. `index.html` lataa ainoastaan `index.js`:n, joka muodostaa `index.wasm`-binäärin selaimen muistissa.

Käynnistin muodostaa paikallisen kaksilohkoisen ketjun, jonka ensimmäinen lohko sisältää WASM-binaarin ja toinen istunnon päättymisajan. Lohkot salataan AES-256-GCM:llä istuntokohtaisella avaimella. Toinen lohko sitoo ensimmäisen lohkon SHA-256-tiivisteen osaksi omaa todennustaan.

Käynnistin tarkistaa ketjun ja purkaa lohkot muistissa. WASM-moduuli suoritetaan omassa 64 KiB:n lineaarisessa muistissaan ilman isäntäympäristön tuonteja. Käynnistin nollaa puretut tavupuskurit käytön jälkeen ja säilyttää istunnon ajan salatun ketjun ja käynnissä olevan instanssin. Ketjulla ei ole vertaisverkkoa.

Istunto päättyy viiden minuutin kuluttua tai sivulta poistuttaessa. Päättyessä moduuli nollaa muistinsa ja käynnistin vapauttaa viittaukset instanssiin ja lohkoketjuun. Välimuistista palautetulle sivulle luodaan uusi istunto. Selain voi viivästyttää taustavälilehden ajastimia. Sivun aktivoituessa päättymisaika tarkistetaan.

Sovellus ei kirjoita istuntotietoja levylle tai selaimen pysyvään tallennustilaan. Käyttöjärjestelmän muistinhallinta ja staattisten käynnistystiedostojen HTTP-välimuisti ovat selaimen ja käyttöjärjestelmän hallinnassa.
