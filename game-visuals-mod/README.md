# ChartsHub Game Visuals

Module facultatif pour l’éditeur visuel de ChartsHub. Il est inactif au démarrage et attend une commande explicite. Les thèmes s’appliquent et se restaurent pendant que le jeu tourne. Le premier chargement du module nécessite un redémarrage de Clone Hero.

## Version du jeu

Les liaisons natives ont été vérifiées dans les assemblages IL2CPP de **Clone Hero 1.1.0.6161, Windows x64**. Le module contrôle les empreintes de `GameAssembly.dll` et des métadonnées avant toute modification. La version 1.1.0.6142 n’est pas annoncée compatible avec cet éditeur tant que ces liaisons visuelles n’y ont pas été vérifiées. Les modules de télémétrie et Quick Import ont leurs propres compatibilités.

## Application réelle et limites

Les modifications utilisent les composants existants du jeu :

- Notes et batterie : géométrie et visibilité des têtes seulement. Le jeu conserve entièrement leurs couleurs et alpha ; les champs RGB, opacité et palettes restent indisponibles dans le jeu. Les couches `Body`, `Anim`, `Open_HOPO` et `Overlay` restent hors des liaisons, afin de préserver les animations et la longueur native des sustains.
- Frettes : seules les surfaces `Base`/`head` réellement chromatiques peuvent recevoir une palette, suivant leur véritable `FretIndex`. Les masques et couches `cover`, `halfCover`, `headCover`, `headLight`, `hook` et `lift` ne reçoivent aucune couleur. L’alpha reste celui du jeu. Dès qu’une animation réécrit un RGB, le module lui cède cette surface. La capacité de palette apparaît uniquement après observation de surfaces stables ; elle peut donc rester indisponible dans certaines parties.
- Highway : sprite de `HighwayScroll`, couleur, opacité, échelle, rotation et texture PNG/JPEG.
- HUD et textes : `BasePlayer.NameText`, `AccuracyText`, compteur de combo, barre Star Power et composants TMP. Les déplacements et dimensions sont relatifs à la disposition d’origine. La taille de police est un multiplicateur de la taille propre à chaque texte. Le mode `colorMode:original` conserve les couleurs du jeu ; `custom` permet aussi un blanc explicite. La couleur de base est suivie lorsque le jeu réécrit un texte, en conservant ses balises de couleur, ses dégradés et son contenu. Les noms de joueurs/profils reconnus gardent leur RGB d’origine. Une couleur HUD/Menu explicitement personnalisée prend priorité sur la règle globale Textes.
- Menus et arrière-plan : composants déclarés par `BaseMenu`, `MenuBackground` et `SongBackground`, couleurs et images. La logique de navigation des menus reste celle du jeu.
- Logo Clone Hero : catégorie `logo`, séparée des textes et des menus, pour l’image Clone Hero du menu principal. Couleur d’origine/personnalisée, visibilité, opacité, échelle et rotation ne sont proposées que si le module annonce la cible dédiée. La présence de cette catégorie dans un profil ne prouve pas qu’un logo a été trouvé dans la scène courante.
- En-têtes de la liste des chansons : catégorie `section`, indépendante de Textes, Menus et Logo. Seuls `color` et `colorMode` sont applicables ; aucune géométrie, visibilité, opacité ou police n’est annoncée pour cette catégorie.
- Effets existants : flammes/éclairs, vitesse de leurs animations et activation de la secousse de caméra existante. Pulsation, rebond et rotation peuvent agir sur les frettes, le HUD et le highway. Le flash reste limité au HUD/highway pour préserver les couches de couleurs natives des frettes.
- Réactions : les hits, erreurs et paliers de combo de 100 utilisent des méthodes natives vérifiées. Le déclenchement Star Power peut être transmis par ChartsHub ; aucun état Star Power n’est inventé dans le module.
- Sons personnalisés : indisponibles dans le jeu avec cette version. Les paramètres importés sont conservés et signalés dans `unsupported`, mais aucun fichier audio n’est lu ou joué par le module. Ils ne bloquent pas l’application des thèmes graphiques. Le son et les réglages audio du jeu ne sont pas modifiés.

Les formes et modèles 3D personnalisés, palettes/opacités des notes et de la batterie, nouvelles polices, bloom, traînées, caméra libre et effets sans liaison vérifiée restent indisponibles dans le jeu. Les champs non appliqués sont explicitement retournés dans `unsupported`. La palette native n’est annoncée que pour les frettes effectivement reconnues. Une ressource incompatible n’est jamais acquittée comme appliquée.

Images : PNG/JPEG de 4096 × 4096 maximum, 16 Mio par fichier, 48 Mio de données importées et 128 Mio de textures décodées au total. WebP et polices ne sont pas décodés par ce module. Tous les sons personnalisés, y compris WAV/Ogg/MP3, restent hors de l’application native : un clip PCM valide a été refusé lors des essais dans le vrai jeu. Aucun autre moteur audio n’est installé pour contourner cette limite.

## Panneau dans le jeu

`ChartsHubVisuals.addon64` est un panneau **Dear ImGui**, hébergé par ReShade existant. **F10** l’ouvre et le ferme. Il propose dix catégories, dont Logo Clone Hero et En-têtes des sections. Les contrôles sont filtrés par les capacités publiées : modes de couleur, RGB, opacités, échelle, rotation, positions, dimensions et tailles de texte ne sont proposés que pour leurs cibles prises en charge. Les ressources importées compatibles sont sélectionnables ; profils et préréglages peuvent être choisis, et le profil enregistré depuis le panneau. L’import des ressources reste dans ChartsHub.

**Appliquer en direct**, activé par défaut, transmet les modifications pendant le réglage. Les valeurs successives d’un curseur ou d’un sélecteur de couleur sont regroupées, avec une cadence limitée et un envoi final au relâchement. Le mode manuel et **Appliquer le brouillon** restent disponibles. Les boutons de test demandent une réaction active et l’acquittement de la révision courante ; ils ne modifient ni le score ni la jauge Star Power du jeu. La restauration fonctionne localement même si ChartsHub est fermé ; les autres actions sont relayées à ChartsHub.

Le mode original conserve les couleurs natives. Le mode personnalisé change la couleur de base, y compris vers le blanc, tout en conservant les balises et dégradés des titres/noms de charteurs ainsi que les couleurs protégées des joueurs/profils. Logo et en-têtes ont leurs propres réglages ; une couleur globale Textes n’est pas un réglage du logo.

L’onglet **Apparence** règle le thème du panneau F10 et son accent, même sans connexion au Tableau de bord. Le thème et l’accent sont enregistrés dans la section `CHARTSHUB_VISUALS` de la configuration ReShade et chargés au prochain lancement. Le style est appliqué pendant le dessin du panneau puis restauré pour le reste de l’interface.

L’addon ne modifie pas le preset ReShade ni les techniques actives. Il ne bloque les entrées du jeu que lorsque le panneau est ouvert et utilisé. Le contrôleur reste facultatif et désactivé par défaut ; seules les combinaisons explicitement configurées sont lues, sur front d’appui.

## Restauration et performance

Les instantanés conservent les valeurs et références d’origine. La restauration remet uniquement les propriétés encore détenues par le module ; elle préserve une valeur réécrite depuis par le jeu. Les sprites réutilisés ne sont pas forcés désactivés parce qu’ils provenaient d’un pool inactif. Les sprites des notes ne sont jamais remplacés par une ancienne référence HOPO/tap lors de la restauration.

Les changements statiques sont écrits à l’application du thème et à la découverte de nouveaux composants. Les couleurs personnalisées de textes et d’images utilisent des caches bornés, sans rescanner la scène ni modifier la géométrie dans ce suivi. Les setters sont appelés seulement si le rendu doit changer ; les alpha et RGB natifs sont suivis séparément pour préserver les fondus et la restauration. Le rafraîchissement géométrique des têtes recyclées et des frettes traite au maximum 256 sprites par image et vise un budget de 0,8 ms, avec vérification toutes les 32 entrées. Il n’écrit jamais les couleurs des notes/batterie. Les découvertes de scène sont espacées et les fichiers sont traités hors du fil du jeu. `metrics.cpuMs` et `textColors.updateMs` sont des mesures du module, sans déduire un usage GPU ou CPU global.

Panneau F10 fermé, le rendu retourne avant les verrous et la lecture des instantanés. Ouvert, il utilise des instantanés immuables partagés. Le worker ne reparse pas un fichier dont la taille et la date sont inchangées et réduit sa cadence lorsqu’il est inactif. Ces gardes sont couvertes par les contrats natifs ; leur impact sur les FPS doit être mesuré dans le jeu.

## Transport local

Dans `UserData/ChartsHubGameVisuals`, `command.json` est une enveloppe atomique de 2 Mio maximum avec protocole 1, UUID, action et révision. Les commandes sont préparées hors du fil Unity puis exécutées sur le fil du jeu. `state.json` contient l’acquittement, les capacités réellement disponibles, les champs non appliqués et les mesures. `applied` acquitte la commande ; `visualActive` décrit l’état du thème. Une restauration réussie a donc `applied:true`, `visualActive:false` et la révision demandée.

Les actions natives rapides sont acquittées par `lastUiActionId`. Les commandes du panneau complet sont limitées à une liste de mutations de thème, identifiées par UUID, session native, identifiant de connexion propre au démarrage de ChartsHub et date récente ; elles ne permettent aucun chemin arbitraire, installation, lancement ou accès réseau. ChartsHub les reçoit par surveillance du dossier local, puis publie le contexte filtré dans `editor-state.json` avec `lastActionId` et une éventuelle erreur. Une commande sans confirmation est abandonnée sans rejouer son identifiant ni renouveler sa date. Un changement de session/connexion purge les commandes concernées ; la restauration native est prioritaire. `panelAvailable` n’est annoncé qu’après le handshake de l’addon chargé.

Pour les régressions natives seulement, une commande peut contenir `diagnostics.allowedWrites`. Après une restauration préalable, la liste vide conserve une application neutre sans mutation de composant. Des scopes explicites comme `fret.color`, `fret.geometry`, `effects.color`, `effects.visibility`, `effects.speed` et `effects.shake` isolent une seule variable. La sélection est vérifiée et renvoyée dans l’état ; elle n’est pas un réglage utilisateur du thème.

## Compilation

`Build-Module.ps1 -GameRoot 'F:\Clone Hero\Clone Hero Launcher\Clone Hero'` compile contre les références MelonLoader/IL2CPP réellement installées, sans redistribuer les binaires du jeu. Les paquets de compilation sont conservés dans ce dossier sur F:.

`native-ui/Build-Panel.ps1` utilise le compilateur Visual Studio x64 déjà installé et les en-têtes ReShade/nlohmann de `reshade-bridge/vendor`. Dear ImGui est épinglé à `v1.92.5-docking`. Les licences des dépendances sont dans `licenses/`.

Ces scripts produisent les artefacts sans les installer ni lancer le jeu. L’installateur ChartsHub valide le manifeste et les empreintes, exige le jeu fermé et conserve son reçu d’installation. Il ne remplace aucun preset ReShade.

## Vérifications de développement

`tests/VisualContracts.csproj` couvre les commandes bornées, les couleurs d’origine/personnalisées, la conservation des balises/dégradés et noms de profils, les baselines RGB/alpha et la restauration, le mapping des frettes, les masques de diagnostics, les fichiers de transport et l’exclusion non bloquante des sons. Le décodeur WAV reste un outil testé, sans activation du son natif. `tests/MetadataAudit.csproj`, compilé avec `-p:GameRoot=...`, reçoit le dossier du jeu puis la DLL du module en arguments. Il inspecte transitivement les appels Unity/IL2CPP du binaire compilé et rejette les wrappers générés dont le corps est « Method unstripping failed ». Cet audit est nécessaire : une méthode peut exister dans une référence IL2CPP et compiler tout en étant inutilisable dans le jeu.

Dans le dépôt desktop, les fixtures `tests/game-editor-ui-electron.cjs` et `tests/game-editor-host-electron.cjs` vérifient les contrôles/IPC, profils, annulation d’import et limites de capacités sans commander le vrai jeu. `tests/game-editor-colors-electron.cjs` parcourt les dix catégories, leurs quatre propriétés de couleur et les modes original/personnalisé, dont le blanc. Elle lit les capacités d’un `state.json` réel via `CHARTSHUB_FIXTURE_NATIVE_STATE` et accepte `--fixture-asar=...` pour utiliser le code installé. Les options `--fixture-logo-contract` et `--fixture-section-contract` ajoutent explicitement des capacités simulées ; ces essais ne valent pas validation du module chargé. Le rapport distingue ces cas et ne prétend pas vérifier les pixels du jeu.

`tests/game-editor-panel-native.cpp`, dans le dépôt desktop, exécute les helpers réels du panneau : bornes de capacités, métadonnées, coalescence et barrières, expiration malgré les retries, session/connexion, priorité de restauration, cache et chemin fermé sans lecture des instantanés. Ces contrats ne remplacent pas les interactions avec Dear ImGui dans le jeu.

Les essais visuels dans Clone Hero 1.1.0.6161 ont confirmé la teinte du grand logo et celle du nom et du compteur de chaque section. Les titres de chansons et les noms de profils conservent leur apparence lors du réglage des en-têtes. La restauration remet les couleurs d’origine.

La régression des frettes a été isolée dans de vraies captures vidéo en partie : le scope couleur seul reproduisait le scintillement. Les séquences 0.1.3 actives, couleur seule puis thème Néon complet, n’ont pas reproduit cette alternance. Dans ces séquences, aucune surface de palette stable n’était disponible (`matchedLaneSprites=0`) : les couleurs d’origine étaient conservées, et l’application de nouvelles palettes n’y a donc pas été validée.
