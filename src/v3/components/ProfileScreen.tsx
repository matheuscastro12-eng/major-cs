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
  return (
    <main className="profile">
      <h1>Credencial</h1>
      <Identity p={p} />
      <section>
        <h2>Perfil e preferências</h2>
        <form
          className="flex"
          onSubmit={(e) => {
            e.preventDefault();
            edit(Object.fromEntries(new FormData(e.currentTarget)));
          }}
        >
          {(["nick", "country", "stateOrCity"] as const).map((k, i) => (
            <label key={k}>
              {["Nick", "País (ISO)", "Cidade"][i]}{" "}
              <input name={k} defaultValue={p[k]} maxLength={[16, 2, 40][i]} />
            </label>
          ))}
          <select
            aria-label="Título"
            name="equippedTitle"
            defaultValue={p.equippedTitle}
          >
            {getUnlockedTitles(p).map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <button className="action">Salvar</button>
        </form>
        <div className="flex">{children}</div>
        <details>
          <summary>
            Clube favorito /{" "}
            {REAL_CLUBS.find((c) => c.id === p.favoriteClubId)?.name ||
              "Escolher"}
          </summary>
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
        <a href="#hltv/noticias">HLTV Vivo</a>
        <a href="#hltv/hall">Hall da Fama</a>
        <a href="#hub">Modos de jogo</a>
      </div>
      <h2 className="division">
        Sala de troféus{" "}
        <small>
          {Object.keys(p.achievements).length}/{ACHIEVEMENTS.length} conquistas
        </small>
      </h2>
      {!p.trophies.length && (
        <p>
          Nenhum troféu ainda. Vale título de carreira, solo ou suíço do UT.
        </p>
      )}
      {p.trophies.map((t) => (
        <strong key={t.id}>{t.label}</strong>
      ))}
      <div className="grid trophies">
        {ACHIEVEMENTS.map((a) => (
          <section key={a.id} className={p.achievements[a.id] ? "earned" : ""}>
            <Icon name="MAJOR" size={32} />
            <small>
              {a.mode} / {a.xp} XP
            </small>
            <strong className={p.achievements[a.id] ? "orange" : ""}>
              {a.name}
            </strong>
            {p.achievements[a.id] ? "Desbloqueada" : a.description}
          </section>
        ))}
      </div>
    </main>
  );
}
