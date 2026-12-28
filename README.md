# SiK.os

Le studio des zicos (avant : Multipiste).

Enregistreur 8 pistes pour guitare, dans le navigateur (Chrome ou Edge sur PC), installable comme une application.

- Entrée guitare par la carte son, choix de l'entrée (1, 2 ou les deux), du niveau et de la sortie audio.
- 8 pistes : armement, Mute, Solo, volume, panoramique ; prises en forme d'onde, déplaçables, calées sur la grille.
- Type de piste : guitare (mono) ou batterie électronique / clavier (stéréo : entrée 1 = gauche, entrée 2 = droite, ou les 2 canaux USB du module).
- Effets par piste : compresseur, overdrive, 7 amplis et 69 baffles, phaser, chorus, delay (calable sur le tempo), envoi de réverb.
- Boîte à rythmes : 16 pads avec tes propres samples, explorateur avec pré-écoute, contrôleur MIDI (Akai MPC Studio mk2), séquenceur, recalage et swing, kits.
- Transport : lecture, enregistrement avec compensation de latence, métronome, décompte, tempo et mesure.
- Console de mixage avec faders, vumètres et Master ; mastering (égaliseur, compresseur, gain, limiteur).
- Export du mixage en WAV ou en MP3, pistes séparées en WAV 24 bits ; plusieurs morceaux et fichiers de projet .sikos (les anciens .multipiste s'ouvrent aussi).

Raccourcis : Espace lecture/stop · R enregistrer · Début retour au début · C métronome · Suppr effacer la prise · Tab console.

## Crédits

IR de baffles (`public/ir`) : Darwin's Cat, [darwinscat.com](https://darwinscat.com/audio-tools/guitar-cab-builder), licence [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) (voir `public/ir/LICENSE.txt`).

Réverbs (`public/rev`) : salles de l'[OpenAIR](https://www.openair.hosted.york.ac.uk/) (Université de York) via [Reverb.js](https://github.com/andigamesandmusic/reverb.js) — domaine public, CC BY ou CC BY-SA selon le fichier ; ressorts d'[Adventure Kid](https://www.adventurekid.se/akrt/free-reverb-impulse-responses/), CC BY 4.0. Détail dans `public/rev/LICENSE.txt`.

Encodage MP3 : [lamejs](https://github.com/zhuker/lamejs) (portage JavaScript de LAME), via `@breezystack/lamejs`, licence LGPL-3.0, chargé seulement au moment d'un export MP3.

Les modèles d'amplis sont des simulations inspirées d'amplis connus ; les noms de marques citent seulement l'inspiration.
