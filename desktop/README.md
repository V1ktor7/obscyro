# Application de bureau

Une fenêtre Windows sur le même Studio que le site. Le logiciel reste sur le serveur : une mise à jour du site est aussi celle de l'application. Rien n'est gardé sur le poste, sauf la session, comme dans un navigateur, et la place de la fenêtre.

- **Dans la fenêtre :** le Studio et la connexion. Le site public, sa documentation et tout autre site s'ouvrent dans le navigateur de la personne.
- **Fermé à la page :** fichiers du poste, micro, caméra, position. Elle peut copier du texte, rien d'autre.
- **Sans réseau :** l'application le dit et propose de réessayer. Elle ne marche pas hors ligne.

Les règles sont dans `src/policy.js`, leurs tests dans `src/policy.test.js`.

```bash
npm install
npm start       # ouvrir
npm test
npm run dist    # dist/Obscyro-Setup-<version>.exe
```

L'installateur n'est pas signé : Windows affiche un avertissement tant qu'un certificat de signature n'est pas acheté.
