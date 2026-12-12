# La page Units

Toutes les unités du jumeau, en direct, classées sur une mesure. La page répond à une question : quelle unité lire en premier. Celles qui sont en alerte viennent d'abord, celles qui ne rapportent rien pour la mesure choisie sont repliées, et la fiche de l'unité choisie reste à côté de la liste.

Elle remplace une colonne de cartes sans ordre, où quatre cents unités faisaient une page de trente mille pixels, avec des noms coupés et une fenêtre de détail qui cachait tout.

## Trois états, jamais mélangés

On choisit une mesure dans le menu **Measure** : celles que l'organisation a définies, puis quatre comptes que tout jumeau a (objets liés, âge de la donnée, patients, lits). Chaque unité est alors dans un état, et un seul.

```mermaid
flowchart TD
    U["Une unité du jumeau"] --> A{"Une alerte ouverte sur elle ?"}
    A -->|"oui"| S1["In alert<br/>quelle que soit la mesure qui a levé l'alerte"]
    A -->|"non"| B{"Une valeur pour la mesure affichée ?"}
    B -->|"oui"| S2["Reporting, no alert"]
    B -->|"non"| S3["No value<br/>groupe replié, jamais lu comme un zéro"]
    S1 --> L["La liste : les trois groupes dans cet ordre.<br/>Les deux premiers suivent le tri choisi, le troisième est par nom"]
    S2 --> L
    S3 --> L
```

**Règles.**
- **Les compteurs sont les filtres.** « All units », « In alert », « Reporting, no alert », « No value » : les trois derniers s'additionnent toujours au premier. Un clic sur un compteur ne garde que ses unités.
- **Une alerte compte, quelle que soit sa mesure.** Une unité en alerte sur une autre mesure reste dans « In alert », et sa ligne écrit « no value ». L'en-tête du groupe n'ajoute « over the threshold » que si toutes les unités en alerte dépassent le seuil de la mesure affichée.
- **Sans valeur n'est pas zéro.** Une unité qui ne rapporte rien pour la mesure n'est jamais rangée dans le classement : elle va dans le groupe replié, qui s'ouvre d'un clic et dit qu'elle rapporte peut-être une autre mesure. Un vrai zéro est une valeur.
- **La couleur vient de la règle d'alerte.** Une pastille est rouge exactement quand la règle qui surveille la mesure se déclencherait sur l'unité, jaune à moins de 15 % du seuil, verte en deçà, grise quand la mesure n'a pas de seuil ou que l'unité n'a pas de valeur. La règle lue est celle du type de l'unité, comme le fait l'évaluateur d'alertes (D5).
- **Le tri.** Du plus haut au plus bas, l'inverse, ou par nom. Une unité sans valeur vient en dernier dans les deux sens : elle n'est pas la plus basse, elle est inconnue.
- **La recherche** porte sur le nom et le code, sans tenir compte des majuscules ni des accents. Elle ouvre le groupe replié quand il contient un résultat.
- **La barre** a une seule échelle pour toute la liste, de zéro au plus grand chiffre, arrondi. Elle ne change pas quand on filtre ou qu'on cherche : deux barres ne se comparent que sur la même échelle. Un trait marque le seuil de l'unité.
- **Un nom n'est jamais coupé.** S'il est long, il passe sur deux lignes.
- **Le type d'unité** (menu **Kind**) n'apparaît que si le jumeau en a plus d'un. Il réduit la liste et les compteurs à ce type.

## Quand le jumeau a une hiérarchie

Si des unités en contiennent d'autres, « All units » montre le haut de la hiérarchie, replié. Un clic sur une unité déplie ce qu'elle contient ; un second clic sur l'unité qu'on est en train de lire la replie.

- La valeur d'une unité compte tout ce qui est sous elle : c'est le calcul du jumeau, pas une somme faite par la page.
- Une unité repliée dit combien d'unités sous elle sont en alerte (« 2 in alert below »). Une branche fermée ne cache pas une alerte.
- Les frères sont classés selon le tri choisi.
- Un compteur autre que « All units » redonne une liste à plat : un filtre montre des unités, pas des branches.
- Une recherche ouvre le chemin jusqu'à chaque résultat et masque le reste.

## Les tuiles

La vue **Tiles** dessine une case par unité qui a une valeur, pour voir tout le réseau d'un coup d'œil. La couleur a trois pas au-delà du seuil, selon la distance : jusqu'à 20 % du seuil, de 20 à 60 %, plus de 60 %. Une case proche du seuil est jaune, les autres sont neutres.

- Quand toutes les unités ont le même seuil, la légende écrit ses chiffres (« over 160% », « over 120% », « over the threshold, 100% »). Quand les seuils diffèrent d'un type à l'autre, elle ne peut dire que la distance.
- Sans seuil sur la mesure, les cases n'ont pas de couleur, et la page le dit.
- Les unités sans valeur ne sont pas dessinées, et la page écrit combien.

## La fiche de l'unité

Elle est à côté de la liste, et passe dessous sur un écran étroit. Un clic sur une autre ligne la remplace : on compare sans rien fermer.

De haut en bas : le nom, où l'unité se situe par rapport à son seuil, sa valeur, la règle en mots (« alert when over 100% ») et l'âge de cette valeur ; l'historique de cette valeur sur 48 heures ; l'âge de la plus vieille source de l'unité et le nombre d'objets liés ; les alertes ouvertes, chacune avec l'âge de sa valeur ; les autres mesures que l'unité rapporte ; ce qu'elle contient, par type ; ses échanges avec d'autres unités ; la recommandation de la règle.

- **Trois âges, chacun nommé.** Sous la valeur : « This value was read 14m ago », l'âge de ce que la mesure affichée lit. Dans chaque alerte : « value read 14 min ago », l'âge de la valeur qui l'a levée, dans les mots du bandeau. Dans la case « Oldest source » : l'âge de l'unité entière, la plus vieille de toutes ses sources, qui répond à « tout ce que je vois ici est-il à jour ? ». Une unité qui reçoit un relevé de civières et un relevé de qualité de l'air peut afficher 14 minutes pour son occupation et 2 heures pour sa plus vieille source : les deux sont justes ([algorithms.md](algorithms.md), D7).
- **Un âge dit ce qu'il vaut.** Quand il est un plancher ou qu'il est inconnu, la fiche écrit pourquoi, en toutes lettres, et dit s'il s'agit de la mesure ou de l'unité.
- **Une valeur que le jumeau n'a pas datée n'a pas de phrase.** C'est le cas des quatre comptes que tout jumeau a : la fiche ne leur prête pas l'âge de l'unité sous un autre nom.
- **Chaque chiffre de la liste a son âge.** « Also reports » écrit une fois l'âge que partagent ses valeurs (« Values read 27m ago. »). Une valeur lue à une autre heure porte le sien sur sa ligne, et un chiffre de la veille dit quand il a été publié.
- **L'écart avec le relevé d'avant.** Sous la valeur, une phrase : « Up 6 pts since the reading of 16:45. », « No change since the reading of 16:45. », ou qu'aucun relevé d'avant n'a été gardé. La liste « Also reports » donne le même écart pour chaque autre mesure et dit une fois l'heure d'où il est compté ; un écart compté depuis une autre heure porte la sienne. L'écart est compté par le serveur, sur les relevés gardés ([algorithms.md](algorithms.md), D11). Il n'a pas de couleur : plus n'est pas toujours pire.
- **Un chiffre de la veille n'a pas l'âge de la dernière heure.** Une mesure dont la valeur décrit la veille, comme une durée moyenne de séjour republiée chaque heure, s'écrit « Yesterday's average, published 14m ago ». Sa moyenne suit : « 30-day average », ou « Average over 12 days kept » tant que l'historique a moins de trente jours (D7, D11).
- **Une valeur retenue dit pourquoi.** Une mesure qui a de quoi lire et ne donne rien l'écrit : plusieurs unités sous celle-ci publient chacune leur moyenne, et des moyennes ne se moyennent pas ; ou sa source n'a publié aucun chiffre au dernier relevé. Ce n'est ni un zéro ni un flux arrêté (D6).
- **D'où viennent les chiffres.** « About these figures » imprime ce que l'organisation a écrit sur les types d'objets que les mesures lisent : la source, sa licence, ses limites. Le texte se règle dans l'ontologie, sur le type ; aucun écran ne nomme une source.
- **L'historique de la valeur affichée.** Le jumeau note ses mesures toutes les cinq minutes, quand elles changent ([algorithms.md](algorithms.md), D11). La fiche en montre les 48 dernières heures : un trait en escalier, où chaque valeur tient jusqu'au relevé suivant, le plus bas et le plus haut écrits comme la valeur au-dessus, et la date du premier relevé gardé (« The first reading of this value was kept 3 h ago. Nothing earlier is known. »). Le trait s'interrompt là où la mesure n'avait pas de valeur. Un relevé rattrapé après coup depuis une copie gardée de la source ([algorithms.md](algorithms.md), D12) est tracé comme les autres et dit à part (« 2 of these 3 readings were caught up afterwards from kept copies of the source: the twin did not show them at the time. ») ; quand l'historique remonte à une telle copie, la fiche l'écrit (« The oldest reading comes from a copy of the source kept 92 d ago, caught up afterwards. »). Tant qu'aucun relevé n'est gardé, la fiche l'écrit au lieu de dessiner un graphique vide. Les comptes que tout jumeau a ne sont pas gardés, et la fiche le dit. Un historique qui ne peut pas être lu n'enlève rien au reste de la fiche.
- **Une alerte se traite d'ici.** « Open the situation » ouvre sa fiche de situation, « Acknowledge » l'accuse. Une unité sans alerte garde un lien vers sa fiche de situation.
- **« Ask the analyst »** ouvre l'analyste avec cette unité : la question porte sur elle.
- **Deux lectures.** Le nom, la valeur et la barre viennent de la liste, et sont à l'écran au clic. Le reste est lu pour cette unité seule, et relu à chaque nouvelle lecture du jumeau ; en attendant, la fiche écrit « Reading this unit… ». Elle ne montre jamais les alertes d'une unité sous le nom d'une autre.
- **Un lien mène à une unité.** Une alerte ou un signal ouvre la page avec `?unit=` : l'unité est choisie à l'arrivée, et sa ligne est amenée à l'écran, la branche dépliée ou le groupe ouvert s'il le faut. Si le projet n'a pas cette unité, la fiche le dit.

## Les autres commandes

- **Measures** : définir ce que le jumeau mesure. Une mesure peut être une durée (« Duration », écrite « 5 h 59 »), et l'agrégat `only` prend la valeur du seul objet qui la porte, sans jamais moyenner des moyennes. **Alert thresholds** : un lien vers la page Rules de l'ontologie, où se règlent les seuils qui lèvent une alerte (voir plus bas). La page Units relit les règles à son ouverture : ce sont elles qui colorent la liste. Une alerte levée d'avance se lit sur la page Network, pas sur celle-ci ([algorithms.md](algorithms.md), A20). **Live metrics** : les comptes du projet en direct.
- La pastille dit comment la liste se tient à jour. « Connecting » : le flux est demandé, rien n'est encore arrivé par lui. « Live stream » : le flux a livré une lecture, et la liste suit le jumeau en continu. « Polling » : le flux a échoué six fois de suite, et la liste est relue toutes les cinq secondes. La page n'écrit « Live stream » qu'après une première donnée reçue par le flux, jamais à la simple demande.
- « Seed demo » n'est proposé que sur un projet sans unité.

## Les règles d'alerte, sous Ontology › Rules

Les règles qui lèvent une alerte ne se règlent plus dans une fenêtre de la page Units. Elles ont leur page, **Rules**, sous Ontology (`/studio/manager?view=rules`) : une règle déclare quelque chose sur ce que le jumeau mesure, elle est donc rangée avec les types d'objet, les types d'action et les fonctions.

- **À gauche, la liste**, « When to raise an alert », avec le nombre de règles. Chaque règle est une carte, nommée comme on la dit : « Occupation des civières over 100 ». Sa gravité est une étiquette, dans la couleur des alertes de cette gravité. Une règle qui regarde une prévision porte une étiquette violette : « Also ahead » si elle regarde aussi la mesure, « Ahead only » sinon. La ligne du dessous dit sur quel type d'objet sa mesure est lue, à quel genre d'unité elle se limite, ce qu'elle regarde, et ce qu'elle liste quand elle lève une alerte : « On Installation · as measured, and 6 hours ahead on a shown forecast · lists every action that fits », ou « lists only 2 actions » quand elle en nomme. Une règle qui en nomme les écrit dessous, par leur nom : « Listed when it raises an alert: Send ambulances elsewhere, Open overflow stretchers. » Une clé dont le type d'action n'est plus déclaré est dite à part (« No longer declared »), et la carte prévient quand plus aucune des actions nommées n'est déclarée : ses alertes ne listent alors rien à faire.
- **Où mène son alerte.** Une règle qui regarde la mesure dit sous quel type de signal son alerte arrive dans Response, ou avertit qu'elle n'atteint personne quand aucun type de signal ne réclame sa mesure. Une règle qui ne regarde que d'avance ne lève aucun signal : la carte ne parle de signaux que si la règle en a levé, du temps où elle regardait la mesure.
- **Ce que sont devenus ses signaux** : combien levés, ouverts, clos, et la part de faux positifs parmi les clos ([algorithms.md](algorithms.md), D5).
- **Ce que sont devenues ses alertes levées d'avance**, à part, sous les signaux, et marqué « forecasts, counted apart » : combien levées, ouvertes, écartées, terminées, puis pourquoi les terminées l'ont été (« 2 ended when the measure passed the threshold itself. »). Aucune part de faux positifs n'en est tirée : une alerte terminée parce que la prévision ne passait plus le seuil n'est pas appelée une fausse alerte, puisque rien ne dit si la prévision se trompait ou si quelque chose a été fait à temps. Une règle qui regarde d'avance et n'en a levé aucune le dit ; une règle qui ne regarde plus d'avance garde son compte ([algorithms.md](algorithms.md), A20).
- **Ce qu'une règle qui regarde d'avance déclenche**, en cinq étapes, sous la liste : la prévision d'un modèle montré passe le seuil avec le préavis demandé ; une alerte s'ouvre sur la page Network, marquée comme levée d'avance ; les types d'action qui s'appliquent au site sont lus, ou seulement ceux que la règle nomme ; chacun est compté sur la prévision ; une personne compare et enregistre une décision. Rien ne s'applique seul.
- **À droite, le formulaire** de la règle choisie, ou d'une nouvelle règle, en quatre parties. « When » : la mesure, la comparaison en mots (« over », « at or over », « under », « at or under », « equal to »), le seuil, et le genre d'unité. « Looked at » : la mesure telle que relevée, la prévision d'un modèle montré avec un préavis en heures, de 1 à 336, ou les deux ; une règle regarde au moins l'un des deux. « Then » : la gravité de l'alerte, son message et sa recommandation. « The actions to list » : tous les types d'action qui valent au site (« Every action that applies at the site »), ou seulement ceux que l'on coche parmi les types d'action du projet (« Only these actions »), un au moins et 24 au plus. Un type éteint est marqué comme non listé ; une clé qui ne nomme plus rien reste cochée, pour qu'on puisse la retirer. Le formulaire le rappelle : la règle liste, elle n'applique rien, et le chiffre d'une action est le même qu'elle soit listée ou non. Sur la page Network, le détail de l'alerte ne liste alors que ces actions, et le dit ([algorithms.md](algorithms.md), D5 et D10). Dessous, le branchement d'une alerte mesurée vers un type de signal se lit et se corrige sur place.

Une règle se supprime depuis sa carte, après confirmation : les alertes mesurées qu'elle a ouvertes restent, celles qu'elle a levées d'avance partent avec elle.

## Ce qu'un type d'objet porte, sous Ontology › Object types

Deux pages disaient chacune la moitié d'un type : Ontology › Properties listait ses propriétés, et les mesures lues sur lui se réglaient depuis la page Units. Sous la liste des types (`/studio/manager?view=objectTypes`), le type ouvert a maintenant les deux au même endroit. Un clic sur une ligne ouvre le type sous la liste, sans quitter la page, et la ligne du type ouvert est marquée ; le premier type est ouvert à l'arrivée. Le nombre d'objets d'un type, dans sa ligne, mène à la liste de ses objets.

- **Un seul tableau, « What Installation carries ».** D'abord les propriétés du type, puis les mesures lues sur lui ; une mesure retirée n'y figure pas. Quatre colonnes : le nom ; d'où vient la valeur ; l'unité ; ce qui la prévoit.
- **D'où vient la valeur**, par une étiquette et une phrase. « Property » : gardée sur chaque objet, avec son type. « Measured » : une mesure qui lit une seule propriété, telle quelle (« property civieres_occupees »). « Computed » : une mesure divisée, sommée, comptée ou moyennée (« property civieres_occupees ÷ property civieres_fonctionnelles »). La phrase est écrite d'après la définition de la mesure, rien n'y est deviné.
- **Ce qui la prévoit**, colonne « Ahead » : chaque modèle de prévision importé sur cette mesure, avec son état tel que la page Models le dit (« Chronos-2 · shown », « on trial, not shown », « tried on the past »). Un modèle montré est écrit dans la couleur de ce qui sort d'un modèle.
- **À côté, « What rests on this type »** : ce qu'on toucherait en changeant le type. « Fed by », les pipelines qui écrivent des objets du type, avec leur état (« pipeline · live »), puis les jeux de données rattachés au type, chacun avec la synchronisation qui le rafraîchit, son état et son rythme (« active · every hour ») ; sans synchronisation, la ligne dit « No sync refreshes it. ». « Acted on by », en bas, les types d'action dont la taille est comptée dans une de ses mesures, avec leur délai, ceux qui sont éteints marqués « (off) ». « Forecast by », les modèles et la mesure que chacun prévoit. « Watched by », les règles d'alerte posées sur une de ses mesures, avec ce qu'elles regardent (« as measured only », « 6 hours ahead on a shown forecast ») et le genre d'unité quand la règle en nomme un. « Read by », les fonctions qui lisent le type ou une de ses mesures, celles qui sont éteintes marquées « (off) ».
- **Une liste qui n'a pas pu être lue est nommée.** « Could not be read. » à la place de la ligne, et une phrase sous le tableau quand ce sont les mesures ou les modèles : une ligne vide veut dire « rien », jamais « on ne sait pas ».

Ce que cette vue ne dit pas encore : quelle synchronisation alimente une propriété, et quels types d'action valent pour le type. Ni l'un ni l'autre ne se lit aujourd'hui depuis la définition d'un type.

**Code.** `frontend/app/studio/manager/type-rests.ts` (`carriedBy`, `restsOn`, `originOf`, `selectorText`, `modelSaid`), `TypeCarries.tsx`, `ManagerView.tsx` (vue `objectTypes`). **Tests.** `type-rests.test.ts`, `TypeCarries.test.tsx`.

## Limites

- Le classement porte sur une mesure à la fois.
- La liste et les tuiles montrent l'état du moment. L'historique est sur la fiche, pour la valeur affichée seulement et sur 48 heures. Il commence le jour où le jumeau a commencé à noter ses mesures, ou à la plus ancienne copie de la source qui a été rattrapée depuis : rien d'avant n'est connu.
- La liste et les tuiles ne montrent pas l'âge de chaque valeur : il se lit sur la fiche de l'unité. La mesure « âge de la donnée » du menu Measure est l'âge de l'unité entière.
- Une date sans heure donne un âge au jour près : il peut être trop grand d'un jour au plus, jamais trop petit.
- La mesure et le type choisis sont gardés par projet, dans le navigateur. Le tri, la vue et la recherche ne le sont pas.
- L'écart et la moyenne viennent des relevés gardés : rien n'est dit d'avant le premier, et une moyenne écrit sur combien de jours elle repose.

**Code.** `frontend/app/studio/live/units-list.ts` (états, compteurs, tri, recherche, hiérarchie, échelle, couleurs, sans écran), `UnitsBoard.tsx` (les deux bandes, la liste, les tuiles), `UnitSheet.tsx` (la fiche), `unit-history.ts` (l'historique d'une valeur, sans écran), `unit-trends.ts` (l'écart, la moyenne et les phrases de la fiche, sans écran), `UnitsView.tsx` (les lectures : arbre, mesures, seuils, détail, historique) ; `twinMetricNumber` dans `frontend/app/studio/twin-ui.ts` ; `bandFor` dans `frontend/app/studio/command/site-metric.ts` ; `useOpenAnalyst` dans `frontend/app/studio/AnalystDock.tsx`. **Tests.** `units-list.test.ts`, `unit-history.test.ts`, `unit-trends.test.ts`, `UnitsBoard.test.tsx`, `UnitSheet.test.tsx`, `UnitsView.test.tsx`, `twin-ui.test.ts`, `AnalystDock.test.tsx`.
