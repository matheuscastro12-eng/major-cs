const modes = [
  ["carreira", "manager", "Manager", "Carreira global Tier 1/2/3"],
  ["solo", "solo", "Jogador solo", "Rumo ao estrelato"],
  ["ut", "ut", "Ultimate Team", "Online PvP + cartas reais"],
];
export function Modes({ saves }: { saves?: boolean[] }) {
  return (
    <div className="modes">
      {modes.map(([url, art, name, desc], i) => (
        <article
          key={url}
          style={{
            backgroundImage:
              "linear-gradient(0deg,#060a11 0%,#060a11bb 30%,transparent 78%),url(/art/mode-" +
              art +
              ".jpg)",
          }}
        >
          <a href={"#" + url}>
            <b>
              0{i + 1} /{" "}
              {saves ? (saves[i] ? "Continuar save" : "Novo save") : "CS2"}
            </b>
            <h3>{name}</h3>
            {desc} ↗
          </a>
          {!i && (
            <a className="journey" href="#carreira/brasil">
              Jornada Brasil → Major
            </a>
          )}
        </article>
      ))}
    </div>
  );
}
export default function LandingPage() {
  return (
    <>
      <div className="hero">
        <div>
          <small>Counter-Strike 2　 /　 Temporada 2026</small>
          <h1>
            Road to
            <br />
            <em>Major</em>
          </h1>
          <p>
            Do primeiro veto ao último clutch.
            <br />
            Escreva seu nome na história do Major.
          </p>
          <a className="action" href="#hub">
            Entrar no hub　→
          </a>
        </div>
      </div>
      <div className="ticker">
        {[
          "7 mapas 3D reais",
          "40 times 2026 Tier 1/2/3",
          "Jornada Brasil → Major",
          "PvP online autoritativo",
        ].map((t) => (
          <span key={t}>{t}</span>
        ))}
      </div>
      <main>
        <h2>
          Escolha seu modo <small>03 / Saves independentes</small>
        </h2>
        <Modes />
      </main>
    </>
  );
}
