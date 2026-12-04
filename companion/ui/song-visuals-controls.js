import { languageCode, localizedPair } from './locale-text.js';
export class SongVisualControls {
  constructor({ root, command }) {
    this.root = root; this.command = command; this.snapshot = null; this.busy = false; this.disposed = false; this.abort = new AbortController();
    const node = (tag, parent = root, className = '') => { const e = root.ownerDocument.createElement(tag); e.className = className; parent.append(e); return e; };
    this.status = node('p', root, 'helper-text'); this.status.setAttribute('role', 'status');
    this.lyricsStatus = node('p', root, 'helper-text'); this.lyricsStatus.setAttribute('role', 'status');
    const choice = node('label', root, 'song-visual-choice'); this.choiceLabel = node('span', choice); this.choice = node('select', choice); this.choice.id = 'song-visual-choice';
    this.choice.addEventListener('change', () => { void this.selectVersion(); }, { signal: this.abort.signal });
    this.feedback = node('p', root, 'helper-text'); this.feedback.hidden = true; this.feedback.setAttribute('role', 'status');
    this.update(null);
  }
  tr(fr, en) { return localizedPair(languageCode(this.snapshot?.language), fr, en); }
  async selectVersion() {
    const visuals = this.snapshot?.visuals;
    const id = this.choice.value;
    if (this.disposed || this.busy || visuals?.state !== 'ambiguous' || !id) return;
    this.busy = true; this.feedback.hidden = true; this.update(this.snapshot);
    try {
      const result = await this.command('visuals.select', { id, selectionKey: visuals.selectionKey });
      if (!result?.ok) throw Error(result?.error || this.tr('Cette version est indisponible.', 'This version is unavailable.'));
      this.feedback.textContent = this.tr('Version sélectionnée pour ce morceau.', 'Version selected for this song.');
    }
    catch (error) { this.feedback.textContent = error.message; }
    finally { this.busy = false; this.feedback.hidden = false; this.update(this.snapshot); }
  }
  update(snapshot) {
    if (this.disposed) return; this.snapshot = snapshot;
    const v = snapshot?.visuals, states = {
      library: ['Scannez votre dossier Songs pour repérer la chart jouée.', 'Scan your Songs folder to find the chart being played.'],
      ambiguous: ['Plusieurs versions ou charter non confirmé : choisissez la version locale.', 'Several versions or no confirmed charter: choose the local version.'],
      missing: ['Aucun morceau local ne correspond exactement aux informations reçues.', 'No local song exactly matches the received information.'],
      unsupported: ['Les médias des chansons SNG ne sont pas encore disponibles.', 'Media inside SNG songs is not yet available.'],
      unavailable: ['Les fichiers ont changé ou sont indisponibles. Actualisez la bibliothèque.', 'The files changed or are unavailable. Refresh the library.']
    };
    const status = states[v?.state];
    this.status.hidden = !status;
    this.status.textContent = status ? this.tr(...status) : '';
    const lyricsReasons = { missing: ['Cette chart ne contient pas de paroles.', 'This chart contains no lyrics.'], invalid: ['Les paroles de cette chart ne peuvent pas être synchronisées.', 'The lyrics in this chart cannot be synchronized.'], ambiguous: ['Les phrases de paroles sont ambiguës ; le widget reste transparent.', 'Lyric phrases are ambiguous; the widget stays transparent.'], unsupported: ['Ce format de paroles n’est pas encore pris en charge.', 'This lyrics format is not yet supported.'] };
    this.lyricsStatus.textContent = this.tr('Paroles : ', 'Lyrics: ') + (v?.hasLyrics ? v.clockReady ? this.tr('disponibles dans le widget Paroles synchronisées.', 'available in the Synchronized lyrics widget.') : this.tr('détectées · en attente de l’horloge et de la vitesse du jeu.', 'detected · waiting for the game clock and speed.') : v?.state === 'ready' ? this.tr(...(lyricsReasons[v.lyricsReason] || lyricsReasons.missing)) : this.tr('en attente du morceau local et de son horloge.', 'waiting for the local song and its clock.'));
    const lyricsWidget = snapshot?.state?.widgets?.instances.find(widget => widget.type === 'song.lyrics');
    if (lyricsWidget?.enabled === false) {
      const settings = this.tr('Widgets affichés', 'Displayed widgets');
      const widget = this.tr('Paroles synchronisées', 'Synchronized lyrics');
      this.lyricsStatus.textContent = this.tr('Paroles : ', 'Lyrics: ') + this.tr('Activer', 'Enable') + ` · ${settings} → ${widget}`;
    }
    if (snapshot?.features?.gameplayMeasurements !== true) {
      const captureAlternative = this.tr('La capture recadrée « Paroles » du jeu ci-dessous reste une alternative.', 'The cropped game “Lyrics” capture below remains an alternative.');
      if (snapshot?.features?.gameWidgets === true) {
        if (snapshot?.gameWidgets?.lyrics !== true) {
          this.lyricsStatus.textContent = this.tr('Paroles : pour synchroniser le texte local, activez « Paroles synchronisées » dans Catalogue → Intégrations Clone Hero, avec le module Widgets optionnel.', 'Lyrics: to synchronize local text, enable “Synchronized lyrics” in Catalogue → Clone Hero integrations, using the optional Widgets module.');
        } else if (snapshot?.gameWidgets?.connected !== true) {
          this.lyricsStatus.textContent = this.tr('Paroles : activées · en attente de la connexion du module Widgets optionnel.', 'Lyrics: enabled · waiting for the optional Widgets module to connect.');
        }
        this.lyricsStatus.textContent += ' ' + captureAlternative;
      } else {
        this.lyricsStatus.textContent = this.tr('Paroles : la synchronisation du texte local nécessite le module Widgets optionnel compatible et son horloge de jeu.', 'Lyrics: local text synchronization requires the compatible optional Widgets module and its game clock.') + ' ' + captureAlternative;
      }
    }
    this.choiceLabel.textContent = this.tr('Version du morceau', 'Song version'); this.choice.parentElement.hidden = v?.state !== 'ambiguous';
    const signature = JSON.stringify([v?.selectionKey, v?.candidates, v?.selected, snapshot?.language]);
    if (this.choice.dataset.signature !== signature) {
      this.choice.dataset.signature = signature; this.choice.replaceChildren();
      const empty = this.root.ownerDocument.createElement('option'); empty.value = ''; empty.textContent = this.tr('Choisir une version…', 'Choose a version…'); this.choice.append(empty);
      for (const [index, row] of (v?.candidates || []).entries()) { const option = this.root.ownerDocument.createElement('option'); option.value = row.id; option.textContent = `${index + 1}. ${row.title} · ${row.artist} · ${row.charter || '—'} · ${row.id.slice(-8)}`; this.choice.append(option); }
      this.choice.value = v?.selected || '';
    }
    this.choice.disabled = this.busy;
  }
  dispose() { this.disposed = true; this.abort.abort(); }
}
