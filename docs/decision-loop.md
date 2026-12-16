# La boucle d'aide à la décision

Obscyro ne décide pas. Il aide une personne à décider, en lui montrant ce qui est mesuré, ce qui a été essayé et ce que chaque option changerait, sans rien laisser au hasard.

La boucle vaut pour tout événement de santé, pas seulement une épidémie : une canicule, une panne, une grève, une pénurie.

## Les sept étapes

```mermaid
flowchart LR
    S1["1. Signal<br/>une alerte ou une question"] --> S2["2. Situation<br/>ce que le jumeau et le run montrent"]
    S2 --> S3["3. Précédents<br/>ce qui s'est passé avant, sources publiées"]
    S3 --> S4["4. Effets mesurés<br/>ce que chaque facteur a changé"]
    S4 --> S5["5. Options testées<br/>chaque option passée dans le moteur"]
    S5 --> S6["6. Recommandation<br/>options comparées, une personne décide"]
    S6 --> S7["7. Suivi<br/>attendu contre observé"]
    S7 --> S1
```

## Qui fait quoi

```mermaid
flowchart TD
    P["Une personne<br/>pose la question, valide, décide"] --> M["Le modèle de langage<br/>choisit quoi lire, explique"]
    M --> T1["Jumeau et ontologie"]
    M --> T2["Données importées"]
    M --> T3["Moteur de simulation"]
    M --> T4["Recherche en ligne,<br/>sources autorisées"]
    M --> T5["Moteur de facteurs"]
    M --> T6["Vérificateur de chiffres"]
    T6 --> P
```

Le modèle orchestre et explique. Les faits viennent des outils ; les calculs, d'une calculatrice ; la décision, d'une personne.

## État

| Étape | État | Où |
|---|---|---|
| 1. Signal | **Livré** : une alerte arrive sur toutes les pages du studio. Les seuils sont évalués toutes les cinq secondes, le cadre lit un seul fil d'alertes toutes les trois secondes, un bandeau annonce ce qui vient de s'ouvrir, et un clic mène à la fiche de situation, à l'unité ou au signal. Le tableau Response se relit seul. Chaque alerte dit de quand date sa propre valeur, d'après ce que sa mesure lit et non d'après toute l'unité, et ce que cet âge vaut. De l'écriture d'une donnée à son alerte à l'écran : un peu plus de neuf secondes au pire. Un signal qui s'ouvre fait retester sur l'état du moment les réponses préparées pour son type (étape 6). Le tableau Response montre d'abord ce qui demande quelqu'un : les signaux d'alertes retombées que personne n'a touchés sont mis à part, toujours comptés, et se ferment en lot avec un motif ; un accusé de réception tient tant que la condition tient. Une règle peut aussi regarder la prévision d'un modèle montré : une alerte est alors levée d'avance, avec le préavis que la règle demande, dite partout comme une prévision, jamais comptée parmi les alertes mesurées, et sans signal (A20). Reste : la carte d'un signal garde le chiffre du moment où il a été levé, sans le dire ([issue 33](https://github.com/V1ktor7/obscyro/issues/33)) ; une mesure dont la source ne déclare aucune heure, comme les eaux usées, a un âge inconnu ([issue 34](https://github.com/V1ktor7/obscyro/issues/34)) | [algorithms.md](algorithms.md), D5 et A20 |
| 2. Situation | **Livré** : l'analyste, onglet Ask. Vingt questions de référence disent ce qu'une bonne réponse doit contenir. Il lit aussi le direct : ce qui est ouvert maintenant et les chiffres d'une unité tels que sa page les montre, chacun avec son âge. La fiche d'une unité et l'inspecteur de la carte du réseau donnent, pour chaque mesure, l'écart avec le relevé gardé qui précède ; un chiffre de la veille est dit tel, avec sa moyenne sur 30 jours ; une mesure sans valeur dit pourquoi ; et la source des chiffres est écrite, d'après le texte du jumeau. Une alerte, un signal ou une unité ouvre une fiche de situation : les chiffres en direct avec leur âge, l'alerte, l'étape du signal et une question déjà écrite pour l'analyste, lisible même quand il est éteint. L'analyste est à un clic sur toutes les pages du Studio. Ce qu'il peut utiliser se voit à l'écran (onglet « What it can use »), et un projet déclare ses propres outils de lecture depuis le Studio, par des types de fonction : un compte ou un total sur des objets du jumeau, par unité ou par site, une liste d'objets, une formule, l'historique d'une mesure, des lignes d'un jeu de données. Une formule peut lire une mesure d'un site, telle que relevée ou telle qu'un modèle montré la prévoit, et un nombre supposé, déclaré comme tel. Un outil déclaré s'essaie sans modèle, et ses chiffres sont contrôlés comme ceux des outils du code. Sur la page Network, sous la prévision d'un site, ce qui en découle est calculé par les formules du projet qui la lisent : chaque chiffre avec sa fourchette, ce dont il est calculé et ce qui est supposé. Sur la même page, une alerte s'ouvre dans le panneau de gauche : ce qui est mesuré, ce qui est prévu, la place qu'il reste dans les unités les plus proches à l'heure du pic, et les actions déclarées face à ce pic | [analyst.md](analyst.md), [algorithms.md](algorithms.md), A15, A19 et D10 |
| 3. Précédents | **Sur le serveur, sans écran** depuis le retrait de l'ancienne page Scenarios (16 décembre 2026). Recherche en ligne dans les sources que le projet autorise, candidats avec lien et passage cité, acceptés ou refusés par une personne, calendrier lu par l'analyste (`list_events`). L'onglet Investigate fait la même recherche autour d'une série (étape 4) : on y accepte un événement, on l'y retire, et on y règle les sources. Un événement est un repère daté : il n'est relié à aucun territoire et n'entre pas dans le moteur | [analyst.md](analyst.md), [algorithms.md](algorithms.md), A10 |
| 4. Effets mesurés | **Livré en partie** : l'enquête sur une série, onglet Investigate du panneau Analyst de la page Network. Pour une unité, une mesure et un laps de temps, le programme lit la série gardée, y marque les épisodes au-delà du seuil d'alerte, lit le calendrier et les unités voisines ; l'analyste cherche des événements en ligne ; puis chaque événement est posé à côté de la série : l'épisode avec lequel il va, les jours d'écart, les moyennes des jours avant et après, les raisons de douter. Chaque étape est montrée pendant le travail et gardée au journal. C'est une coïncidence dans le temps, dite comme telle : ce que chaque facteur a changé n'est pas mesuré. Les briques qui le feraient (décalages, réplication par épisodes) existent sans être reliées | [analyst.md](analyst.md), [algorithms.md](algorithms.md), A13 et C3 |
| 5. Options testées | **Livré** pour une action comptée sur une prévision : mode Scenario de la carte du réseau ([algorithms.md](algorithms.md), A18). Le test par le moteur reste **sur le serveur, sans écran** depuis le retrait de l'ancienne page Scenarios (16 décembre 2026). Jusqu'à trois options par objectif, chacune passée dans le moteur. Une option est faite de capacité, de mesures, de transferts de patients ou d'une réponse enregistrée (celles de la page Events et celles du moteur), testés par le même run ; elle peut remplacer ou retirer un choix que le scénario contient déjà. Quand le jumeau déclare une liste de prix, une capacité se teste dans un mode (normal, accéléré), et un jour que le délai du mode ne permet pas est refusé. Ce qu'une option peut contenir se règle par projet, par des types d'action déclarés dans le Studio : ce que chacun change, ses bornes, son délai en heures, la fonction qui donne sa taille quand il en nomme une, qui peut l'approuver. Une proposition hors bornes, ou d'une taille que la fonction n'a pas rendue, est refusée avant de tourner. Une libération de places et ce que le jumeau ne contient pas (personnel, stocks) se déclarent aussi, avec leur délai : ils sont listés, aucun run ne les applique, et aucune option n'en contient. Sur la page Network, quand la prévision d'un site dépasse son seuil d'alerte, les types d'action qui y valent sont posés face au pic prévu : lesquels peuvent être prêts à temps, décidés maintenant, et lesquels arrivent trop tard. Sous chaque type prêt à temps qui dit dans quelle mesure du site sa taille est comptée, la page écrit ce qu'il changerait au pic : la mesure prévue avec lui et ce qui en découle avec lui, à côté des mêmes chiffres sans action, et le résultat de tous ensemble. C'est un compte du programme sur la prévision, pas un run et pas une option testée : rien n'y est simulé ni classé. Un transfert y est compté vers l'unité la plus proche qui a de la place à l'heure du pic, jamais pour plus de patients que cette place, et il le dit. Une personne peut y choisir une action et enregistrer sa décision (étape 7). La même page a un mode Scenario : plusieurs de ces actions réunies en scénarios A, B, C, comptés ensemble pas à pas sur la prévision et comparés à l'heure du pic, sans run ; appliquer un scénario enregistre ses actions comme des décisions | [analyst.md](analyst.md), [algorithms.md](algorithms.md), A4, A8, A12, A14, A16, A17 et A18 |
| 6. Recommandation | **Sur le serveur, sans écran** depuis le retrait de l'ancienne page Scenarios (16 décembre 2026), sauf les réponses préparées, qui se lisent et s'engagent sur la fiche de situation ; aucune page n'en prépare plus de nouvelle. Ce que le serveur fait : le scénario tel quel à côté de chaque option, niveaux de preuve attribués par le programme, mécanisme en une phrase, arbitrages laissés à la personne, aucun classement. Chaque option se lit sur trois comptes : ce qu'elle change, le jour où elle peut être prête, ce qu'elle coûte. Le coût vient de deux endroits : ce que le moteur a compté pour une réponse enregistrée, et ce que la liste de prix du jumeau donne pour la capacité ouverte, ligne par ligne, en cents entiers, avec sa source ou la marque « demo price ». Une option qui coûte autant ou plus qu'une autre pour autant ou plus d'attente est marquée comme dominée, d'après les runs ; celles qu'aucune autre ne bat sur les deux comptes sont marquées aussi, sans être classées entre elles, et aucun score ne mélange l'attente et l'argent. Limites : seule la capacité ouverte est tarifée, pas une mesure ni un transfert ([issue 39](https://github.com/V1ktor7/obscyro/issues/39)) ; le coût est celui des choix, pas celui du réseau ; un jumeau sans liste de prix n'a aucun prix. Une option testée peut être gardée, par l'API, comme réponse préparée pour un type de signal ; la fiche de situation d'un signal de ce type la montre avec les chiffres de son test et ce qu'il vaut aujourd'hui, et un clic l'engage. Dès qu'un signal s'ouvre, le moteur reteste chaque réponse préparée pour son type sur le réseau tel qu'il est, sans modèle de langage ; la fiche montre ce résultat à la place du test gardé, avec l'heure du test. Le retest part à l'ouverture du signal seulement : pas encore à la demande ([issue 26](https://github.com/V1ktor7/obscyro/issues/26)) | [analyst.md](analyst.md), [algorithms.md](algorithms.md), A8, A9, A11 et A12 |
| 7. Suivi | **Livré en partie** : la décision est enregistrée avec les chiffres du run testé, le coût attendu et les prix dont il a été compté, et peut être prise sur un signal, qu'elle fait avancer d'une étape ; et ses arrivées attendues se comparent, par l'API et sans écran, à la série observée liée au scénario. Sur la fiche de situation d'un signal, la décision se relit avec ce qui a été mesuré ensuite : la mesure qui a levé le signal à la décision, puis le plus bas, le plus haut et le dernier relevé, le délai entre la levée et la décision, ce qu'est devenue l'alerte, et ce que donnait le run testé. Mesuré et attendu sont posés côte à côte et jamais soustraits : le run et le jumeau ne comptent pas la même chose. L'éditeur de seuils donne, par règle, la part de signaux clos comme faux positifs. Sur la page Network, une décision se prend aussi sur une prévision : l'action retenue avant un pic prévu est enregistrée avec ce que le serveur en a compté, dessinée sur la frise avec sa revue, puis relue, l'instant venu, à côté de ce que le jumeau relevait alors. Cette décision-là ne repose sur aucun run, et n'est pas encore reliée à un signal. Limites : un changement mesuré après une décision n'est pas son effet ; l'historique commence le 22 novembre 2026, sauf ce qui a été rattrapé depuis les copies gardées et qui est marqué comme tel | [analyst.md](analyst.md), [algorithms.md](algorithms.md), A6, A9, A17 et D11 |

La mise en service de l'analyste ([issue 5](https://github.com/V1ktor7/obscyro/issues/5)) est faite : clé posée, test de bout en bout, questions de référence, guide de la page, deux défauts du moteur corrigés.

**Cette table se met à jour à la fin de chaque issue.**

## Ordre de construction

1. Mettre l'analyste en service et le fiabiliser : [issue 5](https://github.com/V1ktor7/obscyro/issues/5). **Fait.** Suite : rejouer les questions de référence par une commande, sans navigateur ([issue 10](https://github.com/V1ktor7/obscyro/issues/10)), **fait** : le serveur fait le run, le script demande la clé au terminal, et le jeu complet passe deux fois de suite contre la production.
2. Options testées par le moteur, recommandation, décision enregistrée : [issue 6](https://github.com/V1ktor7/obscyro/issues/6). **Fait.** Suites : le test d'une option raccourci d'une passe, et sa durée mesurée ([issue 8](https://github.com/V1ktor7/obscyro/issues/8), **fait**), laisser une option remplacer ou retirer un choix du scénario ([issue 9](https://github.com/V1ktor7/obscyro/issues/9), **fait**).
3. Recherche en ligne validée et calendrier d'événements : [issue 7](https://github.com/V1ktor7/obscyro/issues/7). **Fait.** Suite : réduire le coût en jetons d'une recherche ([issue 11](https://github.com/V1ktor7/obscyro/issues/11), **fait**).
4. Le direct : de l'alerte à la décision en un clic. Six issues, dans cet ordre.
   1. L'alerte arrive sur toutes les pages, avec un lien vers son unité : [issue 12](https://github.com/V1ktor7/obscyro/issues/12). **Fait.** Suites : garder le tableau Response lisible quand les alertes se referment seules ([issue 18](https://github.com/V1ktor7/obscyro/issues/18)), **fait** ; donner à chaque alerte l'âge de sa propre valeur ([issue 19](https://github.com/V1ktor7/obscyro/issues/19)), **fait** ; annuler un accusé de réception et rouvrir un signal clos en lot ([issue 32](https://github.com/V1ktor7/obscyro/issues/32), mise de côté) ; dire sur la carte d'un signal la valeur de maintenant et celle de sa levée ([issue 33](https://github.com/V1ktor7/obscyro/issues/33)) ; relever l'âge des alertes un matin et donner un âge aux relevés qui n'en déclarent pas ([issue 34](https://github.com/V1ktor7/obscyro/issues/34), mise de côté).
   2. Une fiche de situation s'ouvre depuis une alerte, avec l'analyste dedans : [issue 13](https://github.com/V1ktor7/obscyro/issues/13). **Fait.** Suite faite : la vue d'ensemble du jumeau dit qu'une unité peut porter sa capacité par ses sous-unités, à part de ce qui manque ([issue 21](https://github.com/V1ktor7/obscyro/issues/21)). Suite à faire : dire de même qu'une unité qui ne porte que des relevés n'est pas un site sans capacité ([issue 23](https://github.com/V1ktor7/obscyro/issues/23)).
   3. Des réponses préparées par type de signal, engagées d'un clic : [issue 14](https://github.com/V1ktor7/obscyro/issues/14). **Fait.** Suite mise de côté : garder aussi une réponse de la page Events ([issue 22](https://github.com/V1ktor7/obscyro/issues/22)).
   4. Les réponses préparées retestées sur l'état du moment, dès qu'une alerte s'ouvre : [issue 15](https://github.com/V1ktor7/obscyro/issues/15). **Fait.** Suite mise de côté : retester une réponse à la demande, et quand sa fiche est rouverte ([issue 26](https://github.com/V1ktor7/obscyro/issues/26)).
   5. Les deux moteurs d'options réunis, réponses enregistrées et tampons : [issue 16](https://github.com/V1ktor7/obscyro/issues/16). **Fait.** Suite mise de côté : dire en une phrase pourquoi un outil de l'analyste refuse une entrée ([issue 27](https://github.com/V1ktor7/obscyro/issues/27)).
   6. Le suivi d'une décision rattaché à son signal : [issue 17](https://github.com/V1ktor7/obscyro/issues/17). **Livré.** Son essai en production attend qu'un scénario puisse tourner dans le projet qui porte les alertes ([issue 42](https://github.com/V1ktor7/obscyro/issues/42)).
5. L'historique du jumeau : garder les relevés de chaque mesure, par unité, et les montrer sur la fiche d'une unité ([issue 35](https://github.com/V1ktor7/obscyro/issues/35)). **Fait.** Suites, sans issue encore : que la fiche de situation et l'analyste lisent ces relevés, et garder aussi les comptes intégrés.
6. Les données ouvertes du ministère, en direct. Le relevé horaire complet des urgences, lu par une synchronisation, et tous ses chiffres sur la fiche d'une unité et l'inspecteur de la carte du réseau ([issue 36](https://github.com/V1ktor7/obscyro/issues/36)). **Fait.** Suites : dire sur une alerte qu'une valeur est un chiffre de la veille ([issue 40](https://github.com/V1ktor7/obscyro/issues/40)) ; mettre en pause et reprendre une synchronisation depuis le Studio ([issue 41](https://github.com/V1ktor7/obscyro/issues/41)) ; gérer les couches du jumeau depuis le Studio ([issue 38](https://github.com/V1ktor7/obscyro/issues/38)), puis la liste d'attente en chirurgie par région, en couche sur la carte ([issue 37](https://github.com/V1ktor7/obscyro/issues/37)).
7. Un historique que les modèles peuvent lire. Les mesures du jumeau et les jeux de données déclarés sont des séries, lues sur une grille régulière, avec leurs trous et « tel que connu à » ; une série se rattrape depuis les copies gardées avant elle, par le pipeline et les mesures d'aujourd'hui, sans rien écrire dans l'ontologie ([issue 45](https://github.com/V1ktor7/obscyro/issues/45), [algorithms.md](algorithms.md), D12). **Fait.** Suite : importer un modèle de prévision déjà entraîné, le noter contre une référence et montrer sa prévision sur la carte ([issue 46](https://github.com/V1ktor7/obscyro/issues/46), [algorithms.md](algorithms.md), C6). **Fait** : le contrat, les deux règles à battre (« même heure, la semaine passée » et « la dernière valeur tient »), la vérification sur un échantillon, l'essai sur le passé, la mise à l'essai avec ses prévisions figées, la règle d'affichage, l'écran d'import (Models › Imported models), le service de modèles (`model-service/`, premier modèle : Chronos-2) et la prévision sur la page Network : dans l'inspecteur d'un site, où elle est dessinée après ce qui a été mesuré, sur la frise, et sur la carte, qu'on peut peindre à 6, 24 ou 48 heures d'ici d'après la prévision de chaque site ([algorithms.md](algorithms.md), D10). Dans le même inspecteur, ce que le modèle avait prévu sur les sept derniers jours est tenu contre ce qui a été mesuré, à un délai qu'on choisit : la fourchette prévue, le relevé par-dessus, l'écart de chaque heure en part de la mesure, et les chiffres de la fenêtre, comptés par le programme ; la même fourchette se lit aussi sur la frise, derrière la série, sur la fenêtre de la frise ([algorithms.md](algorithms.md), C6 et D10). Quand cette prévision dépasse le seuil d'alerte, l'inspecteur liste ce que l'établissement peut encore faire avant le pic : les types d'action du projet, rangés par délai, à temps ou trop tard ([algorithms.md](algorithms.md), A14 et D10). Le service de modèles ne tourne qu'une fois créé sur l'hébergeur par un administrateur. Ce qui découle d'une prévision (les patients au-delà des civières, les infirmières nécessaires) est calculé par des formules que le projet déclare, avec sa fourchette et ce qui est supposé, et s'écrit sous la prévision dans l'inspecteur ([algorithms.md](algorithms.md), A15 et D10). Ce que chaque action prête à temps changerait à ce pic et à ces chiffres est compté par le programme et écrit sous l'action, sans run ni modèle de langage ([algorithms.md](algorithms.md), A16). La prévision à l'échelle d'une région ou du réseau n'est pas faite ; choisir une action sur cette page et l'enregistrer comme décision ne l'est pas non plus.
8. Ensuite, sans issue encore : lire tout le réseau à une date passée (ses objets, et pas seulement ses mesures), moteur de facteurs, stocks et répartition des ressources rares, personnel dans le jumeau.

### Pourquoi le direct passe avant le reste

En santé on n'a pas toujours le temps de cliquer. Aujourd'hui, aller d'une alerte à une option testée demande une dizaine de clics et plusieurs minutes : changer de page, retrouver l'unité, bâtir un scénario, écrire un objectif, attendre le moteur. Le chantier inverse l'ordre du travail.

| | En temps calme | En direct |
|---|---|---|
| Ce qu'on fait | Bâtir des événements, tester des réponses, garder celles qui tiennent | Reconnaître la situation, confirmer une réponse déjà testée |
| Où | Le mode Scenario de Network, Events, Profiles | Une fiche de situation, ouverte d'un clic depuis l'alerte |
| Ce que fait le modèle de langage | Propose et explique des options | Prépare la fiche en arrière-plan et répond aux questions ; jamais sur le chemin d'un clic |
| Ce que fait le moteur | Teste chaque réponse | Reteste les réponses préparées sur l'état du moment |

Trois choses ne changent pas. Une personne décide : la décision devient un clic parce que le travail a été fait avant, pas parce que le système décide. Chaque chiffre en direct porte son âge, parce qu'agir vite sur une donnée vieille est le vrai danger. Et Obscyro enregistre et suit une décision ; il ne déclenche rien dans les systèmes de l'établissement.

## Ce qui rend la boucle générale

**Une fiche par type d'événement.** Elle dit : les signaux qui l'annoncent, sa dynamique, les portes qu'il touche, les leviers possibles, les preuves disponibles, l'objectif à tenir.

**Quatre portes.** Tout événement touche le réseau par l'une d'elles :

| Porte | Ce qui change | Exemple |
|---|---|---|
| Demande | Plus de gens ont besoin de soins | Épidémie, canicule |
| Capacité | Moins de quoi soigner | Panne, grève, lits fermés |
| Accès | On ne peut plus atteindre les soins | Route coupée, inondation |
| Soins | Chaque patient demande plus, ou plus longtemps | Souche plus sévère |

**Cinq familles.** Contagieux, exposition, choc soudain, panne de capacité, dérive lente.

**Deux vitesses.** La préparation, quand on a le temps d'essayer ; le direct, quand l'événement est là.

**Trois niveaux de preuve**, jamais mélangés à l'écran :

| Niveau | Ce que c'est |
|---|---|
| Mesuré | Lu dans le jumeau ou les données du réseau |
| Publié | Tiré d'une source officielle, avec son lien |
| Hypothèse | Posé par la personne ou par le scénario, et dit comme tel |

**Un événement inconnu** suit le même chemin : on dit par quelle porte il entre, on le fait passer dans le moteur, et tout ce qui n'est pas mesuré est marqué hypothèse.

## Répartir des ressources rares

Médicaments, vaccins, lits ouverts : deux sortes de ressources, ce qui soigne et ce qui prévient. Le jumeau devra en tenir les stocks, le moteur calculer ce qu'une répartition change. **Qui passe en premier est un choix de valeur : il revient à une personne**, et l'outil le présente comme tel au lieu de le trancher.

## Les règles

1. Aucun chiffre sans outil ni source.
2. Le modèle lit et explique ; une personne décide.
3. Ce que l'IA écrit est une proposition, validée par un clic.
4. Un run n'est pas une prévision.
5. Le système suit le réseau, jamais des personnes.
6. « Ça a marché dans le passé » ne suffit pas : une option se teste dans le moteur, sous les conditions d'aujourd'hui, et son mécanisme s'explique.
7. Une décision s'enregistre avec le résultat qu'on en attend, pour être confrontée à ce qui arrive.
