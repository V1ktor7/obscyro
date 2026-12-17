-- ============================================================================
-- Un type d'action peut ajouter du personnel ou du stock.
-- Migration 083 : app.action_type, une valeur de plus pour `effect`
-- ============================================================================
--
-- La migration 082 permet de dire ce qu'un hôpital a, et donc ce qui va lui
-- manquer. Ce qu'on fait alors (appeler trois infirmières, commander cinq cents
-- blouses) ne change pas l'occupation : aucun effet existant ne le disait, et
-- ces actions restaient « sans chiffre » (`unmodelled`).
--
--   supply   ajoute des personnes à un quart, ou une quantité à un stock. Ses
--            bornes (`bounds`) nomment la formule qui dit ce qu'il faut
--            (`supply`), le plus qu'elle ajoute (`maxAmount`), si elle vaut pour
--            chaque quart ou pour le seul quart le plus court (`every`), et les
--            sites où elle s'applique (`sites`). Elle est comptée contre ce qui
--            manque, jamais contre l'occupation, et aucun run ne l'applique.
--
-- Rien n'est déplacé : les types déjà déclarés gardent leur effet.

ALTER TABLE app.action_type DROP CONSTRAINT IF EXISTS action_type_effect_check;
ALTER TABLE app.action_type
    ADD CONSTRAINT action_type_effect_check
    CHECK (effect IN ('capacity', 'measure', 'transfer', 'response', 'release', 'supply', 'unmodelled'));
