import { useI18n, td } from "../i18n";
import type { ReactNode } from "react";
import { REAL_CLUBS } from "../data/realTeams";
import { ACHIEVEMENTS, getUnlockedTitles } from "../engine/profile";
import type { UserProfile, ProfilePatch } from "../engine/profile";
import { Icon } from "./CsIcons";
import { Identity } from "./CentralHub";
import { Logo } from "./PlayerJerseyPortrait";
export default function ProfileScreen({
  p,
  edit,
  children,
}: {
  p: UserProfile;
  edit: (v: ProfilePatch) => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <main className="profile" data-screen-in>
      <h1>{t("profile.credencial")}</h1>
      <Identity p={p} />
      <section>
        <h2>{t("profile.perfilEPreferencias")}</h2>
        <form
          className="flex"
          onSubmit={(e) => {
            e.preventDefault();
            edit(Object.fromEntries(new FormData(e.currentTarget)));
          }}
        >
          {(["nick", "country", "stateOrCity"] as const).map((k, i) => (
            <label key={k}>
              {[t("profile.nick"), t("profile.paisIso"), t("profile.cidade")][i]}{" "}
              <input name={k} defaultValue={p[k]} maxLength={[16, 2, 40][i]} />
            </label>
          ))}
          <select
            aria-label={t("profile.titulo")}
            name="equippedTitle"
            defaultValue={p.equippedTitle}
          >
            {getUnlockedTitles(p).map((entry) => (
              <option key={entry} value={entry}>{td(entry)}</option>
            ))}
          </select>
          <button className="action">{t("profile.salvar")}</button>
        </form>
        <div className="flex">{children}</div>
        <details>
          <summary>{t("profile.clubeFavorito", { name: REAL_CLUBS.find((c) => c.id === p.favoriteClubId)?.name || t("profile.escolher") })}</summary>
          <div className="grid">
            {REAL_CLUBS.map((c) => (
              <button key={c.id} onClick={() => edit({ favoriteClubId: c.id })}>
                <Logo id={c.id} /> {c.name}
              </button>
            ))}
          </div>
        </details>
      </section>
      <div className="flex">
        <a href="#hltv/noticias">{t("app.hltvVivo")}</a>
        <a href="#hltv/hall">{t("app.hallDaFama")}</a>
        <a href="#hub">{t("hub.modosDeJogo")}</a>
      </div>
      <h2 className="division">{t("profile.salaDeTrofeus")}{" "}<small>{t("profile.conquistas", { count: Object.keys(p.achievements).length, count2: ACHIEVEMENTS.length })}</small>
      </h2>
      {!p.trophies.length && (
        <p>{t("profile.nenhumTrofeuAindaValeTituloDe")}</p>
      )}
      {p.trophies.map((entry) => (
        <strong key={entry.id}>{td(entry.label)}</strong>
      ))}
      <div className="grid trophies">
        {ACHIEVEMENTS.map((a) => (
          <section key={a.id} className={p.achievements[a.id] ? "earned" : ""}>
            <Icon name="MAJOR" size={32} />
            <small>{t("profile.xp", { mode: td(a.mode), xp: a.xp })}</small>
            <strong className={p.achievements[a.id] ? "orange" : ""}>
              {td(a.name)}
            </strong>
            {p.achievements[a.id] ? t("profile.desbloqueada") : td(a.description)}
          </section>
        ))}
      </div>
    </main>
  );
}
