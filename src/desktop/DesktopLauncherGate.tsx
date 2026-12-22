import { useEffect, useState, type FormEvent } from "react";
import App from "../App.tsx";
import {
  getDesktopDemoMode,
  getMachineFingerprint,
  checkDesktopUpdate,
  openExternalUrl,
  type DesktopDemoMode,
  type DesktopUpdateInfo,
} from "./tauriBridge.ts";
import {
  loginDesktopLicense,
  refreshDesktopLicense,
  clearLicenseState,
  getRememberedEmail,
  computeSessionRemainingSec,
  type DesktopAccountInfo,
  type LicenseResult,
} from "./licenseClient.ts";
import "./launcher.css";

const site = "https://roadtomajor.com.br";
const founder: DesktopAccountInfo = {
  email: "matheus@preceptorstudio.com",
  nick: "Matheus",
  plan: "founder",
};
const free: DesktopAccountInfo = {
  email: "jogador@salexpress.com.br",
  nick: "FallenFan",
  plan: "free",
};
const features = [
  [
    "M12 2 2 7v10l10 5 10-5V7L12 2ZM2 7l10 5 10-5M12 12v10",
    "Motor 3D & Cabine FM Nativa",
    "Janela dedicada 1280×800, áudio instantâneo e saves locais rápidos.",
  ],
  [
    "M12 2 3 6v5q0 7 9 11 9-4 9-11V6ZM8 12l3 3 5-6",
    "Licença Online Protegida",
    "Sessão curta assinada e vinculada à máquina. Revalidação automática a cada 10 min.",
  ],
  [
    "M3 11a9 9 0 0 1 16-5l2 3m0-6v6h-6M21 13A9 9 0 0 1 5 18l-2-3m0 6v-6h6",
    "Auto-Update Integrado",
    "Patch notes e atualizações automáticas direto no launcher.",
  ],
];
function Crest() {
  return (
    <svg
      className="rtml-crest"
      viewBox="0 0 140 120"
      fill="currentColor"
      aria-hidden="true"
    >
      {[1, -1].map((s) => (
        <g key={s} transform={`translate(70 0) scale(${s} 1)`}>
          <path
            d="M-32 15H0v58l-6-3-19-21zM-27 22h-22l9 25 21 14-6-11-9-7-5-14h14Z"
            fillRule="evenodd"
          />
          <path d="M-3 66h4v19l19 7h-40l17-7Z" />
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <path
              key={i}
              transform={`rotate(${-i * 15} 0 48)`}
              d="M-56 55q-12-10-7-24 9 9 7 24"
            />
          ))}
          <path d="M-30 100 0 111v6z" />
        </g>
      ))}
      <path
        fill="#241c10"
        d="m70 24 5 11 12 1-9 8 3 12-11-6-11 6 3-12-9-8 12-1Z"
      />
    </svg>
  );
}
function sample() {
  return {
    ok: true,
    account: founder,
    expiresAt: Math.floor(Date.now() / 1000) + 1200,
  } as const;
}
const expired = "Sua sessão expirou ou a assinatura não está mais ativa.";
export default function DesktopLauncherGate() {
  const [demo] = useState(getDesktopDemoMode);
  const [state, setState] = useState<DesktopDemoMode>(demo ?? "checking");
  const [online, setOnline] = useState(
    demo ? demo !== "offline" : navigator.onLine,
  );
  const [update, setUpdate] = useState<DesktopUpdateInfo>({
    status: demo ? "up-to-date" : "checking",
    currentVersion: "3.0.0",
  });
  const [device, setDevice] = useState(demo ? "A9F2E8104C1B" : "");
  const [account, setAccount] = useState<DesktopAccountInfo | undefined>(
    demo === "ready" ? founder : demo === "no_premium" ? free : undefined,
  );
  const [until, setUntil] = useState(() =>
    demo === "ready" ? sample().expiresAt : 0,
  );
  const [now, setNow] = useState(() => Date.now());
  const [email, setEmail] = useState(() => getRememberedEmail() ?? "");
  const [upgrade, setUpgrade] = useState(site);
  const [token, setToken] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [launched, setLaunched] = useState(false);
  const [retry, setRetry] = useState(0);
  const [notes, setNotes] = useState(false);

  function resolve(
    result: LicenseResult | ReturnType<typeof sample>,
    renewing = false,
  ) {
    setError("");
    if (result.ok) {
      setAccount(result.account);
      setUntil(result.expiresAt);
      setNow(Date.now());
      setState("ready");
      return;
    }
    setLaunched(false);
    if (result.code === "NO_PREMIUM") {
      setAccount((previous) => result.account ?? previous);
      setUpgrade(result.upgradeUrl || site);
      setState("no_premium");
    } else if (result.code === "OFFLINE_REQUIRED") setState("offline");
    else {
      setState("login");
      setError(
        renewing
          ? expired
          : result.code === "INVALID_CREDENTIALS"
            ? "E-mail ou senha inválidos."
            : result.message ||
              "Não foi possível validar o acesso. Confira os dados e tente novamente.",
      );
    }
  }

  useEffect(() => {
    if (demo) return;
    function sync() {
      setOnline(navigator.onLine);
    }
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, [demo]);

  useEffect(() => {
    if (demo) return;
    let active = true;
    async function start() {
      if (!navigator.onLine) {
        setState("offline");
        return;
      }
      try {
        const id = await getMachineFingerprint();
        if (!active) return;
        setDevice(id);
        const info = await checkDesktopUpdate();
        if (!active) return;
        setUpdate(info);
        if (!computeSessionRemainingSec()) {
          setState("login");
          return;
        }
        const result = await refreshDesktopLicense(id);
        if (active) resolve(result, true);
      } catch {
        if (active) {
          setState("offline");
          setError("Falha ao verificar a máquina ou o serviço de atualização.");
        }
      }
    }
    void start();
    return () => {
      active = false;
    };
  }, [demo, retry]);

  useEffect(() => {
    if (state !== "ready") return;
    if (!launched) {
      const timer = setInterval(() => setNow(Date.now()), 1000);
      return () => clearInterval(timer);
    }
    if (demo) return;
    let pending = false;
    const timer = setInterval(async () => {
      if (pending) return;
      pending = true;
      try {
        resolve(await refreshDesktopLicense(device), true);
      } catch {
        resolve({ ok: false, code: "OFFLINE_REQUIRED" }, true);
      } finally {
        pending = false;
      }
    }, 600_000);
    return () => clearInterval(timer);
  }, [device, launched, demo, state]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const secret = String(new FormData(event.currentTarget).get("secret"));
    setBusy(true);
    setError("");
    try {
      resolve(
        demo
          ? sample()
          : await loginDesktopLicense(
              token
                ? { sessionToken: secret.trim(), deviceId: device }
                : { email: email.trim(), password: secret, deviceId: device },
            ),
      );
    } catch {
      setError("Erro no servidor. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }
  function changeAccount(recheck = false) {
    clearLicenseState();
    setEmail(recheck ? account?.email || email : "");
    setAccount(undefined);
    setToken(false);
    setState("login");
    setError("");
  }
  if (launched) return <App />;
  const version = update.currentVersion.startsWith("0.0.0")
    ? "3.0.0"
    : update.currentVersion;
  const status = {
    "up-to-date": "Atualizado • v" + version,
    available: "Atualização disponível",
    checking: "Verificando versão…",
    unavailable: "Verificação indisponível",
  }[update.status];
  const machine =
    "Máquina " +
    (device ? "#" + device.slice(0, 4) + "…" + device.slice(-4) : "—");
  const remaining = demo
    ? Math.max(0, until - Math.floor(now / 1000))
    : computeSessionRemainingSec();
  const step = demo ? 2 : !device ? 0 : update.status === "checking" ? 1 : 2;
  return (
    <main className="rtm-launch">
      <header>
        <strong>
          <Crest />
          Road to Major
        </strong>
        <small>Desktop Edition • v{version}</small>
        <b className={online ? "rtml-live" : "rtml-down"}>
          ● {online ? "Online" : "Offline"}
        </b>
        {update.status === "available" ? (
          <button onClick={() => setNotes(!notes)}>{status} ▾</button>
        ) : (
          <span>{status}</span>
        )}
        <small>{machine}</small>
        {notes && (
          <aside>
            <button onClick={() => setNotes(false)}>Fechar ×</button>Versão{" "}
            {update.latestVersion}
            <p>{update.releaseNotes || "Notas da versão indisponíveis."}</p>
          </aside>
        )}
      </header>
      <div className="rtml-stage">
        <section className="rtml-hero">
          <div className="rtml-radar">
            <Crest />
          </div>
          <h1>
            Road to <em>Major</em>
          </h1>
          <div className="rtml-sub">Edição Desktop • Cabine de Comando</div>
          {features.map(([path, title, description]) => (
            <article key={title}>
              <svg
                width="26"
                height="26"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth="1.6"
                fill="none"
              >
                <path d={path} />
              </svg>
              <div>
                <strong>{title}</strong>
                <p>{description}</p>
              </div>
            </article>
          ))}
        </section>
        <section className="rtml-deck">
          <div className="rtml-label">
            Sistema de acesso <i>RTM / 01</i>
          </div>
          {state === "checking" && (
            <>
              <h2>Verificando conexão e licença</h2>
              {[
                "Conexão com servidor",
                "Verificação de update",
                "Validação da licença Premium",
              ].map((item, i) => (
                <article key={item}>
                  <em>{i < step ? "✓" : i === step ? "◉" : "○"}</em>
                  {item}
                </article>
              ))}
            </>
          )}
          {state === "login" && (
            <>
              <h2>
                Acesso à Conta
                <br />
                Road to Major
              </h2>
              <form onSubmit={submit} autoComplete="off">
                {!token && (
                  <label>
                    E-mail
                    <input
                      type="email"
                      value={email}
                      required
                      placeholder="seu@email.com"
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </label>
                )}
                <label>
                  {token ? "Token de sessão web" : "Senha"}
                  <input
                    key={String(token)}
                    name="secret"
                    type="password"
                    autoComplete="off"
                    required
                    placeholder={token ? "Cole o token da sessão" : "••••••••"}
                  />
                </label>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setToken(!token);
                    setError("");
                  }}
                >
                  {token
                    ? "Entrar com e-mail e senha"
                    : "Entrar com token de sessão web"}
                </button>
                {error && <p role="alert">{error}</p>}
                <button className="rtml-cta" disabled={busy}>
                  {busy ? "Validando…" : "Validar e entrar"}
                </button>
              </form>
              <center>
                Ainda não tem conta Premium?{" "}
                <button onClick={() => openExternalUrl(site)}>
                  Conhecer na web ↗
                </button>
              </center>
            </>
          )}
          {state === "offline" && (
            <>
              <h2 className="rtml-down">
                {error || "Sem conexão com a internet"}
              </h2>
              <p>
                O Road to Major Desktop precisa de internet ao iniciar para
                validar sua licença Premium e proteger a sessão de curta duração
                vinculada à máquina.
              </p>
              <button
                className="rtml-cta"
                onClick={() => {
                  setError("");
                  if (demo) {
                    setOnline(true);
                    setState("login");
                  } else {
                    setState("checking");
                    setRetry((n) => n + 1);
                  }
                }}
              >
                Tentar novamente
              </button>
            </>
          )}
          {(state === "ready" || state === "no_premium") && (
            <>
              <h2>
                {state === "ready" ? (
                  <>
                    Licença Premium validada <em>— Pronto para jogar</em>
                  </>
                ) : (
                  "Conta sem Premium ativo"
                )}
              </h2>
              <article>
                <div>
                  <strong>{account?.nick}</strong>
                  <p>{account?.email || email}</p>
                </div>
                <small>
                  {state === "no_premium"
                    ? "Conta gratuita"
                    : account?.plan === "founder"
                      ? "Fundador"
                      : "Premium ativo"}
                </small>
              </article>
              {state === "no_premium" ? (
                <>
                  <p>
                    Para jogar no desktop, você precisa de uma licença Road to
                    Major Premium ou Founder ativa.
                  </p>
                  <ul>
                    <li>Launcher Desktop para Windows e Mac</li>
                    <li>Modo Carreira completo</li>
                    <li>Ultimate Team e auto-update</li>
                  </ul>
                  <button
                    className="rtml-cta"
                    onClick={() => openExternalUrl(upgrade)}
                  >
                    Assinar Premium na web
                  </button>
                  <button
                    onClick={() =>
                      demo ? resolve(sample()) : changeAccount(true)
                    }
                  >
                    Já assinei — Revalidar agora
                  </button>
                </>
              ) : (
                <>
                  <p className="rtml-live">
                    {remaining
                      ? `Sessão segura • expira em ${Math.ceil(remaining / 60)} min`
                      : "Sessão expirada"}
                  </p>
                  <p>Revalidação a cada 10 min • {status}</p>
                  <small>Vinculada à {machine}</small>
                  <button
                    className="rtml-cta"
                    onClick={() =>
                      remaining && online
                        ? setLaunched(true)
                        : !online
                          ? setState("offline")
                          : changeAccount(true)
                    }
                  >
                    {remaining ? "Jogar agora" : "Entrar novamente"}
                  </button>
                </>
              )}
              <button className="rtml-switch" onClick={() => changeAccount()}>
                Trocar conta
              </button>
            </>
          )}
        </section>
      </div>
      <footer>
        Preceptor Studio • Brasil • CS2 Manager <i>v3-cabine-fm</i>
      </footer>
    </main>
  );
}
