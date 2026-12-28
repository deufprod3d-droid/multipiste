# SiK.os : la vraie application Windows (plan de travail)

Ce fichier sert de point de départ à la conversation Claude sur le PC.
Il ne change rien au site : la branche `claude/natif` ne déclenche aucune mise en ligne
(le site se met à jour seulement depuis `claude/multipiste`).

## Le but

Faire de SiK.os une vraie application Windows, avec :

- **ASIO** : la latence la plus basse (5 à 10 ms au lieu d'environ 40) ;
- **plugins VST3** : emplacements d'effets sur chaque piste, fenêtre du plugin, réglages gardés dans le morceau ;
- **plusieurs entrées enregistrées en même temps** (si la carte son en a plusieurs).

## Le choix technique

- **Garder l'interface React actuelle** (pistes, console, pédales, pads, mode d'emploi), affichée dans une fenêtre
  **JUCE** (`WebBrowserComponent`, WebView2 sous Windows) : on ne redessine rien.
- **Remplacer seulement le moteur audio** (`src/engine.js`) par un moteur **C++ JUCE**.
- **Un aiguillage au démarrage** : dans l'application native, l'interface parle au moteur C++ ;
  sur le site, elle garde le moteur du navigateur. C'est la seule modification du code existant.
- Les fichiers **.sikos** restent compatibles entre le site et l'application, dans les deux sens.
- Le code natif va dans un nouveau dossier (par exemple `native/`), à côté du code actuel.
- Licences : JUCE (AGPLv3 pour un projet ouvert), SDK VST3 et ASIO de Steinberg : gratuits pour ce projet.

## Le matériel de l'utilisateur

- Carte son **Behringer U-Phoria UM2** : guitare sur l'**entrée 2 (INST)**, Direct Monitor éteint,
  gain réglé sur la carte. Sous Windows, elle apparaît comme « USB Audio CODEC ».
- Guitares : Ibanez AEWC621 (électro-acoustique) et Ibanez Gio GRGR330EX (électrique).
- Contrôleur **Akai MPC Studio mk2** (pads).
- L'utilisateur est débutant et non technique : explications simples, en français, étape par étape.

## Les étapes (environ 6 à 9 séances sur le PC)

1. **Fondations** : vérifier les outils (Visual Studio 2022 Community avec « Développement Desktop en C++ »,
   CMake, Git) ; créer le projet JUCE avec CMake ; faire sortir un premier son en ASIO sur l'UM2.
2. **Moteur audio** : choix de la carte son (ASIO, WASAPI), enregistrement, lecture des pistes, métronome,
   compensation de latence.
3. **Les sons** : 7 amplis (tone stack, saturation), 80 baffles (convolution), 14 pédales, bus Réverb et Delay,
   mastering, pads et séquenceur, MIDI et contrôleur MPC.
4. **Plugins VST3** : recherche des plugins installés, emplacements d'effets, fenêtre du plugin,
   réglages enregistrés dans le morceau.
5. **Brancher l'interface** : l'interface React reliée au moteur C++ ; fichiers .sikos ; export WAV et MP3.
6. **Finition** : tests sur le PC avec l'UM2, corrections, installeur.

## Pour démarrer la séance

Commencer par l'étape 1 : vérifier les outils installés et guider l'installation de ce qui manque,
créer le projet JUCE, puis faire sortir un premier son en ASIO sur la Behringer UM2.
Tout le travail se fait sur la branche `claude/natif`, sans toucher au site.
