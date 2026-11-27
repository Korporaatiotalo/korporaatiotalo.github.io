# Korporaatiotalo

[GitHub Pages -sivusto](https://korporaatiotalo.github.io/) rakentaa kaksi WASM-binaaria selaimessa ja generoi niillä ladattavan C++-lähdetiedoston.

1. `index.html` lataa `index.js`:n, joka avaa yhteyden taustalla toimivaan runtimeen. Saman alkuperän välilehdet voivat käyttää samaa SharedWorkeria. Tarvittaessa sivu käyttää omaa Web Workeria.
2. `runtime.js` muodostaa ja kääntää kirjoittimen ja generaattorin binäärit. Samanaikaiset pyynnöt jakavat keskeneräisen ajon saman runtimen sisällä.
3. Runtime toimittaa käännetyt moduulit neljälle Worker-säikeelle. Kukin linkittää generaattorin kirjoittimen WASM-funktioon ja lineaariseen muistiin. Jokaisella säikeellä on omat moduuli-instanssit ja oma muisti.
4. Generaattori kirjoittaa C++-katkelman WASM-muistiin. Runtime kokoaa katkelmat säieindeksin järjestyksessä ja palauttaa sivulle C++-tiedoston sekä molemmat WASM-binaarit.

Runtime toimii selaimen taustasäikeessä sivuston yhteyksien elinkaaren ajan. C++ on ajon tuottama lähdetiedosto, jonka voi kääntää esimerkiksi komennolla `c++ -std=c++17 -c korporaatiotalo.cpp`.

Kokeile paikallisesti komennolla `python3 -m http.server 8000` ja avaa [localhost:8000](http://localhost:8000).
