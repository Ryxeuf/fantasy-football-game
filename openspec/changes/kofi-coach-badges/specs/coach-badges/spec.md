## ADDED Requirements

### Requirement: Soutiens Ko-fi
Les règles SHALL exposer les nombres de dons ponctuels, paiements d’abonnement et total des soutiens associés au compte. Elles SHALL exclure les achats, les commissions, les paiements nuls et les transactions orphelines.

#### Scenario: Don ponctuel historique
- **WHEN** une règle de soutien est appliquée à un coach ayant un don positif rattaché
- **THEN** le coach peut obtenir le badge sans abonnement actif

#### Scenario: Paiement ou rattachement
- **WHEN** une transaction de soutien est validée et rattachée
- **THEN** les règles actives Ko-fi sont évaluées après commit sans créer de doublon

### Requirement: Visibilité des distinctions Ko-fi
Les distinctions provenant d’une règle Ko-fi SHALL être masquées publiquement par défaut. Le coach SHALL pouvoir les consulter et autoriser ou retirer leur affichage public.

#### Scenario: Retrait du consentement
- **WHEN** un coach retire son autorisation
- **THEN** la prochaine lecture publique n’expose plus ses distinctions Ko-fi, sans supprimer les attributions
