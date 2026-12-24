function frenchVoices() {
  if (!('speechSynthesis' in window)) return [];
  return window.speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('fr'));
}

/** `online` : la seule voix française passe par l'éditeur du navigateur, qui reçoit alors le texte lu. */
export type VoiceKind = 'local' | 'online' | 'none';

export function frenchVoiceKind(): VoiceKind {
  const voices = frenchVoices();
  return voices.some((v) => v.localService) ? 'local' : voices.length ? 'online' : 'none';
}

/** Les voix arrivent souvent après le chargement de la page. */
export function onVoicesChange(listener: () => void) {
  if (!('speechSynthesis' in window)) return () => {};
  window.speechSynthesis.addEventListener('voiceschanged', listener);
  return () => window.speechSynthesis.removeEventListener('voiceschanged', listener);
}

/**
 * Lit un texte à voix haute ; résolue à la fin, ou aussitôt sans voix française (la question est toujours écrite à
 * l'écran). Une voix en ligne n'est utilisée qu'avec l'accord du candidat (`allowOnline`). `cancel` interrompt la lecture.
 */
export function speak(text: string, allowOnline = false): { done: Promise<void>; cancel(): void } {
  const voices = frenchVoices();
  const voice = voices.find((v) => v.localService) ?? (allowOnline ? voices[0] : undefined);
  if (!voice) return { done: Promise.resolve(), cancel() {} };
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.voice = voice;
  utterance.lang = voice.lang;
  let finish = () => {};
  const done = new Promise<void>((resolve) => {
    // Some browsers never fire `end`: past a generous reading time, go on.
    const guard = setTimeout(resolve, 4000 + text.length * 110);
    finish = () => {
      clearTimeout(guard);
      resolve();
    };
  });
  utterance.onend = utterance.onerror = finish;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance);
  return {
    done,
    cancel() {
      window.speechSynthesis.cancel();
      finish();
    },
  };
}
