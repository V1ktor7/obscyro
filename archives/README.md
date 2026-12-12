# Archives

Ce dossier garde ce qu'on retire de la production et qu'on ne veut pas perdre. Rien ici n'est lu par le logiciel.

## `montreal-covid-19-omicron.json`

Ce que le projet « Montreal COVID-19 » contenait et qui n'existe nulle part ailleurs, lu en production le 12 décembre 2026, avant la suppression du projet. Tout le reste du projet était soit du test, soit déjà dans « Montréal — données ouvertes » (les séries de l'INSPQ, les installations et les lits du fichier des permis).

| Clé | Ce que c'est |
|---|---|
| `scenarios` | Les deux scénarios Omicron, dont celui calé sur l'INSPQ, avec leurs paramètres |
| `overrides` | Les modifications que ces scénarios proposent au jumeau |
| `events` | Les événements posés sur leur frise |
| `datasets`, `datasetRows` | « Modèle de transmission — COVID Omicron » (8 lignes) et « CONNECT — contacts par milieu » (12 lignes) |
| `objects` | Les objets tirés de ces jeux : 8 Transition, 12 Territoire, 2 Protocole, et les 2 Tarif de la liste de prix de démo |
| `healthEvents` | Le couvre-feu et la fermeture des écoles, validés pour ce projet |
| `preparedResponses` | Les deux réponses préparées |
| `forecastLoops` | Les deux boucles de prévision Omicron |

**Limites.** Les scénarios pointent sur les sites et les territoires du projet supprimé, par leur identifiant : ils ne se rechargent pas tels quels dans un autre projet. Pour les faire tourner dans « données ouvertes », il faut d'abord y servir un modèle et des territoires. Qui a créé chaque ligne n'est pas gardé.
