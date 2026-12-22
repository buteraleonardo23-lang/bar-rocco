# Bar Rocco

App per telefono del bar del circo: cassa, magazzino, report, chiusura cassa e accessi separati per gestori e dipendenti.

- `index.html`, `app.js`, `motore.js`, `config.js`: l'app. `index.html` si genera con `python3 sorgenti/src/costruisci.py`.
- `sorgenti/supabase/setup.sql`: tutto il database, con le regole su chi può vedere cosa.
- `sorgenti/supabase/functions/accessi`: crea gli accessi e cambia le password.
- `.github/workflows/sveglia.yml`: ogni 3 giorni tiene sveglio Supabase.

In `config.js` ci sono solo l'indirizzo e la chiave pubblica. La chiave segreta non va mai messa qui.
