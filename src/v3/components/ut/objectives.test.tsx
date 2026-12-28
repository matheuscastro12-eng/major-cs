import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as U from "../../engine/ut/utEngine";
import { mount, tinyDom } from "../tinyDom.testkit";
import DebutTrail from "./DebutTrail";
import ObjectivesPanel from "./ObjectivesPanel";

const club = () => U.createUtState({ clubName: "Brasa", clubTag: "BRS", seed: 7 });

beforeEach(() => {
  tinyDom();
});
afterEach(() => {
  // tinyDom stubs globals
});

describe("DebutTrail e ObjectivesPanel UI", () => {
  it("resgata o 1º marco da Trilha de Estreia e permite ocultar/retomar no Hub", async () => {
    let state = club();
    function Wrap() {
      const [s, set] = useState(state);
      return (
        <DebutTrail
          s={s}
          run={(r) => {
            state = r.state;
            set(state);
          }}
        />
      );
    }
    const page = await mount(<Wrap />);
    const claimBtn = page.box.querySelector(".ut-debut-focus .action")!;
    expect(claimBtn).toBeTruthy();
    const coinsBefore = state.utCoins;
    page.fire(claimBtn, "click");
    expect(state.utCoins).toBeGreaterThan(coinsBefore);
    expect(U.getDebutTrail(state).claimedCount).toBe(1);

    // Ocultar e retomar
    const hideBtn = page.box.querySelector(".ut-debut-hide")!;
    page.fire(hideBtn, "click");
    expect(page.box.querySelector(".ut-debut-resume")).toBeTruthy();
    page.fire(page.box.querySelector(".ut-debut-resume")!, "click");
    expect(page.box.querySelector(".ut-debut-list")).toBeTruthy();
    await page.close();
  });

  it("exibe abas Diários, Semanais e Marcos na Central de Objetivos e resgata recompensa", async () => {
    let state = U.setCoach(club(), "zews").state;
    function Wrap() {
      const [s, set] = useState(state);
      return (
        <ObjectivesPanel
          s={s}
          run={(r) => {
            state = r.state;
            set(state);
          }}
        />
      );
    }
    const page = await mount(<Wrap />);
    expect(page.box.querySelectorAll(".ut-obj-card").length).toBe(3);

    // Resgata o objetivo diário pronto (obj-d-club)
    const claimBtn = page.box.querySelector(".ut-obj-list .action")!;
    expect(claimBtn).toBeTruthy();
    const coinsBefore = state.utCoins;
    page.fire(claimBtn, "click");
    expect(state.utCoins).toBe(coinsBefore + 1_000);

    // Troca para Semanais (4) e Marcos (5)
    const tabs = page.box.querySelectorAll(".utv2-tabs button");
    page.fire(tabs[1], "click");
    expect(page.box.querySelectorAll(".ut-obj-card").length).toBe(4);
    page.fire(tabs[2], "click");
    expect(page.box.querySelectorAll(".ut-obj-card").length).toBe(5);
    await page.close();
  });
});
