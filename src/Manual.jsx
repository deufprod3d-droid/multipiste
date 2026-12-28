// Mode d'emploi de SiK.os : captures annotées et explications, fonction par fonction
import { useRef } from 'react';

const img = (n) => 'manual/' + n + '.webp';
const WHERE = location.protocol === 'app:' ? 'sur ton PC' : 'dans ton navigateur';
// taille des captures : la place est réservée avant leur chargement (sinon le sommaire viserait à côté)
const SIZES = { audio: [560, 769], clipbar: [1290, 74], console: [1203, 754], export: [560, 320], fxcol: [256, 760], fxview: [1516, 1184], mastering: [204, 431], overview: [1560, 900], pads: [1240, 743], songs: [640, 260], sons: [280, 754], stems: [560, 461], tracks: [1274, 234], transport: [1560, 124] };

function Fig({ name, alt, legend, wide = true }) {
  return (
    <figure className={'man-fig' + (wide ? '' : ' narrow')}>
      <img src={img(name)} alt={alt} width={SIZES[name][0]} height={SIZES[name][1]} loading="lazy" />
      {legend && (
        <ol className="man-legend">
          {legend.map((l, i) => {
            const [t, d] = Array.isArray(l) ? l : [l, null];
            return <li key={i}><b>{t}</b>{d && <span> — {d}</span>}</li>;
          })}
        </ol>
      )}
    </figure>
  );
}
const Tip = ({ children }) => <p className="man-tip"><b>Astuce</b> {children}</p>;
const Kbd = ({ children }) => <kbd>{children}</kbd>;

const SECTIONS = [
  {
    id: 'vue', title: 'Vue d’ensemble',
    body: () => (
      <>
        <p className="man-lead">SiK.os, le studio des zicos, est un studio d’enregistrement 8 pistes pour ta guitare, {WHERE}. Il enregistre le son direct de ta guitare et applique les amplis et les effets à l’écoute : tu peux donc tout changer après coup, sans rejouer.</p>
        <Fig name="overview" alt="Vue d’ensemble de SiK.os" />
        <ul className="man-list">
          <li><b>En haut</b> : la barre de transport (lecture, enregistrement, tempo, métronome) et les menus.</li>
          <li><b>À gauche</b> : le pédalier de la piste choisie, de haut en bas dans l’ordre du signal, avec la tête d’ampli au milieu.</li>
          <li><b>Au centre</b> : l’arrangement — tes 8 pistes et leurs prises, sur une règle en mesures.</li>
          <li><b>En bas</b> : la console de mixage (faders, envois, bus, master et mastering).</li>
        </ul>
      </>
    ),
  },
  {
    id: 'demarrage', title: 'Démarrage rapide : ta première prise',
    body: () => (
      <ol className="man-steps">
        <li><b>Branche ta guitare</b> dans l’entrée instrument de ta carte son (sur l’UM2 : l’entrée 2, marquée INST), et ton casque sur la carte son.</li>
        <li>Clique sur <b>Réglages audio</b>, puis sur <b>Brancher ma guitare</b>. Choisis ta carte son en entrée <i>et</i> en sortie, puis <b>Tester le son</b>.</li>
        <li>La piste 1 est déjà <b>armée</b> (bouton ● rouge). Choisis un ampli et des pédales dans la colonne de gauche.</li>
        <li>Appuie sur <Kbd>R</Kbd> (ou ●). Le métronome compte une mesure (1-2-3-4), puis l’enregistrement démarre : joue !</li>
        <li>Appuie sur <Kbd>Espace</Kbd> pour arrêter, puis <Kbd>Début</Kbd> et <Kbd>Espace</Kbd> pour réécouter. Ton morceau est sauvegardé tout seul.</li>
      </ol>
    ),
  },
  {
    id: 'audio', title: 'Réglages audio',
    body: () => (
      <>
        <p>La fenêtre où tu relies SiK.os à ta carte son. L’app se souvient de tes choix : à chaque ouverture, il suffit de cliquer sur <b>Brancher ma guitare</b>.</p>
        <Fig name="audio" alt="Réglages audio" wide={false} legend={[
          ['Entrée', 'ta carte son, ou le module de ta batterie électronique branché en USB'],
          ['Brancher ma guitare', 'ouvre l’entrée (le navigateur demande l’autorisation du « micro » : accepte)'],
          ['Entrée 1 / Entrée 2 / Les deux', 'l’entrée où est branchée ta guitare. Choisis la bonne : l’entrée vide n’ajoute que du souffle'],
          ['Niveau d’entrée', 'à laisser vers 0 dB : règle plutôt le bouton GAIN de ta carte son'],
          ['Vumètre d’entrée', 'gratte fort : la barre doit monter haut sans devenir rouge'],
          ['Mesurer le souffle', 'sans jouer : l’app te dit d’où il vient et peut régler le Noise Gate de tes pistes'],
          ['Sortie du son', 'choisis ta carte son pour entendre dans le casque branché dessus'],
          ['Tester le son', 'joue un petit accord : si tu ne l’entends pas, change la sortie'],
          ['M’entendre jouer', 'tu entends ta guitare avec les effets de la piste armée'],
          ['M’entendre aussi pendant la lecture', 'pour jouer par-dessus tes pistes sans enregistrer (décoché : pas de souffle en lecture)'],
        ]} />
        <Tip>Éteins le bouton <b>Direct Monitor</b> de ta carte son : sinon tu entends ta guitare sans effet par-dessus le son de l’app.</Tip>
      </>
    ),
  },
  {
    id: 'transport', title: 'La barre de transport',
    body: () => (
      <>
        <Fig name="transport" alt="Barre de transport" legend={[
          ['Nom du morceau', 'clique pour le renommer'],
          ['Retour au début', <Kbd key="k">Début</Kbd>],
          ['Stop', null],
          ['Lecture / stop', <Kbd key="k">Espace</Kbd>],
          ['Enregistrer', <><Kbd>R</Kbd> — sur la piste armée</>],
          ['Position', 'mesure . temps (et le temps en minutes à côté)'],
          ['Tempo', 'en battements par minute (40 à 240) : − / + ou tape la valeur'],
          ['Signature', 'de 2/4 à 12/8 : la grille, le métronome et le décompte suivent tout seuls. En /8, le tempo compte les croches'],
          ['Boucle', <><Kbd>L</Kbd> — rejoue la zone bleue de la règle sans fin</>],
          ['Métronome', <><Kbd>C</Kbd> — le clic n’est jamais dans l’export</>],
          ['Décompte 1-2-3-4', 'une mesure de clic avant chaque prise'],
          ['Grille', 'aimant : les prises se collent aux temps, aux bords de la boucle et aux autres prises'],
          ['Vues', <>Arrangement, Console, Effets — <Kbd>Tab</Kbd> pour passer de l’une à l’autre</>],
          ['Console en bas', 'affiche ou cache la console sous les pistes'],
          ['Réglages audio', 'le point vert indique que la guitare est branchée'],
          ['Mastering', 'ouvre la console, à côté du master'],
          ['Exporter', 'le mixage complet en WAV ou en MP3'],
          ['Pistes', 'un fichier WAV par piste, rangés dans un dossier'],
          ['Morceaux', 'la liste de tes morceaux'],
          ['Ouvrir', <><Kbd>Ctrl</Kbd>+<Kbd>O</Kbd> — un fichier .sikos (ou un ancien .multipiste)</>],
          ['Enregistrer', <><Kbd>Ctrl</Kbd>+<Kbd>S</Kbd> — une copie complète du projet sur ton PC</>],
        ]} />
      </>
    ),
  },
  {
    id: 'pistes', title: 'Les pistes et l’arrangement',
    body: () => (
      <>
        <Fig name="tracks" alt="Pistes et arrangement" legend={[
          ['Nom de la piste', 'clic pour renommer · double-clic sur l’en-tête : ouvre la vue Effets'],
          ['Armer ●', 'la piste qui enregistre (une seule à la fois)'],
          ['M — Muet', 'coupe la piste'],
          ['S — Solo', 'n’écoute que les pistes en solo'],
          ['A — Automation', '1er clic : courbe de volume · 2e clic : panoramique · 3e : masquer'],
          ['W — Écrire', 'pendant la lecture, tes mouvements de fader sont enregistrés'],
          ['ST', 'piste stéréo (batterie électronique, clavier…)'],
          ['Volume de la piste', 'aussi réglable dans la console'],
          ['Zone de boucle', 'glisse pour la créer, tire ses bords, déplace-la'],
          ['Règle', 'clic : place le curseur de lecture'],
          ['Prise', 'clic : la choisir · glisser : la déplacer'],
          ['Poignées', 'bords : raccourcir la prise · petits carrés blancs : fondus'],
          ['Point d’automation', 'clic : ajouter · glisser : déplacer · double-clic : effacer'],
          ['Curseur de lecture', null],
        ]} />
        <Tip>Le <b>zoom</b> (en haut à gauche de la règle) rapproche ou éloigne la vue. Glisse sur une zone vide des pistes pour sélectionner plusieurs prises d’un rectangle.</Tip>
      </>
    ),
  },
  {
    id: 'prises', title: 'Éditer les prises',
    body: () => (
      <>
        <p>Quand une prise est choisie (cadre blanc), la barre du bas donne ses outils :</p>
        <Fig name="clipbar" alt="Outils de la prise" legend={[
          ['Couper en deux', <><Kbd>X</Kbd> — au niveau du curseur</>],
          ['Dupliquer', <><Kbd>Ctrl</Kbd>+<Kbd>D</Kbd> — la copie démarre au début de la mesure suivante (grille allumée)</>],
          ['Boucler sur la prise', 'cale la boucle exactement sur elle'],
          ['Copier', <><Kbd>Ctrl</Kbd>+<Kbd>C</Kbd></>],
          ['Coller au curseur', <><Kbd>Ctrl</Kbd>+<Kbd>V</Kbd></>],
          ['Volume de la prise', 'de −24 à +12 dB, sans toucher au fader de la piste'],
          ['Fondus d’entrée et de sortie', 'en secondes (aussi avec les carrés blancs sur la prise)'],
          ['Effacer', <Kbd key="k">Suppr</Kbd>],
        ]} />
        <h4>Plusieurs prises à la fois</h4>
        <ul className="man-list">
          <li><b>Rectangle</b> : glisse sur une zone vide des pistes. <Kbd>Ctrl</Kbd>+clic ajoute ou retire une prise, <Kbd>Ctrl</Kbd>+<Kbd>A</Kbd> prend tout, <Kbd>Échap</Kbd> désélectionne.</li>
          <li><Kbd>Ctrl</Kbd>+<Kbd>D</Kbd> recopie tout le bloc à la suite ; <Kbd>Ctrl</Kbd>+<Kbd>C</Kbd> (ou <Kbd>Ctrl</Kbd>+<Kbd>X</Kbd> pour l’enlever) puis <Kbd>Ctrl</Kbd>+<Kbd>V</Kbd> le colle au curseur, même dans un autre morceau. Chaque prise garde sa piste et son écart avec les autres.</li>
          <li>Glisser une prise du groupe déplace tout le groupe.</li>
          <li><b>Aimant</b> : avec <b>Grille</b> allumée, une prise déplacée ou étirée se colle au début et à la fin de la boucle, aux autres prises et au curseur. Garde <Kbd>Alt</Kbd> enfoncé pour la placer librement.</li>
          <li>Deux prises qui se chevauchent se fondent automatiquement l’une dans l’autre. Si l’une est posée entièrement sur l’autre, tu entends les deux ensemble.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'boucle', title: 'La boucle',
    body: () => (
      <>
        <p>La bande fine au-dessus des numéros de mesure définit la zone de boucle (bleue quand elle est active).</p>
        <ul className="man-list">
          <li><b>Créer</b> : glisse dans une partie vide de la bande. <b>Ajuster</b> : tire ses bords. <b>Déplacer</b> : glisse la zone.</li>
          <li><Kbd>L</Kbd> ou le bouton <b>Boucle</b> l’allume et l’éteint ; toucher à la zone l’allume.</li>
          <li>La lecture repart au début de la zone sans coupure ; le métronome et l’automation restent calés.</li>
          <li>La boucle ne s’applique qu’à la lecture : pendant l’enregistrement, la lecture continue tout droit.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'automation', title: 'L’automation',
    body: () => (
      <ul className="man-list">
        <li>Le bouton <b>A</b> d’une piste affiche sa courbe de <b>volume</b> (2e clic : <b>panoramique</b>).</li>
        <li><b>Dessiner</b> : clic sur la courbe pour ajouter un point, glisser pour le déplacer, double-clic pour l’effacer. Pendant la lecture, le réglage suit la courbe tout seul.</li>
        <li><b>Écrire en direct</b> : allume <b>W</b>, lance la lecture et bouge le fader (ou le volume de la piste) : tes mouvements deviennent des points. Éteins W pour réécouter.</li>
      </ul>
    ),
  },
  {
    id: 'effets', title: 'Le pédalier de la piste',
    body: () => (
      <>
        <div className="man-cols">
          <Fig name="fxcol" alt="Colonne d’effets" wide={false} legend={[
            ['Type de piste', 'Guitare (mono, avec ampli), Batterie électronique ou Clavier (stéréo)'],
            ['Familles d’effets', 'la couleur de l’étiquette de chaque pédale'],
            ['Accordeur', 'allume-le : il affiche la note et coupe le son pendant que tu accordes'],
            ['Potards', 'glisse vers le haut ou le bas · clic puis molette : pas à pas · double-clic : valeur de départ'],
            ['Footswitch', 'allume ou coupe la pédale'],
            ['LED', 'allumée : la pédale est active'],
          ]} />
          <div>
            <p>Les pédales sont dans l’ordre du signal, de haut en bas :</p>
            <table className="man-table">
              <tbody>
                <tr><th colSpan={2}>Avant l’ampli</th></tr>
                <tr><td>Accordeur</td><td>accordeur chromatique, coupe la sortie</td></tr>
                <tr><td className="c-mod">Wah</td><td>Position de la pédale, ou Auto (elle balance seule)</td></tr>
                <tr><td className="c-trt">Sustain</td><td>compresseur : égalise les notes, allonge le son</td></tr>
                <tr><td className="c-mod">Whammy</td><td>une octave ou une quinte au-dessus / en dessous</td></tr>
                <tr><td className="c-sat">Fuzz · Overdrive · Distortion</td><td>du plus gras au plus fort</td></tr>
                <tr><td className="c-trt">Noise Gate</td><td>coupe le souffle quand tu ne joues pas (allumé d’office) ; plus tu montes le Seuil, plus il coupe</td></tr>
                <tr><th colSpan={2}>Ampli et baffle</th></tr>
                <tr><td>7 amplis</td><td>flèches ◀ ▶ pour changer, baffle choisi en dessous (69 réponses de baffles)</td></tr>
                <tr><th colSpan={2}>Après l’ampli</th></tr>
                <tr><td className="c-trt">Égaliseur</td><td>6 curseurs, de 100 Hz à 3,2 kHz (double-clic : 0)</td></tr>
                <tr><td className="c-mod">Phase · Chorus · Trémolo</td><td>les modulations</td></tr>
                <tr><td className="c-spa">Echo</td><td>delay ; 1/4, 1/8… le calent sur le tempo</td></tr>
                <tr><td className="c-spa">Ambiance</td><td>envois vers les bus Réverb et Delay</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </>
    ),
  },
  {
    id: 'vue-effets', title: 'La vue Effets : ampli, baffle et mémoires',
    body: () => (
      <Fig name="fxview" alt="Vue Effets" legend={[
        ['Changer d’ampli', 'flèches ◀ ▶ (ou le menu sous la tête)'],
        ['Potards de l’ampli', 'gain, graves, médiums, aigus, présence, volume'],
        ['Baffle', 'nombre de haut-parleurs et choix de la réponse de baffle'],
        ['Pédales avant l’ampli', 'reliées par leurs câbles, dans l’ordre'],
        ['Pédales après l’ampli', null],
        ['Mémoires 1 à 8', 'case vide : garde les réglages actuels · case pleine : les rappelle · clic droit : efface'],
        ['Niveaux', 'entrée à gauche, sortie de la piste à droite'],
      ]} />
    ),
  },
  {
    id: 'console', title: 'La console et les bus',
    body: () => (
      <>
        <Fig name="console" alt="Console de mixage" legend={[
          ['Effets', 'les effets allumés de la piste'],
          ['Envoi Réverb', 'la part de la piste envoyée au bus Réverb'],
          ['Envoi Delay', 'la part envoyée au bus Delay'],
          ['Panoramique', 'gauche / droite'],
          ['Mute · Solo · Armer', null],
          ['Fader', 'volume de la piste · double-clic : position de départ'],
          ['Vumètre', 'jamais dans le rouge'],
          ['Nom de la piste', null],
          ['Bus Réverb', 'le lieu (salle, église, ressort…) et le volume de retour'],
          ['Bus Delay', 'écho stéréo calé sur le tempo (1/4, 1/8 pointée…) et ses répétitions'],
          ['Master', 'volume général, avec limiteur (et mastering s’il est activé)'],
          ['Mastering', 'voir la section suivante'],
        ]} />
        <Tip>Une seule réverb partagée par toutes les pistes (via les envois) sonne plus naturelle qu’une réverb par piste : c’est la méthode des studios.</Tip>
      </>
    ),
  },
  {
    id: 'mastering', title: 'Le mastering',
    body: () => (
      <div className="man-cols">
        <Fig name="mastering" alt="Mastering" wide={false} legend={[
          ['Activé / Coupé', null],
          ['Réglages tout prêts', 'Aucun, Doux, Rock, Fort'],
          ['Égaliseur', 'graves, médiums, aigus du mixage entier'],
          ['Dynamique', 'compression (soude les pistes), gain (monte le volume), plafond (jamais au-dessus)'],
          ['Mesures', 'puissance du mixage et compression appliquée'],
        ]} />
        <div>
          <p>Le mastering s’applique à tout le mixage, juste avant la sortie et dans l’export.</p>
          <ol className="man-steps">
            <li>Commence par <b>Doux</b> ou <b>Rock</b>.</li>
            <li>Lance la partie la plus forte du morceau et regarde la <b>puissance</b> : un morceau fini tourne autour de −12 à −9 dB.</li>
            <li>Ajuste le <b>Gain</b>. Si le son devient écrasé, baisse la <b>Compression</b>.</li>
          </ol>
        </div>
      </div>
    ),
  },
  {
    id: 'export', title: 'Exporter',
    body: () => (
      <>
        <h4>Le mixage complet</h4>
        <div className="man-cols">
          <Fig name="export" alt="Exporter le mixage" wide={false} legend={[
            ['Format', 'WAV (qualité maximale) ou MP3 (5 à 8 fois plus léger)'],
            ['Qualité MP3', '192, 256 ou 320 kbps (320 = la meilleure)'],
            ['Exporter', 'le fichier arrive dans tes Téléchargements'],
          ]} />
          <p>Le mixage contient toutes les pistes avec leurs effets, l’automation et le mastering — jamais le clic du métronome. L’app retient ton dernier format.</p>
        </div>
        <h4>Les pistes séparées</h4>
        <div className="man-cols">
          <Fig name="stems" alt="Exporter les pistes" wide={false} legend={[
            ['Avec les effets / Son brut', 'brut : le son direct, pour remixer dans un autre logiciel'],
            ['Ajouter le mixage complet', null],
            ['Ajouter le fichier du projet', null],
            ['Choisir le dossier et exporter', 'crée un dossier pour le morceau, puis « Sélectionner le dossier »'],
          ]} />
          <p>Un fichier WAV 24 bits par piste, tous de la même longueur et calés depuis le début : posés au début d’un autre logiciel (Cubase, Reaper…), ils tombent pile ensemble.</p>
        </div>
      </>
    ),
  },
  {
    id: 'morceaux', title: 'Morceaux et fichiers',
    body: () => (
      <div className="man-cols">
        <Fig name="songs" alt="Mes morceaux" wide={false} legend={[
          ['Nouveau morceau', 'l’ancien reste dans la liste'],
          ['Enregistrer dans un fichier', <><Kbd>Ctrl</Kbd>+<Kbd>S</Kbd> — fichier .sikos, prises et réglages compris</>],
          ['Ouvrir un fichier', <><Kbd>Ctrl</Kbd>+<Kbd>O</Kbd> — même sur un autre ordinateur</>],
          ['Un morceau', 'clic pour l’ouvrir'],
          ['Supprimer', 'définitivement, après confirmation'],
        ]} />
        <div>
          <p><b>Sauvegarde automatique</b> : tout ce que tu fais est gardé {WHERE}, en continu.</p>
          <p><b>À l’ouverture</b> : l’app démarre toujours sur un morceau vide. Pour reprendre un morceau, clique sur <b>Morceaux</b> puis sur son nom. Tes morceaux restent sur ton PC : personne d’autre ne les voit.</p>
          <p><b>Copie de sécurité</b> : fais <Kbd>Ctrl</Kbd>+<Kbd>S</Kbd> sur les morceaux qui comptent. Si tu changes de PC (ou vides les données du navigateur), le fichier .sikos te permet de tout retrouver.</p>
        </div>
      </div>
    ),
  },
  {
    id: 'batterie', title: 'Batterie électronique, clavier et sources stéréo',
    body: () => (
      <ol className="man-steps">
        <li><b>Branche la source</b> : le module de la batterie (ou le clavier) en USB directement sur le PC — il devient une carte son — ou sa sortie sur ta carte son (entrée 1 = gauche, entrée 2 = droite).</li>
        <li><b>Réglages audio</b> : choisis le module (ou ta carte son) en entrée.</li>
        <li>Dans la colonne de gauche, <b>Type de piste</b> : <i>Batterie électronique</i> ou <i>Clavier ou autre</i>. La piste passe en stéréo (badge ST), sans ampli guitare.</li>
        <li>Arme la piste et enregistre comme d’habitude. Change l’entrée entre deux prises pour passer de la guitare à la batterie.</li>
      </ol>
    ),
  },
  {
    id: 'pads', title: 'La boîte à rythmes et les pads (MPC)',
    body: () => (
      <>
        <p>Joue tes propres sons de batterie sur 16 pads : à la souris, avec un contrôleur USB comme l’Akai MPC Studio, ou en allumant des cases. Dans la colonne de gauche, choisis <b>Type de piste : Pads (boîte à rythmes, MPC)</b>.</p>
        <Fig name="pads" alt="La boîte à rythmes" legend={[
          ['Les 16 pads', 'clique pour jouer : plus haut sur le pad, plus fort. S = n’écouter que ce pad, M = le couper'],
          ['Brancher mon MPC', 'relie ton contrôleur USB. Si un pad ne joue pas le bon son : Relier ce pad, puis frappe-le'],
          ['Choisir des sons', 'ouvre l’explorateur avec la pré-écoute'],
          ['Mes kits', 'garde tes 16 sons sous un nom, pour les reprendre dans un autre morceau'],
          ['Chaleur', 'épaissit et salit tous les pads'],
          ['Réglages du pad choisi', 'début, attaque, tenue et chute du son ; volume, pan, accord, hauteur ; filtres'],
          ['Charley', 'les pads marqués se coupent entre eux : la charley fermée arrête l’ouverte'],
          ['Séquenceur', 'une case allumée = une frappe du pad choisi. Au-dessus, l’accent (frappe plus forte)'],
          ['Mesures, Grille, Caler tout, Swing', 'longueur du rythme ; grille de tes prochaines frappes ; remettre toute la prise sur la grille ; balancement'],
        ]} />
        <Fig name="sons" alt="L’explorateur de sons" wide={false} legend={[
          ['Autre dossier', 'choisis le dossier où sont tes samples ; il reste proposé la fois suivante'],
          ['Familles', 'n’affiche que les kicks, les caisses claires, les charleys…'],
          ['La liste', 'un clic ou les flèches ↑ ↓ font entendre le son'],
          ['Volume', 'le volume de la pré-écoute seulement'],
          ['Mettre sur le pad', 'pose le son sur le pad choisi, puis passe au suivant. Tu peux aussi le glisser sur un pad'],
        ]} />
        <ol className="man-steps">
          <li><span>Remplis quelques pads, puis allume la <b>Boucle</b> sur 2 mesures.</span></li>
          <li><span>Appuie sur <Kbd>R</Kbd> et joue. À chaque tour, tes nouvelles frappes s’ajoutent aux précédentes.</span></li>
          <li><span>Appuie sur <Kbd>Espace</Kbd> pour arrêter. Pour corriger, <b>double-clique sur la prise</b> : tu entres dedans.</span></li>
        </ol>
        <p><b>À l’intérieur d’une prise</b> (onglet <b>Frappes</b>) : glisse une frappe pour la décaler. Elle s’aimante à la <b>Grille</b> choisie ; garde <Kbd>Alt</Kbd> enfoncé pour la placer librement. Un clic dans le vide ajoute une frappe, un clic droit l’efface, un cadre en choisit plusieurs. <b>Caler</b> remet les frappes sur la grille, <b>Force</b> règle leur puissance.</p>
        <p><b>Mélanger les grilles</b> : changer la <b>Grille</b> (1/8, 1/16, triolet…) ne touche pas à ce qui est déjà enregistré, elle vaut pour les frappes suivantes. Joue par exemple la charley en 1/8, passe en 1/16 et ajoute des kicks décalés ; ou choisis <b>Non</b> pour jouer librement. Dans les cases du bas, un petit trait montre une frappe qui tombe entre deux cases. Pour recaler toute la prise, clique sur <b>Caler tout</b>.</p>
        <p>La grille suit la <b>signature</b> du morceau (16 cases par mesure en 4/4, 12 en 3/4 ou en 6/8), et le rythme suit le tempo.</p>
        <Tip>Ferme le logiciel MPC avant de brancher ton contrôleur ici : Windows peut réserver l’appareil à un seul logiciel à la fois.</Tip>
      </>
    ),
  },
  {
    id: 'raccourcis', title: 'Raccourcis clavier',
    body: () => (
      <table className="man-table keys">
        <tbody>
          {[
            ['Espace', 'Lecture / stop'], ['R', 'Enregistrer, même en pleine lecture ; encore R : fin de la prise, la musique continue'], ['Début', 'Retour au début'], ['L', 'Boucle'], ['C', 'Métronome'], ['Tab', 'Vue suivante'],
            ['X', 'Couper la prise en deux au curseur'], ['Ctrl + D', 'Dupliquer à la suite'], ['Ctrl + C / Ctrl + V', 'Copier / coller au curseur'], ['Ctrl + X', 'Couper pour coller ailleurs'], ['Ctrl + A', 'Tout sélectionner'],
            ['Suppr', 'Effacer la sélection'], ['Échap', 'Désélectionner, ou fermer une fenêtre'], ['F1', 'Mode d’emploi'], ['Ctrl + S', 'Enregistrer dans un fichier'], ['Ctrl + O', 'Ouvrir un fichier'],
            ['Double-clic sur un potard', 'Valeur de départ'], ['Clic puis molette sur un potard', 'Régler pas à pas'],
          ].map(([k, d]) => <tr key={k}><td>{k.split(' / ').map((x, i) => <span key={x}>{i ? ' / ' : ''}{x.split(' + ').map((y, j) => <span key={y}>{j ? '+' : ''}<Kbd>{y}</Kbd></span>)}</span>)}</td><td>{d}</td></tr>)}
        </tbody>
      </table>
    ),
  },
  {
    id: 'depannage', title: 'Dépannage',
    body: () => (
      <dl className="man-faq">
        <dt>Je n’entends rien.</dt>
        <dd>Dans Réglages audio, choisis ta carte son en <b>sortie</b> et clique sur <b>Tester le son</b>. Vérifie que « M’entendre jouer » est coché, que le casque est sur la carte son avec son volume monté, et que l’<b>accordeur</b> n’est pas allumé (il coupe le son).</dd>
        <dt>La barre d’entrée ne bouge pas.</dt>
        <dd>Clique sur <b>Brancher ma guitare</b>, choisis la bonne entrée (Entrée 1 ou 2) et monte le bouton GAIN de la carte son.</dd>
        <dt>J’ai du souffle.</dt>
        <dd>Dans <b>Réglages audio</b>, choisis seulement l’entrée de ta guitare (pas « Les deux »), puis clique sur <b>Mesurer le souffle</b> : l’app te dit d’où il vient et peut régler le Noise Gate toute seule. Sur une prise déjà faite : allume le <b>Noise Gate</b> et monte son Seuil jusqu’à ce que le souffle disparaisse, sans couper la fin des notes.</dd>
        <dt>J’entends un décalage quand je joue.</dt>
        <dd>Un petit délai (20 à 40 ms) est normal ; il est compensé automatiquement dans les prises. Utilise le casque de la carte son et ferme les autres applications audio.</dd>
        <dt>Mes prises ne tombent pas en rythme.</dt>
        <dd>Enregistre avec le <b>métronome</b> et le <b>décompte</b>, garde la <b>Grille</b> allumée : prises, copies et boucle se calent alors sur les mesures.</dd>
        <dt>Je ne veux pas de l’animation au démarrage</dt>
        <dd>Un clic ou une touche la passe. Pour la couper, ou couper seulement son son : <b>Réglages audio</b>, tout en bas.</dd>
        <dt>Où sont mes fichiers ?</dt>
        <dd>Les exports vont dans tes <b>Téléchargements</b> ; les pistes séparées, dans le dossier que tu as choisi. Les morceaux eux-mêmes sont gardés dans l’app (bouton Morceaux).</dd>
      </dl>
    ),
  },
  {
    id: 'credits', title: 'Crédits',
    body: () => (
      <p className="muted">Réponses de baffles : Darwin’s Cat (darwinscat.com), licence CC BY 4.0. Réverbs : OpenAIR (Université de York) et Andi, via Reverb.js (CC BY-SA, CC BY ou domaine public), et Adventure Kid (CC BY 4.0). Encodage MP3 : lamejs (LAME), licence LGPL-3.0. Les amplis sont des simulations inspirées d’amplis connus : les noms de marques indiquent seulement l’inspiration.</p>
    ),
  },
];

export default function Manual() {
  const box = useRef(null);
  const go = (id) => { const el = box.current?.querySelector('#man-' + id); if (el) box.current.scrollTo({ top: el.offsetTop - 12, behavior: 'smooth' }); };
  return (
    <section className="manual">
      <nav className="man-toc" aria-label="Sommaire">
        <h2>Mode d’emploi</h2>
        <ol>{SECTIONS.map((s) => <li key={s.id}><button type="button" onClick={() => go(s.id)}>{s.title}</button></li>)}</ol>
      </nav>
      <div className="man-body" ref={box}>
        {SECTIONS.map((s, i) => (
          <article key={s.id} id={'man-' + s.id} className="man-sec">
            <h3><span>{i + 1}</span>{s.title}</h3>
            {s.body()}
          </article>
        ))}
      </div>
    </section>
  );
}
