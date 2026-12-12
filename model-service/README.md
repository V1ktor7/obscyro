# Service de modèles

Ce service héberge des **modèles de prévision déjà entraînés** et les met derrière un seul format, le contrat. Il ne porte pas le nom d'un modèle : il sert tous ceux de son catalogue, chacun sous son nom. Le premier est Chronos-2 (Amazon, licence Apache-2.0), sous le nom `chronos-2`.

Rien n'est entraîné ici. Un modèle reçoit l'historique qu'on lui montre et rend une prévision avec une fourchette.

Ce que la plateforme fait de ces prévisions (les vérifier, les rejouer sur le passé, les figer, décider si elles sont montrées) est écrit dans [docs/algorithms.md](../docs/algorithms.md), section C6.

## Ce que le service fait

| Adresse | Ce qu'elle rend |
|---|---|
| `GET /health` | 200 quand tous les modèles du catalogue sont chargés, 503 sinon |
| `GET /v1/models` | Les modèles servis : nom, origine des poids et révision, licence, sens de la fourchette, état |
| `POST /v1/forecast` | `{"model": "<nom>", "request": <requête du contrat>}` → la réponse du contrat |

Une demande refusée répond `{"detail": "<la raison>"}` : 400 pour une requête qui ne tient pas le contrat, 404 pour un modèle qui n'est pas servi, 503 pour un modèle qui charge encore ou n'a pas pu être chargé, 502 quand le modèle a rendu une réponse qui ne tient pas le contrat, 500 quand il a échoué.

## Ce que le service ne fait pas

- **Il ne détient aucune donnée.** Pas de base, pas d'adresse de base. Il ne connaît du réseau que ce qu'une requête porte : des comptes et des taux sous des étiquettes opaques (`s1`, `s2`).
- **Il ne reçoit rien au-delà du contrat.** Un champ que le contrat ne nomme pas fait refuser la requête entière.
- **Il ne garde rien.** Rien d'une requête à l'autre ; dans ses journaux, la taille et la durée d'une demande, jamais une valeur.
- **Il n'appelle rien une fois démarré.** Les poids sont dans l'image.
- **Il n'a pas d'adresse publique.** Seule l'API l'appelle, par le réseau privé.

## Ajouter un modèle

Trois cas, du plus simple au plus long.

1. **Le modèle est hébergé ailleurs et parle le contrat.** Rien à faire ici : il s'importe depuis le Studio (Models › Models, « Import a model ») comme « un modèle hébergé à une adresse ».
2. **Le modèle est de la même famille qu'un adaptateur existant** (aujourd'hui : Chronos-2). Une entrée de plus dans `models.json`, puis un déploiement du service.
3. **Le modèle est d'une autre famille.** Un fichier dans `app/adapters/`, qui fait ce que `chronos2.py` fait pour Chronos-2 : traduire une requête du contrat vers ce que le modèle prend, et sa réponse vers le contrat. Son nom s'ajoute à `ADAPTERS` (`app/catalog.py`) et à `adapter_for` (`app/adapters/__init__.py`), puis une entrée dans `models.json`, les dépendances dans `requirements.txt`, et un déploiement.

Dans les trois cas, ni l'API ni le Studio ne changent : le nouveau modèle apparaît dans la liste de l'écran d'import.

Une entrée de `models.json` :

```json
{
  "name": "chronos-2",
  "label": "Chronos-2",
  "adapter": "chronos2",
  "repo": "amazon/chronos-2",
  "revision": "29ec3766d36d6f73f0696f85560a422f50e8498c",
  "licence": "Apache-2.0",
  "files": ["config.json", "model.safetensors"]
}
```

Le catalogue est refusé, et l'image ne se construit pas, si :

- la révision n'est pas un commit entier. Une branche bouge : une prévision ne pourrait plus dire quel modèle l'a faite ;
- un fichier n'est ni `.json` ni `.safetensors`. **Jamais de pickle** (`.bin`, `.pt`, `.pkl`, `.ckpt`) : un tel fichier peut exécuter du code à l'ouverture ;
- l'adaptateur nommé n'existe pas.

Avant d'ajouter un modèle, lire sa licence : elle est montrée à la personne qui l'importe.

## Le faire tourner sur un poste

```bash
# Les tests : ils ne chargent aucun modèle, et n'ont besoin ni de torch ni des poids.
pip install fastapi numpy -r requirements-dev.txt
pytest

# Le vrai service : torch (processeur seulement) d'abord, puis le reste, puis les poids (environ 480 Mo).
pip install torch==2.8.0 --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements.txt
python -m scripts.fetch_weights
uvicorn app.main:app --port 8080
```

Sur un poste, les poids vont dans `weights/` (jamais commité). `MODEL_DIR` change ce dossier.

Pour interroger un vrai modèle à la main, sans lancer le service :

```bash
python -m scripts.try_model --series 107 --history 336 --horizon 72
python -m scripts.try_model --request une-requete.json
```

Sans `--request`, les séries sont inventées par le script : elles servent à voir le modèle répondre et à le chronométrer. Ce ne sont les données d'aucun réseau, et ce qui en sort n'est la prévision de rien.

## Variables d'environnement

| Variable | Défaut | Ce qu'elle règle |
|---|---|---|
| `PORT` | posé par l'hébergeur | Le port d'écoute. `8080` sur Railway |
| `MODEL_THREADS` | `4` | Les fils de calcul d'un modèle. Un conteneur voit tous les processeurs de sa machine mais n'en reçoit que quelques-uns |
| `MODEL_DIR` | `/models` dans l'image, `weights/` sinon | Où sont les poids |

Aucune clé, aucun secret. Le déploiement est décrit dans [backend/DEPLOY.md](../backend/DEPLOY.md), section « Model service ».

## Fichiers

| Fichier | Rôle |
|---|---|
| `models.json` | Le catalogue : les modèles servis |
| `app/catalog.py` | Lire et vérifier le catalogue ; où sont les poids, et à quelle révision |
| `app/contract.py` | Le contrat, version 1 : lire une requête, tenir une réponse avant qu'elle sorte |
| `app/adapters/chronos2.py` | Chronos-2 : ce qu'on lui donne, ce qu'on fait de ce qu'il rend |
| `app/main.py` | Le service : les trois adresses, le chargement des modèles |
| `scripts/fetch_weights.py` | Prendre les poids du catalogue, à la construction de l'image |
| `scripts/try_model.py` | Interroger un vrai modèle à la main |
| `tests/` | Tout ce qui précède, sans jamais charger un vrai modèle |
