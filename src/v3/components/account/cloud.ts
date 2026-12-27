// O encontro da conta, dos saves e do jogo aberto. As telas leem useCloud e chamam estas funções; a regra mora em cloudSync.
import { create } from "zustand";
import { deleteAccount, getToken, logoutAccount, refreshAccount, useAccountStore } from "../../../state/account";
import type { Account } from "../../../state/account";
import { CloudSync, SLOTS } from "../../../state/cloudSync";
import type { SlotId, Views } from "../../../state/cloudSync";
import { CloudError, print, pullTogether, pushSave } from "../../../state/cloudWire";
import { keepSave } from "../../../state/saveKept";
import { makeRoom } from "../../../state/saveSpace";
import { browserName } from "../report/reportText";
import { isBlank, joinProfiles, noteOf } from "./profileJoin";
import type { ProfileNote } from "./profileJoin";
import { clearSlot, putSlotText, slotText } from "../../engine/career/careerSlots";
import type { SlotNo } from "../../engine/career/careerSlots";
import { slotNoOf } from "./names";
import { notePlayed } from "./played";
import { markOf, openProfile, reopened, SAVE_KEYS } from "./slots";

/** O que o jogo aberto empresta: trocar o save que está na memória pelo que está no disco. */
export interface Game extends Record<"profile" | "solo" | "ut", () => void> {
  /** Um save da Carreira mudou no disco. */
  career: (n: SlotNo) => void;
  /** A vaga da Carreira que está aberta: as outras ficam compactadas. */
  opened: () => SlotNo;
  /** O save da carreira aberta que só existe na memória, quando a gravação falhou. */
  loose: () => string | null;
}

interface CloudState {
  views: Views;
  /** Modos cujo último save não coube neste navegador: está só na memória desta aba. */
  stuck: readonly SlotId[];
  /** O servidor não aceita mais a sessão deste aparelho. */
  ended: boolean;
  /** E-mail da última conta desta visita: quem precisa entrar de novo não o escreve outra vez. */
  last: string;
}

let game: Game | null = null,
  /** O jogo está trocando de save: o aviso de mudança que vem dele não é a pessoa jogando. */
  swapping = false;
const loose = new Map<SlotId, string>(),
  seen = { at: 0 },
  /** Quanto tempo fora da aba já justifica conferir a conta de novo. */
  AWAY = 60_000;

function disk(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function put(key: string, text: string): boolean {
  try {
    localStorage.setItem(key, text);
    return true;
  } catch {
    return false;
  }
}
const isOpened = (slot: SlotId) => slotNoOf(slot) === (game?.opened() ?? 1);
const read = (slot: SlotId) => {
  const n = slotNoOf(slot);
  return loose.get(slot) ?? (isOpened(slot) ? game?.loose() : null) ?? (n ? slotText(n) : disk(SAVE_KEYS[slot]));
};
const reloadGame = (slot: SlotId) => {
  const n = slotNoOf(slot);
  if (n) game?.career(n);
  else game?.[slot as "profile" | "solo" | "ut"]();
};

/** O save como está agora, mesmo que não tenha cabido no navegador. */
export const saveText = read;

function adopt(slot: SlotId, text: string): boolean {
  const n = slotNoOf(slot);
  if (!makeRoom(() => (n ? putSlotText(n, text, !isOpened(slot)) : put(SAVE_KEYS[slot], text)))) return false;
  unstick(slot);
  swap(slot);
  return true;
}
function swap(slot: SlotId) {
  swapping = true;
  try {
    reloadGame(slot);
  } finally {
    swapping = false;
  }
}

const token = () => {
  const now = getToken();
  if (!now) throw new CloudError(401);
  return now;
};

export const cloud = new CloudSync(
  {
    slots: Object.fromEntries(
      SLOTS.map((slot) => [
        slot,
        {
          read: () => read(slot),
          adopt: (text: string) => adopt(slot, text),
          mark: (text: string) => markOf(slot, text),
          // O Manager só grava quando a pessoa faz alguma coisa. Os outros regravam ao abrir.
          opened: slotNoOf(slot) ? undefined : (text: string) => reopened(slot, text),
          clear: slotNoOf(slot)
            ? () => {
                clearSlot(slotNoOf(slot)!);
                swap(slot);
              }
            : undefined,
          join:
            slot === "profile"
              ? {
                  blank: (text: string) => isBlank(openProfile(text)!),
                  note: (text: string) => noteOf(openProfile(text)!),
                  merge: (here: string, there: string, note: unknown) => JSON.stringify(joinProfiles(openProfile(here)!, openProfile(there)!, note as ProfileNote | undefined)),
                }
              : undefined,
        },
      ]),
    ) as ConstructorParameters<typeof CloudSync>[0]["slots"],
    ledger: { read: (slot) => disk(`rtm-v3-cloud-${slot}`), write: (slot, text) => void makeRoom(() => put(`rtm-v3-cloud-${slot}`, text)) },
    pull: async (slot, since) => pullTogether(token(), `v3-${slot}`, since),
    push: async (slot, data, base, leaving) => pushSave(token(), `v3-${slot}`, data, base, leaving),
    keep: (slot, text, { device, when }) => keepSave({ slot, text, device, when, at: Date.now() }),
    // Sem o cadeado do navegador (Safari antigo), duas abas ainda se entendem pela versão que o servidor confere.
    lock: (slot, run) => (navigator.locks ? navigator.locks.request(`rtm-v3-cloud-${slot}`, run) : run()) as ReturnType<typeof run>,
    device: () => browserName(navigator.userAgent),
    now: () => Date.now(),
    later: (run, ms) => {
      const id = setTimeout(run, ms);
      return () => clearTimeout(id);
    },
    refused: () => void confirmAccount(),
  },
  (views) => useCloud.setState({ views }),
);

export const useCloud = create<CloudState>(() => ({ views: cloud.read(), stuck: [], ended: false, last: "" }));

/**
 * O que a conta disse deste save desde que o jogo abriu. "asking": ainda não respondeu. "silent": tem conta, e ela não respondeu.
 * "clear": respondeu, ou não há conta. A fase sozinha não basta: ao abrir ela ainda é "off", mesmo para quem tem conta.
 */
export function useAnswer(slot: SlotId): "asking" | "silent" | "clear" {
  const status = useAccountStore((a) => a.status),
    phase = useCloud((c) => c.views[slot].phase);
  if (status === "checking" || phase === "checking") return "asking";
  return status === "offline" || phase === "offline" ? "silent" : "clear";
}

function unstick(slot: SlotId) {
  if (loose.delete(slot)) useCloud.setState({ stuck: [...loose.keys()] });
}

/** Grava o save deste aparelho. Sem espaço, tira sobras; se nem assim couber, ele segue na memória e a tela avisa. */
export function writeLocal(slot: SlotId, state: unknown, write: () => boolean): void {
  const before = disk(SAVE_KEYS[slot]);
  if (makeRoom(write)) unstick(slot);
  else {
    loose.set(slot, JSON.stringify(state));
    useCloud.setState({ stuck: [...loose.keys()] });
  }
  if (loose.has(slot) || disk(SAVE_KEYS[slot]) !== before) touched(slot);
}
export const touched = (slot: SlotId): void => {
  if (swapping) return;
  notePlayed(slot);
  cloud.touch(slot);
};

/** Pergunta ao servidor quem está na conta. Se ele encerrou a sessão, a pessoa é avisada e o jogo segue com o save daqui. */
export async function confirmAccount(): Promise<Account | null> {
  // Um cadastro que ainda não foi pago não é sessão: para ele, não há nada a dizer.
  const had = useAccountStore.getState().account?.paid && getToken(),
    account = await refreshAccount();
  if (had && !getToken()) useCloud.setState({ ended: true });
  return account;
}

/** Sair manda antes o que faltava subir, sem prender a pessoa se a rede estiver ruim. Os saves ficam no aparelho. */
export async function leaveAccount(): Promise<void> {
  await Promise.race([cloud.flush(), new Promise((ok) => setTimeout(ok, 4_000))]);
  logoutAccount();
}

/** Só o servidor confirma. Os saves deste aparelho ficam. */
export async function eraseAccount(password: string): Promise<void> {
  // Nada pode subir depois de a conta deixar de existir.
  cloud.stop();
  try {
    await deleteAccount(password);
  } catch (e) {
    follow();
    throw e;
  }
}

/** A conta vitalícia é a que guarda save. */
function follow(): void {
  const { account } = useAccountStore.getState();
  if (account?.paid && getToken()) {
    useCloud.setState({ ended: false, last: account.email });
    void cloud.start(print(account.email));
  } else cloud.stop();
}

/** Liga tudo enquanto o jogo estiver aberto. Devolve quem desliga. */
export function connect(to: Game): () => void {
  game = to;
  const off = new AbortController(),
    { signal } = off,
    check = () => {
      seen.at = Date.now();
      if (useAccountStore.getState().status === "offline") void confirmAccount();
      void cloud.check();
    };
  seen.at = Date.now();
  const leave = useAccountStore.subscribe((now, was) => {
    if (now.account === was.account && now.status === was.status) return;
    // O servidor confirmou quem já estava aqui, e os saves dessa conta já estão conferidos ou a caminho: falta só o que tropeçou.
    if (was.status !== "offline" && now.status === "online" && was.account?.paid && now.account?.paid && was.account.email === now.account.email) {
      useCloud.setState({ ended: false, last: now.account.email });
      void cloud.flush();
    } else follow();
  });
  follow();
  if (getToken()) void confirmAccount();
  addEventListener("online", check, { signal });
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.visibilityState === "hidden") {
        seen.at = Date.now();
        void cloud.flush(true);
      } else if (Date.now() - seen.at > AWAY) check();
    },
    { signal },
  );
  addEventListener("pagehide", () => void cloud.flush(true), { signal });
  addEventListener(
    "storage",
    ({ key, newValue }) => {
      // Entrou ou saiu da conta em outra aba.
      if (key === "rtm-acct-token-v1") void refreshAccount();
      const slot = SLOTS.find((id) => SAVE_KEYS[id] === key);
      // Outra aba jogou: esta segue do ponto novo, em vez de gravar o velho por cima. O Manager já pergunta por conta própria.
      if (slot && !slotNoOf(slot) && newValue && !loose.has(slot)) reloadGame(slot);
    },
    { signal },
  );
  return () => {
    off.abort();
    leave();
    game = null;
  };
}
