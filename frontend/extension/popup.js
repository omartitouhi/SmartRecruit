import { readOffer } from './read-offer.js';

const DEFAULT_ADDRESS = 'http://localhost:5173';
const send = document.getElementById('send');
const error = document.getElementById('error');

send.addEventListener('click', async () => {
  send.disabled = true;
  error.textContent = '';
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const [{ result: offer }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readOffer });
    if (offer.text.length < 30) {
      error.textContent = "Aucune offre lisible sur cette page. Sélectionnez son texte, puis réessayez.";
      return;
    }
    const { address = DEFAULT_ADDRESS } = await chrome.storage.sync.get('address');
    // After the #, the offer goes from this browser to the page and never to a server log.
    await chrome.tabs.create({ url: `${address}/candidate/tracker/new#offre=${encodeURIComponent(JSON.stringify(offer))}`, index: tab.index + 1 });
    window.close();
  } catch {
    error.textContent = "Le navigateur protège cette page : ouvrez l'offre dans un onglet ordinaire, puis réessayez.";
  } finally {
    send.disabled = false;
  }
});

document.getElementById('options').addEventListener('click', () => chrome.runtime.openOptionsPage());
