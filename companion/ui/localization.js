'use strict';
(() => {
  const locale = globalThis.ChartshubDesktopLocale;
  let language = locale?.get() ?? (window.ChartsHubCompanion?.initialLanguage === 'fr' ? 'fr' : 'en');
  const tr = (fr, en, values) => locale?.pair(fr, en, values, language) ?? (language === 'fr' ? fr : en)
    .replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g, (slot, name) => values?.[name] ?? slot);
  let writing = false;
  const exact = new Map([
    ['Rubriques du Tableau de bord','Dashboard workspaces'],
    ['La connexion au Tableau de bord est indisponible.','The Dashboard connection is unavailable.'],
    ['Le Tableau de bord ne répond pas à cette action. Réessayez dans un instant.','The Dashboard did not respond to this action. Try again shortly.'],
    ['Ouvrez le Tableau de bord depuis ChartsHub pour utiliser la démonstration et l’overlay.','Open the Dashboard from ChartsHub to use the demonstration and overlay.'],
    ['Le Tableau de bord n’a pas pu charger son état. Fermez puis rouvrez ce panneau.','The Dashboard could not load its state. Close and reopen this panel.'],
    ['Chargement du Tableau de bord indisponible','Dashboard loading unavailable'],
    ['État des demandes','Request status'],
    ['Charts signalées par Clone Hero','Charts reported by Clone Hero'],['Importer badsongs.txt','Import badsongs.txt'],
    ['Importez badsongs.txt après Scan Songs dans Clone Hero. Les erreurs et leur motif s’affichent ici ; les avertissements restent conservés.','Import badsongs.txt after Scan Songs in Clone Hero. Errors and their reasons are displayed here; warnings are kept.'],
    ['Importez le rapport créé par Scan Songs dans Clone Hero.','Import the report created by Scan Songs in Clone Hero.'],['Charts signalées, défilement indépendant','Reported charts, independent scrolling'],['0 chart cochée.','0 charts selected.'],['Envoyer la sélection à la Corbeille','Send selection to Recycle Bin'],
    ['Supprimer quand même · sélection groupée','Delete anyway · bulk selection'],
    ['Choisissez une version à garder par morceau, puis vérifiez et cochez les copies différentes à envoyer ensemble à la Corbeille Windows. Une confirmation unique présente toute votre sélection.','Choose a kept version for each song, then review and select different copies to send together to the Windows Recycle Bin. One confirmation shows your complete selection.'],
    ['Prépare les copies vérifiées qui diffèrent. Aucune copie n’est cochée automatiquement.','Prepares verified copies that differ. No copy is selected automatically.'],
    ['Préparer les copies différentes','Prepare different copies'],['Tout sélectionner','Select all'],['Tout décocher','Clear selection'],['Fermer la sélection','Close selection'],
    ['0 copie sélectionnée. Les versions conservées sont protégées.','0 copies selected. Kept versions are protected.'],['Cochez les copies à supprimer quand même','Select the copies to delete anyway'],
    ['Actualiser à la fin','Refresh when finished'],['Actualisation finale en attente','Final refresh pending'],
    ['Versions conservées','Versions kept'],
    ['Détection suspendue jusqu’à l’actualisation finale','Change detection paused until the final refresh'],
    ['Les copies envoyées à la Corbeille sont retirées de la liste. Continuez le nettoyage, puis cliquez sur « Actualiser à la fin ». La détection des changements reste suspendue jusqu’à une analyse réussie.','Copies sent to the Recycle Bin are removed from the list. Continue cleanup, then click “Refresh when finished”. Change detection stays paused until a successful scan.'],
    ['« Conserver toutes les versions » conserve vos fichiers et retire ce groupe des doublons à traiter.','“Keep all versions” preserves your files and removes this group from duplicates awaiting cleanup.'],
    ['Toutes les versions sont conservées. Aucun fichier déplacé ou supprimé. Ce groupe est retiré des doublons à traiter.','All versions are kept. No file was moved or deleted. This group is removed from duplicates awaiting cleanup.'],
    ['Vous pouvez poursuivre le nettoyage, puis cliquer sur « Actualiser à la fin » pour lancer une seule analyse.','You can continue cleanup, then click “Refresh when finished” to run a single scan.'],
    ['Widgets du morceau','Song widgets'],['Couleurs et transparence de l’overlay Jeu et Stream','Colors and transparency of the Game and Stream overlay'],
    ['ReShade / Filtres du jeu','ReShade / Game Filters'],['Lecteur Songs','Songs player'],['Aperçu du lecteur Songs','Songs player preview'],['Titre du morceau · Artiste · Lecture et volume.','Song title · Artist · Playback and volume.'],
    ['Couleurs et transparence : Thème et couleurs dans le Tableau de bord.','Colors and transparency: Theme and colors in the Dashboard.'],['Ouvrir le Lecteur Songs','Open Songs player'],
    ['Fenêtre ouverte. Sélectionnez son titre dans la source « Capture de fenêtre ».','Window opened. Select its title in the Window Capture source.'],
    ['Panneaux au-dessus du jeu','Panels above the game'],['Ouvrir le catalogue flottant','Open floating catalogue'],['Ctrl + Maj + K : ouvrir ou masquer le catalogue flottant.','Ctrl + Shift + K: show or hide the floating catalogue.'],['Le catalogue flottant reste accessible avec le bouton ci-dessus.','The floating catalogue is available using the button above.'],
    ['Recherchez et téléchargez des charts sans fermer Clone Hero. Utilisez le mode fenêtré ou sans bordure pour afficher les panneaux au-dessus du jeu. Après téléchargement, lancez Scan Songs dans Clone Hero.','Search and download charts without closing Clone Hero. Use windowed or borderless mode to show panels above the game. After downloading, run Scan Songs in Clone Hero.'],
    ['ChartsHub · Filtres','ChartsHub · Filters'],['Fermer le panneau','Close panel'],['ChartsHub · Catalogue flottant','ChartsHub · Floating catalogue'],['ChartsHub · Catalogue','ChartsHub · Catalogue'],['Fermer le catalogue flottant','Close floating catalogue'],['Catalogue flottant','Floating catalogue'],['Récents','Recent'],
    ['Titre ou recherche libre','Title or search'],['Rechercher une chart…','Search for a chart…'],['Filtres supplémentaires','More filters'],['Lancez une recherche pour trouver des charts.','Search to find charts.'],['Saisissez au moins deux caractères : la recherche se lance automatiquement.','Type at least two characters: results appear automatically.'],['Pages du catalogue','Catalogue pages'],['Aucun téléchargement en cours.','No downloads in progress.'],['Aucun téléchargement terminé.','No completed downloads.'],['Choisissez un dossier de téléchargement.','Choose a download folder.'],
    ['Le catalogue a changé. Relancez la recherche.','The catalogue has changed. Search again.'],['Dossier de téléchargement prêt.','Download folder ready.'],['Raccourci : Ctrl + Maj + K','Shortcut: Ctrl + Shift + K'],['Raccourci indisponible. Utilisez le bouton du Tableau de bord.','Shortcut unavailable. Use the Dashboard button.'],['La recherche est indisponible. Réessayez.','Search is unavailable. Try again.'],['Aucun résultat. Modifiez votre recherche.','No results. Change your search.'],['Recherche indisponible','Search unavailable'],['Déjà dans la file','Already queued'],['Le téléchargement n’a pas pu être ajouté.','The download could not be added.'],['Chart ajoutée aux téléchargements.','Chart added to downloads.'],['Catalogue actualisé. Lancez une recherche.','Catalogue refreshed. Start a search.'],['Le catalogue ne peut pas être actualisé.','The catalogue could not be refreshed.'],['Le dossier de téléchargement n’a pas pu être choisi.','The download folder could not be selected.'],['Derniers téléchargements terminés','Recent completed downloads'],['Cette action de téléchargement n’a pas pu être appliquée.','This download action could not be applied.'],['La fenêtre n’a pas pu être masquée.','The window could not be hidden.'],
    ['Apparence des fenêtres flottantes','Floating panel appearance'],['Personnalisez chaque fenêtre. L’aperçu reste local jusqu’à l’enregistrement.','Customize each panel. The preview stays local until you save.'],['Système','System'],['Fenêtre à personnaliser','Panel to customize'],['Couleur du fond','Background color'],['Couleur du texte','Text color'],['Opacité du fond','Background opacity'],['Police','Font'],['Taille du texte','Text size'],['Aperçu local','Local preview'],['Enregistrer l’apparence','Save appearance'],['Valeurs par défaut','Defaults'],
    ['Valeurs par défaut prêtes. Enregistrez pour les appliquer.','Defaults are ready. Save to apply them.'],['Choisissez une taille entière de 10 à 24 et une opacité de 0 à 100 %.','Choose a whole-number size from 10 to 24 and opacity from 0 to 100%.'],['Aperçu local. Enregistrez pour appliquer ces réglages.','Local preview. Save to apply these settings.'],['Aperçu du Catalogue','Catalogue preview'],['Aperçu des filtres','Filters preview'],['Recherche, téléchargements et morceaux récents.','Search, downloads and recent songs.'],['Filtres du jeu et réglages rapides.','Game filters and quick settings.'],['L’apparence n’a pas pu être enregistrée. Vos réglages restent dans l’aperçu.','Appearance could not be saved. Your settings remain in the preview.'],['Apparence enregistrée pour cette fenêtre.','Appearance saved for this panel.'],
    ['Les réglages de la fenêtre flottante sont invalides.','The floating panel settings are invalid.'],['Les réglages des fenêtres flottantes sont illisibles ou invalides. Le fichier original est conservé.','Floating panel settings are unreadable or invalid. The original file is preserved.'],['Les réglages des fenêtres flottantes proviennent d’une version plus récente. Le fichier original est conservé.','Floating panel settings were created by a newer version. The original file is preserved.'],['Les réglages des fenêtres flottantes ont changé sur disque. Rouvrez le Tableau de bord pour les recharger.','Floating panel settings have changed on disk. Reopen the Dashboard to reload them.'],['Les réglages des fenêtres flottantes n’ont pas pu être enregistrés. Les réglages précédents sont conservés.','Floating panel settings could not be saved. Previous settings are preserved.'],['Les réglages des fenêtres flottantes ont changé. Rechargez-les avant de réessayer.','Floating panel settings have changed. Reload them before trying again.'],
    ['Le nettoyage est terminé, mais son historique n’a pas pu être enregistré.','Cleanup has finished, but its history could not be saved.'],
    ['Arrêter la vérification','Stop verification'],['Arrêt en cours…','Stopping…'],['L’arrêt de la vérification n’a pas pu être confirmé.','Stopping verification could not be confirmed.'],
    ['Historique des nettoyages','Cleanup history'],['Les 200 derniers nettoyages sont conservés. Seuls ceux du dossier Songs actuel sont affichés.','The last 200 cleanups are retained. Only records for the current Songs folder are shown.'],
    ['Afficher l’historique','Show history'],['Masquer l’historique','Hide history'],['Actualiser l’historique','Refresh history'],['Nettoyages plus récents','Newer cleanups'],['Nettoyages plus anciens','Older cleanups'],
    ['Chargement de l’historique…','Loading history…'],['Historique du dossier Songs actuel.','History for the current Songs folder.'],['Aucun nettoyage enregistré pour ce dossier Songs.','No cleanup recorded for this Songs folder.'],
    ['L’historique des nettoyages est indisponible. Les résultats du nettoyage restent inchangés.','Cleanup history is unavailable. Cleanup results are unchanged.'],
    ['Suppression avec différences confirmées','Deletion with confirmed differences'],['Nettoyage de copies identiques','Identical copies cleanup'],['Version conservée','Kept version'],
    ['Envoyée à la Corbeille','Sent to the Recycle Bin'],['Échec de la mise à la Corbeille','Failed to send to the Recycle Bin'],['Non tentée — conservée','Not attempted — kept'],
    ['La mise à la corbeille n’a pas pu être vérifiée ou effectuée.','Sending to the Recycle Bin could not be verified or completed.'],['Nettoyage interrompu. Les copies non traitées ont été conservées.','Cleanup interrupted. Unprocessed copies were kept.'],
    ['Comparaison des fichiers indisponible','File comparison unavailable'],['Le contenu complet ne peut pas être comparé. Un fichier non vérifié ne doit pas être considéré comme absent.','The complete contents cannot be compared. An unverified file must not be considered missing.'],
    ['Comparaison du contenu des fichiers avec la version conservée','File contents compared with the kept version'],['Fichier','File'],['Type','Type'],['Comparaison','Comparison'],['Version conservée (octets)','Kept version (bytes)'],['Cette copie (octets)','This copy (bytes)'],
    ['Notes','Notes'],['Audio','Audio'],['Illustration','Artwork'],['Métadonnées','Metadata'],['Autre','Other'],['Identique','Identical'],['Modifié','Changed'],['Uniquement dans la version conservée','Only in the kept version'],['Uniquement dans cette copie','Only in this copy'],
    ['Métadonnées du conteneur .sng','.sng container metadata'],['Encodage du conteneur .sng','.sng container encoding'],
    ['MODE DÉMO','DEMO MODE'],['MESURES CLONE HERO','CLONE HERO DATA'],['CLONE HERO · TABLEAU DE BORD','CLONE HERO DASHBOARD'],['Now Playing','Now Playing'],
    ['Les informations du morceau, visibles au bon moment.','Song information, visible at the right time.'],
    ['Langue','Language'],['Langue de ChartsHub','ChartsHub language'],
    ['Activer l’overlay du jeu','Enable game overlay'],['Source des informations','Information source'],
    ['Connectez l’export de Clone Hero ou essayez le scénario de démonstration.','Connect the Clone Hero export or try the demo scenario.'],
    ['Démonstration','Demo'],['Fichier exporté par Clone Hero','File exported by Clone Hero'],['Aucun fichier sélectionné','No file selected'],
    ['Détection automatique','Auto-detect'],['Choisir currentsong.txt','Choose currentsong.txt'],
    ['Le morceau en cours est repris automatiquement si Clone Hero est détecté.','The current song is picked up automatically when Clone Hero is detected.'],
    ['Sinon, démarrez un morceau après connexion.','Otherwise, start a song after connecting.'],['Démonstration locale','Local demo'],
    ['Le scénario ci-dessous simule les étapes d’une chart.','The scenario below simulates the steps of a chart.'],
    ['Ce que l’export natif permet d’afficher','What the native export can display'],
    ['Titre, artiste et créateur de la chart, lorsqu’ils sont fournis par le jeu.','Chart title, artist and charter when provided by the game.'],
    ['Instrument et difficulté indisponibles.','Instrument and difficulty unavailable.'],
    ['Ces widgets ne peuvent pas afficher de valeur réelle avec cet export.','These widgets cannot display a real value with this export.'],
    ['Lecture, pause et écrans du jeu indéterminés.','Playing, pause and game screens cannot be determined.'],
    ['IMAGE DU JEU','GAME IMAGE'],['Filtres du jeu','Game filters'],['Choisissez vos effets et ajustez l’image de Clone Hero.','Choose your effects and adjust the Clone Hero image.'],
    ['Effets ReShade','ReShade effects'],['Les effets et paramètres de votre installation ReShade, directement dans ChartsHub.','Effects and settings from your ReShade installation, directly in ChartsHub.'],
    ['Mini-widget','Mini widget'],['Connexion…','Connecting…'],['Chargement de la connexion ReShade.','Loading the ReShade connection.'],
    ['Installation de Clone Hero','Clone Hero installation'],['Aucun dossier sélectionné','No folder selected'],['Choisir le dossier du jeu','Choose game folder'],
    ['Installer l’intégration ReShade','Install ReShade integration'],['Actualiser l’état','Refresh status'],['Installer ou mettre à jour ReShade','Install or update ReShade'],
    ['Installer ReShade','Install ReShade'],['Téléchargez la version officielle, vérifiez les fichiers préparés, puis installez-les dans Clone Hero.','Download the official version, review the prepared files, then install them in Clone Hero.'],
    ['Chargement…','Loading…'],['Ajouter le pack Curves, MagicHDR et Technicolor2','Add the Curves, MagicHDR and Technicolor2 pack'],
    ['Ces effets resteront désactivés par défaut. Vous pourrez les choisir après connexion.','These effects remain disabled by default. You can choose them after connecting.'],
    ['Choisissez le dossier du jeu ci-dessus pour commencer.','Choose the game folder above to begin.'],['Version officielle','Official version'],['Dossier cible','Target folder'],
    ['Fichiers préparés','Prepared files'],['Préparer le téléchargement','Prepare download'],['Installer dans Clone Hero','Install in Clone Hero'],['Annuler','Cancel'],
    ['Activer les effets ReShade','Enable ReShade effects'],['Enregistrer le preset','Save preset'],['Enregistre les réglages des effets activés.','Saves the settings of enabled effects.'],
    ['Preset en cours','Current preset'],['En attente de ReShade','Waiting for ReShade'],['Rechercher un effet','Search effects'],['Aucun effet reçu','No effects received'],
    ['Réglages de l’effet','Effect settings'],['Sélectionnez un effet pour afficher ses paramètres.','Select an effect to display its settings.'],
    ['Moteur ChartsHub classique','Classic ChartsHub engine'],['Réglages classiques','Classic settings'],['Activer les filtres','Enable filters'],
    ['Chargement du module de filtres.','Loading the filter module.'],['Installer le module','Install module'],['Restaurer le module précédent','Restore previous module'],
    ['Style visuel','Visual style'],['Neutre','Neutral'],['Couleurs vives','Vivid colors'],['Doux','Soft'],['Contraste','Contrast'],['Personnalisé','Custom'],
    ['Réinitialiser','Reset'],['Saturation','Saturation'],['Gamma','Gamma'],['Exposition','Exposure'],['Netteté','Sharpness'],['Vignette','Vignette'],
    ['Afficher le mini-widget Filtres','Show Filters mini widget'],['Accès rapide aux styles et à l’activation.','Quick access to styles and activation.'],
    ['Profils d’overlay','Overlay profiles'],['Disposition actuelle non enregistrée','Current layout not saved'],['Votre première disposition est prête à être enregistrée.','Your first layout is ready to be saved.'],
    ['Nom du profil','Profile name'],['Enregistrer un nouveau profil','Save new profile'],['Mettre à jour','Update'],['Supprimer','Delete'],
    ['Utilisez Gérer sur un profil pour le renommer ou le mettre à jour.','Use Manage on a profile to rename or update it.'],
    ['Confirmer la suppression','Confirm deletion'],['Conserver le profil','Keep profile'],
    ['Aperçu de l’overlay','Overlay preview'],['Masqué','Hidden'],['Modifier la disposition','Edit layout'],['Jeu','Game'],['Deux dispositions indépendantes','Two independent layouts'],
    ['ÉDITION DE L’APERÇU','PREVIEW EDITING'],['Grille 8 px','8 px grid'],['Rétablir','Redo'],['Aligner','Align'],['Gauche','Left'],['Centre','Center'],['Droite','Right'],
    ['Haut','Top'],['Milieu','Middle'],['Bas','Bottom'],['ÉCRAN DE JEU','GAME SCREEN'],['Now Playing est masqué','Now Playing is hidden'],
    ['Démarrez une chart avec la simulation ci-dessous.','Start a chart with the simulation below.'],['Sélectionnez un widget pour le placer.','Select a widget to place it.'],
    ['L’overlay apparaît pendant une chart et reste visible en pause.','The overlay appears during a chart and remains visible while paused.'],
    ['Fenêtre overlay désactivée','Overlay window disabled'],['Fenêtre overlay activée','Overlay window enabled'],['Simulation Clone Hero','Clone Hero simulation'],
    ['Un scénario reproductible, étape par étape.','A repeatable scenario, step by step.'],['Inactif','Idle'],['Menu','Menu'],['Chargement','Loading'],['En jeu','Playing'],['Pause','Pause'],['En pause','Paused'],['Résultats','Results'],
    ['Étape suivante','Next step'],['Rejouer','Replay'],['État du jeu','Game state'],['Disposition des widgets','Widget layout'],['Sélectionnez aussi depuis cette liste.','You can also select from this list.'],
    ['Aucune sélection','No selection'],['Largeur','Width'],['Hauteur','Height'],['Verrouiller ce widget','Lock this widget'],['Visibilité du widget','Widget visibility'],
    ['Tout sélectionner','Select all'],['Tout sélectionner (Ctrl+A)','Select all (Ctrl+A)'],['Désélectionner','Clear selection'],
    ['Ctrl + clic : ajouter ou retirer · Glisser sur le fond : sélectionner plusieurs','Ctrl + click: add or remove · Drag on the background: select multiple'],
    ['Ctrl ou Maj + clic : sélection multiple · Alt : déplacement libre · Échap : annuler le geste','Ctrl or Shift + click: multi-select · Alt: free movement · Esc: cancel the gesture'],
    ['Disposition des widgets. Ctrl clic pour une sélection multiple.','Widget layout. Ctrl click to select multiple widgets.'],
    ['Accuracy · précision','Accuracy · timing'],['Combo et record de session','Combo and session best'],['Suivi FC','FC tracking'],['Progression du morceau','Song progress'],['Comparaison du meilleur score','Personal best comparison'],['Objectif de session','Session goal'],['Cinq derniers essais','Last five attempts'],
    ['Pochette d’album','Album artwork'],
    ['Paroles synchronisées','Synchronized lyrics'],['Afficher aussi la prochaine ligne','Also show the next line'],['Les paroles n’ont pas été enregistrées. Réessayez.','Lyrics settings were not saved. Try again.'],
    ['Indicateur de progression','Progress indicator'],['Soulignement','Underline'],['Balle rebondissante','Bouncing ball'],['Aucun','None'],['Scannez Songs et choisissez la version dans Stream si nécessaire.','Scan Songs and choose the version in Stream if needed.'],
    ['Décalage des paroles (ms)','Lyrics sync offset (ms)'],
    ['Une valeur positive retarde les paroles. Une valeur négative les avance.','Positive values delay the lyrics. Negative values show them earlier.'],
    ['Saisissez un nombre entier entre −2 000 et 2 000 ms.','Enter a whole number from −2,000 to 2,000 ms.'],
    ['Paroles de votre chart locale, synchronisées avec l’horloge du jeu. Scannez Songs ; choisissez la version dans Stream si nécessaire. Sans paroles ou horloge compatible, le widget reste transparent.','Lyrics from your local chart, synchronized with the game clock. Scan Songs; choose the version in Stream if needed. Without lyrics or a compatible clock, the widget stays transparent.'],
    ['Valeurs affichées dans Accuracy','Values shown in Accuracy'],['Dernier décalage','Last offset'],['Moyenne signée','Signed mean'],['Écart absolu moyen','Mean absolute offset'],['Dispersion','Deviation'],['Dans la fenêtre ±','Inside the ± window'],['Nombre de jugements','Judgment count'],['Afficher le titre Accuracy','Show Accuracy title'],['Afficher la couverture des mesures','Show measurement coverage'],
    ['Pour deux lignes : gardez Dernier et Moyenne, puis décochez le titre et la couverture. Les réglages s’appliquent à Jeu et OBS.','For two lines: keep Last and Mean, then uncheck the title and coverage. Settings apply to Game and OBS.'],
    ['Les valeurs affichées n’ont pas été enregistrées. Réessayez.','Displayed values were not saved. Try again.'],
    ['Gardez au moins une mesure.','Keep at least one measurement.'],
    ['Dans l’overlay du jeu','In game overlay'],['Dans Stream / OBS','In Stream / OBS'],['Pendant une chart','During a chart'],['Pendant la pause','While paused'],
    ['Widgets affichés','Displayed widgets'],['Animations des widgets','Widget animations'],['Réglages enregistrés automatiquement','Settings saved automatically'],['Enregistrement indisponible','Saving unavailable'],
    ['Destinations','Destinations'],['Overlay du jeu','Game overlay'],['Disponible','Available'],['Source locale','Local source'],['Visibilité automatique','Automatic visibility'],
    ['Visible en jeu et en pause.','Visible while playing and paused.'],['Masqué au menu, au chargement et aux résultats.','Hidden in menus, loading and results.'],
    ['INSTALLED LIBRARY','INSTALLED LIBRARY'],['Bibliothèque locale','Local library'],['Retrouvez les charts présentes dans votre dossier Songs.','Find charts installed in your Songs folder.'],
    ['Choisir un dossier','Choose folder'],['Dossier Songs','Songs folder'],['Choisir le dossier Songs','Choose Songs folder'],['Scan complet','Full scan'],['Actualiser','Refresh'],
    ['Annuler l’analyse','Cancel scan'],['Analyse en cours…','Scanning…'],['Aucune analyse effectuée','No scan performed'],['Détection désactivée','Change detection off'],
    ['Actualiser au démarrage de ChartsHub','Refresh when ChartsHub starts'],['Détecter les changements du dossier','Watch folder changes'],
    ['Rechercher dans la bibliothèque','Search library'],['Effacer','Clear'],['Trier par','Sort by'],['Titre','Title'],['Artiste','Artist'],['Créateur','Charter'],
    ['Audio','Audio'],['Tous','All'],['Absent','Missing'],['Présent','Present'],['Non vérifié','Unverified'],['Charts','Charts'],['Toutes','All'],
    ['Doublons possibles','Possible duplicates'],['Réinitialiser les filtres','Reset filters'],
    ['Vérification globale des doublons','Global duplicate verification'],['Vérifier l’audio de tous les doublons','Verify audio for all duplicates'],
    ['Analyse tous les groupes détectés. Aucune copie n’est supprimée automatiquement.','Checks all detected groups. No copy is deleted automatically.'],
    ['Choisissez votre dossier Songs','Choose your Songs folder'],['Réessayer l’affichage','Retry display'],['Format','Format'],['Actions','Actions'],['50 morceaux par page','50 songs per page'],
    ['Chargement automatique · lots de 50','Automatic loading · batches of 50'],['Charger plus','Load more'],['Réessayer le chargement','Retry loading'],['Chargement des résultats…','Loading results…'],['Affichage indisponible','Results unavailable'],
    ['Précédente','Previous'],['Suivante','Next'],['Comparer les versions','Compare versions'],['Fermer la comparaison','Close comparison'],
    ['Recharger la comparaison','Reload comparison'],['Conserver toutes les versions','Keep all versions'],['Toutes les versions sont conservées. Aucun fichier déplacé ou supprimé.','All versions are kept. No files moved or deleted.'],['Nettoyer les copies vérifiées','Clean verified copies'],
    ['Vérifier l’audio et préparer le nettoyage','Verify audio and prepare cleanup'],['Revérifier les autres versions','Recheck other versions'],['Supprimer quand même','Delete anyway'],['Version à conserver','Version to keep'],['Ouvrir dossier','Open folder'],
    ['Cochez les copies à envoyer à la Corbeille','Select the copies to send to the Recycle Bin'],['Envoyer la copie sélectionnée à la Corbeille…','Send the selected copy to the Recycle Bin…'],['À envoyer à la Corbeille Windows après confirmation :','To send to the Windows Recycle Bin after confirmation:'],
    ['Version conservée · exclue du nettoyage','Kept version · excluded from cleanup'],['Notes, audio et tous les fichiers identiques à la version conservée.','Notes, audio and all files are identical to the kept version.'],['Les chemins ci-dessous sont relatifs au dossier Songs et désignent les éléments entiers concernés.','The paths below are relative to the Songs folder and identify the complete items concerned.'],
    ['Confirmation Windows en attente, puis envoi des copies sélectionnées à la Corbeille…','Waiting for Windows confirmation before sending the selected copies to the Recycle Bin…'],['Nettoyage annulé dans la confirmation Windows. Aucun fichier envoyé à la Corbeille. Vérifiez à nouveau pour préparer une autre sélection.','Cleanup cancelled in Windows confirmation. No file was sent to the Recycle Bin. Recheck to prepare another selection.'],['Cette sélection a été utilisée. Une nouvelle vérification est nécessaire avant tout autre nettoyage.','This selection has been used. Recheck before another cleanup.'],
    ['Cette version n’a pas été vérifiée lors du scan. Relancez le scan de la bibliothèque puis comparez les versions.','This version was not verified during the scan. Scan the library again, then compare the versions.'],['Cette version a changé depuis le scan ou la comparaison. Relancez le scan de la bibliothèque puis comparez les versions.','This version has changed since the scan or comparison. Scan the library again, then compare the versions.'],
    ['Conserver cette version','Keep this version'],['Version à conserver enregistrée. Vérification automatique des autres versions…','Version to keep saved. Automatically checking the other versions…'],['Aucune autre version sûre n’est sélectionnée. La version conservée est protégée.','No other safe version is selected. The kept version is protected.'],['Aucune autre version n’est suffisamment vérifiée pour être supprimée. Consultez les raisons indiquées.','No other version is sufficiently verified to be deleted. Review the reasons shown.'],['La copie est entièrement vérifiée, mais ses notes, son audio ou certains fichiers diffèrent. Consultez les différences avant de confirmer. Cette copie ne sera jamais présélectionnée.','The copy is fully verified, but its notes, audio or some files differ. Review the differences before confirming. This copy is never preselected.'],['Confirmation renforcée requise pour supprimer une copie vérifiée qui diffère de la version conservée…','Extra confirmation is required to delete a verified copy that differs from the kept version…'],['Suppression forcée annulée. Aucun fichier envoyé à la Corbeille.','Delete-anyway cancelled. No files were sent to the Recycle Bin.'],['Aucune copie n’a été envoyée à la Corbeille.','No copy was sent to the Recycle Bin.'],['Cette vérification a été utilisée. Une nouvelle vérification est nécessaire avant toute autre suppression.','This verification has been used. Recheck before any other deletion.'],['Cible non vérifiée','Unverified target'],['Dossier entier, avec tout son contenu','Entire folder, including all contents'],
    ['Fichier .sng uniquement','.sng file only'],['Taille non vérifiée','Size unverified'],['Notes non vérifiées','Notes unverified'],['Lisibles','Readable'],
    ['Format non pris en charge','Unsupported format'],['Indisponibles','Unavailable'],['Envoyer 0 copies à la Corbeille','Send 0 copies to Recycle Bin'],
    ['CATALOGUE EN LIGNE','ONLINE CATALOGUE'],['Catalogue ChartsHub','ChartsHub Catalogue'],['ChartsHub, Chorus Encore et RhythmVerse','ChartsHub, Chorus Encore and RhythmVerse'],['Toutes les sources','All sources'],['Recherchez des charts et comparez les versions d’un morceau.','Search charts and compare song versions.'],
    ['À la demande','On demand'],['Titre, artiste ou créateur','Title, artist or charter'],['Rechercher','Search'],['Actualiser le catalogue','Refresh catalogue'],['Affiner la recherche','Refine search'],
    ['Genre','Genre'],['Année','Year'],['Instrument','Instrument'],['Difficulté','Difficulty'],['Créateur vérifié','Verified charter'],['Vérifiés uniquement','Verified only'],
    ['Liens avec la bibliothèque','Library links'],['Toutes les charts','All charts'],['Liées à la bibliothèque','Linked to library'],['Sans lien confirmé','No confirmed link'],
    ['COMPARER UN MORCEAU LOCAL','COMPARE A LOCAL SONG'],['Retour à la recherche','Back to search'],['Recharger les résultats','Reload results'],
    ['Explorez le catalogue ChartsHub','Explore the ChartsHub catalogue'],['Réessayer','Retry'],['Le catalogue sera chargé à votre demande.','The catalogue will load on demand.'],
    ['Aucune recherche lancée','No search started'],['Ajouter à la file','Add to queue'],['Ouvrir sur ChartsHub','Open on ChartsHub'],['Retirer le lien','Remove link'],['Remplacer le lien','Replace link'],['Lier cette chart','Link this chart'],
    ['Liens à actualiser','Links need refresh'],['Correspondance possible','Possible match'],['Aucun lien confirmé','No confirmed link'],['Instruments','Instruments'],['Difficultés','Difficulties'],
    ['FILE DE TÉLÉCHARGEMENTS','DOWNLOAD QUEUE'],['Téléchargements','Downloads'],['Préparez les dossiers de charts depuis le catalogue ChartsHub.','Prepare chart folders from the ChartsHub catalogue.'],
    ['Dossier des prochains téléchargements','Folder for upcoming downloads'],['La file est vide.','The queue is empty.'],['Ajoutez une chart depuis le catalogue','Add a chart from the catalogue'],
    ['Choisissez le dossier de destination, puis utilisez « Ajouter à la file » sur une chart téléchargeable.','Choose the destination folder, then use “Add to queue” on a downloadable chart.'],
    ['Activer le serveur Stream','Enable Stream server'],['Serveur arrêté','Server stopped'],['URL de la source navigateur','Browser source URL'],['Copier l’URL','Copy URL'],
    ['Résolution','Resolution'],['Images / seconde','Frames / second'],['Port local','Local port'],['Appliquer les réglages','Apply settings'],['Réglages enregistrés.','Settings saved.'],
    ['Widgets dans le Stream','Widgets in Stream'],['Source navigateur','Browser Source'],
    [', collez cette URL et reprenez la largeur et la hauteur ci-dessus. Le fond est transparent. Laissez ChartsHub ouvert pendant la diffusion.', ', paste this URL and use the width and height shown above. The background is transparent. Keep ChartsHub open while streaming.'],
    ['Thèmes et couleurs','Themes and colors'],['Apparence de l’overlay uniquement','Overlay appearance only'],['Thème global','Global theme'],['Preset','Preset'],['Restaurer ce thème','Restore this theme'],
    ['Lueur du texte','Text glow'],['Activer la lueur','Enable glow'],['Diffusion','Spread'],['Dégradé du texte','Text gradient'],['Activer le dégradé','Enable gradient'],
    ['Début','Start'],['Fin','End'],['Angle','Angle'],['Appliquer les effets','Apply effects'],['Aperçu du thème','Theme preview'],['Données de démonstration','Demo data'],
    ['Style d’un widget','Widget style'],['Style et effets','Style and effects'],['Couleurs','Colors'],['Suivre le thème','Follow theme'],['Personnalisées','Custom'],['Texte','Text'],['Fond','Background'],['Bordure','Border'],['Lueur','Glow'],['Thème','Theme'],['Activer','Enable'],['Couleur','Color'],
    ['Animation d’entrée','Entrance animation'],['Aucune','None'],['Fondu','Fade'],['Glissement vers le haut','Slide up'],['Zoom avant','Zoom in'],['Vague de lettres','Letter wave'],
    ['Pulsation','Pulse'],['Balancement','Sway'],['Rebond','Bounce'],['En continu','Loop'],['Vitesse de l’animation','Animation speed'],
    ['Aperçu de l’animation','Preview animation'],['L’animation commence quand le widget apparaît. Activez « En continu » pour la répéter tant qu’il est affiché.','The animation starts when the widget appears. Enable Loop to repeat it while the widget is visible.'],['Animation d’entrée invalide.','Invalid entrance animation.'],
    ['Couleurs par lettre','Colors by letter'],['Position','Position'],['Rétablir cette lettre','Reset this letter'],['Rétablir toutes les lettres','Reset all letters'],
    ['Les couleurs suivent la position dans le texte, y compris les espaces.','Colors follow the position in the text, including spaces.'],['Couleurs par lettre enregistrées.','Letter colors saved.'],
    ['Appliquer au widget','Apply to widget'],['Revenir au thème','Return to theme'],['Le widget suit le thème.','Widget follows theme.'],['Couleurs du cadre personnalisées.','Custom background or border.'],
    ['Source Clone Hero simulée','Simulated Clone Hero source'],['Connexion au Tableau de bord…','Connecting to the Dashboard…'],['Préparation de ReShade','Preparing ReShade'],
    ['Effets disponibles','Available effects'],['Profils d’overlay enregistrés','Saved overlay profiles'],['Destination de l’aperçu','Preview destination'],
    ['Annuler (Ctrl+Z)','Undo (Ctrl+Z)'],['Rétablir (Ctrl+Maj+Z)','Redo (Ctrl+Shift+Z)'],['Alignement de la sélection','Selection alignment'],
    ['Parcours de démonstration','Demo flow'],['Sélection des widgets','Widget selection'],['Analyse de la bibliothèque en cours','Library scan in progress'],
    ['Versions à comparer, défilement horizontal','Versions to compare, horizontal scrolling'],['Sélection des copies à envoyer à la Corbeille','Copies selected for Recycle Bin'],
    ['Charts du catalogue','Catalogue charts'],['File et historique des téléchargements','Download queue and history'],
    ['Démonstration déterministe : aucune donnée du jeu réel.','Deterministic demo: no real game data.'],
    ['Un morceau exporté ne confirme pas que la chart est en cours ; le menu, le chargement et les résultats ne sont pas distingués.','An exported song does not confirm that the chart is currently being played; menus, loading and results cannot be distinguished.'],
    ['ReShade à connecter','ReShade not connected'],['À préparer','Needs preparation'],
    ['ReShade — crosire et contributeurs. Téléchargement officiel depuis reshade.me.','ReShade — crosire and contributors. Official download from reshade.me.'],
    ['Les effets apparaîtront à la connexion.','Effects will appear after connection.'],['Connectez ReShade pour modifier les paramètres.','Connect ReShade to edit settings.'],
    ['Moteur indépendant de ReShade. La restauration remet le module précédent en place.','Independent from ReShade. Restoring puts the previous module back in place.'],
    ['Module à installer','Module not installed'],['Le module s’installe lorsque le jeu est fermé. Il sera chargé au prochain lancement de Clone Hero.','The module installs while the game is closed. It will load the next time Clone Hero starts.'],
    ['Les réglages sont enregistrés automatiquement et transmis au module pendant le jeu. L’état ci-dessus confirme si le module répond.','Settings are saved automatically and sent to the module while playing. The status above confirms whether the module is responding.'],
    ['Enregistrez les widgets, leurs tailles, couleurs et verrouillages, le thème et les dispositions Jeu et Stream. Cliquez sur un profil pour l’appliquer.','Save widgets, sizes, colors, locks, theme, and Game and Stream layouts. Click a profile to apply it.'],
    ['20 profils enregistrés. Mettez à jour un profil existant ou supprimez-en un pour en créer un autre.','20 profiles saved. Update or delete an existing profile before creating another.'],
    ['L’application et l’enregistrement des profils sont indisponibles. Fermez puis rouvrez le Tableau de bord pour les recharger.','Applying and saving profiles is unavailable. Close and reopen the Dashboard to reload them.'],
    ['Les morceaux, la connexion à Clone Hero, le port et l’activation du serveur Stream restent indépendants des profils.','Songs, the Clone Hero connection, port and Stream server activation remain independent from profiles.'],
    ['Le morceau apparaîtra en jeu et restera visible en pause.','The song will appear while playing and remain visible while paused.'],
    ['Maj + clic : sélection multiple · Alt : déplacement libre · Échap : annuler le geste','Shift + click: multi-select · Alt: free movement · Esc: cancel the gesture'],
    ['Flèches : 1 px · Maj + flèches : 10 px · Un widget seul s’aligne sur le canvas.','Arrow keys: 1 px · Shift + arrows: 10 px · A single widget snaps to the canvas.'],
    ['Menu → Chargement → En jeu → Pause → Reprise → Résultats → Menu','Menu → Loading → Playing → Pause → Resume → Results → Menu'],
    ['Protège sa position et son cadre dans Jeu et Stream. Son style et sa visibilité restent modifiables.','Protects its position and frame in Game and Stream. Its style and visibility remain editable.'],
    ['Les widgets masqués restent modifiables en fantôme. Placement sur une grille de 1 280 × 720, centrée dans les formats personnalisés.','Hidden widgets remain editable as ghosts. Placement uses a 1,280 × 720 grid centered in custom formats.'],
    ['Réglez la taille du texte avec − / + ou en pixels. Les changements sont immédiats, pour Jeu et Stream.','Adjust text size with − / + or in pixels. Changes apply immediately to Game and Stream.'],
    ['Titre du morceau','Song title'],['Créateur de la chart','Charter'],
    ['Destination : overlay du jeu','Destination: game overlay'],['Non affiché dans le jeu','Not displayed in the game'],
    ['Aucun widget activé pour le Stream','No widget enabled for Stream'],['Aucun widget à afficher','No widget to display'],
    ['La chart est terminée. Les informations du morceau sont masquées.','The chart has ended. Song information is hidden.'],
    ['Choisissez Jeu ou Stream dans l’aperçu pour modifier chaque disposition. Les couleurs restent partagées.','Choose Game or Stream in the preview to edit each layout. Colors remain shared.'],
    ['Le scan relit toute la bibliothèque. Actualiser recherche les ajouts, suppressions et modifications.','A full scan rereads the entire library. Refresh checks for additions, removals and changes.'],
    ['Analyse complète de la bibliothèque…','Full library scan…'],['traités ·','processed ·'],['charts repérées','charts found'],
    ['L’actualisation au démarrage reste rapide ; elle ne lance pas de scan complet.','Startup refresh stays fast; it does not run a full scan.'],
    ['Doublons possibles : mêmes titre, artiste et créateur, dans des emplacements distincts. Les versions peuvent différer.','Possible duplicates: same title, artist and charter in different locations. Versions may differ.'],
    ['Vérifie les notes, l’audio et le contenu de tous les groupes détectés. Les groupes sont traités un par un pour éviter de saturer le disque. Aucune copie n’est supprimée automatiquement.','Checks notes, audio and contents for every detected group. Groups are processed one at a time to avoid saturating the disk. No copy is deleted automatically.'],
    ['Son analyse démarrera automatiquement pour retrouver vos charts installées.','Scanning starts automatically to find your installed charts.'],
    ['Charts installées dans la bibliothèque locale','Charts installed in the local library'],['0 résultat','0 results'],
    ['« Conserver cette version » enregistre uniquement votre préférence. Aucun fichier n’est supprimé, déplacé ou modifié par ce choix ; toutes les versions restent dans vos dossiers.','“Keep this version” only saves your preference. No file is deleted, moved or modified; all versions remain in their folders.'],
    ['Les groupes identiques ont un fichier de notes au contenu strictement identique, dans le même format. La comparaison inclut les métadonnées et l’encodage du fichier. Les notes .chart et MIDI ne sont pas comparées entre elles. Des notes identiques ne prouvent pas que les fichiers audio sont identiques.','Identical groups have strictly identical note-file contents in the same format. Comparison includes metadata and file encoding. .chart and MIDI notes are not compared with each other. Identical notes do not prove that audio files are identical.'],
    ['Analyse en cours. Les versions restent visibles ; attendez sa fin pour enregistrer un choix.','Scan in progress. Versions remain visible; wait for it to finish before saving a choice.'],
    ['Choisissez d’abord une version à conserver. ChartsHub vérifie ensuite automatiquement les notes, l’audio et tous les fichiers. Cochez individuellement les copies à supprimer ; aucune copie n’est sélectionnée automatiquement. Les copies non cochées restent en place. Après une confirmation finale, les dossiers sélectionnés, avec tout leur contenu, ou les fichiers .sng indiqués seront envoyés à la Corbeille Windows. Aucune suppression définitive.','First choose a version to keep. ChartsHub then automatically verifies notes, audio and all files. Select each copy to delete individually; no copy is selected automatically. Unchecked copies stay in place. After final confirmation, the selected folders with all their contents, or the listed .sng files, are sent to the Windows Recycle Bin. No permanent deletion.'],
    ['Les chemins ci-dessous sont relatifs au dossier Songs et désignent les éléments entiers concernés.','The paths below are relative to the Songs folder and identify the complete items involved.'],
    ['Catalogue de démonstration · Ces exemples ne peuvent pas être associés à votre bibliothèque.','Demo catalogue · These examples cannot be linked to your library.'],
    ['Ces filtres portent sur le catalogue chargé. Choisissez vos filtres, puis lancez Rechercher.','These filters apply to the loaded catalogue. Choose your filters, then run Search.'],
    ['Chargement du morceau local…','Loading local song…'],['Recherche de versions à partir du titre et de l’artiste.','Searching versions from the title and artist.'],
    ['« Correspondance possible » désigne une suggestion basée sur les métadonnées. Seule une association confirmée par vous affiche « Liée à votre bibliothèque ». Pour associer une chart, utilisez','“Possible match” is a metadata-based suggestion. Only a link you confirm displays “Linked to your library”. To link a chart, use'],
    ['dans la bibliothèque locale.','in the local library.'],['Le catalogue ou la bibliothèque a changé. Rechargez les résultats avant d’associer une chart.','The catalogue or library changed. Reload results before linking a chart.'],
    ['Lancez une recherche ou comparez un morceau de votre bibliothèque. Aucune recherche ne démarre automatiquement.','Start a search or compare a song from your library. No search starts automatically.'],
    ['La pause conserve les fichiers terminés. À la reprise, le fichier interrompu recommence depuis le début.','Pausing keeps completed files. When resumed, the interrupted file starts again from the beginning.'],
    ['Retirer un élément incomplet supprime ses fichiers temporaires. Les dossiers terminés sont conservés.','Removing an incomplete item deletes its temporary files. Completed folders are kept.'],
    ['Les fichiers sont préparés dans le dossier choisi. Pour Quick Import, les nouvelles charts doivent être téléchargées dans le dossier Songs sélectionné dans Bibliothèque et le module compatible doit être connecté. Sinon, utilisez le scan habituel de Clone Hero après installation dans Songs.','Files are prepared in your chosen folder. For Quick Import, new charts must be downloaded into the Songs folder selected in Library and the compatible module must be connected. Otherwise, use the regular Clone Hero scan after installing the files in Songs.'],
    ['Personnalisée','Custom'],['Le port se modifie quand le serveur est arrêté.','The port can be changed while the server is stopped.'],
    ['Activez les éléments à diffuser. Leur réglage global « Widgets affichés » reste également pris en compte.','Enable the items to broadcast. Their global “Displayed widgets” setting also applies.'],
    ['Aucun widget n’est activé pour le Stream. Cochez au moins un élément ci-dessus.','No widget is enabled for Stream. Select at least one item above.'],
    ['La résolution de sortie conserve les placements sur la grille 1 280 × 720 ; les formats personnalisés centrent cette grille. Aucun morceau n’est envoyé depuis les aperçus de démonstration.','Output resolution preserves placements on the 1,280 × 720 grid; custom formats center that grid. No song is sent from demo previews.'],
    ['Ces réglages changent l’overlay et son aperçu. L’interface ChartsHub conserve son apparence. Dans les menus, activez','These settings change the overlay and its preview. The ChartsHub interface keeps its appearance. In the menus, enable'],
    ['pour voir les couleurs sur la chanson de démonstration.','to see colors on the demo song.'],['Un preset change la palette et les effets. Les placements et les styles personnalisés restent conservés.','A preset changes the palette and effects. Placements and custom styles remain saved.'],
    ['Opacité','Opacity'],['Progression · à venir','Progress · coming soon'],
    ['Cliquez sur un carré coloré pour choisir sa couleur à la souris. Réglez l’opacité avec le curseur : 0 % transparent, 100 % opaque. La palette s’enregistre à la fin du choix. La saisie HEX, RGB ou HSL reste disponible.','Click a color square to choose with the mouse. Adjust opacity with the slider: 0% transparent, 100% opaque. The palette saves when the choice is complete. HEX, RGB and HSL input remains available.'],
    ['La couleur « Progression » est conservée pour les futurs widgets de progression.','The “Progress” color is reserved for future progress widgets.'],['Effets enregistrés.','Effects saved.'],
    ['Tous les widgets sont montrés ici, sans modifier leur visibilité dans le jeu.','All widgets are shown here without changing their in-game visibility.'],
    ['Personnalisez un élément indépendamment du thème global.','Customize an item independently from the global theme.'],
    ['Couleurs d’origine','Original colors'],
    ['La couleur du widget s’applique quand l’option est décochée et aux portions sans couleur d’origine. Les couleurs par lettre restent prioritaires.','The widget color applies when this option is off and to text without an original color. Letter colors take priority.'],
    ['Les effets suivent le thème tant que vous ne les modifiez pas ici. Une couleur de texte personnalisée remplace le dégradé global ; un dégradé propre au widget peut le réactiver. Revenir au thème conserve la position, la taille et la police.','Effects follow the theme until you change them here. A custom text color replaces the global gradient; a widget-specific gradient can enable it again. Returning to the theme keeps position, size and font.'],
    ['La démonstration utilise un scénario local. Choisissez Direct Clone Hero pour lire les informations exportées par le jeu.','The demo uses a local scenario. Choose Direct Clone Hero to read information exported by the game.'],
    ['En attente d’un morceau','Waiting for a song'],['En attente','Waiting'],
    ['Clone Hero est fermé. En attente d’une nouvelle session.','Clone Hero is closed. Waiting for a new session.'],
    ['Aucun titre exporté. En attente d’un chart.','No title exported. Waiting for a chart.'],
    ['Export présent. En attente d’une nouvelle écriture de Clone Hero pour éviter un ancien titre.','Export found. Waiting for a fresh Clone Hero update to avoid showing a stale title.'],
    ['Nouvel export détecté. Vérification de sa stabilité.','New export detected. Checking stability.'],
    ['Export actif : titre, artiste et charter disponibles. L’état de jeu et la pause restent inconnus.','Active export: title, artist and charter are available. Exact gameplay state and pause remain unknown.'],
    ['La lecture de l’export Clone Hero a échoué.','Failed to read the Clone Hero export.'],['Vérification du fichier d’export natif.','Checking native export file.'],
    ['Export natif détecté. La source est arrêtée.','Native export detected. The source is stopped.'],['La source Clone Hero est arrêtée.','The Clone Hero source is stopped.'],
    ['Installé · en attente de ReShade','Installed · waiting for ReShade'],['Réinstaller l’intégration','Reinstall integration'],
    ['Pont installé. Lancez Clone Hero pour afficher ses effets ReShade.','Bridge installed. Start Clone Hero to display ReShade effects.'],
    ['Pont installé, en attente de ReShade. Le chargement des shaders peut prendre quelques secondes.','Bridge installed, waiting for ReShade. Loading shaders may take a few seconds.'],
    ['ReShade connecté. Choisissez les effets à activer.','ReShade connected. Choose the effects to enable.'],['ReShade charge les effets du jeu.','ReShade is loading the game effects.'],
    ['Choisissez le dossier de Clone Hero.','Choose the Clone Hero folder.'],['Le pont ReShade est disponible sur Windows 64 bits.','The ReShade bridge is available on 64-bit Windows.'],
    ['Connectez ChartsHub pour rétablir ReShade et retrouver ses effets.','Connect ChartsHub to restore ReShade and access its effects.'],
    ['ReShade est présent. Installez le pont pour le piloter depuis ChartsHub.','ReShade is present. Install the bridge to control it from ChartsHub.'],
    ['ReShade avec prise en charge des add-ons est requis dans ce dossier.','ReShade with add-on support is required in this folder.'],
    ['Préparez ReShade pour cette installation de Clone Hero.','Prepare ReShade for this Clone Hero installation.'],
    ['À préparer','Needs preparation'],['Prêt à installer','Ready to install'],['Installation…','Installing…'],['Installation terminée','Installation complete'],['À vérifier','Needs attention'],['Déjà installé','Already installed'],
    ['Masquer l’assistant','Hide setup assistant'],['Préparer de nouveau','Prepare again'],['Téléchargement en cours','Download in progress'],
    ['Le dossier a changé. Préparez de nouveau l’installation pour la nouvelle cible.','The folder changed. Prepare the installation again for the new target.'],
    ['Le choix du pack a changé. Préparez de nouveau le téléchargement.','The pack selection changed. Prepare the download again.'],
    ['La version et les fichiers choisis sont déjà présents. Aucun fichier à installer.','The selected version and files are already present. Nothing to install.'],
    ['Fermez Clone Hero pour installer ces fichiers.','Close Clone Hero before installing these files.'],
    ['Actualisez l’état du jeu pour vérifier sa fermeture avant l’installation.','Refresh game status to confirm it is closed before installation.'],
    ['Vérifiez le dossier et les fichiers, puis cliquez sur « Installer dans Clone Hero ».','Review the folder and files, then click “Install in Clone Hero”.'],
    ['Relancez Clone Hero pour connecter ReShade et choisir vos effets.','Restart Clone Hero to connect ReShade and choose your effects.'],
    ['Préparation annulée.','Preparation cancelled.'],['Vérification du dossier du jeu…','Checking the game folder…'],
    ['Fichiers prêts. Fermez Clone Hero, puis installez dans le dossier affiché.','Files ready. Close Clone Hero, then install into the displayed folder.'],
    ['ReShade et les fichiers choisis sont déjà installés.','ReShade and the selected files are already installed.'],
    ['Bloom, grain, netteté…','Bloom, grain, sharpness…'],
    ['Installé · effet non confirmé','Installed · effect not confirmed'],['Module prêt · filtres désactivés','Module ready · filters disabled'],
    ['Transmission en cours','Applying change'],['Filtres actifs dans le jeu','Filters active in game'],['Module à installer','Module not installed'],['À configurer','Needs configuration'],
    ['Lancez ou redémarrez Clone Hero pour charger le module. Son installation seule ne confirme pas que les effets sont appliqués.','Start or restart Clone Hero to load the module. Installation alone does not confirm that effects are being applied.'],
    ['Le module répond ; la confirmation du changement d’activation est attendue.','The module is responding; waiting for the enable/disable change to be confirmed.'],
    ['Le module ChartsHub confirme le traitement de l’image de Clone Hero.','The ChartsHub module confirms that it is processing the Clone Hero image.'],
    ['Le module répond. Activez les filtres pour appliquer le style choisi.','The module is responding. Enable filters to apply the selected style.'],
    ['Choisissez le dossier du jeu, puis installez le module ChartsHub.','Choose the game folder, then install the ChartsHub module.'],
    ['En attente d’un morceau · consultez le diagnostic de la source.','Waiting for a song · see the source diagnostic.'],
    ['Affichage du morceau exporté par Clone Hero.','Display the song exported by Clone Hero.'],
    ['La lecture, la pause et les menus ne sont pas détectés.','Playing, pause and menus are not detected.'],
    ['Le titre, l’artiste et le créateur proviennent de currentsong.txt. L’instrument, la difficulté et l’état exact du jeu ne sont pas fournis.','Title, artist and charter come from currentsong.txt. Instrument, difficulty and exact game state are not provided.'],
    ['Source : export natif Clone Hero · lecture et pause indéterminées','Source: native Clone Hero export · playing and pause undetermined'],
    ['Source : Mock Clone Hero · Démonstration locale','Source: Mock Clone Hero · Local demo']
  ]);

  const rules = [
    [/^(Taille du texte|Réduire le texte|Agrandir le texte) · (.+)$/, m => {
      const label = m[1] === 'Taille du texte' ? tr('Taille du texte', 'Text size')
        : m[1] === 'Réduire le texte' ? tr('Réduire le texte', 'Decrease text size') : tr('Agrandir le texte', 'Increase text size');
      return tr('{action} · {widget}', '{action} · {widget}', { action: label, widget: translate(m[2]) });
    }],
    [/^Redimensionner : (haut droite|bas droite|bas gauche|haut gauche|haut|droite|bas|gauche)$/, m => {
      const positions = { 'haut droite': tr('haut droite', 'top right'), 'bas droite': tr('bas droite', 'bottom right'),
        'bas gauche': tr('bas gauche', 'bottom left'), 'haut gauche': tr('haut gauche', 'top left'),
        haut: tr('haut', 'top'), droite: tr('droite', 'right'), bas: tr('bas', 'bottom'), gauche: tr('gauche', 'left') };
      return tr('Redimensionner : {position}', 'Resize: {position}', { position: positions[m[1]] });
    }],
    [/^(\d+) connexion(?:s)? aux widgets$/, m => m[1] === '1' ? tr('{count} connexion aux widgets', '{count} widget connection', { count: m[1] })
      : tr('{count} connexions aux widgets', '{count} widget connections', { count: m[1] })],
    [/^(\d+) widget(s?) sélectionné(?:s)?( · déplacement et alignement groupés)?$/, m => {
      const count = m[1];
      if (m[3]) return tr('{count} widgets sélectionnés · déplacement et alignement groupés', '{count} widgets selected · move and align together', { count });
      return m[2] ? tr('{count} widgets sélectionnés', '{count} widgets selected', { count }) : tr('{count} widget sélectionné', '{count} widget selected', { count });
    }],
    [/^(.+) · (verrouillé|masqué)$/, m => m[2] === 'verrouillé' ? tr('{widget} · verrouillé', '{widget} · locked', { widget: translate(m[1]) })
      : tr('{widget} · masqué', '{widget} · hidden', { widget: translate(m[1]) })],
    [/^\+(.+) nouveau\(x\) · (.+) ignoré\(s\)$/, m => tr('+{added} nouveau(x) · {skipped} ignoré(s)', '+{added} new · {skipped} skipped', { added: m[1], skipped: m[2] })],
    [/^Écoulé : (.+) · Temps restant indéterminé$/, m => tr('Écoulé : {elapsed} · Temps restant indéterminé', 'Elapsed: {elapsed} · Remaining time unknown', { elapsed: m[1] })],
    [/^Écoulé : (.+) · Restant estimé : environ (.+)$/, m => tr('Écoulé : {elapsed} · Restant estimé : environ {remaining}', 'Elapsed: {elapsed} · Estimated remaining: about {remaining}', { elapsed: m[1], remaining: m[2] })],
    [/^(.+) sur (.+) résultat(?:s)? affiché(?:s)?(?: · (Chargement de la suite…|Suite indisponible))?$/, m => {
      const values = { shown: m[1], total: m[2] };
      if (m[3] === 'Suite indisponible') return tr('{shown} sur {total} résultats affichés · Suite indisponible', '{shown} of {total} results displayed · More results unavailable', values);
      if (m[3]) return tr('{shown} sur {total} résultats affichés · Chargement de la suite…', '{shown} of {total} results displayed · Loading more…', values);
      return tr('{shown} sur {total} résultats affichés', '{shown} of {total} results displayed', values);
    }],
    [/^Arrêt de la vérification en cours : (.+) \/ (.+) groupes\. Les résultats terminés seront conservés\.$/, m => tr('Arrêt de la vérification en cours : {done} / {total} groupes. Les résultats terminés seront conservés.', 'Stopping verification: {done} / {total} groups. Completed results will be kept.', { done: m[1], total: m[2] })],
    [/^Vérification interrompue : (.+) \/ (.+) groupe\(s\) vérifié\(s\)\. (.+) Aucun fichier n’a été supprimé\.$/, m => tr('Vérification interrompue : {done} / {total} groupe(s) vérifié(s). {details} Aucun fichier n’a été supprimé.', 'Verification interrupted: {done} / {total} group(s) checked. {details} No files were deleted.', { done: m[1], total: m[2], details: translate(m[3]) })],
    [/^Comparer les fichiers · (\d+) différence\(s\)$/, m => tr('Comparer les fichiers · {count} différence(s)', 'Compare files · {count} difference(s)', { count: m[1] })],
    [/^(\d+) identique\(s\) · (\d+) modifié\(s\) · (\d+) uniquement dans la version conservée · (\d+) uniquement dans cette copie · (\d+) non vérifié\(s\)$/, m => tr('{identical} identique(s) · {changed} modifié(s) · {kept} uniquement dans la version conservée · {copy} uniquement dans cette copie · {unverified} non vérifié(s)', '{identical} identical · {changed} changed · {kept} only in the kept version · {copy} only in this copy · {unverified} unverified', { identical: m[1], changed: m[2], kept: m[3], copy: m[4], unverified: m[5] })],
    [/^Choisissez le dossier de destination, puis utilisez .*Ajouter à la file.* sur une chart téléchargeable\.$/, () => tr('Choisissez le dossier de destination, puis utilisez « Ajouter à la file » sur une chart téléchargeable.', 'Choose a destination folder, then use “Add to queue” on a downloadable chart.')],
    [/^\+(.+) ajouté(?:s)? · −(.+) supprimé(?:s)? · (.+) modifié(?:s)?$/, m => tr('+{added} ajouté(s) · −{removed} supprimé(s) · {changed} modifié(s)', '+{added} added · −{removed} removed · {changed} modified', { added: m[1], removed: m[2], changed: m[3] })],
    [/^(.+) avertissement(?:s)? · (.+) élément(?:s)? ignoré(?:s)? lors de la dernière analyse\.$/, m => tr('{warnings} avertissement(s) · {skipped} élément(s) ignoré(s) lors de la dernière analyse.', '{warnings} warning(s) · {skipped} item(s) skipped during the last scan.', { warnings: m[1], skipped: m[2] })],
    [/^(.+) source(?:s)? connectée(?:s)?$/, m => tr('{count} source(s) connectée(s)', '{count} connected source(s)', { count: m[1] })],
    [/^(.+) résultat(?:s)?$/, m => tr('{count} résultat(s)', '{count} result(s)', { count: m[1] })],
    [/^(\d[\d\s.,]*) morceau(x?)$/, m => m[2] ? tr('{count} morceaux', '{count} songs', { count: m[1] }) : tr('{count} morceau', '{count} song', { count: m[1] })],
    [/^(\d[\d\s.,]*) téléchargement(s?)$/, m => m[2] ? tr('{count} téléchargements', '{count} downloads', { count: m[1] }) : tr('{count} téléchargement', '{count} download', { count: m[1] })],
    [/^Doublon possible \((.+)\)$/, m => tr('Doublon possible ({reason})', 'Possible duplicate ({reason})', { reason: m[1] })],
    [/^Prêt à nettoyer · (.+) copie\(s\) vérifiée\(s\)$/, m => m[1] === '1' ? tr('Prêt à nettoyer · {count} copie vérifiée', 'Ready to clean · {count} verified copy', { count: m[1] })
      : tr('Prêt à nettoyer · {count} copies vérifiées', 'Ready to clean · {count} verified copies', { count: m[1] })],
    [/^Vérification (.+) \/ (.+)…$/, m => tr('Vérification {done} / {total}…', 'Checking {done} / {total}…', { done: m[1], total: m[2] })],
    [/^Vérification des notes, de l’audio et des fichiers : (.+) \/ (.+) groupes\.$/, m => tr('Vérification des notes, de l’audio et des fichiers : {done} / {total} groupes.', 'Checking notes, audio and files: {done} / {total} groups.', { done: m[1], total: m[2] })],
    [/^(\d[\d\s.,]*) groupe\(s\) prêt\(s\) · (\d[\d\s.,]*) choix de version requis · (\d[\d\s.,]*) bloqué\(s\) · (\d[\d\s.,]*) copie\(s\) identique\(s\) prête\(s\) à sélectionner\. Ouvrez « Comparer » pour connaître les raisons précises\.$/, m => tr('{ready} groupe(s) prêt(s) · {choices} choix de version requis · {blocked} bloqué(s) · {identical} copie(s) identique(s) prête(s) à sélectionner. Ouvrez « Comparer » pour connaître les raisons précises.', '{ready} ready group(s) · {choices} keeper choice(s) required · {blocked} blocked · {identical} identical copy/copies ready to select. Open “Compare” to see the exact reasons.', { ready: m[1], choices: m[2], blocked: m[3], identical: m[4] })],
    [/^Comparer les versions · (.+)$/, m => tr("Comparer les versions · {song}", "Compare versions · {song}", { song: m[1] })],
    [/^Créateur : (.+)$/, m => tr("Créateur : {name}", "Charter: {name}", { name: m[1] })],
    [/^Chart : (.+)$/, m => tr("Chart : {title}", "Chart: {title}", { title: m[1] })],
    [/^Instruments : (.+)$/, m => tr("Instruments : {instruments}", "Instruments: {instruments}", { instruments: m[1] })],
    [/^Difficultés : (.+)$/, m => tr("Difficultés : {difficulties}", "Difficulties: {difficulties}", { difficulties: m[1] })],
    [/^Ouvrir le dossier (.+)$/, m => tr("Ouvrir le dossier {folder}", "Open folder {folder}", { folder: m[1] })],
    [/^Conserver cette version : (.+)$/, m => tr("Conserver cette version : {version}", "Keep this version: {version}", { version: m[1] })],
    [/^Sélectionner cette copie : (.+)$/, m => tr("Sélectionner cette copie : {copy}", "Select this copy: {copy}", { copy: m[1] })],
    [/^Supprimer cette copie : (.+)$/, m => tr("Supprimer cette copie : {copy}", "Delete this copy: {copy}", { copy: m[1] })],
    [/^Suppression manuelle uniquement : (.+)$/, m => tr("Suppression manuelle uniquement : {reason}", "Manual deletion only: {reason}", { reason: m[1] })],
    [/^Suppression bloquée : (.+)$/, m => tr("Suppression bloquée : {reason}", "Deletion blocked: {reason}", { reason: m[1] })],
    [/^Supprimer quand même cette copie : (.+)$/, m => tr("Supprimer quand même cette copie : {copy}", "Delete this copy anyway: {copy}", { copy: m[1] })],
    [/^(.+) autre\(s\) version\(s\) sont entièrement vérifiées, mais leurs notes, leur audio ou certains fichiers diffèrent\. Utilisez « Supprimer quand même » uniquement si vous acceptez de perdre ces différences\.$/, m => tr("{count} autre(s) version(s) sont entièrement vérifiées, mais leurs notes, leur audio ou certains fichiers diffèrent. Utilisez « Supprimer quand même » uniquement si vous acceptez de perdre ces différences.", "{count} other version(s) are fully verified, but their notes, audio or some files differ. Use “Delete anyway” only if you accept losing those differences.", { count: m[1] })],
    [/^1 copie vérifiée mais différente envoyée à la Corbeille Windows\. Version conservée : (.+)\.$/, m => tr("1 copie vérifiée mais différente envoyée à la Corbeille Windows. Version conservée : {version}.", "1 verified but different copy sent to the Windows Recycle Bin. Kept version: {version}.", { version: m[1] })],
    [/^Envoyer les (.+) copies sélectionnées à la Corbeille…$/, m => tr("Envoyer les {count} copies sélectionnées à la Corbeille…", "Send the {count} selected copies to the Recycle Bin…", { count: m[1] })],
    [/^(.+) copie\(s\) sélectionnée\(s\) · (.+) octets\. (.+) autre\(s\) copie\(s\) non cochée\(s\) restent en place\. La version conservée est protégée\.$/, m => tr('{selected} copie(s) sélectionnée(s) · {bytes} octets. {unchecked} autre(s) copie(s) non cochée(s) restent en place. La version conservée est protégée.', '{selected} selected copy/copies · {bytes} bytes. {unchecked} other unchecked copy/copies stay in place. The kept version is protected.', { selected: m[1], bytes: m[2], unchecked: m[3] })],
    [/^(.+) copie\(s\) vérifiée\(s\) disponible\(s\)\. Cochez individuellement les copies à envoyer à la Corbeille\.(?: (.+) version\(s\) vérifiée\(s\) mais différente\(s\) peuvent être supprimées manuellement\.)?(?: (.+) version\(s\) restent protégées\.)? Aucune copie n’est sélectionnée automatiquement\.$/, m => [
      tr('{available} copie(s) vérifiée(s) disponible(s). Cochez individuellement les copies à envoyer à la Corbeille.', '{available} verified copy/copies available. Select each copy to send to the Recycle Bin individually.', { available: m[1] }),
      m[2] && tr('{different} version(s) vérifiée(s) mais différente(s) peuvent être supprimées manuellement.', '{different} verified but different version(s) can be deleted manually.', { different: m[2] }),
      m[3] && tr('{protected} version(s) restent protégées.', '{protected} version(s) remain protected.', { protected: m[3] }),
      tr('Aucune copie n’est sélectionnée automatiquement.', 'No copy is selected automatically.')
    ].filter(Boolean).join(' ')],
    [/^Appliquer le profil (.+)$/, m => tr("Appliquer le profil {name}", "Apply profile {name}", { name: m[1] })],
    [/^Gérer le profil (.+)$/, m => tr("Gérer le profil {name}", "Manage profile {name}", { name: m[1] })],
    [/^Profil actif : (.+)$/, m => tr("Profil actif : {name}", "Active profile: {name}", { name: m[1] })],
    [/^Profil à mettre à jour : (.+)$/, m => tr("Profil à mettre à jour : {name}", "Profile to update: {name}", { name: m[1] })],
    [/^Fichier : (.+)$/, m => tr("Fichier : {file}", "File: {file}", { file: m[1] })],
    [/^Dernière analyse : (.+)$/, m => tr("Dernière analyse : {date}", "Last scan: {date}", { date: m[1] })],
    [/^Catalogue chargé le (.+)$/, m => tr("Catalogue chargé le {date}", "Catalogue loaded {date}", { date: m[1] })],
    [/^Enregistré le (.+) à (.+)$/, m => tr('Enregistré le {date} à {time}', 'Saved on {date} at {time}', { date: m[1], time: m[2] })],
    [/^Envoyer (.+) copies à la Corbeille$/, m => tr('Envoyer {count} copies à la Corbeille', 'Send {count} copies to Recycle Bin', { count: m[1] })],
    [/^(.+) copie\(s\) sélectionnée\(s\)\. La version conservée est exclue\.$/, m => tr('{count} copie(s) sélectionnée(s). La version conservée est exclue.', '{count} selected copy/copies. The kept version is excluded.', { count: m[1] })],
    [/^(.+) versions · (.+) fichiers de notes lisibles · (.+) groupes de notes · (.+) groupes identiques · (.+) non vérifiées$/, m => tr('{versions} versions · {files} fichiers de notes lisibles · {noteGroups} groupes de notes · {identicalGroups} groupes identiques · {unverified} non vérifiées', '{versions} versions · {files} readable note files · {noteGroups} note groups · {identicalGroups} identical groups · {unverified} unverified', { versions: m[1], files: m[2], noteGroups: m[3], identicalGroups: m[4], unverified: m[5] })],
    [/^Notes identiques · groupe (.+) \((.+) versions\)$/, m => tr('Notes identiques · groupe {group} ({versions} versions)', 'Identical notes · group {group} ({versions} versions)', { group: m[1], versions: m[2] })],
    [/^Notes vérifiées · groupe (.+)$/, m => tr('Notes vérifiées · groupe {group}', 'Verified notes · group {group}', { group: m[1] })],
    [/^Audio vérifié · (.+) fichier\(s\) · (.+) octets$/, m => tr('Audio vérifié · {files} fichier(s) · {bytes} octets', 'Audio verified · {files} file(s) · {bytes} bytes', { files: m[1], bytes: m[2] })]
  ];

  const blocked = '[translate=no],[data-user-content],.feed-name,.feed-message,.feed-title,.unified-chat-message,.song-request-viewer,.song-request-title,#local-music-player-panel,#song-requests-panel,code,pre,.companion-widget,.library-relative-path,.library-variant-path,.library-variant h4,.library-variant-metadata,.library-bulk-cleanup-song,.catalogue-item h3,.catalogue-item-artist,.catalogue-item-details,.download-item h3,.download-destination,.profile-item-name,#clonehero-file-path,#library-root,#downloads-root,#reshade-root,#filters-root,#reshade-preset';
  const records = new WeakMap();
  const attrRecords = new WeakMap();
  const attrs = ['placeholder','title','aria-label'];

  const normalizedExact = new Map([...exact].map(pair => [pair[0].normalize('NFC').replace(/\s+/g,' ').trim(), pair]));
  function messageFor(source) {
    const normalized = source.normalize('NFC').replace(/\s+/g,' ').trim();
    const pair = normalizedExact.get(normalized);
    if (pair) return { pair };
    for (const [pattern, render] of rules) {
      const match = normalized.match(pattern);
      if (match) return { render, match };
    }
    return null;
  }
  function blockedElement(element) { return !element || !!element.closest?.(blocked); }
  function translate(source, message = messageFor(source)) {
    if (!message || language === 'fr') return source;
    return message.pair ? tr(...message.pair) : message.render(message.match);
  }
  function textRecord(node) {
    const raw = node.nodeValue ?? '', trimmed = raw.trim();
    if (!trimmed || blockedElement(node.parentElement)) return null;
    let record = records.get(node);
    if (!record || raw !== record.rendered) {
      const message = messageFor(trimmed);
      if (!message) { records.delete(node); return null; }
      record = { source: trimmed, message, leading: raw.match(/^\s*/)?.[0] ?? '', trailing: raw.match(/\s*$/)?.[0] ?? '', rendered: raw };
      records.set(node, record);
    }
    return record;
  }
  function translateText(node) {
    const record = textRecord(node); if (!record) return;
    const value = record.leading + translate(record.source, record.message) + record.trailing;
    record.rendered = value;
    if (node.nodeValue !== value) node.nodeValue = value;
  }
  function translateAttr(element, attr) {
    if (blockedElement(element) || !element.hasAttribute?.(attr)) return;
    const raw = element.getAttribute(attr); if (!raw) return;
    let all = attrRecords.get(element); if (!all) { all = new Map(); attrRecords.set(element, all); }
    let record = all.get(attr);
    if (!record || raw !== record.rendered) {
      const message = messageFor(raw);
      if (!message) { all.delete(attr); return; }
      record = { source: raw, message, rendered: raw }; all.set(attr, record);
    }
    const value = translate(record.source, record.message); record.rendered = value;
    if (raw !== value) element.setAttribute(attr, value);
  }
  function scan(root = document.body) {
    if (!root) return;
    writing = true;
    try {
      if (root.nodeType === Node.TEXT_NODE) translateText(root);
      else {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let node; while ((node = walker.nextNode())) translateText(node);
        if (root.nodeType === Node.ELEMENT_NODE) for (const attr of attrs) translateAttr(root, attr);
        for (const element of root.querySelectorAll?.('[placeholder],[title],[aria-label]') ?? []) for (const attr of attrs) translateAttr(element, attr);
      }
    } finally { writing = false; }
  }
  function refresh() { scan(document.body); }
  const dashboardTitle = ['ChartsHub · Tableau de bord', 'ChartsHub · Dashboard'];
  const updateDashboardTitle = dashboardTitle.includes(document.title);
  function updateTitle() { if (updateDashboardTitle) document.title = tr(...dashboardTitle); }
  function announce() { window.dispatchEvent(new CustomEvent('chartshub:languagechange', { detail: { language } })); }
  function apply(value) {
    const next = locale?.runtime.canonicalize(value) ?? (value === 'fr' || value === 'en' ? value : null);
    if (!next || next === language) return language;
    language = next;
    if (locale) locale.set(next); else document.documentElement.lang = next;
    updateTitle(); refresh(); announce();
    return language;
  }
  if (locale) window.addEventListener('chartshub:locale-ready', event => {
    if (event.detail?.language === language) { updateTitle(); refresh(); announce(); }
  });
  function mount() {
    document.documentElement.lang = language; updateTitle(); refresh();
    const observer = new MutationObserver(recordsList => {
      if (writing) return;
      for (const mutation of recordsList) {
        if (mutation.type === 'characterData') scan(mutation.target);
        else if (mutation.type === 'attributes') translateAttr(mutation.target, mutation.attributeName);
        else for (const node of mutation.addedNodes) scan(node);
      }
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: attrs });
  }
  window.ChartshubCompanionLanguage = Object.freeze({ get: () => language, apply, refresh, translate: source => translate(String(source ?? '')), t: tr });
  document.documentElement.lang = language;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true }); else mount();
})();
