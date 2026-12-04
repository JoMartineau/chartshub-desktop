# Éditeur du jeu

Dans **Tableau de bord → Éditeur du jeu**, choisissez votre copie de Clone Hero et installez le module. Fermez le jeu pendant l’installation du module, puis relancez-le une fois. Les changements pris en charge s’appliquent ensuite avec **Appliquer**, sans redémarrer le jeu.

## Modifier et appliquer

Choisissez **Lancer Clone Hero** si le jeu est fermé, puis attendez la connexion du module. Si le jeu est déjà ouvert, aucune deuxième copie n’est lancée. Sélectionnez une catégorie, modifiez ses propriétés et cliquez sur **Appliquer dans Clone Hero**. Observez directement le résultat dans la fenêtre du jeu.

L’éditeur regroupe les réglages manuels et les profils personnels. Clone Hero fournit les formes et les animations. Les profils enregistrés avec une version précédente restent utilisables pour leurs couleurs et les autres réglages disponibles.

Les champs affichent leur disponibilité. Les propriétés non prises en charge par le connecteur restent indiquées comme indisponibles. Le bouton Appliquer attend la confirmation du module et signale une application partielle si nécessaire.

Chaque catégorie dont la couleur est prise en charge propose **Couleurs originales** ou **Couleurs personnalisées**. Choisir une couleur, y compris le blanc, active le mode personnalisé. Revenir aux couleurs originales conserve votre choix personnalisé pour une prochaine utilisation. Les balises de couleur et les dégradés intégrés aux titres et aux noms des charteurs restent conservés ; la couleur de base des noms de joueurs/profils reste celle du jeu. Le réglage **Textes** s’applique aussi aux textes des menus et du HUD qui n’ont pas leur propre couleur personnalisée.

**Logo Clone Hero** règle la couleur de l’image au centre du menu principal. Dans une liste de chansons groupée, **En-têtes des sections** règle la couleur du nom de la section et du compteur de chansons. Le changement s’applique en direct dans Clone Hero 1.1.0.6161.

Le module de cette version vise **Clone Hero 1.1.0.6161 Stable, Windows x64** avec le chargeur déjà installé. Une autre version du jeu ne reçoit pas automatiquement la même compatibilité.

## Profils et ressources

Enregistrez vos profils pour les retrouver plus tard. Annuler et Rétablir permettent de revenir sur les modifications. Vous pouvez associer un profil à une chart identifiée dans la bibliothèque ou à un artiste. L’association s’applique au début du morceau.

L’import de ressources copie les fichiers choisis dans les données de ChartsHub. Un export portable comprend les ressources référencées et leurs empreintes. L’import refuse les ressources manquantes ou altérées.

## Commandes rapides

Les raccourcis clavier et les combinaisons de manette sont configurables. Un raccourci déjà utilisé par une autre application est signalé. **F10**, ou **Modifier dans le jeu (F10)** depuis ChartsHub, ouvre le panneau dans Clone Hero. Il regroupe dix catégories : Notes, Boutons, Batterie, Highway, Score et jauges, Textes, Menus, Arrière-plan, Logo Clone Hero et En-têtes des sections.

Le panneau propose les couleurs, opacités, échelles, rotations, positions et tailles de texte prises en charge pour la catégorie choisie. Les en-têtes restent limités à leurs couleurs. Les ressources déjà importées dans ChartsHub sont sélectionnables lorsque le connecteur les prend en charge. Leur import se fait dans l’application.

Les onglets et le sélecteur **Section** restent en haut lorsque vous faites défiler les réglages. L’onglet **Profils** permet de charger et d’enregistrer vos réglages.

Le bouton de réinitialisation à côté d’un réglage rétablit sa valeur par défaut. **Annuler** récupère la valeur précédente. Le bouton **Restaurer l’origine** rétablit les propriétés modifiées par le module.

Pendant une partie, ouvrez **Éléments → Score et jauges** et choisissez le score, le compteur de combo, les étoiles, la jauge Star Power ou la progression du morceau. Réglez séparément leur visibilité, leur taille et leur décalage horizontal ou vertical. Les décalages vont de −100 % à +100 %. Un décalage de 0 % correspond à la position d’origine. Sous le décalage horizontal, **Bord gauche** et **Bord droit** placent l’élément choisi au bord de sa zone d’affichage à la hauteur actuelle. **Couleur de l’élément** règle sa teinte, et **Réinit.** à côté du sélecteur rétablit sa couleur d’origine.

Dans **Étoiles**, choisissez séparément la couleur du remplissage de la barre et celle du chiffre dans l’étoile. En réinitialisant l’une de ces couleurs, elle reprend la teinte générale des étoiles si vous l’avez choisie, ou la couleur d’origine du jeu.

Dans **Progression du morceau**, le remplissage, le fond de la barre et le repère mobile ont chacun leur propre couleur. Le bouton **Réinit.** à côté d’une couleur rétablit la teinte d’origine de cette partie de la barre.

Quand le score ou les étoiles sont personnalisés, le score s’affiche sur son propre fond rectangulaire et les étoiles gardent leur étoile et leur barre de progression. **Restaurer l’origine** rétablit le cadre du jeu.

Dans **Éléments → Highway**, choisissez la ligne de frappe, les séparateurs de pistes ou les repères de mesure. L’épaisseur et l’opacité se règlent séparément. La valeur 100 % correspond au rendu d’origine. Une opacité de 0 % masque le repère.

Dans **Apparence**, choisissez la palette du panneau F10 et sa couleur d’accent. Ces préférences du panneau sont conservées au prochain lancement.

Le choix **Langue** propose le français, l’anglais, l’espagnol du Mexique, le chinois simplifié et le japonais. **Suivre ChartsHub** reprend la langue du tableau de bord. Pour le chinois et le japonais, ReShade doit avoir chargé une police couvrant ces caractères, comme Microsoft YaHei dans `STYLE.EditorFont`.

Dans **Effets**, **Flammes de frappe** permet de choisir une couleur pour chacune des cinq frettes de guitare. La couleur personnalisée apparaît à la prochaine frappe réussie sur la piste concernée.

Les éclairs, la lueur du highway, la jauge et le contour des notes Star Power ont chacun leur propre couleur. Le centre des notes garde la couleur de sa piste. Réinitialisez une couleur pour lui rendre sa teinte d’origine.

**Couleur des traînées Star Power** s’applique aux traînées des notes tenues des phrases étoilées. **Couleurs en Star Power actif** applique une couleur commune pendant l’activation. Chaque élément peut avoir sa propre couleur. Réinitialisez la couleur d’un élément pour qu’il reprenne la couleur commune. Les couleurs habituelles reviennent quand l’activation se termine.

**Appliquer en direct**, activé par défaut dans F10, transmet les changements au jeu pendant le réglage. Vous pouvez désactiver ce mode et utiliser **Appliquer** pour transmettre le brouillon.

ChartsHub doit rester ouvert pour relayer et enregistrer les modifications. Les commandes refusées ou sans confirmation sont signalées ; une ancienne commande n’est pas rejouée après une reconnexion. **Restaurer l’origine** reste disponible même si ChartsHub est fermé.

## Mesures de performances

Les mesures avant et après utilisent les valeurs réellement fournies par le module. Comparez le même passage, avec les mêmes applications ouvertes. Une mesure GPU absente reste vide. Les vérifications de contraste et de chevauchement aident à préparer un thème lisible.
