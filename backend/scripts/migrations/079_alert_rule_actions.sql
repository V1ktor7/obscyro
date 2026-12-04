-- ============================================================================
-- Les actions qu'une règle d'alerte donne à lire
-- Migration 079 : app.twin_alert_rule.action_keys
-- ============================================================================
--
-- Quand une alerte s'ouvre, mesurée (migration 017) ou levée d'avance
-- (migration 078), la page Network liste ce que l'établissement peut faire :
-- les types d'action du projet (migrations 070 et 076) qui s'appliquent au
-- site, chacun compté sur la prévision. Jusqu'ici, c'était toujours tous
-- ceux-là.
--
-- Or une règle sait de quoi elle parle. Une règle sur l'occupation des
-- civières n'a que faire d'un type d'action qui commande du matériel, et une
-- liste qui montre tout noie ce qui sert. La personne qui écrit la règle peut
-- donc nommer les actions à lister quand cette règle lève une alerte.
--
--   action_keys   les clés des types d'action à lister, dans l'ordre où la
--                 personne les a données. Vide (NULL) : tous les types d'action
--                 qui s'appliquent au site, comme avant. Une règle qui existait
--                 continue donc de faire ce qu'elle faisait.
--
-- La colonne ne garde jamais une liste sans élément : « seulement ces
-- actions », sans en nommer une, ne veut rien dire, et la base le refuse. Elle
-- ne garde pas non plus plus de 24 clés : au-delà, ce n'est plus un choix.
--
-- La règle liste, elle n'applique rien : c'est une personne qui choisit, sur
-- la page Network. Une clé nomme un type d'action par sa clé ; un type retiré
-- ou éteint depuis n'est simplement plus listé, et la page des règles le dit.
--
-- Rien ici ne parle d'une personne : une règle du réseau, et des types
-- d'action déclarés par l'établissement.

ALTER TABLE app.twin_alert_rule
    ADD COLUMN IF NOT EXISTS action_keys TEXT[] NULL;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'twin_alert_rule_action_keys_named') THEN
        ALTER TABLE app.twin_alert_rule
            ADD CONSTRAINT twin_alert_rule_action_keys_named
            CHECK (action_keys IS NULL OR cardinality(action_keys) BETWEEN 1 AND 24);
    END IF;
END $$;
