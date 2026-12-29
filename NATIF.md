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

## Où on en est (étape 1)

Le projet de l'étape 1 est prêt dans `native/` : un **banc d'essai audio** (JUCE 8.0.15, C++17).

- choix du pilote (ASIO ou Windows Audio), de la carte son, de la fréquence et du tampon ;
- vumètres d'entrée et de sortie, « M'entendre jouer » (guitare en direct), « Tester le son » (accord) ;
- latence aller-retour affichée en millisecondes.

Vérifié : le code compile sans erreur et l'application s'ouvre (test sous Linux, sans carte son).
GitHub fabrique aussi le .exe Windows avec ASIO à chaque envoi sur `claude/natif`
(workflow `.github/workflows/natif.yml`, téléchargement sur la page « Releases », version `natif-test`).

## Compiler sur le PC (Windows)

Outils : **Visual Studio Community** — sur le PC de l'utilisateur c'est la **version 18 (Visual Studio 2026)**, avec la
charge de travail « Développement Desktop en C++ » — et **CMake 4.2 ou plus récent** (installeur « Windows x64 Installer »
sur cmake.org, cocher « Add CMake to the system PATH »), qui connaît Visual Studio 2026. JUCE se télécharge tout seul.

SDK ASIO : télécharger le zip sur https://www.steinberg.net/asiosdk et l'extraire, par exemple dans
`C:\SDK` : sur le PC de l'utilisateur, il est dans **`C:\SDK\ASIOSDK`** (le dossier doit contenir `common\iasiodrv.h`). Sans lui, l'application marche quand même,
mais seulement en Windows Audio.

Dans le dossier du projet (PowerShell) :

```
cmake -S native -B build -A x64 -DSIKOS_ASIO_SDK=C:/SDK/ASIOSDK
cmake --build build --config Release --parallel
.\build\SiKosNatif_artefacts\Release\SiKos.exe
```

Sans `-G`, CMake prend tout seul le Visual Studio le plus récent installé (2026 ici).
Le message « SiK.os : ASIO = 1 » pendant la première commande confirme que l'ASIO est bien pris en compte.
Vérifier les versions : `cmake --version` (4.2 ou plus) dans PowerShell.

Si le pilote ASIO de Behringer n'apparaît pas ou craque : installer **ASIO4ALL** (gratuit), ou utiliser Windows Audio.

## Résultat de l'étape 1 (sur le PC de l'utilisateur)

- Le projet est dans **`C:\SiKos-natif`** (clone de la branche `claude/natif`). Commandes à lancer dans
  « Developer PowerShell for VS 2026 » : voir « Compiler sur le PC » ; le SDK ASIO est dans `C:/SDK/ASIOSDK`.
- Compilation réussie avec Visual Studio 2026 (MSVC 19.52), **« SiK.os : ASIO = 1 »**.
- SiKos.exe s'ouvre, trouve la UM2 (« USB Audio CODEC ») et **la guitare passe en direct** : ça fonctionne.
- Windows Audio, 48 kHz, tampon 480 : latence aller-retour d'environ 30 ms. À faire : essayer ASIO
  (pilote Behringer ou ASIO4ALL) et Windows Audio en mode exclusif ou faible latence, pour descendre vers 5 à 10 ms.

Prochaine étape : **étape 2, le moteur audio** (enregistrement, lecture des pistes, métronome, compensation de latence).
