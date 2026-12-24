# Reprise

Le journal privé resolutionReplay et le snapshot public portant asyncDecision sont écrits ensemble dans Turn. La reprise utilise ANSWER_DECISION avec decisionId et optionId sous la révision GAME-01. Le serveur compare le coach, la révision et les options avant de rappeler le moteur. Le journal terminé est conservé dans resolutionJournal.

Le blocage utilise la version v4, qui couvre les étapes antérieures. Seul un refus de prise en charge avant le premier tirage autorise le chemin historique, marqué legacy-unsupported. Une erreur de reprise ne déclenche aucun repli.

Le délai est suspendu pendant une décision et reprend à la fin. La politique de délai spécifique relève de GAME-03. Les clients anciens doivent être actualisés pour répondre.
