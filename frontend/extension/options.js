const input = document.getElementById('address');
const status = document.getElementById('status');

chrome.storage.sync.get('address').then(({ address = 'http://localhost:5173' }) => {
  input.value = address;
});

document.getElementById('form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const url = URL.canParse(input.value) ? new URL(input.value) : null;
  if (!url || !['http:', 'https:'].includes(url.protocol)) {
    status.textContent = "L'adresse doit commencer par https:// ou http://.";
    return;
  }
  // Only the site: a page copied from the address bar works too.
  await chrome.storage.sync.set({ address: url.origin });
  input.value = url.origin;
  status.textContent = 'Adresse enregistrée.';
});
