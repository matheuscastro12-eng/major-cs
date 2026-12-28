// Caminho de volta: quem entrou na página por um link do miolo vê, no alto, de onde veio. Clique, Esc e o Voltar do
// navegador fazem o mesmo: a tela de antes volta como foi deixada. Quem escolheu no menu não tem para onde voltar.
import { useI18n } from "../../i18n";
import { Icon } from "../CsIcons";
import { useUp } from "./over";
import "./wayBack.css";

export default function WayBack({
  name,
  allow,
}: {
  /** Nome de um endereço, o mesmo do menu. */ name: (href: string) => string;
  /** Filtro opcional para ocultar voltas de outra seção sem relação com a tela atual. */ allow?: (href: string) => boolean;
}) {
  const { t } = useI18n(),
    up = useUp();
  if (!up || (allow && !allow(up))) return null;
  const to = name(up);
  return (
    <a className="way-back" href={up} aria-label={t("app.voltarPara", { name: to })}>
      <Icon name="Voltar" size={18} />
      <span>{to}</span>
    </a>
  );
}
