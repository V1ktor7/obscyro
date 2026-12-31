-- ============================================================================
-- Une clé de session n'est pas une clé que quelqu'un a créée.
-- Migration 093 : app.api_keys.is_session
-- ============================================================================
--
-- Chaque connexion créait une clé, et rien ne la fermait : elles
-- s'accumulaient, toutes actives. La colonne dit lesquelles viennent d'une
-- connexion. Celles-là se ferment à la déconnexion, ou après trente jours sans
-- servir. Une clé créée à la main (un carnet, un import) n'est jamais fermée
-- toute seule.
--
-- Les clés déjà là restent à FALSE : les fermer est une décision, pas l'effet
-- d'une migration.

ALTER TABLE app.api_keys
    ADD COLUMN IF NOT EXISTS is_session BOOLEAN NOT NULL DEFAULT FALSE;
