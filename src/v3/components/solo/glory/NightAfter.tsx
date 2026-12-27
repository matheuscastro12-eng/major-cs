// A noite do jogo: a capa do portal com ele, o veredito, os lances que decidiu e o que a rede disse.
import type { HltvArticle } from "../../../engine/hltv/hltvEngine";
import { BLANK_AT, HISTORIC_AT, NOTICED_AT } from "../../../engine/solo/papers";
import * as S from "../../../engine/solo/soloCareer";
import type { SoloMatchRecord } from "../../../engine/solo/types";
import { formatNumber, formatPercent, td, useI18n } from "../../../i18n";
import type { TranslationKey } from "../../../i18n";
import { SOLO_PORTAL } from "../../clubHref";
import Portrait from "../../PlayerJerseyPortrait";
import { storyText, whole } from "../../portal/tale";
import "./glory.css";

const POSTS = 2;
/** O rating em palavras: o número já está no confronto, logo acima. */
const verdict = (rating: number): TranslationKey =>
  rating >= HISTORIC_AT ? "rp.glory.night.HISTORIC" : rating >= NOTICED_AT ? "rp.glory.night.GREAT" : rating >= 1.05 ? "rp.glory.night.GOOD"
    : rating > 0.85 ? "rp.glory.night.EVEN" : rating > BLANK_AT ? "rp.glory.night.POOR" : "rp.glory.night.BLANK";

/** A matéria que é dele vem antes da do jogo. */
function coverOf(s: S.SoloCareerState, matchId: string): HltvArticle | undefined {
  const list = s.hltv.articles.filter((a) => a.matchId === matchId);
  return list.find((a) => a.tale?.code.startsWith("S_")) ?? list[0];
}

export default function NightAfter({ s, record: r }: { s: S.SoloCareerState; record: SoloMatchRecord }) {
  const { t } = useI18n();
  const cover = coverOf(s, r.id),
    story = cover && storyText(cover),
    posts = s.immersion.phone.posts.filter((p) => p.season === r.season && p.week === r.week).slice(0, POSTS),
    feats = S.getSoloFeats(s).filter((f) => f.night?.matchId === r.id && s.careerStats.maps > 1);
  return (
    <div className="rg-night">
      <article className="rg-cover">
        <Portrait size="lg" nick={s.player.nick} displayClubId={r.clubId ?? ""} />
        <div>
          <p className="rg-verdict">{t(verdict(r.rating))}</p>
          {cover && story ? (
            <>
              <h2><a href={`${SOLO_PORTAL}noticia/${encodeURIComponent(cover.id)}`}>{whole(story.headline)}</a></h2>
              <p>{whole(story.lead)}</p>
            </>
          ) : <h2>{t("rp.glory.night.quiet")}</h2>}
          {feats.length > 0 && <ul className="rg-prizes">{feats.map((f) => <li key={f.id}>{t("rp.glory.night.record", { name: t(`rp.glory.feat.${f.id}`) })}</li>)}</ul>}
        </div>
      </article>
      {r.moments.length > 0 ? (
        <section>
          <h3>{t("rp.glory.night.calls")}</h3>
          <ol className="rg-calls">
            {r.moments.map((m) => (
              <li key={m.momentId} data-won={m.success || undefined}>
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d={m.success ? "m2.5 8.5 3.5 3.5 7.5-8" : "m3.5 3.5 9 9m0-9-9 9"} /></svg>
                <span><b>{td(m.choiceLabel)}</b> <span className="fm-sr">{t(m.success ? "moment.worked" : "moment.missed")}</span></span>
                <span>{t(`solo.m.${m.kind}`)} · {t("live.round", { round: m.round })}</span>
                {m.chance !== undefined && <span className="rg-num">{formatPercent(m.chance / 100)}</span>}
              </li>
            ))}
          </ol>
        </section>
      ) : !r.playedLive && <p className="rg-dim">{t("rp.glory.night.sim")}</p>}
      {posts.length > 0 && (
        <section>
          <h3>{t("rp.glory.night.posts")}</h3>
          <ul className="rg-posts">
            {posts.map((p) => <li key={p.id}><b>{p.handle}</b><p>{td(p.body)}</p><span>{t("rp.glory.night.likes", { n: formatNumber(p.likes) })}</span></li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
