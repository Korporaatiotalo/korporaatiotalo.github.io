# Korporaatiotalo

[GitHub Pages -sivu](https://korporaatiotalo.github.io/) avaa lyhytkestoisen istunnon tyhjällä sivulla. `index.html` lataa ainoastaan `index.js`:n. Käynnistin kokoaa `index.wasm`-moduulin binäärin selaimen muistissa ja suorittaa sen WebAssembly-hiekkalaatikossa. Moduulilla on oma 64 KiB:n muisti ja nolla isäntäympäristön tuontia.

Istunto päättyy viiden minuutin kuluttua tai sivulta poistuttaessa. Päättyessä moduuli nollaa muistinsa ja käynnistin vapauttaa viittauksen moduuli-instanssiin. Välimuistista palautetulle sivulle luodaan uusi istunto. Selain voi viivästyttää taustavälilehden ajastimia. Sivun aktivoituessa päättymisaika tarkistetaan.

Sovellus ei kirjoita istuntotietoja levylle tai selaimen pysyvään tallennustilaan. Käyttöjärjestelmän muistinhallinta ja staattisten käynnistystiedostojen HTTP-välimuisti ovat selaimen ja käyttöjärjestelmän hallinnassa.
