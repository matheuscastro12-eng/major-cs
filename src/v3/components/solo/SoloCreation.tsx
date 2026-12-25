// A entrada na carreira solo: quem é o jogador.
import { useState } from "react";
import { PLAYER_ROLES } from "../../data/realTeams";
import * as S from "../../engine/solo/soloCareer";
import { td, useI18n } from "../../i18n";
import { ROLE } from "../career/roles";
import "./solo.css";

export default function SoloCreation({ nick, set }: { nick: string; set: (s: S.SoloCareerState) => void }) {
  const { t } = useI18n();
  return (
    <main className="enroll" data-screen-in>
      <div className="banner soloArt">
        <small>{t("solo.carreiraSolo")}</small>
        <h1>{t("solo.rumoAoEstrelato")}</h1>
      </div>
      <form
        className="grid"
        onSubmit={(e) => {
          e.preventDefault();
          const v = Object.fromEntries(new FormData(e.currentTarget));
          if (String(v.nick).trim())
            set(
              S.createSoloCareer({
                nick: String(v.nick),
                age: +v.age,
                nationality: String(v.country),
                city: String(v.city),
                archetype: v.arch as S.SoloArchetype,
                role: v.role as S.SoloPlayer["role"],
                startPath: "ACADEMIA",
              }),
            );
        }}
      >
        <NickField nick={nick} />
        <label>{t("solo.idade")}{" "}<input
            name="age"
            type="number"
            required
            min="16"
            max="19"
            defaultValue={17}
          />
        </label>
        <label>{t("solo.pais")}{" "}<input
            name="country"
            required
            pattern="[a-zA-Z]{2}"
            defaultValue="BR"
          />
        </label>
        <label>{t("profile.cidade")}{" "}<input name="city" required defaultValue="São Paulo" />
        </label>
        <label>{t("solo.funcao")}{" "}<select name="role">
            {PLAYER_ROLES.map((r) => (
              <option key={r} value={r}>{td(ROLE[r])}</option>
            ))}
          </select>
        </label>
        <label>{t("solo.arquetipo")}{" "}<select name="arch">
            {Object.entries(S.SOLO_ARCHETYPES).map(([k, a]) => (
              <option key={k} value={k}>
                {td(a.label)}
              </option>
            ))}
          </select>
        </label>
        <button className="action">{t("solo.entrarNaAcademia")}</button>
      </form>
    </main>
  );
}
/** O nick tem limite: a conta aparece ao lado enquanto a pessoa digita. Só espaços conta como campo vazio, com o mesmo aviso. */
function NickField({ nick }: { nick: string }) {
  const { t } = useI18n();
  const [typed, type] = useState(nick.trimStart().slice(0, S.SOLO_NICK_MAX));
  return (
    <label>
      <span className="nick-row">
        {t("profile.nick")}{" "}
        <small id="nick-count" aria-hidden="true" data-full={typed.length >= S.SOLO_NICK_MAX || undefined}>{typed.length}/{S.SOLO_NICK_MAX}</small>
      </span>
      <input required name="nick" maxLength={S.SOLO_NICK_MAX} aria-describedby="nick-count" value={typed} onChange={(e) => type(e.target.value.trimStart())} />
    </label>
  );
}
