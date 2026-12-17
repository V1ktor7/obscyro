-- ============================================================================
-- Ce qu'un hôpital a : son personnel par quart, et ses stocks.
-- Migration 082 : app.supply_level
-- ============================================================================
--
-- Une formule du projet (migration 071) dit ce qu'il faut à l'heure d'une
-- prévision : tant d'infirmières, tant de blouses par quart. Rien ne disait ce
-- que l'hôpital a. Sans cela, une prévision ne dit pas ce qui va manquer.
--
-- Le besoin n'est pas répété ici. La formule le porte déjà, avec ses nombres
-- supposés et ce qu'ils veulent dire ; sa configuration (`config.held`) dit si
-- ce qu'elle compte est du personnel présent en même temps ou un stock qui
-- s'use, et en combien d'heures une livraison arrive. Cette table garde l'autre
-- moitié, unité par unité :
--
--   unit_instance_id, unit_name   l'unité du jumeau, et son nom ce jour-là ;
--   function_key, function_label  la formule, par sa clé, et son nom ce
--                                 jour-là ;
--   level                         personnel : le nombre de personnes prévues à
--                                 chaque quart ({"night","day","evening"}, un
--                                 quart inconnu est nul). Stock : la quantité
--                                 comptée ({"quantity"}). NULL : on ne sait
--                                 plus, et rien ne remplace le chiffre ;
--   basis                         `reported` : un chiffre réel, rapporté par
--                                 une personne ; `example` : un chiffre
--                                 d'exemple. Les deux ne se confondent jamais
--                                 à l'écran, et tout ce qui en découle le dit ;
--   counted_at                    pour un stock, quand il a été compté : ce qui
--                                 s'est usé depuis en est retiré ;
--   note                          d'où vient le chiffre ;
--   recorded_by, recorded_at      qui l'a saisi, et quand.
--
-- Une ligne ne se modifie pas et ne se supprime pas : un nouveau chiffre est
-- une nouvelle ligne, et la plus récente vaut. On garde ainsi ce que l'hôpital
-- disait avoir le jour d'une décision.
--
-- Un hôpital branché (horaires, inventaire) n'a rien à saisir ici : la formule
-- nomme alors la mesure du jumeau qui le lit, et cette mesure passe avant ce
-- qui a été saisi.
--
-- Des nombres de personnes, jamais des personnes : ni nom, ni horaire
-- individuel. Données agrégées seulement.

CREATE TABLE IF NOT EXISTS app.supply_level (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES app.project(id) ON DELETE CASCADE,

    unit_instance_id UUID NOT NULL,
    unit_name TEXT NOT NULL,
    function_key TEXT NOT NULL,
    function_label TEXT NOT NULL,

    level JSONB NULL,
    basis TEXT NOT NULL CHECK (basis IN ('reported', 'example')),
    counted_at TIMESTAMPTZ NOT NULL,
    note TEXT NULL,

    recorded_by UUID NULL REFERENCES app.users(id) ON DELETE SET NULL,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS supply_level_latest
    ON app.supply_level (project_id, unit_instance_id, function_key, recorded_at DESC);
