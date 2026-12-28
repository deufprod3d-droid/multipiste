import { createRoot } from 'react-dom/client';
import { startIntro, ready } from './intro.js';
import './styles.css';

// l'animation d'allumage démarre tout de suite, pendant que l'app se charge
startIntro();
import('./App.jsx').then(({ default: App }) => {
  sessionStorage.removeItem('mp-relance');
  createRoot(document.getElementById('root')).render(<App />);
}).catch((e) => {
  console.error(e);
  // fichier introuvable (mise à jour du site au même moment) : on recharge une fois
  if (!sessionStorage.getItem('mp-relance')) { sessionStorage.setItem('mp-relance', '1'); location.reload(); return; }
  document.getElementById('root').innerHTML = '<p class="loading">SiK.os n’a pas pu démarrer. Vérifie ta connexion, puis recharge la page.</p>';
  ready();
});

if ('serviceWorker' in navigator && window.isSecureContext && window.self === window.top) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch(() => {}); });
}
