-- ============================================================================
-- Fermer une décision prise sur une prévision : la mesure a été lue, on ne la
-- suit plus.
-- Migration 090 : app.forecast_decision, closed_at et closed_by
-- ============================================================================
--
-- La fiche d'un site sur la page Network montre une seule chose à la fois :
-- décider avant un pic prévu, suivre ce qui a été décidé, puis fermer la
-- décision une fois le pic mesuré. Les deux premiers temps se lisaient déjà
-- dans la table (migration 077). Le troisième manquait : sans lui, une décision
-- dont le pic est passé resterait devant la suivante, ou disparaîtrait chez une
-- personne et pas chez sa collègue.
--
--   closed_at   quand une personne l'a fermée ; vide tant qu'elle est suivie ;
--   closed_by   qui l'a fermée ; vide si le compte n'existe plus.
--
-- La règle de 077 tient : ce que la décision a enregistré (la prévision,
-- l'action, les chiffres comptés, qui a décidé) n'est jamais modifié. Fermer
-- ajoute seulement une date. La première fermeture est gardée. Rien n'est
-- déclenché dans les systèmes de l'établissement.

ALTER TABLE app.forecast_decision
    ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS closed_by UUID NULL REFERENCES app.users(id) ON DELETE SET NULL;
