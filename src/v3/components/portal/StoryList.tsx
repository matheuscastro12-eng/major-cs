// As listas de notícia: quem, o quê, o quanto é certo, quando e quanta gente está comentando.
import { byAge } from "../../engine/hltv/desk";
import type { HltvArticle } from "../../engine/hltv/hltvEngine";
import { shortOn } from "../../engine/hltv/shorts";
import { dayShort } from "../career/fmText";
import { Icon } from "../CsIcons";
import Portrait, { Logo } from "../PlayerJerseyPortrait";
import { Go, Talk, Trust } from "./bits";
import { ageName, newsDate, newsWhen, pageHref } from "./text";
import { headlineOf, shortText } from "./tale";
import type { PortalWorld } from "./worlds";

interface Listed { list: HltvArticle[]; world: PortalWorld; base: string }

/** De quem é a notícia: o escudo do clube, o rosto de quem está sem clube ou o que o portal desenha para o resto. */
export function Mark({ a, world }: { a: HltvArticle; world: PortalWorld }) {
  const [clubId] = a.clubIds;
  if (clubId) return <Logo id={clubId} clubs={world.clubs} />;
  if (a.star) return <Portrait size="sm" nick={a.star.nick} displayClubId={a.star.clubId ?? "free-agent"} clubs={world.clubs} />;
  return <Icon name={a.fact?.kind === "PATCH" || a.shorts ? "Folha" : "MAJOR"} size={18} />;
}

/** within: a parte da lista já diz o dia, ou a semana. about: na página de alguém, das curtas aparece a nota sobre ele. */
export function StoryList({ list, world, base, within, about = [] }: Listed & { within?: "day" | "week"; about?: string[] }) {
  const titleOf = (a: HltvArticle) => { const note = about.map((id) => shortOn(a, id)).find(Boolean); return note ? shortText(a, note) : headlineOf(a); };
  const when = (a: HltvArticle) => (within === "day" ? "" : within ? a.day !== undefined && dayShort(a.day) : newsWhen(a, world));
  return (
    <ol className="hl-briefs">
      {list.map((a) => (
        <li key={a.id}>
          <Go href={pageHref(base, "noticia", a.id)}>
            <span className="hl-mark" aria-hidden="true"><Mark a={a} world={world} /></span>
            <b>{titleOf(a)}</b>
            <span className="hl-meta">
              <Trust is={a.trust} />
              {when(a) && <span className="hl-when">{when(a)}</span>}
              <Talk a={a} today={world} />
            </span>
          </Go>
        </li>
      ))}
    </ol>
  );
}

/** A lista da capa, aberta em hoje, ontem e antes. */
export const StoryDays = ({ list, world, base }: Listed) => (
  <div className="hl-days">
    {byAge(list, world).map(({ age, list: told }) => (
      <div key={age}>
        <h3>{ageName(age, world)}</h3>
        <StoryList list={told} world={world} base={base} within={age === "ANTES" ? undefined : "day"} />
      </div>
    ))}
  </div>
);

/** Os capítulos de uma história: a data inteira na frente, e nada do que a matéria aberta já mostra. */
export const Chapters = ({ list, world, base }: Listed) => (
  <ol className="hl-chapters">
    {list.map((a) => (
      <li key={a.id}>
        <Go href={pageHref(base, "noticia", a.id)}>
          <span className="hl-when">{newsDate(a, world)}</span>
          <b>{headlineOf(a)}</b>
          <Trust is={a.trust} />
        </Go>
      </li>
    ))}
  </ol>
);
