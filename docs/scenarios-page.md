# La page Scenarios

La carte est la page. Tout le reste flotte dessus dans des panneaux repliables (`OverlayPanel`, `frontend/app/studio/map-overlay.tsx`) : jamais de panneau latéral, et à l'arrivée tout est replié sauf le guide d'une première visite.

## Ce qu'on y fait, en trois temps

La page est une phrase : dire ce qui arrive, le faire tourner, demander ce que ça montre. Le panneau **Start here** dit où l'on en est dans cette phrase, en lisant l'état de la page elle-même, et propose le bouton qui fait l'étape suivante.

```mermaid
flowchart TD
    A{"Le scénario contient un événement ?<br/>éclosion ou canicule"} -->|"non"| S1["Étape 1 : dire ce qui arrive<br/>boutons : conditions de départ, éclosion"]
    A -->|"oui"| B{"Un run à jour est à l'écran ?"}
    B -->|"non, ou le scénario a changé depuis"| S2["Étape 2 : lancer le run<br/>bouton : Run the scenario"]
    B -->|"oui"| C{"Le panneau Analyst a déjà été ouvert ?"}
    C -->|"non"| S3["Étape 3 : demander ce que ça montre<br/>bouton : Open the analyst"]
    C -->|"oui"| D["Les trois étapes sont faites :<br/>le guide se replie, et reste replié aux visites suivantes"]
```

**Règles.**
- Des conditions de départ seules ne suffisent pas pour passer à l'étape 2 : elles décrivent un réseau un jour ordinaire. C'est un événement qui donne quelque chose à faire tourner.
- Un scénario modifié après un run renvoie à l'étape 2 : le résultat à l'écran ne décrit plus le scénario.
- Ouvrir l'analyste par curiosité avant d'avoir lancé un run ne saute pas l'étape 2.
- Le guide s'ouvre à la première visite. Une fois replié, à la main ou parce que les trois étapes sont faites, il démarre replié (clé `obs_scenarios_guide_seen` dans le navigateur). Il reste disponible, sur une ligne, pour qui veut le rouvrir.
- Seule l'étape en cours est détaillée ; les autres ne montrent que leur titre. Écrites en entier, les trois étapes dépassaient la place qu'un portable de 1366 × 768 laisse sous la barre d'outils, et le guide s'ouvrait sur une barre de défilement.
- Ses boutons portent leur propre nom (« Run the scenario », « Set starting conditions ») : la barre d'outils a déjà un « Run » et un « Starting conditions », et deux commandes du même nom en font une de trop pour qui navigue au clavier ou au lecteur d'écran.

**Code.** `frontend/app/studio/simulation/hex/guide.ts` (les étapes, sans carte), `ScenarioGuide.tsx` (l'affichage), intégration dans `HexTwinView.tsx`. **Tests.** `guide.test.ts`, `HexTwinView.test.tsx`.

## Les panneaux

| Panneau | Où | Ce qu'il montre |
|---|---|---|
| Barre du scénario | En haut | La bascule « Live · Scenario », qui dit sur quelle carte on est et mène à l'autre (la carte du réseau tel qu'il est, page Network) sur le même projet ; puis le scénario ouvert, l'horizon, l'activité lue, le bouton Run |
| Outils | En haut, au centre | Inspecter, conditions de départ, éclosion, canicule, mesure, capacité |
| Start here | À gauche | Le guide en trois étapes |
| Layers | À gauche | Ce que la carte colore : occupation, malades, résidents, couches ajoutées |
| Analyst | À gauche | Cinq onglets. Le dernier, « What it can use », liste les outils de l'analyste, avec ce que chacun lit et ceux que le projet a éteints. Les quatre autres : les questions et leurs réponses (Ask), la recherche d'événements dans des sources officielles (Event finder), les options testées par le moteur, chacune avec son effet, son délai et son coût quand le jumeau déclare une liste de prix (Options), les décisions enregistrées et leur suivi (Decisions) : [analyst.md](analyst.md) |
| Result | À droite | Le pic dans les deux passes, où ça casse, la comparaison à la réalité |
| Recipe | À droite | Les tampons du scénario, et ce que le moteur reçoit pour chacun. Une réponse enregistrée y est un tampon comme les autres, rangé avec les mesures : elle y entre par « Add to scenario » sur une option de l'analyste, aucun outil de la barre ne la pose à la main. Une réponse de la bibliothèque ou un transfert se déplace d'un jour à l'autre ; une réponse que le moteur écrit lui-même vaut pour tout le run |
| Frise | En bas | Le jour affiché, le couloir Context (les événements validés, placés d'après la date du jour 0 ; ce ne sont pas des tampons, le moteur ne les reçoit pas), les couloirs de tampons, la courbe d'occupation |

Un panneau replié est sa barre de titre, et la garde entière. Quand une colonne manque de place, par exemple quand une réponse de l'analyste est longue, seuls les panneaux ouverts cèdent : ils défilent à l'intérieur d'eux-mêmes. La règle est dans `OverlayPanel` et vaut pour toute page qui pose des panneaux sur une carte. **Test.** `frontend/app/studio/map-overlay.test.tsx`.

Ce que fait un run, et comment se lisent ses résultats : [algorithms.md](algorithms.md), sections A4 à A7.

**Supprimer un scénario.** Dans la barre du scénario, à côté de « Rename », « Delete » ne supprime rien au premier clic : il nomme le scénario, dit que ses modifications et ses événements partent avec lui et que le geste ne se rattrape pas, puis attend « Delete it » ou « Cancel ». Le serveur refuse tant qu'un autre scénario est bâti sur celui-ci, et la page écrit son refus tel quel. La suppression est notée au journal d'audit. Le même geste, avec la même question, supprime un jeu de données (page Datasets) ou une source (page Sources) : le serveur refuse tant que quelque chose les lit encore, et nomme quoi.

## L'apparence

La page suit le thème sombre du Studio ([../design/PALETTE.md](../design/PALETTE.md)). Trois choses lui sont propres :

- **Le fond de carte est sombre** (`frontend/app/studio/map-style.ts`). Tout ce qui est dessiné sur la carte est choisi pour ce fond : un libellé a un halo sombre, un site sans occupation est un cercle vide.
- **Les rampes vont du sombre au lumineux.** Le bas de l'échelle reste près du fond et chaque palier est plus lumineux : ce qui ressort est ce qui est élevé. La pression garde ses teintes : vert sous 90 %, jaune, orange, rouge, puis magenta à 200 % et plus. Les valeurs sont dans `HexTwinView.tsx` (`OCC_STEPS`, `SICK_STEPS`, `DENSITY_STEPS`) et `layers.ts`.
- **Les pages de la section Twin sont des onglets au-dessus de la carte**, pas une colonne à côté : la carte garde toute la largeur.
