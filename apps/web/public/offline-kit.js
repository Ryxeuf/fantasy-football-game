// Lecteur autonome, sans dépendance au bundle Next ou aux réponses authentifiées.
(() => {
  const section = document.getElementById("private");
  let en = false;
  function owner() {
    try {
      const raw = localStorage.getItem("auth_token").split(".")[1];
      return JSON.parse(atob(raw.replace(/-/g, "+").replace(/_/g, "/"))).sub;
    } catch {
      return null;
    }
  }
  function add(parent, tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    parent.append(node);
    return node;
  }
  function stamp(date) {
    return (
      new Date(date).toLocaleString(en ? "en-GB" : "fr-FR") +
      (Date.now() - date > 7 * 86400000
        ? en
          ? " · Outdated copy, refresh online."
          : " · Copie ancienne, actualisez en ligne."
        : "")
    );
  }
  function show() {
    section.replaceChildren();
    en = /(?:^|; *)NEXT_LOCALE=en(?:;|$)/.test(document.cookie);
    let date;
    try {
      const language = localStorage.getItem("language");
      if (language === "en" || language === "fr") en = language === "en";
      date = Number(localStorage.getItem("na:kit-date"));
    } catch {
      date = null;
    }
    document.documentElement.lang = en ? "en" : "fr";
    document.title = "NuffleArena · " + (en ? "Offline kit" : "Kit hors ligne");
    document.querySelector("h1").textContent = document.title;
    document.querySelector("h2").textContent = en
      ? "Compendium · Season 3 (French)"
      : "Compendium · Saison 3";
    if (date === null) {
      document.getElementById("date").textContent = en
        ? "Device storage unavailable."
        : "Stockage local indisponible.";
      return;
    }
    document.getElementById("date").textContent = date
      ? (en ? "Last downloaded on " : "Dernier téléchargement le ") +
        stamp(date)
      : en
        ? "Download this kit from the compendium before leaving."
        : "Préparez ce kit depuis le compendium avant de partir.";
    const userId = owner();
    if (!userId) return;
    const prefix = "na:private:v1:" + encodeURIComponent(userId) + ":";
    const keys = Object.keys(localStorage).filter((k) => k.startsWith(prefix));
    for (const key of keys.filter((k) => k.startsWith(prefix + "sheet:"))) {
      const sheet = JSON.parse(localStorage.getItem(key));
      const path = sheet.url;
      if (!/^\/(friendly|leagues|cups)\/pairings\/[^/]+\/sheet\/?$/.test(path))
        continue;
      const panel = add(section, "details", "");
      panel.open = location.pathname === path;
      add(panel, "summary", sheet.home.name + " – " + sheet.away.name);
      add(
        panel,
        "p",
        (en ? "Saved on " : "Copie du ") +
          stamp(sheet.date) +
          (en
            ? " · Validation requires a connection."
            : " · Validation en ligne uniquement."),
      );
      const start = prefix + "event:" + encodeURIComponent(sheet.id) + ":";
      const events = keys
        .filter((k) => k.startsWith(start))
        .map((k) => JSON.parse(localStorage.getItem(k)))
        .sort((a, b) => a.order - b.order);
      for (const item of events)
        add(
          panel,
          "p",
          (item.conflict
            ? en
              ? "Conflict · "
              : "Conflit · "
            : en
              ? "Pending · "
              : "En attente · ") + item.label,
        );
      const form = sheet.form;
      function picker(parent, title, options) {
        const label = add(parent, "label", title + " ");
        const select = add(label, "select", "");
        for (const { value, label: text } of options)
          add(select, "option", text).value = value;
        return select;
      }
      const sides = ["home", "away"].map((value) => ({
        value,
        label: sheet[value].name,
      }));
      const team = picker(panel, en ? "Team" : "Équipe", sides);
      const kind = picker(panel, en ? "Event" : "Événement", form.kinds);
      kind.value = "touchdown";
      const fields = add(panel, "div", "");
      const blank = { value: "", label: "—" };
      const players = (side) => [
        blank,
        ...sheet[side].players.map((p) => ({
          value: p.id,
          label: "#" + p.number + " " + p.name,
        })),
      ];
      const numbers = (n) =>
        Array.from({ length: n }, (_, i) => ({
          value: String(i + 1),
          label: String(i + 1),
        }));
      const half =
        form.halfAndTurn && picker(panel, en ? "Half" : "Mi-temps", numbers(2));
      const turn =
        form.halfAndTurn &&
        picker(panel, en ? "Turn" : "Tour", [blank, ...numbers(16)]);
      const button = add(
        panel,
        "button",
        en ? "Add to local log" : "Ajouter au journal local",
      );
      function renderFields() {
        fields.replaceChildren();
        const rule = form.kinds.find((k) => k.value === kind.value);
        const actor = picker(
          fields,
          en ? "Player" : "Joueur",
          players(team.value),
        );
        const target =
          rule.target &&
          picker(
            fields,
            rule.receiver
              ? en
                ? "Receiver"
                : "Réceptionneur"
              : en
                ? "Target"
                : "Cible",
            players(
              rule.receiver
                ? team.value
                : team.value === "home"
                  ? "away"
                  : "home",
            ),
          );
        const injury =
          rule.injury &&
          picker(fields, en ? "Severity" : "Gravité", form.injuries);
        const kick =
          rule.value === "kickoff" &&
          form.kicks.length &&
          picker(fields, en ? "Kick-off" : "Coup d’envoi", [
            blank,
            ...form.kicks,
          ]);
        const stat =
          injury &&
          picker(
            fields,
            en ? "Stat loss" : "Séquelle",
            ["ma", "st", "ag", "pa", "av"].map((value) => ({
              value,
              label: value.toUpperCase(),
            })),
          );
        if (stat) {
          stat.parentElement.hidden = true;
          injury.onchange = () => {
            stat.parentElement.hidden = injury.value !== "stat_loss";
          };
        }
        button.onclick = () => {
          if (userId !== owner() || !localStorage.getItem(key)) return show();
          const label = [
            rule.label,
            team.selectedOptions[0].textContent,
            actor.value && actor.selectedOptions[0].textContent,
            target && target.value && target.selectedOptions[0].textContent,
            turn && turn.value && "T" + turn.value,
          ]
            .filter(Boolean)
            .join(" · ");
          if (
            rule.receiver &&
            target &&
            target.value &&
            target.value === actor.value
          )
            return alert(
              en
                ? "Choose a different receiver."
                : "Choisissez un autre réceptionneur.",
            );
          if (!confirm(label + " ?")) return;
          try {
            const prev = events.at(-1);
            const mutationId = crypto.randomUUID();
            const revision = prev
              ? prev.body.offlineBase.revision + 1
              : sheet.revision;
            const body = {
              kind: rule.value,
              team: team.value,
              actorPlayerId: actor.value || undefined,
              targetPlayerId: (target && target.value) || undefined,
              injurySeverity: (injury && injury.value) || undefined,
              half: half ? Number(half.value) : undefined,
              turn: turn && turn.value ? Number(turn.value) : undefined,
              meta:
                form.eliminated && rule.value === "aggression"
                  ? { eliminated: true }
                  : injury && injury.value === "stat_loss"
                    ? { stat: stat.value }
                    : kick && kick.value
                      ? { kickoffEvent: kick.value }
                      : undefined,
              mutationId,
              offlineBase: { userId, sheetId: sheet.sheetId, revision },
            };
            localStorage.setItem(
              start + mutationId,
              JSON.stringify({
                body,
                label,
                order: (prev?.order ?? 0) + 1,
              }),
            );
            show();
          } catch {
            add(
              panel,
              "p",
              en
                ? "Storage failed. Entry not saved."
                : "Échec du stockage. Saisie non enregistrée.",
            );
          }
        };
      }
      kind.onchange = team.onchange = renderFields;
      renderFields();
      add(
        panel,
        "p",
        en
          ? "Open the match sheet when back online to sync."
          : "À la reconnexion, ouvrez la feuille pour synchroniser.",
      );
      add(panel, "a", en ? "Open match sheet" : "Ouvrir la feuille").href =
        path;
    }
    for (const key of keys.filter((k) => k.startsWith(prefix + "team:"))) {
      const team = JSON.parse(localStorage.getItem(key));
      const panel = add(section, "details", "");
      add(panel, "summary", team.name + " · " + stamp(team.date));
      add(panel, "p", en ? "MA · ST · AG · PA · AV" : "M · F · AG · CP · AR");
      for (const p of team.players)
        add(
          panel,
          "p",
          "#" +
            p.number +
            " " +
            p.name +
            " — " +
            p.position +
            " · " +
            [p.ma, p.st, p.ag, p.pa, p.av].map((x) => x ?? "–").join(" / ") +
            " · " +
            (p.skills || ""),
        );
    }
  }
  window.addEventListener("pageshow", show);
  window.addEventListener("storage", show);
  window.addEventListener("online", () => {
    if (location.pathname !== "/offline-kit") location.reload();
  });
  show();
})();
