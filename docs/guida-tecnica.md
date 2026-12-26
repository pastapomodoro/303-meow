# AcidLab (303 Meow): guida tecnica

Autore: Eugenio Bellini, tesi UI/UX, NABA, 2026. Versione descritta: 1.1.0.

La guida serve a due lettori. Chi valuta il progetto trova le scelte di design e le loro ragioni nelle sezioni 1, 2, 8, 9, 12 e 13. Chi riprende in mano il codice trova l'architettura nelle altre.

## 1. Che cos'è

AcidLab è un sintetizzatore di basso ispirato al Roland TB-303, con un sequencer a 16 step. Esiste in tre forme, tutte con la stessa interfaccia:

| Forma | Dove gira | Chi produce il suono |
|---|---|---|
| Plugin VST3 e AU | dentro una DAW | motore C++ |
| App standalone | da sola, sul computer | motore C++ |
| Web app | nel browser | motore JavaScript, con WebAudio |

Il nome del prodotto è AcidLab; "303 Meow" è il nome del progetto e del repository. Il codice audio è in C++17 con JUCE 8.0.6. L'interfaccia è in HTML, CSS e JavaScript, senza framework. Si compila con CMake su macOS 11 o successivo (arm64 e x86_64) e su Windows; l'AU esiste solo su macOS. La web app è su <https://acidlab.vercel.app>.

## 2. Perché un'interfaccia web dentro un plugin

JUCE offre una propria API grafica: si disegna in C++, un rettangolo alla volta. Dalla versione 8 permette anche di usare come interfaccia una pagina web, mostrata dalla WebView del sistema operativo e collegata al codice C++. Il progetto usa questa seconda strada, per quattro ragioni.

- **Gli strumenti sono quelli del designer.** Layout, tipografia, ombre, texture e animazioni si scrivono in CSS e si ispezionano nel browser.
- **Il prototipo è il prodotto.** La pagina che si prova nel browser è la stessa che entra nel plugin. Non c'è una traduzione dal progetto grafico al codice, quindi non c'è uno scarto fra i due.
- **Design e suono restano separati.** L'interfaccia non elabora mai l'audio del plugin: manda gesti e riceve stato. Il plugin suona anche con la finestra chiusa.
- **Lo strumento si prova senza installarlo.** Un indirizzo web basta per farlo suonare, cosa utile nei test con gli utenti e in una discussione di tesi.

Il prezzo da pagare è un ponte di comunicazione fra due linguaggi e un secondo motore audio per il browser. Le sezioni 4 e 10 spiegano come si tengono allineati.

## 3. Struttura del repository

```
CMakeLists.txt            build del plugin, dell'app e dei test
README.md                 presentazione breve, in inglese
Source/
  Parameters.h            elenco dei parametri del plugin
  Presets.h               preset per il C++ (file generato)
  PluginProcessor.*       audio, trasporto, MIDI, preset, stato salvato
  PluginEditor.*          finestra del plugin e ponte verso la pagina
  Sequencer/              Pattern (dati) e StepSequencer (tempo)
  Synth/                  VCO, VCF, Envelope, TB303Engine
  FX/, DSP/               delay, saturazione, filtro a un polo
web/
  index.html              la pagina, unica per web e plugin
  css/                    base, synth, sequencer, fx, preset, settings, shell
  js/                     vedi sezione 4
  assets/                 texture, logo, caratteri, icone
scripts/
  generate-presets.mjs    genera Source/Presets.h da presets.js
  serve.js                server locale per la web app
  deploy-web.sh           pubblicazione su Vercel
tests/                    test C++ e confronto fra i motori; in ui/ i test della pagina
.github/workflows/        build e test automatici
```

## 4. Architettura: una pagina, due backend

`web/index.html` è una sola pagina. All'avvio `app.js` controlla se esiste `window.__JUCE__`, l'oggetto che JUCE aggiunge alla pagina dentro il plugin:

```js
const backend = window.__JUCE__ ? new Acid.JuceBackend() : new Acid.WebBackend();
```

Da quel momento il pannello parla con `backend` e non sa quale dei due ha davanti. I due oggetti hanno gli stessi metodi (`setParam`, `setStep`, `selectPattern`, `loadPreset` e così via) e avvisano il pannello con le stesse quattro chiamate: `onParam` (un valore è cambiato), `onState` (sequencer o preset), `onPlayhead` (posizione della testina), `onStatus` (testo del riquadro Audio Engine).

```
                      web/index.html
             app.js, piano-roll.js, displays.js
                            |
              stessa interfaccia per entrambi
              +-------------+--------------+
              |                            |
      backend-web.js               backend-juce.js
   possiede stato e audio          è solo un ponte
              |                            |
      tb303-dsp.js                 PluginEditor (C++)
      in un AudioWorklet           relay, funzioni native, eventi
              |                            |
      effetti WebAudio             PluginProcessor (C++)
              |                    possiede stato e audio
         altoparlanti                      |
                                          DAW
```

### Chi possiede lo stato

Nel browser lo stato vive in `backend-web.js`. Nel plugin vive nel C++, e la pagina ne è solo una vista: all'apertura chiede i valori e non impone i propri. Per questo aprire, chiudere o ricaricare la finestra del plugin non cambia il suono, e una DAW può automatizzare un parametro mentre l'interfaccia lo segue.

### I file JavaScript

Oltre ai due backend: `presets.js` (preset di fabbrica), `params.js` (intervalli, conversioni, lettura dei salvataggi), `tb303-dsp.js` (motore e sequencer per il browser), `app.js` (collega i controlli al backend), `controls.js` (trascinamento e manopole), `piano-roll.js`, `displays.js` (oscilloscopio e VU meter), `library.js` (libreria personale), `shell.js` (scala il pannello sullo schermo).

### Il ponte nel plugin

**1. Relay dei parametri.** `PluginEditor` scorre l'elenco in `Parameters.h` e crea un relay per ciascuno dei 29 parametri: 22 continui e 7 interruttori. Il collegamento è nei due sensi. Con i parametri continui la pagina manda anche inizio e fine del gesto, così la DAW registra l'automazione correttamente.

**2. Funzioni native.** Servono per ciò che non è un parametro. La pagina le chiama per nome e ognuna risponde con lo stato completo del sequencer.

| Funzione | Effetto |
|---|---|
| `requestState` | restituisce lo stato e basta |
| `selectPattern(i)`, `setChain([...])` | sceglie un pattern o imposta una catena |
| `setStep(i, step)`, `setPattern([16 step])` | modifica uno step o tutto il pattern corrente |
| `setResolution(1, 2 o 4)` | step per quarto |
| `loadPreset(i)`, `loadSynthPreset(i)` | carica un preset completo o solo il timbro |

**3. Eventi dal C++.** Un timer a 30 Hz controlla il processore e manda due eventi.

| Evento | Quando parte | Contenuto |
|---|---|---|
| `stateUpdate` | solo se qualcosa è cambiato | `playing`, `pattern`, `pendingPattern`, `chain`, `resolution`, `preset`, `synthPreset`, `hostTransport`, `hostTempo`, `tempo`, i 16 `steps`, `step` |
| `playhead` | mentre il sequencer gira o c'è segnale | `step`, `playing`, `level` (picco), `wave` (512 campioni per l'oscilloscopio) |

I file della pagina sono inclusi nel plugin come dati binari. `PluginEditor::getResource` li serve alla WebView cercandoli per nome, senza guardare la cartella: due file in cartelle diverse non possono chiamarsi allo stesso modo.

### Flusso: una manopola

```
trascinamento
  -> app.js             aggiorna subito manopola, etichetta e display
  -> backend.setParam
       plugin:  relay -> parametro -> thread audio (valore smussato)
       web:     messaggio -> AudioWorklet
```

Quando il valore cambia dall'altra parte, per automazione o per un preset, il percorso è inverso e arriva a `onParam`. Se l'utente ha il dito su quel controllo l'aggiornamento viene ignorato, così la manopola non gli sfugge.

### Flusso: uno step suonato nel plugin

```
thread audio      StepSequencer entra nello step e chiama TB303Engine::noteOn
                  step corrente e livello vanno in variabili atomiche
timer a 30 Hz     PluginEditor legge le variabili ed emette "playhead"
pagina            si accendono il pad e la colonna del piano roll
```

### Sicurezza fra i thread

Il thread audio non deve mai aspettare l'interfaccia. Ogni step è compattato in un solo intero atomico a 32 bit: l'audio lo legge intero, mai a metà di una modifica. Pattern corrente, pattern in coda, catena, risoluzione e livello sono anch'essi atomici. Un test modifica pattern, preset e stato mentre l'audio gira.

## 5. Il suono

### Percorso del segnale nel plugin

```
nota (sequencer o MIDI)
  -> VCO           dente di sega o quadra, più sub un'ottava sotto
  -> ingresso      guadagno 1.08 + Drive x 1.65
  -> VCF           ladder a quattro stadi, uscita a 18 dB/ottava
  -> basso         shelf a 180 Hz che restituisce ciò che il filtro toglie
  -> VCA           inviluppo + accento, volume, saturazione
  -> DISTORSIONE   saturazione, poi Tone (800 Hz - 13 kHz) e Level (+-12 dB)
  -> DELAY -> CHORUS -> REVERB
  -> LIMITER       a -1 dBFS, poi piega morbida sopra 0.9
  -> uscita stereo
```

### I blocchi della voce

**VCO.** Genera dente di sega o quadra. Le forme d'onda digitali hanno salti netti che producono frequenze false (aliasing); il metodo PolyBLEP li smussa. Il sub è una quadra un'ottava sotto e non ha un controllo sul pannello: lo impostano i preset, e nella DAW è un parametro automatizzabile. Lo slide porta l'intonazione verso la nuova nota in modo esponenziale, con costante di tempo di 25 ms.

**VCF.** È il filtro passa-basso che dà il carattere al suono: quattro stadi in cascata, ciascuno con una saturazione `tanh`. Il feedback, cioè la risonanza, torna dal quarto stadio. L'uscita è presa al terzo, quindi la pendenza è di 18 dB per ottava. Lavora a quattro volte la frequenza di campionamento per contenere l'aliasing della saturazione. Il taglio dipende da quattro cose: manopola Cutoff, inviluppo (Env Mod), accento e altezza della nota. Il modello è un'approssimazione. Nel TB-303 il ladder è a diodi e gli stadi si influenzano a vicenda; qui sono uguali e indipendenti, come nei modelli di ladder a transistor.

**Inviluppi.** Sono tre: filtro (attacco 3 ms, decadimento dalla manopola Decay), ampiezza (3 ms e 180 ms), accento (1 ms e 200 ms). Ripartono dal livello in cui si trovano, non da zero, e così evitano i click.

**Accento.** Una nota accentata suona più forte, apre il filtro fino a 1.1 ottave e alza un po' la risonanza. La manopola Accent regola tutte e tre le cose.

**Slide.** Una nota legata cambia altezza senza far ripartire gli inviluppi. Se la precedente si è già spenta non c'è nulla da legare e la nota attacca normalmente.

**Distorsione.** La manopola Drive agisce in due punti: spinge il segnale dentro il filtro e aggiunge una saturazione dopo il VCA. La saturazione usa il metodo ADAA, che riduce l'aliasing calcolando la media della curva fra due campioni.

Nel plugin le manopole continue della voce sono smussate su 20-30 ms, per non sentire scalini. Fa eccezione Decay.

### Plugin e web a confronto

La voce è scritta due volte, in C++ (`TB303Engine`) e in JavaScript (`tb303-dsp.js`), con le stesse formule. Un test automatico confronta i due risultati (sezione 10). Gli effetti invece sono costruiti con mezzi diversi e non suonano identici.

| | Plugin e standalone | Web app |
|---|---|---|
| Voce | C++ | JavaScript in AudioWorklet, oppure ScriptProcessor dove manca |
| Disposizione effetti | in serie | in parallelo, sommati al segnale diretto |
| Riverbero | `juce::dsp::Reverb` | convoluzione con un impulso generato |
| Protezione finale | limiter | compressore |
| Corsa di Cutoff | 120 - 8000 Hz | 120 - 5000 Hz |

## 6. Sequencer e MIDI

### Pattern

Uno strumento contiene 9 pattern di 16 step. Ogni step ha cinque valori:

```cpp
struct Step { int note = 48; bool gate, accent, slide; int octave; };
```

`note` è il numero MIDI (48 = C3, con la convenzione per cui il Do centrale, 60, è C4; alcune DAW chiamano C2 la stessa nota). `gate` dice se lo step suona. `octave` sposta la nota di ottava.

### Tempo

Nel plugin il sequencer non conta gli step da solo: ricava la posizione dalla DAW. A ogni blocco audio legge la `ppq`, cioè la posizione del progetto misurata in quarti, e la converte in step. Allo stesso punto del progetto corrisponde quindi sempre lo stesso step: se si sposta la testina il pattern la segue, e i loop sono rispettati anche quando finiscono dentro un blocco audio.

Le note partono al campione esatto, non all'inizio del blocco. Se la riproduzione comincia oltre la metà di uno step, la sua nota viene saltata invece di suonare in ritardo.

Lo standalone e la web app usano un orologio interno e il tempo impostato sul pannello. In una DAW vale sempre il tempo della DAW: il controllo BPM sul pannello resta leggibile ma non si può modificare. La risoluzione è di 1, 2 o 4 step per quarto (1/4, 1/8, 1/16). Lo shuffle ritarda uno step ogni due e accorcia quello ritardato: la coppia dura sempre uguale e il tempo non deriva. Con il cursore al massimo, 75%, il ritardo è di 0.375 step.

### Cambio di pattern e catena

Da fermo il cambio è immediato. In riproduzione il nuovo pattern aspetta la fine del giro e intanto il suo tasto lampeggia. Premere di nuovo il pattern che sta suonando annulla l'attesa. Trascinando il puntatore su più tasti si crea una catena: i pattern toccati si alternano, un giro ciascuno, e ricominciano. Scegliere un singolo pattern scioglie la catena.

### PLAY nella DAW

Nel plugin PLAY è un consenso, non un avvio: il sequencer gira solo se PLAY è acceso e la DAW è in riproduzione. Quando PLAY è acceso ma il trasporto è fermo, l'interfaccia mostra lo stato "Armed" con una spia lampeggiante. Così l'utente capisce che lo strumento è pronto e sta aspettando.

### MIDI

| | MIDI mode spento | MIDI mode acceso |
|---|---|---|
| Una nota | suona il synth | avvia il pattern dal primo step, trasposto |
| Una seconda nota, con la prima tenuta | slide verso la nuova nota | traspone senza ripartire |
| Rilascio dell'ultima nota | chiude il suono | ferma il pattern |
| Velocity sopra 100 | accento | nessun effetto, valgono gli accenti del pattern |
| Tasto PLAY | abilita il sequencer | non avvia nulla |

In MIDI mode la nota 48 suona il pattern come è scritto. Il pattern parte dalla nota premuta, quindi prende il tempo dalla DAW ma non si allinea alla sua griglia. In entrambe le modalità vale l'ultima nota premuta, con memoria di 16 note. Il pitch bend copre due semitoni in su e due in giù. "All notes off" e "all sound off" chiudono tutto. Non viene fatta distinzione fra i canali MIDI.

La web app non legge tastiere MIDI. In MIDI mode usa la tastiera del computer, con i tasti A, W, S, E, D e seguenti. La barra spaziatrice avvia e ferma, quando la finestra riceve la tastiera.

## 7. Parametri, preset e stato salvato

### Parametri

`Source/Parameters.h` è l'unico elenco dei parametri del plugin. Da lì nascono i parametri visti dalla DAW, la lettura nel thread audio e i relay verso la pagina.

| Id | Intervallo | Iniziale | Controllo sul pannello |
|---|---|---|---|
| `cutoff` | 120 - 8000 Hz | 700 | manopola, Synth |
| `resonance`, `envMod` | 0 - 1 | 0.5 | manopole, Synth |
| `decay` | 0.05 - 2 s | 0.3 | manopola, Synth |
| `accent` | 0 - 1 | 0.7 | manopola, Synth; cursore, Settings |
| `volume` | 0 - 1 | 0.8 | fader, Synth |
| `tuning` | -12 - +12 semitoni | 0 | manopola, Settings |
| `distortion` | 0 - 1 | 0 | manopola, Synth e FX |
| `subOsc` | 0 - 1 | 0.35 | nessuno |
| `tempo` | 60 - 200 BPM | 120 | rotella, Synth; Settings |
| `swing` | 0 - 75 % | 0 | cursore, Settings; tasto, Sequencer |
| `distTone`, `distLevel` | 0 - 1 | 1, 0.5 | manopole, FX |
| `delayTime` | 0.02 - 0.75 s | 0.375 | manopola, FX |
| `delayFeedback` | 0 - 0.9 | 0.35 | manopola, FX |
| `delayMix` | 0 - 1 | 0 | manopola, FX |
| `reverbSize`, `reverbDamp`, `reverbMix` | 0 - 1 | 0.5, 0.55, 0 | manopole, FX |
| `chorusRate`, `chorusDepth`, `chorusMix` | 0 - 1 | 0.3, 0.4, 0 | manopole, FX |
| `play` | interruttore | spento | PLAY e STOP |
| `waveform` | interruttore | spento (dente di sega) | SAW e SQR, Settings |
| `midiMode` | interruttore | spento | Synth, Sequencer, Settings |
| `distOn`, `delayOn`, `reverbOn` | interruttore | acceso | tasto dell'effetto, FX |
| `chorusOn` | interruttore | spento | tasto dell'effetto, FX |

All'apertura questi valori vengono subito sostituiti da quelli del preset iniziale, Night Drive, per i parametri che il preset contiene. Gli id non vanno cambiati: le sessioni salvate li usano per ritrovare valori e automazioni.

La pagina ha un suo elenco in `params.js`, con gli stessi id e le stesse unità, perché nel browser il C++ non c'è. Nel plugin gli intervalli dichiarati dal C++ sostituiscono quelli della pagina. Pattern, scelta del pattern, catena e risoluzione non sono parametri: la DAW non può automatizzarli.

### Preset

I **preset di fabbrica** sono 6 e caricano linea, tempo e timbro insieme. I **timbri** sono 18 e cambiano solo il suono, lasciando intatti pattern e tempo; sei di questi sono i timbri dei preset di fabbrica, accoppiati per nome.

| Preset | BPM | Onda | Gradi della linea, in semitoni da Do |
|---|---|---|---|
| Classic Acid | 128 | SAW | 0 3 7 10 |
| Rollin Acid | 134 | SAW | 0 1 3 7 10 |
| Munich Sequence | 124 | SAW | 0 3 7 |
| Night Drive | 116 | SAW | 0 3 5 10 |
| Deep Squelch | 126 | SQR | 0 3 8 10 |
| Phrygian Drive | 140 | SQR | 0 1 3 6 10 |

Ogni preset riempie tutti e nove i pattern con variazioni della stessa frase, ordinate per energia crescente. I tasti non sono quindi memorie slegate: passando dall'uno all'altro si costruisce un arrangiamento.

| Tasti | Ruolo | Variazioni |
|---|---|---|
| 1 | tema | la linea del preset, senza pause |
| 2, 3 | versioni più semplici | tonica sui controtempi; accenti sugli ottavi in levare |
| 4, 5, 6 | piccole variazioni | accenti sull'ultimo sedicesimo; legato; due risposte all'ottava |
| 7, 8, 9 | salita | ottava su metà dei controtempi; su tutti; picco |

Tutte le linee hanno tonica Do e cominciano con un C3 accentato: il passaggio da un pattern o da un preset all'altro ha sempre lo stesso punto d'appoggio. La sorgente è una sola, `web/js/presets.js`. Lo script `generate-presets.mjs` ne ricava `Source/Presets.h`, che non va modificato a mano. Un test fallisce se i due file non coincidono.

### Stato salvato

**Nel plugin** la DAW salva lo stato dentro la sessione. È un documento XML con i valori dei parametri, i 9 pattern, pattern corrente, preset, timbro, risoluzione, larghezza della finestra e il numero `stateVersion`, oggi 2.

Il plugin legge anche gli stati della versione 1. In quel caso recupera pattern e parametri, ma mostra "Custom" come nome del preset, perché l'elenco dei preset era diverso. I parametri che mancano in un vecchio stato prendono il valore iniziale. La catena, la tonalità e la scala del piano roll non vengono salvate.

**Nel browser** la web app salva da sola in `localStorage` e alla riapertura riparte da lì. Salva parametri, 9 pattern, preset e risoluzione, anche qui con un formato versione 2 e la lettura della versione 1. PLAY e MIDI mode non vengono salvati: la pagina si riapre sempre ferma.

**La libreria personale**, nella scheda Preset, conserva coppie pattern e suono con un nome. Usa la memoria locale della pagina anche nel plugin, quindi non viaggia con la sessione della DAW.

## 8. Interfaccia e interazione

### Le cinque schede

| Scheda | Contenuto | Momento d'uso |
|---|---|---|
| Synth | trasporto, tempo, pattern, sei manopole, display, uscita, striscia dei 16 step | suonare |
| Sequencer | piano roll, scala, shuffle, Random, Clear, risoluzione | scrivere |
| FX | delay, riverbero, distorsione, chorus | rifinire |
| Preset | preset di fabbrica, timbri, libreria personale | scegliere |
| Settings | tempo con TAP, modalità, shuffle, oscillatore, stato del motore, istruzioni | impostare |

La scheda Synth contiene tutto ciò che serve a suonare dal vivo. Lo stesso controllo può comparire in più schede: ogni copia mostra sempre lo stesso valore, perché tutte leggono la stessa variabile.

### Manopole

Con un mouse ruotare una manopola è scomodo e impreciso, quindi qui si trascina in verticale.

- 150 pixel di schermo coprono l'intera corsa. Il movimento è relativo: cliccare non fa saltare il valore.
- Con Maiusc la regolazione è dieci volte più fine; un doppio clic torna al valore iniziale.
- Il puntatore resta agganciato anche se esce dalla manopola. Mouse, penna e dito seguono lo stesso codice.
- L'indicatore ruota di 270 gradi, da -135 a +135. Il valore si legge in tre modi: posizione dell'indicatore, arco luminoso, numero.
- Cutoff e Decay hanno una scala curva, che dà più spazio ai valori bassi.

Le manopole sono elementi HTML disegnati in CSS; JavaScript imposta solo il valore (`--v`) e la rotazione dell'indicatore. Tre finiture ne segnalano il ruolo: zigrinata scura per la voce, alluminio tornito e più grande per il controllo principale di ogni effetto, liscia scura per i controlli secondari.

### Altri controlli

- **Fader del volume.** È assoluto: il cursore va dove si tocca, perché la sua posizione è il valore.
- **Rotella del tempo.** 3 pixel per ogni BPM. In alternativa si digita il numero, si usano i tasti più e meno o TAP TEMPO, che fa la media degli ultimi quattro tocchi.
- **Striscia dei 16 step.** Il pad accende lo step; i due segni sotto attivano accento e slide.
- **Piano roll.** Un clic scrive una nota, un clic sulla stessa nota la cancella, trascinando si scrive o si cancella in serie. Il primo tocco decide quale dei due.

### Il piano roll e la scala

Di base le righe non sono i dodici semitoni ma i gradi della scala scelta, più l'ottava. Chi non conosce la teoria può disegnare liberamente e resta dentro la scala. Sono disponibili minore, frigia, minore armonica, pentatonica, maggiore e cromatica; un interruttore disattiva la scala.

Una nota fuori scala, per esempio arrivata da un preset, non viene corretta: appare color ambra sulla riga più vicina. Una nota fuori dall'ottava visibile è indicata da una freccia sul bordo. L'ottava si cambia con la rotella del mouse o trascinando la tastiera a sinistra.

### Stati e feedback

| Stato | Segnale |
|---|---|
| attivo | verde pieno |
| in attesa (pattern in coda, PLAY armato) | lampeggio |
| parte di una catena | spia ambra |
| effetto spento | display oscurato, manopole desaturate |
| tempo deciso dalla DAW | controlli del tempo attenuati e bloccati |
| livello troppo alto | spia rossa, accesa per 2 secondi |

Oscilloscopio e VU meter mostrano il segnale reale in uscita, in entrambe le versioni.

### Adattamento allo schermo

Il pannello è progettato a 1160 x 700 pixel e viene scalato intero, senza ridisporre gli elementi: il progetto imita un oggetto fisico, e in un oggetto fisico manopole, incisioni e display non cambiano posto. La finestra del plugin si ridimensiona da 870 a 2320 pixel di larghezza, a proporzioni fisse, e ricorda la misura. Nel browser la scala arriva al massimo a 1.5, oltre la quale le texture si ammorbidiscono. Su uno schermo verticale troppo stretto la pagina chiede di girare il dispositivo. Con il tocco, i bersagli più piccoli si allargano.

## 9. Design system

L'estetica è quella di uno strumento da laboratorio: pannello avorio, telaio scuro, display a fosfori verdi. Il verde acido è riservato a ciò che è acceso, misurato o modificabile. I valori sono in `web/css/base.css`. I nomi con due trattini sono variabili CSS.

### Colori

| Nome | Valore | Uso |
|---|---|---|
| `--acid`, `--lcd-green` | `#66f50e` | verde principale: archi, spie, elementi attivi, testo dei display |
| `--acid-hi` | `#b4fa86` | luci e indicatori |
| `--acid-mid` | `#52cf0b` | parte bassa dei tasti attivi |
| `--acid-dark` | `#347c0b` | testo verde su fondo chiaro |
| `--acid-deep` | `#173b05` | testo su fondo verde |
| `--text` | `#1a1a18` | testo principale |
| `--text-mid` | `#4a4a48` | testo secondario |
| `--text-dim` | `#7a7a78` | note e suggerimenti |
| `--panel-shad` | `#c9cac3` | linee di separazione |
| senza nome | `#eeefe9`, `#090d0c` | pannello sotto la texture, sfondo della pagina |

Il piano roll, l'oscilloscopio e diversi bagliori usano un secondo verde, `#88ff00`, scritto direttamente nel codice. Le eccezioni sono ambra (catena, note fuori scala) e rosso (Clear, picco, lancetta del VU).

### Tipografia

Un solo carattere, IBM Plex Mono, incluso nel progetto nei pesi 300, 400, 500 e 600. È a larghezza fissa, quindi i numeri non si spostano mentre cambiano. Piano roll e tastiera usano il monospace di sistema. Le misure sono riferite al pannello a 1160 pixel.

| Elemento | Dimensione | Peso | Spaziatura |
|---|---|---|---|
| BPM in Settings, in Synth | 31 px, 25 px | 600 | 0.5 px, 1 px |
| Valore grande nei display | 19 px | 600 | 0.5 px |
| Valori sul display centrale | 12 px | 600 | nessuna |
| Nome dell'effetto | 12 px | 700 | 2.8 px |
| Titolo di sezione | 9 px | 700 | 3.2 px |
| Schede di navigazione | 8 px | 600 | 1.8 px |
| Etichetta di manopola | 7 px | 600 | 1.3 px |
| Valore di manopola (Synth) | 7 px | 400 | nessuna |

Etichette e titoli sono in maiuscolo spaziato, come le serigrafie sugli strumenti. Il peso 700 non è fra quelli inclusi: il browser usa il 600.

### Materiali e movimento

Tre texture danno la materia: pannello avorio, telaio scuro, plastica dei tasti. La luce viene sempre dall'alto: filo chiaro sul bordo superiore e ombra sotto per ciò che sporge, il contrario per ciò che è incassato. Un tasto premuto scende di un pixel.

Le animazioni sono poche e segnalano uno stato: lampeggio delle attese, pulsazione della spia di marcia, lancetta del VU. Le transizioni dei controlli durano al massimo un quarto di secondo. Con l'opzione di sistema "riduci movimento" si fermano il lampeggio dei tasti pattern nella scheda Sequencer e le transizioni dei pad.

## 10. Build, test e pubblicazione

```bash
cmake -B build -G Ninja -DCMAKE_BUILD_TYPE=Release && cmake --build build   # plugin e app
node scripts/serve.js          # web app in locale, http://127.0.0.1:8777
scripts/deploy-web.sh          # pubblica la web app; --dry-run controlla soltanto
```

**Plugin e app.** JUCE viene scaricato in automatico. I file finiscono in `build/AcidLab_artefacts/Release/`. La build copia i plugin nelle cartelle dell'utente; `-DACIDLAB_INSTALL=OFF` lo evita. Su Windows serve anche il pacchetto NuGet WebView2. La pagina entra nel plugin durante la compilazione: dopo una modifica in `web/` bisogna rilanciare `cmake --build build`.

**Web app.** Non ha passo di build. Un push su GitHub non aggiorna il sito. Lo script controlla che ogni file citato esista, pubblica sui due progetti Vercel (`acidlab` e `303-meow`) e confronta ciò che è online con i file locali.

### Test

```bash
ctest --test-dir build --output-on-failure
cd tests/ui && npm install && npm test
```

| Test | Cosa verifica |
|---|---|
| `dsp` | motore: intonazione, slide, stabilità fino a 192 kHz. Sequencer: precisione, shuffle, posizione della DAW, loop, coda e catena. Plugin: trasporto, MIDI, stato salvato, preset, effetti, uso concorrente |
| `editor` | apre la finestra vera con la WebView di sistema e controlla che pagina e plugin si parlino |
| `presets` | `Presets.h` corrisponde a `presets.js` |
| `parity` | il motore C++ e quello JavaScript producono lo stesso suono |
| `tests/ui` | 22 prove della pagina in Chrome, come web app e con un finto host JUCE |

Il test `parity` suona per 4 secondi il primo pattern dei sei preset con i due motori, senza effetti, e confronta i campioni. La differenza deve restare almeno 40 dB sotto il segnale. I valori misurati vanno da -44 a -138 dB. Su GitHub ogni push su `main` e ogni pull request compila su macOS e Windows ed esegue solo `dsp` e `presets`. Gli altri test si lanciano a mano.

## 11. Dove mettere le mani

| Per cambiare | File | Attenzione a |
|---|---|---|
| Un colore o un testo | `web/css/`, `web/index.html` | la modifica vale per web e plugin |
| Un preset | `web/js/presets.js` | poi `node scripts/generate-presets.mjs` |
| Il suono della voce | `Source/Synth/` e `web/js/tb303-dsp.js` | vanno cambiati insieme, poi `parity` |
| Un effetto | `updateEffects` in `PluginProcessor.cpp` e `buildFx`, `applyFx` in `backend-web.js` | nessun test confronta i due |
| Un parametro nuovo | `Parameters.h` e `params.js`, più l'uso nei due motori | aggiornare anche `tests/ui/juce-stub.js` |
| Una funzione nativa nuova | `makeOptions` in `PluginEditor.cpp` e `backend-juce.js` | stesso metodo anche in `backend-web.js` |
| Il formato dello stato | `getStateInformation`, `setStateInformation` | alzare `kStateVersion` e continuare a leggere le versioni vecchie |
| Il numero di versione | `CMakeLists.txt` e tre punti di `index.html` | non sono collegati fra loro |

I codici del plugin in `CMakeLists.txt` (`Manu`, `Tb03`) non vanno cambiati: le DAW li usano per riconoscerlo nelle sessioni salvate.

## 12. Limiti noti

**Accessibilità.**

- Manopole, fader e rotella si usano solo con il puntatore: non si raggiungono da tastiera e un lettore di schermo non ne legge il valore.
- Molti testi misurano fra 6 e 9 pixel a scala 1. Ingrandire la finestra aiuta.
- Alcuni contrasti sono sotto la soglia WCAG AA di 4.5:1. Calcolati sui colori di fondo, senza texture: etichette spente dei display circa 2.2:1, note in `--text-dim` sul pannello circa 3.7:1. I valori dei display superano 13:1.

**Interazione.** L'interfaccia non ha un comando Annulla e mescola termini inglesi e italiani.

**Suono.** Delay e chorus sono uguali sui due canali: l'ampiezza stereo viene solo dal riverbero.

**Differenze fra web e plugin.**

- Se si crea una catena a sequencer fermo, il plugin la conserva per l'avvio successivo; la web app passa soltanto al primo pattern.

## 13. Per la presentazione

### Punti chiave

1. **Una sola interfaccia per tre prodotti.** Plugin, app e sito usano gli stessi file. Una correzione grafica si fa una volta.
2. **Il prototipo è diventato il prodotto.** Il lavoro di design in HTML e CSS arriva all'utente senza essere ridisegnato in C++.
3. **Design e suono sono separati.** L'interfaccia mostra lo stato e manda gesti; il motore suona anche senza finestra.
4. **Il linguaggio fisico ha una funzione.** Finiture, luce e incassi distinguono ciò che si tocca da ciò che si legge.
5. **La scala aiuta chi non sa la teoria.** Il piano roll mostra solo le note della scala e segnala le altre senza cancellarle.
6. **Gli stati di attesa sono visibili.** "Armed" e il lampeggio della coda spiegano perché un comando non ha ancora effetto.
7. **La qualità è verificata.** I due motori sono confrontati campione per campione e l'interfaccia è provata in un browser reale.

### Dimostrazione suggerita

Lo schema della sezione 4, semplificato, basta per spiegare l'architettura in una sola immagine. Poi:

1. Nella web app premere PLAY, muovere Cutoff e Resonance, poi scegliere un altro pattern: il tasto lampeggia ed entra a fine giro.
2. Trascinare su tre tasti per creare una catena. Disegnare nel piano roll e cambiare scala.
3. Aprire il plugin in una DAW: stessa interfaccia, stato "Armed", poi avviare il trasporto.
4. Automatizzare Cutoff dalla DAW: la manopola si muove da sola.

### Domande possibili

**Perché imitare un oggetto fisico invece di un'interfaccia piatta?**
Chi usa questi strumenti conosce già il gesto: manopole per il suono, tasti per i pattern, sedici pulsanti per il ritmo. L'aspetto fisico richiama quel sapere e distingue i controlli dai display. Dove l'oggetto reale era scomodo, il progetto se ne allontana: il TB-303 non aveva un piano roll.

**Che cosa è ripreso dal TB-303 e che cosa è nuovo?**
Sono ripresi la struttura della voce, i sedici step, l'accento e lo slide. Sono aggiunti il sub, gli effetti, il piano roll con le scale, le variazioni ordinate per energia e la catena con un solo gesto.

**Suona identico all'originale?**
No, e non è questo l'obiettivo. È un modello ispirato al TB-303, con semplificazioni dichiarate nella sezione 5. Non è stato confrontato con misure su un'unità hardware.

**Web e plugin suonano uguali?**
La voce sì, entro la tolleranza del test. Gli effetti no, perché sono costruiti con mezzi diversi.

**L'interfaccia web rallenta l'audio?**
L'audio gira in un thread separato e non aspetta mai la pagina. Nel plugin la pagina riceve aggiornamenti 30 volte al secondo. Se la finestra è chiusa, il suono continua.

**Perché JUCE?**
Gestisce i formati VST3 e AU, i parametri, il salvataggio e la WebView con un solo codice per macOS e Windows.

**Che cosa faresti dopo?**
Prima l'accessibilità: manopole da tastiera, contrasto delle etichette, testi più grandi. Poi il comando Annulla e il MIDI nella web app.

AcidLab non è affiliato a Roland. Il nome TB-303 è usato solo per descrivere lo strumento a cui il progetto si ispira.
