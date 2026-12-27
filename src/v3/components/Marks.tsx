// Marca de patrocinador e de campeonato. O nome está sempre escrito ao lado: a imagem é só para bater o olho.
import { eventLogo, partnerLogo } from "../data/partners";
import "./marks.css";

/** Arte de marca é feita para papel branco: a placa é clara nos dois temas. */
export function PartnerMark({ name }: { name: string | undefined }) {
  const url = partnerLogo(name);
  return url ? <span className="brand-mark"><img alt="" src={url} loading="lazy" decoding="async" /></span> : null;
}

/** Arte de campeonato é feita para transmissão: a placa é escura nos dois temas. */
export function EventMark({ name }: { name: string | undefined }) {
  const url = eventLogo(name);
  return url ? <span className="brand-mark" data-event><img alt="" src={url} loading="lazy" decoding="async" /></span> : null;
}
