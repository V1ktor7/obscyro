# Les algorithmes d'Obscyro

Chaque algorithme du produit a ici sa section : à quoi il sert, son schéma, ses règles, où il vit dans le code et quels tests le tiennent.

**Ce fichier se met à jour avec le code.** Ajouter, modifier ou supprimer un algorithme, c'est aussi ajouter, modifier ou supprimer sa section et son schéma, dans le même commit (voir [CLAUDE.md](../CLAUDE.md)). Un schéma se dessine d'après le code qu'on vient de lire.

## Table

| Réf. | Algorithme | Fichier principal |
|---|---|---|
| **A** | **Aide à la décision, page Scenarios** | |
| [A1](#a1-boucle-de-lanalyste) | Boucle de l'analyste | `backend/src/services/analyst.ts` |
| [A2](#a2-vérificateur-de-chiffres) | Vérificateur de chiffres | `backend/src/services/analyst-verify.ts` |
| [A3](#a3-calculatrice) | Calculatrice | `backend/src/services/analyst-calc.ts` |
| [A4](#a4-run-dun-scénario) | Run d'un scénario, en deux passes, sur la page et sur le serveur | `frontend/app/studio/simulation/hex/engine.ts`, `backend/src/services/scenario-run.ts` |
| [A5](#a5-où-ça-casse) | Où ça casse : lecture des files | `frontend/app/studio/simulation/hex/results.ts` |
| [A6](#a6-comparaison-à-la-réalité) | Comparaison à la réalité | `backend/src/services/observed-series.ts` |
| [A7](#a7-grille-dhexagones-et-couches) | Grille d'hexagones et couches | `frontend/app/studio/simulation/hex/hex-grid.ts` |
| [A8](#a8-options-testées-par-le-moteur) | Options testées par le moteur | `backend/src/services/analyst-options.ts` |
| [A9](#a9-décision-enregistrée-et-suivi) | Décision enregistrée et suivi | `backend/src/services/decisions.ts` |
| [A10](#a10-recherche-en-ligne-et-calendrier-dévénements) | Recherche en ligne validée et calendrier d'événements | `backend/src/services/analyst-events.ts` |
| [A11](#a11-retest-dune-réponse-préparée) | Retest d'une réponse préparée, à l'ouverture d'un signal | `backend/src/services/response-retest.ts` |
| [A12](#a12-prix-registre-des-coûts-et-délai-dune-option) | Prix, registre des coûts et délai d'une option | `backend/src/services/price-catalogue.ts`, `cost-ledger.ts` |
| [A13](#a13-enquête-sur-une-série) | Enquête sur une série : des événements posés à côté de ce que le jumeau a mesuré | `backend/src/services/investigation.ts` |
| [A14](#a14-types-daction) | Types d'action : ce qui peut être fait, dans quelles bornes, en combien d'heures, d'où vient sa taille, dans quelle mesure d'un site elle est comptée, et ce que l'analyste peut en proposer | `backend/src/services/action-types.ts` |
| [A15](#a15-types-de-fonction) | Types de fonction : un outil de lecture déclaré depuis le Studio, sa traduction en outil de l'analyste, et la formule qui lit une mesure d'un site, sa prévision ou un nombre supposé | `backend/src/services/function-types.ts`, `forecast-follows.ts` |
| [A16](#a16-action-comptée-sur-une-prévision) | Action comptée sur une prévision : ce qu'un type d'action déclaré changerait à la mesure prévue d'un site et à ce qui en découle, par un compte, sans run ni modèle de langage ; un transfert y est compté vers l'unité la plus proche qui a de la place | `backend/src/services/forecast-options.ts` |
| [A17](#a17-décision-prise-sur-une-prévision) | Décision prise sur une prévision : l'action qu'une personne retient avant un pic prévu, enregistrée avec ce que le serveur en a compté, puis relue à côté de ce qui a été mesuré | `backend/src/services/forecast-decisions.ts` |
| [A18](#a18-scénario-compté-sur-une-prévision) | Scénario compté sur une prévision : plusieurs actions déclarées qu'une personne a choisies, comptées ensemble sur la prévision d'un site, pas à pas, chacune à partir de l'heure où elle serait prête | `backend/src/services/forecast-scenario.ts` |
| [A19](#a19-autour-dun-site-à-lheure-dune-prévision) | Autour d'un site, à l'heure d'une prévision : les unités les plus proches qui rapportent la même mesure, ce que chacune relève, ce qu'un modèle montré y prévoit, et la place que cela laisse | `backend/src/services/forecast-around.ts` |
| [A20](#a20-alerte-levée-davance) | Alerte levée d'avance : une règle qui regarde aussi la prévision d'un modèle montré, et l'alerte qu'elle ouvre quand la valeur probable passe le seuil avec le préavis demandé, tenue à part des alertes mesurées | `backend/src/services/alert-ahead.ts` |
| **B** | **Jumeau et moteur de simulation** | |
| [B1](#b1-export-du-jumeau) | Export du jumeau vers le moteur | `backend/src/services/twin-export.ts` |
| [B2](#b2-un-pas-du-moteur-dévénements) | Un pas du moteur d'événements | `simulation-service/app/events/dynamics.py` |
| [B3](#b3-propagation) | Propagation entre états déclarés | `simulation-service/app/events/spread.py` |
| [B4](#b4-politiques-score-et-comparaison) | Politiques, score et comparaison | `simulation-service/app/events/policy.py` |
| [B5](#b5-scénario-en-surcouche) | Scénario en surcouche du jumeau | `backend/src/services/scenario-overrides.ts` |
| [B6](#b6-événement-tiré-dune-série-observée) | Événement tiré d'une série observée | `backend/src/services/sim-event-from-rows.ts` |
| **C** | **Prévision et laboratoire** | |
| [C1](#c1-boucle-de-prévision-quotidienne) | Boucle de prévision quotidienne | `backend/src/services/forecast-loops.ts` |
| [C2](#c2-prévision-dune-série-et-apprentissage-sur-table) | Prévision d'une série, apprentissage sur table | `simulation-service/app/lab/timeseries.py` |
| [C3](#c3-signaux-précurseurs) | Signaux précurseurs : décalage et réplication | `backend/src/services/lag-scan.ts` |
| [C5](#c5-simulation-hybride) | Simulation hybride, graphe de modèles | `simulation-service/app/runner.py` |
| [C6](#c6-modèles-de-prévision-importés) | Modèles de prévision importés : le contrat, la référence, le service de modèles, l'essai sur le passé, la mise à l'essai, la règle d'affichage, une prévision passée tenue contre ce qui a été mesuré | `backend/src/services/forecast-models.ts`, `forecast-contract.ts`, `forecast-trial.ts`, `forecast-past.ts`, `model-service/app/` |
| **D** | **Données** | |
| [D1](#d1-extraction-clinique) | Extraction clinique d'un texte | `nlp-service/app/main.py` |
| [D2](#d2-pipelines-de-données) | Pipelines de données | `backend/src/services/pipeline.ts` |
| [D3](#d3-identité-des-objets) | Identité des objets | `backend/src/services/identity.ts` |
| [D4](#d4-qualité-des-données) | Qualité des données, six couches | `backend/src/services/data-quality.ts` |
| [D5](#d5-alertes-du-jumeau-et-signaux) | Alertes du jumeau et signaux | `backend/src/services/twin-alert-scheduler.ts` |
| [D6](#d6-métriques-du-jumeau) | Métriques du jumeau | `backend/src/services/twin-metrics.ts` |
| [D7](#d7-fraîcheur-dune-valeur) | Fraîcheur d'une valeur : l'âge d'une unité, et celui de chaque mesure | `backend/src/services/observed-at.ts` |
| [D8](#d8-correspondance-de-zones) | Correspondance de zones | `backend/src/services/zone-correspondence.ts` |
| [D9](#d9-lecture-du-direct-et-fiche-de-situation) | Lecture du direct et fiche de situation | `backend/src/services/live-reading.ts`, `situation.ts` |
| [D10](#d10-sites-et-unités-sur-la-carte-du-réseau) | Sites et unités sur la carte du réseau, l'inspecteur d'un site, la prévision d'un modèle sur cette page (dessinée dans la fiche et sur la frise, où ce qu'il avait prévu est tenu contre ce qui a été mesuré, et peinte sur la carte à un moment à venir), ce qui découle de la valeur visée, et ce qui peut encore être fait avant son pic, avec ce que chaque action y changerait, le mode Scenario de la même carte, et une alerte ouverte dans l'explorateur, avec ses voisines étiquetées sur la carte, et les alertes levées d'avance listées à part | `frontend/app/studio/command/units-tree.ts`, `site-forecast.ts`, `forecast-chart.ts`, `forecast-past.ts`, `series-lane.ts`, `map-moment.ts`, `forecast-follows.ts`, `site-levers.ts`, `forecast-options.ts`, `forecast-scenario.ts`, `backend/src/services/kept-scenarios.ts`, `alert-detail.ts` |
| [D11](#d11-historique-des-mesures-du-jumeau) | Historique des mesures du jumeau | `backend/src/services/twin-history.ts` |
| [D12](#d12-séries-gardées) | Séries gardées : un historique qu'un modèle peut lire, sur une grille régulière, et rattrapé depuis les copies gardées | `backend/src/services/series.ts`, `series-catchup.ts` |

---

# A. Aide à la décision, page Scenarios

## A1. Boucle de l'analyste

**But.** Répondre à une question sur le jumeau, le scénario ouvert ou le run à l'écran, en ne s'appuyant que sur ce que des outils ont renvoyé. Le modèle de langage choisit quoi lire et rédige ; il ne détient aucun fait, ne calcule pas et ne décide pas. Détail : [analyst.md](analyst.md).

La même boucle sert trois sortes d'échanges. Ce qui les distingue est leur **clôture** : les consignes données au modèle, l'outil par lequel il livre, et la façon dont cette livraison est contrôlée. Une question se clôt par `give_answer` ; un objectif se clôt par `give_options`, après des tests (A8) ; une recherche d'événements se clôt par `give_events`, après des recherches en ligne (A10). Une enquête (A13) n'est pas une quatrième clôture : c'est une recherche d'événements, que le programme encadre d'étapes qu'il fait lui-même.

```mermaid
sequenceDiagram
    participant P as Personne
    participant B as Boucle analyst.ts
    participant M as Modèle Claude
    participant O as Outils
    participant C as Clôture
    P->>B: question, objectif ou demande, scénario ouvert, run à l'écran,<br/>et ce que la personne regarde (page, unité, signal)
    loop au plus 16 requêtes au modèle
        B->>M: consignes de la clôture, outils, échange jusqu'ici
        opt l'échange a la recherche en ligne (A10)
            M-->>B: recherches faites par l'API dans la requête, pages rendues, passages cités
            B-->>P: une étape par recherche et par passage cité
        end
        alt l'API a mis un long tour de recherche en pause
            B->>M: le même tour, renvoyé tel quel
        else le modèle répond en prose
            B->>M: relance de la clôture, avec les passages relevés s'il y en a
        else le modèle appelle un outil
            M-->>B: appel d'outil
            B->>O: exécute, entrée validée
            O-->>B: résultat ou refus motivé, plus un relevé complet pour l'écran
            B-->>P: étape s1, s2, ... affichée au fil de l'eau
            B->>M: résultat seul, avec son numéro d'étape
        else le modèle livre par l'outil de la clôture
            M-->>B: give_answer, give_options ou give_events
            B->>C: la livraison a-t-elle la bonne forme
            alt forme refusée
                C-->>B: raison, renvoyée au modèle sans compter de brouillon
            else forme acceptée
                B->>C: chaque chiffre est-il dans les étapes citées
                alt tout est tracé, ou deux brouillons déjà renvoyés
                    C-->>B: livraison acceptée, chiffres introuvables retirés
                else un chiffre est introuvable
                    C-->>B: chiffres nommés
                    B->>M: brouillon refusé, à corriger
                end
            end
        end
    end
    B-->>P: livraison, étapes, chiffres retirés, modèle, jetons, identifiant de l'échange
    B->>B: échange journalisé dans app.analyst_exchange, avec sa sorte
```

**Règles.**
- Modèle : celui que nomme la variable `ANALYST_MODEL` du service, parmi `claude-opus-5-5` (pris quand elle est vide), `claude-sonnet-5-5` et `claude-haiku-5-5`. Une valeur hors de cette liste éteint l'analyste, qui le dit, au lieu de le faire retomber sur un autre modèle. Effort `medium`, choix d'outil libre. Une demande refusée par un garde-fou est rejouée sur le modèle de repli prévu par l'API (`fallbacks: "default"`).
- Au plus 16 requêtes au modèle par échange, et 2 brouillons renvoyés pour chiffres introuvables.
- La livraison passe par l'outil de la clôture, seul dans son tour. Une réponse en prose est redemandée une fois, puis abandonnée. Deux fois quand l'échange cherche en ligne : la prose y est une étape, c'est d'elle que viennent les passages cités (A10).
- La recherche en ligne n'est pas exécutée par la boucle mais par l'API, à l'intérieur d'une requête. La boucle lit dans chaque réponse ce que l'API a cherché, les pages rendues et les passages cités, et en fait des étapes numérotées comme les autres. Une page rendue ne porte aucun chiffre citable ; seul un passage en porte.
- Un tour que l'API met en pause (`pause_turn`) lui est renvoyé tel quel, sans un mot de notre part : un message ajouté fermerait le tour. Une livraison demandée en même temps qu'une recherche est refusée une fois, le temps que la recherche tourne.
- Un refus d'outil (nom inconnu, pas de run à l'écran) est une étape que le modèle lit ; il ne porte aucun chiffre citable. Une panne de notre côté n'est jamais déguisée en refus.
- Un outil peut garder, à côté de son résultat, un relevé complet (`Recorded`) : il est affiché et journalisé, jamais envoyé au modèle. Aucune phrase ne peut donc s'appuyer dessus.
- Ce que la personne regarde arrive par identifiants (`focus` : page, unité, signal). Le serveur retrouve les noms lui-même, dans ce projet seulement, et les écrit dans le contexte de la question : aucun texte tapé par l'appelant n'entre dans les consignes.
- Les outils lisent deux sources, et chacun dit laquelle : l'export du jumeau, qui est ce qu'un run utilise, et la lecture du direct (D9), qui est ce que les écrans montrent.
- Les outils d'une question ou d'un objectif sont ceux du code, moins ceux que le projet a éteints (A14), plus les outils de lecture qu'il a déclarés (A15). Un outil déclaré passe par la boucle sans cas particulier ; son étape porte en plus le libellé que le projet lui a donné.
- Un outil peut lire ce qu'un autre a rendu plus tôt dans le même échange (`ctx.returned`) : ses appels réussis seulement, du plus ancien au plus récent, jamais un refus. C'est ce qui tient la taille d'une option à ce qu'une fonction a rendu (A14).
- Un refus du modèle ne produit aucune réponse inventée.
- Si la personne part, plus rien n'est demandé au modèle.
- L'identifiant de l'échange est choisi avant de commencer et part avec la dernière ligne du flux : c'est lui qu'une décision nommera (A9).

**Code.** `backend/src/services/analyst.ts` (`converse`, `Closing`, `askClosing`), `analyst-web.ts` (`WebReader`), `backend/src/routes/analyst.ts`, `backend/src/lib/ndjson.ts`, `frontend/app/studio/simulation/hex/AnalystPanel.tsx`, `frontend/app/studio/AnalystDock.tsx`.
**Tests.** `analyst.unit.test.ts`, `analyst-options.unit.test.ts`, `analyst-events.unit.test.ts`, `analyst-web.unit.test.ts`, `routes/analyst.unit.test.ts`, `lib/ndjson.unit.test.ts`, `AnalystPanel.test.tsx`.

## A2. Vérificateur de chiffres

**But.** Empêcher qu'un chiffre arrive à l'écran sans qu'un outil l'ait renvoyé, ou à côté du mauvais nom. Chaque paragraphe est contrôlé contre les étapes qu'il cite lui-même, pas contre tout ce qui a été lu : c'est ce qui donne un sens à une puce de source.

```mermaid
flowchart TD
    A["Un paragraphe et les étapes qu'il cite"] --> B["Relever chaque chiffre du texte :<br/>dates, milliers, décimales, pourcentages, k et M"]
    B --> C{"Chiffre collé à un mot ?<br/>COVID-19, H1N1, s3"}
    C -->|"oui"| D["Ignoré : il fait partie d'un nom"]
    C -->|"non"| E["Registre du paragraphe :<br/>nombres des étapes citées, plus ceux de la question"]
    E --> F{"Le chiffre est-il dans le registre ?"}
    F -->|"exact, arrondi, part écrite en pour cent,<br/>ou chiffre rond à 5 pour cent près"| K{"Un nom de site ou de territoire<br/>dans le même énoncé ?"}
    K -->|"non"| G["Tracé"]
    K -->|"oui"| L{"Le chiffre est dans la ligne de ce nom,<br/>ou n'appartient à personne ?"}
    L -->|"oui"| G
    L -->|"non : il est dans la ligne d'un autre nom"| H{"Moins de deux brouillons<br/>déjà renvoyés ?"}
    F -->|"non"| H
    H -->|"oui"| I["Brouillon renvoyé au modèle :<br/>chiffres nommés, et à qui ils appartiennent"]
    H -->|"non"| J["Chiffre retiré du texte<br/>et listé à l'écran"]
```

**Règles.**
- Le registre d'une étape contient : chaque nombre du résultat, chaque nombre écrit dans une chaîne, chaque date et ses parties (année, mois, jour), et la longueur de chaque liste.
- Arrondi admis : « 94 » pour 93,6 ; « 94 % » pour une part de 0,941 ; « 6 000 » pour 5 999. Un chiffre rond ne peut pas s'écarter de plus de 5 % : « 100 » ne vaut pas pour 60.
- Les hypothèses et les limites ne citent pas d'étape : elles sont contrôlées contre tout ce qui a été lu.
- **À qui est le chiffre.** Un résultat d'outil est fait de lignes qui portent un nom (un site, un territoire). Le texte est coupé en énoncés, aux fins de phrase, aux virgules et aux mots qui joignent deux énoncés. Un chiffre écrit dans le même énoncé qu'un nom est fautif quand trois choses sont vraies : aucune ligne de ce nom ne le contient, il n'est pas un chiffre qui n'appartient à personne (un total, la question, un calcul), et la ligne d'un autre nom le contient. Le contrôle attrape donc une interversion, et se tait quand il ne peut pas trancher.
- Un nom se reconnaît à ses mots distinctifs (« lakeshore », « santa cabrini »), sans casse ni accents. Un nom fait seulement de mots communs à tous (« Hôpital général de Montréal ») n'attribue rien.
- **Ce que le contrôle prouve :** le chiffre existe dans un résultat d'outil cité, et pas dans la ligne d'un autre nom que celui à côté duquel il est écrit. **Ce qu'il ne prouve pas :** que la phrase autour est juste. C'est pourquoi chaque étape reste consultable sous la réponse.
- Origine de la règle d'attribution : la première réponse donnée en production, tous chiffres « trouvés », donnait à Lachine le jour de LaSalle.
- **Ce qui vient du web.** Le registre d'un passage cité contient les chiffres du passage et du titre de sa page, et les dates qu'ils écrivent en toutes lettres (« 31 décembre 2021 » vaut 2021-12-31) ; jamais les chiffres de l'adresse de la page. Un chiffre venu du web doit donc se trouver dans le passage cité. Les règles propres aux candidats (citation mot pour mot, date énoncée) sont en A10.

**Code.** `backend/src/services/analyst-verify.ts`. **Tests.** `analyst-verify.unit.test.ts`.

## A3. Calculatrice

**But.** Faire les calculs à la place du modèle, et refuser de calculer sur un nombre qui ne vient de nulle part.

```mermaid
flowchart TD
    A["Expression écrite par le modèle<br/>round((7316 - 267) / 7316 * 100, 1)"] --> B["Découpage : nombres, opérateurs, fonctions"]
    B --> C{"Autre chose que de l'arithmétique ?"}
    C -->|"oui"| X["Refus motivé"]
    C -->|"non"| D["Relever les opérandes<br/>sauf le nombre de décimales de round"]
    D --> E{"Chaque opérande est-il déjà lu,<br/>dans la question, ou une unité ?"}
    E -->|"non"| Y["Refus : lire le chiffre d'abord"]
    E -->|"oui"| F["Évaluation selon les priorités usuelles"]
    F --> G{"Résultat fini ?"}
    G -->|"non"| X
    G -->|"oui"| H["Résultat rendu comme une étape, citable"]
```

**Règles.** Opérateurs `+ - * / ^` et parenthèses. Fonctions `round, abs, sqrt, floor, ceil, min, max, sum, mean`. Rien n'est exécuté comme du code. Unités admises sans source : 0, 1, 2, 7, 10, 24, 100, 1000. L'outil `calculate` de l'analyste ne connaît aucune variable et n'a accès à rien.

**La même évaluation sert aux formules de coût** (A12), avec des valeurs nommées en plus. Le contrôle des opérandes, lui, appartient à l'outil `calculate` : une formule de coût est déclarée dans le jumeau, ses nombres sont ceux de sa ligne de prix.

```mermaid
flowchart TD
    A["Formule d'une ligne de prix<br/>ceil(units / places) * frais_fixe"] --> B["Découpage : nombres, opérateurs, noms"]
    B --> C{"Un nom est-il suivi d'une parenthèse ?"}
    C -->|"oui"| D{"Est-ce une des fonctions de la liste ?"}
    D -->|"non"| X["Refus : fonction inconnue"]
    D -->|"oui"| E["Fonction appliquée à ses arguments"]
    C -->|"non"| F{"Le nom fait-il partie des valeurs données ?"}
    F -->|"non"| Y["Refus : nom inconnu,<br/>avec la liste de ce que la formule peut nommer"]
    F -->|"oui"| G{"Sa valeur est-elle un nombre fini ?"}
    G -->|"non"| Z["Refus : ce nom n'a pas de valeur"]
    G -->|"oui"| H["La valeur prend la place du nom,<br/>et la paire est notée (used)"]
    E --> I["Évaluation selon les priorités usuelles"]
    H --> I
    I --> J{"Résultat fini ?"}
    J -->|"non"| X2["Refus"]
    J -->|"oui"| K["Résultat, avec les valeurs<br/>mises à la place des noms"]
```

Une valeur nommée n'est cherchée que parmi celles que l'appelant donne, et une fonction que parmi celles de la liste : un mot de la formule n'est jamais pris pour autre chose. Une formule qui a un trou ne donne aucun résultat, jamais un résultat avec un zéro dans le trou.

**Code.** `backend/src/services/analyst-calc.ts` (`evaluate`, `FUNCTION_NAMES`), outil `calculate` dans `analyst-tools.ts`. **Tests.** `analyst-calc.unit.test.ts`, `analyst-tools.unit.test.ts`, `cost-ledger.unit.test.ts`.

## A4. Run d'un scénario

**But.** Dire ce que les choix du planificateur changent. Le scénario passe deux fois dans le moteur : une fois avec ce qui arrive à la ville, une fois avec les choix en plus. La différence entre les deux est l'effet des choix, construit plutôt que déduit.

```mermaid
flowchart TD
    S["Tampons du scénario"] --> C["Conditions de départ : occupation habituelle,<br/>immunité préalable, transmissibilité"]
    S --> E["Événements : éclosions, canicule"]
    S --> K["Choix : mesures, capacité ajoutée,<br/>réponse enregistrée"]
    C --> V1["Passe 1 : événements seuls"]
    E --> V1
    C --> V2["Passe 2 : avec les choix"]
    E --> V2
    K --> V2
    V1 --> T["Traduction en entrée du moteur"]
    V2 --> T
    T --> P{"Une éclosion,<br/>et le jumeau déclare une propagation ?"}
    P -->|"oui"| SP["Propagation : états par territoire,<br/>demande produite"]
    P -->|"non"| EV["Événement : les effets de la passe"]
    SP --> EV
    EV --> W{"Qui lance le run ?"}
    W -->|"la page, bouton Run"| EP["Événement stocké sous un nom fixe,<br/>par trois routes de l'API"]
    W -->|"le serveur : une option testée,<br/>le retest d'une réponse préparée,<br/>ou POST /analyst/run"| ES["Événement envoyé au moteur, rien n'est stocké"]
    EP --> RUN["Simulation du réseau à travers le scénario :<br/>sans réponse, ou en suivant la réponse enregistrée<br/>que la passe contient"]
    ES --> RUN
    RUN --> G["Par jour et par site : occupation, file,<br/>capacité. Par jour : arrivées, non servis"]
    G --> D["Résumé du run : les deux passes, les sites où l'on attend"]
    D --> R["Page : panneau Result, liste Where it breaks,<br/>comparaison à la réalité, résumé pour l'analyste"]
    D --> O["Serveur : résultat d'une option testée (A8)"]
    D --> O3["Serveur : retest d'une réponse préparée (A11)"]
    D --> O2["Serveur : résumé rendu par POST /analyst/run,<br/>pour une question sur le run posée sans écran"]
```

**Règles.**
- Les conditions sont dans les deux passes : elles disent d'où l'on part, pas ce qu'on choisit.
- Le moteur n'ensemence qu'une fois : toutes les éclosions partent du jour de la première, et l'écran le dit.
- Deux conditions du même genre : la plus haute l'emporte, et l'écran le dit.
- Sur la page, les deux événements stockés sont réécrits à chaque run sous un nom fixe. Sur le serveur, rien n'est stocké : une option testée n'est pas un événement de la bibliothèque, et l'analyste n'écrit rien.
- L'occupation de l'île est pondérée par la capacité de chaque site, capacité ajoutée comprise à partir du jour où elle ouvre.
- Les deux côtés lisent le jumeau de la même façon : le contexte (sites, territoires, modèle déclaré) vient du jumeau tel qu'il est, et le moteur reçoit le jumeau lu à travers le scénario.
- **Une réponse enregistrée est un tampon comme les autres** (`response`). Tout autre tampon est quelque chose qui arrive un jour donné ; celui-ci porte des règles que le moteur évalue à chaque pas (B4). C'est un choix : seule la passe « avec les choix » la suit, à la place de la réponse « ne rien faire » ; la passe « événements seuls » ne répond jamais. Trois provenances : la bibliothèque de l'organisation (page Events), dont les règles voyagent dans le tampon telles qu'elles étaient quand on l'a posé ; une réponse que le moteur écrit lui-même d'après le réseau, qui part sous son nom ; et un transfert écrit par le test d'une option de l'analyste (A8).
- **Le jour d'une réponse.** Les règles d'une réponse posée au jour 12 ne s'appliquent pas avant le jour 12 : chaque règle est décalée, et une règle que son auteur faisait déjà commencer plus tard garde son propre jour (`rulesFromStep`, la fonction avec laquelle le rejeu de la page des unités bifurque). Une réponse que le moteur écrit lui-même vaut pour tout le run : le moteur écrit ses règles, on ne peut pas les décaler.
- **Une réponse par run.** Le moteur en suit une à la fois. Si la recette en contient deux, la première par le jour est suivie, et le panneau Result nomme celle qui ne l'est pas.
- **Ce qu'une réponse a coûté.** Le serveur lit dans la table des pas ce que le moteur a compté : le coût que chaque règle déclare pour son action, chaque fois que l'action s'est déclenchée (`PassDigest.cost`). Zéro quand la passe ne suit aucune réponse, ou une réponse dont aucune règle ne déclare de coût ; ce que ce zéro veut dire se décide en A8.
- **Une limite dite.** Une réponse qui ajoute ou déplace des unités pendant le run change la capacité des sites, et le moteur ne rend pas la capacité de chaque jour. L'occupation de l'île est alors pondérée par la capacité habituelle, et le run le dit dans ses notes.

**Le même scénario donne les mêmes chiffres sur la page et sur le serveur.** La traduction des tampons et la lecture des tables existent en deux exemplaires, un par côté. Ce qui les tient ensemble est un enregistrement du vrai moteur, `backend/src/services/scenario-run-parity.fixture.json` : un petit jumeau, un scénario, des options, ce que chaque run demande au moteur (les effets, et la réponse suivie quand il y en a une), ce que le moteur répond, et le résumé qui en sort. Le test du serveur et celui de la page le rejouent tous les deux, chacun avec son propre code. Chacun doit envoyer au moteur les demandes enregistrées et retrouver les chiffres enregistrés : changer un côté seul fait échouer l'autre.

```mermaid
flowchart LR
    M["Vrai moteur, lancé à la main<br/>make-scenario-run-fixture.ts"] --> F["Enregistrement :<br/>demandes, réponses, résumés"]
    F --> TS["Test du serveur :<br/>scenario-run.ts rejoue"]
    F --> TP["Test de la page :<br/>runScenario et runDigest rejouent"]
    TS --> Q{"Mêmes demandes au moteur,<br/>mêmes chiffres ?"}
    TP --> Q
    Q -->|"oui des deux côtés"| OK["La page et le serveur s'accordent"]
    Q -->|"non d'un côté"| KO["Ce côté a changé seul : son test échoue"]
```

L'enregistrement contient six runs : le scénario tel quel ; le scénario avec les tampons d'une option ; le scénario où une option a remplacé un choix (l'ancien tampon retiré, le nouveau écrit) ; et trois runs avec une réponse enregistrée : une réponse de la bibliothèque (un transfert de patients, posé un jour donné, à un coût déclaré), une réponse que le moteur écrit lui-même, et le transfert tel que le test de l'analyste l'écrit. Tous sauf le premier sont ce qui garantit qu'appliquer une option testée au scénario puis lancer Run redonne les chiffres du test, réponse enregistrée comprise. Il se régénère à la main quand le moteur ou la traduction change (`cd backend && npx tsx scripts/make-scenario-run-fixture.ts`, avec Python et les dépendances du service de simulation), puis on relance les deux suites.

Sur le serveur, le run existe en deux formes. `ScenarioRunner.digest` fait les deux passes, comme la page : c'est lui que le test de parité rejoue, et c'est lui que `serverRun` appelle pour la route `POST /v1/ontology/:env/analyst/run`. Cette route rend le résumé qu'une personne aurait à l'écran après Run, pour qu'une question sur le run puisse être posée par un script, sans navigateur ([analyst.md](analyst.md), les questions de référence). Elle n'appelle aucun modèle, n'écrit rien, et refuse une activité qu'aucun site n'offre avant de solliciter le moteur. `ScenarioRunner.full` ne fait que la passe « avec les choix » : c'est ce que lit une option testée (A8), parce que le tableau des options compare le scénario avec ses choix au scénario avec l'option en plus, et que la passe « événements seuls » n'y montre rien. Le retest d'une réponse préparée (A11) lit la même passe, pour la même raison. Les deux formes passent par le même résumé d'une passe (`passFigures`), donc une colonne du tableau ne peut pas différer de ce que Run affiche pour la même passe ; un test le vérifie sur l'enregistrement.

Tester plusieurs options ne refait pas tout : une propagation est gardée d'après ce qu'on lui a demandé, donc une option qui n'ajoute que des lits ne réintègre pas l'épidémie. Chaque appel au moteur est chronométré (`timings`), pour que la durée d'un test soit une mesure et pas une impression.

**Code.** Page : `frontend/app/studio/simulation/hex/engine.ts` (`runScenario`), `stamps.ts` (`engineInput`), `run-digest.ts`, `frontend/app/studio/command/branch.ts` (`rulesFromStep`). Serveur : `backend/src/services/scenario-run.ts` (`ScenarioRunner`, `serverRun`, `costByStep`), `scenario-stamps.ts` (`engineInput`, `rulesFromStep`, `twinContext`), `scenario-run-recording.ts`, route `POST /v1/ontology/:env/analyst/run` dans `backend/src/routes/analyst.ts`. Enregistrement : `backend/scripts/make-scenario-run-fixture.ts`, `simulation-service/scripts/engine_once.py`.
**Tests.** `hex.test.ts`, `HexTwinView.test.tsx`, `run-parity.test.ts` (page) ; `scenario-run.unit.test.ts` (serveur).

## A5. Où ça casse

**But.** Un pic à 96 % sur l'ensemble des sites dit que le réseau a tenu. Il ne dit pas que quatre hôpitaux ont été pleins trois semaines. L'occupation plafonne à 100 % et se tait sur ceux qu'on a refusés : c'est la file, site par site, qui le dit.

```mermaid
flowchart TD
    A["Grille jour par site : occupation et file"] --> B["Pour chaque site qui offre l'activité"]
    B --> C{"File d'au moins 0,5 personne<br/>en fin de journée ?"}
    C -->|"non"| D["Jour sans file"]
    C -->|"oui"| E["Premier jour, nombre de jours,<br/>plus grande file et son jour,<br/>jours-patients d'attente"]
    E --> F["Résumé par passe : sites avec une file,<br/>premier jour, jours-patients, pic"]
    F --> G["Les deux passes côte à côte,<br/>le pire en premier"]
    A --> H["Territoires qu'aucun site ne sert :<br/>non servis moins les files visibles"]
    H --> G
```

**Règles.** Une file sous 0,5 est de l'arithmétique, pas une personne. Un jour-patient d'attente compte une personne qui attend un jour : une personne trois jours compte trois. Un territoire sans site pour l'activité n'apparaît dans aucune ligne du moteur : il est nommé à part, pour qu'un dixième de l'île n'attende pas sous un panneau qui dit que personne n'attend.

**Code.** `frontend/app/studio/simulation/hex/results.ts`, `BreakList.tsx`. **Tests.** `results.test.ts`.

## A6. Comparaison à la réalité

**But.** Poser une série observée sur l'axe du run et dire à quel point les deux s'écartent, en commençant par ce qui trompe le moins.

```mermaid
flowchart TD
    A["Lignes d'un jeu de données"] --> B["Placer chaque date sur un jour du run.<br/>Jour non rapporté : vide, pas zéro"]
    B --> C{"Colonne cumulée ?"}
    C -->|"oui"| D["Différences d'un jour au suivant"]
    C -->|"non"| E["Série observée"]
    D --> E
    E --> F["Garder les jours où les deux séries ont une valeur"]
    S["Arrivées simulées par jour"] --> F
    F --> G["1. Écart entre les deux pics, en jours"]
    G --> H["2. Erreur absolue moyenne par jour"]
    H --> I["3. Corrélation, donnée en dernier et jamais seule"]
```

**Règles.** Une date répétée : la dernière ligne l'emporte, on ne somme pas. Deux courbes qui montent puis descendent se corrèlent fortement que le modèle soit juste ou non : la corrélation ne vient qu'en dernier. Un calage après coup n'est pas une prévision, et l'écran le dit.

**Code.** `backend/src/services/observed-series.ts`, route `POST /v1/ontology/:env/observed-series`, `frontend/app/studio/simulation/hex/RealityCheck.tsx`. **Tests.** `observed-series.unit.test.ts`.

## A7. Grille d'hexagones et couches

**But.** Une seule grille pour tout ce qui se montre sur la carte : une lecture de civières, la population d'un territoire et une mesure dessinée tombent sur les mêmes cellules, donc se superposent sans jointure.

```mermaid
flowchart TD
    A["Sites localisés du jumeau"] --> G["Cellules H3, dont la taille suit l'étendue du réseau"]
    B["Contours des territoires, s'il y en a"] --> G
    G --> C{"Contours disponibles ?"}
    C -->|"oui"| D["Chaque cellule prend le territoire<br/>dont le contour la contient"]
    C -->|"non"| E["Chaque cellule prend le territoire<br/>du site le plus proche"]
    D --> F["Résidents répartis sur les cellules du territoire"]
    E --> F
    F --> H["Une couche : un site sur sa cellule,<br/>un territoire sur toutes ses cellules"]
    H --> I["Plusieurs valeurs sur une cellule :<br/>somme, moyenne ou maximum, comme la couche le déclare"]
```

**Règles.** La grille est construite depuis le jumeau, jamais livrée avec le client. La façon de combiner est déclarée par la couche : des lits s'additionnent, une température non.

**Code.** `frontend/app/studio/simulation/hex/hex-grid.ts`, `layers.ts`, `backend/src/services/twin-layers.ts`. **Tests.** `hex.test.ts`, `twin-layers.unit.test.ts`.

## A8. Options testées par le moteur

**But.** Une recommandation qui ne repose sur aucun run est une opinion. La personne dit son objectif ; l'analyste propose jusqu'à trois options, et chacune passe dans le moteur avant d'être montrée, à côté du scénario tel quel. Le modèle écrit des phrases ; les chiffres du tableau, les tampons et les niveaux de preuve viennent du programme. Ce qu'une option peut contenir, et dans quelles bornes, se règle par projet : ce sont les types d'action (A14).

```mermaid
flowchart TD
    A["Objectif de la personne,<br/>scénario ouvert, horizon et activité de la page"] --> B["L'analyste lit : run à l'écran, site, territoires, recette"]
    B --> B2["scenario_recipe : chaque choix du scénario<br/>porte un nom (choice-a, choice-b…)"]
    B --> B3["list_responses : les réponses enregistrées<br/>(bibliothèque, moteur), chacune sous un nom,<br/>et où les patients d'un site peuvent être envoyés"]
    B2 --> C["test_option : une étiquette et 1 à 4 changements.<br/>Ajouter une capacité, une mesure, un transfert<br/>ou une réponse enregistrée ;<br/>remplacer un choix nommé, ou le retirer"]
    B3 --> C
    C --> D{"Testable ?<br/>site connu qui offre l'activité, couche déclarée,<br/>route de transfert dans le jumeau, une seule réponse,<br/>jour dans le run, pas déjà testée, moins de 3 tests"}
    D -->|"non"| E["Refus motivé, lu par le modèle.<br/>Ne compte pas comme un test"]
    E --> B
    D -->|"oui"| D2{"Le changement nomme-t-il<br/>un choix du scénario ?"}
    D2 -->|"non : il ajoute"| F["Changements écrits comme les tampons de la page"]
    D2 -->|"oui"| D3{"Est-ce bien un choix (mesure, capacité),<br/>du même genre, nommé une seule fois,<br/>et remplacé par autre chose que lui-même ?"}
    D3 -->|"non"| E
    D3 -->|"oui"| D4["L'ancien tampon sort de la liste.<br/>Remplacement : ce que le changement ne dit pas<br/>est gardé de l'ancien"]
    D4 --> F
    F --> F2{"Pour chaque capacité que la liste de prix tarife :<br/>le mode existe-t-il, et son délai<br/>permet-il le jour demandé ? (A12)"}
    F2 -->|"non"| E
    F2 -->|"oui, ou rien à tarifer"| G["Une passe du scénario tel quel, avec ses choix :<br/>lancée une fois, gardée pour toutes les options"]
    F2 -->|"oui, ou rien à tarifer"| H["Une passe du scénario, les tampons retirés en moins,<br/>ceux de l'option en plus (A4)"]
    G --> I["Résultat pour le modèle : les deux runs en résumé,<br/>les sites où l'on attend, sur quoi l'option repose"]
    H --> I
    H --> J["Relevé pour l'écran : chiffres entiers, tampons écrits,<br/>choix retirés, ce qui est ajouté, remplacé, retiré,<br/>arrivées par jour, niveaux de preuve,<br/>coût compté par le moteur,<br/>et registre de la liste de prix quand le jumeau en déclare une (A12)"]
    I --> K{"Autre option à tester ?"}
    K -->|"oui"| C
    K -->|"non"| L["give_options : un mécanisme par option,<br/>ce que le test ne dit pas, lecture, arbitrages, limites"]
    L --> M{"Chaque option testée est-elle listée,<br/>et rien d'autre ?"}
    M -->|"non"| N["Renvoyé au modèle : une option non testée ne se liste pas,<br/>une option testée ne se cache pas"]
    N --> L
    M -->|"oui"| O["Vérificateur de chiffres sur chaque phrase (A2)"]
    O --> P["Proposition : tableau tiré des relevés,<br/>dans l'ordre des tests, sans classement"]
    J --> P
    P --> P2{"Deux options dont le coût est entier,<br/>et l'une coûte autant ou plus<br/>pour autant ou plus d'attente ?"}
    P2 -->|"oui"| P3["Celle-là est marquée Dominated,<br/>avec le nom de l'option qui la domine"]
    P2 -->|"non"| P4["Pas de Dominated.<br/>Avec une liste de prix à l'écran :<br/>Not beaten sur les options pesées qu'aucune ne bat (A12)"]
    P --> Q{"Add to scenario / Apply to scenario :<br/>clic humain. L'option retire-t-elle un choix ?"}
    Q -->|"non"| Q1["Les tampons sont écrits"]
    Q -->|"oui"| Q2["La recette est relue"]
    Q2 --> Q3{"Chaque tampon à retirer<br/>y est-il encore ?"}
    Q3 -->|"non"| Q4["Rien n'est écrit, et l'écran dit lequel manque"]
    Q3 -->|"oui"| Q5["Pour chaque tampon : le nouveau écrit, puis l'ancien retiré.<br/>Enfin les choix retirés sans remplaçant"]
    P --> R["Record decision : clic humain (A9)"]
```

**Règles.**
- Trois options au plus par objectif, quatre changements au plus par option. Chaque test coûte au moteur une passe du réseau, plus une propagation si l'option change un contact ; le scénario tel quel coûte une passe, une seule fois. Trois options font donc quatre passes. La passe « événements seuls » que fait Run sur la page n'est pas lancée : rien dans le tableau ne la lit.
- Les passes se suivent, elles ne tournent pas en même temps. Le service de simulation est un seul processus : mesuré en local, lancer deux passes ensemble ne gagne que 18 % sur les lancer l'une après l'autre, pour deux fois la mémoire.
- Chaque test garde dans son relevé de quoi sa durée était faite : la lecture du jumeau (au premier test seulement), puis chaque appel au moteur. Ce relevé va au journal, pas au modèle.
- Une capacité se teste à un site qui offre déjà l'activité ; négative, elle ferme des unités, jamais plus que le site n'en a. Une mesure se teste sur une couche de contact que le jumeau déclare.
- **Une réponse enregistrée dans une option.** Le changement `response` nomme une réponse par le nom que `list_responses` lui donne : `response-a`, `response-b`… pour celles de la bibliothèque de l'organisation, rangées par nom ; `transfer-when-full` et `surge-then-transfer` pour les deux que le moteur écrit lui-même. Comme pour un choix, jamais un UUID. Une réponse de la bibliothèque peut commencer un jour donné ; une réponse du moteur vaut pour tout le run, et lui donner un jour est refusé. Elle devient un tampon `response` de l'option, testé par le même run que les autres tampons (A4).
- **Un transfert de patients.** Le changement `transfer` nomme deux sites, un nombre de patients par jour et un jour. Le programme en écrit la règle (`transferRule`) : quand quelqu'un attend au premier site pour l'activité que le run lit, et que le second en a une unité libre, jusqu'à ce nombre de patients y sont envoyés. La condition sur le site d'arrivée n'est pas une précaution de plus : sans elle on envoie des patients attendre derrière ceux d'un hôpital plein. Plusieurs transferts d'une option font une seule réponse, une règle chacun. Sont refusés, avec ce qui peut être demandé à la place : deux sites entre lesquels le jumeau ne contient aucune route de transfert (le refus liste où les patients du premier peuvent aller), un site d'arrivée qui n'offre pas l'activité, plus de patients par jour qu'une route n'en porte.
- **Ce qu'une route porte.** Le jumeau ne contient le débit d'aucune route. Le run donne donc à chacune le même : vingt patients par jour (`ROUTE_CAPACITY`), sur la page comme sur le serveur. C'est une hypothèse du moteur, et elle figure comme telle parmi ce sur quoi l'option repose ; que la route existe est, elle, une mesure du jumeau.
- **Une réponse par run, donc par option.** Une option contient soit un changement `response`, soit des changements `transfer`. Si le scénario suit déjà une réponse, le test est refusé tant que l'option ne la retire pas (`remove`, par son nom de choix) : la tester à sa place est alors un seul test.
- **Le coût vient de deux endroits, et de nulle part ailleurs.** Le moteur compte une chose (`costOf`) : le coût que la règle d'une réponse déclare pour son action, chaque fois qu'elle se déclenche. La liste de prix du jumeau, quand il en déclare une, donne le coût de la capacité que l'option ouvre (A12, `withPriceList`). Les deux s'additionnent quand les deux existent ; aucun ne remplace l'autre. Sans liste de prix, rien ne change : une capacité et une mesure n'ont alors aucun prix, et la carte l'écrit à la place d'un chiffre. Une réponse dont aucune règle ne déclare de coût est sans prix, pas gratuite. Le transfert écrit par le programme ne déclare aucun coût : personne n'en a donné, et en inventer un mettrait à l'écran un chiffre qu'aucun outil n'a rendu.
- **Un coût est dit entier quand tout ce que l'option change a un prix** : une réponse à coût déclaré, de la capacité que la liste tarife, ou les deux. Une mesure, une capacité que la liste ne contient pas, des unités fermées, un choix retiré du scénario n'ont pas de prix : le compte est alors montré et dit incomplet.
- **Un mode se choisit, et son délai se respecte.** Quand la liste tarife une activité en plusieurs modes, `test_option` demande lequel chaque capacité utilise, et refuse un jour que le délai du mode ne permet pas, en disant le premier jour possible et les modes assez rapides (A12). C'est ce qui permet de tester la même capacité plus tôt à un prix plus élevé, ou plus tard à un prix plus bas.
- **Un prix de démo se voit.** Une ligne de prix sans source est un prix de démo, et tout total qui en contient un porte la marque « demo price ». Les montants que déclarent les règles d'une réponse enregistrée n'ont pas de source non plus : ce que le moteur compte pour elle porte la même marque (`OptionCost.demo`), et le résultat de l'outil le dit au modèle.
- **Une option dominée est marquée, d'après les runs.** Entre deux options au coût entier, celle qui coûte autant ou plus et laisse autant ou plus d'attente (strictement pire sur l'un des deux) porte « Dominated » et le nom de l'autre. C'est la seule comparaison de coût et d'effet qui ne demande aucun taux de change entre un dollar et un jour-patient : quelle que soit la valeur qu'on leur donne, cette option n'est pas celle à préférer sur ces deux comptes. L'attente comptée comprend celle des territoires qu'aucun site ne sert, pour qu'une file déplacée hors de vue ne passe pas pour une file évitée. Le marquage est fait par la fonction du rejeu de la page des unités (`dominatedBy`, `frontend/app/studio/command/options.ts`) : les deux écrans le font de la même façon. Une option dont le coût n'est pas entier n'est ni dominée ni dominante : il faudrait un prix que personne n'a donné. Quand une liste de prix est à l'écran, les options pesées qu'aucune autre ne bat portent « Not beaten » (A12).
- **Remplacer ou retirer un choix.** Un changement peut prendre la place d'un choix que le scénario contient déjà (`replaces`), ou le retirer (`remove`). « 40 lits au lieu de 60 » est alors un seul tampon à +40, et non un −20 empilé sur un +60 : le test tourne sur le scénario sans l'ancien tampon et avec le nouveau, et c'est ce que la recette contiendra. Un remplacement ne dit que ce qui diffère (les unités, le jour, la durée) ; le reste est gardé du choix remplacé.
- **Un choix se désigne par un nom, pas par son identifiant.** `scenario_recipe` donne à chaque choix un nom fait de lettres (`choice-a`, `choice-b`…), valable le temps de l'échange. L'identifiant d'un tampon est un UUID : trente-six caractères à recopier sans faute, et pleins de chiffres que le vérificateur trouverait ensuite « dans une étape ». Le relevé du test, lui, garde l'identifiant du tampon : c'est ce que la page retire.
- **Seul un choix se remplace.** Une condition de départ dit où le run commence, un événement dit ce qui arrive : une option qui en retirerait un testerait un autre scénario en l'appelant une réponse. Ni l'un ni l'autre n'a de nom, et les désigner est refusé, avec la liste de ce qui peut l'être. Sont refusés aussi : remplacer une capacité par une mesure (on retire l'une et on ajoute l'autre, dans la même option), nommer deux fois le même choix, remplacer un choix par lui-même.
- **Ce qui est retiré se dit.** Le relevé liste ce que l'option ajoute, remplace et retire, en phrases écrites par le programme à partir des tampons ; la carte de l'option les montre telles quelles, et « Takes out of the scenario : … » figure parmi ce sur quoi l'option repose, au niveau **hypothèse**. Une décision enregistrée les garde.
- Un refus du moteur (un scénario sans événement, par exemple) est lu par le modèle. Un moteur injoignable est une panne : l'échange s'arrête et le dit, sans option inventée.
- Le niveau de preuve de chaque élément est attribué par le programme, d'après d'où il vient : **mesuré** pour ce que le jumeau contient (unités d'un site, résidents d'un territoire), **publié** pour le taux d'une canicule, **hypothèse** pour les conditions du scénario, les choix, l'option elle-même (les règles d'une réponse comprises : quand elles se déclenchent, leur délai, leur efficacité, leur coût sont ce que leur auteur a écrit), la règle de routage du moteur et le débit d'une route. Le modèle n'en choisit aucun.
- Le mécanisme d'une option est contrôlé contre le résultat de son propre test ; la lecture, contre les étapes qu'elle cite ; le reste, contre tout ce qui a été lu. Un chiffre de l'objectif appartient à la personne et peut être repris.
- Le mécanisme et la lecture reçoivent les deux contrôles du vérificateur (A2), comme les paragraphes d'une réponse : un chiffre que personne n'a renvoyé, et un chiffre qui existe mais qui est écrit à côté du mauvais site ou du mauvais territoire.
- Le tableau suit l'ordre des tests, quel que soit l'ordre dans lequel le modèle liste les options : un ordre choisi par lui serait un classement. Rien ne classe les options : dire lesquelles atteignent l'objectif d'après les runs est une lecture, choisir entre elles revient à la personne. Les arbitrages de valeur sont présentés à part, comme tels. « Dominated » n'est pas un classement : la marque ne dit rien de deux options dont aucune ne domine l'autre, et choisir entre celles-là reste à la personne.
- L'analyste n'écrit rien. Une option entre dans le scénario au clic « Add to scenario », écrite comme un tampon posé sur la carte ; Run redonne alors les chiffres du test (A4). Quand l'option retire un choix, le bouton dit « Apply to scenario » : la recette est relue, et si un tampon à retirer n'y est plus (quelqu'un l'a modifié depuis le test), rien n'est écrit et l'écran le dit. Sinon le nouveau tampon est écrit puis l'ancien retiré, comme le fait la recette quand on modifie un tampon à la main : un arrêt à mi-chemin laisse un tampon de trop, qui se voit, plutôt qu'un de moins. Le jeu d'essai de parité couvre un remplacement : les chiffres du test et ceux de Run après le clic sont les mêmes. Si le scénario n'est plus celui qui a été testé, l'écran dit lequel des trois cas c'est : une option ajoutée depuis l'onglet (Run doit redonner sa colonne, les autres colonnes ne décrivent plus ce scénario), plusieurs options ajoutées ensemble (aucun test ne les a couvertes ensemble), ou une modification faite ailleurs (toutes les colonnes sont dépassées).
- Un run n'est pas une prévision : le tableau le porte dans son titre.

**Code.** `backend/src/services/analyst-options.ts` (`testOption`, `choiceNamed`, `stampOf`, `responseStamp`, `transfersStamp`, `costOf`, `withPriceList`, `settleMode`, `priceBasis`, `benchFor`, `optionsClosing`), `price-catalogue.ts` et `cost-ledger.ts` (A12), `analyst-responses.ts` (`listResponses`, `listedResponses`, `transferRule`, `transferRoutes`, `whatRulesDo`, `declaresCost`), `scenario-stamps.ts` (`basisOfStamp`, `choiceRefs`, `choiceLine`), `scenario-run.ts` (`ScenarioRunner.withOption`, `ROUTE_CAPACITY`), `analyst-tools.ts` (`scenario_recipe`), route `POST /v1/ontology/:env/analyst/options` dans `backend/src/routes/analyst.ts` ; `frontend/app/studio/simulation/hex/OptionsTab.tsx`, `option-cards.tsx` (`weighOptions`, `CostLine`, `DelayLine`, `DemoPrice`), `analyst-parts.tsx` (`OptionChanges`), `option-write.ts` (`writeOption`), `addOption` dans `HexTwinView.tsx`, `frontend/app/studio/command/options.ts` (`dominatedBy`).
**Tests.** `analyst-options.unit.test.ts`, `scenario-run.unit.test.ts` (parité, dont le remplacement et les réponses enregistrées), `option-cards.test.tsx`, `command/options.test.ts`, `analyst-tools.unit.test.ts`, `routes/analyst.unit.test.ts`, `OptionsTab.test.tsx`, `option-write.test.ts`, `run-parity.test.ts`, `DecisionsTab.test.tsx`, `HexTwinView.test.tsx`. Le jeu d'essai `scenario-run-parity.fixture.json` est écrit par `backend/scripts/make-scenario-run-fixture.ts`.

## A9. Décision enregistrée et suivi

**But.** Garder ce qu'une personne a retenu avec le résultat qu'elle en attendait, pour pouvoir le confronter plus tard à ce qui est arrivé. Sans cela on ne compare qu'un souvenir à un résultat.

```mermaid
flowchart TD
    A["Clic Record decision sur une option testée"] --> B["Le navigateur envoie deux choses :<br/>l'identifiant de l'échange et l'étape du test"]
    B --> C["Le serveur relit l'échange dans son journal"]
    C --> D{"Échange d'options, livré,<br/>et l'étape est un test réussi ?"}
    D -->|"non"| E["Refus : seule une option testée s'enregistre"]
    D -->|"oui"| F["Recopie depuis le journal : objectif, option, tampons,<br/>chiffres avec et sans l'option, arrivées par jour,<br/>niveaux de preuve, étapes sources"]
    F --> G["Ligne de app.decision : qui, quand, quel scénario.<br/>Jamais modifiée ensuite"]
    G --> H["Onglet Decisions : attendu sans l'option, attendu avec"]
    H --> I{"Une série observée est-elle liée au scénario ?<br/>réglage reality"}
    I -->|"non"| J["Dit pourquoi il n'y a rien à comparer"]
    I -->|"oui"| K["Série observée posée sur les jours du run (A6)"]
    K --> L["Arrivées attendues par le run testé,<br/>pour la gravité que la série compte"]
    L --> M["Écart : totaux sur les jours communs,<br/>écart moyen par jour, décalage des pics"]
    M --> N["L'écart est donné tel quel.<br/>La personne juge"]
```

**Règles.**
- Aucun chiffre d'une décision ne vient du navigateur. Le serveur les recopie de l'échange journalisé (`app.analyst_exchange`, sorte `options`) : un chiffre envoyé avec la demande est ignoré, et une étape qui n'est pas un test réussi est refusée.
- Une décision se suffit à elle-même : elle garde le nom du scénario et une copie des étapes sources, pour rester lisible si le scénario ou l'échange disparaît.
- Une décision ne se modifie pas. La revoir, c'est en enregistrer une autre.
- **Une décision garde le coût attendu, et les prix dont il a été compté.** Le coût de l'option est recopié du journal avec son registre entier (A12) : les lignes, le prix de chacune, sa source ou la mention de démo, le mode et le jour où les unités devaient être ouvertes. Un prix corrigé plus tard dans le jumeau ne change pas ce que la décision montre : l'onglet Decisions rouvre les lignes du jour du test.
- Le suivi compare des arrivées, rien d'autre : c'est la seule chose que le run testé attendait et que le réseau compte aussi jour par jour. Le jumeau garde les relevés de ses propres mesures (D11), mais ce ne sont pas la file ni l'occupation que le moteur compte, et rien ne les pose encore à côté d'un run. La file attendue n'a donc rien d'observé à côté d'elle, et l'écran le dit.
- Un jour que la série ne rapporte pas n'est pas comparé. Une série qui ne rapporte rien ne donne pas un écart nul, elle ne donne pas d'écart.
- Le suivi ne conclut pas. Il donne l'écart ; dire si la décision a tenu revient à la personne.

**Suivi sur le signal.** Une décision prise sur un signal se relit avec ce qui a été mesuré ensuite, au même endroit : la fiche de situation de ce signal.

```mermaid
flowchart TD
    A["Fiche de situation d'un signal"] --> B{"Signal levé par une alerte sur une unité,<br/>sur une mesure que le jumeau garde ?"}
    B -->|"non"| B1["La fiche dit pourquoi rien n'est suivi"]
    B -->|"oui"| C["Relevés de cette mesure à cette unité (D11),<br/>de la levée du signal à sa clôture, ou à maintenant"]
    C --> D{"Une décision a-t-elle été prise sur ce signal ?"}
    D -->|"non"| E["Mesuré depuis la levée :<br/>la valeur à la levée, le plus bas, le plus haut, le dernier relevé"]
    D -->|"oui : la première compte"| F["Délai entre la levée du signal et la décision,<br/>écrit au journal du signal à l'engagement"]
    F --> G["Mesuré depuis la décision :<br/>la valeur à la décision, le plus bas, le plus haut,<br/>le dernier relevé, et le changement mesuré"]
    F --> H["Attendu : ce que donnait le run testé.<br/>Le retest de l'ouverture s'il a donné des chiffres, sinon le test gardé ;<br/>les chiffres du site quand l'unité en est un"]
    G --> I["Posés côte à côte, jamais soustraits :<br/>le run compte une file et une occupation plafonnée à 100 %,<br/>le jumeau mesure ce que l'organisation a défini"]
    H --> I
    E --> J["Ce qu'est devenue l'alerte : elle tient, elle est accusée,<br/>ou elle est retombée, et combien de temps après"]
    I --> J
    J --> K["La fiche donne les chiffres et s'arrête.<br/>La personne juge"]
```

- **Mesuré, enregistré, attendu : trois choses, jamais mélangées.** Mesuré : la mesure qui a levé le signal, à son unité, telle que le jumeau l'a notée (D11). Enregistré : qui a décidé, quand, et combien de temps après la levée du signal. Attendu : ce que donnait le run qui a testé la réponse, dans les termes du moteur. L'écran les sépare sous trois titres.
- **Aucun chiffre ne pose le run contre le jumeau.** Le run compte des personnes en attente et une occupation qui s'arrête à 100 % de la capacité ; le jumeau mesure ce que l'organisation a défini, et peut lire 143 %. Soustraire l'un de l'autre donnerait un nombre qui ne veut rien dire. Chaque côté donne son propre changement, dans sa propre unité : des points de la mesure d'un côté, des jours-patients d'attente de l'autre. La fiche écrit pourquoi aucun écart n'est calculé entre les deux.
- **Le run dont on parle est nommé.** Quand le retest fait à l'ouverture du signal avait donné des chiffres, ce sont eux qui sont montrés, avec leur date. Sinon c'est le test gardé à froid, et la fiche le dit. Les chiffres par site viennent toujours du test gardé : un retest ne garde que ceux du réseau. Si l'unité du signal n'est pas un site de ce run, le run ne donne aucun chiffre pour elle, et la fiche l'écrit.
- **Le délai est écrit deux fois.** Il se calcule à partir de deux heures enregistrées, celle du signal et celle de la décision, et il est aussi écrit au journal du signal quand la réponse est engagée (`secondsSinceRaised`), journal que rien ne modifie ensuite.
- **Ce que le jumeau montrait.** La valeur « à la décision » est le dernier relevé noté à ce moment-là : ce que la personne avait sous les yeux, pas ce que la source a publié plus tard pour la même heure.
- **Aucun nouveau relevé n'est pas aucun changement.** Quand rien n'a été noté depuis la décision, la fiche l'écrit, et ne donne pas de changement. Une mesure qui a perdu sa valeur le dit au lieu d'afficher un chiffre.
- **Un relevé rattrapé est dit.** Quand des relevés comptés sur la période ont été rattrapés après coup depuis une copie gardée de la source (D12), la fiche écrit combien : le jumeau ne les affichait pas à l'époque.
- **Un changement après une décision n'est pas son effet.** D'autres choses ont changé en même temps, et ce suivi ne les distingue pas. La fiche le dit, et ne conclut pas.
- **Un signal clos** est suivi jusqu'à sa clôture, et la fiche garde la façon dont il a été clos.
- **Ce qui ne se suit pas.** Un signal qu'aucune alerte n'a levé n'a pas de mesure. Un signal levé sur un compte intégré non plus : le jumeau ne garde que les mesures que l'organisation a définies. Un signal plus ancien que l'historique n'a pas de relevés avant le jour où il a commencé. Chaque cas est écrit sur la fiche.

**Réponse préparée et engagement.** Une décision peut aussi être prise sur un signal, en engageant une réponse préparée à froid.

```mermaid
flowchart TD
    A["Clic Keep as a prepared response for…<br/>sous une option testée"] --> B{"Le scénario a-t-il changé<br/>depuis les tests ?"}
    B -->|"oui"| B1["Bouton refusé : les chiffres seraient<br/>ceux d'un autre scénario"]
    B -->|"non"| C["Le navigateur envoie : l'échange, l'étape du test,<br/>le type de signal, qui peut approuver"]
    C --> D{"Étape = test réussi d'un échange d'options,<br/>et type de signal de cette organisation ?"}
    D -->|"non"| E["Refus : seule une option testée se garde"]
    D -->|"oui"| F["Ligne de app.prepared_response : chiffres recopiés du journal,<br/>date du test, empreinte des choix du scénario"]
    F --> G["Fiche de situation d'un signal de ce type :<br/>réponses dans l'ordre où elles ont été gardées"]
    G --> G2{"Le retest fait à l'ouverture du signal<br/>a-t-il donné des chiffres ? (A11)"}
    G2 -->|"oui"| G3["Ses chiffres sont ceux de la fiche, avec leur date ;<br/>ceux du test gardé restent écrits dessous"]
    G3 --> K
    G2 -->|"non, ou pas encore"| H{"Le test gardé parle-t-il encore du présent ?"}
    H -->|"scénario disparu, scénario changé,<br/>ou test de plus de 30 jours"| I["La raison est écrite au-dessus du bouton"]
    H -->|"rien de connu contre lui"| J["Aucun avertissement"]
    I --> K["Clic Engage"]
    J --> K
    K --> L{"Signal de ce projet, ouvert,<br/>avec une étape devant lui,<br/>et réponse préparée pour son type ?"}
    L -->|"non"| M["Refus, avant toute écriture"]
    L -->|"oui"| N["1. Décision : app.decision, rattachée au signal<br/>et à la réponse, chiffres du test gardé comme attendu ;<br/>ceux du retest que la fiche montrait, à côté"]
    N --> O["2. Journal du signal : option_taken,<br/>la réponse, la personne"]
    O --> P["3. Le signal avance d'une étape ;<br/>si l'étape exige une approbation,<br/>la personne qui engage est celle qui approuve"]
```

- **Seule une option testée se garde.** Comme une décision, une réponse préparée est recopiée par le serveur depuis l'échange journalisé. Aucun chiffre ne vient du navigateur : une réponse non testée ne peut pas passer pour testée.
- **Un test porte sa date et son état.** `tested_at` est la date de l'échange. `scenario_mark` est une empreinte des choix du scénario quand la réponse est gardée : elle ne dépend ni de l'ordre des choix ni des lignes qui les portent, et change dès qu'un choix est ajouté, retiré ou modifié.
- **Ce que le test vaut se dit avant le clic.** Trois choses se savent sans rien relancer : le scénario n'existe plus, ses choix ont changé, le test a plus de trente jours (`OLD_AFTER_DAYS`). Chacune s'écrit en une phrase. Aucune ne dit que la réponse est mauvaise. Ces trois phrases parlent du test gardé : quand le retest fait à l'ouverture du signal a donné des chiffres (A11), ce sont eux que la fiche montre, et c'est leur date qui est dite.
- **La décision garde les deux tests.** `expected` reste celui du test gardé, avec ses sites et ses arrivées. Quand la fiche montrait un retest, `expected.retested` porte ses deux runs et leur date, et l'onglet Decisions l'écrit sous les chiffres attendus.
- **Rien n'est classé.** Les réponses sont listées dans l'ordre où elles ont été gardées.
- **Tout refus précède la première écriture.** Le journal d'un signal ne se réécrit pas : un engagement qui ne peut pas aboutir est refusé avant d'y laisser une ligne (`stageAhead`).
- **Retirer n'est pas effacer.** Une réponse retirée n'est plus proposée ; les décisions qui l'ont engagée restent lisibles.
- **Rien n'est déclenché ailleurs.** Engager enregistre et suit. L'écran le dit.

**Code.** `backend/src/services/decisions.ts` (`decisionFromExchange`, `followUp`, `realityOf`, `listDecisionsForSignalType`, `listDecisionsForSignal`), `signal-follow-up.ts` (`signalFacts`, `signalFollowUp`), `twin-history.ts` (`readReadingsBetween`), `prepared-responses.ts` (`scenarioMark`, `standingOf`, `onCard`), `response-retest.ts` (`expectedOnEngage`), `signals.ts` (`stageAhead`, `recordOptionTaken`, `moveSignal`), `backend/src/routes/decisions.ts`, `routes/prepared-responses.ts`, migrations `060_analyst_exchange_kind.sql`, `061_decision.sql` et `065_prepared_response.sql` ; `frontend/app/studio/simulation/hex/DecisionsTab.tsx`, `KeepPrepared.tsx`, `frontend/app/studio/situation/PreparedResponses.tsx`, `SituationView.tsx`.
**Tests.** `decisions.unit.test.ts`, `signal-follow-up.unit.test.ts`, `prepared-responses.unit.test.ts`, `analyst-options.unit.test.ts` (d'une option testée à une décision), `routes/decisions.unit.test.ts`, `DecisionsTab.test.tsx`, `KeepPrepared.test.tsx`, `PreparedResponses.test.tsx`.

## A10. Recherche en ligne et calendrier d'événements

**But.** Dire ce qui se passait autour du réseau à une date donnée : un couvre-feu, une fermeture d'écoles, une canicule. L'analyste ne connaît que le jumeau ; ici il peut chercher en ligne, dans les seules sources que le projet autorise. Chaque trouvaille est un **candidat**, et un candidat n'est rien tant qu'une personne ne l'a pas accepté. C'est l'étape « Précédents » de la [boucle](decision-loop.md).

```mermaid
flowchart TD
    A["Demande de la personne :<br/>un lieu, une période, un sujet"] --> B["Échange à part : aucun outil qui lit le jumeau,<br/>un scénario ou un jeu de données"]
    B --> C["Recherche web de l'API Claude, appelée directement :<br/>domaines du projet seulement, 8 recherches au plus,<br/>prévues d'avance et lancées ensemble"]
    C --> D["Étape web_search : la requête et les pages rendues<br/>adresse et titre ; le contenu reste chiffré"]
    D --> E["Le modèle écrit ce que les pages disent,<br/>une phrase par événement : l'API y attache ses citations"]
    E --> F["Étape web_passage par citation :<br/>adresse, titre, passage de 150 caractères au plus"]
    F --> F2{"Au moins un passage relevé ?"}
    F2 -->|"non"| F3["La conversation continue telle quelle :<br/>le modèle doit encore écrire d'après les pages"]
    F3 --> E
    F2 -->|"oui"| G["Conversation neuve : la demande, les recherches faites,<br/>les passages relevés avec leur numéro d'étape.<br/>Les pages ne sont pas renvoyées, la recherche n'est plus offerte"]
    G --> H["give_events : pour chaque candidat un titre, des dates,<br/>un lieu, une porte, ses passages, une citation"]
    H --> I{"Chaque passage cité est-il<br/>une étape web_passage ?"}
    I -->|"non"| H
    I -->|"oui"| J{"Citation mot pour mot dans un passage, moins de 15 mots ?<br/>Dates énoncées par un passage ?<br/>Chiffres du titre dans les passages ?<br/>Page dans les sources autorisées ?"}
    J -->|"non, et moins de deux brouillons renvoyés"| K["Brouillon renvoyé au modèle,<br/>avec ce qui manque et les passages"]
    K --> H
    J -->|"non, au dernier brouillon"| L["Ce qui manque est retiré : date laissée vide,<br/>citation remplacée par le début du passage,<br/>chiffre du titre retiré, candidat hors sources écarté"]
    J -->|"oui"| M["Candidats à l'écran : niveau Published,<br/>puce WEB avec le lien, citation entre guillemets"]
    L --> M
    M --> N{"La personne"}
    N -->|"Reject"| O["Rien n'est envoyé au serveur :<br/>le candidat n'entre dans aucune table"]
    N -->|"Accept, dates corrigées au besoin"| P["Le navigateur envoie l'échange, le candidat et les dates"]
    P --> Q["Le serveur recopie de son journal le titre, le lieu,<br/>la porte, le lien, la citation et les passages"]
    Q --> R["Ligne de app.health_event :<br/>dates validées, dates proposées, qui, quand"]
    R --> S["Couloir Context de la frise :<br/>placé d'après la date du jour 0 du scénario"]
    R --> T["Outil list_events de l'analyste :<br/>événements, jours du run, source, citation"]
    T --> U["Réponse de l'onglet Ask : puce WEB avec le lien,<br/>niveau Published, jamais « mesuré »"]
```

**Règles.**
- **Rien du jumeau ne part dans une recherche.** L'échange n'a aucun outil de lecture et son contexte ne nomme ni le projet ni le scénario : le modèle n'a sous la main que la demande de la personne, la liste des sources et la date du jour. Une requête ne peut donc contenir qu'un lieu, une période et un sujet. Chaque requête est une étape, affichée et journalisée.
- **Sources.** La liste de domaines est réglable par projet (`app.project_web_source`). Sans réglage, la liste de départ s'applique : inspq.qc.ca, quebec.ca, msss.gouv.qc.ca, donneesquebec.ca, canada.ca, who.int. Un domaine couvre ses sous-domaines ; ASCII seulement, vingt entrées au plus. L'API restreint la recherche à cette liste (`allowed_domains`), et le serveur vérifie à son tour que la page d'un candidat y est.
- **Plafond.** Huit recherches par demande (`max_uses`). Elles sont appelées directement (`allowed_callers: ["direct"]`) et non depuis le bac à code de l'API : ainsi chaque recherche est une étape visible, et le plafond vaut pour tout l'échange, ce qu'il ne fait pas pour une recherche lancée depuis le bac à code.
- **Les recherches partent ensemble.** Les consignes demandent de prévoir les recherches avant la première et de les lancer dans la même étape. Une recherche lancée seule fait relire au modèle tout ce que les précédentes ont renvoyé. Une recherche de plus reste possible ensuite, pour ce que les premiers résultats n'ont pas rendu. C'est une consigne : rien ne force le modèle à la suivre.
- **Les pages ne sont lues qu'une fois.** Ce qu'une recherche renvoie est de loin le plus gros de ce que l'échange lit : environ 14 000 jetons par recherche, dix pages chacune. Or rien d'une page ne peut atteindre un candidat autrement que par un passage cité. Dès que des passages sont relevés, la livraison est donc demandée dans une conversation neuve qui ne contient que la demande, la liste des recherches faites et les passages. Avant, les pages repartaient avec la livraison, puis une troisième fois quand un brouillon était renvoyé : plus de la moitié des jetons d'une demande. Une fois ce passage de relais fait, l'outil de recherche n'est plus offert : le plafond tient pour tout l'échange parce que l'outil n'est plus là, et non parce que l'API compterait d'une conversation à l'autre. Ce qui a été lu reste entier dans les étapes et dans le journal. Ce qu'une recherche coûte est dans [analyst.md](analyst.md), « Ce que coûte une recherche ».
- **Le passage est l'unité de preuve.** L'API ne rend en clair que l'adresse et le titre des pages, et, sous chaque phrase que le modèle écrit d'après une page, le passage qui l'appuie (150 caractères au plus). C'est le seul texte d'une page web que le serveur détient. Une page seulement rendue par une recherche n'appuie rien.
- **Citation.** Moins de quinze mots, recopiés mot pour mot d'un passage que le candidat cite (aux espaces et aux guillemets typographiques près). Une citation introuvable est remplacée, au dernier brouillon, par les premiers mots du passage, et l'écran le dit.
- **Dates.** Une date tient quand un passage (ou le titre de sa page) énonce le jour et le mois, en français ou en anglais ; l'année doit y être écrite, ou être une année que les passages ou la demande nomment. « En janvier 2022 » n'énonce aucun jour. Une date introuvable est retirée et laissée vide : la personne lit la source et la saisit.
- **Portes.** Chaque candidat dit par quelle porte il touche un réseau de santé : demande, capacité, accès, soins. C'est le modèle qui la choisit ; la personne la voit avant d'accepter.
- **Niveau de preuve.** « Published », attribué par le programme. Un événement validé n'est jamais présenté comme mesuré par le jumeau ni comme le résultat d'un run.
- **Validation.** Accepter envoie l'identifiant de l'échange, celui du candidat et les dates validées, rien d'autre : le serveur recopie le reste de l'échange journalisé (`app.analyst_exchange`, sorte `events`, ou `investigation` quand le candidat vient d'une enquête, A13), comme pour une décision (A9). Un candidat que la recherche n'a pas livré ne s'accepte pas ; le même candidat ne s'accepte pas deux fois. Les dates proposées par l'analyste sont gardées à côté des dates validées.
- **Refus.** Il n'existe aucune route pour refuser : un candidat refusé n'entre dans aucune table d'événements, et ni `list_events` ni la frise ne le voient. Il reste, comme tout ce que l'analyste a écrit, dans le journal de l'échange où il a été proposé, qu'aucun outil ne relit.
- **Retrait.** Un événement accepté se retire du calendrier sur un clic confirmé, gardé au journal d'audit.
- **Sur la frise.** Le couloir « Context » place chaque événement d'après la date que le scénario donne à son jour 0 (réglage « reality »). Sans cette date, rien n'est dessiné et le couloir dit pourquoi. Les événements y sont en contour, pas en aplat : ce ne sont pas des tampons, le moteur ne les reçoit jamais.
- **Pour l'analyste.** `list_events` rend les événements validés, avec leurs jours sur l'axe du run quand le jour 0 a une date : c'est le programme qui compte les jours, pas le modèle. Le lien de chaque événement reste dans le relevé de l'étape, pour l'écran.

**Code.** `backend/src/services/analyst-events.ts` (`eventsClosing`, `handoff`, `EVENTS_PROMPT`), la boucle `converse` de `analyst.ts` (`Closing.handoff`, `usage.byRequest`), `analyst-web.ts` (`webSearchTool`, `WebReader`, `statedDates`, `dateStated`, `quotedFrom`), `web-sources.ts`, `health-events.ts` (`eventFromExchange`), outil `listEvents` dans `analyst-tools.ts`, route `POST /v1/ontology/:env/analyst/events` dans `backend/src/routes/analyst.ts`, `backend/src/routes/health-events.ts`, migration `062_health_event.sql` ; `frontend/app/studio/simulation/hex/EventFinderTab.tsx`, `ContextLane.tsx`, `context-lane.ts`, `WebChip` dans `analyst-parts.tsx`.
**Tests.** `analyst-events.unit.test.ts`, `analyst-web.unit.test.ts`, `web-sources.unit.test.ts`, `health-events.unit.test.ts`, `analyst-tools.unit.test.ts` (`list_events`), `routes/health-events.unit.test.ts`, `routes/analyst.unit.test.ts` ; `EventFinderTab.test.tsx`, `ContextLane.test.tsx`, `context-lane.test.ts`, `AnalystPanel.test.tsx`, `HexTwinView.test.tsx`.

## A11. Retest d'une réponse préparée

**But.** Dire ce qu'une réponse préparée donnerait sur le réseau tel qu'il est maintenant, sans que personne le demande. Le test gardé à froid dit ce qu'elle donnait le jour où on l'a gardée. Quand un signal s'ouvre, le serveur repasse donc dans le moteur chaque réponse préparée pour son type, pendant que la personne lit la fiche. Aucun modèle de langage n'intervient.

```mermaid
flowchart TD
    A["Un signal vient d'être créé :<br/>par le pont des alertes (D5), ou à la main"] --> B{"Une demande pour ce type de signal<br/>attend-elle déjà son tour dans ce projet ?"}
    B -->|"oui"| B1["Rien de plus : le lot en attente<br/>testera les mêmes réponses"]
    B -->|"non"| C["File du projet : un lot à la fois"]
    C --> D["Réponses préparées pour ce type"]
    D --> E{"Déjà en file ou en cours,<br/>ou testée depuis moins d'une minute ?"}
    E -->|"oui"| E1["Laissée telle quelle"]
    E -->|"non"| F["Ligne de app.prepared_response_test : queued"]
    F --> G{"Le scénario du test existe encore,<br/>dans ce projet ?"}
    G -->|"non"| G1["abandoned, avec la raison"]
    G -->|"oui"| H["Lecture : le jumeau tel qu'il est,<br/>le jumeau à travers le scénario,<br/>les choix du scénario aujourd'hui"]
    H --> I["Empreinte de l'état (stateMark)"]
    I --> J{"Même empreinte que le dernier<br/>retest terminé de cette réponse ?"}
    J -->|"oui"| J1["unchanged : aucun run,<br/>la ligne nomme ce retest"]
    J -->|"non"| K["running"]
    K --> L{"Les choix que la réponse remplace ou retire<br/>sont-ils encore dans le scénario ?"}
    L -->|"non"| L1["abandoned, avec la raison,<br/>avant tout appel au moteur"]
    L -->|"oui"| M["Passe du scénario tel quel :<br/>une fois pour tout le lot"]
    M --> N["Passe du scénario avec la réponse"]
    N --> O{"Le moteur a-t-il répondu<br/>dans le délai ?"}
    O -->|"oui"| P["done : les deux runs,<br/>et de quoi la durée était faite"]
    O -->|"délai dépassé"| Q["abandoned, avec la raison ;<br/>les suivantes du lot ne sont pas essayées"]
    O -->|"moteur injoignable"| R["failed, avec la raison ;<br/>les suivantes du lot ne sont pas essayées"]
    P --> S["Fiche de situation (D9) : les chiffres du retest<br/>prennent la place de ceux du test gardé"]
    J1 --> S
    G1 --> T["Fiche : la raison est écrite ;<br/>les chiffres restent ceux du dernier test connu"]
    L1 --> T
    Q --> T
    R --> T
```

**Règles.**
- **Le déclencheur est l'ouverture d'un signal**, par le pont des alertes ou à la main. La demande part après la création du signal et personne ne l'attend : lever un signal, lire sa fiche et engager une réponse ne dépendent pas du moteur. Un moteur injoignable laisse la fiche entière et « Engage » utilisable.
- **Aucun modèle de langage.** Un retest est fait de passes du moteur et de rien d'autre.
- **Le scénario tel qu'il est maintenant.** Le retest tourne sur les choix que le scénario contient aujourd'hui et sur le jumeau lu à l'instant, avec l'horizon et l'activité du test d'origine. Les choix que la réponse remplace ou retire se retrouvent par leur contenu, pas par la ligne qui les portait : un choix supprimé puis réécrit est le même choix. S'il n'est plus dans le scénario, le retest est abandonné et le dit, plutôt que de tourner sur autre chose.
- **Les mêmes chiffres que Run.** Les passes sont celles d'une option testée (`ScenarioRunner.full`, A4). Un test rejoue l'enregistrement de parité et retrouve les chiffres de la page.
- **Un run à la fois par projet.** Les lots d'un projet se suivent. Des signaux d'un même type qui s'ouvrent ensemble ne demandent qu'un lot.
- **Pas de run quand rien n'a changé.** L'empreinte de l'état (`stateMark`) couvre ce que le moteur reçoit : les sites et ce qu'ils portent, les territoires, les routes, le modèle déclaré, les choix du scénario, l'horizon et l'activité. L'heure de la lecture n'en fait pas partie. Avec la même empreinte que le dernier retest terminé, la ligne est `unchanged`, nomme ce retest, et le moteur n'est pas sollicité.
- **Une réponse testée depuis moins d'une minute est laissée telle quelle** (`MIN_GAP_MS`), comme une réponse déjà en file ou en cours.
- **Le scénario tel quel ne passe qu'une fois par lot.** Trois réponses font quatre passes, pas six.
- **Un délai.** Passé trois minutes (`RETEST_TIMEOUT_MS`), le retest est abandonné et le dit. Quand le moteur ne répond pas, les réponses suivantes du lot ne sont pas essayées : chacune n'attendrait que le même silence.
- **Jamais un run inachevé comme résultat.** En file, en cours, abandonné ou raté : la fiche dit où il en est et pourquoi, et ses chiffres restent ceux du dernier test connu. La file vit dans la mémoire du serveur : au démarrage, une ligne restée en file ou en cours est close comme abandonnée.
- **« L'état du moment » a une durée.** Un retest est dit « on the current state » pendant quinze minutes (`CURRENT_FOR_MS`) après son run, ou après la dernière fois où l'état a été retrouvé identique. Ensuite la fiche écrit de quand il date (« Tested on the network as it was 3 h ago ») et le signale avant le clic.
- **La fiche énonce les conditions du run.** Sous les chiffres d'un retest, elle écrit que l'état de départ est le jumeau lu au moment du test, donc mesuré, et que la réponse, les événements et les choix du scénario sont des hypothèses. Un run reste le résultat d'un modèle sous ces conditions, pas une prévision.
- **La décision garde ce que la fiche montrait** : les chiffres du test gardé comme attendu, et ceux du retest à côté, avec leur date (A9).
- **Durée.** Sur le jumeau de Montréal, la première réponse d'un lot est retestée en une minute : deux secondes pour lire le jumeau, puis deux passes du moteur de vingt-neuf secondes chacune, le scénario tel quel puis le scénario avec la réponse ; la propagation compte pour moins d'une seconde. Chaque réponse suivante du lot ajoute une passe. Chaque retest garde de quoi sa durée était faite (`timing`) : c'est une mesure, pas un résultat.
- **Ce que le retest ne fait pas.** Il part à l'ouverture d'un signal, pas tant que la fiche reste ouverte : la fiche d'un signal ouvert depuis des heures montre un retest d'il y a des heures, et le dit ([issue 26](https://github.com/V1ktor7/obscyro/issues/26)). Et il ne retient que les chiffres des deux runs : les sites et les arrivées jour par jour d'une décision restent ceux du test gardé.
- Des unités et des valeurs agrégées, jamais une personne.

**Code.** `backend/src/services/response-retest.ts` (`stateMark`, `retiredNow`, `retestOne`, `Retests`, `sqlStore`, `liveTest`, `expectedOnEngage`, `startRetests`, `requestRetests`), `alert-bridge.ts` et `backend/src/routes/signals.ts` (la demande), `backend/src/index.ts` (le démarrage), `prepared-responses.ts` (`onCard`), `backend/src/routes/situation.ts`, migration `066_prepared_response_test.sql` ; `frontend/app/studio/situation/PreparedResponses.tsx`, `SituationView.tsx`, `prepared-api.ts`.
**Tests.** `response-retest.unit.test.ts`, `alert-bridge.unit.test.ts` ; `PreparedResponses.test.tsx`, `SituationView.test.tsx`, `DecisionsTab.test.tsx`.

## A12. Prix, registre des coûts et délai d'une option

**But.** Mettre à côté de chaque option ce qu'elle coûte et le jour où elle peut être prête, pour qu'une personne compare trois choses : ce que ça change, en combien de temps, à quel prix. Aucun prix n'est écrit dans le code. Un prix est un objet du jumeau, déclaré par l'établissement ; le registre en fait des lignes qu'on peut refaire à la main. Ce n'est pas une trésorerie : ni budget, ni financement, ni encaisse.

**La liste de prix, et le registre d'une option.**

```mermaid
flowchart TD
    A["Export du jumeau, lu à travers le scénario (B1) :<br/>types, objets, sites"] --> B{"Un type lie-t-il une propriété<br/>à la mécanique prices_activity ?"}
    B -->|"non"| B1["Aucune liste de prix :<br/>rien ne change, aucun coût n'est ajouté"]
    B -->|"oui"| C["Chaque instance de ce type est une ligne de prix :<br/>activité, mode, délai, montants, formule, source"]
    C --> D{"La ligne se lit-elle ?<br/>montants en cents entiers, jamais négatifs,<br/>bas, prix et haut dans l'ordre, délai entier,<br/>un montant ou une formule"}
    D -->|"non"| D1["Mise de côté, avec la raison.<br/>Ni arrondie, ni ignorée en silence"]
    D -->|"oui"| E{"Deux lignes pour la même activité,<br/>le même mode et le même lieu ?"}
    E -->|"oui"| D1
    E -->|"non"| F["Catalogue"]
    G["Chaque capacité de l'option :<br/>site, activité, unités, premier jour,<br/>jours ouverts, mode"] --> H{"Ouvre-t-elle des unités ?"}
    H -->|"non : elle en ferme"| U["Sans prix, avec la raison"]
    H -->|"oui"| I{"Le site a-t-il ses propres lignes<br/>pour cette activité ?"}
    F --> I
    I -->|"oui"| J["Elles seules comptent pour ce site"]
    I -->|"non"| K["Les lignes qui valent pour tout le réseau"]
    J --> L{"Une ligne pour ce mode ?<br/>Un seul mode sans en nommer : c'est lui"}
    K --> L
    L -->|"aucune ligne pour l'activité,<br/>mode absent, ou mode à nommer"| U
    L -->|"oui"| M{"La ligne a-t-elle une formule ?"}
    M -->|"oui"| N["Formule évaluée (A3) avec les nombres de la ligne,<br/>puis units et days de l'opération.<br/>Résultat en cents, arrondi une fois"]
    N -->|"nom inconnu, résultat négatif<br/>ou qui n'est pas un nombre fini"| U
    N -->|"sinon"| O["Une ligne : la formule,<br/>les valeurs mises à la place des noms, le montant"]
    M -->|"non"| P["Ouverture : unités × prix d'ouverture.<br/>Maintien : unités × jours ouverts × prix par jour.<br/>Chacune au bas, au probable et au haut"]
    O --> Q["Registre : les lignes, le total qui est leur somme,<br/>le total bas et le total haut, le total par catégorie,<br/>la marque démo, ce qui est sans prix,<br/>et la disponibilité de chaque changement"]
    P --> Q
    U --> Q
```

**Le délai d'un mode**, contrôlé avant tout run.

```mermaid
flowchart TD
    A["test_option : une capacité,<br/>avec ou sans mode"] --> B{"Ferme-t-elle des unités ?"}
    B -->|"oui, et un mode est donné"| R1["Refus : un mode sert à ouvrir des unités"]
    B -->|"oui, sans mode"| N0["Pas de mode, pas de prix"]
    B -->|"non"| C{"La liste a-t-elle un prix<br/>pour cette activité à ce site ?"}
    C -->|"non, et un mode est donné"| R2["Refus : il n'y a rien à choisir.<br/>list_prices dit ce qui a un prix"]
    C -->|"non, sans mode"| N0
    C -->|"oui"| D{"Un mode est-il nommé ?"}
    D -->|"oui, et la liste ne l'a pas"| R3["Refus, avec les modes de la liste<br/>et le délai de chacun"]
    D -->|"non, et la liste en a plusieurs"| R4["Refus : dire lequel.<br/>Choisir le moins cher ou le plus rapide<br/>serait décider de ce qu'on compare"]
    D -->|"oui, et il existe"| E["Mode retenu"]
    D -->|"non, et la liste n'en a qu'un"| E
    E --> F{"Le jour demandé vient-il<br/>avant la fin du délai du mode ?<br/>La décision est prise au jour 0 du run"}
    F -->|"oui"| R5["Refus : le premier jour possible,<br/>et les modes assez rapides s'il y en a"]
    F -->|"non"| G["Le run ouvre les unités au jour demandé"]
    G --> H["Registre : les lignes de ce mode.<br/>Disponibilité : le mode, son délai,<br/>le premier jour où les unités sont ouvertes"]
```

**La marque des options qu'aucune autre ne bat.**

```mermaid
flowchart TD
    A["Options testées, chacune avec son coût"] --> B{"Coût entier ?<br/>Tout ce que l'option change a un prix"}
    B -->|"non"| C["Pas pesée : ni dominée, ni dominante, ni marquée"]
    B -->|"oui"| D["Pesée sur deux comptes : l'attente évitée<br/>contre le scénario tel quel, et le coût probable"]
    D --> E{"Une autre option pesée coûte-t-elle autant ou moins<br/>pour autant ou plus d'attente évitée,<br/>et strictement mieux sur l'un des deux ?"}
    E -->|"oui"| F["Dominated, avec le nom de l'autre"]
    E -->|"non"| G{"Au moins deux options pesées,<br/>et une liste de prix à l'écran ?"}
    G -->|"oui"| H["Not beaten.<br/>Plusieurs options peuvent porter la marque"]
    G -->|"non"| I["Aucune marque"]
```

**Règles.**
- **L'argent est une donnée du jumeau, pas du code.** Une liste de prix est un type d'objet que l'établissement nomme comme il veut, dont les propriétés sont liées à onze mécaniques (`PRICE_MECHANICS`) : ce que la ligne tarife (`prices_activity`), le prix d'une unité ouverte un jour et celui de son ouverture, chacun avec un bas et un haut, une formule (`price_formula`), le mode (`price_mode`), son délai en jours (`price_lead_days`) et la source (`price_source`). Chaque instance est une ligne. Aucun montant n'est écrit dans l'API ni dans le moteur, et aucun type n'est reconnu à son nom. Un jumeau qui ne déclare aucun prix n'a aucun prix.
- **Un prix vise une sorte de ressource, pas chaque unité.** La ligne nomme une activité, c'est-à-dire le nom du type dont les unités sont la capacité : soixante lits qu'on ajoute n'existent pas encore et ont quand même un prix, et corriger un prix ne touche qu'une ligne. Le nom se compare sans majuscules, sans accents, et sans distinguer une espace d'un soulignement : « Soins intensifs » et `soins_intensifs` sont la même activité.
- **Le prix d'un site passe avant.** Une ligne rattachée à une unité, par un lien de placement, vaut pour ce site (`priced_at`, B1). Un site qui a ses propres lignes pour une activité n'est tarifé que par elles ; les autres sites le sont par les lignes sans rattachement, qui valent pour tout le réseau.
- **Des cents entiers, de la ligne au total.** Un montant se déclare en cents entiers : 125050 pour 1 250,50 $. Un montant qui n'en est pas un est refusé plutôt qu'arrondi, parce qu'arrondir un prix, c'est le changer. Chaque ligne du registre est en cents entiers, et un total est la somme de ses lignes : aucune somme n'est un nombre à virgule. Le résultat d'une formule est arrondi une fois, au cent.
- **Une fourchette se lit en trois passes.** Un montant peut porter un bas et un haut. Le registre donne alors trois totaux : bas, probable, haut. Rien n'est tiré au hasard. Ce que l'écran compare entre deux options est le coût probable ; la fourchette est écrite à côté.
- **Un mode est un prix et un délai.** Normal en quatorze jours, accéléré en trois à un autre prix : c'est ce qui fait exister « plus vite coûte plus cher ». La décision est prise au jour 0 du run ; une capacité ne peut donc pas être ouverte avant le délai de son mode, et `test_option` refuse le jour qui le demande, en disant le premier jour possible. Le moteur, lui, ne retarde rien : il ouvre les unités au jour demandé, une fois ce jour admis. Une ligne sans mode s'appelle `standard` ; une ligne sans délai en déclare zéro, et l'écran écrit qu'aucun délai n'est déclaré, pas que la chose est immédiate.
- **Une fonction de coût est une formule, pas du code.** Elle s'écrit dans la langue de la calculatrice (A3) et peut nommer deux sortes de valeurs : les nombres de sa propre ligne de prix, par le nom de la propriété en minuscules, et les quantités de l'opération. Pour une capacité ouverte, ces quantités sont `units` et `days`, et elles passent avant un nombre de la ligne qui porterait le même nom. La ligne du registre garde la formule, les valeurs mises à la place des noms et le résultat : « pourquoi ça coûte tant » a une réponse qu'on peut refaire.
- **Sans prix n'est pas gratuit.** Une activité que la liste ne contient pas, des unités fermées, un mode qu'il fallait nommer, une formule qui nomme une valeur absente ou dont le résultat n'est pas un prix : aucune ligne, et la raison est écrite parmi ce qui est sans prix. Jamais un zéro. Le coût de l'option n'est alors pas dit entier (A8).
- **Un prix de démo se voit, sur lui et sur ce qui en découle.** Une ligne sans source est un prix de démo : elle le porte, la ligne du registre aussi, et tout total qui la contient. Parmi ce sur quoi l'option repose, un prix qui nomme sa source est **publié** ; un prix de démo est une **hypothèse** (`priceBasis`).
- **Ce que le coût couvre.** Le coût des choix, et seulement lui : ouvrir des unités, puis les garder ouvertes pendant les jours du run. Pas ce que le réseau coûte à faire tourner, pas le personnel ni les stocks, que le jumeau ne contient pas, et pas ce qu'une fermeture ferait économiser. L'écran le dit.
- **La santé et l'argent restent séparés.** Rien ne convertit une attente en dollars, et aucun score ne mélange les deux. « Dominated » et « Not beaten » ne demandent aucun taux de change : ils disent seulement qu'une option fait au moins aussi bien qu'une autre sur les deux comptes à la fois, ou qu'aucune ne le fait contre elle. Plusieurs options peuvent être « Not beaten » ; choisir entre elles revient à la personne.
- **Sans liste de prix, rien ne change.** Les mêmes options, les mêmes chiffres, les mêmes cartes ; « Not beaten » n'apparaît qu'avec une liste de prix à l'écran.
- **Un scénario peut changer un prix.** Le catalogue se lit dans l'export du jumeau vu à travers le scénario, comme tout le reste : un scénario qui modifie une ligne de prix par `set_property` (B5) change le catalogue de ce scénario, sans rien construire de plus.
- **Où les prix se voient et se corrigent.** Une ligne de prix est une instance : elle se crée et se corrige dans la vue « Instances » de l'ontologie, ou arrive par un pipeline comme le reste du jumeau. La vue « Functions » montre la liste entière, les formules avec ce que chacune peut nommer, et les lignes mises de côté avec leur raison. Le panneau d'un type montre les lignes qui tarifent ses unités. L'analyste lit la même liste par `list_prices`.
- **Ce qui manque.** Seule la capacité qu'une option ouvre est tarifée. Un transfert de patients n'a pas de prix : sa formule (un forfait, tant par kilomètre) aura de quoi s'appliquer le jour où le registre tarifera un transfert, avec ses propres quantités. Une mesure n'a pas de prix. Les coûts des réponses enregistrées restent les montants de leurs règles, hors de la liste (B4). Les deux sont l'objet de l'[issue 39](https://github.com/V1ktor7/obscyro/issues/39).

**Code.** `backend/src/services/price-catalogue.ts` (`catalogueOf`, `modesFor`, `priceFor`, `priceListOf`, `fold`, `OPERATION_NAMES`), `cost-ledger.ts` (`ledgerOf`, `linesOf`, `formatCents`), `analyst-options.ts` (`settleMode`, `withPriceList`, `priceBasis`, `priceLines`), `analyst-tools.ts` (`list_prices`), `analyst-calc.ts` (`evaluate`), `property-schema.ts` (`PRICE_MECHANICS`), `twin-export.ts` (`priced_at`), `decisions.ts`, route `GET /v1/ontology/:env/twin/prices` dans `backend/src/routes/twin.ts` ; `simulation-service/app/events/mechanics.py` (`PRICE_MECHANICS`) ; `frontend/app/studio/simulation/hex/option-cards.tsx` (`CostLine`, `DelayLine`, `DemoPrice`, `weighOptions`), `OptionsTab.tsx`, `DecisionsTab.tsx`, `frontend/app/studio/manager/PriceList.tsx`, `price-list.ts`, `frontend/lib/money.ts`, `frontend/lib/property-schema.ts`.
**Tests.** `cost-ledger.unit.test.ts` (le calcul à la main, la formule, la valeur absente, le prix d'un site, la fourchette), `analyst-options.unit.test.ts` (le mode et son délai, sans liste de prix rien ne change, le montant inventé retiré, la décision garde le coût), `twin-figures.unit.test.ts`, `tests/test_events_mechanics.py` ; `option-cards.test.tsx`, `OptionsTab.test.tsx`, `DecisionsTab.test.tsx`, `manager/PriceList.test.tsx`, `PropertyRowsEditor.test.tsx`.

## A13. Enquête sur une série

**But.** Quand la série d'une mesure bouge à une unité, dire ce qui se passait autour, et poser chaque événement trouvé à côté de ce que le jumeau a mesuré. Deux choses travaillent, et restent séparées : le programme lit la série, ses épisodes, le calendrier et les unités voisines, puis compare ; le modèle cherche des événements dans les sources permises, comme en A10, à partir de la seule phrase de la personne. C'est un premier morceau de l'étape « Effets mesurés » de la [boucle](decision-loop.md) : il dit ce qui coïncide, pas ce qui cause.

**La démarche, étape par étape.**

```mermaid
flowchart TD
    A["La personne, sur la carte du réseau : une unité choisie,<br/>la mesure que la carte colore, un laps de temps, une phrase"] --> B["p1 twin_series : les relevés gardés sur le laps de temps (D11),<br/>en escalier, et le seuil : la règle d'alerte la moins sévère<br/>qui couvre cette mesure à cette unité"]
    B --> C{"Au moins une valeur<br/>sur le laps de temps ?"}
    C -->|"non"| C1["Fin. Aucune recherche n'est faite,<br/>et l'écran dit où commence l'historique"]
    C -->|"oui"| D["Épisodes : du premier relevé au-delà du seuil<br/>au premier relevé revenu en deçà, ou sans valeur.<br/>Deux passages à moins de 24 h n'en font qu'un"]
    D --> E["p2 calendar_events : les événements validés<br/>du calendrier sur ces jours (A10)"]
    E --> F{"Un seuil, et au moins un épisode ?"}
    F -->|"non"| F1["p3 nearest_units : rien n'est lu,<br/>et l'étape dit pourquoi"]
    F -->|"oui"| F2["p3 nearest_units : les 3 unités les plus proches<br/>qui rapportent la même mesure,<br/>leur série et leurs épisodes au même seuil"]
    F1 --> G["p4 search_brief : ce qui part vers le web<br/>(la phrase, les sources, 8 recherches au plus)<br/>et ce qui reste ici"]
    F2 --> G
    G --> H["La recherche d'événements de A10, inchangée :<br/>le modèle ne reçoit que la phrase.<br/>Étapes s1, s2, … : recherches et passages"]
    H --> I{"Des candidats livrés ?"}
    I -->|"non"| I1["Fin. Ce qui a été lu reste dans les étapes,<br/>aucune comparaison"]
    I -->|"oui"| J["p5 events_beside_series : chaque candidat,<br/>et chaque événement du calendrier,<br/>posé à côté de la série"]
    J --> K["p6 search_check : ce que le contrôle<br/>de la recherche a retiré"]
    K --> L["Dernière ligne du flux : les candidats,<br/>et le bloc investigation à côté"]
    L --> M["Journal : tout l'échange, étapes comprises,<br/>sous la sorte investigation"]
    L --> N["Page Network : onglet Investigate du panneau Analyst,<br/>et la frise, qui dessine la série,<br/>les épisodes et les événements"]
    N --> O{"La personne"}
    O -->|"Accept"| P["Le candidat entre au calendrier comme en A10 :<br/>le serveur le recopie du journal"]
    O -->|"Reject"| Q["Rien n'est envoyé ni enregistré"]
```

**Un événement à côté de la série.**

```mermaid
flowchart TD
    A["Un événement : son premier jour, ou aucun"] --> B{"A-t-il une date ?"}
    B -->|"non"| B1["Non placé. Doute : no_date"]
    B -->|"oui"| C{"Son premier jour est-il<br/>dans le laps de temps ?"}
    C -->|"non"| C1["Non placé. Doute : outside_span,<br/>avant ou après"]
    C -->|"oui"| D["Deux moyennes de la série :<br/>les 3 jours avant son premier jour,<br/>les 3 jours à partir de ce jour.<br/>Chacune dit sur combien de jours elle repose"]
    D --> E{"Un épisode commence-t-il de 0 à 7 jours après lui,<br/>ou l'événement commence-t-il pendant un épisode ?"}
    E -->|"aucun"| F["Ne va avec aucun épisode"]
    E -->|"un ou plusieurs"| G["Le plus proche en jours.<br/>À égalité, celui que l'événement précède"]
    G --> H{"L'épisode avait-il déjà commencé ?"}
    H -->|"oui"| H1["Doute : starts_after,<br/>avec le nombre de jours"]
    H -->|"non"| H2["Écart en jours : l'événement commence avant,<br/>ou le même jour"]
    F --> I{"Un côté sans aucun jour<br/>qui ait une valeur ?"}
    H1 --> I
    H2 --> I
    I -->|"oui"| I1["Doute : nothing_before ou nothing_after.<br/>Aucun écart n'est calculé"]
    I -->|"non"| I2["Écart : la moyenne d'après moins celle d'avant"]
    I1 --> J{"D'autres événements vont-ils<br/>avec le même épisode ?"}
    I2 --> J
    J -->|"oui"| J1["Doute : shared, avec leurs références"]
    J -->|"non"| K["Comparaison rendue"]
    J1 --> K
```

**Règles.**
- **Rien de ce que le programme lit n'atteint le modèle.** La recherche est celle de A10 : un échange sans outil de lecture, qui ne reçoit que la phrase, la liste des sources et la date du jour. La série, le seuil, le calendrier et les voisins ne sont mis dans aucun message. Un test le tient : aucun chiffre de la série, aucun nom d'unité n'apparaît dans ce qui est envoyé au modèle.
- **La phrase est celle de la personne.** L'écran en propose une, qui nomme l'unité et les deux dates du laps de temps, et rien de ce que le jumeau y a mesuré. La personne la lit, la change si elle veut, et l'envoie : c'est la seule chose qui part dans une recherche. L'étape `search_brief` l'écrit avant que la recherche parte.
- **Un épisode se compte contre un seuil qui existe.** Le seuil est celui d'une règle d'alerte du projet : la moins sévère de celles qui couvrent la mesure à cette unité, parce que c'est là qu'une alerte commence. Sans règle, il n'y a aucun épisode, et le résultat le dit : chaque événement n'est alors posé qu'à côté des moyennes des jours qui l'entourent. Aucun seuil n'est inventé, et « l'habituel » d'une unité n'est pas calculé.
- **La série est un escalier**, comme sur la fiche d'une unité (D11) : un relevé est placé à l'heure de sa source, ou à l'heure où il a été noté quand la source ne le dit pas, et tient jusqu'au suivant. Le relevé en vigueur à l'ouverture du laps de temps en est le premier point.
- **Une valeur par jour.** La valeur d'un jour est la moyenne des relevés datés de ce jour. Un jour sans relevé garde la valeur en vigueur quand il a commencé. Rien n'est comblé avant le premier relevé, et un jour où la mesure n'avait pas de valeur n'en a pas : un trou n'est pas un zéro.
- **« Va avec » a un sens précis.** Un événement va avec un épisode quand il commence au plus 7 jours avant lui, ou pendant lui. Au-delà de 7 jours, rien n'est dit. Un événement qui commence après le début de l'épisode ne peut pas l'avoir déclenché : c'est écrit sur lui, comme un doute.
- **Les doutes sont comptés par le programme.** Pas de date ; hors du laps de temps ; aucun relevé avant, ou après ; l'épisode avait déjà commencé ; d'autres événements vont avec le même épisode. Le modèle n'en écrit aucun.
- **Les voisins disent si l'épisode est propre à l'unité.** Les trois unités les plus proches qui rapportent la même mesure sont lues au même seuil ; un épisode nomme celles qui en avaient un sur les mêmes jours. Les unités sont placées comme la carte du réseau les place : un site qui compte une seule unité est la place de cette unité. Une unité sans coordonnées n'a pas de voisins, et le résultat le dit.
- **Ce n'est pas une cause.** Un événement est publié par une source, un épisode est mesuré par le jumeau, et leur rapprochement est une supposition. La première limite du résultat le dit dans tous les cas, l'écran écrit « goes with » et jamais « caused », et les trois niveaux restent séparés sur chaque événement : Published, Measured, et les raisons de douter.
- **Sans série, pas de recherche.** Si le laps de temps ne contient aucune valeur, l'enquête s'arrête après la première étape : rien n'est cherché ni payé, et le message dit quel jour l'historique commence.
- **Chaque étape est écrite.** Celles du programme sont numérotées `p1`, `p2`, … ; celles de la recherche gardent `s1`, `s2`, …, que les candidats citent. Elles arrivent dans le flux une à une, dans l'ordre où le travail est fait, et l'écran les montre pendant qu'elles arrivent. Une lecture qui échoue (le calendrier, les voisins) est une étape manquée et une limite écrite, pas une enquête arrêtée.
- **La trace se relit.** L'échange entier est gardé au journal sous la sorte `investigation` : la phrase, les étapes, la série lue (dans le relevé de l'étape `twin_series`), les candidats et la comparaison. `GET /analyst/investigations` liste les enquêtes d'un projet ou d'une unité, `GET /analyst/investigations/:id` en rend une telle qu'elle a été livrée. Rien n'est recalculé à la relecture.
- **Un candidat s'accepte comme en A10.** Le serveur le recopie du journal de l'enquête ; un candidat refusé n'est enregistré nulle part.
- **Sur la frise.** La frise de la page Network dessine la série de l'unité choisie sur sa propre fenêtre, la même que celle de l'enquête (24 h, 72 h, 7 jours, 30 jours). Quand une enquête de cette unité et de cette mesure est à l'écran, ses épisodes sont des bandes sous la série et ses événements des repères au jour où leur source les date : en pointillé pour un candidat, pleins pour un événement du calendrier. Un épisode dessiné est un épisode que l'enquête a compté, jamais un épisode deviné sur le trait. Le seuil n'est tracé que s'il est proche de ce qui a été lu, et l'écran le dit quand il ne l'est pas.
- **Bornes.** Un laps de temps de 366 jours au plus, 2 000 relevés par série (au-delà, les plus anciens sont laissés de côté et le résultat le dit). Les jours se comptent sur l'horloge que la page envoie, celle du navigateur ; UTC quand aucune n'est envoyée.
- **Une série rattrapée est dite.** Quand la série contient des relevés rattrapés depuis des copies gardées (D12), l'étape qui la lit en donne le nombre (`caughtUp`) et une limite du résultat l'écrit : ils sont ce que la mesure d'aujourd'hui aurait lu dans la copie, pas ce que le jumeau affichait.
- **Ce qui manque.** Un seul facteur à la fois : aucun modèle ne sépare la part de deux événements qui vont avec le même épisode. Aucune réplication : un événement vu avant un épisode a été vu une fois (les briques qui répliquent un décalage sur plusieurs vagues sont en C3, et ne sont pas reliées). Le lieu d'un événement est un texte, il n'est relié à aucun territoire : l'enquête ne sait pas si l'événement concerne l'unité. L'historique commence le jour où l'enregistreur a démarré (D11).
- Une enquête lit une unité et des valeurs agrégées, jamais une personne.

**Code.** `backend/src/services/investigation.ts` (`investigate`, `seriesOf`, `dailyOf`, `lineFor`, `episodesOf`, `nearestTo`, `shareEpisodes`, `compareEvents`), `investigation-journal.ts` (`listInvestigations`, `readInvestigation`), `twin-history.ts` (`readReadingsBetween`), la recherche de A10 (`eventsClosing`, `converse`), `health-events.ts` (`eventFromExchange`), routes `POST /v1/ontology/:env/analyst/investigate`, `GET /v1/ontology/:env/analyst/investigations` et `/:id` dans `backend/src/routes/analyst.ts`, migration `069_analyst_investigation.sql` ; `frontend/app/studio/command/InvestigateTab.tsx`, `NetworkAnalyst.tsx`, `investigation.ts` (`stagesOf`, `verdictOf`, `doubtText`, `measuredLines`, `proposedRequest`), `NetworkTimeline.tsx`, `series-lane.ts` (`seriesLane`), `frontend/app/studio/analyst-api.ts` (`investigate`, `stepLabel`).
**Tests.** `investigation.unit.test.ts` (la série, les jours, les épisodes, les voisins, la comparaison, l'enquête de bout en bout avec un modèle simulé, rien de la série envoyé au modèle, pas de recherche sans série), `health-events.unit.test.ts` (un candidat d'enquête s'accepte) ; `command/investigation.test.ts`, `InvestigateTab.test.tsx`, `series-lane.test.ts`, `NetworkTimeline.test.tsx`, `analyst-api.test.ts`.

## A14. Types d'action

**But.** Régler depuis le Studio ce qui peut être fait dans un projet, et ce que l'analyste peut en proposer. Ce qu'une option pouvait contenir était une liste fixe dans le code : de la capacité, une mesure, un transfert, une réponse enregistrée. Un projet déclare maintenant ses **types d'action** : ce que chacun change, dans quelles bornes, en combien d'heures il est prêt, quelle fonction donne sa taille, dans quelle mesure d'un site cette taille est comptée, et qui peut l'approuver. L'analyste lit la liste et ne propose que ce qu'elle contient ; chaque proposition passe toujours par le moteur (A8), et c'est toujours une personne qui l'applique. Deux genres de type sont listés sans être simulés : ce qu'un établissement peut faire et qu'un run ne sait pas appliquer.

```mermaid
flowchart TD
    A["Vue Action types du Studio : un nom, ce que le type change,<br/>ses bornes, son délai en heures, la fonction qui donne sa taille,<br/>la mesure d'un site où elle est comptée, qui approuve, actif ou non"] --> B{"Le brouillon se lit-il ?<br/>aucun champ inconnu, bornes dans l'ordre,<br/>pas plus de patients par jour qu'une route n'en porte dans un run,<br/>la fonction existe et rend une taille"}
    B -->|"non"| B1["Refusé, avec ce qu'il faut corriger"]
    B -->|"oui"| C["Ligne de app.action_type, sous sa clé :<br/>le délai en heures, et le même délai en jours entiers,<br/>arrondi vers le haut, tel qu'un run le compte"]
    C --> D["Liste du projet : les quatre types intégrés,<br/>chacun tel que le projet l'a changé, puis les siens"]
    D --> E{"Le projet a-t-il déclaré<br/>quelque chose ?"}
    D --> N["Page Network : les types actifs qui valent à un site,<br/>rangés par délai face au pic d'une prévision (D10),<br/>et comptés sur cette prévision quand ils disent<br/>dans quelle mesure leur taille est comptée (A16)"]
    E -->|"non"| E1["Rien de nouveau n'est dit à l'analyste :<br/>mêmes consignes, mêmes outils"]
    E -->|"oui"| E2["Consignes ajoutées, et outil list_actions :<br/>les types actifs avec leurs bornes, leur délai en heures,<br/>l'outil qui donne leur taille, ceux que le jumeau<br/>ne permet pas de tester, et ceux qu'aucun run n'applique"]
    E1 --> F["test_option : pour chaque changement<br/>qui pose quelque chose"]
    E2 --> F
    F --> G{"Le changement nomme-t-il<br/>son type d'action ?"}
    G -->|"oui"| G1{"Le type existe, est actif,<br/>est d'un genre qu'un run applique,<br/>et change ce genre de chose ?"}
    G -->|"non"| G2{"Combien de types actifs<br/>pour ce genre de changement ?"}
    G1 -->|"non"| R["Refus motivé, que le modèle lit.<br/>Rien ne tourne, et le test ne compte pas"]
    G2 -->|"aucun, ou plusieurs"| R
    G1 -->|"oui"| H{"Dans les bornes du type ?<br/>unités, sites, activité, mode ; couches, facteur, jours, territoires ;<br/>patients par jour et les deux bouts ; réponse permise ;<br/>le premier jour du run que son délai permet"}
    G2 -->|"un seul"| H
    H -->|"non"| R
    H -->|"oui"| S{"Le type est-il dimensionné<br/>par une fonction ?"}
    S -->|"non"| I["Le tampon est écrit comme avant,<br/>et le run le teste (A8)"]
    S -->|"oui"| S1{"La fonction a-t-elle été appelée dans cet échange,<br/>et le changement demande-t-il<br/>au plus ce qu'elle a rendu ?"}
    S1 -->|"non"| R
    S1 -->|"oui"| I
    I --> J{"Le type a-t-il été déclaré<br/>par le projet ?"}
    J -->|"oui"| J1["L'option dit sous quel type elle tombe<br/>et qui peut l'approuver"]
    J -->|"non"| J2["Rien n'est ajouté à l'option"]
    K["Retirer un choix du scénario"] --> K1["Aucun type d'action n'est demandé"]
```

**Ce qu'un run applique, et ce qui est seulement listé.**

```mermaid
flowchart LR
    T["Un type d'action"] --> Q{"Son effet"}
    Q -->|"capacity, measure,<br/>transfer, response"| RUN["Un run l'applique : une option peut le contenir,<br/>et le moteur le teste (A8)"]
    Q -->|"release : des patients quittent<br/>leur place plus tôt"| REL["Listé avec ses bornes, son délai, qui approuve,<br/>et la fonction qui donne sa taille s'il en a une"]
    Q -->|"unmodelled : ce que le jumeau<br/>ne contient pas"| UNM["Listé avec son délai, qui approuve,<br/>et ce qui manque au jumeau. Jamais de chiffre"]
    REL --> NO["Aucune option ne peut le contenir.<br/>L'analyste le nomme dans les limites,<br/>avec son délai, sans chiffre de son effet"]
    UNM --> NO
```

**La taille d'un changement, quand une fonction la donne.**

```mermaid
flowchart TD
    A["Un changement sous un type dimensionné<br/>par une fonction du projet (A15)"] --> B{"La fonction est-elle là, active,<br/>et rend-elle une taille ?<br/>une formule, ou un agrégat en une valeur<br/>ou une valeur par site"}
    B -->|"non"| R["Refus : la taille ne peut pas être lue"]
    B -->|"oui"| C{"A-t-elle été appelée avec succès<br/>dans cet échange ?"}
    C -->|"non"| R2["Refus : l'appeler d'abord"]
    C -->|"oui"| D["Son dernier résultat fait foi"]
    D --> E{"Une valeur,<br/>ou une par site ?"}
    E -->|"une valeur"| F["La taille est cette valeur"]
    E -->|"par site"| G{"Le résultat nomme-t-il le site du changement ?<br/>pour un transfert, le site qui reçoit"}
    G -->|"non"| R3["Refus : aucune taille pour ce site"]
    G -->|"oui"| G1["La taille est celle de ce site.<br/>Deux sites du même nom : la plus petite"]
    F --> H{"Le changement demande-t-il plus<br/>que la partie entière de la taille ?"}
    G1 --> H
    H -->|"oui"| R4["Refus, avec ce que la fonction a rendu<br/>et le plus qu'on peut demander"]
    H -->|"non"| I["Le changement passe au run"]
```

**Les outils qu'un projet éteint.**

```mermaid
flowchart LR
    T["Interrupteur d'un outil,<br/>vue Action types"] --> U{"L'outil peut-il<br/>être éteint ?"}
    U -->|"non : calculate, test_option, list_actions"| U1["Refusé, avec la raison"]
    U -->|"oui"| V["Ligne de app.project_analyst_tool_off"]
    V --> W["Échange suivant : l'outil n'est pas<br/>offert au modèle"]
    V --> X["Recherche en ligne éteinte : Event finder et Investigate<br/>refusent de démarrer, et le disent"]
```

**Ce que le préavis achète.**

```mermaid
flowchart TD
    N["Vue Action types : les types allumés du projet"] --> N1{"Le type déclare<br/>un délai ?"}
    N1 -->|"non"| N2["Nommé sous le tableau : « No delay declared »<br/>jamais posé contre le pic"]
    N1 -->|"oui"| N3["Une personne choisit le préavis :<br/>1, 3, 6, 12, 24 ou 48 heures"]
    N3 --> N4{"Délai ≤ préavis ?"}
    N4 -->|"oui"| N5["En place avant le pic :<br/>« Ready 4 hours before the peak »"]
    N4 -->|"non"| N6["Trop tard :<br/>« Ready 6 hours after the peak begins · too late »"]
    N5 --> N7["Une phrase compte : « With 6 hours of notice,<br/>1 of the 3 dated actions can be in place before the peak. »"]
    N6 --> N7
    N7 --> N8["Le plus long délai déclaré : « The whole list<br/>stays open from 2 days of notice. »"]
```

**Règles.**
- **Six effets : quatre qu'un run applique, deux qui sont seulement listés.** `capacity` (des unités d'une activité ajoutées ou fermées à un site), `measure` (des couches de contact multipliées dans des territoires pendant des jours), `transfer` (des patients en attente envoyés d'un site à un autre le long d'une route), `response` (une réponse enregistrée que le run suit) : une option de l'analyste ne peut contenir que ceux-là. `release` (des patients quittent leur place plus tôt : un congé devancé, une montée à l'étage) et `unmodelled` (quelque chose que le jumeau ne contient pas : du personnel, des stocks) sont ce qu'un établissement peut faire et qu'un run ne sait pas appliquer : le moteur ne libère une place qu'à la fin d'un séjour, et il ne peut rien dire de ce que le jumeau ne contient pas.
- **Un type listé n'est jamais testé, et n'a jamais de chiffre d'effet.** Aucune option ne peut contenir une libération ni ce que le jumeau ne contient pas : `test_option` refuse un changement qui en nomme un, avant tout run. `list_actions` les donne avec `can_be_tested: false` et la raison (`not_run`), et dit à l'analyste de les nommer dans les limites, avec leur délai et qui peut les approuver, sans chiffre de leur effet. L'écran l'écrit sur chacun (« Listed, not tested »), du même poids que le reste : c'est un fait sur le type, pas une panne. Ce que le jumeau ne contient pas n'a aucune borne : seulement un texte, ce qui lui manque pour le compter.
- **Rien n'est reconnu par son nom.** L'activité, les couches, les sites, les territoires, les réponses d'un type, la fonction qui donne sa taille et la mesure où elle est comptée sont choisis parmi ce que le projet déclare (`twinOffer`), jamais tapés. Les sites et les territoires sont gardés par leur identifiant, une réponse par celui qu'un tampon garde, une fonction et une mesure par leur clé.
- **Les bornes, par effet.** Capacité : une activité, une plage d'unités signée (négatif : des unités fermées), des sites, un mode de la liste de prix. Mesure : les couches permises avec la plage de leur facteur, un nombre de jours au plus, des territoires. Transfert : des patients par jour au plus (jamais plus que ce qu'une route porte dans un run), les sites de départ, les sites d'arrivée. Réponse : les réponses permises. Libération : une activité, un nombre de patients au plus, des sites.
- **Une borne absente n'est pas une borne à zéro.** Rien ne limite de ce côté, et l'analyste lit « n'importe quel site » plutôt qu'un chiffre que personne n'a déclaré.
- **Le délai se déclare en heures.** `leadHours` : les heures qu'il faut avant que le type puisse s'appliquer, comptées depuis la décision. Zéro : prêt tout de suite. Vide : aucun délai déclaré, ce qui n'est pas la même chose, et l'écran écrit l'un ou l'autre. L'écran laisse saisir en heures ou en jours et envoie des heures ; un an au plus.
- **Ce que le préavis achète se lit sur la page.** Sous la liste, « What the notice buys » pose les types allumés qui déclarent un délai contre un pic supposé à 1, 3, 6, 12, 24 ou 48 heures d'une décision prise maintenant. Le préavis est choisi par la personne, à six heures d'abord ; l'étiquette « Peak supposed » le dit, et rien n'y est prévu ni mesuré. Un type est en place à temps quand son délai ne dépasse pas le préavis. Chaque barre va de la décision au moment où le type est prêt, sur une même piste où le pic est marqué ; la piste s'arrête à trois fois le préavis, pour qu'un délai d'un mois n'écrase pas les autres. Une phrase compte ceux qui tiennent, une autre dit à partir de quel préavis toute la liste reste ouverte : c'est le plus long délai déclaré. Un type éteint n'y figure pas ; un type sans délai est nommé à part, puisque rien ne dit quand il serait en place. La page Network pose la même liste contre le pic prévu d'un site (D10).
- **Un run compte en jours entiers.** La décision se prend au début du jour 0 du run. Le premier jour où un changement peut commencer est son délai arrondi vers le haut (`firstRunDay`) : trois heures, le jour 1 ; 48 heures, le jour 2 ; zéro heure, le jour 0. Un test qui commence plus tôt est refusé, et le refus dit qu'un run compte en jours. La table garde les deux : `lead_hours`, ce qui est déclaré, et `lead_days`, ce que le run compte, réécrit à chaque enregistrement.
- **La taille peut venir d'une fonction.** `sizedBy` est la clé d'un type de fonction du projet (A15). Seuls une capacité, un transfert et une libération en acceptent une : une mesure, une réponse enregistrée et ce que le jumeau ne contient pas n'ont pas de taille qu'une fonction donnerait. La fonction doit exister et rendre une taille (`givesSize`) : une formule, ou un agrégat qui rend une valeur ou une valeur par site. Sinon la déclaration est refusée, avec la raison. Sans fonction, la taille est celle que les bornes déclarent, et l'écran le dit (« No function: the size is the one declared »), ou dit qu'aucune taille n'est déclarée.
- **Un type peut dire dans quelle mesure sa taille est comptée.** `bounds.measure` est la clé d'une mesure que l'organisation a définie (D6). Seuls une capacité, un transfert et une libération en portent une : des unités lui sont ajoutées, des patients en sont retirés. C'est ce qui permet de compter le type sur une prévision (A16) ; un run ne s'en sert pas, et `test_option` non plus. L'écran ne propose que les mesures qui sont un compte (`offer.measures`, `counts`) : un décompte ou un total, sans rien qui le divise. On n'ajoute pas des unités à un pourcentage, ni à une moyenne, à un plus bas, à un plus haut ou à un chiffre qui arrive déjà en moyenne. Laissée vide, le type est listé avec son délai et n'est compté sur aucune prévision. Une mesure qu'un type nomme et que l'organisation ne définit plus reste écrite sur le type, avec ce qu'elle est devenue. Le serveur ne vérifie pas à la déclaration que la mesure existe : c'est le compte qui dit, le moment venu, pourquoi le type n'a pas de chiffre. Une ligne écrite avant ce champ se lit comme vide.
- **Une taille que la fonction n'a pas rendue est refusée.** Sous un type dimensionné par une fonction, `test_option` vérifie par programme (`fitSize`), avant tout run : la fonction a été appelée avec succès dans le même échange ; son dernier résultat fait foi ; le changement ne demande pas plus que la partie entière de ce qu'elle a rendu, sans tenir compte du signe (fermer des unités se dimensionne de la même façon). Quand la fonction rend une valeur par site, la taille est celle du site du changement, et pour un transfert celle du site qui reçoit ; un site que le résultat ne nomme pas n'a pas de taille, et deux sites du même nom prennent la plus petite. Zéro ou moins : il n'y a rien à dimensionner, et le type n'est pas à proposer. Les bornes du type tiennent toujours à côté : la plus petite des deux limites gagne. Le refus donne ce que la fonction a rendu et le plus qu'on peut demander.
- **Un brouillon ne porte aucun champ inconnu.** Un champ que la route ne connaît pas est refusé plutôt qu'ignoré. Une page ouverte avant que le délai se compte en heures envoie encore `leadDays` : accepter son brouillon aurait effacé le délai sans un mot.
- **Quatre types intégrés, et un projet sans réglage inchangé.** Chaque projet part avec un type par effet qu'un run applique, sans borne, sans délai, sans fonction, et actif : ce que l'analyste pouvait proposer avant. Ils ne sont pas écrits en base. Les deux effets listés n'ont pas de type intégré : un projet écrit les siens. Dans un projet qui n'a rien déclaré, les consignes de l'analyste sont les mêmes au mot près, l'outil `list_actions` n'est pas offert, `test_option` accepte ce qu'il acceptait et l'option enregistrée ne porte rien de plus : c'est tenu par un test. Une ligne sous la clé d'un type intégré est ce que le projet y a changé ; la retirer le rend tel qu'il était. Un type intégré garde ce qu'il change.
- **Le type sous lequel un changement tombe.** Un changement le nomme par sa clé (`action`). Sans nom, c'est le seul type actif de son effet, quand il n'y en a qu'un. Aucun type actif : le changement est refusé, et le refus dit de le ranger dans les limites. Plusieurs : il faut dire lequel.
- **Un refus vient avant le run.** Hors bornes, type éteint, type inconnu, type qu'un run n'applique pas, jour trop tôt, taille que la fonction n'a pas rendue : rien n'est envoyé au moteur, le refus nomme la borne dépassée (« allows from 10 to 60 units: 80 is outside that »), le modèle le lit, et ce test ne compte pas dans les trois de l'objectif. Une proposition refusée n'est jamais affichée.
- **Le prix et le délai d'ouverture viennent de la liste de prix.** Un type d'action ne porte aucun prix. Pour une capacité, il peut fixer le mode dans lequel les unités s'ouvrent : le prix et le délai sont alors ceux de ce mode dans la liste (A12), et un autre mode est refusé. Son propre délai (`leadHours`) s'ajoute comme une borne de plus : le plus long des deux s'applique.
- **Un type qui pointe sur ce qui n'est pas là le dit.** Une activité qu'aucun site n'offre, une couche que le jumeau ne déclare pas, aucune route de transfert, un mode que la liste de prix ne contient pas, des sites ou des réponses qui ne sont plus là, une fonction retirée, éteinte ou qui ne rend plus une taille : l'écran l'écrit sur le type, avec ce qui manque, et `list_actions` le dit à l'analyste, qui ne le propose pas. Retirer une fonction ne retire pas le type qu'elle dimensionnait.
- **Retirer un choix ne demande aucun type.** Sortir du scénario une capacité ou une mesure que la personne y a posée reste possible quand tout est éteint. Remplacer un choix est poser quelque chose : le remplaçant est tenu aux bornes de son type.
- **L'option dit son type, et qui peut l'approuver.** Seulement pour un type que le projet a déclaré : son nom et son approbateur sont recopiés par le serveur dans l'option, puis dans la décision enregistrée. L'écran écrit « can be approved by », jamais « approved » : c'est un texte de l'établissement, personne n'approuve dans le produit.
- **Aucun droit d'écrire.** Déclarer un type d'action ne fait rien écrire à l'analyste. Une option devient un tampon du scénario par un clic, et une décision par un autre.
- **Les outils du code restent du code.** Chaque outil est testé et ses résultats passent le vérificateur (A2) : un projet ne peut ni en réécrire un ni en retirer un. Il peut en éteindre un, qui n'est alors plus offert au modèle. Un outil de lecture à lui se déclare à part, par un type de fonction (A15), et s'allume ou s'éteint là où il est déclaré. Trois ne s'éteignent pas, et l'écran dit pourquoi : `calculate` (un chiffre dérivé doit être calculé par un outil), `test_option` (une option non testée n'est pas une option), `list_actions`. Avec la recherche en ligne éteinte, la recherche d'événements (A10) et l'enquête (A13) refusent de démarrer.
- **Tout est gardé au journal d'audit** : créer, changer, retirer ou remettre un type, éteindre ou rallumer un outil.
- **La liste se lit avec ou sans le jumeau.** `GET /action-types` relit le jumeau pour dire ce qu'un type peut viser (dont les mesures où une taille peut être comptée) et ce qui lui manque. Avec `?offer=none`, il ne le relit pas : les types reviennent tels que déclarés, sans `offer`, et `missing` ne dit alors rien. C'est la lecture de la page Network, qui range les types par délai face au pic d'une prévision sans en tester aucun (D10) ; ce que chacun y changerait est compté à part, par le serveur (A16).
- **Ce qui manque.** Une libération et ce que le jumeau ne contient pas ne sont pas simulés : le produit dit qu'ils existent, en combien d'heures et qui les approuve, jamais ce qu'ils feraient. La taille d'une libération se lit par sa fonction, mais aucun test ne la vérifie, puisque aucun run ne l'applique. Un délai est un nombre d'heures : il ne connaît ni l'heure du jour ni le prochain quart. Un délai de moins d'un jour coûte un jour entier à un run. Une taille par site retrouve le site par son nom. La page Network pose les délais face au pic d'une prévision (D10) et y compte ce que chaque type changerait (A16), mais l'analyste ne le fait pas : une option n'est pas écartée parce qu'elle serait prête après un pic prévu, et ce compte n'est pas un de ses outils. Rien ne vérifie qu'une mesure choisie pour un type est bien celle que l'action change : c'est la personne qui le déclare. Les bornes tiennent l'analyste, pas une personne : un tampon posé à la main sur la carte n'y est pas soumis. L'approbateur est un texte, pas une étape : rien n'attend son accord. Les bornes valent pour un changement, pas pour un total : deux options de 60 lits font 120. Une capacité dure jusqu'à la fin du run : un type ne peut pas en borner la durée. Un type d'action ne porte pas de prix à lui : ce que la liste de prix ne tarife pas reste sans prix.

**Code.** `backend/src/services/action-types.ts` (`RUN_EFFECTS`, `LISTED_EFFECTS`, `runs`, `DEFAULT_ACTION_TYPES`, `actionTypesOf`, `readDraft`, `firstRunDay`, `actionFor`, `fitCapacity`, `fitMeasure`, `fitTransfer`, `fitResponse`, `fitSize`, `missingFor`, `sizingOffer`, `saidOf`), `function-types.ts` (`givesSize`, `sizesIn`), `analyst-actions.ts` (`twinOffer` et ses `measures`, `describeAction`, `listActions`), `analyst-options.ts` (`testOption`, `ACTIONS_PROMPT`, `optionsClosing`), `analyst.ts` (`ctx.returned` : ce qu'un outil a rendu dans l'échange), `analyst-settings.ts` (`toolCatalogue`, `toolsOff`, `switchTool`, `offered`), `decisions.ts`, routes `backend/src/routes/action-types.ts` (`actionTypeList` : la liste, avec ou sans le jumeau) et `analyst.ts`, migrations `070_action_type.sql` et `076_action_type_levers.sql` ; `frontend/app/studio/manager/ActionTypes.tsx`, `action-types.ts` (dont `measuresFor`, et `noticeBoard`, `noticeCount`, `allOpenText` pour le préavis), `frontend/app/studio/simulation/hex/analyst-parts.tsx` (`ActionTypesOf`), `frontend/app/studio/analyst-api.ts`.
**Tests.** `action-types.unit.test.ts` (les types intégrés, le brouillon, le type d'un changement, chaque borne, le délai en heures et le jour d'un run, les deux effets listés, la fonction d'une taille et chaque refus de `fitSize`, la mesure où une taille est comptée, ce qui manque au jumeau et au projet), `analyst-actions.unit.test.ts` (ce que le jumeau offre, `list_actions`, un projet sans réglage inchangé, un refus avant le run, deux types d'un même effet, un effet éteint, un type listé refusé dans une option, une taille tenue à ce que la fonction a rendu, retirer sans type), `analyst.unit.test.ts` (un outil lit ce qu'un autre a rendu, jamais un refus), `analyst-settings.unit.test.ts`, `routes/action-types.unit.test.ts` (dont la liste lue sans le jumeau) ; `manager/action-types.test.ts`, `manager/ActionTypes.test.tsx`, `analyst-parts.test.tsx`, `analyst-api.test.ts`.

## A15. Types de fonction

**But.** Déclarer depuis le Studio ce que l'analyste peut lire. Ses outils de lecture étaient tous écrits dans le code : un établissement qui voulait qu'il lise autre chose (les respirateurs disponibles par site, la part de lits fermés) attendait un développeur. Un **type de fonction** est un outil de lecture que le projet déclare lui-même. Ce n'est pas du code : c'est l'un de cinq blocs que le programme sait déjà exécuter, réglé par une personne. Cette section dit comment une déclaration devient un outil de l'analyste, ce que chaque bloc lit, et comment une formule sert aussi à un écran : ce qui découle d'une prévision.

```mermaid
flowchart TD
    A["Vue Functions du Studio : un libellé, une description,<br/>des entrées, un bloc parmi cinq, son réglage, actif ou non"] --> B{"Le brouillon se lit-il ?<br/>forme du bloc, entrées nommées une seule fois,<br/>chaque entrée utilisée existe et est de la bonne sorte,<br/>la formule s'évalue sur les noms qu'elle a,<br/>une formule qui lit une mesure dit son site<br/>et n'écrit aucun nombre caché"}
    B -->|"non"| B1["Refusé, avec ce qu'il faut corriger"]
    B -->|"oui"| C["Ligne de app.function_type, sous sa clé :<br/>le nom de l'outil, tiré du libellé,<br/>jamais celui d'un outil du code"]
    C --> D["Liste du projet : chaque type, avec ce qui lui manque<br/>pour tourner sur ce projet"]
    C --> T["Try : le type est lancé une fois, avec les entrées<br/>qu'une personne donne. Aucun modèle n'est appelé"]
    C --> E{"Début d'un échange Ask ou Options :<br/>le type est-il actif, et son nom<br/>toujours libre dans le code ?"}
    E -->|"non"| E1["Il n'est pas offert au modèle"]
    E -->|"oui"| F["Outil de l'analyste : schéma d'entrée et validation<br/>tirés des entrées déclarées, libellé pour la trace"]
    F --> G["Le modèle l'appelle, comme un outil du code (A1)"]
    C --> S{"Page Network, sous une prévision (D10) :<br/>le type est-il actif, et une de ses valeurs lit-elle<br/>cette mesure telle qu'un modèle la prévoit ?"}
    S -->|"non"| S0["Il n'est pas listé sous cette prévision"]
    S -->|"oui"| S1{"Demande-t-il une entrée obligatoire<br/>autre que son site et ses heures ?"}
    S1 -->|"oui"| S2["Listé sans chiffre : un écran n'a que<br/>le site et l'heure à donner"]
    S1 -->|"non"| S3["Lancé à l'unité et à l'instant à l'écran,<br/>à la place de ce que ses entrées diraient"]
    S3 --> I
    T --> H
    G --> H{"Les entrées passent-elles ?<br/>sorte, bornes d'un nombre,<br/>liste d'un choix, forme d'une date"}
    H -->|"non"| R["Refus motivé, avec la borne ou la liste"]
    H -->|"oui"| I["Le bloc lit par les lecteurs du projet :<br/>objets d'un type, relevés gardés, lignes d'un jeu.<br/>Un de plus que le plafond, pour savoir s'il est atteint"]
    I --> J{"Peut-il répondre ?<br/>unité trouvée, mesure gardée, colonnes présentes,<br/>aucune valeur manquante dans la formule"}
    J -->|"non"| R
    J -->|"oui"| K{"Le résultat tient-il<br/>en 24 000 caractères ?"}
    K -->|"non"| R
    K -->|"oui"| L["Résultat : les champs sous leurs noms déclarés,<br/>combien d'objets ont été lus et combien sont listés,<br/>le plafond s'il a été atteint, et d'où ça vient"]
    L --> M["Dans un échange : une étape, sous le libellé du type.<br/>Ses chiffres entrent au registre du vérificateur (A2)"]
    R --> M2["Dans un échange : une étape refusée, que le modèle lit.<br/>Elle ne porte aucun chiffre citable"]
    L --> N["Dans un essai : le résultat est montré<br/>tel que l'analyste le lirait"]
    R --> N2["Dans un essai : la phrase du refus est montrée"]
    L --> P["Sous une prévision : le chiffre, sa fourchette,<br/>ce dont il est calculé, ce qui est supposé"]
    R --> P2["Sous une prévision : aucun chiffre,<br/>et la phrase du refus"]
```

**Les cinq blocs, et où se tient un objet.**

```mermaid
flowchart LR
    S["Un appel, avec ses entrées"] --> O["objects : les objets d'un type, filtrés,<br/>avec les propriétés déclarées.<br/>50 lignes au plus"]
    S --> AG["aggregate : compte, somme, moyenne, minimum ou maximum,<br/>en une valeur ou par groupe : une propriété,<br/>l'unité de rattachement, ou le site.<br/>50 groupes au plus, le plus grand d'abord"]
    S --> FO["formula : six valeurs nommées au plus<br/>(un agrégat, une mesure d'un site, un nombre supposé)<br/>et les entrées numériques,<br/>passées à la calculatrice (A3)"]
    S --> HI["history : les relevés gardés d'une mesure<br/>à une unité (D11), sur une fenêtre en heures.<br/>Les 60 derniers"]
    S --> DS["dataset : des colonnes d'un jeu de données<br/>du projet, filtrées. 50 lignes au plus"]
    AG --> U{"Groupé par unité<br/>ou par site ?"}
    U -->|"unité"| U1["L'unité qui reçoit l'objet par un lien de rattachement,<br/>le premier s'il y en a plusieurs. Une unité est sa propre unité"]
    U -->|"site"| U2["Le lieu physique où l'unité de l'objet est placée,<br/>sinon celui de l'unité au-dessus la plus proche.<br/>Un objet qui est un site est son propre site"]
    U2 --> U3{"L'ontologie nomme-t-elle<br/>quelque chose de physique ?"}
    U3 -->|"non"| U4["Le site est le haut de l'arbre de l'unité,<br/>comme sur la carte"]
    U1 --> U5["Rattaché à rien : groupe « attached to no unit »<br/>ou « at no site », compté et jamais caché"]
    U2 --> U5
```

**Une formule qui lit une mesure.**

```mermaid
flowchart TD
    A["Une formule est lancée : par l'analyste ou par Try,<br/>avec ses entrées ; ou par un écran,<br/>à l'unité et à l'instant qu'il montre"] --> B{"Une de ses valeurs lit-elle<br/>une mesure d'un site ?"}
    B -->|"non"| F
    B -->|"oui"| C{"Le site : celui de l'écran, sinon celui que<br/>la déclaration écrit ou que l'appel nomme.<br/>Est-il trouvé ?"}
    C -->|"non"| R["Refus motivé : la formule n'est pas évaluée,<br/>et rien ne remplace la valeur manquante"]
    C -->|"oui"| D{"Une valeur lit-elle une prévision ?"}
    D -->|"non"| F
    D -->|"oui"| E{"L'instant : celui que l'écran vise ; sinon maintenant<br/>plus les heures déclarées ou données, de 0 à 336.<br/>Y en a-t-il un ?"}
    E -->|"non"| R
    E -->|"oui"| F["Chaque valeur nommée, dans l'ordre de la déclaration"]
    F --> G{"Que lit-elle ?"}
    G -->|"un nombre supposé"| G1["Le nombre déclaré,<br/>avec ce qu'il représente"]
    G -->|"une mesure, telle que relevée"| G2{"Le jumeau a-t-il une valeur<br/>de cette mesure à ce site ?"}
    G2 -->|"non"| R
    G2 -->|"oui"| G3["Le dernier relevé, et son âge"]
    G -->|"une mesure, telle que prévue"| G4{"Un modèle est-il montré pour cette mesure<br/>à ce site (C6), et sa prévision a-t-elle un pas<br/>avec ses trois valeurs à cet instant ?"}
    G4 -->|"non"| R
    G4 -->|"oui"| G5["La valeur probable de ce pas,<br/>et les deux bouts de sa fourchette"]
    G -->|"un agrégat"| G6{"Des objets du type portent-ils<br/>de quoi le calculer ?"}
    G6 -->|"non"| R
    G6 -->|"oui"| G7["Le compte ou le total"]
    G1 --> H["La calculatrice (A3) évalue la formule<br/>sur les valeurs probables"]
    G3 --> H
    G5 --> H
    G7 --> H
    H --> I{"Une prévision a-t-elle été lue ?"}
    I -->|"non"| I0["Un résultat : la valeur et ce dont elle est calculée.<br/>Avec une mesure ou un nombre supposé : le site,<br/>ce sur quoi chaque nom repose, ce qui est supposé"]
    I -->|"oui"| J["La formule est évaluée deux fois de plus :<br/>chaque prévision au bas de sa fourchette, puis au haut"]
    J --> K["Un résultat dit comme une prévision : la valeur,<br/>la plus basse et la plus haute des deux bouts,<br/>l'heure du pas lu, ce sur quoi chaque nom repose,<br/>ce qui est supposé"]
```

**Règles.**
- **Cinq blocs, et aucun autre.** `objects`, `aggregate`, `formula`, `history`, `dataset`. La table refuse tout autre nom de bloc. Rien de ce qu'une personne tape n'est exécuté comme du code : une formule est évaluée par la calculatrice (A3), qui connaît l'arithmétique et rien d'autre.
- **Lecture seule.** Aucun bloc n'écrit, aucun n'appelle un autre service. Un outil déclaré lit le jumeau tel qu'il est, jamais à travers un scénario.
- **Le nom de l'outil vient du libellé.** « Ventilators available by site » donne `ventilators_available_by_site` : lettres minuscules, chiffres et tirets bas, trois caractères au moins. Il ne peut pas être celui d'un outil écrit dans le code (`CODE_TOOL_NAMES`) ni celui d'un autre type du projet. Il ne change pas quand le type est corrigé : les réponses déjà gardées au journal le citent sous ce nom. Si le code prend plus tard le même nom, c'est l'outil du code qui est offert, et le type déclaré ne l'est plus.
- **Les entrées.** Six au plus : un texte, un nombre avec ses bornes, une date (`AAAA-MM-JJ`), ou une valeur parmi une liste. Chacune dit à quoi elle sert : c'est ce que le modèle lit. Une entrée peut alimenter un filtre (n'importe quelle sorte), le groupe d'un agrégat (une valeur parmi une liste, dont les valeurs sont les propriétés permises), l'unité d'un historique (un texte ou une liste) et sa fenêtre en heures (un nombre), le site d'une formule (un texte ou une liste) et le nombre d'heures devant maintenant où elle lit une prévision (un nombre). La déclaration est refusée si un réglage prend une entrée qui n'existe pas ou qui n'est pas de la bonne sorte.
- **Une entrée hors bornes est refusée avec la borne.** « 200 is above the most allowed, 72 », ou la liste des valeurs permises. Le refus est une étape que le modèle lit.
- **Un filtre est une égalité**, sans tenir compte des majuscules ni des espaces autour. Six filtres au plus. Un filtre alimenté par une entrée facultative que l'appel laisse vide ne filtre pas.
- **Agrégat.** C'est le sélecteur des mesures du jumeau (`aggregate` dans `twin-metrics.ts`, D6) : les objets d'un type, filtrés, comptés, additionnés ou moyennés. Par groupe, un compte à zéro est une vraie réponse et reste listé ; un groupe sans valeur (la moyenne de rien) n'est pas listé plutôt que mis à zéro. Les 50 plus grands sont rendus, avec le nombre de groupes en tout. Une valeur de propriété absente forme le groupe « (not said) ».
- **Par unité, par site : les règles du jumeau.** Un objet se tient à l'unité qui le reçoit par un lien de rattachement, quel que soit le sens dans lequel l'établissement a tracé le lien (`attaches`, `aggregationEnds`) ; s'il y en a plusieurs, le premier lu. Il est compté à cette unité, pas aux unités au-dessus, et le résultat le dit (`grouped_how`). Deux unités du même nom restent deux groupes, chacune avec l'unité au-dessus d'elle (`under`). Le site est le lieu physique où l'unité est placée, ou celui de l'unité au-dessus la plus proche qui en a un ; un objet qui est lui-même un site est son propre site ; quand l'ontologie ne nomme rien de physique, le site est le haut de l'arbre, comme sur la carte du réseau (D10). Ce qui n'est rattaché à rien forme un groupe à part, compté.
- **Formule.** D'une à six valeurs nommées, plus les entrées numériques de l'outil. Elle est évaluée une fois à la déclaration, sur des valeurs de remplacement, pour dire tout de suite un nom qu'elle n'a pas. À l'appel, une valeur qui n'existe pas fait refuser le calcul : rien ne la remplace. Le résultat donne ce dont il a été calculé (`computed_from`) et la formule.
- **Une valeur d'une formule est l'une de trois choses, et elles restent distinctes.** Un agrégat sur des objets du jumeau. Une mesure du site où la formule est lancée : son dernier relevé (`latest`), ou ce qu'un modèle montré prévoit pour elle à l'heure visée (`ahead`). Un nombre que personne n'a mesuré, déclaré comme supposé avec ce qu'il représente, dans les mots de l'établissement (« 1 nurse for 5 patients »). Le résultat dit pour chaque nom ce qu'il était (`rests_on` : `measured`, `forecast`, `assumed`, `read`), et liste à part ce qui a été supposé (`assumed`).
- **Le relevé est celui des écrans.** Une mesure telle que relevée est lue par la même lecture que la page d'une unité et les alertes (`rollupAllUnits`, D6), avec son âge. Une formule ne peut pas contredire l'écran posé à côté d'elle. Un site qui n'a pas de valeur pour la mesure fait refuser le calcul.
- **La prévision est celle que la règle d'affichage laisse passer.** Une mesure telle que prévue est lue dans la dernière prévision figée d'un modèle montré pour cette unité (C6) : le pas qui contient l'instant visé. Sans modèle montré, quand la prévision ne va pas jusque-là, ou quand le modèle a laissé ce pas sans valeur, le calcul est refusé : un pas n'est pas comblé, et un modèle que la règle a retiré ne donne rien à une formule.
- **Le site et l'heure.** Une formule qui lit une mesure dit son site : écrit dans la déclaration, ou pris d'une entrée. Une formule qui lit une prévision dit aussi à combien d'heures devant maintenant, de 0 à 336 : un nombre écrit, ou pris d'une entrée numérique. La déclaration est refusée sans l'un ou l'autre.
- **Ce qui repose sur une prévision est une prévision.** Quand une valeur au moins est prévue, le résultat le dit (`is`), donne l'heure du pas lu (`for`) et une fourchette : la formule est évaluée deux fois de plus, une fois avec chaque prévision au bas de la fourchette de son modèle, une fois au haut, et le résultat rend la plus basse et la plus haute des deux (`<nom>_low`, `<nom>_high`). Une formule qui ne lit que des relevés, des agrégats et des nombres supposés rend une valeur, sans fourchette.
- **Un nombre caché n'est pas permis.** Une formule qui lit une mesure ne peut écrire que 0, 1, 2, 10, 100 et 1000 : une conversion d'unité, un nombre de décimales. Tout autre nombre est une hypothèse, et se déclare comme une valeur supposée, pour qu'un écran puisse la dire. C'est ce qui permet d'écrire « Nothing assumed » sous un chiffre. Une formule sur des agrégats seuls écrit les nombres qu'elle veut, comme avant.
- **Un écran lance une formule à l'unité et à l'heure qu'il montre.** `followsOf` (`forecast-follows.ts`) prend les formules actives dont une valeur lit telle mesure telle que prévue, dans l'ordre de la liste du projet, et lance chacune à une unité et pour un instant donnés, à la place de ce que ses entrées diraient. Une formule qui demande une autre entrée obligatoire est listée sans chiffre, avec cette raison : un écran n'a qu'un site et une heure à donner. Un refus du bloc devient la raison écrite à l'écran, sans chiffre ; une panne n'est pas déguisée en refus. `GET /v1/ontology/:env/forecasts/follows?unit=&metric=&at=` rend cette liste : c'est ce que la page Network écrit sous une prévision (D10). Aucun modèle de langage n'y prend part.
- **Historique.** Seules les mesures que l'organisation a définies sont gardées (D11) ; une autre est refusée, avec la liste de celles qui le sont. L'unité est retrouvée par son nom, comme le font les autres outils. La fenêtre va de 1 à 2 160 heures. Le résultat donne la valeur qui tenait au début de la fenêtre, puis les relevés, le plus bas, le plus haut, le dernier, et la date où l'historique commence. Un relevé sans valeur est un trou, pas un zéro. Les 60 derniers relevés sont listés.
- **Un relevé rattrapé est dit.** Quand la fenêtre d'un bloc `history` contient des relevés rattrapés depuis des copies gardées (D12), le résultat en donne le nombre (`readings_caught_up`) avec une phrase qui dit ce qu'ils sont. Sans relevé rattrapé, ces deux champs n'y sont pas.
- **Jeu de données.** Retrouvé par son identifiant, son nom court ou son nom. Une colonne qu'il n'a pas fait refuser l'appel, avec la liste de ses colonnes.
- **Un plafond se dit.** Chaque lecture de l'ontologie prend un objet de plus que son plafond (`ROLLUP_INSTANCE_CAP`) : quand il est atteint, le résultat dit qu'il repose sur les premiers objets et non sur tous (`limit`). Le plafond n'est jamais abaissé en dur. Quand plus de lignes correspondent qu'il n'en est listé, le résultat donne les deux nombres. Un résultat de plus de 24 000 caractères est refusé plutôt que coupé, avec ce qu'il faut resserrer : une table coupée sans un mot passerait pour entière.
- **Chaque résultat dit d'où il vient** (`read_from`) : les objets d'un type du jumeau, une formule sur ces objets, une formule sur le jumeau, une formule sur le jumeau et la prévision d'un modèle, les relevés que le jumeau a gardés, ou un jeu de données nommé.
- **Une formule est relancée sur des valeurs changées, sans le savoir.** Quand une action est comptée sur une prévision (A16), les lectures d'une formule sont enveloppées : le relevé d'une mesure et la prévision reviennent avec le changement de l'action. La formule est la même, et son résultat dit ce qui a été changé : `changed_by` sur un relevé, `changed` sur une prévision, dans `rests_on`. Hors de ce compte, ces deux champs n'y sont pas.
- **Une fonction peut donner la taille d'une action.** Un type d'action (A14) peut nommer un type de fonction comme ce qui donne sa taille. Seule une fonction qui rend une taille le peut (`givesSize`) : une formule, ou un agrégat qui rend une valeur ou une valeur par site. Une liste d'objets, un historique, des lignes d'un jeu ou un agrégat groupé par autre chose sont lus par une personne ou par le modèle, pas pris comme une taille. `sizesIn` lit dans un résultat la valeur, ou la valeur de chaque site sous son nom ; un résultat qui ne porte pas de nombre ne donne aucune taille.
- **Un outil comme les autres.** Il est offert dans Ask et dans Options à côté des outils du code. Ce qu'il rend est une étape, ses chiffres entrent au registre, et un chiffre qu'il n'a pas rendu est retiré de la réponse (A2). La boucle (A1) ne fait aucun cas particulier : l'étape porte seulement, en plus, le libellé du type, et la trace l'écrit « Ventilators available by site (declared in this project) ».
- **Ce qui manque se dit, sans empêcher de déclarer.** Un type d'objet que l'ontologie n'a pas, une propriété que le type ne déclare pas, une mesure qui n'est pas gardée, une mesure qu'une formule lit et que l'organisation n'a pas définie, un jeu de données ou une colonne absents : l'écran l'écrit sur le type, avec ce qui manque (`missingForFunction`). Ce n'est pas un refus : un outil peut être déclaré avant que ses données arrivent.
- **Une ligne qui ne se lit plus n'est pas offerte.** Elle est nommée à l'écran (`unreadable`), pas cachée.
- **Essayer.** `POST …/function-types/:key/try` passe par la même validation et le même bloc que l'analyste. Aucun modèle n'est appelé, rien n'est gardé au journal. Un type éteint peut être essayé : c'est ainsi qu'on le vérifie avant de l'allumer. Le résultat d'une formule qui dit sur quoi il repose (`rests_on`) est aussi lu pour une personne (`trialSaid`) : le chiffre, sa fourchette et l'heure du pas quand il repose sur une prévision, puis chaque nom avec sa valeur et ce qu'il est, relevé, prévu, supposé ou compté sur des objets. Le résultat porte le nom du plus faible : une prévision, sinon un nombre supposé, sinon des relevés. Un résultat dont l'écran ne reconnaît pas la forme n'est pas deviné : seul le texte brut, tel que l'analyste le lirait, est montré.
- **À l'écran, rangée par usage.** La page Functions range chaque fonction une fois, sous le premier de ses usages (`usesOf`, `useOf`, `groupedByUse`) : « Size an action » quand un type d'action la nomme pour sa taille (`sizedBy`, A14) ; sinon « Follow a forecast » quand une de ses valeurs lit une mesure telle que prévue, ce que la page Network relance (`followsOf`) ; sinon « Read by the analyst ». Rien n'est reconnu par un nom : un usage est une référence que tient une autre déclaration, ou une valeur que la formule lit elle-même. La carte dit chaque usage en une phrase (`usedByLines`) ; une fonction éteinte dit ce qui reste sans elle. Quand les types d'action ne se lisent pas, la liste s'affiche quand même et dit qu'elle ne peut rien dire de leur taille. Retirer une fonction qui donne la taille d'une action le dit avant de le faire.
- **Par projet.** Un type de fonction appartient à un projet, et lit par les lecteurs de ce projet : deux projets de deux organisations ne voient rien l'un de l'autre.
- **Tout est gardé au journal d'audit** : déclarer, changer, retirer.
- **Ce qui manque.** Un filtre ne sait que l'égalité : ni « plus grand que », ni période entre deux dates. Un agrégat se groupe par une seule chose. Deux types d'objets ne se croisent que dans une formule. Par unité, un objet n'est pas remonté aux unités au-dessus. Le bloc `dataset` lit les lignes du jeu jusqu'au plafond de lecture, sans les trier. Un outil déclaré n'est offert ni dans Event finder ni dans Investigate, qui n'ont que la recherche en ligne. Le produit ne sait pas d'une propriété qu'elle décrit une personne : le jumeau est fait d'objets du réseau et de valeurs agrégées, et c'est la personne qui déclare un outil qui choisit ce qu'il rend. Une formule lit les mesures d'un seul site à la fois : elle ne compare pas deux sites, et ne lit pas une mesure à une heure passée. Sa fourchette est la formule aux deux bouts de la fourchette du modèle : ce n'est pas un intervalle de probabilité, et quand une formule lit deux prévisions qui jouent en sens contraire, ce n'est pas le plus large écart possible. Un nombre supposé est un seul nombre, sans fourchette à lui. Une formule ne dit pas dans quelle unité est son résultat : c'est son libellé qui le dit.

**Code.** `backend/src/services/function-types.ts` (`readFunctionDraft`, `functionKeyFrom`, `runFunction`, `stepAt`, `PLAIN_NUMBERS`, `inputParser`, `toolOf`, `givesSize`, `sizesIn`, `missingForFunction`, `listFunctionTypes`, `saveFunctionType`), `function-reads.ts` (`functionReads` et ses lectures `measureNow` et `forecast`, `standingFrom`, `functionOffer`, `declaredTools`, `CODE_TOOL_NAMES`), `forecast-follows.ts` (`followsForecast`, `followsOf`), `analyst-settings.ts` (`toolCatalogue`), `analyst.ts` (`Step.label`), routes `backend/src/routes/function-types.ts`, `forecast-models.ts` (`GET …/forecasts/follows`) et `analyst.ts`, migration `071_function_type.sql` ; `frontend/app/studio/manager/FunctionTypes.tsx`, `function-types.ts` (`saysOf`, `withSiteInputs`, `usesOf`, `useOf`, `groupedByUse`, `usedByLines`, `trialSaid`), `ManagerView.tsx` (`FunctionsView`), `frontend/app/studio/analyst-api.ts` (`stepLabel`).
**Tests.** `function-types.unit.test.ts` (chaque bloc sur un petit jumeau, par unité et par site, un plafond atteint, un résultat trop long, la déclaration refusée, le nom tiré du libellé, la déclaration devenue outil, une entrée hors bornes, un chiffre tenu et un chiffre retiré dans un échange, un refus lu par le modèle, ce qui manque au projet ; et une formule qui lit un relevé et une prévision, sa fourchette, un nombre supposé, le site et l'heure donnés par un écran, ses refus, un nombre caché refusé à la déclaration), `forecast-follows.unit.test.ts` (quelles formules suivent une prévision, leur chiffre et leur fourchette, une formule qui demande plus qu'un écran ne donne, un refus sans chiffre, une panne qui n'est pas un refus), `function-reads.unit.test.ts` (où se tient un objet ; un projet sans type de fonction inchangé ; un type éteint ou au nom pris n'est pas offert), `routes/function-types.unit.test.ts` ; `manager/function-types.test.ts` (dont l'usage d'une fonction, jamais reconnu par un nom, et l'essai lu pour une personne), `manager/FunctionTypes.test.tsx` (dont la liste rangée par usage, la carte, le formulaire et l'essai à côté de la liste), `simulation/hex/ToolsTab.test.tsx`, `analyst-api.test.ts`.

## A16. Action comptée sur une prévision

**But.** Dire ce qu'un type d'action déclaré changerait sur la prévision d'un site, sans run et sans modèle de langage. Un modèle prévoit une mesure d'un site : l'occupation de ses civières à 15 h (C6). Le projet déclare ce que son établissement peut faire (A14), et les formules qui disent ce que la prévision veut dire (A15). Poser l'un sur l'autre répond à « et si on faisait ça ? » par un compte : la taille de l'action est ajoutée à la mesure du site qu'elle nomme, ou en est retirée ; la mesure prévue est refaite d'après les définitions du jumeau (D6) ; et les formules qui suivent la prévision sont relancées sur les valeurs changées. C'est ce que la page Network écrit sous chaque action qui peut être prête avant un pic prévu (D10).

```mermaid
flowchart TD
    A["GET /forecasts/options : une unité, une mesure prévue, un instant.<br/>Les types d'action du projet, ses formules, les mesures du jumeau"] --> B{"Un modèle est-il montré pour cette mesure à cette unité (C6),<br/>et sa prévision a-t-elle un pas avec ses trois valeurs à cet instant ?"}
    B -->|"non"| B0["Rien n'est compté, et la raison est dite"]
    B -->|"oui"| C["Avant : la valeur probable et les deux bouts de la fourchette,<br/>et les formules qui suivent la prévision (A15), lancées telles quelles"]
    C --> D["Chaque type d'action actif qui vaut à l'unité,<br/>dans l'ordre de la liste du projet"]
    D --> E{"A-t-il une taille ?<br/>capacité, transfert, libération"}
    E -->|"non : mesure, réponse enregistrée,<br/>ce que le jumeau ne contient pas"| N["Listé sans chiffre, avec la raison"]
    E -->|"oui"| F{"Dit-il dans quelle mesure du site<br/>sa taille est comptée ?"}
    F -->|"non"| N
    F -->|"oui"| F2{"Cette mesure est-elle un compte :<br/>un décompte ou un total, sans rien qui le divise ?"}
    F2 -->|"non : un rapport, une moyenne,<br/>un plus bas, un plus haut"| N
    F2 -->|"oui"| G{"Cette mesure est-elle la mesure prévue,<br/>ou ce dont elle est comptée : la même sélection d'objets<br/>que son numérateur ou que son dénominateur ?"}
    G -->|"non"| N
    G -->|"oui"| T{"Est-ce un transfert ?"}
    T -->|"non"| H{"D'où vient sa taille ?"}
    T -->|"oui"| T1{"Parmi les unités les plus proches qui rapportent la mesure (A19),<br/>l'une de celles où le type peut envoyer a-t-elle de la place à l'instant,<br/>une fois comptés les transferts listés avant lui ?"}
    T1 -->|"non"| N
    T1 -->|"oui : la plus proche"| H
    H -->|"d'une fonction"| H1{"Lancée à cette unité et pour cet instant<br/>(pour un transfert : à l'unité qui reçoit),<br/>rend-elle au moins une unité entière,<br/>et au moins le minimum du type ?"}
    H -->|"d'aucune fonction"| H2{"Les bornes déclarent-elles<br/>un maximum ?"}
    H1 -->|"non"| N
    H2 -->|"non"| N
    H1 -->|"oui"| I["La partie entière de ce qu'elle rend,<br/>jamais plus que le maximum du type"]
    H2 -->|"oui"| I2["Ce maximum, listé comme supposé"]
    I --> J["Le changement : des unités ajoutées à la mesure (capacité),<br/>des patients retirés (transfert, libération).<br/>Un transfert : jamais plus de patients que la place<br/>comptée à l'unité qui reçoit"]
    I2 --> J
    J --> K["Les mêmes lectures, avec le changement compté à cette unité :<br/>la mesure prévue refaite à chaque pas, à sa valeur probable<br/>et aux deux bouts de sa fourchette"]
    K --> L["Après : la mesure prévue à l'instant, et chaque formule<br/>qui suit la prévision, relancée sur les valeurs changées"]
    L --> O{"La demande nomme-t-elle<br/>les types à lister (only) ?"}
    O -->|"non"| O1["Tous les types comptés sont listés"]
    O -->|"oui"| O2["Seuls les types nommés sont listés.<br/>Les autres ont été comptés quand même :<br/>le chiffre de chacun ne change pas"]
    O1 --> M{"Deux types listés au moins ont un chiffre<br/>et seraient prêts à l'instant, décidés maintenant ?"}
    O2 --> M
    M -->|"oui"| M1["Ensemble : leurs changements comptés d'un coup,<br/>de la même façon, avec ce qu'ils supposent"]
    M -->|"non"| M2["Rien n'est dit de plusieurs à la fois"]
```

**Comment un changement atteint la mesure prévue.**

```mermaid
flowchart TD
    A["Un changement : tant d'unités ou de patients,<br/>comptés dans une mesure du site"] --> B{"La mesure prévue est-elle un compte,<br/>ou un rapport : un agrégat sur un autre ?"}
    B -->|"un compte"| C{"Est-ce la mesure où<br/>le changement est compté ?"}
    C -->|"oui"| C1["La valeur plus le changement,<br/>jamais sous zéro"]
    C -->|"non"| C0["Le changement ne l'atteint pas :<br/>elle est lue telle quelle"]
    B -->|"un rapport"| D{"La mesure du changement sélectionne-t-elle les mêmes objets,<br/>agrégés de la même façon, que le numérateur<br/>ou que le dénominateur du rapport ?"}
    D -->|"ni l'un ni l'autre"| C0
    D -->|"l'un des deux"| E["Le dénominateur, tel que le jumeau le relève maintenant :<br/>la mesure qui a cette sélection ; sinon le numérateur relevé<br/>divisé par le rapport relevé"]
    E --> E1{"Est-il lu, et reste-t-il au-dessus de zéro<br/>une fois le changement compté ?"}
    E1 -->|"non"| R["Refus motivé : aucun chiffre"]
    E1 -->|"oui"| F["Numérateur : le rapport prévu fois ce dénominateur.<br/>Le changement s'ajoute au numérateur, qui ne passe pas sous zéro,<br/>ou au dénominateur. Le rapport est refait de ses deux parties"]
```

**Règles.**
- **Un compte, pas un run.** Rien n'est simulé : aucun patient n'est routé, aucun séjour ne finit plus tôt. Le changement est compté à un instant, sur la prévision telle qu'elle est. Aucun modèle de langage n'y prend part : `GET /v1/ontology/:env/forecasts/options?unit=&metric=&at=` ne fait que lire et compter.
- **Le type dit dans quelle mesure sa taille est comptée** (`bounds.measure`, A14). Des unités de capacité sont ajoutées à cette mesure du site ; les patients d'un transfert ou d'une libération en sont retirés. Un type qui n'en nomme aucune n'est compté sur aucune prévision, et le dit. Cette mesure doit être un compte (`isCountMeasure`) : un décompte ou un total. Une moyenne, un plus bas, un plus haut ou un chiffre qui arrive déjà en moyenne ne prend pas de taille : le type n'a alors pas de chiffre, et dit pourquoi.
- **Rien n'est reconnu par son nom.** Le changement atteint la mesure prévue par les définitions du jumeau (D6) : la mesure du type est la mesure prévue elle-même, ou elle sélectionne les mêmes objets, agrégés de la même façon, que son numérateur ou que son dénominateur (`partOf`). Dix civières de plus atteignent l'occupation des civières parce que l'occupation est définie comme un total sur le total des civières, pas parce que les deux s'appellent « civières ». Sinon le type n'est pas compté sur cette prévision, et le dit.
- **Un rapport est refait de ses deux parties.** Le dénominateur est lu tel que le jumeau le relève maintenant, puisque rien ne le prévoit ; le numérateur est le rapport prévu fois ce dénominateur (divisé par 100 pour un pourcentage). Le changement s'ajoute à l'un ou à l'autre, et le rapport est refait. Un numérateur ne passe pas sous zéro : on ne retire pas plus de patients qu'il n'y en a. Un dénominateur qui tomberait à zéro ou moins, ou qu'aucun relevé ne donne, fait refuser le compte, avec la raison.
- **Aux trois valeurs de chaque pas.** Le changement est compté sur la valeur probable et sur les deux bouts de la fourchette du modèle : la fourchette d'un chiffre « après » est celle de la prévision, déplacée, pas un intervalle de plus.
- **La taille vient d'une fonction, ou des bornes.** Avec une fonction (`sizedBy`, A14), celle-ci est lancée à l'unité et pour l'instant demandés, et sa valeur est arrondie à l'entier du dessous : zéro, ou moins que le minimum du type, et le type n'a pas de chiffre ; plus que son maximum, et c'est le maximum. Une fonction qui rend une valeur par site donne celle du site de l'unité, retrouvé par son nom ; deux sites du même nom prennent la plus petite. Ce que la fonction a supposé est repris. Une fonction qui demande une autre entrée obligatoire que son site et ses heures ne peut pas être lancée ici. Sans fonction, la taille est le maximum que les bornes déclarent, et il est listé comme supposé (« 10 units, the most this type declares ») ; sans maximum, le type n'a pas de chiffre.
- **Un transfert va quelque part.** Il est compté vers une unité : parmi celles que lit A19 (les cinq unités les plus proches qui rapportent la mesure prévue), la plus proche où le type peut envoyer (`bounds.to` : aucune borne, ou l'unité, une unité au-dessus d'elle ou sous elle, ou le site que la carte montre pour elle) et qui a de la place pour au moins un patient à l'instant. Sa fonction, quand il en nomme une, est lancée à cette unité : un transfert se dimensionne là où les patients arrivent (A14). Sa taille ne dépasse jamais la place comptée là-bas : au-delà, la taille est cette place, et aucune fonction n'est plus nommée (`sizedBy` vide). L'unité est rendue (`to` : son nom, sa distance, la place comptée, sur sa prévision ou sur son relevé) et listée parmi ce que le chiffre suppose (« sent to Hôpital de Verdun (6 km), the nearest unit with room at that instant »), avec la place quand c'est elle qui borne (« 5 patients, the room counted there on its forecast ») : rien ne dit que les patients iraient là, c'est à une personne de le décider. Sans unité autour, sans unité où le type peut envoyer, ou sans place à aucune, le transfert n'a pas de chiffre et dit pourquoi : aucun patient n'est compté comme parti quand rien ne dit où. Les unités autour sont lues une seule fois par demande, et seulement quand un transfert est compté.
- **Deux transferts ne comptent pas la même place.** Un transfert listé après un autre est compté sur la place que le premier laisse : il va plus loin, ou n'a pas de chiffre (« has room left »). Un transfert sans chiffre ne prend aucune place.
- **Ce qui suit la prévision est relancé, pas recalculé à part.** Les lectures d'une formule sont enveloppées (`changedReads`) : le relevé d'une mesure changée et la prévision changée sont rendus à la place des originaux, et marqués (A15). Les formules sont celles de `followsOf` : une formule qui lit les civières voit dix civières de plus, une formule qui ne lit que l'occupation voit l'occupation changée. Une formule que l'action ne touche pas rend le même chiffre.
- **À temps, compté par le serveur.** `inTime` : le délai du type, en heures, tient dans le temps qui reste jusqu'à l'instant demandé. Sans délai déclaré, ce n'est ni oui ni non.
- **Ensemble.** Quand deux types au moins ont un chiffre et seraient prêts à temps, leurs changements sont comptés d'un coup (`together`), avec la liste de ce qu'ils supposent. Un type sans délai n'y entre pas.
- **Une demande peut nommer ce qui est listé.** `only=` donne des clés de types d'action, séparées par des virgules, 24 au plus. Seuls ces types reviennent dans la liste, dans l'ordre de la liste du projet, et « ensemble » ne compte que ceux-là. Tous les types sont comptés quand même : un transfert laissé hors de la liste prend toujours sa place à l'unité qui reçoit. Le chiffre d'une action est donc le même avec ou sans `only` : dans le détail d'une alerte, dans la fiche du site, et dans une décision enregistrée (A17). Une clé qui ne nomme aucun type du site ne liste rien. C'est ce que demande le détail d'une alerte dont la règle nomme les actions à lister (D5, D10).
- **Aucun classement.** Les types viennent dans l'ordre de la liste du projet. Rien ne dit lequel choisir : une personne décide.
- **Un type vaut à une unité par ses bornes**, comme sur la page Network (D10) : borné à aucun site, ou à l'unité, à une unité au-dessus d'elle ou sous elle. La route accepte aussi le site que la carte montre pour cette unité (`site`), quand c'est un autre objet du jumeau.
- **Un refus est une phrase, une panne reste une panne.** Un type qui ne peut pas être compté revient sans chiffre, avec la raison (`problem`). Une erreur du programme n'est pas déguisée en refus.
- **Ce qui manque.** C'est un compte à un instant : il ne dit pas ce que l'action ferait une heure plus tard, ni combien de temps elle tient. Le dénominateur d'un rapport est pris tel que relevé maintenant, pas tel qu'il serait à l'instant visé. Les patients d'un transfert sont retirés du site d'où ils partent et ne sont pas ajoutés à l'unité qui les reçoit : sa mesure prévue n'est pas refaite avec eux, seule sa place borne la taille. Cette unité est la plus proche qui a de la place, parmi cinq, à vol d'oiseau : ni un temps de trajet, ni ce qu'une personne choisirait, et la page ne permet pas d'en désigner une autre. Les patients d'une libération ne sont ajoutés nulle part. Une taille déclarée sans fonction est un maximum, pas ce qui est disponible. Un type nomme une seule mesure : s'il en change deux, une seule est comptée. Les chiffres « ensemble » additionnent les changements, sans savoir si les actions se gênent. Aucun coût n'est donné (A12). Ce compte n'enregistre rien : c'est une lecture. Retenir une action et l'enregistrer est une décision, qui refait ce compte (A17). L'analyste n'a pas cet outil.

**Code.** `backend/src/services/forecast-options.ts` (`partOf`, `changedReads`, `unitsAround`, `appliesAt`, `optionsOf`, `readOnly`, `ONLY_MOST`, `Receiver`, `SentTo`), `forecast-around.ts` (`aroundOf`), `function-types.ts` (`runFunction` et `RunAt`, `sizesIn`, `stepAt`, les marques `changedBy` et `changed` des lectures), `forecast-follows.ts` (`followsOf`), `action-types.ts` (`bounds.measure`), `twin-metrics.ts` (`isCountMeasure`), `analyst-actions.ts` (`twinOffer` : `measures`), route `backend/src/routes/forecast-models.ts` (`GET …/forecasts/options`, `placedOn`, `receiversOf`) ; `frontend/app/studio/command/forecast-options.ts` (`countedLines`, `changeText`, `optionTag`, `togetherTitle`, `namesText`, `optionsKey`), `SiteInspector.tsx`, `frontend/app/studio/forecast-models-api.ts` (`fetchForecastOptions`), `frontend/app/studio/manager/action-types.ts` (`measuresFor`).
**Tests.** `forecast-options.unit.test.ts` (un changement qui atteint une mesure par les définitions du jumeau, et jamais une moyenne ; compté sur le relevé et sur chaque pas, et sur rien d'autre ; un rapport sans mesure de son dénominateur ; un type qui vaut à une unité ; chaque type compté, sa taille, la mesure après, chaque formule relancée ; un transfert compté vers la plus proche qui a de la place, jamais pour plus que cette place, et sans chiffre quand il n'a nulle part où aller ; un transfert dimensionné là où les patients arrivent, et deux transferts qui ne comptent pas la même place ; une taille donnée par une fonction ; ce qui ne se compte pas, et pourquoi ; ensemble seulement ce qui est prêt à temps ; rien sans prévision à cet instant), `routes/forecast-models.unit.test.ts`, `action-types.unit.test.ts` ; `command/forecast-options.test.ts` (les lignes d'un compte, un chiffre inchangé, ce qu'une option change, d'où vient sa taille), `SiteInspector.test.tsx`, `manager/action-types.test.ts`, `manager/ActionTypes.test.tsx`, `forecast-models-api.test.ts` (l'adresse demandée, avec ou sans liste). La liste restreinte est testée dans `forecast-options.unit.test.ts` (seuls les types nommés sont listés, le total ne compte aucun autre, le chiffre d'une action ne change pas) et dans `routes/forecast-models.unit.test.ts` (ce que `only` accepte).

## A17. Décision prise sur une prévision

**But.** Garder ce qu'une personne a retenu avant un pic prévu, et ce qu'elle en attendait. La page Network compte ce que chaque action déclarée changerait à la prévision d'un site (A16). Il manquait le dernier geste : dire « on fait ça », garder les chiffres de ce jour-là, et les relire plus tard à côté de ce que le jumeau a relevé. Ce n'est pas la décision d'une option testée (A9) : rien n'a été simulé. Les deux sont gardées dans deux tables, pour qu'un compte ne soit jamais lu comme un run.

```mermaid
flowchart TD
    A["POST /forecasts/decisions : une unité, une mesure, un instant,<br/>la clé d'un type d'action, et l'heure où la prévision<br/>à l'écran a été faite. Aucun chiffre"] --> B["Le serveur refait le compte de A16<br/>pour cette unité, cette mesure et cet instant"]
    B --> C{"Un modèle montré prévoit-il cette mesure,<br/>avec un pas à cet instant ?"}
    C -->|"non"| R1["Refus : rien n'a été compté"]
    C -->|"oui"| D{"La prévision est-elle celle que la personne a vue :<br/>faite à la même heure ?"}
    D -->|"non : le modèle a prévu de nouveau"| R2["Refus : la page relit les chiffres"]
    D -->|"oui"| E{"Le pas qui contient l'instant<br/>est-il terminé ?"}
    E -->|"oui"| R3["Refus : l'instant est passé"]
    E -->|"non"| F{"Le type d'action vaut-il à cette unité ?"}
    F -->|"non"| R4["Refus : il n'y est pas listé"]
    F -->|"oui"| G{"Le compte lui donne-t-il un chiffre ?"}
    G -->|"non"| R5["Refus, avec la raison du compte"]
    G -->|"oui"| H{"Déclare-t-il un délai, et serait-il prêt<br/>à cet instant s'il était décidé maintenant ?"}
    H -->|"non"| R6["Refus : sans délai, ou trop tard"]
    H -->|"oui"| I{"Cette action est-elle déjà enregistrée<br/>pour cet instant sur cette prévision ?"}
    I -->|"oui"| R7["Refus : elle ne s'enregistre qu'une fois"]
    I -->|"non"| J["Une ligne : l'unité, la mesure, le début du pas visé,<br/>le modèle et l'heure de sa prévision, l'action, son délai,<br/>qui peut l'approuver, qui a décidé, et ce que le serveur a compté :<br/>la prévision sans action, et avec l'action retenue"]
    J --> K["Journal d'audit : forecast_decision.record"]
    K --> L["GET /forecasts/decisions?unit= :<br/>les 20 dernières décisions de l'unité"]
    L --> M{"L'instant visé est-il venu ?"}
    M -->|"non"| M1["Rien à côté : pas encore mesuré"]
    M -->|"oui"| N{"Le jumeau a-t-il gardé un relevé de cette mesure,<br/>écrit à cet instant ou avant (D11) ?"}
    N -->|"non"| N1["Rien à côté : aucun relevé gardé"]
    N -->|"oui"| N2["Le dernier relevé écrit avant l'instant, avec son heure,<br/>posé à côté de ce qui était attendu. Jamais soustrait"]
```

**Règles.**
- **Une décision sur un compte, pas sur un run.** `app.forecast_decision` garde une action comptée sur une prévision à un instant ; `app.decision` (A9) garde une option que le moteur a testée. Les deux ne disent pas la même chose et ne se lisent pas l'une pour l'autre.
- **Aucun chiffre ne vient du navigateur.** `POST /v1/ontology/:env/forecasts/decisions` reçoit une unité, une mesure, un instant, la clé d'un type d'action et `issuedAt`, l'heure où la prévision à l'écran a été faite. Le serveur refait le compte (`optionsOf`, A16) et garde ce qu'il trouve : la prévision telle que le modèle la donne avec ce qui en découle (`counted.before`), et l'action avec sa taille, d'où elle vient, ce qui est supposé, la mesure prévue avec elle et ce qui en découle avec elle (`counted.option`).
- **On enregistre ce que la personne a vu.** Si le modèle a prévu de nouveau depuis, l'heure de sa prévision n'est plus celle que la page nomme : la décision est refusée (409, `FORECAST_MADE_AGAIN`), et la page relit les chiffres. On ne garde pas des chiffres que personne n'a eus sous les yeux.
- **Seule une action comptée et prête à temps s'enregistre.** Un type qui ne vaut pas à l'unité, qui n'a pas de chiffre, qui ne déclare aucun délai ou qui serait prêt après l'instant s'il était décidé maintenant est refusé, avec la raison. Celle d'une action sans chiffre est celle du compte.
- **Avant l'instant, ou pendant son pas.** Une décision se prend pour un pas de la prévision qui n'est pas terminé. Une fois ce pas fini, elle est refusée.
- **Une fois par instant et par prévision.** La même action, pour le même instant, sur la même prévision, ne s'enregistre qu'une fois : un index unique refuse le double clic et deux personnes au même moment (409, `ALREADY_DECIDED`). Quand le modèle a prévu de nouveau, les chiffres ne sont plus les mêmes : retenir la même action sur la nouvelle prévision est une nouvelle décision.
- **L'instant gardé est le début du pas.** `aimedAt` est le début du pas de la prévision qui contient l'instant demandé, et `stepSeconds` sa durée : une heure ou un jour.
- **La ligne se suffit.** Elle garde les noms tels qu'ils étaient : celui de l'unité, celui de la mesure et son unité, celui de l'action, qui peut l'approuver et son délai en heures. Elle reste lisible si l'un d'eux change ou disparaît.
- **`readyAt` est la décision plus le délai.** L'heure où l'action serait prête, comptée depuis l'heure où la décision a été enregistrée.
- **Ce qui a été mesuré est posé à côté, jamais soustrait.** `measured` est le relevé en vigueur quand l'instant est venu : le dernier que le jumeau a écrit pour cette mesure à cette unité, à cet instant ou avant (D11), avec l'heure où il a été écrit. Il n'est lu qu'une fois l'instant venu. Un relevé peut dire que la mesure n'avait pas de valeur ; sans relevé gardé, il n'y a rien. Aucun écart n'est calculé : un changement mesuré après une décision n'est pas son effet.
- **Une personne décide, et rien n'est déclenché.** La route demande un compte connecté, garde qui a décidé et écrit une ligne au journal d'audit. Aucun modèle de langage n'y prend part. Rien n'est envoyé aux systèmes de l'établissement, et une décision n'est jamais modifiée.
- **Ce qui manque.** Une décision ne s'annule pas et ne dit pas si l'action a été faite. Elle n'est reliée ni aux décisions de la page Scenarios (A9), ni à un signal, ni à un coût (A12). La personne qui peut approuver est un texte : rien n'attend son accord. La route accepte une note, que l'écran ne propose pas encore. Ce qui est posé à côté est le relevé en vigueur au début du pas, pas une moyenne sur le pas, et il vaut ce que vaut le relevé (D7). La liste rend les 20 dernières décisions d'une unité, pas plus. L'analyste n'a pas d'outil pour les lire.

**Code.** `backend/src/services/forecast-decisions.ts` (`draftForecastDecision`, `insertForecastDecision`, `listForecastDecisions`), `forecast-options.ts` (`optionsOf`), `function-types.ts` (`stepAt`), route `backend/src/routes/forecast-models.ts` (`POST` et `GET …/forecasts/decisions`), migration `backend/scripts/migrations/077_forecast_decision.sql` ; `frontend/app/studio/command/forecast-decisions.ts` (`decisionSaid`, `decidedFor`, `refusalOf`, `timelinePlan`, `decisionLanes`), `SiteInspector.tsx`, `NetworkTimeline.tsx`, `NetworkTwinView.tsx`, `frontend/app/studio/forecast-models-api.ts` (`fetchForecastDecisions`, `recordForecastDecision`).
**Tests.** `forecast-decisions.unit.test.ts` (ce qui est gardé est ce que le serveur a compté ; une prévision refaite ; rien de compté ; une action sans chiffre, sans délai ou trop tard ; un pas terminé ; une seule fois par instant et par prévision ; ce que le jumeau relevait, lu une fois l'instant venu), `routes/forecast-models.unit.test.ts` (la décision nomme, et n'envoie aucun chiffre) ; `command/forecast-decisions.test.ts` (les phrases d'une décision, mesuré à côté d'attendu, un refus dans les mots du serveur), `SiteInspector.test.tsx`, `NetworkTimeline.test.tsx`.

## A18. Scénario compté sur une prévision

**But.** Comparer plusieurs façons de répondre à un pic prévu. A16 compte chaque action déclarée seule, à un instant. Une personne veut poser côte à côte « détourner les ambulances et ouvrir des civières » et « les deux, plus des patients montés à l'étage ». Un scénario est cela : un ensemble d'actions qu'elle a choisies, comptées ensemble. C'est le même compte qu'A16, avec le temps en plus : une action ne change rien avant d'être prête. Ce n'est pas un run du moteur, et aucun modèle de langage n'y prend part.

```mermaid
flowchart TD
    A["GET /forecasts/options avec sets :<br/>des ensembles de clés d'actions, un par scénario.<br/>Aucun chiffre"] --> B["Le compte de A16 : chaque action seule,<br/>sa taille, son délai, son chiffre ou la raison"]
    B --> C{"Un modèle montré prévoit-il la mesure<br/>à cet instant ?"}
    C -->|"non"| R1["Aucun scénario compté : la raison est dite"]
    C -->|"oui"| D["Pour chaque scénario, chaque action demandée"]
    D --> E{"Est-elle dans la liste, avec un chiffre ?"}
    E -->|"non"| L1["Laissée de côté, avec la raison du compte"]
    E -->|"oui"| F{"Déclare-t-elle un délai, et serait-elle prête<br/>à l'instant si elle était décidée maintenant ?"}
    F -->|"non"| L2["Laissée de côté : sans délai, ou trop tard"]
    F -->|"oui"| G["Comptée : son changement s'ajoute aux autres"]
    G --> H{"Reste-t-il au moins une action comptée ?"}
    H -->|"non"| R2["Pas de chiffre propre :<br/>le scénario est la prévision elle-même"]
    H -->|"oui"| I["À l'instant visé : la mesure prévue avec toutes les actions comptées,<br/>à la valeur probable et aux deux bouts de la fourchette,<br/>et chaque formule qui en découle, refaite"]
    H -->|"oui"| J["Pas à pas, du pas en cours à la fin de la prévision :<br/>à chaque pas, seules les actions déjà prêtes sont comptées"]
    I --> K["Réponse : comptées, laissées de côté, après,<br/>ce qui en découle, ce qui est supposé, les pas"]
    J --> K
```

**Règles.**
- **Le même compte qu'A16.** Chaque action garde la taille qu'A16 lui a trouvée, et son changement atteint la mesure prévue par les définitions du jumeau (`changedReads`). Les changements de plusieurs actions s'additionnent : aucune n'est comptée sur l'effet d'une autre.
- **Seule une action comptée et prête à temps entre dans un scénario.** Une action sans chiffre, sans délai déclaré, qui arriverait après l'instant ou qui n'est pas dans la liste du projet est laissée de côté (`left`), avec la raison. Elle n'est jamais comptée au jugé.
- **Une action ne change rien avant d'être prête.** `steps` donne la prévision pas à pas, du pas en cours jusqu'au dernier : à chaque pas, la valeur du modèle (`before`) et la valeur avec les actions prêtes au début de ce pas si elles étaient décidées maintenant (`after`, `ready`). Un pas que le modèle a laissé sans valeur n'est pas comblé.
- **À l'instant visé, tout est compté.** `after` est la mesure prévue avec toutes les actions comptées, à la valeur probable et aux deux bouts de la fourchette du modèle ; `follows` refait chaque formule qui découle de la prévision (A15) ; `assumed` redit ce que les tailles supposent.
- **Un scénario vide est la prévision.** Sans action comptée, `after` est nul et `steps` est vide : il n'y a pas de chiffre propre à donner.
- **Un refus se dit.** Un changement qui ne laisserait rien sur quoi compter la mesure est refusé en mots (`problem`), pas par une erreur.
- **Bornes.** Six scénarios par demande, douze actions par scénario. `sets` s'écrit `a,b|a,b,c` ; un ensemble vide est un scénario sans action.
- **Ni classé, ni gardé.** Les scénarios sortent dans l'ordre demandé, et le serveur n'en garde aucun. Ce qu'une personne retient est une décision, enregistrée action par action (A17).
- **Ce qui manque.** Rien n'est simulé : aucun patient n'est orienté, aucun séjour ne finit plus tôt. Ce sur quoi une mesure est comptée est lu tel que relevé maintenant, à chaque pas. La taille d'une action est celle de l'instant visé, la même à chaque pas. Un transfert est compté vers l'unité la plus proche qui a de la place à l'instant visé (A16) : cette unité est la même à chaque pas, et sa propre mesure n'est pas refaite. Le personnel, les stocks et les lits d'étage ne sont pas dans le jumeau : aucun scénario ne les compte.

**Code.** `backend/src/services/forecast-scenario.ts` (`scenarioOf`, `readSets`), `forecast-options.ts` (`optionsOf`, `changedReads`), `forecast-follows.ts` (`followsOf`), route `backend/src/routes/forecast-models.ts` (`GET …/forecasts/options`, paramètre `sets`) ; `frontend/app/studio/forecast-models-api.ts` (`fetchForecastOptions`, `CountedScenario`).
**Tests.** `forecast-options.unit.test.ts` (les ensembles lus ; les actions comptées ensemble, chacune depuis le pas où elle serait prête ; ce qui est laissé de côté et pourquoi ; un scénario vide ; un changement refusé en mots), `routes/forecast-models.unit.test.ts` (`sets` : des clés, des virgules et des barres, en nombre borné).

## A19. Autour d'un site, à l'heure d'une prévision

**But.** Dire où il reste de la place quand une prévision annonce qu'un site va déborder. Une urgence est prévue à 250 % à 15 h : la question suivante est « et autour, à cette heure-là ? ». Ce calcul lit, pour l'unité demandée et pour les unités les plus proches qui rapportent la même mesure, la mesure telle que le jumeau la relève, ce qu'un modèle montré prévoit pour l'instant, et la place que cela laisse. C'est un compte sur des relevés et sur des prévisions déjà figées : aucun modèle de langage n'y prend part, et rien n'est simulé.

```mermaid
flowchart TD
    A["GET /forecasts/around :<br/>une unité, une mesure, un instant (ou maintenant)"] --> B["Les unités placées comme la carte les place :<br/>un site qui compte une seule unité est la place de cette unité"]
    B --> C{"L'unité demandée a-t-elle une place ?"}
    C -->|"non"| C1["Pas de voisins : placed = false.<br/>Ses propres chiffres sont lus quand même"]
    C -->|"oui"| D["Les 5 unités les plus proches, à vol d'oiseau,<br/>parmi celles qui rapportent la mesure"]
    D --> E["Pour l'unité et pour chaque voisine :<br/>le relevé du jumeau, et son âge"]
    C1 --> E
    E --> F{"Un instant est-il demandé, et un modèle montré<br/>prévoit-il la mesure pour cet instant ?"}
    F -->|"oui"| G["ahead : la valeur probable et les deux bouts de la fourchette"]
    F -->|"non"| H["ahead = null : rien n'est étiré jusqu'à l'instant"]
    G --> I{"La mesure est-elle un rapport,<br/>et ce sur quoi elle est comptée se lit-il ?"}
    H --> I
    I -->|"non"| J["Pas de place chiffrée : la raison est écrite (why)"]
    I -->|"oui"| K["room : les unités entières qui restent avant que<br/>ce sur quoi la mesure est comptée soit plein,<br/>sur la prévision s'il y en a une, sinon sur le relevé (roomOn)"]
    J --> L["Réponse : here, units du plus proche au plus loin,<br/>withRoom : combien de voisines ont de la place pour au moins un"]
    K --> L
```

**Règles.**
- **Les voisines sont les plus proches qui rapportent la mesure.** Cinq au plus, à vol d'oiseau, placées comme la carte du réseau les place (c'est le placement de A13) : un site qui compte une seule unité est la place de cette unité. Une unité qui ne rapporte pas la mesure n'est pas une voisine pour elle, si proche soit-elle. Une unité sans place n'a pas de voisines, et le résultat le dit (`placed`).
- **Relevé et prévu restent distincts.** `now` est le relevé du jumeau, avec son âge. `ahead` est ce qu'un modèle montré (C6) prévoit pour l'instant : la valeur probable et les deux bouts de sa fourchette, avec le nom du modèle et le moment où la prévision a été faite. Une prévision qui n'atteint pas l'instant n'est pas étirée jusqu'à lui.
- **La place se compte sur ce dont la mesure est un rapport.** Une occupation est un compte sur un autre. La place est ce qui reste de ce sur quoi elle est comptée (les civières en service), en unités entières : une fraction de civière n'est pas de la place. Au-delà du plein il n'y en a pas, et jamais moins que zéro. Ce sur quoi la mesure est comptée se lit comme dans A16 : la mesure du jumeau qui le relève ou, s'il n'y en a pas, ce dont elle est comptée divisé par le rapport.
- **Sur la prévision quand il y en a une, sinon sur le relevé.** `roomOn` dit lequel : `forecast` ou `measured`. Demandé sans instant, le calcul parle de maintenant : aucune prévision n'est lue, et la place est comptée sur les relevés.
- **Pas de chiffre là où il n'y en a pas.** Une mesure qui est un seul compte n'est la part de rien : pas de place. De même si le jumeau ne définit pas la mesure, ou si rien ne relève ce sur quoi elle est comptée. La raison est écrite (`why`), et rien n'est mis à la place.
- **Un ordre de lecture, pas un classement.** Les unités viennent de la plus proche à la plus lointaine, quelle que soit leur place. `withRoom` compte celles qui ont de la place pour au moins un ; il ne dit pas où envoyer qui que ce soit.
- **Le compte d'un transfert s'en sert.** Pour chiffrer un transfert sur une prévision, A16 lit ces mêmes unités et le compte vers la plus proche qui a de la place, sans dépasser cette place. C'est une supposition du compte, dite comme telle, pas une consigne.
- **Ce qui manque.** Une distance est une ligne droite entre deux places sur la carte, pas un temps de trajet. Ce sur quoi une mesure est comptée n'est prévu par aucun modèle : il est lu tel que relevé maintenant, même pour un instant à venir. La place ne tient compte ni du personnel, ni des lits d'étage, ni de ce qu'une autre unité y enverrait à la même heure. Aucun transfert n'est planifié : la place n'est pas réservée, et celle qu'un transfert compté prendrait (A16) n'en est pas retirée ici. La place n'est comptée que sur la valeur probable, pas sur les bouts de la fourchette.

**Code.** `backend/src/services/forecast-around.ts` (`aroundOf`, `AROUND_MOST`), `forecast-options.ts` (`countedOver`, `partsOf`), `investigation.ts` (`nearestTo`), route `backend/src/routes/forecast-models.ts` (`GET …/forecasts/around`) ; `frontend/app/studio/forecast-models-api.ts` (`fetchForecastAround`, `ForecastAround`).
**Tests.** `forecast-around.unit.test.ts` (les plus proches qui rapportent la mesure, dans l'ordre ; la place sur la prévision, en unités entières ; sur le relevé quand rien ne prévoit ; jamais sous zéro ; un produit entier qui ne se perd pas ; ce sur quoi la mesure est comptée retrouvé de ses deux autres relevés ; pas de chiffre et la raison ; une unité sans place ; demandé pour maintenant ; une prévision qui n'atteint pas l'instant), `routes/forecast-models.unit.test.ts` (une unité, une mesure, un instant ou maintenant).

## A20. Alerte levée d'avance

**But.** Donner des heures de préavis. Une règle d'alerte ne regardait que la mesure : l'alerte s'ouvrait une fois le seuil franchi. Une règle peut maintenant regarder aussi ce qu'un modèle montré prévoit. Quand la valeur probable d'une unité passe le seuil dans assez d'heures, une alerte est levée d'avance : une prévision, dite comme telle sur chaque écran, gardée dans sa propre table, jamais comptée parmi les alertes mesurées, et qui ne lève aucun signal. C'est une comparaison faite par le programme sur une prévision déjà figée : aucun modèle de langage n'y prend part.

```mermaid
flowchart TD
    A["Évaluateur (D5), après les alertes mesurées :<br/>une fois par minute et par projet"] --> B{"Une règle regarde-t-elle d'avance,<br/>ou une alerte levée d'avance tient-elle encore ?"}
    B -->|"non"| B1["Rien n'est lu"]
    B -->|"oui"| C["Pour chaque mesure qu'une telle règle surveille :<br/>les prévisions qu'un écran peut montrer (C6), une par unité"]
    C --> D["Chaque règle, chaque unité prévue<br/>que l'arbre du jumeau nomme"]
    D --> E{"La règle regarde-t-elle d'avance<br/>ce type d'unité ?"}
    E -->|"non"| Q1["Rien d'avance : rule"]
    E -->|"oui"| F{"La mesure relevée passe-t-elle<br/>déjà le seuil ?"}
    F -->|"oui"| Q2["Rien d'avance : measured.<br/>L'alerte mesurée de la règle prend le relais (D5)"]
    F -->|"non"| G{"Un modèle montré prévoit-il<br/>la mesure à cette unité ?"}
    G -->|"non"| Q3["Rien d'avance : not_shown"]
    G -->|"oui"| H{"Parmi les pas qui ne sont pas finis,<br/>la valeur probable passe-t-elle le seuil ?"}
    H -->|"non"| Q4["Rien d'avance : cleared"]
    H -->|"oui"| I["Le franchissement : le début du premier de ces pas,<br/>sa valeur probable et les deux bouts de sa fourchette"]
    I --> J{"Une alerte tient-elle déjà cette unité<br/>et cette règle, ouverte ou écartée ?"}
    J -->|"oui"| K["Elle suit la prévision : heure, valeurs, modèle, message.<br/>Rien de nouveau n'est ouvert"]
    J -->|"non"| L{"Le franchissement est-il à au moins<br/>le préavis que la règle demande ?"}
    L -->|"non"| L1["Rien n'est ouvert"]
    L -->|"oui"| M["Alerte levée d'avance, ouverte.<br/>Son message commence par « Forecast: »"]
    Q1 --> N["Une alerte qui tenait et ne tient plus se termine,<br/>avec sa raison : measured, cleared, not_shown ou rule"]
    Q2 --> N
    Q3 --> N
    Q4 --> N
    M --> O["Fil d'alertes : la liste ahead,<br/>à part de alerts et hors de counts"]
    K --> O
    O --> P["Toutes les pages : pastille « 2 ahead »,<br/>bandeau « New · Raised ahead ».<br/>Network : groupe « Raised ahead », et le détail de l'alerte"]
    P -->|"une personne clique « Dismiss this alert »"| R["Écartée : elle quitte la liste, reste au dossier,<br/>et suit la prévision tant qu'elle passe le seuil"]
```

**Règles.**
- **Une règle dit ce qu'elle regarde.** La mesure telle que relevée (`as_measured`, vrai pour toute règle qui existait déjà), la prévision d'un modèle montré avec un préavis en heures entières, de 1 à 336 (`ahead_hours`), ou les deux. Une règle qui ne regarde rien est refusée, par l'API et par la base. Une règle qui ne regarde que la prévision n'ouvre aucune alerte mesurée (D5).
- **Le franchissement est le premier pas dont la valeur probable passe le seuil.** Parmi les pas de la prévision qui ne sont pas finis, comparés avec l'opérateur de la règle. La fourchette est donnée avec l'alerte et n'en ouvre pas : un bout haut au-delà du seuil ne suffit pas. Un pas auquel il manque une valeur est laissé de côté, et rien n'est interpolé.
- **Seulement ce qui est montré.** Les prévisions lues sont celles que la règle d'affichage laisse passer (C6) : un modèle encore à l'essai, ou qui ne bat pas ses deux règles de référence, ne lève rien. Une alerte se termine quand son modèle cesse d'être montré.
- **Elle s'ouvre avec le préavis demandé, et tient ensuite.** Une alerte ne s'ouvre que si le franchissement est à au moins le nombre d'heures que la règle demande. Une fois ouverte, elle tient tant que la prévision passe le seuil devant, si proche soit-il : une alerte qui se fermerait trois heures avant le franchissement parce qu'il n'est plus « à six heures » serait le contraire de ce à quoi elle sert. Elle suit la prévision : l'heure, les valeurs et le modèle sont ceux de la dernière prévision lue. Le préavis qu'elle a donné à l'ouverture (`notice_hours`) ne bouge pas.
- **La mesure parle en premier.** Dès que la mesure relevée passe elle-même le seuil, plus rien n'est « d'avance » : l'alerte levée d'avance se termine, et l'alerte mesurée de la même règle prend le relais si la règle regarde la mesure. Une unité déjà au-delà de son seuil n'a donc jamais d'alerte levée d'avance pour cette règle.
- **Jamais comptée comme une mesure.** Elle est gardée dans sa propre table (`app.twin_alert_ahead`), pas avec les alertes mesurées. Le nombre d'alertes ouvertes, les anneaux de la carte, les signaux et leurs parts de faux positifs lisent l'autre table et ne peuvent pas la compter. Le fil d'alertes la donne dans une liste à part (`ahead`), hors de `counts`. Chaque alerte y nomme sa règle (`ruleId`) : la page Network y lit les types d'action que cette règle donne à lister (D5). Son message est celui de la règle, rempli avec la valeur prévue, et commence par « Forecast: ».
- **Elle ne lève aucun signal.** Le pont (D5) ne la lit pas : pas de signal, pas de workflow, pas de retest. Elle se lit sur la page Network, où une personne décide quoi faire avant l'heure dite.
- **Quatre façons de se terminer, écrites.** `measured` : la mesure a passé le seuil. `cleared` : la prévision ne le passe plus sur ce qui lui reste. `not_shown` : plus aucun modèle montré ne prévoit la mesure à cette unité. `rule` : la règle ne regarde plus d'avance, ou ne couvre plus ce type d'unité. Si la prévision repasse le seuil ensuite, c'est un nouvel épisode : une nouvelle alerte, ouverte avec le préavis demandé. Supprimer une règle emporte les alertes qu'elle a levées d'avance.
- **Écarter est le geste d'une personne.** « Dismiss this alert » dit « vu ». L'alerte quitte la liste et reste au dossier comme écartée tant que la prévision passe le seuil : l'évaluateur la rafraîchit au lieu d'en ouvrir une autre. Cela ne dit rien de la mesure : si le seuil est ensuite franchi pour de bon, l'alerte mesurée s'ouvre comme elle l'aurait fait. Le geste est écrit au journal d'audit.
- **Comptées par règle, à part des signaux.** `GET /v1/ontology/:env/twin/alert-rules` donne pour chaque règle ce que sont devenues les alertes qu'elle a levées d'avance (`ahead`) : combien levées, combien ouvertes, combien écartées par une personne pendant que la prévision passe encore le seuil, combien terminées, et pour celles-là la raison (`endedAs` : `measured`, `cleared`, `notShown`, `rule`). Chaque alerte est comptée dans un seul état. Ce compte lit la table des alertes levées d'avance et aucune autre : il n'entre pas dans celui des signaux (D5), et aucune part de faux positifs n'en est tirée. Une alerte terminée parce que la prévision ne passait plus le seuil est dite comme telle, jamais comme une fausse alerte : rien ne dit si la prévision se trompait ou si quelque chose a été fait à temps. Une règle supprimée emporte ses alertes levées d'avance, et leur compte avec elles. La page Rules l'écrit sur la carte de la règle, sous ses signaux.
- **Une fois par minute.** Une prévision change quand un modèle tourne, une fois l'heure au plus : la relire toutes les cinq secondes serait du gaspillage. Le regard d'avance suit l'évaluation des alertes mesurées et reçoit ce qu'elle vient de lire (les règles, les mesures, les types et les noms des unités) : les deux parlent du même instant. S'il échoue, l'évaluation mesurée n'en souffre pas, et l'échec est écrit au journal du service.
- **À l'écran, sur toutes les pages.** La pastille du cadre écrit « 2 ahead » en `scenario`, à côté du nombre d'alertes ouvertes et jamais dedans ; elle s'affiche même quand rien n'est mesuré au-delà d'un seuil. Sa liste commence par un groupe « Raised ahead · a forecast, not a measure » : le message, puis « Forecast, not a measure: likely past its threshold at 15:00, in 6 h · Chronos-2 », un lien « Network » et un lien « Open unit ». Une alerte levée d'avance qui s'ouvre pendant qu'un écran regarde est annoncée par le bandeau, « New · Raised ahead », dans la couleur d'une prévision et jamais dans le rouge ou le jaune d'une mesure. Ce qu'en fait la page Network est décrit en D10, et une règle se règle sous Ontology › Rules, dans la partie « Looked at » de son formulaire. La liste des règles y marque d'une étiquette `scenario`, « Also ahead » ou « Ahead only », celle qui regarde une prévision.
- **Ce qui manque.** Une alerte levée d'avance n'est ni sur la page Units, ni sur la fiche d'une unité, ni sur la fiche de situation, ni dans les outils de l'analyste, et la carte ne marque pas le site qui en porte une. Sa valeur est la valeur probable au premier pas qui passe le seuil, pas celle du pic : le pic se lit dans le volet « Ahead · forecast ». Un franchissement annoncé loin devant peut ne jamais arriver : la part des alertes levées d'avance qui ne se sont pas réalisées n'est pas comptée. Une gravité relevée ne rouvre pas une alerte écartée. Une règle qui cesse de regarder la mesure laisse ouvertes les alertes mesurées qu'elle avait levées, comme une règle supprimée. Le préavis est un nombre d'heures compté depuis maintenant : il ne connaît ni l'heure du jour ni le prochain quart.

**Code.** `backend/src/services/alert-ahead.ts` (`crossingOf`, `lookAhead`, `evaluateAhead`, `listOpenAhead`, `dismissAhead`, `aheadOutcomes`, `AHEAD_EVERY_MS`), `twin.ts` (`checkLooksAt`, `createAlertRule`, `updateAlertRule`, `evaluateAlerts`), `twin-alert-scheduler.ts` (`aheadIsDue`, `evaluateProject`, `alertsToResolve`), `alert-feed.ts` (`feedFrom`, `readAlertFeed`), `forecast-trial.ts` (`shownForecastsOfMetric`), routes `PATCH /v1/ontology/:env/twin/alerts-ahead/:id`, `POST` et `PATCH /v1/ontology/:env/twin/alert-rules` et `GET /v1/ontology/:env/alerts/feed` dans `backend/src/routes/twin.ts`, migration `078_alert_ahead.sql` ; `frontend/lib/platform-api.ts` (`FeedAhead`, `dismissAheadAlert`), `frontend/app/studio/alert-feed-state.ts` (`freshAhead`, `crossesText`, `aheadSaid`, `aheadHref`), `AlertBanner.tsx`, `command/alert-detail.ts` (`alertsTab`, `aheadAsAlert`, `listedBy`, `crossesWhen`, `aheadHead`, `aheadLine`), `command/AlertsList.tsx`, `command/AlertDetail.tsx`, `command/NetworkTwinView.tsx`, `manager/AlertRules.tsx` (la page Rules de l'ontologie), `manager/alert-rules.ts` (`lookedAt`, `aheadTag`, `lookedAtDraft`, `ruleBody`, `ruleAheadLines`).
**Tests.** `alert-ahead.unit.test.ts` (le franchissement : le premier pas qui passe le seuil, les pas finis et les valeurs manquantes laissés de côté ; ce qui fait qu'il n'y a rien d'avance, dans l'ordre ; l'ouverture avec le préavis, l'alerte qui suit la prévision, celle qui est écartée, les quatre fins ; le fil et l'écart ; une règle qui ne regarde rien ; le compte, par règle, de ce qu'elles sont devenues), `alert-feed.unit.test.ts` (la liste à part, hors des comptes ; une règle qui ne regarde que la prévision n'ouvre rien de mesuré), `twin-alert-scheduler.unit.test.ts` (une fois par minute et par projet ; les alertes mesurées d'une règle qui ne regarde plus la mesure restent ouvertes) ; `alert-feed-state.test.ts` (ce qui est annoncé, l'heure du franchissement, le lien vers Network), `AlertBanner.test.tsx` (la pastille, le groupe, le bandeau), `command/alert-detail.test.ts`, `command/AlertsList.test.tsx`, `command/AlertDetail.test.tsx`, `manager/alert-rules.test.ts` (ce qu'une règle regarde, son étiquette, ce que le formulaire refuse, et ce que sont devenues ses alertes levées d'avance), `manager/AlertRules.test.tsx` (la liste des règles, le formulaire, ce qui est envoyé).

---

# B. Jumeau et moteur de simulation

## B1. Export du jumeau

**But.** Mettre le jumeau dans la forme que lit le moteur. Le moteur est en Python et l'ontologie en Postgres : ce qui traverse est une charge utile, pas une connexion. Rien ici ne reconnaît un nom de type ou de lien : tout est déclaré (rôle du type, comportement du lien, mécanique de la propriété).

```mermaid
flowchart TD
    A["Arbre des unités, instances, liens, types"] --> B{"Plafond de lecture atteint ?"}
    B -->|"oui"| B1["Manque signalé : jumeau tronqué"]
    B --> C["Objets rattachés à une unité<br/>dont le type déclare un rôle"]
    C --> D["Par unité et par type : capacité totale,<br/>libre = totale moins en usage"]
    D --> E{"Rôle du type"}
    E -->|"demande"| F["Patients déjà présents"]
    E -->|"espace, personnel, matériel, systèmes"| G["Ressource qui permet une activité"]
    A --> H["Liens ni hiérarchiques ni de placement : routes"]
    A --> I{"Un type déclare une taille de population ?"}
    I -->|"oui"| J["Territoires déclarés,<br/>servis par les unités qui leur sont liées"]
    I -->|"non"| K["Un territoire par lieu, de taille zéro"]
    A --> L["Instances dont le type lie une mécanique :<br/>modèle de soins, transitions, liste de prix"]
    C --> C2{"Un objet sans rôle, rattaché à une unité,<br/>est-il une ligne de prix ?"}
    C2 -->|"oui"| C3["La ligne sort avec les sites qu'elle tarife (priced_at).<br/>Elle n'est de la capacité nulle part"]
    C2 -->|"non"| C4["Type sans rôle : nommé parmi les manques"]
    C3 --> M
    F --> M["Export : sites, objets, types, territoires, routes"]
    G --> M
    H --> M
    J --> M
    K --> M
    L --> M
    M --> N["Liste de ce qui manque, nommé"]
    M --> O{"Une unité sans capacité<br/>rattachée directement ?"}
    O -->|"et rien sous elle n'en porte"| N
    O -->|"mais une de ses sous-unités en porte,<br/>à n'importe quelle profondeur"| P["Note sur la forme de l'arbre,<br/>à part de la liste des manques"]
```

**Règles.** Seul ce qui est rattaché à une unité elle-même compte pour elle (`facilitiesFrom`) : les services d'un hôpital sont des sites à part entière, et leurs lits sont les leurs. C'est la différence avec la page des unités, qui additionne tout ce qui est sous une unité (D6, D9). Une unité peut donc sortir sans capacité pour deux raisons qui n'ont rien à voir, et l'export les sépare (`capacityFindings`). Si une de ses sous-unités porte de la capacité, c'est la forme de l'arbre : un établissement dont tous les lits sont dans ses installations. L'export le note à part (`structure`, code `CAPACITY_IN_SUBUNITS`), jamais parmi les manques, et la page de l'unité montre cette capacité. Si rien sous elle n'en porte, c'est un manque (`FACILITY_WITHOUT_RESOURCES`), et la page n'en montre aucune. « Sous » a ici le sens de la page des unités : les deux lectures parcourent l'arbre avec la même fonction (`buildDescendantMap`). Un lit déjà occupé n'est pas de la capacité libre. Un territoire sans chiffre de population apparaît quand même, à zéro, dans la liste des manques. Une route n'a pas de débit dans l'ontologie : elle sort à zéro, et c'est signalé. Le plafond de lecture est `ROLLUP_INSTANCE_CAP` ; l'atteindre se dit, parce que tout le reste serait une sous-estimation silencieuse. Une ligne de prix voyage comme les autres objets dont le type lie une mécanique : avec ses propriétés, et la liste des unités auxquelles elle est rattachée (`priced_at`), qui dit quels sites elle tarife. Elle n'est comptée comme capacité nulle part, et son type ne figure pas parmi les types sans rôle. Une liste de prix n'est pas un modèle de soins : un jumeau qui ne déclare que des prix garde, pour le moteur, le modèle par défaut (`bindsAnyMechanic` ignore les mécaniques de prix, comme `binds_care_model` du côté du moteur). Le moteur ne lit aucun prix.

**Code.** `backend/src/services/twin-export.ts` (`buildTwinExport`, `facilitiesFrom`, `capacityFindings`), `twin.ts` (`buildDescendantMap`), `property-schema.ts`. **Tests.** `twin-export.unit.test.ts`, `twin-figures.unit.test.ts`, `scenario-lens-links.unit.test.ts`.

## B2. Un pas du moteur d'événements

**But.** Faire avancer le réseau d'un pas : appliquer l'événement, décider la réponse, soigner ou non, propager les pannes, tout écrire. L'ordre dans un pas est une décision de modélisation, écrite une seule fois.

```mermaid
flowchart TD
    A["Le temps avance d'un pas"] --> B["L'événement s'applique,<br/>à partir de la ligne de base"]
    B --> C["La réponse est décidée :<br/>règles évaluées sur l'état du moment"]
    C --> D["Les actions s'appliquent, avec leur coût"]
    D --> E["Arrivées par territoire et par gravité"]
    E --> F{"Un site du territoire offre<br/>tout ce que la gravité consomme ?"}
    F -->|"oui"| G["Répartition entre ces sites, au prorata<br/>de leur capacité habituelle"]
    F -->|"non"| H["File dans le territoire :<br/>non servis, et visibles"]
    G --> I{"Assez de ressources libres ?"}
    I -->|"oui"| J["Soigné : ressources tenues<br/>pour la durée du séjour"]
    I -->|"non"| K["En attente : la file s'accumule"]
    J --> L["Pannes en cascade, jusqu'à stabilité"]
    K --> L
    H --> L
    L --> R["Réapprovisionnement des stocks qui en déclarent un"]
    R --> M["Tout est écrit : arrivées, servis,<br/>non servis, règles déclenchées et pourquoi"]
    M --> A
```

**Règles.**
- La réponse est décidée avant les soins : une politique réagit dans le pas où l'événement arrive.
- Une capacité se reconstruit depuis une ligne de base à chaque pas ; une file s'accumule. La façon de composer appartient à la quantité, pas à l'auteur de l'événement (voir `simulation-service/app/events/README.md`).
- Un site plein reste le bon endroit où attendre ; un site qui n'offre pas l'activité ne le devient jamais.
- Le poids d'un site est sa capacité habituelle pour la ressource la plus rare que la gravité consomme, pas ce qu'il lui reste de libre ce jour-là. Pondérer par le libre donnerait au réseau un équilibrage parfait et gratuit, c'est-à-dire exactement ce qu'une politique de transfert est censée acheter.
- L'occupation habituelle d'un scénario est tenue à chaque site pour tout le run.
- Un changement de capacité est un changement de ce qui est libre, du même montant, et rien d'autre. Des lits ouverts arrivent vides. Des lits fermés partent d'abord de ce qui est libre ; le reste, ce sont des lits encore occupés, portés en dépassement jusqu'à ce qu'assez de patients soient sortis : une fermeture n'admet ni ne renvoie personne. Quand elle se termine, les lits reviennent de la même façon.
- Même système, même événement, même politique, même graine : même trajectoire.

**Code.** `simulation-service/app/events/dynamics.py` (`Engine.run`, `_apply_perturbations`, `_deliver_care`), `domain.py`, `objects.py`, `ontology.py`, `mechanics.py`. **Tests.** `simulation-service/tests/`, dont `test_events_occupancy.py` pour l'occupation habituelle et les changements de capacité.

## B3. Propagation

**But.** Faire circuler une condition dans la population sans que le moteur connaisse le mot « infectieux ». Le jumeau déclare des états et des transitions ; le moteur ne connaît que trois formes de transition.

```mermaid
flowchart TD
    A["Par territoire : combien de personnes dans chaque état"] --> B["Pour chaque transition déclarée"]
    B --> C{"Forme"}
    C -->|"spontanée"| D["Un taux de sortie de l'état, sans autre cause"]
    C -->|"couplée"| E["Un taux proportionnel à la part d'un autre état,<br/>le long d'une couche de contact"]
    C -->|"forcée"| F["Un taux qu'un événement modifie dans le temps"]
    E --> G["Mélange entre territoires, par couche,<br/>si le jumeau en déclare"]
    D --> H["Personnes déplacées d'un état à l'autre"]
    G --> H
    F --> H
    H --> I{"La transition produit une demande ?"}
    I -->|"oui"| J["Arrivées d'une gravité,<br/>remises au moteur d'événements"]
    I -->|"non"| K["États du pas suivant"]
    J --> K
    K --> A
```

**Règles.** Une mesure ou un variant multiplie une couche de contact, entre deux pas, pour certains territoires ou pour tous. Deux transitions qui décrivent le même passage avec deux taux sont refusées, pas arbitrées. Sans mélange déclaré, une éclosion ne sort pas de son territoire. Approximation assumée : un visiteur rencontre les résidents du lieu visité, à leur prévalence.

**Code.** `simulation-service/app/events/spread.py`, `backend/src/services/spread-payload.ts`. **Tests.** `simulation-service/tests/`, `spread-payload.unit.test.ts`.

## B4. Politiques, score et comparaison

**But.** Comparer des réponses sur un même événement, avec un score qu'on peut discuter.

```mermaid
flowchart TD
    A0["D'où vient la réponse : la bibliothèque de l'organisation,<br/>une réponse que le moteur écrit d'après le réseau,<br/>ou le tampon d'un scénario (A4)"] --> A
    A["Politique : règles ordonnées par priorité"] --> B["À chaque pas : condition évaluée<br/>sur l'état du moment"]
    B --> C{"Condition vraie ?"}
    C -->|"oui"| D["Action : transfert, renfort, réaffectation<br/>ou demande modifiée, avec délai, coût et efficacité"]
    C -->|"non"| E["Rien"]
    D --> F["Règle notée avec sa raison :<br/>occupation de tel site à 0,94, au-dessus de 0,90"]
    F --> G["Trajectoire"]
    E --> G
    G --> H["Comptes : chaque objectif garde sa série par pas<br/>et son total"]
    H --> I["Plusieurs graines par politique, moyenne de chaque compte"]
    I --> J{"Écart de plus d'une demi-personne<br/>sur les morts ?"}
    J -->|"oui"| K["Moins de morts d'abord"]
    J -->|"non"| L{"Sur les soins non rendus ?"}
    L -->|"oui"| M["Moins de soins non rendus d'abord"]
    L -->|"non"| N["Le moins coûteux d'abord.<br/>Égalité partout : l'ordre donné, la référence en tête"]
```

**Règles.**
- Une condition est un arbre typé, pas une chaîne évaluée : on peut la montrer et la faire varier par programme.
- Le classement se fait sur des comptes, dans l'ordre : morts, soins non rendus, coût. Un compte ne départage que les réponses à égalité sur les précédents, et un écart de moins d'une demi-personne est une égalité.
- C'est un ordre de priorités, pas un prix : une somme pondérée demanderait un taux de change entre une vie, un soin non rendu et un dollar, et il n'y en a pas d'honnête. L'ordre reste un jugement, et l'écran le dit.
- L'écran nomme le compte qui a décidé de la première place. Quand rien ne sépare les deux premières réponses, aucune n'est marquée meilleure.
- Comparer sur une seule graine reviendrait à optimiser la graine.
- **Une réponse se lance de deux endroits.** La page Events et le rejeu de la page des unités comparent plusieurs réponses sur un même événement et les classent, comme ci-dessus. La page Scenarios en suit une, posée comme un tampon de la recette, dans la passe « avec les choix » de son run (A4) ; c'est par là que l'analyste teste un transfert de patients (A8). Ce que chaque chemin sait faire et que l'autre ne sait pas : [analyst.md](analyst.md), « Deux façons de demander “et si” ».
- **Les coûts des réponses sont des prix de démo, et l'écran le dit.** Le coût d'une réponse est le montant que chacune de ses règles déclare, chaque fois qu'elle se déclenche. Ces montants sont écrits dans les réponses que le moteur fournit, ou saisis avec une réponse écrite à la main ; aucun ne vient de la liste de prix du jumeau (A12) et aucun n'a de source. Sous le classement de la page Events et sous les options du rejeu, une phrase le dit dès qu'un coût est compté (`costSentence`). Faire entrer ces montants dans la liste de prix reste à faire ([issue 39](https://github.com/V1ktor7/obscyro/issues/39)).
- **Une option dominée se marque de la même façon des deux côtés** : coûter autant ou plus pour obtenir autant ou moins, strictement pire sur l'un des deux (`dominatedBy`). Le rejeu de la page des unités compte tout coût que le moteur rend ; l'onglet Options ne pèse que les options dont le coût est entier (A8).

**Code.** `simulation-service/app/events/policy.py`, `scoring.py`, `harness.py` (`rank`, `decided_by`), `api.py` (`RANK_BY`), `frontend/app/studio/events/ranking.ts` (`rankingSentence`, `costSentence`), `frontend/app/studio/command/options.ts` (`rankOptions`, `dominatedBy`), `backend/src/services/sim-policies.ts`. **Tests.** `tests/test_events_ranking.py`, `ranking.test.ts`, `command/options.test.ts`.

## B5. Scénario en surcouche

**But.** Un scénario n'est pas une copie du jumeau : c'est une liste ordonnée de modifications lues par-dessus. Lire le jumeau « à travers » un scénario donne le monde tel qu'il serait.

```mermaid
flowchart TD
    A["Scénario demandé"] --> B["Chaîne des scénarios parents, les ancêtres d'abord"]
    B --> C["Modifications de chaque scénario,<br/>dans l'ordre de leur jour d'effet puis de saisie"]
    C --> D["Ne garder que celles en vigueur<br/>au moment lu dans le scénario"]
    D --> E{"Cible"}
    E -->|"instance ou lien"| F["Appliquée à la lecture du jumeau :<br/>créer, modifier, supprimer, lier, délier"]
    E -->|"paramètre"| G["Ignorée par les lectures du jumeau :<br/>ce sont les tampons et réglages de la page"]
    F --> H["Jumeau vu à travers le scénario"]
```

**Règles.** Une lecture qui reçoit une lentille qu'elle ne sait pas honorer échoue bruyamment : comparer la réalité à elle-même en silence serait le pire résultat. Ce qu'un scénario invente reçoit un identifiant stable, dérivé, pour ne pas apparaître et disparaître d'une lecture à l'autre. La lecture « à une date passée » est déclarée mais pas faite : les propriétés sont écrasées en place.

**Code.** `backend/src/services/scenario-overrides.ts`, `scenario-apply.ts`, `ontology-lens.ts`. **Tests.** `scenario-overrides.unit.test.ts`, `scenario-apply.unit.test.ts`, `ontology-lens.unit.test.ts`.

## B6. Événement tiré d'une série observée

**But.** Le chemin le plus court entre un fichier publié et un run : ce qui a été admis chaque jour devient les arrivées de l'événement, sans script à la main.

```mermaid
flowchart LR
    A["Lignes datées d'un jeu de données"] --> B["Un compte par jour, depuis le jour zéro"]
    B --> C["Un effet par jour sur le volume de demande"]
    C --> D["Événement que le moteur sait déjà faire tourner"]
```

**Règles.** La cible est un volume, pas une incidence : une incidence est par mille personnes et demanderait une taille de population que le fichier ne porte pas.

**Code.** `backend/src/services/sim-event-from-rows.ts`. **Tests.** `sim-event-from-rows.unit.test.ts`.

---

# C. Prévision et laboratoire

## C1. Boucle de prévision quotidienne

**But.** Savoir ce que vaut une prévision faite chaque matin avec ce qu'on savait ce matin-là. Chaque prévision est figée le jour où elle est faite ; personne ne peut la retoucher après coup.

```mermaid
flowchart TD
    A["Chaque matin"] --> B["Pour chaque horizon : 1, 3, 7, 14 et 21 jours,<br/>et pour chaque modèle, A et B"]
    B --> C["Prévoir avec ce qui était connu ce matin-là :<br/>la cible jusqu'à la veille, le moteur un jour plus tôt"]
    C --> D["Figer : insérée une fois, jamais modifiée"]
    A --> E{"Lundi, ou premier matin ?"}
    E -->|"oui"| F["Réentraîner sur tout ce qui est connu"]
    F --> G["Erreur à attendre : mesurée sur les 56 derniers jours,<br/>sans les avoir vus"]
    D --> H["Quand le jour visé arrive : écart entre prévu et observé"]
    G --> I{"Erreur des 28 derniers jours<br/>au moins 1,5 fois l'erreur attendue ?"}
    H --> I
    I -->|"oui"| J["Alerte de dérive, levée sous 1,25 fois"]
    H --> K{"Le lundi : sur 56 jours, l'autre modèle fait-il<br/>au moins 10 pour cent mieux à 7, 14 et 21 jours ?"}
    K -->|"oui"| L["Il prend la place du modèle en vigueur"]
```

**Règles.**
- Modèle A : régression ridge sur 14 jours de la cible et le calendrier. Modèle B : gradient boosting, avec le moteur s'il y en a un.
- Il faut au moins 90 jours d'historique avant le premier matin, et 60 lignes pour un réentraînement.
- La dérive demande au moins 14 prévisions notées dans la fenêtre ; le remplacement, au moins 28 par horizon.
- Le modèle en vigueur, les alertes et les remplacements ne sont pas stockés : ce sont des règles fixées d'avance, appliquées à des prévisions figées. Elles donnent la même réponse à chaque lecture.
- Le rejeu se fait par blocs de 28 matins, dans n'importe quel ordre.

**Code.** `backend/src/services/forecast-loops.ts`, `simulation-service/app/lab/loop.py`, `frontend/app/studio/lab/loop-rules.ts`, migration `058_forecast_loops.sql`. **Tests.** `forecast-loops.unit.test.ts`, `tests/test_lab_loop.py`, `loop-rules.test.ts`.

## C2. Prévision d'une série et apprentissage sur table

**But.** Une prévision est une régression dont les variables sont le passé. Ce qui change n'est pas le modèle, c'est la façon de le noter.

```mermaid
flowchart TD
    A["Série datée"] --> B["Variables : retards de la cible, calendrier,<br/>retards d'une autre série au besoin"]
    B --> C["Un modèle par horizon, entraîné pour cet horizon"]
    C --> D["Évaluation en marche avant :<br/>plusieurs origines successives"]
    D --> E["Référence : pareil que la dernière fois"]
    E --> F["Score : erreur divisée par celle de la référence.<br/>1,0 vaut ne rien faire"]
    T["Table quelconque"] --> U["Cible, variables, estimateur"]
    U --> V{"Colonne de temps ?"}
    V -->|"oui"| W["Découpage chronologique possible, et noté"]
    V -->|"non"| X["Découpage aléatoire"]
    W --> Y["Score comparé à une référence qui prédit la moyenne"]
    X --> Y
    Y --> Z["Lignes écartées : comptées et rapportées"]
```

**Règles.** Un modèle qui ne bat pas la référence ne se déploie pas. Un découpage aléatoire sur une table ordonnée dans le temps s'entraîne sur la semaine prochaine : quand une colonne de temps existe, le découpage honnête est offert. Le contexte d'entraînement est gardé avec le score.

**Code.** `simulation-service/app/lab/timeseries.py`, `tabular.py`, `sandbox.py` (code de l'utilisateur, isolé), `backend/src/services/lab-models.ts`. **Tests.** `simulation-service/tests/`.

## C3. Signaux précurseurs

**But.** Dire quel signal en précède un autre et de combien, avec les raisons d'en douter calculées dans la même passe.

```mermaid
flowchart TD
    A["Un signal et une cible"] --> B["Taille effective : une courbe lisse de 90 jours<br/>peut ne porter que 10 points indépendants"]
    B --> C["Corrélation à chaque décalage"]
    C --> D["Seuil relevé : beaucoup de tests ont été faits"]
    D --> E["Décalage retenu, vérifié sur une période<br/>tenue hors de la recherche"]
    E --> F["Série longue découpée en épisodes,<br/>une vague chacun"]
    F --> G["Même question posée à chaque épisode"]
    G --> H["Ce qui est rapporté : l'accord entre épisodes,<br/>pas la force d'un seul"]
```

**Règles.** Choisir le décalage qui maximise la corrélation puis rapporter cette corrélation est circulaire : d'où la période tenue à part. Une série longue n'est pas beaucoup d'observations : c'est la réplication d'une vague à l'autre qui tranche.

**Code.** `backend/src/services/lag-scan.ts` (`effectiveSize`, `crossCorrelate`, `findLead`), `episodes.ts` (`findEpisodes`, `replicationAcross`). **Tests.** `lag-scan.unit.test.ts`, `episodes.unit.test.ts`.

## C5. Simulation hybride

**But.** Faire tourner un graphe de modèles sur une branche de scénario : un modèle mécaniste comme base, des modèles appris par-dessus quand ils existent.

```mermaid
flowchart TD
    A["Charge utile : branche du jumeau, paramètres"] --> B["Graphe de contacts :<br/>appartenance par les liens de lieu, voisinage par les liens de contact"]
    B --> C["Graphe de modèles, exécuté dans l'ordre de ses dépendances"]
    C --> D["Nœud mécaniste : SEIR à graine fixe"]
    D --> E["Nœuds appris : résidu, réseau sur graphe,<br/>substitut, prévision"]
    E --> F["Bandes de quantiles, écart à la base,<br/>importance des variables"]
    C --> G{"Service de simulation absent,<br/>ou modèle lourd non installé ?"}
    G -->|"oui"| H["Retour au SEIR mécaniste, dans l'API"]
```

**Règles.** Le SEIR Python reproduit celui de l'API à graine égale. Le service est sans état : il ne touche jamais la base. Sans le service, la route de simulation retombe sur le SEIR de l'API.

**Code.** `simulation-service/app/runner.py`, `graph.py`, `contacts.py`, `mechanistic.py`, `uncertainty.py`, `training.py`, `models/` ; `backend/src/services/simulation.ts`, `ml-simulation.ts`. **Tests.** `simulation-service/tests/`, `simulation.unit.test.ts`, `ml-simulation.unit.test.ts`.

---

# D. Données

## C6. Modèles de prévision importés

**But.** Brancher un modèle de prévision déjà entraîné, au lieu d'en entraîner un. Des modèles ouverts existent et font mieux qu'un modèle entraîné sur quelques semaines de données. La plateforme leur montre l'historique qu'elle garde (D12), reçoit leur prévision, la tient contre deux règles simples, et ne s'y fie qu'ensuite. Première cible : l'occupation des civières de chaque urgence, sur les 72 heures à venir, avec une fourchette.

```mermaid
flowchart TD
    A["Import : un libellé, une source, une mesure du jumeau,<br/>le pas, l'historique montré, l'horizon, les séries compagnes"] --> B{"La mesure et les séries compagnes<br/>sont-elles gardées par le projet ?<br/>La clé est-elle nommée par une variable MODEL_KEY_ ?"}
    B -->|"non"| B1["Refusé, avec ce qu'il faut corriger"]
    B -->|"oui"| C["app.forecast_model, état « importé ».<br/>Rien n'est encore parti"]
    C --> D["Vérifier : un échantillon de 3 unités,<br/>telles qu'elles sont maintenant"]
    R["Essai sur le passé : une origine par jour,<br/>14 jours, la plus récente vieille d'un jour"] --> E
    D --> E["Pour une origine : l'historique de la mesure<br/>sur une grille régulière (D12), trous compris,<br/>tel que connu à cet instant"]
    E --> F{"L'unité a-t-elle assez d'historique<br/>(14 jours par défaut) et au moins une valeur ?"}
    F -->|"non"| F1["Laissée de côté, avec la raison"]
    F -->|"oui"| G["Une série sous une étiquette opaque (s1, s2…),<br/>ses séries compagnes,<br/>le calendrier donné aussi sur l'horizon"]
    G --> H{"D'où vient le modèle ?"}
    H -->|"la référence"| I["Même heure, la semaine passée ;<br/>la veille s'il n'y a pas une semaine.<br/>Aucun appel"]
    H -->|"le service de modèles"| J["Au service : le nom du modèle<br/>et la requête"]
    H -->|"une adresse"| K["À l'adresse : la requête seule.<br/>La clé est lue dans une variable MODEL_KEY_"]
    J --> L{"La réponse tient-elle le contrat ?<br/>Toutes les séries, une valeur par pas,<br/>basse, probable, haute dans l'ordre,<br/>une valeur que la mesure peut prendre"}
    K --> L
    L -->|"non"| L1["Refusée, avec la raison.<br/>Rien n'est réparé"]
    L -->|"oui"| M{"Vérification ou essai ?"}
    I --> M
    M -->|"vérification"| N["État « vérifié ».<br/>L'écran reçoit ce qui est parti, et vers où"]
    M -->|"essai"| O["Ce qui a été mesuré depuis,<br/>lu avec tout ce qu'on sait aujourd'hui"]
    O --> P["Erreur du modèle et erreurs de deux règles<br/>(la semaine passée, la dernière valeur)<br/>sur les mêmes pas : ceux où tous ont une valeur"]
    P --> Q["En tout, par pas de l'horizon, par origine.<br/>État « essayé ».<br/>Rien n'est gardé comme prévision"]
    L1 --> S["Pendant un essai : il s'arrête à cette origine,<br/>et le modèle n'est pas compté comme essayé"]
```

**La mise à l'essai et la règle d'affichage.**

```mermaid
flowchart TD
    A["Un modèle essayé sur le passé est mis à l'essai,<br/>à un rythme : toutes les 1, 3, 6, 12 ou 24 heures"] --> B["L'horloge passe toutes les 5 minutes<br/>sur chaque modèle à l'essai"]
    B --> C{"L'origine due (le dernier créneau,<br/>25 minutes après son heure)<br/>a-t-elle moins de 90 minutes ?"}
    C -->|"non"| C1["Origine manquée : aucune prévision<br/>n'est faite après coup"]
    C -->|"oui"| D{"Déjà figée pour ce modèle<br/>et cette origine ?"}
    D -->|"oui"| D1["Rien n'est refait"]
    D -->|"non"| E["Le modèle reçoit ce qui est connu maintenant,<br/>par le contrat du schéma précédent"]
    E --> F{"Répond-il, en tenant le contrat ?"}
    F -->|"non"| F1["Rien n'est figé. La raison est gardée<br/>sur le modèle, et l'essai continue"]
    F -->|"oui"| G["app.forecast_issued, une ligne par unité :<br/>la prévision, ce que disaient les deux règles<br/>au même instant, l'heure où elle est faite"]
    G --> H["Écrite une fois. La base refuse<br/>toute mise à jour de la table"]
    H --> I["Où en est le modèle : ses prévisions figées<br/>des 14 derniers jours, tenues contre<br/>ce que le jumeau a mesuré depuis"]
    I --> J{"À l'essai, au moins 200 pas mesurés,<br/>et une erreur sous la meilleure<br/>des deux règles ?"}
    J -->|"non"| K["Pas montré.<br/>La phrase de la règle dit pourquoi"]
    J -->|"oui"| L["Montré : GET /forecasts rend sa dernière<br/>prévision figée pour une unité,<br/>GET /forecasts/by-unit pour toutes les unités<br/>d'une mesure à la fois"]
    R["La référence, même à l'essai"] --> K
```

**La prévision tenue contre ce qui a été mesuré.**

```mermaid
flowchart TD
    A["GET /forecasts/past : une unité, un modèle (sa clé),<br/>un délai en heures, une fenêtre en jours"] --> B{"Le modèle est-il à l'essai, montré par la règle<br/>d'affichage, et autre chose que la référence ?"}
    B -->|"non"| B1["past : null.<br/>Rien n'est lu"]
    B -->|"oui"| C{"Le délai est-il un nombre entier de pas du modèle,<br/>un au moins, sous son horizon ?"}
    C -->|"non"| C1["Refusé (PAST_REFUSED),<br/>avec la raison"]
    C -->|"oui"| D["La fenêtre : 7 jours par défaut, 30 au plus.<br/>Elle finit au début du pas en cours, laissé dehors"]
    D --> E["Ce qui a été mesuré : la série gardée de la mesure (D12),<br/>sur la grille du modèle, lue comme son bilan la lit"]
    D --> F["Les prévisions figées du modèle à cette unité<br/>(app.forecast_issued) qui peuvent atteindre la fenêtre"]
    E --> G["Pour chaque pas de la fenêtre"]
    F --> G
    G --> H{"Une prévision figée au moins le délai<br/>avant ce pas va-t-elle jusqu'à lui ?"}
    H -->|"non"| H1["Aucune prévision pour ce pas"]
    H -->|"oui"| I["La dernière d'entre elles est gardée"]
    I --> J{"A-t-elle ses trois valeurs pour ce pas :<br/>basse, probable, haute ?"}
    J -->|"non"| J1["Aucune prévision pour ce pas : une plus ancienne<br/>n'est pas mise à sa place"]
    J -->|"oui"| K["Ses trois valeurs pour ce pas,<br/>et de combien de pas elle le précède"]
    K --> L{"Un relevé est-il en vigueur pour ce pas ?<br/>Il tient jusqu'au suivant, holdHours au plus"}
    L -->|"non"| L1["Pas d'écart.<br/>Le pas ne compte dans aucun chiffre"]
    H1 --> L1
    J1 --> L1
    L -->|"oui"| M["L'écart : la valeur probable moins la mesure,<br/>et sa part de la mesure quand elle est au-dessus de zéro"]
    M --> N["Le pas compte : le relevé est dans la fourchette,<br/>au-dessus ou en dessous"]
    N --> O["Sur la fenêtre : ces trois comptes, la part dans la fourchette,<br/>l'écart moyen et sa part de la mesure moyenne,<br/>le biais, l'écart le plus large"]
    O --> P["La réponse : une valeur par pas, le plus ancien d'abord,<br/>et les chiffres de la fenêtre. Rien n'est écrit"]
    L1 --> P
```

**Le service de modèles.**

```mermaid
flowchart TD
    A["models.json : chaque modèle servi, sous son nom.<br/>Son dépôt, une révision exacte, ses fichiers,<br/>son adaptateur, sa licence"] --> B{"La révision est-elle un commit entier ?<br/>Les fichiers sont-ils des .json et des .safetensors ?<br/>L'adaptateur existe-t-il ?"}
    B -->|"non"| B1["Catalogue refusé :<br/>l'image ne se construit pas"]
    B -->|"oui"| C["À la construction de l'image : les fichiers listés<br/>sont pris à cette révision, et rien d'autre"]
    C --> D["Au démarrage : les poids sont lus sur le disque.<br/>Plus aucun réseau"]
    D --> E{"Tous les modèles sont-ils prêts ?"}
    E -->|"non"| E1["GET /health répond 503 : ce déploiement<br/>ne remplace pas le précédent"]
    E -->|"oui"| F["GET /v1/models : ce qui est servi.<br/>L'écran d'import en fait sa liste"]
    F --> G["POST /v1/forecast : le nom d'un modèle<br/>et une requête du contrat"]
    G --> H{"Un champ que le contrat ne nomme pas ?<br/>Une longueur fausse ? Un modèle qui n'est pas servi ?"}
    H -->|"oui"| H1["Refusé avec sa raison.<br/>Aucun modèle n'est appelé"]
    H -->|"non"| I["L'adaptateur du modèle : un trou reste un trou,<br/>une série connue d'avance est coupée à l'origine,<br/>chaque série est prévue seule"]
    I --> J["Le modèle rend ses 10e, 50e et 90e centiles"]
    J --> K["Remis dans l'ordre, et ramenés dans<br/>ce que la mesure peut valoir"]
    K --> L{"La réponse tient-elle le contrat ?"}
    L -->|"non"| L1["Elle n'est pas transmise"]
    L -->|"oui"| M["La réponse du contrat, avec le nom du modèle,<br/>la version du code et la révision des poids"]
    M --> N["L'API la vérifie de nouveau, sans rien réparer"]
```

**Le contrat, version 1.** Un seul format pour tout modèle. Ce qu'un modèle reçoit, puis ce qu'il rend :

```json
{
  "contract": 1,
  "step": "hour",
  "historyStart": "2026-11-13T12:00:00.000Z",
  "origin": "2026-11-27T12:00:00.000Z",
  "history": 336,
  "horizon": 72,
  "bounds": { "min": 0, "max": null },
  "series": [
    {
      "id": "s1",
      "target": [131.2, 128.7, null, 140.0],
      "past": { "air": [14, 13, 13, 15] },
      "known": { "hour": [7, 8, 9, 10] }
    }
  ]
}
```

```json
{
  "contract": 1,
  "model": { "name": "chronos-2", "version": "chronos-forecasting 2.3.2, amazon/chronos-2@29ec3766" },
  "series": [{ "id": "s1", "low": [118.0], "likely": [131.5], "high": [146.2] }]
}
```

`target` a une valeur par pas de l'historique, la plus ancienne d'abord ; un trou vaut `null`. `past` porte les séries compagnes connues jusqu'à l'origine, de la même longueur. `known` porte celles qui sont connues d'avance : l'historique, puis l'horizon. `bounds` dit ce que la mesure peut valoir, et manque quand aucune borne n'est connue. `low`, `likely` et `high` ont chacune une valeur par pas de l'horizon. `model` dit ce qui a répondu, dans ses propres mots : c'est gardé avec chaque prévision figée. Les tableaux de l'exemple sont raccourcis.

**Règles.**
- **Rien ne nomme un endroit.** Une série voyage sous une étiquette opaque (`s1`, `s2`). Seule la plateforme sait de quelle unité il s'agit : ni nom, ni identifiant du jumeau, ni rien sur une personne ne part. Un modèle hébergé ailleurs reçoit des comptes et des taux, et rien pour les rattacher.
- **Refusé, jamais réparé.** Une réponse est refusée avec sa raison, la première trouvée : une autre version du contrat ; une série qui manque, en trop ou en double ; un nombre de valeurs qui n'est pas l'horizon ; une valeur qui n'est pas un nombre ; une fourchette dans le désordre ; une valeur que la mesure ne peut pas prendre. Une fourchette dans le désordre n'est pas triée, une valeur négative n'est pas remontée à zéro. Un champ que le contrat ne nomme pas est ignoré.
- **Ce qu'une mesure peut valoir.** Un compte, une durée et un taux ne passent jamais sous zéro. Une occupation peut dépasser 100 % : les civières dans les corridors sont ce que la mesure sert à montrer. Un nombre sans unité n'a pas de borne. La requête le dit au modèle (`bounds`), pour qu'il n'ait pas à deviner où est le zéro. Le lui dire n'est pas promettre de réparer : une réponse hors de ces bornes reste refusée.
- **La référence.** « Même heure, la semaine passée. » Pour chaque pas de l'horizon, la valeur gardée à la même heure une semaine plus tôt ; si cette heure était un trou, deux semaines plus tôt, jusqu'à quatre. Quand aucune semaine ne donne de valeur (moins d'une semaine d'historique, une source muette), la même heure la veille, jusqu'à sept jours en arrière. Quand rien ne donne de valeur, la référence ne dit rien pour ce pas : elle n'invente pas. Au pas d'un jour : le même jour de la semaine passée, puis la veille. Sa fourchette n'est pas celle d'un modèle : la plus basse et la plus haute valeur gardées à cette heure sur ces quatre semaines.
- **La référence ne demande aucun modèle.** Elle est calculée sur le serveur et tourne toujours.
- **Deux règles à battre.** Un modèle est tenu contre la référence et contre « la dernière valeur tient » : la dernière valeur gardée dans l'historique, à plat sur tout l'horizon. C'est ce que fait une personne avec l'écran tel qu'il est, sans aucune règle. La seconde a été ajoutée après un rejeu sur quatorze jours d'occupation des civières : la semaine passée se trompait de 29 points en moyenne, la dernière valeur de 8 points à une heure et de 25 à vingt-quatre heures. Un modèle qui ne battrait que la première pourrait faire moins bien que ne rien calculer.
- **Trois sources.** `reference` : la règle intégrée. `service` : un modèle ouvert servi par le service de modèles, un service à part qui ne touche jamais la base. `endpoint` : une adresse qui parle le contrat. Sans service de modèles (`MODEL_SERVICE_URL` vide), tout fonctionne avec la référence, et la réponse le dit.
- **Le service de modèles porte une liste, pas un nom.** `model-service/` n'est pas « le service de Chronos-2 » : il sert tous les modèles de son catalogue (`models.json`), chacun sous son nom. Un modèle importé en nomme un (`serviceModel`), et l'API envoie ce nom avec chaque requête. Premier modèle servi : Chronos-2 (Amazon, licence Apache-2.0), sous le nom `chronos-2`.
- **Le service dit lui-même ce qu'il sert.** `GET /v1/models` rend, pour chaque modèle : son nom, d'où viennent ses poids et à quelle révision, sa licence, ce que veut dire sa fourchette, et s'il est prêt, en chargement ou en échec. L'écran d'import en fait sa liste : un modèle ouvert se choisit, il ne se tape pas. Un nom que le service ne sert pas est refusé avant l'import.
- **Ajouter un modèle.** Trois cas, du plus simple au plus long. Un modèle hébergé ailleurs qui parle le contrat : rien à changer, il s'importe depuis le Studio comme une adresse. Un modèle ouvert d'une famille que le service connaît déjà : une entrée de plus dans `models.json`, puis un déploiement du service. Un modèle d'une autre famille : un fichier adaptateur dans `model-service/app/adapters/`, son nom dans la liste des adaptateurs, une entrée dans `models.json`, un déploiement. Dans les trois cas, ni l'API ni le Studio ne changent : le nouveau modèle apparaît dans la liste de l'écran d'import.
- **Une révision exacte, jamais une branche.** Le catalogue nomme un commit entier du dépôt du modèle. Une branche bouge : une prévision ne pourrait plus dire quel modèle l'a faite. Les poids sont pris à la construction de l'image, et le service refuse de charger des poids qui ne sont pas à la révision que le catalogue nomme.
- **Jamais de pickle.** Un modèle est fait de fichiers `.json` et `.safetensors` : des réglages et des nombres. Tout autre fichier est refusé par le catalogue, donc jamais pris, donc jamais ouvert. Un fichier pickle peut exécuter du code à l'ouverture.
- **Le service ne détient rien.** Il n'a pas de base de données ni l'adresse d'une base. Il ne connaît du réseau que ce qu'une requête porte : des comptes et des taux sous des étiquettes opaques. Un champ que le contrat ne nomme pas fait refuser la requête entière, pour que rien d'autre ne puisse y voyager sans se voir. Il ne garde rien d'une requête à l'autre, et n'écrit dans ses journaux que la taille et la durée d'une demande, jamais une valeur. Une fois démarré, il n'appelle rien.
- **Chronos-2, tel quel.** Rien n'est entraîné ni ajusté : le modèle prévoit une série qu'il n'a jamais vue, à partir de l'historique qu'on lui montre à cet instant. La même requête donne la même réponse. Un trou lui est donné comme un trou, qu'il ignore : jamais un zéro. Une série compagne du passé lui est donnée telle quelle ; une série connue d'avance est coupée à l'origine, son passé d'un côté, son horizon de l'autre. Chaque série est prévue seule, avec ses propres séries compagnes : la prévision d'une unité ne dépend pas des autres unités envoyées avec elle.
- **La fourchette de Chronos-2.** La valeur basse et la valeur haute sont ses 10e et 90e centiles, la valeur probable sa médiane : huit mesures sur dix sont attendues dans la fourchette. Trois centiles estimés à part peuvent se croiser d'un cheveu : le service les remet dans l'ordre. Il les ramène aussi dans ce que la mesure peut valoir : le 10e centile d'une occupation ne passe pas sous zéro. C'est le modèle servi qui est adapté au contrat ; l'API, elle, ne répare rien.
- **Une réponse fausse ne sort pas du service.** Avant de répondre, le service tient ce que le modèle a rendu contre le contrat : toutes les séries, une valeur par pas, un nombre partout, la fourchette dans l'ordre et dans les bornes. Sinon il répond par un refus qui nomme le modèle et la raison. Un modèle qui échoue sur une requête le dit, et la suivante est servie.
- **Pas en bonne santé tant qu'un modèle n'est pas prêt.** `GET /health` répond 503 tant que tous les modèles du catalogue ne sont pas chargés : un déploiement qui ne peut pas prévoir ne remplace pas celui qui le peut. Pendant le chargement, une demande de prévision est refusée avec « still loading », et la liste des modèles répond déjà.
- **Un service muet se dit.** Si le service est configuré mais ne répond pas, l'écran d'import l'écrit, avec la raison, et laisse taper le nom du modèle. La référence continue de tourner.
- **Aucune clé n'est saisie, gardée ni affichée.** Une adresse qui demande une clé nomme une variable d'environnement qu'un administrateur a posée sur l'API. Ce nom doit commencer par `MODEL_KEY_` : aucune autre variable du serveur ne peut être envoyée. Sans cette variable, l'appel s'arrête avant que rien ne parte. L'adresse est en `https`, ne peut pas viser le réseau interne de la plateforme, et une redirection est refusée. De l'adresse, l'écran ne reçoit que l'hôte.
- **Ce qu'on montre au modèle.** L'historique de la mesure, lu sur une grille régulière jusqu'à l'origine (D12), avec ses trous et la borne `holdHours` du modèle. Une unité dont l'historique est plus court que le seuil (14 jours par défaut, réglable) est laissée de côté avec sa raison, plutôt qu'envoyée avec un historique complété ; de même une unité sans aucune valeur sur la période. 300 séries au plus par requête, 2 160 pas d'historique, 336 pas d'horizon.
- **Les séries compagnes.** Du passé : une autre mesure du jumeau, lue à la même unité, ou une entité d'une série déclarée (D12), la même pour toutes les unités. Connues d'avance : le calendrier, l'heure du jour ou le jour de la semaine, lu sur un fuseau déclaré et donné aussi sur l'horizon. Rien n'est reconnu par son nom : une série compagne doit être gardée par le projet.
- **Vérifier sur un échantillon.** Trois unités, telles qu'elles sont maintenant. C'est la première fois que quelque chose part vers le modèle. La réponse dit ce qui est parti et vers où (le nombre de séries, l'historique, l'horizon, les séries compagnes, la taille), les unités laissées de côté, et les premiers pas d'une prévision. Un modèle qui tient le contrat devient « vérifié » ; sinon il reste où il était, et la raison est gardée sur lui.
- **L'essai sur le passé.** Une origine par jour, à l'heure du dernier pas entier, sur 14 jours par défaut (60 au plus) ; la plus récente est vieille d'un jour, pour qu'une partie de son horizon ait été mesurée. À chaque origine, le modèle ne reçoit que ce qui avait été noté à cet instant : la lecture « tel que connu à » de D12. Rien n'est entraîné.
- **Trois erreurs, sur les mêmes pas.** L'erreur est l'écart absolu moyen entre la valeur probable et ce qui a été mesuré, dans l'unité de la mesure. Celle du modèle, celle de la semaine passée (`reference`) et celle de la dernière valeur (`held`) sont comptées sur les mêmes pas : un pas ne compte que si les trois et la mesure ont une valeur, pour qu'aucune ne soit flattée par un trou. Elles sont rendues en tout, par pas de l'horizon et par origine, avec le nombre de pas comparés et la part des mesures tombées dans la fourchette du modèle.
- **Battre la meilleure des deux règles, strictement.** Un modèle n'a gagné sa place que si son erreur est sous la plus basse des deux. Faire jeu égal avec une règle qu'une personne applique à la main ne suffit pas. La phrase du verdict nomme la règle qui sert de barre. Sans rien de comparé, rien n'est conclu. La référence, elle, n'est pas comparée à elle-même.
- **Un contrat rompu arrête l'essai.** Si le modèle ne répond pas ou rompt le contrat à une origine, l'essai s'arrête là et le modèle n'est pas compté comme essayé : une note sur les seules prévisions réussies le flatterait. Un essai qui dépasse deux minutes s'arrête et dit jusqu'où il est allé.
- **Un essai n'est pas une prévision.** Rien de ce qu'un essai calcule n'est gardé comme prévision ni montré sur le réseau : son résultat est écrit sur le modèle, et rien d'autre.
- **Un essai sur le passé ne suffit pas.** On peut le refaire jusqu'à ce que le résultat plaise. Une mise à l'essai se passe au présent : le modèle tourne à heure fixe, et chaque prévision est écrite une fois, avec l'heure où elle a été faite. Un modèle ne se met à l'essai qu'après avoir été vérifié et essayé sur le passé.
- **À heure fixe, après l'arrivée des données.** Un rythme parmi 1, 3, 6, 12 ou 24 heures (6 par défaut). Les origines se comptent depuis minuit UTC, et une prévision est faite 25 minutes après son origine : le temps que la donnée de l'heure arrive. L'horloge passe toutes les cinq minutes ; `FORECAST_TRIALS_DISABLED=1` l'arrête, et ce qui est figé reste.
- **Aucune prévision n'est faite en retard.** Passé 90 minutes après une origine, sa prévision n'est plus faite du tout : elle aurait vu le début de son propre horizon. Une origine manquée, parce que le serveur était arrêté ou que le modèle n'a pas répondu, reste manquée.
- **Une prévision figée ne se modifie pas.** Une ligne par modèle, par unité et par origine. Une seconde écriture pour la même origine est ignorée, et la base refuse toute mise à jour de la table : ce n'est pas une habitude du code, c'est un déclencheur. Une prévision ne disparaît qu'avec son modèle.
- **Les deux règles sont figées avec elle.** Ce que disaient « la semaine passée » et « la dernière valeur » à cette origine, avec ce qu'on savait alors, est gardé à côté de la prévision. Les recalculer plus tard, avec des relevés arrivés ou corrigés depuis, déplacerait la barre après coup.
- **Un modèle qui échoue ne fige rien.** S'il ne répond pas ou rompt le contrat, rien n'est écrit, la raison est gardée sur lui, et l'essai continue à l'origine suivante.
- **Montré est une règle, pas une case.** Fixée d'avance, la même pour tout modèle : il est à l'essai ; au moins 200 pas de ses prévisions figées des 14 derniers jours ont été mesurés ; son erreur est strictement sous la meilleure des deux règles. Personne ne coche « montré » : la règle est recalculée après chaque prévision et au moins toutes les heures, et donne la même réponse à chaque lecture. Le dernier calcul est gardé sur le modèle (`standing`) pour qu'un écran n'ait pas à le refaire.
- **La référence n'est jamais montrée comme une prévision.** Elle peut être importée, vérifiée, essayée et mise à l'essai : c'est ainsi que tout fonctionne sans service de modèle. Mais elle est la barre, pas un modèle qui l'a franchie.
- **Ce qu'un écran reçoit.** `GET /forecasts?unit=` rend, pour une unité, la dernière prévision figée de chaque modèle que la règle laisse passer : le modèle et ce qu'il dit de lui-même, l'heure où elle a été faite, l'origine, les trois valeurs par pas, son bilan (les trois erreurs, la phrase de la règle) et ce dont elle a été faite (`shown` : l'historique montré au modèle et ses séries compagnes). Une liste vide veut dire qu'aucun modèle n'a gagné sa place, pas que rien ne va changer. `GET /forecasts/by-unit?metric=` rend cette même dernière prévision pour toutes les unités d'une mesure à la fois, une par unité : les trois valeurs par pas, l'origine, l'heure où elle a été faite et le modèle, sans le bilan. C'est ce qu'une carte lit pour se peindre. Seuls les modèles que la règle laisse passer sont lus, et seulement leurs prévisions des 7 derniers jours : une plus ancienne n'a plus de pas devant maintenant. Quand deux modèles montrés prévoient la même mesure pour une unité, celui importé le premier est gardé : un point n'a qu'une couleur. `GET /forecasts/follows?unit=&metric=&at=` ne rend pas une prévision de plus : il rend ce qui découle de celle d'une unité à un instant, calculé par les formules que le projet a déclarées (A15). `GET /forecasts/options?unit=&metric=&at=` non plus : il rend ce que chaque type d'action du projet changerait à cette prévision et à ce qui en découle, par un compte (A16). `POST /forecasts/decisions` enregistre l'action qu'une personne a retenue sur cette prévision, et `GET /forecasts/decisions?unit=` rend les décisions d'une unité, chacune avec ce que le jumeau relevait quand son instant est venu (A17). `GET /forecasts/past?unit=&model=&lead=` regarde en arrière : il rend ce qu'un modèle montré avait prévu pour une unité sur les derniers jours, tenu contre ce qui a été mesuré depuis, selon les règles qui suivent.
- **Une prévision passée se tient contre ce qui a été mesuré.** Le bilan d'un modèle est fait de trois erreurs moyennes. Pour se fier à sa fourchette, une personne veut la voir : ce que le modèle avait dit pour les derniers jours, ce que le jumeau a mesuré ensuite, et l'écart entre les deux. `GET /forecasts/past` le rend pour une unité (`unit`), un modèle (`model`, sa clé) et un délai en heures (`lead`).
- **Quelle prévision est gardée pour une heure.** Un modèle à l'essai tourne plusieurs fois par jour, et chaque passage prévoit de nouveau la même heure, de plus près. « Ce que le modèle avait dit pour cette heure » n'a donc pas une seule réponse tant qu'un délai n'est pas nommé. La règle est la même pour chaque pas : on garde la dernière prévision que le modèle a figée au moins ce délai avant le pas, et ses valeurs basse, probable et haute pour ce pas sont tenues contre ce que le jumeau y a mesuré. Une prévision faite plus près que le délai est écartée : elle en savait plus qu'une prévision de ce délai. Quand un passage n'a rien figé, c'est la prévision d'avant qui est gardée, et la réponse dit de combien de pas elle précède le pas (`madeBefore`).
- **Le délai.** Il se compte depuis l'origine d'une prévision : la fin de l'historique montré au modèle. Le calcul, lui, tourne 25 à 90 minutes après cette origine. Le délai est un nombre entier de pas du modèle, donné en heures : un multiple de 24 pour un modèle au pas d'un jour. Il reste sous l'horizon : un modèle qui prévoit 72 heures n'a rien figé 72 heures avant une heure dont il parle. Avec un modèle qui tourne toutes les 6 heures et un délai de 24 heures, la prévision gardée pour une heure a été faite 24 à 29 heures avant elle. Un délai qui ne tient pas ces règles est refusé avec sa raison (`PAST_REFUSED`). La réponse dit à quel rythme le modèle tourne (`everyHours`) ; un modèle au pas d'un jour tourne une fois par jour, quel que soit le rythme noté sur lui.
- **La fenêtre.** 7 jours par défaut, 30 au plus (`days`) : un mois, aussi loin que regarde la frise de la page Network (D10). Au pas d'une heure, cela fait 720 pas, bien en deçà de ce qu'une lecture de grille rend en une fois (3 000, D12). Elle est plus large que la quinzaine de la règle d'affichage, et c'est voulu : la règle décide si le modèle est montré, et ce qu'un modèle montré avait figé avant cette quinzaine reste ce qu'il avait dit. Elle finit au début du pas en cours, qui n'a pas été mesuré en entier et reste dehors.
- **Les mêmes relevés que le bilan.** Ce qui a été mesuré est lu comme le bilan du modèle le lit : la série gardée de la mesure (D12), sur la grille du modèle, une valeur tenant aussi longtemps que le modèle le dit (`holdHours`), avec tout ce qu'on sait aujourd'hui. Le tracé et le bilan ne peuvent pas se contredire sur ce qui s'est passé.
- **Un relevé tient, et la réponse dit combien de temps.** Comme dans le bilan, un relevé est en vigueur jusqu'au suivant, et pendant `holdHours` heures au plus ; quand le modèle n'en fixe pas, jusqu'au suivant, si tard qu'il vienne. Un pas mesuré ainsi porte un relevé reporté, et il compte : une source qui se tait une heure n'efface pas ce qu'elle a dit. La réponse porte cette durée (`holdHours`), pour qu'un écran puisse l'écrire. Passé ce temps sans relevé plus récent, le pas est un trou.
- **Rien n'est comblé.** Un pas reste un trou quand aucune prévision n'a été figée assez tôt avant lui, quand aucune ne va jusqu'à lui, quand la prévision gardée n'a pas ses trois valeurs pour lui, ou quand aucun relevé n'est en vigueur pour lui. Il vaut `null` dans la réponse et ne compte dans aucun chiffre. Une prévision plus ancienne n'est jamais mise à la place d'une plus récente à qui une valeur manque : ce serait faire passer une prévision plus vieille pour ce que le modèle disait à ce délai.
- **Ce que la réponse porte, pas à pas.** Une valeur par pas de la fenêtre, le plus ancien d'abord, dans des tableaux de même longueur : ce qui a été mesuré (`measured`) ; les trois valeurs de la prévision gardée (`low`, `likely`, `high`) ; de combien de pas elle précède le pas (`madeBefore`) ; l'écart, la valeur probable moins la mesure, au-dessus de zéro quand le modèle avait prévu trop haut (`gap`) ; et cet écart en part de ce qui a été mesuré, là où la mesure est au-dessus de zéro (`gapShare`). `origins` compte les prévisions distinctes dont viennent les valeurs gardées.
- **Les chiffres de la fenêtre.** `summary` ne compte que les pas où la prévision gardée et la mesure ont toutes deux une valeur (`n`). Combien de relevés sont tombés dans la fourchette, au-dessus d'elle et en dessous : les trois font `n`. La part de ceux tombés dans la fourchette (`insideShare`), pour qu'un écran n'ait rien à diviser. L'écart moyen entre la valeur probable et la mesure, sans son signe, dans l'unité de la mesure (`meanGap`) ; cet écart en part de la mesure moyenne sur les mêmes pas (`gapShare`), absent quand cette moyenne n'est pas au-dessus de zéro. Le biais (`bias`) : la moyenne de l'écart avec son signe, au-dessus de zéro quand le modèle a prévu trop haut en moyenne. L'écart le plus large (`widest`) : son pas, le premier à écarts égaux, ce qui était prévu, ce qui a été mesuré, l'écart avec son signe et sa part de la mesure. Les valeurs prévues et les écarts sont arrondis à trois décimales, les parts à quatre.
- **Ce n'est pas le bilan.** Le bilan d'un modèle compte tous les pas de son horizon, à toutes les unités, sur 14 jours. Ceci est une unité, à un délai : les deux ne sont pas faits pour donner le même chiffre.
- **Seul un modèle montré donne quelque chose.** Une fois la demande bien formée et le modèle trouvé, la règle d'affichage passe avant tout le reste, lue dans le dernier calcul gardé sur le modèle (`standing`), comme pour `GET /forecasts` : un modèle qui n'est pas à l'essai, que la règle ne montre pas, ou qui est la référence, rend `past: null`, sans qu'aucune prévision ni aucun relevé ne soit lu. Un modèle qui n'a pas gagné sa place ne donne rien à un écran, du passé comme de ce qui vient. Une demande mal formée est refusée avant cela (400) : le délai est un nombre entier d'heures, de 1 à 8 064, la fenêtre va de 1 à 30 jours, l'unité est un identifiant du jumeau. Une clé qui ne nomme aucun modèle du projet aussi (404). `PAST_REFUSED` ne dit que le délai qui n'est pas un nombre entier de pas du modèle, ou qui atteint son horizon. L'identifiant de l'unité est lu sans égard à la casse.
- **Lire le passé n'écrit rien.** Les prévisions figées et les relevés sont lus, et c'est tout. Chaque chiffre est compté par le programme, aucun par un modèle de langage. Ce sont des valeurs agrégées d'une unité, jamais rien sur une personne.
- **Sur la page Network.** Ces lectures sont ce que la page Network affiche : un bloc dans l'inspecteur d'un site, où la prévision est dessinée après ce qui a été mesuré, et où ce que le modèle avait prévu ces sept derniers jours est tenu contre ce qui a été mesuré depuis ; la prévision sur la frise, à part de la mesure, et, derrière la série, ce que le modèle avait prévu sur la fenêtre de la frise ; et la carte, qu'on peut peindre à 6, 24 ou 48 heures d'ici d'après la prévision de chaque site (D10). Aucun autre écran ne montre une prévision, et celui-ci ne décide de rien : il dessine ce que la règle laisse passer.
- **L'écran.** Models › Models, la page sur laquelle la section s'ouvre. En tête, une seule liste de tous les modèles du projet, quelle que soit leur origine : ce que chacun prévoit, où il tourne et à quel rythme, où il en est (« Shown », « On trial », « Tried on the past », « Verified », « Imported »), et son bilan, l'erreur moyenne sur les pas mesurés. Les deux règles de référence y ont leur ligne (« Reference »), avec l'erreur qu'elles ont faite sur les mêmes pas ; une règle importée comme modèle n'est pas dite deux fois. Un modèle sans prévision figée notée écrit « No record yet ». Un modèle entraîné dans le Workbench n'y est pas : il ne peut pas encore être rattaché à une mesure du jumeau, et la page le dit. Sous la liste, une carte par modèle. Chaque modèle y montre d'où il vient, ce qu'il prévoit, et le chemin qu'il a fait : importé, contrat vérifié, rejoué sur le passé, à l'essai, montré. Les étapes se font dans cet ordre : on ne rejoue pas un modèle dont le contrat n'est pas vérifié, et on ne met pas à l'essai un modèle qui n'a pas été rejoué. Le formulaire d'import suit le même ordre : d'où il vient, ce qu'il prévoit, ce qu'on lui montre. Il dit où partent les séries avant que rien ne parte, et que rien ne part pour la référence. Les séries compagnes se choisissent dans ce que le projet garde. Un essai sur le passé est titré « not a forecast », et ses trois erreurs sont posées côte à côte, en tout et à quelques pas de l'horizon, la plus basse marquée.
- **L'écran ne demande aucune clé.** Aucun champ ne masque ce qu'on tape : il n'y a pas de secret à saisir. Le champ d'un modèle hébergé prend le nom d'une variable, et refuse ce qui ne commence pas par `MODEL_KEY_` avant tout envoi. De l'adresse d'un modèle, l'écran ne montre que l'hôte.
- **Ce que le jumeau ne contient pas est écrit.** Les lits d'étage, le personnel et les appels au 811 ne sont pas dans le jumeau : l'écran le dit, parce qu'aucun modèle ne peut les voir. Sans service de modèle, il dit aussi que tout fonctionne avec la référence.
- **Les états.** Importé, vérifié, essayé, à l'essai. « Montré » n'est pas un état rangé : c'est la règle ci-dessus.
- **Importer, vérifier, essayer, mettre à l'essai et retirer sont gardés au journal d'audit**, avec ce qui est parti et vers où.
- **Ce qui manque.** Une prévision se lit site par site : sur la fiche, sur la frise, et sur la carte peinte à un moment à venir. Rien n'est prévu pour une région ni pour le réseau entier, et la carte ne dit pas la fourchette d'un site, seulement sa valeur probable. Le service de modèles ne tourne que là où un administrateur l'a créé et a posé `MODEL_SERVICE_URL` ; ailleurs, seuls la référence et un modèle hébergé à une adresse peuvent être appelés. Le service calcule sur processeur, sans carte graphique, une demande à la fois : une demande lourde (beaucoup d'unités, un long historique, plusieurs séries compagnes) peut dépasser le délai que l'API accorde à un modèle (`MODEL_TIMEOUT_MS`). Un modèle ne s'ajoute pas depuis le Studio : ni fichier téléversé, ni nom de dépôt tapé dans un champ. L'écran ne laisse pas encore choisir une partie des unités : un modèle prévoit pour toutes celles qui portent la mesure. Un essai sur le passé a une origine par jour seulement. Ce qu'un modèle avait prévu se tient contre la mesure une unité et un délai à la fois, sur 30 jours au plus, et ce que disaient alors les deux règles à battre n'y est pas rendu. Une seule mesure d'erreur, l'écart absolu moyen, tirée vers le haut par les petites unités où une civière déplace beaucoup le pourcentage. Aucune série compagne connue d'avance en dehors du calendrier : ni jours fériés, ni météo prévue. Ce que le jumeau ne contient pas (les lits d'étage, le personnel, les appels au 811) ne peut pas être montré à un modèle.

**Code.** `backend/src/services/forecast-contract.ts` (`checkForecast`, `checkRequest`, `boundsOf`, `referenceOf`, `referenceForecast`, `tallyInto`, `scoreOf`, `beatsReference`), `forecast-models.ts` (`checkModelDraft`, `importModel`, `buildRequest`, `askModel`, `sentTo`, `verifyModel`, `originsOf`, `backtestModel`, `modelOffer`), `forecast-trial.ts` (`dueOrigin`, `setTrial`, `runTrial`, `displayRule`, `scoreFrozen`, `computeStanding`, `shownForecasts`, `shownForecastsOfMetric`, `runAllTrials`, `startForecastTrials`), `forecast-past.ts` (`pastOf`, `forecastPast`, `replayTally`, `networkReplay`, `REPLAY_UNITS_MAX`, `PAST_DAYS`, `PAST_DAYS_MAX`), routes `backend/src/routes/forecast-models.ts`, migrations `074_forecast_model.sql` et `075_forecast_issued.sql` ; `frontend/app/studio/lab/ImportedModelsTab.tsx`, `imported-models.ts`, `lab-tabs.ts`, `frontend/app/studio/forecast-models-api.ts`. Le service de modèles : `model-service/models.json` (le catalogue), `app/catalog.py` (`parse_catalog`, `weights_problem`), `app/contract.py` (`read_request`, `check_forecast`, `answer_of`), `app/adapters/chronos2.py` (`Chronos2Adapter`), `app/main.py` (`Registry`, `create_app`), `scripts/fetch_weights.py`, `scripts/try_model.py` (le vrai modèle, lancé à la main) ; côté API, `outgoing` (`forecast-contract.ts`), `servedModels` et `serviceSays` (`forecast-models.ts`).
**Tests.** `forecast-contract.unit.test.ts` (le contrat accepté et refusé avec sa raison, la référence, la dernière valeur, la notation), `forecast-models.unit.test.ts` (ce qui est déclaré, la clé, où part la requête, les étiquettes opaques, une unité à l'historique trop court, l'essai qui ne voit rien d'après l'origine, les trois erreurs, un contrat rompu), `forecast-trial.unit.test.ts` (l'origine due, une prévision figée une fois et jamais modifiée, aucune prévision en retard, la règle d'affichage, la référence jamais montrée, ce qu'un écran reçoit, ce qu'une carte reçoit pour une mesure), `forecast-past.unit.test.ts` (la prévision gardée pour un pas, une origine manquée qui n'est pas inventée, un trou jamais comblé depuis une prévision plus ancienne, les chiffres comptés sur les seuls pas comparés, un modèle au pas d'un jour, un modèle que la règle ne laisse pas passer, un délai refusé, une fenêtre d'un jour à un mois, qu'une lecture de grille contient, rien n'est écrit, la route et ce qu'elle demande), `routes/forecast-models.unit.test.ts` ; `lab/imported-models.test.ts`, `lab/ImportedModelsTab.test.tsx` (l'import, un modèle ouvert choisi dans la liste du service, aucune clé saisie, ce qui est parti et vers où, les trois erreurs, la mise à l'essai), `lab/lab-tabs.test.ts`. Le service de modèles, dans `model-service/tests/` : `test_contract.py` (une requête acceptée, refusée avec sa raison, rien au-delà du contrat ; une réponse tenue avant de sortir), `test_catalog.py` (une révision exacte, jamais de pickle, des poids à la bonne révision), `test_chronos2.py` (un trou reste un trou, une série connue d'avance coupée à l'origine, les centiles remis dans l'ordre et dans les bornes, aucun modèle chargé à la lecture), `test_service.py` (ce qui est servi, un modèle inconnu, pas en bonne santé avant d'être prêt, une réponse fausse qui ne sort pas, aucune base). Aucun test ne charge le vrai modèle.

## D1. Extraction clinique

**But.** Tirer d'un texte clinique des concepts codés et leur contexte, sans modèle génératif.

```mermaid
flowchart TD
    A["Texte clinique"] --> B["Repérage des mentions"]
    B --> C["Plongement de chaque mention"]
    C --> D["Recherche des descriptions SNOMED les plus proches,<br/>dans Postgres"]
    D --> E{"Proximité et marge sur le suivant"}
    E -->|"nettes"| F["Résolu"]
    E -->|"douteuses"| G["Signalé"]
    E -->|"insuffisantes"| H["Non résolu"]
    A --> I["Contexte par règles, en français et en anglais :<br/>affirmé ou nié, sujet, temporalité"]
    F --> J["Décision : accepter, signaler, faire remonter"]
    G --> J
    I --> J
    J --> K{"Persistance demandée ?"}
    K -->|"oui"| L["Constat clinique écrit dans l'ontologie,<br/>avec sa provenance"]
```

**Règles.** La correspondance SNOMED n'utilise que la base Postgres d'Obscyro. Un patient n'est rattaché que par un identifiant explicite, jamais deviné depuis un nom ou le texte.

**Code.** `nlp-service/app/main.py`, `ner.py`, `context.py`, `embeddings.py`, `pg_index.py` ; `backend/src/services/persist-extract.ts`. **Tests.** `nlp-service/tests/`, `persist-extract.integration.test.ts`.

## D2. Pipelines de données

**But.** Transformer des jeux de données en objets de l'ontologie ou en d'autres jeux, par un graphe de nœuds.

```mermaid
flowchart LR
    A["Entrée : dataset_input"] --> B["Table : filter, select, derive, cast,<br/>expand, join, latest"]
    B --> C["Texte clinique : text_field,<br/>extract_snomed, validate_confidence"]
    B --> D["Sorties : object_output, dataset_output"]
    C --> D
```

**Règles.** La liste des sortes de nœuds existe en un seul endroit (`NODE_KINDS`) : le schéma de la route est construit à partir d'elle, pour qu'un nœud accepté soit toujours un nœud exécutable. Les objets écrits passent par l'identité (D3). Les canaux d'ingestion (`channel-runner.ts`) font le même travail pour une charge utile reçue par webhook ou par appel REST.

**Code.** `backend/src/services/pipeline.ts`, `channel-runner.ts`, `rest-connector.ts`, `connectivity.ts`. **Tests.** `pipeline*.unit.test.ts`, `channel-*.unit.test.ts`, `rest-connector*.unit.test.ts`.

## D3. Identité des objets

**But.** Dire quelles propriétés font qu'un objet est « la même chose réelle », pour que deux pipelines ne créent pas deux fois le même lit.

```mermaid
flowchart TD
    A["Objet à écrire"] --> B["Clés d'identité déclarées sur son type"]
    B --> C{"Un objet porte déjà ces valeurs ?"}
    C -->|"oui"| D["Mise à jour de cet objet"]
    C -->|"non"| E["Création"]
    D --> F["Contrainte tenue par la base elle-même"]
    E --> F
```

**Règles.** L'identité est déclarée sur le type, pas fournie par le pipeline qui passe. La contrainte vit dans la base (migration 043).

**Code.** `backend/src/services/identity.ts`, `ontology.ts` (`upsertInstanceByIdentity`). **Tests.** `identity.unit.test.ts`.

## D4. Qualité des données

**But.** Contrôler chaque objet de l'ontologie par couches, de la plus simple à la plus statistique.

```mermaid
flowchart TD
    A["Un objet"] --> L1["L1 Forme : type de chaque propriété,<br/>code SNOMED existant"]
    L1 --> L2["L2 Valeur : bornes déclarées,<br/>pas de négatif, date valide"]
    L2 --> L3["L3 Cohérence : ordre des dates,<br/>objet sans aucun lien"]
    L3 --> L4["L4 Population : valeur aberrante<br/>parmi les objets du même type"]
    L4 --> L5["L5 Source : source muette depuis 7 jours,<br/>valeurs identiques répétées"]
    L5 --> L6["L6 Anomalie : écart interquartile<br/>ou écart robuste à la médiane"]
    L6 --> F["Constats, chacun avec sa couche et son code"]
```

**Règles.** En L6, l'un ou l'autre des deux tests suffit à signaler. Il faut au moins 12 valeurs du même type ; les seuils sont réglables (`DQ_IQR_K`, `DQ_ZSCORE_THRESHOLD`, `DQ_ANOMALY_MIN_SAMPLE`). Les couches L4 à L6 lisent toute la population, pour rester stables.

**Code.** `backend/src/services/data-quality.ts`. **Tests.** `data-quality.unit.test.ts`, `data-quality.integration.test.ts`.

## D5. Alertes du jumeau et signaux

**But.** Qu'un seuil franchi atteigne une personne en quelques secondes, où qu'elle soit dans le studio, avec de quoi juger : quelle unité, depuis quand, de quand date la valeur, et un clic vers l'unité et vers le signal. Une règle se déclenche à l'heure où le seuil est franchi, pas à l'heure où quelqu'un ouvre la page.

```mermaid
flowchart TD
    A["Évaluateur : une évaluation finie,<br/>attendre 5 s, ou deux fois sa durée si elle a été lente"] --> B["Projets qui ont au moins une règle"]
    B --> C["Métriques de chaque unité, sans lentille :<br/>la réalité, jamais un scénario.<br/>Chaque mesure qu'une règle surveille est datée<br/>sur ce qu'elle lit (D7)"]
    C --> D["Chaque règle qui regarde la mesure, évaluée"]
    C --> Z["Une fois par minute, après les alertes mesurées :<br/>les règles qui regardent une prévision (A20).<br/>Leurs alertes sont gardées à part et ne lèvent aucun signal"]
    Z --> K
    D --> E{"La condition"}
    E -->|"tient, et aucune alerte ne tient déjà<br/>cette unité et cette règle"| F["Alerte ouverte, avec deux heures :<br/>de quand date sa valeur, d'après ce que sa mesure lit<br/>(et sur quoi cet âge repose),<br/>quand la donnée a été écrite ici"]
    E -->|"tient, et une alerte la tient déjà :<br/>ouverte, ou accusée à une gravité au moins égale"| F2["Valeur, âge de la valeur et ce sur quoi il repose rafraîchis ;<br/>l'heure d'écriture qui a ouvert l'alerte ne bouge pas.<br/>Rien de nouveau n'est ouvert"]
    E -->|"tenait, et ne tient plus de façon démontrée"| G["Alerte résolue, qu'elle soit ouverte ou accusée"]
    F -->|"une personne accuse réception"| F3["Alerte accusée : elle quitte la liste des ouvertes<br/>et reste au dossier tant que la condition tient"]
    F3 -->|"évaluation suivante"| D
    F --> H["Pont lancé tout de suite, une passe à la fois"]
    G --> H
    H -->|"alerte ouverte sans signal"| I["Signal créé, titré une fois"]
    H -->|"alerte résolue"| I3["Note sur son signal : la condition ne tient plus.<br/>Le signal reste ouvert"]
    I --> I2["Réponses préparées pour ce type :<br/>retest demandé, en arrière-plan (A11)"]
    I --> J["Workflow : étapes, approbation au besoin.<br/>Une réponse préparée engagée le fait avancer (A9)"]
    F --> K["Fil d'alertes : GET /alerts/feed<br/>alertes ouvertes, unité nommée, âges, signal, dernière évaluation,<br/>et à part les alertes levées d'avance (ahead)"]
    I --> K
    K --> L["Cadre du studio : lu toutes les 3 s,<br/>une seule lecture pour toutes les pages"]
    L --> M["Pastille : combien sont ouvertes, et si la liste est à jour"]
    L --> N{"Alerte absente de la lecture précédente,<br/>et ouverte depuis ?"}
    N -->|"oui"| O["Bandeau sur toutes les pages, deux minutes :<br/>Situation, Open unit, Signal"]
    N -->|"non, ou première lecture"| M
    L --> P["Pages du jumeau : mêmes alertes sur la carte, la liste des unités, la fiche d'unité"]
    L --> Q["Response : le tableau se relit quand les signaux changent"]
    Q --> V{"Signal levé par une alerte résolue,<br/>et que personne n'a touché ?"}
    V -->|"non"| W["Vue Active, celle de l'arrivée :<br/>la carte dit si son alerte est accusée ou retombée"]
    V -->|"oui"| X["Vue Alert cleared : mis à part,<br/>et compté dans l'en-tête"]
    X -->|"une personne, un domaine, un motif"| Y["Clôture en lot : tous ou aucun,<br/>une ligne au journal de chaque signal, avec qui et pourquoi"]
    O -->|"clic sur Signal"| R["Response demande ce signal par son nom :<br/>il est listé même plus vieux que les 500 du tableau,<br/>et quelle que soit sa vue"]
    R --> S{"Dans ce projet ?"}
    S -->|"oui"| T["Sa fiche s'ouvre, dans son domaine"]
    S -->|"non"| U["L'écran dit que le lien ne mène à rien"]
```

**Règles.**
- **Cadence.** L'évaluateur se règle seul : une évaluation ne commence jamais avant la fin de la précédente, et l'attente vaut cinq secondes, ou deux fois la durée de la dernière évaluation si elle a été lente, sans dépasser trente secondes. Il ne peut donc pas prendre plus d'un tiers de l'attention de la base, quelle que soit la taille du jumeau. Une évaluation lente est écrite au journal du service.
- **Seule la réalité lève des alertes.** Une lecture faite à travers un scénario, ou à une autre date, n'évalue rien : une urgence qui déborde dans un « et si » ne doit pas arriver sur tous les écrans comme si elle arrivait.
- **Une règle dit ce qu'elle regarde.** La mesure telle que relevée, la prévision d'un modèle montré avec un préavis en heures, ou les deux (A20). Tout ce que cette section décrit vaut pour ce qui est mesuré. Une règle qui ne regarde que la prévision n'ouvre aucune alerte mesurée ; celles qu'elle avait ouvertes avant restent ouvertes, comme celles d'une règle supprimée : c'est une personne qui a changé un réglage, pas une condition qui est retombée. Une alerte levée d'avance n'est pas une alerte de cette section : elle est gardée à part, le fil la liste à part (`ahead`), elle n'entre dans aucun compte et ne lève aucun signal.
- **Une règle dit ce qu'elle liste.** Quand une règle lève une alerte, mesurée ou d'avance, la page Network donne à lire ce que l'établissement peut faire (D10) : par défaut, tous les types d'action qui valent au site. Une règle peut en nommer certains (`action_keys` dans la base, `actionKeys` dans l'API) : des clés de types d'action, une au moins, 24 au plus, chacune une fois, dans l'ordre donné. Le détail de son alerte ne liste alors que ceux-là. `null` veut dire tous, et c'est ce que fait toute règle qui existait déjà. Une liste sans élément est refusée, par l'API et par la base : « seulement ces actions », sans en nommer une, ne veut rien dire. Une clé dont le type d'action a été supprimé ou éteint reste dans la règle et ne liste rien ; la page Rules le dit sur la carte de la règle. La règle liste, elle n'applique rien : une personne décide, sur la page Network. Le chiffre d'une action ne dépend pas de la liste (A16).
- **Un réglage se retire comme il se pose.** `PATCH` avec `unitKind: null` rend la règle à tous les genres d'unité, et `actionKeys: null` lui fait lister de nouveau tous les types d'action. Un champ absent garde ce qui était réglé.
- **La résolution ne se fait jamais dans une lecture** : sous une lentille qui cache des unités, leur absence ressemblerait à un service vidé. L'échec d'un projet ne coûte pas leur évaluation aux autres.
- **Deux heures de plus que l'ouverture.** `observed_at` : quand la valeur était vraie, d'après l'horodatage que la source publie (D7) ; vide quand la source ne le dit pas. `written_at` : quand la donnée qui a fait franchir le seuil a été écrite ici ; fixée à l'ouverture. `created_at - written_at` est le temps que nous avons mis à voir le dépassement, mesuré sur chaque alerte. Une alerte ouverte trois secondes après son écriture peut porter sur une valeur vieille de cinquante minutes : l'écran dit les deux.
- **L'âge d'une alerte est celui de sa propre valeur.** Il se compte sur les sources que lit la mesure de la règle, pas sur tout ce qui est sous l'unité (D7). Une alerte d'occupation des civières, dans une unité qui porte aussi une station de qualité de l'air, a l'âge du relevé des civières : avant, elle prenait celui de la station, deux heures pour une valeur de quatorze minutes. Deux alertes de la même unité peuvent donc avoir deux âges. Et une valeur n'emprunte jamais l'âge d'une autre source : si ce que la mesure lit ne publie aucune heure, l'alerte dit que l'âge est inconnu, même quand une autre source de l'unité en a un. L'évaluateur et une lecture de l'arbre par une page datent de la même façon : le calcul reçoit les mesures que les règles surveillent.
- **Un âge dit ce qu'il vaut.** `observed_basis` garde ce sur quoi l'âge repose, tel que le jumeau le calcule pour la mesure de la règle (D7), et suit la valeur à chaque évaluation. `observed` : l'horodatage de la source, l'écran écrit « value read 37 min ago ». `partial` : une des sources que la mesure lit n'a publié aucune heure lisible, l'âge est un plancher et l'écran écrit « value read at least 2 h ago ». Les autres (`undeclared`, `unreadable`, `zone-unknown`, `empty`) : pas d'âge, l'écran écrit « age of the value unknown » et donne la raison, au survol dans le bandeau et en toutes lettres sur la fiche de l'unité. La raison parle de la mesure (« one of the sources this measure reads… »), pas de l'unité. Le qualificatif est dans le texte, pas dans une infobulle : un chiffre se répète sans son infobulle.
- **Le pont suit l'évaluateur.** Une évaluation qui ouvre ou ferme une alerte lance le pont aussitôt ; l'horloge propre du pont (quinze secondes) reste comme filet. Les passes du pont se suivent, jamais deux à la fois : « un signal par alerte » repose sur un `NOT EXISTS` que deux passes simultanées franchiraient toutes les deux.
- **Un signal qui s'ouvre fait retester ce qui a été préparé pour son type.** Le pont le demande après avoir créé le signal et n'attend pas la réponse : le retest tourne derrière, un run à la fois par projet, sans modèle de langage (A11). Un signal créé à la main le demande aussi.
- **Une seule lecture pour tout le studio.** Le cadre lit le fil d'alertes toutes les trois secondes et le donne à toutes les pages. Avant, chaque page avait son horloge : dix secondes sur la fiche d'unité, trente sur le globe, une requête par unité sur l'arbre, un bouton sur Response.
- **Ce qui est une nouvelle.** Une alerte est annoncée quand elle est dans une lecture, n'était pas dans la précédente, et s'est ouverte depuis cette lecture précédente (à deux minutes près, pour une alerte écrite pendant la lecture). La première lecture n'annonce rien : ces alertes étaient ouvertes avant qu'on regarde, et un écran qui crie quarante vieilles alertes à l'arrivée apprend à ne plus le lire. Une alerte déjà ouverte à la lecture précédente, qui n'entre dans la liste que maintenant parce que la liste était pleine, n'est pas une nouvelle.
- **Un écran qui revient annonce ce qu'il a manqué.** Ordinateur en veille, onglet gelé par le navigateur, réseau coupé : à sa première lecture, l'écran annonce ce qui s'est ouvert pendant qu'il ne lisait pas, et dit son retard (« on this screen 26 min after it opened »). Le compteur qui passe de 44 à 45 sans dire laquelle est le silence que ce bandeau doit empêcher. L'annonce dure deux minutes, ou jusqu'à ce qu'on la ferme ; la fermer ne touche pas à l'alerte.
- **Le silence n'est pas le calme.** Sans lecture réussie depuis quinze secondes, la pastille dit que la liste n'est plus à jour et depuis combien de temps ; la dernière liste lue reste affichée, marquée comme ancienne. La liste dit aussi quand les seuils ont été vérifiés pour la dernière fois.
- **Les âges se comptent sur l'horloge du serveur**, pas sur celle du poste : un ordinateur réglé cinq minutes de travers ne vieillit pas une alerte de cinq minutes.
- **Un clic.** Depuis une alerte : sa fiche de situation (`/studio/situation?alert=…&unit=…&signal=…`, D9), son unité (`/studio/live?unit=…`, la fiche s'ouvre seule) et son signal (`/studio/response?signal=…`). Depuis un signal : sa fiche de situation et son unité. Le lien porte le projet, et celui d'une alerte porte aussi son unité : la fiche sait quoi lire une fois l'alerte retombée.
- **Un lien trouve son signal, quel que soit son âge.** Le tableau Response ne liste que les 500 signaux les plus récents. Une urgence au-dessus de son seuil depuis des semaines a une alerte encore ouverte, et un signal bien plus vieux que cela. Le tableau demande donc à l'API le signal que le lien nomme (`?signal=` sur `GET /command-board`) : il est ajouté à la liste, en tête, fermé ou non, mis à part ou non, cherché dans ce projet et ce périmètre seulement. S'il n'y est pas, l'écran le dit au lieu de montrer un tableau où rien ne s'ouvre.
- **Un accusé de réception tient tant que la condition tient.** Accuser réception dit « vu », pas « fini ». L'alerte quitte la liste des alertes ouvertes : plus de pastille, plus d'anneau sur la carte, plus d'annonce. Elle reste au dossier comme accusée, et chaque évaluation la rafraîchit au lieu d'en ouvrir une autre : pas de nouvelle alerte, pas de nouveau signal, pas de nouveau bandeau pour cette unité et cette règle. Son signal dit « acknowledged » et ne reçoit pas la note « la condition ne tient plus ». Quand la condition cesse, l'évaluateur résout l'alerte accusée comme une alerte ouverte ; si la condition revient ensuite, c'est un nouvel épisode, donc une nouvelle alerte. Seule une alerte ouverte s'accuse : accuser une alerte déjà retombée ne change rien.
- **Un cran de gravité de plus est une nouvelle.** Un accusé couvre la gravité qui a été accusée. La gravité est celle de la règle : deux seuils sur la même métrique (un avertissement à 85 %, un critique à 100 %) sont deux règles, donc deux alertes, et accuser la première ne fait pas taire la seconde. Si la règle elle-même passe à une gravité plus haute que celle de l'alerte accusée, une nouvelle alerte s'ouvre. Une gravité abaissée reste couverte.
- **Le tableau montre d'abord ce qui demande quelqu'un.** Chaque signal dit ce qu'est devenue son alerte (`alert`) : elle tient (`holds`), elle est accusée et tient encore (`acknowledged`), elle est retombée (`cleared`), ou rien pour un signal qu'aucune alerte n'a levé. Response a deux vues. « Active », celle de l'arrivée : tout ce qui n'est pas mis à part. « Alert cleared » : les signaux levés par une alerte résolue et que personne n'a touchés. Un signal que quelqu'un a pris en main (avancé, décidé, annoté) reste dans la vue active même après que son alerte est retombée, avec la mention « alert cleared » sur sa carte : c'est un travail en cours, pas du bruit. « Touché » se lit au journal : une ligne écrite par une personne, ou une ligne qui n'est ni la détection ni une note. La note du pont est une note du système et ne compte pas.
- **Ce qui est mis à part est compté, jamais caché.** L'API rend trois chiffres sur tous les signaux ouverts, quelle que soit la vue (`counts` : ouverts, actifs, mis à part), et les deux onglets les affichent. `total` est le nombre de signaux de la vue demandée ; quand la liste s'arrête à 500, l'en-tête écrit « Showing 500 of 2,810 signals whose alert has cleared » plutôt que « 500 ».
- **Les compteurs par domaine se comptent en base**, sur tous les signaux ouverts de la vue et non sur les 500 listés : au-delà de 500 signaux, comptés sur la liste, ils étaient faux.
- **Clore en lot est une décision, pas un ménage.** Rien ne se ferme seul : une condition retombée n'est pas une condition réglée. Depuis la vue « Alert cleared », une personne ferme en une fois les signaux mis à part du domaine affiché, et doit écrire un motif. C'est une seule requête : tous se ferment ou aucun. Chaque signal reçoit sa propre ligne `closed` au journal, avec qui et pourquoi. Un signal que quelqu'un prend en main entre le compte affiché et le clic n'est plus mis à part et reste ouvert ; l'écran affiche le nombre réellement fermé.
- **La part de faux positifs se lit là où la règle se règle.** La page Rules de l'ontologie (`frontend/app/studio/manager/AlertRules.tsx`) écrit, sur la carte de chaque règle, ce que sont devenus les signaux qu'elle a levés : combien, combien d'ouverts, combien de clos, et parmi les clos combien une personne a fermés comme faux positifs, avec la part que cela fait. La part se compte sur les signaux clos, jamais sur tous : un signal ouvert n'a pas encore été jugé, et sans signal clos aucune part n'est donnée. Dessous, et à part, la carte écrit ce que sont devenues les alertes que la règle a levées d'avance (A20) : elles n'entrent dans aucun de ces comptes. Ceux clos en lot après une alerte retombée seule sont comptés à part. Les comptes portent sur les signaux, pas sur les alertes : une alerte sur une mesure qu'aucun type de signal ne réclame n'en lève aucun.
- **Trois façons de se fermer, jamais confondues.** Arrivé à la dernière étape de son workflow : traité. « Faux positif » : il n'aurait pas dû se lever (`false positive: …`). Clos en lot : réel, retombé seul, sans que personne ait eu à agir (`alert cleared: …`). Les mélanger rendrait les trois taux illisibles.
- Une alerte est une unité et une valeur agrégée, jamais une personne.

**Délai.** Du moment où une donnée est écrite ici au moment où l'alerte est à l'écran : au plus cinq secondes d'attente de l'évaluateur, la durée d'une évaluation, puis au plus trois secondes de lecture. Soit un peu plus de neuf secondes au pire.

**Code.** `backend/src/services/twin-alert-scheduler.ts` (`nextEvaluationDelay`, `evaluationPulse`, `evaluateProject`), `alert-bridge.ts`, `response-retest.ts` (`requestRetests`), `alert-feed.ts`, `signals.ts` (`listSignals`, `countSignals`, `countOpenSignals`, `countOpenByType`, `domainCounters`, `closeClearedSignals`, `ruleOutcomes`), `twin.ts` (`evaluateAlerts`, `checkLooksAt`, `listedActions`, `valueAgeOf`, `ackAlert`, `readsReality`, `getTwinTreeSnapshot`), `twin-alert-scheduler.ts` (`alertsOnFile`, `resolveAlerts`), routes `GET /v1/ontology/:env/alerts/feed`, `GET /v1/ontology/:env/twin/units/:id` et `PATCH /v1/ontology/:env/twin/alerts/:id` dans `backend/src/routes/twin.ts`, `GET /v1/ontology/:env/command-board` et `POST /v1/ontology/:env/signals/close-cleared` dans `backend/src/routes/signals.ts`, migrations `063_twin_alert_times.sql`, `064_twin_alert_observed_basis.sql` et `079_alert_rule_actions.sql` ; `frontend/app/studio/manager/alert-rules.ts` (`listsSaid`, `listedNames`, `ruleBody`) et `manager/AlertRules.tsx` pour ce qu'une règle liste, `frontend/app/studio/AlertFeed.tsx`, `alert-feed-state.ts`, `AlertBanner.tsx`, `StudioShell.tsx`, `signals-api.ts`, `response/ResponseView.tsx`, `live/UnitsView.tsx`, `live/UnitSheet.tsx`.
**Tests.** `twin-alert-scheduler.unit.test.ts`, `twin-alert-ack.unit.test.ts`, `alert-bridge.unit.test.ts`, `alert-feed.unit.test.ts`, `twin-value-age.unit.test.ts`, `signals.unit.test.ts`, `alert-ahead.unit.test.ts` (les types d'action qu'une règle liste : chacun une fois, jamais aucun, 24 au plus) ; `manager/alert-rules.test.ts` et `manager/AlertRules.test.tsx` (ce qu'une règle liste, dit sur sa carte et réglé dans son formulaire), `alert-feed-state.test.ts`, `AlertBanner.test.tsx`, `live/UnitSheet.test.tsx`, `response/ResponseView.test.tsx`, `platform-nav.test.ts`.

## D6. Métriques du jumeau

**But.** Laisser chaque établissement définir ses mesures, sans que le moteur sache ce qu'est un lit.

```mermaid
flowchart TD
    A["Définition : un agrégat,<br/>divisé au besoin par un second"] --> B["Objets du sous-arbre d'une unité,<br/>retenus par type, rôle et filtres"]
    B --> K{"L'agrégat"}
    K -->|"compte"| V["Valeur de la métrique pour l'unité"]
    K -->|"somme, moyenne, minimum,<br/>maximum, only"| C{"Combien d'objets retenus<br/>portent un chiffre ?"}
    C -->|"aucun objet retenu"| N["Pas de valeur : rien à lire ici"]
    C -->|"des objets, aucun chiffre"| W1["Pas de valeur, et sa raison (blank) :<br/>la source n'a publié aucun chiffre"]
    C -->|"un ou plusieurs"| D{"only ?"}
    D -->|"non"| V
    D -->|"oui, un seul chiffre"| V
    D -->|"oui, plusieurs"| W2["Pas de valeur, et sa raison (several) :<br/>des moyennes ne se moyennent pas"]
```

**Règles.** Rien ne repose sur un nom de type ou une valeur de statut écrits en dur : « lits occupés sur lits » est une définition, pas un cas particulier. La valeur d'une unité couvre tout son sous-arbre : l'occupation d'un hôpital est celle de ses services réunis, pas une moyenne de moyennes. Le calcul (`rollupFrom`) est séparé de ses lectures en base, et un test le tient contre l'export du jumeau sur un même jumeau : pour une unité sans sous-unité les deux donnent le même chiffre, et le chiffre de la page pour une unité est exactement la somme de ceux de l'export sur tout ce qui est sous elle.

**Une moyenne déjà faite ne se refait pas.** L'agrégat `only` rend la valeur du seul objet qui la porte, et rien quand plusieurs la portent. Il sert aux chiffres qui arrivent déjà en moyenne : deux urgences qui publient une durée de séjour de 4 h et de 12 h n'en ont pas une de 8 h à elles deux, puisque le fichier ne dit pas sur combien de personnes chacune est faite. Une unité qui contient plusieurs de ces objets n'a pas de valeur pour la mesure, et le dit. **Une mesure sans valeur donne sa raison quand elle en a une** (`withheldOf`) : `several`, plusieurs moyennes qu'on ne moyenne pas ; `blank`, ce que la mesure lit est bien là mais la source n'a publié aucun chiffre. Sans raison, c'est que rien de ce que la mesure lit n'est lié à l'unité. **Une mesure peut être une durée** (unité `hours`) : tenue en heures décimales, écrite en heures et minutes (« 5 h 59 »).

**Code.** `backend/src/services/twin-metrics.ts`, `twin.ts` (`rollupAllUnits`, `rollupFrom`, `withheldOf`), migration `068_twin_metric_hours.sql`. **Tests.** `twin-daily-figures.unit.test.ts`, `twin-metrics.unit.test.ts`, `twin-self-rollup.unit.test.ts`, `twin-figures.unit.test.ts`.

## D7. Fraîcheur d'une valeur

**But.** Mesurer l'âge d'une valeur depuis le moment où elle était vraie, pas depuis notre dernier téléchargement. Et dater chaque valeur sur ce qu'elle lit : l'âge d'une unité entière et l'âge d'une de ses mesures sont deux réponses.

```mermaid
flowchart TD
    A["Un âge à donner"] --> B{"De quoi ?"}
    B -->|"d'une unité entière"| C["Tout ce qui est sous l'unité"]
    B -->|"d'une mesure, là où elle a une valeur"| D["Seulement ce que la mesure regarde :<br/>les types et les rôles de sa définition,<br/>avant ses filtres"]
    C --> E{"Des objets, et une propriété déclarée<br/>comme portant le moment de la mesure ?"}
    D --> E
    E -->|"aucun objet"| X1["Pas d'âge : rien n'est lié (empty)"]
    E -->|"aucune propriété déclarée"| X2["Âge inconnu, et dit comme tel (undeclared)"]
    E -->|"une ou plusieurs"| F["Pour chaque propriété déclarée :<br/>l'horodatage le plus récent parmi les objets"]
    F --> G{"Comment il est écrit"}
    G -->|"avec son fuseau"| H["Lu tel quel"]
    G -->|"date et heure sans fuseau,<br/>l'heure sur un ou deux chiffres"| I["Placé sur l'horloge déclarée.<br/>Sans horloge déclarée : zone-unknown"]
    G -->|"une date sans heure"| J["Le début de ce jour sur l'horloge déclarée :<br/>le plus vieux que la lecture puisse être"]
    G -->|"autre chose, ou un horodatage coupé"| K["Illisible (unreadable)"]
    H --> L{"Combien de propriétés déclarées<br/>ont donné une heure ?"}
    I --> L
    J --> L
    K --> L
    L -->|"toutes"| M["L'âge de la plus vieille (observed)"]
    L -->|"une partie"| N["L'âge de la plus vieille de celles lues :<br/>un plancher (partial)"]
    L -->|"aucune"| O["Âge inconnu, avec la raison de la première"]
    M --> P{"La propriété que la mesure lit<br/>déclare-t-elle une période ?"}
    N --> P
    P -->|"non"| Q["L'âge est celui de la valeur"]
    P -->|"la veille (previous_day)"| R["La valeur est un chiffre de la veille.<br/>L'âge est celui du relevé qui l'a publiée"]
```

**Règles.**
- **Le moment est déclaré, jamais deviné** : une colonne qui ressemble à une date n'est pas forcément l'heure de la mesure. Un horodatage sans fuseau et sans fuseau déclaré est rapporté illisible plutôt qu'interprété.
- **Une heure écrite sur un seul chiffre se lit.** Le fichier des urgences du MSSS écrit `2026-11-19T9:45` de minuit à dix heures, et `2026-11-19T10:45` ensuite. Lu strictement, le premier était refusé : dix heures par jour, aucun relevé d'urgence n'avait d'âge, et chaque alerte disait « age of the value unknown » jusqu'à ce que l'heure passe à deux chiffres. Seule l'heure est complétée. Un horodatage coupé (`2026-11-19T9:`) reste illisible : ce qui manque n'est jamais comblé, et l'heure de notre téléchargement ne le remplace jamais.
- **Une date sans heure se lit comme un jour.** `2026-07-02`, ce que publie un registre ou un prélèvement hebdomadaire, désigne un jour sur l'horloge déclarée. L'âge se compte depuis le début de ce jour : le plus vieux que la lecture puisse être. Il peut donc être trop grand d'un jour au plus, et jamais trop petit. Comme une heure sans fuseau, une date a besoin d'une horloge déclarée.
- **Deux âges, deux questions.** L'âge d'une unité répond à « tout ce que je vois ici est-il à jour ? » : il se compte sur tout ce qui est sous elle, et prend la plus vieille de ses sources. L'âge d'une valeur répond à « de quand date ce chiffre ? » : il se compte sur ce que sa mesure regarde. Dans une unité qui reçoit un relevé de civières et un relevé de qualité de l'air, les deux diffèrent, et les deux sont justes. L'écran les nomme : « Oldest source » pour l'unité, « This value was read… » pour la valeur.
- **Ce qu'une mesure regarde.** Les types et les rôles que sa définition nomme, avant ses filtres : un compte de lits fermés a été fait en regardant tous les lits, donc il a l'âge de leur dernière lecture, et un compte de zéro a un âge lui aussi. Une mesure intégrée le dit dans son nom : `count:Lit` regarde les lits, `mean:attente` ce qui déclare ce nombre ; `linkedInstanceCount` et `freshnessSeconds` portent sur tout ce qui est sous l'unité, et leur âge aussi.
- **Une valeur n'emprunte pas l'âge d'une autre source.** L'âge d'une unité ne compte que les horodatages déclarés. Un relevé d'eaux usées qui ne déclare aucune heure, à côté d'une station qui en déclare une, laisse à l'unité l'âge de la station. La valeur des eaux usées, elle, n'a pas d'âge, et le dit avec sa raison.
- **Une mesure n'est datée que là où elle a une valeur.** Une unité sans station de qualité de l'air n'a pas d'indice, donc rien à dater.
- **Une heure dans le futur n'est pas ramenée à zéro.** Un âge négatif signale une horloge fausse quelque part ; l'afficher comme « à l'instant » la cacherait.

- **Un chiffre de la veille se déclare.** Le relevé horaire des urgences republie chaque heure la durée moyenne de séjour des personnes parties la veille : la ligne est datée de 17 h 45 aujourd'hui, et le chiffre est d'hier. Daté par sa ligne, il se lirait « il y a 14 minutes ». Une propriété numérique peut donc déclarer la période qu'elle décrit (`period: previous_day`, réglable dans l'éditeur d'un type, « Describes »). Une mesure qui lit une seule propriété ainsi déclarée porte cette période avec son âge, et l'âge est alors celui du relevé qui a publié le chiffre : l'écran écrit « Yesterday's average, published 14m ago », jamais « This value was read 14m ago ». Tous les objets que la mesure lit doivent déclarer la même période ; sinon aucune n'est retenue. Rien n'est deviné : une colonne d'heures a la même allure, qu'elle soit de la dernière heure ou de la veille. Limite : une alerte levée sur une telle mesure garde dans le bandeau la phrase d'une valeur de l'heure ([issue 40](https://github.com/V1ktor7/obscyro/issues/40)).
**Code.** `backend/src/services/observed-at.ts` (`readStamp`, `freshnessOf`, `freshnessAcross`), `twin-metrics.ts` (`metricLooksAt`), `twin.ts` (`measureReads`, `agesOfValues`, `valueAgeOf`, `rollupFrom`, `selfRollup`, `rollupPlaces`) ; `frontend/app/studio/twin-ui.ts` (`formatReadingAge`, `explainFreshness`), `alert-feed-state.ts` (`valueAge`), `live/UnitSheet.tsx`, `live/unit-trends.ts` (`agePhrase`), `property-schema.ts` (`VALUE_PERIODS`), `twin.ts` (`periodOfMeasure`).
**Tests.** `observed-at.unit.test.ts`, `twin-value-age.unit.test.ts`, `twin-self-rollup.unit.test.ts` ; `twin-ui.test.ts`, `alert-feed-state.test.ts`, `live/UnitSheet.test.tsx`, `twin-daily-figures.unit.test.ts`, `live/unit-trends.test.ts`.

## D8. Correspondance de zones

**But.** Lire un signal mesuré sur une géographie (un bassin d'égout, une station) sur les territoires du réseau.

```mermaid
flowchart TD
    A["Signal par zone source"] --> B["Recouvrements : part de chaque zone<br/>qui revient à chaque territoire"]
    B --> C{"Base du poids"}
    C -->|"population"| D["Préférée dès qu'elle existe"]
    C -->|"surface ou déclarée"| E["Admise, et étiquetée comme telle"]
    D --> F{"Nature de la quantité"}
    E --> F
    F -->|"un compte"| G["Les parts s'additionnent"]
    F -->|"une concentration, un taux"| H["Moyenne pondérée"]
```

**Règles.** Pondérer par la surface trompe : un bassin qui couvre 30 % des hectares peut porter 70 % des gens. Deux usines à 500 copies par litre ne font pas 1 000.

**Code.** `backend/src/services/zone-correspondence.ts`. **Tests.** `zone-correspondence.unit.test.ts`.

## D9. Lecture du direct et fiche de situation

**But.** Dire ce qui se passe maintenant, à l'analyste comme à la personne, avec les chiffres mêmes que les écrans montrent et l'âge de chacun. Une alerte ouvre une fiche qui se lit en entier sans le modèle de langage.

```mermaid
flowchart TD
    A["Une lecture du direct (readLive) :<br/>réalité seulement, une fois par question ou par fiche"] --> B["Arbre des unités"]
    A --> C["Calcul de la page des unités (rollupAllUnits) :<br/>tout ce qui est sous l'unité, sous-unités comprises"]
    A --> D["Fil d'alertes du bandeau (readAlertFeed)"]
    A --> E["Mesures définies par l'organisation,<br/>nombre de règles d'alerte,<br/>signaux ouverts par étape"]
    D --> F["Signaux levés par les alertes listées :<br/>type, étape, rang dans le workflow"]
    B --> G["unitNow : mesures arrondies comme la page,<br/>chacune avec l'âge de sa propre valeur,<br/>ce qui est sous l'unité par type,<br/>âge de l'unité entière, alertes de l'unité"]
    C --> G
    D --> H["alertsNow : alertes, la pire d'abord,<br/>valeur, depuis quand, âge de la valeur,<br/>signal et étape, dernière vérification des seuils"]
    E --> H
    F --> H
    G --> I["Outil unit_now de l'analyste"]
    H --> J["Outil list_alerts de l'analyste"]
    G --> K["Fiche de situation : GET /situation<br/>nommée par une unité, une alerte ou un signal"]
    H --> K
    K --> L{"L'alerte nommée est-elle<br/>parmi les alertes ouvertes ?"}
    L -->|"oui"| M["Sa lecture, avec l'âge de sa valeur"]
    L -->|"non"| N["La fiche dit qu'elle n'est plus ouverte ;<br/>l'unité est lue quand même"]
    K --> O{"Un signal est nommé ?"}
    O -->|"oui, dans ce projet"| P["Son type, son étape et le chemin de son workflow,<br/>même si son alerte est retombée"]
    O -->|"oui, ailleurs"| Q["Refus : signal introuvable"]
    K --> R["Question déjà écrite par le programme,<br/>d'après l'unité et l'alerte"]
    O -->|"oui, dans ce projet"| S["Réponses préparées pour son type, et ce que leur test vaut ;<br/>le retest de chacune sur l'état du moment (A11) ;<br/>décisions déjà prises sur ce type de signal (A9)"]
```

**Règles.**
- **Une lecture, deux lecteurs.** Ce que l'analyste reçoit de `unit_now` et ce que la fiche montre pour la même unité sortent de la même fonction (`unitNow`), de même pour une alerte (`alertNow`). L'écran et l'analyste ne peuvent pas donner deux chiffres pour un même service.
- **La source de l'écran, pas celle du moteur.** La lecture part du calcul de la page des unités et du fil d'alertes du bandeau, pas de l'export (B1) : l'export ne compte que ce qui est rattaché à l'unité elle-même. Un test tient les deux ensemble (D6).
- **Arrondi comme la page.** Une mesure est rendue à l'analyste comme la page l'écrit : un pourcentage sans décimale, un rapport à deux décimales. Il n'a pas à arrondir, donc il ne peut pas arrondir autrement.
- **Un âge dit ce qu'il vaut.** Exact (« value read 37 min ago »), plancher (« value read at least 2 h ago ») quand une des sources lues n'a publié aucune heure, ou inconnu avec sa raison. Ce sont les trois cas du bandeau (D5), dans les mêmes mots. L'heure où la donnée a été écrite ici est donnée à part : ce n'est pas l'âge de la valeur.
- **Chaque chiffre a son âge.** Une alerte et une mesure portent l'âge de ce que la mesure lit (D7). L'unité garde le sien, celui de la plus vieille de toutes ses sources, qui répond à une autre question et peut être plus vieux que celui d'une de ses valeurs. La fiche montre l'âge de chaque mesure dans sa case, et nomme celui de l'unité (« Oldest source under this unit »). L'analyste reçoit les deux, avec ce que chacun veut dire.
- **Rien d'ouvert n'est pas rien à signaler.** La lecture dit combien de règles d'alerte existent et quand les seuils ont été vérifiés pour la dernière fois. Sans aucune règle, elle dit que rien ne pouvait s'ouvrir.
- **Réalité seulement.** Aucun scénario ne lève d'alerte, et un chiffre en direct lu à travers un « et si » parlerait d'un monde qui n'existe pas.
- **Le passé n'est pas dans cette lecture.** La lecture est celle de maintenant ; elle le dit, à l'analyste et sur la fiche. Ce qu'une mesure valait plus tôt est gardé ailleurs (D11) : la page de l'unité le montre, et la fiche ne suit que la mesure qui a levé son signal, depuis sa levée (A9).
- **La fiche n'attend pas le modèle.** `GET /situation` n'appelle aucun modèle et n'écrit rien. La question à l'analyste est écrite par le programme ; la poser est un geste de la personne.
- **Un signal se cherche dans son projet.** Un signal d'un autre projet est introuvable, qui que soit l'appelant.
- **Un signal apporte ce qui a été préparé pour son type.** Les réponses préparées, avec les chiffres de leur test et ce qu'il vaut aujourd'hui, ce que le moteur en a fait à l'ouverture du signal (le retest, A11), et les décisions déjà prises sur des signaux de ce type (A9). Une fiche sans signal n'en montre pas : rien n'y dit de quel type il s'agit. La fiche dit aussi si une réponse peut être engagée maintenant, et pourquoi non.
- **À l'écran.** La fiche (`/studio/situation`) se relit toutes les trente secondes, et toutes les cinq secondes tant qu'une réponse préparée est en file ou en cours de retest, pour que le résultat s'affiche sans clic ; seule la lecture la plus récente s'affiche, et une lecture qui échoue laisse la dernière à l'écran, dite comme n'étant plus à jour. Le bouton « Analyst » du cadre et la fiche envoient avec la question la page et la sélection, par identifiants (A1).
- Une unité et une valeur agrégée, jamais une personne.

**Code.** `backend/src/services/live-reading.ts` (`readLive`, `unitNow`, `alertsNow`, `alertNow`, `ageOfValue`, `whyAge`, `shown`), `situation.ts` (`situationOf`, `preparedQuestion`), `backend/src/routes/situation.ts`, outils `list_alerts` et `unit_now` dans `analyst-tools.ts` ; `frontend/app/studio/situation/SituationView.tsx`, `situation-api.ts`, `AnalystDock.tsx`, `alert-feed-state.ts` (`situationHref`).
**Tests.** `live-reading.unit.test.ts`, `twin-figures.unit.test.ts`, `routes/situation.unit.test.ts` ; `situation/SituationView.test.tsx`, `AnalystDock.test.tsx`, `AlertBanner.test.tsx`.

## D10. Sites et unités sur la carte du réseau

**But.** Faire répondre la carte du réseau à l'explorateur posé à côté d'elle, alors que les deux ne montrent pas les mêmes objets : la carte dessine des sites, l'explorateur liste des unités, et un site ne porte pas l'identifiant d'une unité.

```mermaid
flowchart TD
    C["Clic sur une ligne de l'explorateur :<br/>une unité, ou un en-tête de regroupement"] --> A{"Un site compte cette unité ?<br/>le site est l'unité, ou la nomme parmi ses unités"}
    A -->|"oui"| S["Le panneau de ce site s'ouvre,<br/>la carte s'y déplace"]
    A -->|"non"| B{"Un site compte une unité au-dessus d'elle ?<br/>la plus proche d'abord"}
    B -->|"oui"| S2["Le panneau de ce site s'ouvre.<br/>L'explorateur dit que l'unité n'a pas de place à elle"]
    B -->|"non"| D{"Des sites comptent des unités sous elle ?"}
    D -->|"oui"| F["Aucun panneau. La carte cadre ces sites,<br/>et l'explorateur dit combien"]
    D -->|"non"| N["Aucun panneau.<br/>L'explorateur dit que l'unité n'est pas sur la carte"]
    M["Clic sur un site de la carte"] --> L["L'explorateur allume l'unité que ce site compte,<br/>ouvre la branche qui la cache et défile jusqu'à elle"]
```

**Le rejeu du seuil, dans la fiche d'un site.**

```mermaid
flowchart TD
    RJ["Bloc « Held against what was measured » :<br/>les heures mesurées et la prévision gardée pour chacune,<br/>figée au moins le délai choisi avant (6, 24 ou 48 h)"] --> RJ1{"L'heure est lue passé le seuil,<br/>juste après une heure lue en deçà ?"}
    RJ1 -->|"non"| RJ2["Pas un passage du seuil"]
    RJ1 -->|"oui"| RJ3{"Une prévision est gardée<br/>pour cette heure ?"}
    RJ3 -->|"non"| RJ4["« No forecast kept for it » :<br/>mis à part, jamais compté comme manqué"]
    RJ3 -->|"oui"| RJ5{"Sa valeur probable<br/>passait le seuil ?"}
    RJ5 -->|"oui"| RJ6["Annoncé : « Announced 24 h before · 7 of 9 »"]
    RJ5 -->|"non"| RJ7["Non annoncé : compté dans le « of 9 »"]
    RJ --> RJ8{"La prévision passe le seuil<br/>à une heure lue en deçà ?"}
    RJ8 -->|"oui"| RJ9["« Announced, did not happen »"]
    RJ10["Onglet Alerts, sans site choisi :<br/>GET /forecasts/replay (mesure, seuil de la règle, 24 h)"] --> RJ11["Le serveur relit chaque unité que le modèle prévoit<br/>comme /forecasts/past, la rejoue, et additionne"]
    RJ11 --> RJ12["« Seen coming · 107 units, the last 7 days » :<br/>passages, annoncés sur jugés et leur part,<br/>unités toujours passé le seuil"]
```

**Règles.**
- **Le lien est la liste des unités que chaque site dit compter** (`contributingUnits`). Un site n'y nomme que l'unité la plus haute qui s'y trouve : un service dans un hôpital est sur le site de l'hôpital sans y être nommé. D'où la remontée vers l'unité du dessus.
- **Trois gestes passent par ce lien.** Masquer une branche de l'explorateur masque un site quand toutes ses unités sont masquées, et le laisse tant qu'une seule reste visible. Les alertes d'un site sont celles levées sur ses unités. Un clic sur une ligne ouvre le site qui compte l'unité. Comparer l'identifiant d'un site à celui d'une unité ne trouve rien : c'est l'erreur que chacun des trois a connue.
- **Un clic ne reste jamais sans suite.** Quand aucun panneau ne s'ouvre, l'explorateur écrit pourquoi : l'unité n'a pas de place à elle et la carte montre les sites de ce qui est sous elle, ou aucun site ne la compte.
- **Une unité comptée par plusieurs sites** ouvre le premier, et l'explorateur dit combien de sites la comptent.
- **Un site que rien ne représente dans l'explorateur**, un capteur par exemple, n'y allume aucune ligne, et l'explorateur ne peut pas le masquer.
- **Les alertes ouvertes sont dans l'explorateur.** L'onglet « Alerts » liste les alertes ouvertes du projet, les plus graves d'abord, puis les plus récentes, avec leur nombre sur l'onglet. Ce sont celles du fil d'alertes que toutes les pages lisent. L'onglet est le premier du panneau, et celui sur lequel il s'ouvre. Replié, le bouton du panneau dit combien d'alertes sont ouvertes (« Alerts · 54 · explorer · layers · views »), avec un point en `danger` quand l'une est critique : le panneau reste replié à l'arrivée, et le nombre se lit sans l'ouvrir. Un clic sur une alerte choisit le site qui compte son unité, y déplace la carte, ouvre son inspecteur et ouvre l'alerte elle-même à la place de la liste : le lien est le même que partout, la liste des unités que chaque site dit compter. Une alerte dont l'unité n'a pas de site le dit, et garde son lien vers la fiche de situation. La liste montre et pointe ; clore un signal ou régler un seuil se fait toujours sur la page Response.
- **Les alertes levées d'avance viennent en premier, à part.** Quand une règle regarde aussi une prévision (A20), l'onglet « Alerts » commence par un groupe « Raised ahead · forecast, not a measure » : chaque ligne porte un point en `scenario`, le message de l'alerte, puis « likely past its threshold at 15:00, in 5 h 40 min · Chronos-2 ». Le franchissement le plus proche vient d'abord. Dessous, sous « Open · measured », les alertes mesurées, inchangées. L'onglet et le bouton du panneau replié comptent les deux côte à côte, jamais ensemble (« Alerts · 53 · 2 ahead »), et le bouton porte un point en `scenario` quand il y en a une. Quand rien n'est mesuré au-delà d'un seuil, l'en-tête écrit « No alert is open on a measure ». Un clic choisit le site et ouvre l'alerte, comme pour une alerte mesurée ; une alerte dont l'unité n'a pas de site le dit et ne s'ouvre pas. Le lien « Network » de la pastille du cadre porte l'alerte dans son adresse (`?ahead=`) : la page s'ouvre sur elle.
- **La ligne allumée depuis la carte est montrée une fois** : la branche qui la cache s'ouvre et la liste défile jusqu'à elle. La replier ensuite est le choix de la personne, et une relecture du jumeau ne la rouvre pas.

**L'inspecteur d'un site.** Un clic sur un site ouvre un overlay repliable, posé sur la carte. De haut en bas : ses alertes ouvertes ; la mesure que la carte colore, avec sa règle, sa jauge, son âge et son écart avec le relevé d'avant ; quand un modèle importé a gagné sa place pour cette unité, le bloc de sa prévision (C6), dessinée après ce qui a été mesuré, avec ce qui découle de la valeur visée, et ce qui peut encore être fait avant son pic quand elle dépasse le seuil d'alerte, chaque action prête à temps avec ce qu'elle y changerait, puis, avec son bilan, ce que le modèle avait prévu ces sept derniers jours, tenu contre ce qui a été mesuré depuis ; ce que le site rapporte d'autre, chaque chiffre avec son écart ; à part, les chiffres de la veille (D7), avec leur moyenne sur 30 jours ; ce que le jumeau a gardé de la mesure colorée sur 24 heures ; puis, repliés, les autres lectures et les unités comptées ; enfin d'où viennent les chiffres. Les lignes sont les mesures que l'organisation a définies : aucune n'est écrite dans le code. Le bloc de prévision se lit par ses dessins et ses chiffres : les phrases qui les expliquent sont derrière un repli « How to read », un par encadré, fermé à l'arrivée.

```mermaid
flowchart TD
    S["Un site sélectionné sur la carte"] --> V["Ses chiffres : la somme de ses unités,<br/>lue avec le réseau"]
    S --> U{"Combien d'unités compte-t-il ?"}
    U -->|"une"| D["Lecture de cette unité (GET /twin/units/:id) :<br/>écarts, moyennes, texte des types.<br/>Et l'historique de la mesure colorée, 24 h"]
    U -->|"plusieurs"| N["Ni écart ni historique : ils sont gardés<br/>par unité, et le panneau le dit"]
    U -->|"aucune : le site est sa propre lecture"| Z["Les chiffres seuls"]
    D --> P["Panneau : alertes, mesure colorée, autres chiffres,<br/>chiffres de la veille, historique, source"]
    V --> P
    N --> P
    Z --> P
    D --> T["Frise, quand elle est ouverte : la série de la mesure colorée<br/>sur la fenêtre de la frise (GET /twin/units/:id/history)"]
    T --> I{"Une enquête de cette unité<br/>et de cette mesure est à l'écran ?"}
    I -->|"oui"| I1["Ses épisodes en bandes,<br/>ses événements en repères (A13)"]
    I -->|"non"| I2["La série seule, et son seuil d'alerte<br/>quand il est proche de ce qui a été lu"]
    D --> F{"Un modèle importé est-il montré pour cette unité ?<br/>GET /forecasts : la règle d'affichage de C6"}
    F -->|"non"| F0["Aucun bloc dans le panneau,<br/>rien de plus sur la frise"]
    F -->|"oui"| F1{"Reste-t-il des pas de sa prévision<br/>devant maintenant ?"}
    F1 -->|"non"| F2["Le bloc dit que sa dernière prévision est finie,<br/>avec son bilan"]
    F1 -->|"oui"| F3["Bloc « Forecast · not a measurement », après la mesure :<br/>l'instant visé, la valeur probable et sa fourchette,<br/>le modèle et l'heure, son bilan, ce qu'il ne voit pas"]
    F3 --> F4{"La prévision porte-t-elle sur la mesure colorée,<br/>et la frise est-elle ouverte ?"}
    F4 -->|"oui"| F5["Frise : la mesure s'arrête au repère « now »,<br/>puis la fourchette et la valeur probable,<br/>aussi loin devant que la fenêtre regarde derrière"]
    F4 -->|"non"| F6["Le bloc seul"]
    F3 --> H1["Dans le bloc, un dessin : les relevés gardés sur 24 h<br/>jusqu'à maintenant, puis la valeur probable et sa fourchette,<br/>le seuil d'alerte, et le pas le plus haut"]
    F2 --> Q0{"L'horizon de la prévision dépasse-t-il l'un des délais proposés ?<br/>6, 24, 48 ou 72 h ; 1, 3, 7 ou 14 jours au pas d'un jour"}
    F3 --> Q0
    Q0 -->|"non"| Q9["Rien de plus sous le bilan"]
    Q0 -->|"oui"| Q["Sous « Its record » : GET /forecasts/past (C6),<br/>pour le modèle du bloc et le délai choisi,<br/>24 h à l'ouverture quand il est proposé"]
    Q8["Un autre délai est choisi,<br/>ou le modèle a prévu de nouveau"] --> Q
    Q --> Q1{"Que rend le serveur ?"}
    Q1 -->|"rien : la règle d'affichage<br/>ne laisse plus passer le modèle"| Q2["Ni titre, ni boutons, ni dessin"]
    Q1 -->|"la lecture échoue"| Q3["Une phrase le dit.<br/>Les boutons de délai restent"]
    Q1 -->|"les 7 derniers jours"| Q4["Un dessin : la fourchette et la valeur probable prévues<br/>ce délai avant, en bande ; par-dessus, ce qui a été mesuré,<br/>en escalier ; le seuil d'alerte ; dessous, l'écart<br/>de chaque heure, en part de ce qui a été mesuré"]
    Q4 --> Q5{"Une heure au moins a-t-elle<br/>une prévision et un relevé ?"}
    Q5 -->|"non"| Q6["« Nothing to compare yet. »,<br/>à la place des chiffres"]
    Q5 -->|"oui"| Q7["Les chiffres du serveur : relevés dans la fourchette,<br/>au-dessus, en dessous, écart moyen, écart le plus large,<br/>et de quel côté le modèle penchait"]
    Q0 -->|"oui"| TL{"La prévision porte-t-elle sur la mesure colorée,<br/>la frise est-elle ouverte,<br/>et y dessine-t-elle la série de l'unité ?"}
    TL -->|"non"| TL0["Rien n'est demandé pour la frise"]
    TL -->|"oui"| TL1["GET /forecasts/past (C6), une fois par pas du modèle :<br/>le même modèle, le délai choisi dans la fiche,<br/>la fenêtre de la frise en jours entiers, 30 au plus"]
    TL8["Un autre délai, une autre fenêtre, une autre unité,<br/>une prévision d'une autre origine,<br/>ou l'horloge du modèle passée au pas suivant"] --> TL1
    TL1 --> TL2{"Que rend le serveur pour la frise ?"}
    TL2 -->|"rien : la règle d'affichage<br/>ne laisse plus passer le modèle"| TL3["Rien n'est dessiné,<br/>rien n'est dit"]
    TL2 -->|"la lecture échoue"| TL4["Une ligne le dit sous le dessin.<br/>La lecture est refaite à la prochaine demande"]
    TL2 -->|"la fenêtre de la frise"| TL5["Derrière la série, du début de la fenêtre à maintenant :<br/>la fourchette en bande, la valeur probable en trait,<br/>sous l'escalier, plus pâles que la prévision devant.<br/>Un pas sans prévision coupe la bande"]
    TL5 --> TL6["Sous le dessin, une ligne : le modèle et le délai,<br/>puis les chiffres du serveur"]
    F2 --> HR["Sous chaque encadré du bloc, « How to read », fermé à l'arrivée :<br/>les phrases qui expliquent. Les chiffres, les états,<br/>les refus et les limites restent à l'écran"]
    F3 --> HR
    F3 --> W["Pour le pas visé : GET /forecasts/follows (A15),<br/>les formules actives du projet qui lisent<br/>cette prévision, lancées à cette unité"]
    W --> W1{"Le projet en a-t-il ?"}
    W1 -->|"non"| W2["Encadré « What follows » : aucune formule ne suit<br/>cette prévision, et où en déclarer une"]
    W1 -->|"oui"| W3{"La formule a-t-elle pu tourner ?"}
    W3 -->|"oui"| W4["Son chiffre et sa fourchette,<br/>et « Nothing assumed » ou ce qui est supposé.<br/>Ce dont il est calculé : derrière « How to read »"]
    W3 -->|"non"| W5["Aucun chiffre, et la raison"]
    MU["Un site du jumeau"] --> MU1{"Un site au moins porte-t-il<br/>un relevé de la mesure colorée ?"}
    MU1 -->|"non"| MU2["Tous les sites sont dessinés :<br/>il n'y a rien à départager"]
    MU1 -->|"oui"| MU3{"Ce site a-t-il un relevé de cette mesure, une prévision<br/>d'un modèle montré, une alerte ouverte ou un flux ?"}
    MU3 -->|"oui"| MU4["Dessiné"]
    MU3 -->|"non"| MU5{"« Show N sites with no reading » est-il pressé,<br/>ou ce site est-il celui qu'on a choisi ?"}
    MU5 -->|"oui"| MU4
    MU5 -->|"non"| MU6["Laissé hors de la carte.<br/>La barre dit « 150 of 1598 sites »"]
    K["La mesure que la carte colore"] --> K1{"Un modèle montré la prévoit-il ?<br/>GET /forecasts/by-unit : toutes les unités à la fois"}
    K1 -->|"non"| K2["Aucun moment à choisir :<br/>la carte peint les derniers relevés"]
    K1 -->|"oui"| K3["Boutons Now, +6 h, +24 h, +48 h.<br/>Sur Now, l'étiquette d'un site dit aussi le pic prévu<br/>quand sa prévision dépasse le seuil"]
    K3 --> K4{"Un moment à venir est choisi.<br/>Le site compte une seule unité, et sa prévision<br/>a un pas qui contient cet instant ?"}
    K4 -->|"oui"| K5["Point rempli selon la valeur probable à cet instant,<br/>jugée contre le même seuil, et cerné de violet :<br/>une prévision, pas une mesure"]
    K4 -->|"non"| K6["Point estompé, qui garde son dernier relevé :<br/>il n'est pas prévu qu'il reste tel quel"]
    K5 --> K7["La barre dit l'heure peinte, que ce n'est pas une mesure,<br/>et combien de sites sont peints d'après une prévision.<br/>La fiche d'un site s'ouvre sur ce moment"]
    K6 --> K7
    F3 --> G{"La valeur probable dépasse-t-elle le seuil d'alerte<br/>à un pas devant maintenant ?"}
    G -->|"non, ou aucun seuil sur la mesure"| G0["Rien de plus dans le bloc"]
    G -->|"oui"| G1["Le pic : le pas où elle le dépasse le plus,<br/>le premier à valeurs égales"]
    G1 --> G2["Types d'action du projet, lus tels que déclarés<br/>(GET /action-types, sans le jumeau) :<br/>ceux qui sont actifs et qui valent à ce site"]
    G2 --> G3{"Le type déclare-t-il un délai ?"}
    G3 -->|"non"| G4["Nommé à part : il ne peut pas<br/>être posé face au pic"]
    G3 -->|"oui"| G5{"Décidé maintenant, serait-il prêt<br/>quand le pic commence, au plus tard ?"}
    G5 -->|"oui"| G6["Listé, le plus court délai d'abord :<br/>prêt à telle heure, tant avant le pic"]
    G5 -->|"non"| G7["Listé ensuite, estompé :<br/>trop tard pour ce pic, et sans chiffre"]
    G6 --> O{"Pour l'heure du pic : GET /forecasts/options (A16).<br/>Le serveur a-t-il pu compter ce type sur la prévision ?"}
    O -->|"oui"| O1["Sous l'action : ce qu'elle ajoute ou retire, la mesure prévue avec elle,<br/>ce qui en découle avec elle, et d'où vient sa taille.<br/>Au-dessus de la liste, les mêmes chiffres sans aucune action"]
    O -->|"non"| O2["Sous l'action : « Not counted on the forecast »,<br/>et la raison du serveur"]
    O1 --> O3{"Le serveur a-t-il compté<br/>plusieurs types ensemble ?"}
    O3 -->|"oui"| O4["Sous la liste : « Both together » ou « All N together »,<br/>les types nommés, sans classement"]
    O1 --> PK{"Une personne choisit-elle cette action ?<br/>Une seule à la fois"}
    PK -->|"oui"| P1["Sa ligne est marquée, et la frise la dessine :<br/>de l'heure où elle serait prête jusqu'au pic"]
    P1 --> P2{"« Record the decision » : POST /forecasts/decisions (A17).<br/>Le serveur refait le compte. L'accepte-t-il ?"}
    P2 -->|"oui"| P3["Listée sous « Decisions recorded » : ce qui était attendu avec elle,<br/>puis, l'instant venu, ce que le jumeau relevait alors, côte à côte.<br/>Sur la frise : sa barre, puis sa revue"]
    P2 -->|"non"| P4["« Not recorded », et la raison du serveur.<br/>Si le modèle a prévu de nouveau, la page relit les chiffres"]
```

Le mode Scenario, sur la même carte :

```mermaid
flowchart TD
    W["Bascule Live · Scenario, en tête de la barre"] -->|"Scenario"| S0{"Un site est-il choisi, avec une prévision montrée<br/>de la mesure colorée qui dépasse son seuil ?"}
    S0 -->|"non"| S1["« What if » dit ce qui manque, et liste les sites<br/>dont la prévision dépasse le seuil : un clic choisit le site"]
    S1 --> S0
    S0 -->|"oui"| S2["Scénario A, vide : c'est la prévision"]
    S2 --> S3["La personne ajoute ou retire une action de la liste du projet,<br/>ou crée un scénario B à partir de A"]
    S3 --> S4["La page nomme les ensembles d'actions.<br/>Le serveur les compte (A18)"]
    S4 --> S5["À gauche : les actions du scénario, ce qui n'est pas proposé,<br/>et la comparaison à l'heure du pic"]
    S4 --> S6["À droite : la prévision et le scénario, pas à pas,<br/>ce sur quoi les chiffres reposent, ce qui n'est pas compté"]
    S4 --> S7["Sur la frise : le couloir « IN A », et la ligne du scénario<br/>en teal sur la prévision, quand il compte une action"]
    S6 --> S8{"« Apply · record the decision » ?"}
    S8 -->|"oui"| S9["Chaque action comptée est enregistrée<br/>comme une décision, recomptée seule (A17)"]
    S8 -->|"« Discard »"| S10["Le scénario est retiré"]
    S6 --> S12{"« Keep scenario A » ?"}
    S12 -->|"oui"| S13["Le serveur garde la liste de ses actions,<br/>avec leur nom du jour, et aucun chiffre"]
    S13 --> S14["« Kept », à gauche : les scénarios gardés<br/>pour ce site et cette mesure"]
    S14 -->|"« Open »"| S3
    S14 -->|"« Delete », confirmé"| S15["Le scénario gardé est supprimé.<br/>Les décisions enregistrées restent"]
    W -->|"Live"| S11["La page revient au réseau tel qu'il est.<br/>Les scénarios restent tenus par la page"]
```

Une alerte ouverte, dans l'explorateur :

```mermaid
flowchart TD
    L1["Onglet « Alerts » : un clic sur une alerte"] --> L2["Le site qui compte son unité est choisi.<br/>Le détail de l'alerte prend la place de la liste"]
    L2 --> L3["« Now · measured » : le relevé, le seuil,<br/>l'âge du relevé, ce sur quoi la mesure est comptée"]
    L2 --> L4{"Un modèle montré prévoit-il<br/>la mesure de l'alerte à cette unité ?"}
    L4 -->|"non"| L5["« Ahead · forecast » : « no forecast shown ».<br/>La place autour est demandée pour maintenant"]
    L4 -->|"oui"| L6{"Sa valeur probable<br/>dépasse-t-elle le seuil ?"}
    L6 -->|"non"| L7["« stays under its threshold » :<br/>aucun manque n'est prévu"]
    L6 -->|"oui"| L8["Le pic : « 250% at 15:00 » sur l'en-tête.<br/>La place autour est demandée pour l'heure du pic"]
    L5 --> L9["« Around it » : le serveur compte la place (A19).<br/>En-tête : « 2 with room at 15:00 »"]
    L7 --> L9
    L8 --> L9
    L9 --> L16["Sur la carte, sous chaque voisine qui a une valeur :<br/>« 79% at 15:00 · room for 5 », en vert quand il y a de la place"]
    L8 --> L23{"La règle de l'alerte nomme-t-elle<br/>les types d'action à lister (D5) ?"}
    L23 -->|"non : tous ceux du site"| L10{"Un type d'action listé<br/>déclare-t-il un délai ?"}
    L23 -->|"oui"| L24{"L'un des types nommés<br/>vaut-il au site ?"}
    L24 -->|"non"| L25["« Response options » dit que la règle ne nomme<br/>rien qui vaille ici, et renvoie à Ontology › Rules"]
    L24 -->|"oui : seuls ceux-là,<br/>et le volet l'écrit"| L10
    L10 -->|"non"| L11["« Response options » dit ce qui manque,<br/>et où le régler"]
    L10 -->|"oui"| L12["Le serveur compte chaque action sur le pic (A16).<br/>Une carte par action : prête quand, et son chiffre"]
    L12 --> L13{"Un clic sur une action prête à temps,<br/>qui a un chiffre ?"}
    L13 -->|"oui"| L14["Elle est choisie : c'est le choix que suivent<br/>la fiche du site et la frise. Rien n'est enregistré"]
    L14 --> L17{"Est-ce un transfert ?"}
    L17 -->|"oui"| L18["Un trait en tirets sur la carte, du site à l'unité<br/>vers laquelle il est compté, avec « 5 patients »"]
    L2 -->|"flèche de retour, ou un autre site choisi"| L15["La liste des alertes revient"]
    L2 --> L19{"L'alerte est-elle levée d'avance (A20) ?"}
    L19 -->|"non"| L20["En-tête : depuis quand, par quelle règle, sa gravité.<br/>« Now · measured » ouvert"]
    L19 -->|"oui"| L21["En-tête « Raised ahead » : le franchissement,<br/>la valeur du modèle et sa fourchette, le modèle.<br/>« Ahead · forecast » ouvert, « Now · measured » replié"]
    L21 -->|"« Dismiss this alert »"| L22["L'alerte est écartée (A20),<br/>le fil est relu, la liste revient"]
```

- **Ce qui a été gardé l'est par unité** (D11). Un site qui compte une seule unité lit la sienne, et la relit chaque minute. Un site qui en compte plusieurs ne les additionne pas : des historiques qui n'ont pas été gardés ensemble ne font pas un historique.
- **Les alertes viennent en tête.** Le panneau s'est allongé, et une alerte ouverte ne doit pas finir sous le pli.
- **La source est un texte du jumeau.** « About these figures » imprime la description que l'organisation a écrite sur les types d'objets que les mesures lisent (`typeNotes`) : la source, sa licence, ses limites. Aucun écran ne nomme une source.
- **L'analyste est sous l'inspecteur.** La colonne de droite porte deux overlays repliables : l'inspecteur du site choisi, puis le panneau « Analyst », avec ses onglets Ask et Investigate (A13), et « What it can use », la liste de ses outils. Ouvrir l'analyste replie l'inspecteur, dont le nom reste en vue. Le panneau garde ce qu'on y a fait quand on le replie ou qu'on change d'onglet : une enquête en cours continue. Le bouton « Analyst » du cadre du Studio n'est pas montré sur cette page.
- **La frise dessine la série de l'unité choisie.** Sous les couloirs des alertes et des arrivées de données, un troisième couloir trace la mesure colorée à l'unité choisie, en escalier, sur la fenêtre de la frise : 24 h, 72 h, 7 jours ou 30 jours, la même fenêtre que celle d'une enquête. La série n'est lue que quand la frise est ouverte, puis relue chaque minute. Sans site choisi, la frise le demande ; pour un site qui compte plusieurs unités, ou une mesure qui n'est pas gardée, il n'y a pas de série.
- **Un site qui n'a rien à dire n'est pas dessiné d'emblée.** Un jumeau peut compter bien plus de sites que ceux qui rapportent : un millier de points gris enterrent la centaine qui parle. La carte laisse donc de côté un site qui n'a ni relevé de la mesure colorée, ni prévision d'un modèle montré, ni alerte ouverte, ni flux qui y aboutit (`quietSiteIds`). Dans l'onglet Layers, sous la clé des couleurs, un bouton dit combien ils sont (« Show 1,448 sites with no reading ») et les redessine tous ; pressé, il devient « Hide the sites with no reading ». Trois garde-fous : un site que l'on choisit depuis l'explorateur ou une alerte reste dessiné même s'il est muet (`keepSelected`) ; quand aucun site ne porte la mesure, rien n'est retiré, car une carte vide se lirait comme une panne ; et rien n'est supprimé, le site reste dans le jumeau, dans l'explorateur et dans le total que dit la barre (« live · 150 of 1598 sites »). Changer la mesure colorée refait le tri.
- **La frise occupe toute la largeur de la carte.** Elle est seule dans la rangée du bas (`TimelineRow`). La clé des marques de la carte (« site », « flow · listed below », et « area » quand une forme est dessinée) ne partage plus cette rangée, où elle prenait de la largeur à la frise : elle est en tête de l'onglet Layers du panneau de gauche (`MapKey`), au-dessus de la liste des flux, qui donne à chaque flux sa couleur. Dans le même onglet, sous la mesure colorée, une clé des couleurs dit ce que la carte peint (`PaintKey`) : où commence le rouge, avec le chiffre de la règle (« > 100 »), l'orange à l'approche, le gris d'un site sans relevé, le carré d'un capteur. Quand la carte est peinte à un moment à venir, elle ajoute « forecast 24 h from now, not a measurement » et « dimmed · last reading » ; quand aucune règle ne regarde la mesure, une phrase le dit et rien n'est jugé. Chaque pastille prend la couleur que la carte peint elle-même (`bandColour`). Les phrases qui expliquent ces couleurs sont derrière le repli de l'onglet, fermé à l'arrivée. La carte dessine la marque de son fournisseur en bas à gauche et son attribution en bas à droite, et les deux doivent rester lisibles. La rangée s'arrête donc avant le bord du bas : elle laisse sous elle une bande de carte de 32 pixels, la hauteur de la marque, où aucun panneau n'arrive (`MARKS_ROOM`). La marque et l'attribution restent là où le fournisseur les pose, sans rien dessus ; rien n'est mesuré, et rien ne bouge quand la frise se déplie.
- **La prévision d'un modèle vient après la mesure, et ne lui ressemble pas.** Quand un modèle importé est montré pour l'unité que le site compte (C6), l'inspecteur porte un bloc titré « Forecast · not a measurement », juste après la mesure qu'il prévoit. Il est dans le rôle de couleur `scenario`, celui de ce qui sort d'un modèle et non du réseau, et n'emprunte jamais le rouge ni le jaune d'une mesure : une prévision n'a rien franchi. Le seuil d'alerte y est une phrase : la valeur probable le dépasse, la fourchette l'atteint, ou toute la fourchette reste en deçà. La prévision de la mesure colorée vient en premier ; celle d'une autre mesure porte le nom de la sienne.
- **Les chiffres d'abord, les phrases dans un repli.** Chaque encadré du bloc de prévision (la prévision elle-même, « Held against what was measured », « What follows », « What may be done before the peak », « Decisions recorded ») montre son dessin, ses chiffres et de courtes étiquettes ; la frise sous la carte fait de même. Les phrases qui expliquent (ce que sont les traits, comment une comparaison est faite, d'où vient un chiffre) sont derrière un repli, « How to read » : un par encadré, fermé à l'arrivée (`HowToRead`). N'y vont jamais un état (une lecture en cours, un échec, rien à comparer), un refus, le chiffre d'un résultat, ni une limite qui change ce qu'une personne peut faire ou la façon de lire un chiffre : tout cela reste à l'écran. Ce dont un chiffre a été tiré peut s'y trouver : le chiffre, lui, reste à l'écran, avec son étiquette qui dit si quelque chose a été supposé. Ce qu'une phrase raccourcie à l'écran ne dit plus est dans le repli. L'ouvrir ne lit rien au serveur et ne compte rien. Chaque dessin garde sa description entière pour un lecteur d'écran, repli ouvert ou non ; ce qui ne décrit aucun dessin (d'où vient un chiffre, ce qu'un enregistrement garde) se lit en ouvrant le repli, et le bouton dit à un lecteur d'écran de quel encadré il parle. Un repli se referme quand son encadré est refait : quand le modèle prévoit de nouveau, ou quand la comparaison est relue pour un autre délai.
- **L'instant visé se compte depuis maintenant.** Le bloc montre une valeur probable et sa fourchette pour un instant : dans 6, 24 ou 48 heures, ou au dernier pas de la prévision, au choix. Il s'ouvre sur le moment où la carte est peinte, quand c'est un moment à venir et que la prévision y va ; sinon sur 24 heures, ou sur le dernier pas quand la prévision ne va plus si loin. Choisir un autre moment sur la carte y ramène le bloc. Les distances partent de maintenant, pas de l'heure où la prévision a été faite ; un pas terminé n'est plus proposé, et un pas sans valeur est laissé de côté, jamais comblé.
- **Le bloc dit d'où vient la prévision.** À l'écran : quel modèle l'a faite et à quelle heure (« Made … by Chronos-2. »). Sous « Its record », son bilan : une étiquette dit ce que sont les trois chiffres et sur quoi ils sont comptés (« Mean error · 1,284 steps, last 14 days »), puis son erreur à côté de celles des deux règles, la plus basse marquée, et la part des mesures tombées dans sa fourchette (« Steps inside its range »), celle que le serveur a rendue. Sous « What it does not see », deux lignes : ce qu'on lui a montré (« Shown 14 days of …, nothing else. », ou avec quelles séries compagnes), et ce que le jumeau ne contient pas (« Ward beds, staff and calls to 811 are not in the twin. »). Derrière « How to read » : à partir de ce qui était connu à quel instant la prévision a été faite ; ce que le modèle dit de lui-même, son nom et sa version ; la phrase du bilan ; et celle de ce qu'il ne voit pas : rien de ce qui s'est passé depuis, ni ce que le jumeau ne contient pas, qu'aucun modèle ne peut se voir montrer.
- **Rien n'est montré pour un modèle que la règle a retiré.** C'est le serveur qui applique la règle d'affichage : l'écran ne reçoit que les modèles qu'elle laisse passer. Une réponse vide ne dessine rien, ni bloc ni trait sur la frise. Une prévision est figée par unité, comme l'historique : un site qui compte plusieurs unités n'en montre pas.
- **Une prévision finie se dit.** Quand le dernier pas de la dernière prévision d'un modèle est derrière nous, le bloc l'écrit, avec l'heure où elle a été faite et celle où elle s'arrêtait, au lieu de la montrer comme si elle regardait encore devant.
- **Sur la frise, la mesure s'arrête à maintenant.** Quand la prévision porte sur la mesure colorée, la frise continue après maintenant, qu'un repère marque. La dernière valeur mesurée n'est pas prolongée au-delà : ce qui suit n'est pas un relevé. Vient ensuite la prévision, sa fourchette en aplat et sa valeur probable en ligne, sur la même échelle que la mesure, traversées par le seuil d'alerte. Elle est dessinée aussi loin devant que la fenêtre regarde derrière, au plus ; ce qui dépasse est compté, et une phrase sous le dessin dit d'élargir la fenêtre. Les alertes et les arrivées de données restent à leur heure sur l'axe élargi, et un épisode encore ouvert s'arrête à maintenant.
- **Derrière la série, ce que le modèle avait prévu.** Quand la frise est ouverte, qu'elle dessine la série d'une unité et qu'un modèle montré prévoit la mesure colorée, elle porte aussi la comparaison de la fiche : du début de sa fenêtre jusqu'à maintenant, la fourchette que le modèle avait figée pour chaque heure, en bande, et sa valeur probable, en trait fin dans la bande, lues au serveur (`GET /forecasts/past`, C6). Elles sont dessinées sous l'escalier de la mesure, qui reste en encre par-dessus, et plus pâles que la prévision devant maintenant, pour que ce qui a été mesuré ne soit jamais caché : une bande à 0,13 d'opacité contre 0,22, un trait de 0,9 à 0,6 d'opacité contre un trait plein de 1,4. Les deux sont dans le rôle `scenario`. Rien n'en est dessiné après maintenant : devant, c'est la prévision elle-même, inchangée. Un pas sans prévision gardée, ou à qui manque l'une de ses trois valeurs, est un trou : la bande s'arrête avant lui et reprend après, et rien n'est tracé à travers. Un pas à cheval sur le début de la fenêtre est coupé là ; un pas fini avant elle n'est pas dessiné. L'échelle du couloir contient la bande, pour qu'une fourchette ne soit jamais coupée par le bord ; « lowest » et « highest » ne disent toujours que des relevés. Sous le pointeur, la bande et son trait nomment le modèle, disent de combien la prévision précédait l'heure, et « Not a measurement ». La bande reste sous une prévision finie : elle parle du passé, et la frise s'arrête alors à maintenant.
- **Le délai est celui de la fiche, la fenêtre celle de la frise.** La bande est lue au délai choisi dans la fiche pour ce modèle (« 6 h ahead », « 24 h ahead », « 48 h ahead »), et à celui sur lequel le bloc s'ouvre tant qu'aucun n'est choisi (`leadPicked`). La page tient ce choix et le donne aux deux, pour que la fiche et la frise ne montrent jamais deux délais différents : choisir un autre délai dans la fiche change la bande. La fenêtre demandée est celle de la frise, en jours entiers puisque le serveur compte par jour : un jour pour 24 h, trois pour 72 h, sept, ou trente, jamais plus (`PAST_DAYS_MOST`, le plafond du serveur). Changer de fenêtre redemande la lecture pour cette fenêtre. La fiche, elle, lit toujours les sept derniers jours.
- **Une demande par chose demandée et par pas du modèle, sans minuterie.** Rien n'est demandé tant que la frise est repliée, qu'elle ne dessine la série d'aucune unité, qu'aucun modèle montré ne prévoit la mesure colorée, ou que son horizon est trop court pour tous les délais (`laneAsk`). Sinon la page fait une seule demande par projet, unité, modèle, délai, fenêtre et origine de la prévision à l'écran (`useLanePast`). Le serveur arrête sa comparaison au début du pas en cours : une réponse vaut donc pour le pas où elle a été lue. Quand l'horloge du modèle passe au pas suivant (une heure, ou un jour pour un modèle au pas d'un jour), la même chose est relue, une fois, et ce qui était lu reste à l'écran d'ici là : la bande suit la mesure dessinée par-dessus. Aucune minuterie n'est posée pour cela : la page se redessine chaque minute tant qu'une série est à l'écran, et c'est là qu'elle voit le pas tourner. Si cette relecture échoue, la frise le dit au lieu de garder l'ancienne réponse. La même chose redemandée dans le même pas, la frise repliée puis rouverte ou une fenêtre quittée puis reprise, est servie de ce qui a déjà été lu : 24 réponses sont gardées au plus, et au-delà toutes sont lâchées, puis relues à la demande. La clé du service est partagée, et ses demandes sont comptées à la minute : la relecture en ajoute une par heure et par frise ouverte. Une prévision refaite a une autre origine : la comparaison est alors relue, une fois. Une lecture qui échoue n'est pas gardée, et elle est refaite la prochaine fois que la même chose est demandée. Une réponse qui arrive après que la question a changé est écartée, et la réponse d'une autre unité, d'un autre délai ou d'une autre fenêtre n'est jamais laissée sous celle qui est demandée : en attendant la sienne, la frise dit qu'elle lit.
- **Les chiffres de la comparaison, en une ligne sous la frise.** D'abord le modèle et le délai, dans la couleur `scenario` (« Forecast of Chronos-2 made 24 h before »), puis les chiffres du serveur, en encre : combien d'heures comparées sont tombées dans la fourchette, avec leur part, et l'écart moyen, avec sa part de ce qui a été mesuré (« 111 of 140 hours inside its range (79%) · mean gap 16.1 points (13%) »). Ce sont ceux de `summary` (C6) : la page les écrit tels qu'ils viennent et ne compte rien, et une part que le serveur n'a pas donnée est laissée de côté. Pour un modèle au pas d'un jour, la ligne compte des jours. Quand aucune heure n'a à la fois une prévision et un relevé, elle dit « nothing to compare yet ». Le serveur compare sur la fenêtre demandée, entière, et c'est celle de la frise : la ligne ne nomme donc pas de fenêtre. Tant que la réponse n'est pas là, elle dit « Reading the past forecast… » ; une lecture qui échoue, « The past forecast could not be read. ». Quand le serveur ne rend rien, parce que la règle d'affichage ne laisse plus passer le modèle, rien n'est dessiné et rien n'est dit. La description de la frise pour un lecteur d'écran ne parle de la comparaison que lorsqu'une bande est dessinée.
- **Sous la frise, ce qui se dit et ce qui se déplie.** Restent à l'écran, sous le dessin : où en est la série (elle est en cours de lecture, elle n'a pas pu être lue, aucun relevé n'est gardé), son relevé le plus bas et le plus haut sur la fenêtre, un seuil d'alerte trop loin de ce qui a été lu pour être dessiné, que ce qui suit maintenant est la prévision d'un modèle et non une mesure (« After now: the forecast of Chronos-2, not a measurement. »), de combien de pas la prévision dépasse la fenêtre, combien d'événements datés tombent hors d'elle, et combien d'actions qui peuvent être prêtes ne sont pas dessinées. Derrière « How to read » : qu'une valeur tient jusqu'au relevé suivant ; ce qu'est la bande derrière la série ; ce qu'est la prévision après le repère de maintenant, et quand elle a été faite ; ce que sont les bandes et les repères d'une enquête ; et ce que portent les couloirs sous la prévision. Quand une enquête est dessinée, la description du dessin pour un lecteur d'écran dit aussi ce que sont ses bandes et ses repères, repli ouvert ou non.
- **La prévision est relue toutes les cinq minutes.** Un modèle prévoit toutes les quelques heures, pas chaque minute. Une lecture qui échoue garde ce qui avait été lu pour cette unité.
- **La prévision est dessinée après ce qui a été mesuré.** Le bloc porte un dessin. À gauche d'un repère « now », les relevés que le jumeau a gardés de cette mesure sur 24 heures, en escalier : chaque valeur tient jusqu'au relevé suivant, la dernière jusqu'à maintenant. À droite, la valeur probable pas à pas, dans la fourchette du modèle, jusqu'à la fin du dernier pas. Rien ne relie les deux traits : le dernier relevé et le premier pas prévu sont deux choses différentes. Un relevé sans valeur coupe le trait, il n'est pas comblé. Les relevés ne sont dessinés que pour la prévision de la mesure colorée, la seule dont l'inspecteur lit l'historique ; sans eux, la prévision est dessinée seule. Sous le dessin, une ligne d'étiquettes donne sa durée et son échelle (« Last 24 h · next 67 h · 65% to 209% »), puisqu'il n'a pas d'axe ; la phrase qui dit ce qu'il contient est derrière « How to read », et un lecteur d'écran la lit sur le dessin.
- **Le seuil y est un trait neutre.** Le seuil d'alerte traverse le dessin, en pointillé, dans une encre estompée, avec sa valeur : ni rouge ni jaune, comme le reste du bloc. Il est toujours dans l'échelle du dessin, même loin des valeurs. Quand la valeur probable le dépasse, un point marque son pas le plus haut, et une ligne dit l'heure, la valeur probable et la fourchette de ce pas ; quand ce pas est le dernier de la prévision, la ligne dit « at its last step » et non « at its peak ». Sinon le point marque l'instant visé.
- **Ce que le modèle avait prévu, tenu contre ce qui a été mesuré.** Sous « Its record », avant les trois erreurs, le bloc porte un second dessin, titré « Held against what was measured » : les sept derniers jours à cette unité, lus au serveur (`GET /forecasts/past`, C6). Pour chaque heure, la dernière prévision que le modèle a figée au moins le délai choisi avant elle : sa fourchette est une bande, sa valeur probable un trait dans la bande. Par-dessus, ce que le jumeau a mesuré, en escalier, un palier par heure : le relevé n'est jamais caché par la bande. Le seuil d'alerte de la mesure y est le même trait pointillé, avec sa valeur, toujours dans l'échelle. Un trait fin marque chaque minuit, sur l'horloge de la personne qui regarde, avec le jour (« Mon 7 ») ; pour un modèle au pas d'un jour, les jours sont ceux du serveur, comptés depuis minuit UTC, et ils sont nommés sur cette horloge, pour que le jour écrit soit celui que le serveur veut dire ; la plus haute et la plus basse valeur dessinées sont écrites à droite. Une heure sans relevé coupe l'escalier, une heure sans prévision coupe la bande : rien n'est tracé à travers un trou. À côté du titre, la fenêtre telle que le serveur l'a rendue (« · the last 7 days »). Sous le dessin, une clé en étiquettes, chacune avec la marque et la couleur de ce qu'elle nomme, et seulement pour ce qui est dessiné : « measured », « range forecast », « likely », « gap ». Sous la clé, les limites du dessin, chacune seulement quand elle vaut : des barres plus larges que l'échelle, coupées au bord ; des heures mesurées à zéro, qui n'ont pas de barre ; et, quand un calcul du modèle a manqué, que la prévision d'avant est gardée, auquel cas le délai du bouton dit moins que l'âge de ces prévisions. La phrase qui dit ce que le dessin contient et celle qui dit comment se lit la bande des écarts sont derrière « How to read », et un lecteur d'écran les lit sur le dessin. Comme sur la frise, la comparaison est relue quand l'horloge du modèle passe au pas suivant, et ce qui était lu reste à l'écran d'ici là. Pour un modèle au pas d'un jour, tout cela se lit par jour. Le dessin reste sous une prévision finie : il parle du passé.
- **Le délai se choisit.** Des boutons disent de combien la prévision gardée précède l'heure : « 6 h ahead », « 24 h ahead », « 48 h ahead », « 72 h ahead » ; pour un modèle au pas d'un jour, 1, 3, 7 et 14 jours. Seuls les délais que l'horizon dépasse sont proposés : une prévision de 72 heures en propose trois. Le dessin s'ouvre sur 24 heures quand ce délai est proposé, sinon sur le plus court. Un horizon trop court pour tous les délais ne montre ni boutons ni dessin. Choisir un autre délai redemande la lecture ; une prévision refaite aussi, puisqu'une heure de plus a été mesurée. Le délai choisi n'est pas gardé par le bloc de la prévision, refait chaque fois que le modèle prévoit de nouveau : c'est la page qui le tient, par modèle, et elle le donne à la fiche comme à la frise, qui dessine avec le même. Il tient donc quand le modèle prévoit de nouveau. La réponse d'un autre délai n'est jamais laissée sous le nouveau.
- **Le rejeu du seuil : ce qui aurait été vu venir.** Sous les chiffres du même bloc, « Seen coming » relit les mêmes jours comme une question : chaque fois que la mesure a passé le seuil d'alerte, la prévision figée le délai choisi avant l'avait-elle dit ? Un passage est une heure lue passé le seuil juste après une heure lue en deçà ; une heure qui suit un trou de relevé n'en est pas un, puisque rien ne dit quand il a commencé. Il est annoncé quand la valeur probable de la prévision gardée pour cette heure précise passait le seuil elle aussi. Quatre lignes : combien de passages (« Passed 100% · 9 times »), combien annoncés parmi ceux qui avaient une prévision (« Announced 24 h before · 7 of 9 »), combien sans prévision gardée, mis à part et jamais comptés comme manqués, et l'erreur inverse, les fois où la prévision passait le seuil alors que la mesure lue ne l'a pas passé (« Announced, did not happen »). Changer le délai (6, 24 ou 48 h) refait le compte. Une mesure restée passé le seuil à chaque heure lue le dit, « no crossing to see coming », plutôt que d'afficher zéro. C'est le seul compte que la page fait elle-même sur les tableaux du serveur, parce que le seuil est celui de la règle que la page tient ; aucun relevé manquant n'est comblé. Sans règle sur la mesure, rien n'est écrit.
- **Le même rejeu, pour tout le réseau.** En tête de l'onglet Alerts, « Seen coming » donne le total : combien de fois le seuil a été passé sur les sept derniers jours, par combien d'unités, et combien de ces passages la prévision d'un jour avant avait annoncés, avec leur part. C'est le serveur qui compte (`GET /forecasts/replay`) : il lit chaque unité que le modèle prévoit exactement comme `/forecasts/past`, la rejoue avec la même règle, et additionne. Le total est donc la somme de ce que dit la fiche de chaque site, sans seconde règle. La page donne la mesure et le seuil de la règle d'alerte qu'elle tient ; le serveur prend le premier modèle montré pour cette mesure. Une unité sans prévision figée n'est pas comptée : rien ne pouvait y être annoncé. Les unités restées passé le seuil à chaque heure lue sont comptées à part (« Past 100% throughout ») : elles n'ont aucun passage à voir venir. Un passage sans prévision gardée n'est pas jugé, et la part annoncée se calcule sur les seuls passages jugés. Un décompte lit 400 unités au plus et le dit quand il en reste. Sans modèle montré pour la mesure, rien n'est écrit ; si la lecture échoue, une ligne le dit. Ce chiffre dit ce qui a été vu venir sur une fenêtre passée, pas ce qui le sera.
- **L'écart de chaque heure, sous le dessin.** Une barre par heure, depuis une ligne de zéro : vers le haut quand le modèle avait prévu trop haut, vers le bas quand il avait prévu trop bas. Sa hauteur est l'écart en part de ce qui a été mesuré, tel que le serveur le rend. L'échelle est la même des deux côtés et s'écrit à ses deux bouts (« +31% », « -31% ») : c'est l'écart le plus large de la fenêtre. Elle ne descend jamais sous 10 %, pour que de petits écarts ne remplissent pas la bande, et ne monte jamais au-dessus de 100 %, pour qu'une seule heure mesurée près de zéro n'écrase pas toutes les autres. Une barre plus large que l'échelle est coupée au bord. Une heure sans prévision, sans relevé, ou dont la mesure n'est pas au-dessus de zéro, n'a pas de barre ; sans aucune barre, la bande n'est pas dessinée. Derrière « How to read », une phrase dit comment la lire, combien de barres sont coupées, et combien d'heures mesurées à zéro n'en ont pas.
- **Les chiffres sous le dessin sont ceux du serveur.** Combien de relevés sont tombés dans la fourchette, sur combien d'heures comparées (« 118 of 160 hours · 74% ») ; combien au-dessus, combien en dessous ; l'écart moyen, dans l'unité de la mesure et en part de ce qui a été mesuré ; l'écart le plus large, avec son heure, ce qui était prévu et ce qui a été mesuré. Un écart s'écrit avec les décimales de son unité : des points pour une occupation, deux décimales pour un ratio, qui se lirait zéro autrement. Une phrase dit de quel côté le modèle penchait en moyenne (« On average it forecast 6.1 points too low. ») ; elle manque quand le biais s'arrondit à zéro. La page écrit ces chiffres, elle ne les recompte pas : la part des relevés dans la fourchette est elle aussi celle du serveur. Derrière « How to read », une phrase dit comment la comparaison est faite : quelle prévision est gardée ; à quel rythme le modèle tourne, et combien d'heures avant leur heure les prévisions gardées ont été faites, d'après ce que le serveur a gardé et non d'après ce que le rythme promet (« made 24 to 29 h before ») ; combien de temps un relevé tient (« for 3 h at most ») ; et qu'une heure sans prévision, ou sans relevé en vigueur, est laissée de côté. Quand un passage n'a rien figé, l'intervalle va jusqu'à la prévision la plus ancienne gardée, et la phrase le dit (« Where a run was missed, the forecast before it is kept. »).
- **Ni les couleurs d'une mesure, ni celles d'une alerte.** Les couleurs sont des rôles. Ce qui a été mesuré est dans l'encre du texte (`text-ink-body`), claire sur le fond sombre ; la bande, la valeur probable et le bouton du délai choisi sont dans le rôle `scenario`, celui de ce qui sort d'un modèle ; le seuil et les barres d'écart sont dans une encre estompée (`text-ink-muted`) ; les repères des jours et les échelles dans la plus pâle (`text-ink-faint`). Un écart n'est pas une alerte : il ne prend ni rouge ni jaune.
- **Trois états, dits.** Tant que la réponse n'est pas là, le bloc écrit « Reading what it said… ». Une lecture qui échoue écrit « What it said in the past could not be read. », et les boutons restent pour essayer un autre délai. Quand le serveur ne rend rien, parce que la règle d'affichage ne laisse plus passer le modèle, le titre, les boutons et le dessin disparaissent : rien n'est montré d'un modèle qui a perdu sa place. À part de ces trois états, quand aucune heure n'a à la fois une prévision et un relevé, « Nothing to compare yet. » le dit à la place des chiffres ; la phrase entière, avec la fenêtre et le délai, est derrière « How to read ».
- **La carte se peint à un moment à venir.** Quand un modèle montré prévoit la mesure que la carte colore, la barre de la page propose quatre moments : « Now », « +6 h », « +24 h », « +48 h ». Sur « Now », la carte peint le dernier relevé de chaque site, comme toujours. À un moment à venir, un site qui compte une seule unité est rempli selon ce que sa prévision donne à cet instant : la valeur probable du pas qui le contient, jugée contre le même seuil d'alerte qu'un relevé. Les heures partent de maintenant, et sont recomptées à chaque relecture. Sans modèle montré pour la mesure, aucun moment n'est proposé ; pendant un rejeu, qui peint lui-même les sites, non plus.
- **Un site peint d'après une prévision le dit.** Son point est cerné de violet, la couleur de ce qui sort d'un modèle. L'anneau d'une alerte ouverte, qui parle de maintenant, n'est pas dessiné sur lui. La barre écrit l'heure peinte, « not a measurement », et combien de sites dessinés sont peints d'après une prévision ; le bouton du moment choisi est violet lui aussi, et la clé des couleurs de l'onglet Layers le redit.
- **En mode Scenario, le site du scénario est repeint d'après lui.** Dès qu'une action est comptée dans le scénario affiché, le point du site prend la couleur de la valeur que le scénario donne à son pic, sous le même seuil qu'un relevé, et il est cerné de turquoise, la couleur de la copie du réseau. Son étiquette ajoute, en turquoise, « in A 69% Tue 12:00 » : le scénario, sa valeur, l'instant compté. C'est un compte sur la prévision, pas une mesure. Un seul site est repeint, celui pour lequel le scénario est compté : les autres gardent leur relevé ou leur prévision. Un scénario sans action comptée ne repeint rien.
- **Sans prévision, un site n'est pas « calme ».** Un site qu'aucun modèle montré ne prévoit, qui compte plusieurs unités, ou dont la prévision ne va pas jusqu'au moment choisi, garde son dernier relevé et est estompé : il n'est pas prévu qu'il reste tel quel. Un pas que le modèle a laissé sans valeur ne peint rien, il n'est pas comblé.
- **L'étiquette d'un site dit le relevé, puis la prévision.** Après le nom, la capacité et le dernier relevé vient le mot « forecast », avec une valeur et une heure : à un moment à venir, la valeur probable à ce moment ; sur « Now », le pic prévu, seulement quand la prévision dépasse le seuil d'alerte.
- **Le nom du site choisi reste sur la carte.** Le nom d'un site apparaît sous le pointeur. Celui du site choisi reste affiché tant qu'il l'est, qu'il ait été cliqué sur la carte ou choisi dans une liste, et son point passe au-dessus de ses voisins ; le nom du site choisi avant est retiré.
- **La carte lit toutes les prévisions d'une mesure en une fois.** `GET /forecasts/by-unit` (C6), à l'ouverture, au changement de mesure, puis toutes les cinq minutes. Une lecture qui échoue garde ce qui avait été lu pour cette mesure, et ne peint rien d'après une autre.
- **Ce qui découle de la valeur visée.** Sous la valeur probable et sa fourchette, le bloc porte un encadré « What follows » : les formules actives du projet dont une valeur lit cette mesure telle qu'un modèle la prévoit (A15), lancées à l'unité que le site compte, pour le pas visé. Chaque ligne donne le libellé de la formule, son chiffre avec la valeur probable, et sa fourchette : la formule aux deux bouts de la fourchette de la prévision. Au-dessus de la liste, une ligne dit que ces chiffres sont calculés par des formules, pas prévus par un modèle (« Computed by formulas, not forecast by a model. »). Ce dont chaque chiffre est calculé (« From Functional stretchers 53 as last read and Stretcher occupancy 250% forecast. »), précédé du libellé de sa formule, est derrière « How to read », pour qu'une personne puisse le refaire, avec la phrase qui dit comment la fourchette est obtenue et où les formules se règlent. C'est le serveur qui calcule ; la page n'écrit que ce qu'il rend, et aucun modèle de langage n'y prend part.
- **Ce qui est supposé se dit sous le chiffre.** Une étiquette dit « Nothing assumed » quand le chiffre ne repose que sur un relevé, une prévision ou un compte du jumeau ; sinon « Assumed: », suivi de ce que l'établissement a écrit pour chaque nombre supposé. C'est la seule couleur de l'encadré : `warn` y dit « une hypothèse », son autre rôle dans la palette, et `ok` que rien n'est supposé. Elle ne porte sur aucune valeur : un chiffre reste en encre, et la prévision ne prend toujours ni rouge ni jaune.
- **Une formule qui ne peut pas tourner n'a pas de chiffre.** Sa ligne dit « no figure » et la raison rendue par le serveur : un relevé manque à ce site, la prévision ne va pas jusqu'à cette heure, la formule demande une entrée que la page n'a pas. Rien ne remplace le chiffre.
- **L'encadré suit l'instant visé.** Viser une autre heure, sur le bloc ou sur la carte, redemande le calcul pour ce pas. Tant que la réponse n'est pas là, l'encadré dit qu'il calcule : le chiffre d'une autre heure n'est jamais laissé sous la nouvelle. Sans formule qui suit la prévision, l'encadré le dit et renvoie à Ontology › Functions ; si le calcul n'a pas pu être lu, il le dit aussi. Une prévision finie n'a pas d'encadré.
- **Ce qui peut encore être fait avant le pic.** Quand la valeur probable d'une prévision dépasse le seuil d'alerte de sa mesure à un pas devant maintenant, le bloc porte un encadré « What may be done before the peak » : les types d'action du projet (A14) qui valent à ce site, chacun avec l'heure où il serait prêt s'il était décidé maintenant. Sans seuil sur la mesure, ou quand la valeur probable reste en deçà, il n'y a rien à quoi se préparer et l'encadré n'est pas montré ; que la fourchette seule atteigne le seuil ne suffit pas.
- **Le pic est le pas où la prévision dépasse le plus son seuil.** Parmi les pas qui ne sont pas terminés ; à valeurs égales, le premier. Pour une règle qui alerte sous un seuil, c'est la valeur la plus basse. Les heures qui restent se comptent de maintenant au début de ce pas. Quand ce pas est celui en cours, l'encadré dit que la prévision est à son plus haut maintenant, et que seul ce qui est prêt tout de suite vient avant. Quand c'est le dernier pas de la prévision, il dit qu'elle monte encore et que la suite n'est pas prévue : ce n'est pas un pic, seulement le plus loin que le modèle voit.
- **Un type vaut à un site par ses bornes.** Seuls les types actifs sont listés. Une capacité ou une libération bornée à des sites est listée quand l'un d'eux est l'unité que le site compte, une unité au-dessus d'elle ou une unité sous elle : un type borné à l'hôpital vaut à son urgence. Un transfert est retenu par son site de départ, celui qu'il soulage. Une mesure, une réponse enregistrée et ce que le jumeau ne contient pas ne sont bornés à aucun site : ils sont listés partout. Les sites d'un type sont des unités du jumeau, comme celles qu'un site de la carte dit compter.
- **À temps veut dire prêt quand le pic commence, au plus tard.** Le délai déclaré s'ajoute à maintenant : c'est l'heure où l'action serait prête si elle était décidée à l'instant, ce que personne n'a fait. Les types sont listés du plus court délai au plus long ; ceux qui seraient prêts après le début du pic viennent ensuite, estompés, avec « too late for this peak ». Une phrase compte ceux qui peuvent être prêts. Chaque ligne porte une barre, de maintenant à l'heure où l'action serait prête, sur une piste commune où un repère marque le pic ; la piste s'arrête à trois fois le chemin jusqu'au pic, pour qu'un délai d'un mois n'écrase pas les autres. Qui peut approuver est recopié du type.
- **Un type sans délai ne se pose pas face au pic.** Il est nommé à part, sous la liste, avec l'endroit où les délais se règlent (Ontology › Action types) ; quand un compte existe, « How to read » dit pourquoi il n'y entre pas : rien ne dit qu'il serait en place au pic. Quand aucun type ne déclare de délai, ce qui est le cas d'un projet qui n'a rien réglé, l'encadré le dit en une phrase et renvoie à Ontology › Action types, au lieu de lister des types qu'il ne peut pas situer. Il dit aussi quand aucun type ne vaut à ce site, et quand la liste n'a pas pu être lue.
- **Ce qu'une action changerait, comptée sur la prévision.** Sous chaque action qui peut être prête avant le pic, l'encadré écrit ce que le serveur a compté pour l'heure du pic (A16) : ce que l'action ajoute ou retire (« 10 units added to “Functional stretchers” »), la mesure prévue avec elle, puis chaque formule qui suit la prévision, relancée avec elle, chacune avec sa fourchette. Au-dessus de la liste, les mêmes lignes sans aucune action (« As forecast at the peak, with no action »), pour que les deux se lisent l'un contre l'autre. Un chiffre que l'action laisse tel quel est estompé et dit « unchanged ». La page n'écrit que ce que le serveur rend : elle ne calcule rien.
- **D'où vient la taille se dit sous les chiffres.** Une étiquette nomme la fonction du projet qui a donné la taille (« Sized by … · nothing assumed »), en `ok` ; ou dit ce qui est supposé, en `warn` : une taille qui n'est que le maximum déclaré par le type, et ce que la fonction elle-même suppose. Comme dans « What follows », la couleur ne porte sur aucune valeur.
- **Une action qui ne se compte pas le dit.** « Not counted on the forecast », suivi de la raison rendue par le serveur : le type ne dit pas dans quelle mesure sa taille est comptée, cette mesure n'est pas ce dont la mesure prévue est comptée, il n'a pas de taille, ou c'est quelque chose que seul un run applique ou que le jumeau ne contient pas. Aucun chiffre ne le remplace.
- **Trop tard, ou sans délai : aucun chiffre.** Une action qui serait prête après le début du pic ne peut pas le changer : elle garde sa ligne et n'a pas de chiffre. Un type sans délai déclaré est nommé à part, et « How to read » dit que rien n'assure qu'il serait en place au pic.
- **Plusieurs ensemble, sans classement.** Quand le serveur a compté d'un coup toutes les actions prêtes à temps qui ont un chiffre, l'encadré l'écrit sous la liste (« Both together », « All 3 together »), en les nommant, avec ce qu'elles supposent. L'ordre de la liste reste celui des délais, pas un conseil, et rien ne dit laquelle choisir.
- **Le compte suit la prévision.** Il est demandé pour l'heure du pic, une fois la liste lue et seulement quand un type au moins déclare un délai ; il est redemandé quand le modèle prévoit de nouveau. Tant que la réponse n'est pas là, l'encadré dit qu'il compte : les chiffres d'une prévision d'avant ne restent jamais à l'écran. Si le compte n'a pas pu être lu, il le dit, et la liste des délais reste.
- **Une action se choisit, une à la fois.** Sous une action qui peut être prête à temps et qui a un chiffre, un bouton « Pick this action ». La ligne choisie est marquée, un bloc « Decision » la nomme, redit quand elle serait prête, et dit qu'elle n'est pas enregistrée ; qu'elle est dessinée sur la frise est dit derrière « How to read ». Une action qui arrive trop tard, qui ne déclare pas de délai ou qui n'a pas de chiffre ne se choisit pas. Le choix est tenu par la page, avec son unité et sa mesure : il n'est montré à aucun autre site, et fermer la fiche l'efface.
- **Une décision s'enregistre sans chiffre venu de la page.** « Record the decision » nomme la mesure, l'heure du pic, l'action et la prévision à l'écran ; le serveur refait le compte et garde ses chiffres (A17). Sous le bouton, le bloc dit que rien n'est déclenché dans les systèmes de l'établissement. Ce qui sera gardé, et qui peut approuver l'action, sont derrière « How to read » ; qui peut l'approuver reste écrit sur la ligne de l'action. Un refus s'écrit « Not recorded », suivi de la raison du serveur, en encre et jamais en rouge. Quand le modèle a prévu de nouveau, la page relit la prévision et le compte sur-le-champ.
- **Une action déjà décidée pour ce pic le dit.** Sa ligne écrit l'heure de la décision. Enregistrée sur la prévision à l'écran, elle ne se choisit pas une seconde fois : ce serait la même ligne. Enregistrée sur une prévision d'avant, ses chiffres ont changé depuis : la ligne le dit, et l'action peut être retenue de nouveau.
- **Les décisions prises sont listées sous la prévision.** L'encadré « Decisions recorded » donne les trois dernières décisions prises sur cette mesure : l'action, qui a décidé et à quelle heure, quand elle serait prête, ce qui était attendu avec elle et ce que la prévision disait sans action, puis ce que le jumeau relevait quand l'instant est venu, ou pourquoi il n'y a rien : l'instant n'est pas venu, aucun relevé n'a été gardé, ou la mesure n'avait pas de valeur. Mesuré et attendu sont côte à côte, sans écart calculé. Dès qu'une décision listée a été mesurée, il reste écrit sous la liste qu'un changement mesuré après une décision n'est pas son effet (« A change measured after a decision is not its effect. ») ; la phrase entière, qui dit que rien n'est soustrait, est derrière « How to read », une fois pour la liste. Sous la liste, il reste aussi écrit que rien n'a été déclenché dans les systèmes de l'établissement. Ce qui était supposé garde son étiquette. Les décisions sont relues toutes les cinq minutes. Quand plus aucune prévision de la mesure n'est montrée, la liste reste dans la fiche, seule, et le dit.
- **La frise porte ce qui a été choisi et décidé.** Sous la série et sa prévision, un couloir « PICKED » : l'action choisie y est une barre qui va de l'heure où elle serait prête jusqu'au pic ; une décision enregistrée, une barre plus dense qui va de l'heure où son action est prête jusqu'à l'instant visé, suivie de sa revue (« Review ») sur la durée du pas, là où ce qui est mesuré se pose à côté de ce qui était attendu. Dessous, un couloir « OTHERS » : les autres actions qui seraient prêtes avant le pic, en pointillé depuis l'heure où chacune serait prête, une rangée chacune, trois au plus, le reste compté dans une phrase sous le dessin. Une action déjà décidée pour ce pic n'y est plus. Un trait pointillé marque le pic. Un nom est coupé avant la barre qui suit ; il est entier sous le pointeur. La frise grandit de ce qu'elle porte, et ne porte que ce qui concerne la mesure colorée.
- **Un compte, pas un run.** L'encadré le dit à l'écran, en une ligne, avec l'hypothèse sur laquelle chaque chiffre repose : « A count on the forecast, not a run: what Stretcher occupancy is counted over is taken as last read. No option is ranked. » Le détail est derrière « How to read » : comment se lisent les barres ; que la taille d'une action est ajoutée à la mesure du site qu'elle nomme, ou retirée d'elle, et que les formules qui suivent la prévision sont relancées ; que rien n'est simulé. Sans compte, il dit à l'écran que rien n'y dit ce qu'une action changerait. Ce qu'il liste est déclaré par l'établissement, pas annoncé par le modèle : il a son propre fond dans le bloc, et « trop tard » s'y dit en mots.
- **La liste est lue sans le jumeau.** La page lit les types tels que déclarés (`GET /action-types?offer=none`, A14), seulement quand une prévision est à l'écran, puis toutes les cinq minutes. Une lecture qui échoue garde ce qui avait été lu pour le projet.
- **Live ou Scenario, sur la même carte.** La bascule en tête de la barre change le mode de la page et ne la quitte pas. En mode Scenario, la carte est cernée de `teal`, la barre dit « Scenario · a copy of the network » et « declared actions counted on the forecast · nothing here is done », et ce qui modifie le jumeau (ajouter un site, tracer un flux ou une aire, la couverture) n'est plus proposé. Le panneau de gauche devient « What if », celui de droite « Scenario A, against the forecast ».
- **Un scénario part d'un pic prévu.** Il se construit pour le site choisi, sur la prévision de la mesure colorée, à l'heure où elle dépasse le plus son seuil. Sans site, sans prévision montrée, sans seuil ou sans dépassement, le panneau dit ce qui manque, et liste jusqu'à huit sites dont la prévision dépasse le seuil, le plus loin d'abord : un clic choisit le site. Cette liste est un ordre de lecture, pas un classement de ce qu'il faut faire.
- **Un scénario est fait d'actions de la liste du projet.** « Add an action from the list » propose celles qui ont un chiffre et seraient prêtes avant le pic ; les autres sont nommées avec la raison (« Not offered »). Chaque action du scénario dit quand elle serait prête, sa taille et la mesure où elle est comptée, et d'où vient sa taille : « Computed · function … » quand une fonction du projet l'a donnée, « Assumed · … » quand c'est la taille déclarée. Une action que le serveur a laissée de côté reste listée, avec la raison.
- **Plusieurs scénarios se comparent.** « + New » en crée un qui part de celui à l'écran, six au plus, nommés A, B, C et par leurs actions. « Compare » donne, à l'heure du pic, la prévision sans rien faire puis chaque scénario : la mesure prévue et ce qui en découle. Rien n'est classé.
- **Le scénario à l'écran, face à la prévision.** Le panneau de droite dessine deux lignes, du pas en cours à la fin de la prévision : la prévision en `scenario`, pointillée, et le scénario en `teal`, avec un repère là où une action commence à compter, et le seuil. Dessous : les deux valeurs à l'heure du pic, la fourchette, ce qui en découle sans et avec le scénario, ce sur quoi les chiffres reposent, et ce qui n'est pas compté. Aucun chiffre n'est calculé dans la page (A18).
- **Appliquer enregistre des décisions.** « Apply · record the decision » enregistre chaque action comptée comme une décision (A17), l'une après l'autre : le serveur recompte chacune, seule, et garde ses chiffres. Un refus est dit avec la raison du serveur, et les autres actions sont quand même enregistrées ; si le modèle a prévu de nouveau, l'enregistrement s'arrête et la page relit la prévision. « Discard » retire le scénario.
- **La frise porte le scénario.** En mode Scenario, le second couloir s'appelle « IN A » : les actions du scénario à l'écran y sont des barres en `teal`, de l'heure où chacune serait prête jusqu'à la fin de l'axe. Rien n'y est « choisi » : un scénario n'est pas une décision. Les décisions déjà prises restent dessinées. Au-dessus, dans le couloir de la série, le scénario a sa ligne, en `teal` elle aussi, sur la même échelle que la prévision : la mesure telle que le serveur la compte avec les actions du scénario, pas à pas (A18). C'est un escalier, puisqu'une action compte à partir de l'heure où elle serait prête et non entre deux heures : la ligne suit la prévision jusque-là, puis s'en écarte. Un scénario qui ne compte aucune action n'a pas de ligne, c'est la prévision elle-même ; sans prévision dessinée, rien n'est tracé. Son infobulle dit « Expected, not a measurement ».
- **Tenu par la page.** Les scénarios sont gardés par unité et par mesure tant que la page est ouverte, et recomptés à chaque changement puis toutes les cinq minutes. Quitter la page les efface, sauf ceux qu'on a gardés.
- **Garder un scénario.** « Keep scenario A », dans le panneau de droite, garde sur le serveur le scénario à l'écran pour ce site et cette mesure (`app.forecast_scenario`, migration 080). Ce qui est gardé est la liste de ses actions, dans l'ordre où elles ont été ajoutées, avec le nom que chacune avait ce jour-là, qui l'a gardé et quand. Aucun chiffre n'est gardé : la prévision change d'une heure à l'autre, et un chiffre gardé serait relu comme s'il tenait encore. Un scénario gardé n'est pas une décision : rien n'a été retenu. Le serveur refuse une liste vide (un scénario sans action est la prévision), une clé qui n'est pas un type d'action du projet, et une unité hors du projet ; les mêmes actions gardées deux fois rendent le scénario déjà gardé, et le bouton écrit « Scenario A is kept ».
- **Rouvrir un scénario gardé.** « Kept », dans le panneau de gauche, liste les scénarios gardés pour le site et la mesure, les vingt plus récents : chacun par le nom de ses actions, quand il a été gardé et par qui. La section n'est pas dessinée quand rien n'est gardé. « Open » l'ouvre dans le scénario à l'écran s'il est encore vide, sinon dans un nouveau ; quand la page en tient déjà six, celui à l'écran prend sa place. Le serveur le recompte alors sur la prévision du moment : une action retirée du projet depuis, ou qui ne serait plus prête avant le pic, reste listée avec la raison. Celui qui est à l'écran est cerné de `teal` et écrit « On screen ». « Delete » demande une confirmation, puis supprime le scénario gardé ; les décisions enregistrées en l'appliquant restent.
- **Une alerte s'ouvre dans l'explorateur.** Ouverte, une alerte prend la place de la liste, dans un panneau un peu plus large : son message, depuis quand elle est ouverte et par quelle règle, sa gravité, une flèche pour revenir à la liste, et un lien vers sa fiche de situation. Elle reste ouverte tant que son site est celui qui est choisi : choisir un autre site revient à la liste. Quatre volets se déplient, dans l'ordre où on les lit ; repliés, deux d'entre eux disent l'essentiel sur leur en-tête.
- **« Now · measured ».** La mesure de l'alerte telle que le jumeau la relève, à côté du seuil de sa règle ; dessous, l'âge du relevé et ce sur quoi elle est comptée (« Counted over 53, “Civières fonctionnelles” »). Ouvert à l'arrivée.
- **« Ahead · forecast ».** Ce qu'un modèle montré prévoit pour cette mesure à cette unité. L'en-tête dit le pic (« 250% at 15:00 », en `scenario`), « stays under its threshold » quand la valeur probable ne dépasse jamais le seuil, ou « no forecast shown ». Déplié : « Forecast · not a measurement », la valeur probable au pic avec sa fourchette et dans combien de temps, et par quel modèle la prévision a été faite. Le dessin, le bilan du modèle et ce qui en découle restent dans la fiche du site.
- **« Around it ».** Les unités les plus proches qui rapportent la même mesure, comptées par le serveur (A19) pour l'heure du pic, ou pour maintenant quand aucun manque n'est prévu. L'en-tête dit combien ont de la place (« 2 with room at 15:00 », en `ok` quand il y en a). Déplié, chaque unité donne sa distance, sa valeur (prévue, en `scenario` ; relevée, dite « read, not forecast ») et sa place (« room for 5 », « no room »), ou la raison pour laquelle aucune place n'est comptée. L'ordre est celui de la distance : un ordre de lecture, pas l'endroit où envoyer qui que ce soit, et le panneau l'écrit.
- **Les voisines sont étiquetées sur la carte.** Tant que l'alerte est ouverte, chaque unité de « Around it » qui a une valeur porte sous son point la même phrase que dans le volet (« 79% at 15:00 · room for 5 », « 128% at 16:00 · no room », « 74% now · room for 4 ») : en vert quand elle a de la place, en gris sinon. Une unité que la carte ne place pas n'a pas d'étiquette, et une unité sans valeur non plus. L'étiquette tient sur une ligne et s'écrit dans le repère du site, pas sur le fond de carte : dans une ville dense, les points voisins recouvriraient un libellé dessiné dessous. Un site étiqueté passe au-dessus des autres, et reste sous le site choisi. Les étiquettes s'en vont quand l'alerte se ferme. Rien n'est recalculé pour la carte : c'est ce que le serveur a compté (A19), écrit là où sont les unités (`aroundOnMap`, `tagsBySite`, `tagAround`).
- **« Response options ».** Les types d'action du site qui déclarent un délai, face au pic, du plus tôt prêt au plus tard : une carte par action, avec une étiquette (« READY NOW » en `ok`, « READY AT 12:15 » en `warn`, « TOO LATE ») et ce que le serveur en a compté sur le pic (A16), en une ligne : la mesure prévue avec l'action, puis chaque formule qui en découle. Une action sans chiffre dit pourquoi. Un transfert qui a un chiffre dit vers où il est compté et pour combien (« 5 patients to Hôpital de Verdun · 6 km, the nearest with room », A16), et le volet écrit que l'endroit où vont les patients reste à décider par une personne. Une action prête à temps, qui a un chiffre et n'a pas déjà été enregistrée sur cette prévision, se choisit d'un clic : c'est le même choix que dans la fiche du site, et la frise le dessine. Quand l'action choisie est un transfert, la carte trace un trait en tirets, de la couleur de ce qui est compté sur une prévision, du site à l'unité qui reçoit, avec le nombre de patients au milieu. Dessous : le compte de toutes ensemble, « No option is ranked », et les types sans délai. Quand la règle de l'alerte nomme les types d'action à lister (D5), le volet ne liste que ceux-là, avec ou sans délai, et l'écrit : « The rule of this alert names 2 action types to list: no other is shown here. The list is set under Ontology, Rules. », avec le lien vers la page Rules. Le compte de toutes ensemble ne compte alors que celles-là. Si aucun des types nommés ne vaut au site, le volet le dit et ne liste rien. La fiche du site, elle, liste toujours tous les types, et le chiffre d'une action y est le même (A16). Sans prévision, sans pic ou sans délai déclaré, le volet dit ce qui manque et où le régler. Ouvert à l'arrivée.
- **Rien n'y est calculé ni enregistré.** Le détail d'une alerte formule ce que la page a lu. La place vient de A19 et les chiffres d'une action de A16 ; la fiche du site et l'alerte ouverte partagent une seule demande du compte des actions. Enregistrer la décision se fait dans la fiche du site, où chaque chiffre est donné avec sa fourchette. Clore l'alerte ou régler son seuil se fait toujours sur la page Response.
- **Une alerte levée d'avance s'y ouvre aussi, et le dit.** Les quatre volets sont les mêmes ; c'est l'en-tête qui change. Une étiquette « Raised ahead » en `scenario`, depuis quand et avec quel préavis (« Raised ahead 20 min ago · 5 h 40 min of notice then »). Puis le franchissement, dans la comparaison de la règle, avec la valeur du modèle et sa fourchette (« Likely past 100% at 15:00, in 5 h 20 min: 104% · 94% to 114% »). Puis le modèle, l'âge de sa prévision, et la phrase « A forecast, not a measurement » : la mesure n'a pas passé le seuil. Elle s'ouvre sur « Ahead · forecast », et « Now · measured » reste replié. En bas, « Dismiss this alert » l'écarte (A20), et l'écran écrit ce que cela fait et ne fait pas : elle se tait tant que la prévision passe le seuil, et si la mesure le passe ensuite, son alerte s'ouvre quand même. Si l'écart échoue, l'écran le dit et l'alerte reste ouverte. Le lien « Situation » mène à la fiche de l'unité. Une alerte mesurée n'a pas ce bouton.
- **Un site qui compte plusieurs unités.** Une prévision est gardée unité par unité : pour une alerte dont le site en compte plusieurs, les trois derniers volets disent qu'aucune n'est lue pour une seule, et rien n'est demandé au serveur.
- **Ce qui manque à la prévision sur cette page.** Elle se lit une unité à la fois : il n'y a pas de total pour une région ou le réseau. La carte peinte à un moment à venir montre la valeur probable et pas la fourchette, à trois distances fixes seulement ; elle ne projette ni les flux ni les alertes, et la frise ne suit pas le moment choisi. Le dessin de la prévision couvre 24 heures de relevés, pas plus. Ce que le modèle avait prévu se tient contre la mesure une unité et un délai à la fois : dans la fiche sur sept jours, sans que la fenêtre s'y choisisse, et sur la frise sur sa propre fenêtre, un mois au plus. Les deux règles à battre n'y sont pas tracées. La comparaison est relue une fois par pas du modèle, quand la page se redessine : la bande et ses chiffres peuvent avoir jusqu'à un pas de retard, et une heure que le jumeau n'a pas encore relevée n'entre dans les chiffres qu'à la relecture suivante. Rien n'en est dessiné entre le début du pas en cours et maintenant, puisque le serveur laisse ce pas dehors : une heure au plus, ou un jour pour un modèle au pas d'un jour. Elle n'existe que là où des prévisions ont été figées : sur un mois, les jours d'avant la mise à l'essai du modèle restent vides. Une fourchette très large aplatit l'escalier de la mesure, puisque l'échelle doit la contenir. Les chiffres du serveur portent sur des jours entiers finis au début du pas en cours : ils peuvent commencer jusqu'à un pas avant le bord gauche de la frise, soit une heure, ou un jour pour un modèle au pas d'un jour. Le délai ne se choisit que dans la fiche, que le mode Scenario ne montre pas : la frise y garde le dernier délai choisi. La fiche et la frise font chacune leur demande, même quand les deux portent sur sept jours. La clé des marques de la carte ne se lit qu'en ouvrant le panneau de gauche sur l'onglet Layers, et pas en mode Scenario, où « What if » prend la place de ce panneau. La bande laissée sous la frise pour la marque et l'attribution de la carte prend 20 pixels de hauteur aux panneaux et à la frise dépliée. Un repli « How to read » ne reste pas ouvert quand son encadré est refait. L'heure est écrite sur l'horloge de la personne qui regarde, pas sur celle du site. Ce qui peut être fait avant le pic n'est pas testé par un run : ce que le pic deviendrait est un compte à l'heure du pic (A16), avec ses limites, et seulement pour un type qui dit dans quelle mesure sa taille est comptée. Une décision enregistrée ne déclenche rien, ne se modifie pas et ne s'annule pas ; elle n'est reliée ni aux décisions de la page Scenarios (A9) ni à un signal, et la page ne propose pas d'y joindre une note. Une seule action se choisit à la fois en mode Live. En mode Scenario, un scénario n'est pas gardé : il disparaît quand on quitte la page, et l'appliquer enregistre chaque action seule, sans le chiffre de l'ensemble. La carte n'y est pas repeinte : ni les valeurs du scénario sur les sites, ni la destination d'un transfert. Le dessin du scénario commence à maintenant, sans les relevés d'avant, et la frise porte ses actions, pas sa courbe. Un événement n'y est pas compté : il passe par le moteur, sur la page Scenarios. Un site qui porte une alerte levée d'avance n'a pas de marque sur la carte : elle se lit dans la liste. Une alerte ouverte étiquette ses voisines sur la carte sans les relier au site, et seulement tant qu'elle est ouverte ; le trait d'un transfert n'est tracé que pour l'action choisie dans l'alerte ouverte, pas depuis la fiche du site ni en mode Scenario. La destination d'un transfert est celle que le compte suppose (la plus proche qui a de la place) : la page ne permet pas d'en choisir une autre. Elle lit la mesure de l'alerte, pas celle que la carte colore, et sa place autour n'est pas recomptée tant que le pic et la prévision restent les mêmes. La frise ne montre ce qui a été choisi et décidé que pour la mesure colorée. Un délai est un nombre d'heures compté depuis maintenant : il ne connaît ni l'heure du jour ni le prochain quart. Un type qui vaut au site est listé sous toute prévision de ce site qui dépasse son seuil, qu'il la change ou non. Ce qui découle d'une prévision est calculé pour l'instant visé, pas sur toute la durée. Au pic, il se lit dans l'encadré des actions quand un type au moins déclare un délai ; sinon il faut viser l'heure du pic. La carte ne peint pas ces chiffres, la frise ne les trace pas, et ils ne sont pas additionnés entre sites. Un site qui compte plusieurs unités n'a ni prévision, ni ce qui en découle, ni liste.

**Code.** `frontend/app/studio/command/units-tree.ts` (`isSiteHidden`, `alertsForSite`, `pickFromExplorer`, `lineOfSite`, `lineAndBelow`, `unitsAbove`), `NetworkTwinView.tsx` (`pickLine`, `pickSite`), `AlertsList.tsx`, `NetworkSeenComing.tsx`, `AlertDetail.tsx`, `alert-detail.ts` (`railLabel`, `alertsTab`, `aheadAsAlert`, `crossesWhen`, `aheadHead`, `aheadLine`, `openedText`, `nowSaid`, `aheadSummary`, `aroundSummary`, `aroundRows`, `optionCards`, `togetherSaid`, `aroundOnMap`), `around-map.ts` (`tagsBySite`, `aroundFeatures`), `SiteInspector.tsx`, `NetworkAnalyst.tsx`, `HowToRead.tsx` (`HowToRead`), `MapKey.tsx` (`MapKey`), `PaintKey.tsx` (`PaintKey`), `quiet-sites.ts` (`quietSiteIds`, `keepSelected`, `quietLabel`), `TimelineRow.tsx` (`MARKS_ROOM`), `NetworkTimeline.tsx`, `series-lane.ts` (`seriesLane`), `use-lane-past.ts` (`useLanePast`), `site-forecast.ts` (`pointsAhead`, `aimsOf`, `againstRule`, `madeBy`, `madeText`, `saidText`, `recordOf`, `blindLines`, `blindText`, `overText`, `laneForecast`), `forecast-chart.ts` (`forecastChart`, `chartScale`, `chartText`), `forecast-past.ts` (`leadsOf`, `defaultLead`, `leadPicked`, `pastKey`, `replayOf`, `replayLines`, `networkReplayLines`, `pastChart`, `pastText`, `pastOver`, `PAST_KEY`, `NOTHING_YET`, `gapsText`, `gapsHow`, `gapLimits`, `gapScale`, `pastLines`, `pastHow`, `pastMissed` ; et, pour la frise, `laneAsk`, `laneReader`, `lanePast`, `laneSteps`, `laneTitle`, `laneHow`, `laneAria`, `laneFigures`, `PAST_DAYS_MOST`), `map-moment.ts` (`pointAt`, `forecastBySite`, `paintedAhead`, `dotPaint`, `scenarioPaint`, `scenarioLabel`, `aheadLabel`, `momentText`), `forecast-follows.ts` (`followFigure`, `assumedText`, `restsText`), `site-label.ts` (`nameSelected`, `tagAround`), `site-levers.ts` (`peakAhead`, `unitsAround`, `leversAt`, `siteLeversOf`, `leverBoard`, `peakText`, `countText`), `forecast-options.ts` (`countedLines`, `changeText`, `optionTag`, `togetherTitle`, `optionsKey`), `forecast-decisions.ts` (`decisionSaid`, `BESIDE_NOT_SUBTRACTED`, `NOT_ITS_EFFECT`, `decidedFor`, `refusalOf`, `timelinePlan`, `decisionLanes`, `lanesText`, `moreText`), `forecast-scenario.ts` (`toggleAction`, `addScenario`, `discardScenario`, `scenarioActions`, `offered`, `notOffered`, `compareRows`, `scenarioChart`, `restsOn`, `applyScenario`, `openKept`, `keptAs`, `keptRows`), `backend/src/services/kept-scenarios.ts` (`draftKeptScenario`, `keepScenario`, `listKeptScenarios`, `removeKeptScenario`), `backend/scripts/migrations/080_forecast_scenario.sql`, `ScenarioPanels.tsx` (`WhatIfPanel`, `ScenarioResult`), `frontend/app/studio/WorldSwitch.tsx`, `frontend/app/studio/analyst-api.ts` (`fetchDeclaredActionTypes`), `frontend/app/studio/forecast-models-api.ts` (`fetchShownForecasts`, `fetchForecastsByUnit`, `fetchForecastFollows`, `fetchForecastOptions`, `fetchForecastAround`, `fetchForecastDecisions`, `recordForecastDecision`, `fetchForecastPast`), `frontend/app/studio/map-overlay.tsx` (`OverlayPanel`, `keepMounted`), `frontend/app/studio/TreeExplorer.tsx` (`pathTo`), `frontend/app/studio/lab/imported-models.ts` (`TWIN_LACKS`, `NOT_IN_THE_TWIN`) ; côté API, `shownForecasts` et `shownForecastsOfMetric` (`backend/src/services/forecast-trial.ts`), `followsOf` (`backend/src/services/forecast-follows.ts`), `optionsOf` (`backend/src/services/forecast-options.ts`), `forecastPast` (`backend/src/services/forecast-past.ts`) et `actionTypeList` (`backend/src/routes/action-types.ts`). **Tests.** `units-tree.test.ts`, `TreeExplorer.test.tsx`, `SiteInspector.test.tsx` (dont le bloc de prévision : après la mesure, jamais ses couleurs, rien sans modèle montré, une prévision finie, le dessin après les relevés, le moment où la carte est peinte ; et l'encadré de ce qui peut être fait avant le pic : l'ordre des délais, à temps ou trop tard, rien sans manque prévu, aucun délai déclaré ; et l'encadré de ce qui découle : le chiffre et sa fourchette, ce qui est supposé, une formule sans chiffre, l'instant visé qui change ; et ce qu'une action changerait : le compte demandé pour le pic, les chiffres sous chaque action prête à temps, d'où vient sa taille, une action qui ne se compte pas, plusieurs ensemble, une prévision refaite ; et ce que le modèle avait prévu, tenu contre ce qui a été mesuré : les chiffres une fois lus, un autre délai relu, une prévision refaite relue, rien à comparer, une lecture qui échoue, un modèle que la règle ne laisse plus passer, un horizon trop court, le délai que la page tient et dont elle est avertie ; et les replis : un par encadré, fermés à l'arrivée, chaque chiffre et chaque état lus sans les ouvrir), `HowToRead.test.tsx` (fermé à l'arrivée, ouvert et refermé d'un clic, aucune couleur de mesure ni d'alerte, deux replis distingués par un lecteur d'écran), `MapKey.test.tsx` (un site et un flux nommés, une forme seulement quand il y en a une, une liste et non une barre posée sur la carte), `quiet-sites.test.ts` (un site sans relevé est laissé de côté, celui qu'un modèle prévoit, qui a une alerte ou un flux reste, la mesure lue est celle qui est colorée, rien n'est retiré quand aucun site ne la porte, le site choisi reste), `PaintKey.test.tsx` (où commence le rouge, ce que sont le gris et le carré, une mesure que personne ne regarde, une carte peinte d'avance dite comme une prévision, les phrases derrière le repli, chaque pastille de la couleur de la carte), `TimelineRow.test.tsx` (la frise seule dans sa rangée, la bande laissée sous elle pour la marque et l'attribution de la carte, qu'aucune règle de la page ne déplace), `forecast-options.test.ts` (les lignes d'un compte, un chiffre inchangé, ce qu'une option change, d'où vient sa taille), `forecast-follows.test.ts` (le chiffre et sa fourchette, ce qui est supposé, ce dont un chiffre est calculé), `site-label.test.ts` (le nom du site choisi, et d'aucun autre), `site-forecast.test.ts`, `forecast-chart.test.ts` (les relevés en escalier jusqu'à maintenant, la prévision après eux, le seuil toujours dans l'échelle, le pas marqué, la durée et l'échelle en étiquettes), `forecast-past.test.ts` (les délais proposés, ce qui a été mesuré en escalier, la prévision en bande, un pas incomplet laissé de côté, le seuil dans l'échelle, un repère par minuit, la bande des écarts et son échelle, les chiffres du serveur écrits tels quels, rien à comparer, comment la comparaison est faite, la fenêtre à côté du titre et la clé du dessin ; ce que la bande des écarts laisse de côté et un calcul manqué, dits à part ; et pour la frise : ce qui est demandé et quand, la clé d'une réponse, le pas où elle est lue, ce qui est demandé au serveur, la réponse d'une autre unité jamais montrée, les pas donnés tels quels, le titre de la bande, la ligne des chiffres du serveur), `use-lane-past.test.tsx` (rien n'est lu tant que rien n'est demandé, une seule demande par chose demandée, une relecture quand l'heure a tourné, ce qui était lu gardé à l'écran d'ici là, l'échec de cette relecture dit, un nombre borné de réponses gardées, aucune réponse laissée après un changement, une réponse tardive écartée, un échec relu la fois suivante, rien pour un modèle qui n'est plus montré), `map-moment.test.ts` (les sites qu'une prévision peut peindre, le point d'un site à un moment à venir, ce que dit son étiquette, la phrase de la barre), `site-levers.test.ts` (le pic, les types qui valent à un site, à temps ou trop tard, la piste des barres), `AlertsList.test.tsx`, `NetworkSeenComing.test.tsx`, `NetworkTimeline.test.tsx` (dont les deux couloirs sous la prévision ; la bande de ce que le modèle avait prévu : sous l'escalier, plus pâle que la prévision devant, coupée par un trou, contenue dans le couloir, sa ligne de chiffres, ses états ; et ce qui reste dit sous le dessin sans ouvrir le repli), `forecast-decisions.test.ts` (ce que la page donne à la frise, les barres et leurs noms coupés, ce que dit la légende, les actions non dessinées dites à l'écran, et le couloir d'un scénario), `backend/src/services/kept-scenarios.unit.test.ts` (ce qui est gardé d'un scénario, ce qui est refusé, la lecture et la suppression tenues au projet), `forecast-scenario.test.ts` (les scénarios qu'une personne construit, un scénario gardé qu'on rouvre, ce que le panneau en dit, le dessin, l'application action par action), `ScenarioPanels.test.tsx` (les deux panneaux du mode Scenario), `WorldSwitch.test.tsx` (la bascule qui reste sur la page), `alert-detail.test.ts` (ce qu'une alerte ouverte dit : depuis quand, le relevé, le pic, la place autour, les actions face au pic ; et ce que dit une alerte levée d'avance : l'onglet, l'heure du franchissement, son en-tête), `AlertDetail.test.tsx` (les quatre volets, ce qui est demandé au serveur, le choix d'une action, ce qui manque ; une alerte levée d'avance : son en-tête, le volet ouvert, l'écarter), `AlertsList.test.tsx` (la liste, l'alerte qu'un clic ouvre, et le groupe des alertes levées d'avance), `series-lane.test.ts` (dont la mesure qui s'arrête à maintenant et la prévision après elle ; et, derrière la série, la bande d'une prévision passée : un trou la coupe, l'échelle la contient, elle s'arrête à maintenant et commence au début de la fenêtre), `InvestigateTab.test.tsx`.

## D11. Historique des mesures du jumeau

**But.** Que le jumeau sache dire autre chose que « maintenant ». Les mesures d'une unité sont calculées à la lecture, à partir des objets tels qu'ils sont : quand une donnée en remplace une autre, la valeur d'avant était perdue. Le jumeau note désormais ce qu'il mesure, pour qu'on puisse dire ce qu'une urgence affichait ce matin, et plus tard ce qui est habituel pour elle et ce qu'une décision a changé.

```mermaid
flowchart TD
    A["Enregistreur : une passe finie,<br/>attendre 5 min"] --> B["Chaque projet, l'un après l'autre"]
    B --> C{"Le projet a-t-il des unités ?"}
    C -->|"non"| C1["Rien n'est lu"]
    C -->|"oui"| D["Mesures de chaque unité, sans lentille :<br/>la réalité, jamais un scénario"]
    D --> E["Un candidat par unité et par mesure définie :<br/>la valeur, et l'heure où elle était vraie<br/>d'après ce que la mesure lit (D7)"]
    E --> F{"Par rapport au dernier relevé gardé<br/>pour cette unité et cette mesure"}
    F -->|"aucun relevé encore, et une valeur"| G["Relevé noté"]
    F -->|"valeur différente,<br/>y compris plus de valeur du tout"| G
    F -->|"même valeur, relue à une autre heure<br/>(plus de 90 s d'écart)"| G
    F -->|"même valeur, même heure"| H["Rien n'est noté"]
    F -->|"aucun relevé encore, et pas de valeur"| H
    G --> I["app.twin_reading : unité, mesure, valeur,<br/>heure de la source et ce qu'elle vaut,<br/>heure où nous l'avons notée"]
    X["Rattrapage depuis les copies gardées (D12) :<br/>relevés marqués, datés de leur copie"] --> I
    I --> J["GET /twin/units/:id/history :<br/>les relevés d'une mesure sur une période"]
    J --> K["Le relevé en vigueur à l'ouverture de la période<br/>est mis en tête"]
    K --> L["Fiche de l'unité : un escalier,<br/>chaque valeur tient jusqu'au relevé suivant"]
    L --> M{"Un relevé sans valeur ?"}
    M -->|"oui"| N["Le trait s'interrompt :<br/>un trou n'est pas un zéro"]
    M -->|"non"| O["Le plus bas, le plus haut,<br/>et la date du premier relevé gardé"]
    O --> O2["Les relevés rattrapés sont tracés comme les autres<br/>et dits à part : le jumeau ne les affichait pas"]
    I --> P["GET /twin/units/:id, trends :<br/>une lecture pour toutes les mesures de l'unité"]
    P --> Q{"La valeur décrit-elle un jour (D7) ?"}
    Q -->|"non"| R["Relevé d'avant : le dernier gardé<br/>qui n'est pas celui à l'écran"]
    Q -->|"oui, la veille"| S["Relevé d'avant : le dernier gardé d'un jour précédent.<br/>Et la moyenne d'une valeur par jour, 30 jours au plus"]
    R --> T{"Un relevé d'avant, avec une valeur ?"}
    S --> T
    T -->|"oui"| U["Écart : la valeur de maintenant moins la sienne,<br/>avec l'heure de ce relevé"]
    T -->|"non"| W["Pas d'écart, et l'écran l'écrit"]
```

**Règles.**
- **Seulement ce qui change.** Un relevé est noté quand la valeur diffère du dernier relevé gardé, ou quand la même valeur est relue à une nouvelle heure. Un fichier horaire relu douze fois dans l'heure donne un relevé, pas douze. Une valeur identique relue une heure plus tard en donne un second : « toujours 143 % à 15 h » est une information.
- **Deux heures, qui ne disent pas la même chose.** `observed_at` : quand la valeur était vraie, d'après l'horodatage de la source, compté sur ce que la mesure lit (D7) ; vide quand la source ne le dit pas. `recorded_at` : quand nous l'avons notée ; pour un relevé rattrapé, quand la copie dont il vient a été prise. `observed_basis` garde ce que vaut la première : un âge qui n'est qu'un plancher reste un plancher.
- **Une tolérance de 90 secondes.** Le jumeau donne l'âge d'une valeur en secondes entières ; la même heure de source revient donc à une ou deux secondes près d'une passe à l'autre. Deux heures à moins de 90 secondes l'une de l'autre sont le même relevé. Les sources publient à l'heure ou au jour : cette marge ne cache aucun relevé.
- **L'absence se voit.** Une mesure qui n'a plus de valeur est notée avec une valeur vide, une fois. Un trou dans les relevés n'est pas un zéro. Une mesure qui n'a jamais eu de valeur ne commence aucun historique.
- **Seule la réalité.** Le jumeau est lu sans lentille. Une lecture faite à travers un scénario décrit un monde qui n'existe pas.
- **Rien n'est inventé.** L'historique commence le jour où l'enregistreur a démarré. Ce qui est plus ancien ne peut venir que d'une copie de la source réellement gardée, rejouée après coup (D12). Un tel relevé est marqué comme rattrapé (`replayed`) : il porte l'heure que la source donnait et l'heure où la copie a été prise, et l'écran le dit, parce que le jumeau ne l'affichait pas à l'époque. Rien d'autre n'est reconstitué. La route rend la date du premier relevé gardé (`since`) et dit s'il a été rattrapé (`sinceCaughtUp`) : l'écran l'écrit. Une liste vide avec `since` vide veut dire « rien n'a été gardé », pas « rien n'a changé ».
- **Les mesures définies par l'organisation, pas les comptes intégrés.** Le nombre d'objets liés, l'âge de la donnée et les comptes par type sont calculés sur le moment et ne sont pas gardés. La fiche le dit pour ces mesures au lieu de montrer un historique vide.
- **Un escalier.** Entre deux relevés gardés, le jumeau montrait le premier : l'enregistreur passe toutes les cinq minutes et note tout changement. Le trait tient donc à l'horizontale jusqu'au relevé suivant, et rien n'est tracé entre deux relevés qui n'a pas été lu. Un relevé est placé à l'heure de sa source ; quand elle n'en déclare pas, à l'heure où il a été noté.
- **Cadence.** Une passe toutes les cinq minutes, jamais deux à la fois : la suivante part cinq minutes après la fin de la précédente. Un changement est donc noté au plus cinq minutes après s'être produit, avec l'heure de sa source. L'échec d'un projet ne coûte pas leur relevé aux autres. `TWIN_HISTORY_DISABLED=1` arrête l'enregistrement ; ce qui a été gardé reste.
- **Une lecture bornée.** 48 heures par défaut, 90 jours au plus, 2 000 relevés par réponse. Quand la période en contient plus, les plus anciens sont laissés de côté et la réponse le dit (`cut`).
- **Une unité retirée ne perd pas son passé.** Les relevés ne sont pas liés à l'objet par une clé étrangère : l'historique raconte ce qui a été, pas ce qui est encore là. Un projet supprimé emporte les siens.
- **Ce qui n'est pas gardé.** Les objets eux-mêmes, leurs liens et les capacités à une date passée : on ne peut pas encore relire tout le jumeau tel qu'il était. La fiche de situation ne lit de l'historique que la mesure qui a levé son signal, depuis sa levée (A9). Les outils de l'analyste ne le lisent pas : ils le disent, et renvoient à la page de l'unité. Une enquête (A13) le lit, mais c'est le programme qui le lit et non le modèle.
- Un relevé est une unité et une valeur agrégée, jamais une personne.

- **L'écart avec le relevé d'avant.** Pour chaque mesure qui a une valeur, la fiche d'une unité et l'inspecteur d'un site donnent l'écart avec le relevé gardé qui précède, et l'heure de ce relevé. Le calcul est fait par le serveur (`changeOf`), en une lecture pour toutes les mesures de l'unité (`readUnitTrends`) ; l'écran ne soustrait rien. Le dernier relevé gardé est le plus souvent la valeur à l'écran elle-même, notée il y a quelques minutes : il est reconnu à son heure, à 90 secondes près, ou à sa valeur quand la source ne donne pas d'heure, et c'est celui d'avant qui sert. Une valeur corrigée dans son heure laisse deux relevés à la même heure : aucun des deux n'est le relevé d'avant, et l'écart se compte depuis l'heure précédente. Si l'enregistreur n'a pas encore noté la valeur à l'écran, le dernier gardé est déjà le relevé d'avant.
- **Pas d'écart contre une absence.** Sans relevé d'avant, l'écran écrit qu'aucun n'a été gardé. Si le relevé d'avant n'avait pas de valeur, aucun écart n'est compté : une absence n'est pas un zéro.
- **Un chiffre de la veille se compare au jour d'avant.** Republié d'heure en heure, il ne se compare pas à lui-même une heure plus tôt : son relevé d'avant est le dernier gardé d'un jour précédent, compté sur l'horloge de sa source (D7).
- **La moyenne sur 30 jours.** Pour un chiffre de la veille, la moyenne d'une valeur par jour, la dernière notée ce jour-là, sur 30 jours au plus (`meanOfDays`). Elle dit sur combien de jours elle repose (« average over 12 days kept ») tant qu'il y en a moins de trente. Un jour sans relevé n'est pas comblé.
- **Un écart n'a pas de couleur.** Douze personnes de plus en attente, c'est pire ; douze civières de plus, c'est mieux. Le signe dit « plus », rien d'autre.
**Code.** `backend/src/services/twin-history.ts` (`readingsNow`, `recordReadings`, `recordProject`, `recordAllProjects`, `readUnitHistory`, `changeOf`, `meanOfDays`, `readUnitTrends`, `startTwinHistory`), `series-catchup.ts` (`recordReplayed`), route `GET /v1/ontology/:env/twin/units/:id/history` dans `backend/src/routes/twin.ts`, migrations `067_twin_reading.sql` et `072_kept_series.sql` (la marque `replayed`) ; `frontend/app/studio/live/unit-history.ts` (`historyView`), `unit-trends.ts`, `UnitSheet.tsx`, `UnitsView.tsx`, `command/SiteInspector.tsx`.
**Tests.** `twin-history.unit.test.ts`, `twin-daily-figures.unit.test.ts` ; `live/unit-history.test.ts`, `live/unit-trends.test.ts`, `live/UnitSheet.test.tsx`, `live/UnitsView.test.tsx`.

## D12. Séries gardées

**But.** Donner à un modèle de prévision un passé qu'il peut lire. Un modèle ne sait que ce qu'on lui montre. La plateforme gardait ce passé sous deux formes : les relevés du jumeau (D11), une ligne quand une mesure change, et les copies des jeux de données, un fichier entier par synchronisation. Aucune des deux ne répond à « telle mesure, à tel endroit, de telle date à telle date, heure par heure ». Une **série** est cette réponse : une valeur suivie dans le temps, pour une ou plusieurs entités, lue sur une grille régulière.

```mermaid
flowchart TD
    A["Écran Kept series : sur un jeu de type table,<br/>la colonne du temps, celle de la valeur,<br/>celles qui nomment l'entité, le pas, le fuseau"] --> B{"Les colonnes sont-elles celles du jeu,<br/>distinctes, et le fuseau connu ?"}
    B -->|"non"| B1["Refusé, avec ce qu'il faut corriger"]
    B -->|"oui"| C["Ligne de app.kept_series, sous sa clé"]
    C --> D["La dernière copie du jeu est lue tout de suite,<br/>datée de l'heure où cette copie a été prise"]
    W["Chaque écriture du jeu : synchronisation,<br/>téléversement, sortie d'un pipeline"] --> E["Pour chaque série déclarée sur ce jeu"]
    D --> F["Chaque ligne : l'instant, l'entité, la valeur"]
    E --> F
    F --> G{"L'instant se lit-il ?"}
    G -->|"non, ou sans fuseau<br/>et aucun déclaré"| G1["Ligne laissée de côté, comptée"]
    G -->|"oui"| H{"Deux lignes pour la même entité<br/>au même instant, de valeurs différentes ?"}
    H -->|"oui"| H1["Laissées de côté, comptées :<br/>il manque une colonne à l'entité"]
    H -->|"non"| I{"Par rapport au dernier point noté<br/>pour cette entité à cet instant"}
    I -->|"aucun encore"| J["Point noté : entité, instant, valeur,<br/>heure où nous l'avons vu"]
    I -->|"valeur différente,<br/>y compris plus de valeur"| J
    I -->|"même valeur"| K["Rien n'est noté"]
    G1 --> N["Ce qui n'a pas pu être lu est écrit sur la série.<br/>L'écriture du jeu n'échoue jamais pour ça"]
    H1 --> N
```

**La lecture sur une grille.**

```mermaid
flowchart TD
    A["POST /series/read : une série, des entités,<br/>de, à, le pas, la règle, « tel que connu à »"] --> B{"La période finit-elle après son début,<br/>pas après « tel que connu à »,<br/>et en 3 000 pas au plus ?"}
    B -->|"non"| B1["Refusé, avec ce qu'il faut resserrer"]
    B -->|"oui"| C{"D'où vient la série ?"}
    C -->|"twin:mesure"| D["Relevés du jumeau (D11), par unité.<br/>L'instant est l'heure de la source,<br/>sinon l'heure où le relevé a été noté"]
    C -->|"clé déclarée"| E["Points de la série, par entité"]
    D --> F["Ne garder que ce qui était noté à « tel que connu à ».<br/>Pour un même instant, le dernier noté"]
    E --> F
    F --> G["Plus le dernier point d'avant la période :<br/>c'est lui qui est en vigueur quand elle s'ouvre"]
    G --> H["Chaque pas couvre de son début à son début plus un pas.<br/>Une valeur tient jusqu'au point suivant,<br/>ou pendant holdHours au plus quand la lecture le demande"]
    H --> I{"Quelque chose était-il en vigueur<br/>pendant ce pas ?"}
    I -->|"non"| J["null : un trou, jamais un zéro"]
    I -->|"oui"| K["mean : moyenne pondérée par la durée connue<br/>max : la plus haute valeur en vigueur<br/>last : celle en vigueur à la fin du pas"]
    J --> L["Par entité : ses valeurs, son premier point,<br/>ses pas sans valeur, ses points rattrapés"]
    K --> L
```

**Le rattrapage depuis les copies gardées.**

```mermaid
flowchart TD
    A["Écran Kept series : « Catch up » sur une série"] --> B["GET /series/catchup : les copies prises<br/>avant que la série commence à être gardée"]
    B --> C{"Mesure du jumeau<br/>ou série de jeu de données ?"}
    C -->|"série de jeu"| D["Les copies de son propre jeu"]
    C -->|"mesure du jumeau"| E{"Un pipeline écrit-il aujourd'hui<br/>tous les types d'objets que la mesure lit ?"}
    E -->|"non : brouillon, plusieurs pipelines,<br/>mesure qui compte tout"| E1["Rien n'est proposé, avec la raison"]
    E -->|"oui"| F["Les jeux que ce pipeline lit, avec leurs copies plus anciennes.<br/>Ou un autre jeu du projet, lu à la place d'une entrée"]
    D --> G["L'écran dit combien de copies seront lues,<br/>de quel jeu, par quel pipeline.<br/>Une personne lance"]
    F --> G
    G --> H["POST /series/catchup : un lot.<br/>12 s ou 400 000 lignes au plus"]
    H --> I["Les copies suivantes, de la plus ancienne<br/>à la plus récente, depuis la dernière relue"]
    I --> J{"Quelle série ?"}
    J -->|"série de jeu"| K["Les lignes de la copie deviennent des points,<br/>comme à une écriture du jeu"]
    J -->|"mesure du jumeau"| L["La copie passe par le pipeline d'aujourd'hui, en mémoire.<br/>Ses autres entrées sont lues telles qu'elles étaient alors"]
    L --> L0{"Ses autres entrées avaient-elles déjà une copie,<br/>et le pipeline tourne-t-il sans couper la copie ?"}
    L0 -->|"non"| L1["Copie laissée de côté,<br/>comptée, avec la raison"]
    L0 -->|"oui"| M{"L'objet d'une ligne est-il<br/>dans le jumeau aujourd'hui ?"}
    M -->|"oui, même identité"| N["Il garde la place<br/>qu'il a aujourd'hui"]
    M -->|"non"| O{"Une règle de lien du pipeline<br/>lui trouve-t-elle une place ?"}
    O -->|"oui"| N2["Placé par cette règle"]
    O -->|"non"| O1["Laissé de côté, compté"]
    N --> P["La mesure, telle que définie aujourd'hui,<br/>sur les unités d'aujourd'hui,<br/>à l'heure où la copie a été prise"]
    N2 --> P
    K --> Q{"Par rapport à ce qui était noté<br/>quand la copie a été prise"}
    P --> Q
    Q -->|"valeur nouvelle ou différente"| R["Noté, marqué « rattrapé » :<br/>l'heure de la source,<br/>et l'heure où la copie a été prise"]
    Q -->|"même valeur"| S["Rien n'est noté"]
    Q -->|"pas de valeur,<br/>et jamais eu"| S
    R --> T["app.series_catchup :<br/>où le rattrapage en est"]
    S --> T
    L1 --> T
    O1 --> T
    T --> U{"Reste-t-il des copies ?"}
    U -->|"oui"| V["L'écran relance un lot,<br/>ou une personne arrête et reprendra"]
    V --> H
    U -->|"non"| W["Terminé : la série dit ce qui a été rattrapé<br/>et ce qui a été laissé de côté"]
```

**Règles.**
- **Deux sortes de séries, une seule lecture.** Une mesure du jumeau est une série sans rien avoir à déclarer : sa clé est `twin:` suivi de la mesure, une unité est une entité, et ses points sont les relevés de D11. Une série de jeu de données se déclare depuis le Studio. Ce qui diffère est l'endroit où sont les points, jamais la façon d'en faire une grille.
- **Rien n'est reconnu par son nom.** La colonne du temps, celle de la valeur et celles de l'entité (quatre au plus) se choisissent dans le schéma du jeu. Le jeu doit être une table du projet : chaque écriture d'une table est une copie entière à lire, ce qu'un flux n'est pas. La clé est tirée du libellé.
- **Deux heures par point.** `at` : l'instant que la valeur décrit. `seen_at` : l'instant où nous l'avons vue pour la première fois. Les deux sont gardées, parce que la seconde est ce qui permet de rejouer une prévision passée.
- **Seulement ce qui change.** Un point est noté quand rien n'était noté pour son entité à son instant, ou quand la dernière valeur notée diffère. Un fichier relu sans changement ne note rien. Une valeur que la source corrige après coup garde les deux, l'ancienne et la nouvelle, chacune avec l'heure où elle a été lue.
- **Une valeur absente est gardée comme une absence.** Une cellule qui n'est pas un nombre (« pas d'information disponible ») donne un point sans valeur : un trou qui a été vu, pas un zéro. Une virgule décimale est lue ; un séparateur de milliers ne l'est pas, plutôt que deviné.
- **L'heure d'un fichier.** Un instant qui porte son fuseau est lu tel quel. Un instant qui n'en porte pas (`2026-11-27T12:50`) ne dit pas de quelle ville est l'horloge : il n'est lu que si la série déclare un fuseau, comme en D7. Une date sans heure est le début de ce jour. Sans fuseau déclaré, ces lignes ne sont pas placées, et la série le dit.
- **Deux lignes qui se contredisent ne font pas un point.** Même entité, même instant, deux valeurs : il manque une colonne à l'entité. Les lignes sont laissées de côté et comptées, jamais moyennées ni choisies.
- **Une écriture n'échoue jamais à cause d'une série.** Ce qu'une série n'a pas pu lire (heures illisibles, lignes ambiguës, colonne disparue) est écrit sur sa ligne, et l'écran l'affiche. Le jeu, lui, a déjà sa copie.
- **À la déclaration, la dernière copie est lue.** Ses points sont datés de l'heure où cette copie a été prise : c'est depuis ce moment-là que la plateforme les détient. Les copies plus anciennes ne sont lues que si on le demande : c'est un rattrapage. Un jeu jamais écrit est déclaré quand même, et attend sa première écriture.
- **Une valeur tient jusqu'au point suivant.** Sur un pas, `mean` est la moyenne de ce qui était en vigueur, pondérée par la durée ; `max` est la plus haute valeur en vigueur à un moment du pas ; `last` est celle en vigueur quand le pas finit. Une moyenne ne compte que le temps connu : un jour connu à moitié est moyenné sur cette moitié.
- **Une valeur ne tient pas pour toujours.** Une source qu'on a cessé de lire pendant un mois n'a pas répété son dernier chiffre pendant un mois. Avec `holdHours`, une valeur cesse de tenir ce nombre d'heures après l'instant qu'elle décrit quand aucun point plus récent n'est venu : les pas suivants sont des trous. Sans ce réglage, elle tient jusqu'au point suivant, si loin soit-il. « Look » le règle à deux pas de la source pour une série de jeu, qui déclare son pas ; une mesure du jumeau ne dit pas à quelle cadence sa source publie, et c'est la lecture qui donne la borne.
- **Un trou reste un trou.** Un pas pendant lequel rien n'était en vigueur vaut `null`, jamais zéro. Rien n'est connu avant le premier point d'une entité, et la réponse donne la date de ce premier point.
- **« Tel que connu à ».** Avec `asOf`, la lecture n'utilise que ce qui avait été noté à cet instant, et la période ne peut pas finir après lui : rien n'était connu de la suite. Une valeur corrigée est lue telle qu'elle était connue ce jour-là.
- **Une lecture bornée, et refusée plutôt que coupée.** 3 000 pas et 300 entités au plus par lecture. Au-delà, la lecture est refusée avec ce qu'il faut resserrer : une série coupée sans un mot passerait pour entière.
- **Par projet.** Une série appartient à un projet ; un autre projet ne la voit pas.
- **Retirer une série retire ses points, pas les copies.** Les versions du jeu ne sont pas touchées : déclarer la série de nouveau relit la dernière. Ses rattrapages sont retirés avec elle. Une mesure du jumeau ne se retire pas ici.
- **Déclarer et retirer sont gardés au journal d'audit.**
- **Rattraper, c'est relire ce qui a été gardé.** Une série commence le jour où on a commencé à la garder : le premier relevé d'une mesure du jumeau, la première copie lue d'une série de jeu. Mais chaque synchronisation gardait déjà une copie entière de son fichier. Un rattrapage lit les copies prises avant ce jour, de la plus ancienne à la plus récente, et note ce qu'elles contiennent. Sans copie, pas de point : rien n'est inventé.
- **Une série de jeu de données relit ses propres copies.** Chaque copie est lue comme une écriture du jeu l'est aujourd'hui : les mêmes colonnes, et les mêmes règles que plus haut.
- **Une mesure du jumeau repasse par le pipeline d'aujourd'hui, en mémoire.** Il faut un pipeline qui écrit aujourd'hui, et non un brouillon, tous les types d'objets que la mesure lit. Chaque copie le traverse, et la mesure est calculée par le calcul du jumeau (D11), telle qu'elle est définie aujourd'hui, sur les unités d'aujourd'hui. Rien n'est écrit dans l'ontologie : ni objet, ni lien, ni type, ni exécution de pipeline.
- **Les définitions d'aujourd'hui, pas celles de l'époque.** Le pipeline, la mesure, les unités et la place de chaque objet sont ceux de maintenant. Un objet que le jumeau contient aujourd'hui, reconnu à son identité, garde la place qu'il a aujourd'hui, avec tous ses liens. Un objet qu'il ne contient pas est placé par les règles de lien du pipeline, lues sur le jumeau d'aujourd'hui. Un objet ne porte que ce que sa copie disait : une propriété que l'ancien fichier n'avait pas est absente, jamais la valeur d'aujourd'hui. L'écran le dit avant de lancer.
- **Quand la source a changé de fichier.** Le jeu que le pipeline lit aujourd'hui n'a pas toujours les copies anciennes. Une personne peut faire lire les copies d'un autre jeu du projet à la place d'une entrée du pipeline : elle choisit le jeu et l'entrée. L'écran en propose un premier choix, le jeu qui a le plus de copies anciennes : une entrée du pipeline, ou un autre jeu dont la plupart des colonnes sont aussi celles d'une entrée, proposé à sa place. Un jeu qui ne ressemble à aucune entrée reste dans la liste, sans être proposé. Rien n'est lancé sans elle. L'écran nomme les colonnes que ce jeu n'a pas : ce que le pipeline en tire sera vide.
- **Les autres entrées, telles qu'elles étaient alors.** Les autres entrées du pipeline, une table de correspondance par exemple, sont lues dans leur dernière copie prise au moment de la copie rejouée. Une copie prise avant que l'une d'elles ait la moindre copie est laissée de côté et comptée : lue avec une version plus tardive, elle serait mesurée contre des chiffres qui n'existaient pas encore.
- **Marqué, avec ses deux heures.** Tout ce qu'un rattrapage note est marqué comme rattrapé. Un point rattrapé porte l'heure que la source donnait et l'heure où sa copie a été prise, pas l'heure du rattrapage : lu « tel que connu à », il apparaît au moment où la plateforme détenait vraiment la copie.
- **Un relevé rattrapé se compare au passé.** Il est tenu contre le dernier relevé noté à l'heure de sa copie ou avant, pas contre le plus récent. Une copie relue sans changement ne note rien. Une unité qui n'a pas de valeur et n'en a jamais eu ne commence aucune série ; une unité qui perd la sienne voit cette absence notée.
- **Rien n'est placé au jugé.** Une ligne dont on ne peut pas faire un objet (une valeur illisible, une propriété obligatoire absente, pas d'identité), un objet qui ne nomme aucun endroit que le jumeau contient, une copie sur laquelle le pipeline échoue ou qui dépasse ce qu'une exécution lit (150 000 lignes) : laissés de côté, comptés, et dits sur la série.
- **Par lots bornés, et repris.** Un appel ne prend plus de nouvelle copie passé 12 secondes ou 400 000 lignes (500 copies au plus), et en lit toujours au moins une. L'écran dit avant de commencer combien de copies seront lues, relance un lot tant qu'il en reste, et s'arrête quand on le lui demande. Il laisse deux secondes entre deux lots, et quand l'API répond qu'on lui en demande trop à la minute, il attend le délai qu'elle donne puis redemande le même lot : les autres pages du Studio partagent la même limite. Où le rattrapage en est reste écrit : il reprend de là. Un rattrapage terminé, relancé, ne lit rien.
- **Refusé avec la raison.** Aucune copie plus ancienne ; une mesure qui n'a encore aucun relevé ; une mesure qui compte tous les objets d'une unité, ou qui lit des types écrits par plusieurs pipelines ; un pipeline en brouillon, un pipeline qui appelle le service d'extraction, un pipeline qu'une exécution refuserait.
- **Oublier ce qui a été rattrapé.** Retire ce que les rattrapages d'une série ont noté, et ces rattrapages avec. Seulement ce qui est marqué : un relevé pris en direct et un point noté par une synchronisation ne sont jamais touchés, les copies non plus. Le rattrapage peut donc être refait. Le début d'un rattrapage et son oubli sont gardés au journal d'audit.
- **Ce qui manque.** Un relevé rattrapé n'est pas ce que le jumeau affichait à l'époque : c'est ce que la mesure d'aujourd'hui aurait lu dans la copie. Une mesure qui lit des types écrits par plusieurs pipelines ne se rattrape pas. Le premier point noté en direct peut redire la dernière valeur rattrapée : la lecture n'en est pas changée. Un fichier qui porte sa propre histoire a tous ses points notés le jour de sa plus ancienne copie lue : lu « tel que connu à » un jour d'avant, ils n'y sont pas. Une source qui cesse de publier laisse sa dernière valeur en vigueur : pour une série de jeu, la lecture ne distingue pas « inchangé » de « pas relu ». La grille avance par pas fixes depuis son début : un jour y fait 24 heures, même le jour d'un changement d'heure. Un flux ne se garde pas comme série.

**Code.** `backend/src/services/series.ts` (`knownAsOf`, `onGrid`, `gridOf`, `readGrid`, `checkDraft`, `declareSeries`, `listSeries`), `series-capture.ts` (`extractPoints`, `noteOf`, `writePoints`, `captureInto`, `captureForDataset`), `series-catchup.ts` (`catchupOffer`, `runCatchup`, `typesLookedAt`, `whyNotThrough`, `readStructure`, `replayObjects`, `replayReadings`, `recordReplayed`, `forgetCatchup`, `listCatchups`), `pipeline.ts` (`execute`, options `readInput` et `onObjectRows`), `datasets.ts` (`loadTableVersion`), routes `backend/src/routes/series.ts`, migrations `072_kept_series.sql` et `073_series_catchup.sql` ; `frontend/app/studio/data/KeptSeries.tsx`, `kept-series.ts`, `DataSection.tsx`, `frontend/app/studio/series-api.ts`.
**Tests.** `series.unit.test.ts` (les lignes d'une copie devenues des points, l'heure sans fuseau, les lignes ambiguës, la grille, les trous, « tel que connu à », une valeur corrigée, la déclaration refusée), `series-catchup.unit.test.ts` (deux lignes pour une identité, une copie sans heure, une identité qui change d'un fichier à l'autre, une ligne sans endroit, une unité sans valeur, les lots et la reprise, rien d'écrit dans l'ontologie, l'oubli), `routes/series.unit.test.ts` ; `data/kept-series.test.ts`, `data/KeptSeries.test.tsx`.
