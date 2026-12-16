# Thème d'Obscyro

Le Studio et le site public sont dessinés dans le même thème sombre : **IBM
Carbon Gray 100**. Un fond presque noir, des panneaux un cran plus clairs, un
seul bleu, des coins carrés, et la police IBM Plex. La couleur est gardée pour
ce qu'elle veut dire.

Quelqu'un qui se connecte depuis le site ne doit pas avoir l'impression
d'arriver dans le produit d'une autre entreprise. Ce que le site a en propre,
c'est l'échelle de son texte (`.site` dans `globals.css`) et beaucoup d'espace.

## Où ça se règle

| Quoi | Où |
|---|---|
| Les valeurs des couleurs | `frontend/app/globals.css`, bloc `:root` |
| Les noms que les écrans utilisent | `frontend/tailwind.config.ts`, `theme.extend.colors` |
| La police | `frontend/app/layout.tsx` : IBM Plex Sans et IBM Plex Mono, pour tout |
| L'échelle de texte du site public | `frontend/app/globals.css`, classes `.site …` ; la classe `site` est posée dans `frontend/components/site/SiteChrome.tsx` |
| Le fond de carte | `frontend/app/studio/map-style.ts` |

Changer une couleur, c'est changer une ligne dans `:root`. Aucun écran n'est à
toucher.

## La règle

**Un écran nomme un rôle, jamais une couleur.** On écrit `bg-surface`,
`text-ink-muted`, `border-line` ; on n'écrit ni `bg-white`, ni `text-gray-500`,
ni `text-[#8f99a8]`. Le thème dit à quoi ressemble le rôle.

Les valeurs sont gardées en trois nombres (`38 38 38`) et non en hex, pour qu'une
opacité reste possible : `bg-surface/95`, `border-danger/40`.

## Les rôles

| Rôle | Valeur sombre | Usage |
|---|---|---|
| `canvas` | `#161616` | le fond, derrière les panneaux |
| `surface` | `#262626` | panneaux, cartes, champs |
| `surface-hover` | `#333333` | une ligne ou un bouton discret sous le pointeur |
| `canvas-raised` | `#303030` | un bloc en relief dans un panneau, une carte d'option |
| `ink` | `#f4f4f4` | titres, texte principal |
| `ink-body` | `#e0e0e0` | texte courant |
| `ink-muted` | `#c6c6c6` | texte secondaire |
| `ink-faint` | `#a8a8a8` | étiquettes, métadonnées : le texte le plus pâle qui reste lisible |
| `ink-ghost` | `#6f6f6f` | désactivé, points inactifs. Jamais pour du texte à lire |
| `inverse` | `#161616` | le texte posé sur un aplat clair (`bg-ink`, `bg-danger`, `bg-warn`, `bg-ok`) |
| `line` | `#393939` | bordures de panneaux et de cartes |
| `line-soft` | `#333333` | séparateurs dans un panneau |
| `line-faint` | `#2c2c2c` | séparateurs de lignes |
| `line-strong` | `#525252` | une bordure qui doit se voir : un champ, une poignée, le fond d'une barre |
| `brand` | voir plus bas | l'accent |
| `brand-soft` | `#16305f` | lignes sélectionnées, pastilles actives |
| `brand-line` | `#2a4f8f` | la bordure de ce qui est posé sur `brand-soft` |
| `ok` / `ok-soft` / `ok-line` / `ok-ink` | `#42be65` · `#12301c` · `#1f5b33` · `#6fdc8c` | vérifié, calme |
| `warn` / `warn-soft` / `warn-line` / `warn-ink` | `#f1c21b` · `#33290a` · `#684e00` · `#fddc69` | à regarder ; une hypothèse |
| `danger` / `danger-soft` / `danger-line` / `danger-ink` | `#fa4d56` · `#3b1518` · `#75252b` · `#ffb3b8` | une file, un site au-dessus de sa capacité, une erreur |
| `scenario` / `scenario-soft` / `scenario-line` | `#be95ff` · `#2a1f45` · `#5a3fa0` | ce qui sort d'un modèle et non du réseau |
| `teal` / `teal-soft` | `#3ddbd9` · `#0b3233` | la capacité qu'une option ajoute ; « personne n'attend » ; sur Network, le mode Scenario : la copie du réseau |

Les variantes `-ink` existent parce que le ton moyen ne passe pas le contraste
sur son propre fond `-soft`. Sur un fond `-soft`, le texte est en `-ink`.

**`scenario` n'est pas une gravité.** Elle veut dire « tu ne regardes pas la
réalité », ce qui est un autre axe que « c'est grave ».

Elle porte aussi ce qu'un modèle de prévision importé annonce, sur la page
Network : le bloc « Forecast · not a measurement » de l'inspecteur d'un site, et
la prévision sur la frise, après le repère de maintenant. Une prévision n'y
prend jamais `danger` ni `warn`, même quand elle dépasse un seuil d'alerte :
ces deux couleurs disent qu'une mesure a franchi quelque chose, et une prévision
n'a rien franchi. Le seuil s'y dit par une phrase.

Dans ce bloc, ce qui peut encore être fait avant le pic prévu est dans un
encadré à part, sur `surface` : c'est déclaré par l'établissement, pas annoncé
par le modèle. Une action prête à temps a sa barre en `brand` ; une action qui
arrive trop tard est en encre estompée, et se dit en mots. Seul le repère du
pic y est en `scenario`. Ce qu'une action changerait à la prévision y est écrit
en encre, et un chiffre qu'elle laisse tel quel en encre estompée. Sous ces
chiffres, une étiquette dit d'où vient la taille de l'action : en `ok` quand une
fonction du projet l'a donnée et que rien n'est supposé, en `warn` quand elle
est supposée. Aucune valeur n'y prend `danger`, `warn` ni `ok` : rien n'y est
mesuré.

Une action qu'une personne a choisie y a sa ligne sur `scenario-soft` et son
bouton cerné de `scenario-line` : elle est retenue sur ce qu'un modèle annonce.
Le bloc qui permet de l'enregistrer est sur `scenario-soft`, et son bouton en
`brand`, comme tout geste du produit. Un refus du serveur s'y écrit en encre,
jamais en `danger`. Les décisions prises sont listées sur `surface` : ce qui a
été mesuré en encre pleine, ce qui ne l'est pas encore en encre estompée.

Sur la frise, sous la prévision, l'action choisie et une décision enregistrée
sont des barres en `scenario`, plus dense une fois enregistrée ; la revue d'une
décision est en `brand` ; les autres actions encore possibles sont des contours
pointillés en `ink-ghost` ; le repère du pic est un trait pointillé en
`scenario`.

Ce qui découle de la valeur visée est dans un autre encadré, sur `surface` lui
aussi : c'est calculé par des formules du projet, pas annoncé par le modèle.
Les chiffres y sont en encre. Sous chaque chiffre, une étiquette dit ce qui a
été supposé : en `warn` quand un nombre l'a été, puisque `warn` est aussi le
rôle d'une hypothèse, et en `ok` quand rien ne l'a été. Avec l'étiquette de la
taille d'une action, ce sont les seules touches de ces couleurs dans le bloc, et
elles ne portent sur aucune valeur : la prévision elle-même ne prend toujours ni
`danger` ni `warn`.

Le dessin de ce bloc suit la même règle. Les relevés y sont en encre
(`ink-body`), la prévision et sa fourchette en `scenario`, le repère de
maintenant en `ink-faint`. Le seuil d'alerte est un trait pointillé en
`ink-muted`, pas en `danger` : dans ce bloc, le rouge resterait ce qu'une mesure
a franchi.

Le second dessin du bloc, « Held against what was measured », suit la même
règle. Ce qui a été mesuré y est en encre (`ink-body`) ; la fourchette que le
modèle avait prévue, sa valeur probable et le bouton du délai choisi sont en
`scenario`. Le seuil et les barres d'écart, sous le dessin, sont en `ink-muted` ;
les repères des jours et les deux échelles en `ink-faint`. Un écart n'est pas
une alerte : si large soit-il, une barre ne prend ni `danger` ni `warn`. La clé
sous ce dessin reprend, étiquette par étiquette, la couleur de ce qu'elle nomme.

Sur la frise, la même fourchette et la même valeur probable passent derrière la
série, du début de la fenêtre jusqu'à maintenant. Elles restent en `scenario`,
sous l'escalier des relevés, qui garde son encre (`ink-body`), et plus pâles que
la prévision devant maintenant : une bande à 0,13 d'opacité contre 0,22, un
trait de 0,9 à 0,6 d'opacité contre un trait plein de 1,4. Ce qui a été mesuré
n'est jamais caché par ce qu'un modèle en avait dit. Sous le dessin, la ligne
de la comparaison écrit le délai en `scenario` et les chiffres du serveur en
`ink-body`.

Dans ce bloc et sous la frise, les phrases qui expliquent sont derrière un
repli, « How to read », en `ink-muted` : ouvert ou fermé, il ne prend aucune
couleur de mesure ni d'alerte.

**La carte peinte à un moment à venir est l'exception, et elle se déclare.**
Quand on choisit « +6 h », « +24 h » ou « +48 h » sur la page Network, le point
d'un site est rempli de la couleur que sa valeur prévue prendrait face au seuil
d'alerte : vert, ambre ou rouge, comme pour un relevé. C'est la question que la
carte pose alors (où ce sera serré), et un seul violet n'y répondrait pas. Ce
qui dit « prévision » est autour : le point est cerné de `scenario`, le bouton
du moment et la phrase de la barre sont en `scenario`, et l'anneau d'une alerte
ouverte, qui parle de maintenant, n'est pas dessiné. Un site sans prévision
garde la couleur de son dernier relevé et est estompé (opacité 0,3) : il n'est
pas peint comme les autres, parce qu'il ne dit pas la même chose.

### Le bleu a trois valeurs

Sur un fond sombre, un seul bleu ne peut pas tout faire. La classe reste `brand`
partout ; ce qu'elle donne dépend de ce qu'on peint :

| On écrit | On obtient | Pourquoi |
|---|---|---|
| `bg-brand` | `#0f62fe` | un bouton plein : le texte blanc doit rester lisible dessus |
| `hover:bg-brand-deep` | `#0353e9` | le même bouton sous le pointeur |
| `text-brand` | `#78a9ff` | un lien : c'est du texte sur un panneau sombre |
| `text-brand-deep` | `#a6c8ff` | du texte sur `brand-soft` |
| `border-brand`, `ring-brand`, `accent-brand` | `#4589ff` | un contour d'un pixel, une case cochée |

C'est réglé dans `tailwind.config.ts` (`brandText`, `brandEdge`).

### Texte sur un aplat

| Aplat | Texte |
|---|---|
| `bg-brand`, `bg-scenario` | `text-white` |
| `bg-ink`, `bg-danger`, `bg-warn`, `bg-ok`, `bg-teal` | `text-inverse` |

Du blanc sur du rouge vif ou du jaune ne se lit pas.

## Les formes et la police

- **Coins carrés.** `rounded`, `rounded-md`, `rounded-lg`… donnent zéro dans le
  Studio : chaque rayon lit une variable que le thème met à zéro.
  `rounded-full` n'est pas touché : un point et une pastille restent ronds.
- **IBM Plex Sans** pour tout, **IBM Plex Mono** pour le code et les
  identifiants d'étape. Les grands chiffres sont en graisse 300.
- **Le focus** est un contour blanc de deux pixels, à l'intérieur du contrôle.

## Les motifs

```
carte      border border-line bg-surface p-3
panneau    border border-line bg-surface
sur carte  OverlayPanel (map-overlay.tsx) : bg-surface/95, flou derrière
en-tête    border-b border-line px-3 py-2
titre      text-xs font-semibold text-ink
méta       text-[12px] text-ink-muted
étiquette  text-[11px] font-semibold uppercase tracking-wide text-ink-faint
explication  Hint (studio/Hint.tsx), ou HowToRead sous un dessin
sélection  border-brand bg-brand-soft text-brand-deep
bouton     bg-brand text-white hover:bg-brand-deep
bouton 2   border border-line-strong bg-surface text-ink hover:bg-surface-hover
bandeau    bg-ok-soft text-ok-ink · bg-warn-soft text-warn-ink · bg-danger-soft text-danger-ink
voile      bg-black/60 (derrière une fenêtre)
```

**La taille des caractères.** Rien sous 11 px ; une phrase qu'on lit est à 12 px au
moins, un titre de panneau à 13. Une explication n'est pas écrite à côté du
champ : elle est derrière un `Hint`, un bouton court qui dit ce qu'il explique
(« What a rule is »). Restent à l'écran un état, un refus, un chiffre, et une
limite qui change ce qu'on peut faire.

## La navigation

Un rail d'icônes à gauche pour les sections. Il y en a six, chacune une idée
qu'on dit en quelques mots :

| Section | Ce qu'on y trouve |
|---|---|
| Home | Les projets |
| Data | Ce qui entre : jeux de données, sources, synchronisations, lignage, santé des flux |
| Ontology | Ce qui existe et ce qu'on a le droit d'y faire : objets, types d'action, fonctions |
| Models | Ce qui est prévu |
| Twin | Là où l'on voit et où l'on décide : la carte, les scénarios, les tableaux de bord |
| Govern | Qui peut faire quoi, et ce qui a été fait : journal, revue, utilisateurs, clés |

Il y en avait dix. Lineage et Health sont devenus des groupes de Data, Dashboard
un groupe de Twin, Admin un groupe de Govern. Aucune page n'a changé d'adresse :
seul l'endroit où elle est listée a changé.

Les pages d'une section sont une rangée d'onglets au-dessus de la page, pour que
la page garde toute la largeur : sur une page carte, une colonne de liens
prendrait un cinquième de l'écran. Une section qui a plus de huit pages
(Ontology) garde une liste sur le côté : une rangée qui défile cache les pages
au-delà de son bord. Ce choix se fait sur la section entière, pas sur ce qu'une
personne en voit, pour que la disposition ne change pas d'un rôle à l'autre.
Code : `frontend/app/studio/PlatformRail.tsx`.

Une rangée ou une liste peut être coupée en groupes, chacun avec son titre en
petites capitales. Les groupes sont déclarés dans
`frontend/app/studio/platform-nav.ts` :

- **Data** : les jeux de données et les séries gardées (sans titre), puis
  « Connect » (Sources, Syncs), « Lineage » (Graph, Builder), l'onglet Health
  seul, et « Legacy » (Channels).
- **Ontology** : « Objects » (ce qui existe), « Actions, functions and rules »
  (ce qu'on peut faire, comment un chiffre se lit, et quand une alerte se lève),
  « More » (ce qu'on ouvre pour entretenir l'ontologie).
- **Twin** : la carte d'où l'on travaille (Network, sans titre), puis
  « Library », ce qu'on prépare en temps calme (Events, Profiles),
  puis « Dashboards » (Boards), puis « Setup », les deux pages qui listent ce que
  la carte montre déjà (Response, Units). La section s'ouvre sur Network.
- **Govern** : le journal et la revue (sans titre), puis « Admin ».

Un titre ne se dépense que là où il dit quelque chose que les noms des pages ne
disent pas : le premier groupe d'une rangée n'en a pas, et un groupe d'une seule
page non plus quand la page porte déjà son nom (Health). Le trait qui sépare
deux groupes appartient au groupe, pas à son titre : un groupe sans titre reste
séparé de ses voisins. La rangée de Data, la plus longue, tient ainsi à côté du
rail sur un écran de portable (environ 1 020 px).

Une section demande un droit, et un groupe peut en demander un autre : Health
se voit avec le droit de lire la santé des flux, « Lineage » avec celui des
pipelines, « Dashboards » avec celui des tableaux de bord, « Admin » avec celui
d'administrer. Chacun voit donc exactement les pages qu'il voyait avant. Un
groupe qu'on ne peut pas ouvrir n'est pas listé, titre compris ; une section
dont il ne reste aucune page disparaît du rail ; et une section s'ouvre sur la
première page que la personne a, pas sur une page que le serveur refuserait
(`sectionFor` dans `platform-nav.ts`). Le contrôle d'accès reste celui du
serveur : le rail ne fait que ne pas montrer.

La palette de commandes (`CommandPalette.tsx`) nomme une page par sa section,
son groupe et son nom, « Data · Lineage · Graph » : qui tape le mot qu'il
connaissait, « lineage » ou « admin », trouve toujours la page.

La carte du réseau porte une bascule en tête de sa barre, « Live · Scenario »
(`frontend/app/studio/WorldSwitch.tsx`). Elle change le mode de la carte sans
quitter la page : « Live » est marqué en `brand-soft`, « Scenario » en
`teal-soft`.

**Le mode Scenario de Network est en `teal`.** La carte y est cernée d'un trait
`teal` de trois pixels, la barre et les deux panneaux (« What if », « Scenario
A, against the forecast ») ont un bord `teal`, et tout ce qui dit « scénario »
est écrit en `teal` : son onglet, sa ligne dans la comparaison, sa courbe, ses
barres sur la frise (couloir « In A »), et sur la carte le cerne du site que le
scénario repeint (`#3ddbd9`, en valeur littérale comme tout ce que la carte dessine). La prévision y reste en `scenario`,
pointillée : la couleur dit toujours lequel des deux on lit. Sous une action,
une étiquette dit d'où vient sa taille : sur `scenario-soft` quand une fonction
du projet l'a calculée, sur `warn-soft` quand elle est supposée. L'heure où une
action serait prête est sur `ok-soft` quand c'est maintenant, neutre sinon
(`bg-surface`, `border-line`) : l'ambre reste à ce qui est supposé.

Une page ne répète pas ces onglets. Quand ils désignent des vues d'une même
page, comme les cinq de Models (« Models » et « Live forecasts », puis le
groupe « Workbench » : Train, Forecast, Notebook), la page lit la vue dans l'adresse (`?tab=…`) et
n'a pas de rangée à elle : deux rangées qui disent la même chose font chercher
une différence qui n'existe pas. Un test tient la liste de la page et celle de
la navigation ensemble (`frontend/app/studio/lab/lab-tabs.test.ts`).

## Ce qui reste en valeurs littérales

Un attribut SVG, un style en ligne, un canevas ou une couche Mapbox ne peuvent
pas nommer un rôle. Ils portent la valeur sombre du rôle, écrite en hex. Si une
valeur du thème change, ces endroits sont à reprendre à la main :

| Quoi | Où |
|---|---|
| Couches Mapbox (grille, contours, halos des libellés) | `command/NetworkTwinView.tsx`, `dashboards/MapCard.tsx` |
| Couleur d'un site selon sa mesure | `command/site-metric.ts`, `command/twin-hierarchy.ts`, `events/replay-frames.ts` |
| Cerne d'un site peint d'après une prévision (`#be95ff`, la valeur de `scenario`) | `command/NetworkTwinView.tsx` |
| Étiquettes des unités autour d'une alerte ouverte (`#6fdc8c`, la valeur de `ok-ink`, quand il y a de la place ; `#c6c6c6`, celle de `ink-muted`, sinon) | `command/site-label.ts` |
| Trait d'un transfert choisi dans une alerte ouverte, et ce qu'il porte (`#be95ff`, la valeur de `scenario`) | `command/NetworkTwinView.tsx` |
| Graphiques en SVG | les vues `lab/`, `dashboards/CardChart.tsx`, `flux/` |
| Image exportée d'un rejeu | `events/download.ts` (fond `#161616` par défaut) |

### Une rampe sur un fond sombre

Le bas de l'échelle reste près du fond, et chaque palier est plus lumineux que le
précédent : ce qui ressort est ce qui est élevé. C'est l'inverse d'une rampe
dessinée pour un fond clair, où le plus foncé est le plus élevé. La pression
garde ses teintes (vert, jaune, orange, rouge, puis magenta au-delà du double de
la capacité).

Un libellé posé sur la carte a un halo de la couleur du fond (`#161616`), pas
blanc.

## L'exception : les teintes catégorielles

`TYPE_TINTS` (`manager/ManagerView.tsx`), `TINTS` (`events/builder/ui.tsx`),
`SEV_COLOURS` (`events/builder/ApplyPanel.tsx`) et `AUTO_TINTS`
(`command/map-shapes.ts`) restent en hex littéral, volontairement. Ce sont six
couleurs attribuées par position ou par hachage d'un nom, pour qu'une chose garde
la même partout. Elles ne veulent rien dire : la cinquième teinte est rose parce
qu'elle est la cinquième, pas parce que quelque chose ne va pas.

Les nommer `danger` ou `ok` ferait déduire une gravité qui n'existe pas. Une
échelle catégorielle et une échelle sémantique ne se mélangent pas.

Le ciel et l'indigo de Tailwind (`sky-*`, `indigo-*`) servent aussi de teintes
catégorielles dans quelques graphes de nœuds ; ils gardent leur teinte, dans sa
variante sombre (`text-sky-300`, `bg-sky-400/15`, `border-sky-400`).

## Le site public

Les pages publiques lisent les mêmes gris et le même bleu sous leurs anciens
noms (`bg-bg-primary`, `text-fg-secondary`, `border-border-subtle`,
`bg-accent`), définis dans le même bloc `:root`. Trois choses leur sont
propres :

- **Les figures** (`components/brand/Artwork.tsx`) sont le seul endroit où la
  couleur est libre : cinq teintes, `--art-1` à `--art-5`.
- **Le globe de l'accueil** (`components/landing/anim/HeroGlobe.tsx`) et les
  schémas animés portent leurs valeurs en clair, comme les cartes du Studio :
  encre claire, un bleu, le rouge du thème.
- **La visite du produit** (`components/landing/anim/ProductTour.tsx`) dessine
  le Studio avec les rôles du Studio : elle suit le thème sans qu'on y touche.

Les blocs de code et les schémas de la documentation (`components/docs/Mermaid.tsx`)
sont dessinés sur un panneau, avec des couleurs prises dans le thème.

## Historique

Le Studio était clair jusqu'au 2026-11-20, avec des couleurs écrites en hex dans
les classes (`text-[#8f99a8]` 303 fois, `border-[#d3d8de]` 295). La conversion a
remplacé environ 2 700 emplois par des rôles, dans 90 fichiers. La maquette de
référence est l'artefact « Obscyro Dark Redesign ».

Le site public a suivi le même jour. Il avait son propre système clair
(`.site-light`) et deux polices de plus (Inter, JetBrains Mono) ; il n'y a plus
qu'un thème, posé sur `:root`, et une seule famille de polices.
