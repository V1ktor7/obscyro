-- ============================================================================
-- Un type d'action dit en combien d'heures il est prêt, et d'où vient sa taille.
-- Migration 076 : app.action_type, trois ajouts
-- ============================================================================
--
-- Un type d'action (migration 070) disait son délai en jours, parce qu'un run
-- compte en jours. Le produit sert maintenant à agir avant un manque annoncé
-- quelques heures plus tôt : dérouter des ambulances se fait tout de suite,
-- ouvrir des civières de débordement prend trois heures, rappeler du personnel
-- prend le prochain quart. En jours, ces trois leviers avaient le même délai.
--
-- 1. lead_hours : les heures qu'il faut avant que le type puisse s'appliquer,
--    comptées depuis la décision. Vide : aucun délai déclaré. Zéro : prêt tout
--    de suite. C'est maintenant la valeur déclarée.
--
--    lead_days reste, et reste juste : c'est le même délai tel qu'un run le
--    compte, en jours entiers, arrondi vers le haut (trois heures : le jour 1).
--    L'API l'écrit à chaque enregistrement et ne le lit plus. Les lignes
--    existantes sont reprises telles quelles : deux jours font 48 heures.
--
-- 2. sized_by : la clé d'un type de fonction du projet (migration 071), celui
--    qui donne la taille du levier : les places libres au site qui reçoit, les
--    patients qui peuvent monter à l'étage. Vide : aucune fonction, la taille
--    est celle que les bornes déclarent, et l'écran la dit supposée. Ce n'est
--    pas une clé étrangère : un type de fonction retiré ne retire pas le
--    levier, l'écran dit alors que sa taille ne peut plus être lue.
--
-- 3. effect accepte deux valeurs de plus, pour ce qu'un établissement peut
--    faire et qu'un run ne sait pas appliquer :
--
--      release     des patients quittent leur place plus tôt : un congé
--                  devancé, une montée à l'étage. Ses bornes : l'activité, un
--                  nombre de patients au plus, les sites ;
--      unmodelled  quelque chose que le jumeau ne contient pas : du personnel,
--                  des stocks. Sa seule borne est un texte, ce qui manque au
--                  jumeau pour le compter. Il est listé avec son délai et qui
--                  peut l'approuver, jamais avec un chiffre.
--
--    Ces deux genres sont listés, pas testés : aucune option de l'analyste ne
--    peut en contenir, et aucun run ne dit leur effet.
--
-- Ce sont des réglages d'un projet, jamais des données sur des personnes.
-- ============================================================================

ALTER TABLE app.action_type
    ADD COLUMN IF NOT EXISTS lead_hours INT NULL CHECK (lead_hours IS NULL OR lead_hours >= 0),
    ADD COLUMN IF NOT EXISTS sized_by TEXT NULL;

UPDATE app.action_type
   SET lead_hours = lead_days * 24
 WHERE lead_hours IS NULL
   AND lead_days IS NOT NULL;

ALTER TABLE app.action_type DROP CONSTRAINT IF EXISTS action_type_effect_check;
ALTER TABLE app.action_type
    ADD CONSTRAINT action_type_effect_check
    CHECK (effect IN ('capacity', 'measure', 'transfer', 'response', 'release', 'unmodelled'));
