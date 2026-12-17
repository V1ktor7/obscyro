-- ============================================================================
-- L'horloge sur laquelle les quarts d'un hôpital sont dits.
-- Migration 084 : app.supply_level.zone
-- ============================================================================
--
-- « La nuit, 0 à 8 h » se lit sur une horloge. Jusqu'ici c'était celle du
-- navigateur qui regardait. Une règle d'alerte surveille maintenant un manque
-- de personnel sans que personne ne regarde : il lui faut l'horloge de celle ou
-- celui qui a saisi les chiffres.
--
--   zone   le fuseau, par son nom IANA (America/Toronto). NULL pour une ligne
--          saisie avant cette colonne : les quarts sont alors lus en UTC par une
--          règle, jusqu'à la prochaine saisie.

ALTER TABLE app.supply_level
    ADD COLUMN IF NOT EXISTS zone TEXT NULL;
